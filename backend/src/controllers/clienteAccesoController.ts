import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { sendClientePinResetCode } from '../lib/mailer';
import { AuthenticatedRequest } from '../types';
import { invalidateAuthUserCache } from '../middleware/auth';
import { parsearCodigoDni } from '../lib/dniBarcodeParser';
import { obtenerContextoEmpresasCliente } from '../lib/empresaClienteUtils';

// ==============================================================================
// ACCESO DE PASAJEROS A LA APP (DNI + PIN, recuperación de PIN por correo)
// ==============================================================================
//
// Estados de una cuenta según el DNI:
//   NUEVO   → no existe: se registra con sus datos, correo y PIN.
//   SIN_PIN → existe (cargada por la central, el bot o con PIN por defecto):
//             completa su correo y elige su PIN antes de entrar.
//   CON_PIN → entra con su PIN. Si lo olvida, recibe un código en su correo.

const SOLO_LETRAS_REGEX = /^[a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]+$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const PINES_POR_DEFECTO = ['123456', 'RemisDefault123!'];

const ACCESS_TOKEN_TTL = '24h';
const REFRESH_TOKEN_TTL = '90d';

const MAX_INTENTOS_PIN = 5;
const BLOQUEO_PIN_MS = 15 * 60 * 1000;

const CODIGO_TTL_MS = 15 * 60 * 1000;
const CODIGO_REENVIO_MS = 60 * 1000;
const MAX_INTENTOS_CODIGO = 5;
const PREFIJO_CODIGO = 'clientepin:';

// Intentos fallidos de PIN y de código, por DNI (en memoria: se reinician con el servidor)
const intentosPin = new Map<string, { fallos: number; bloqueadoHasta: number }>();
const intentosCodigo = new Map<string, number>();

// ------------------------------------------------------------------------------
// Utilidades
// ------------------------------------------------------------------------------

const limpiarDni = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const limpiarPin = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const normalizarEmail = (v: unknown) => String(v ?? '').trim().toLowerCase();

export function esEmailAutogeneradoCliente(email?: string | null): boolean {
  if (!email) return true;
  const e = email.toLowerCase().trim();
  return (
    /^cliente_\d+.*@remisesbruno\.com\.ar$/.test(e) ||
    e.endsWith('@cliente.brunoremises.com.ar') ||
    e.endsWith('@empresa.brunoremises.com.ar') ||
    e.endsWith('@cliente.brunoremises.local') ||
    e.endsWith('@bruno.local') ||
    e.endsWith('@appremises.com')
  );
}

/** El PIN es "propio" si no es ninguno de los valores por defecto ni el propio DNI. */
async function tienePinPropio(passwordHash: string, dni: string): Promise<boolean> {
  for (const def of [...PINES_POR_DEFECTO, dni]) {
    if (def && (await bcrypt.compare(def, passwordHash))) return false;
  }
  return true;
}

function enmascararEmail(email: string): string {
  const [usuario, dominio] = email.split('@');
  if (!dominio) return email;
  const visible = usuario.slice(0, Math.min(2, usuario.length));
  return `${visible}${'*'.repeat(Math.max(3, usuario.length - visible.length))}@${dominio}`;
}

function hashCodigo(codigo: string): string {
  return PREFIJO_CODIGO + crypto.createHash('sha256').update(codigo).digest('hex');
}

function estaBloqueado(dni: string): number {
  const reg = intentosPin.get(dni);
  if (!reg) return 0;
  if (reg.bloqueadoHasta > Date.now()) return reg.bloqueadoHasta - Date.now();
  if (reg.bloqueadoHasta) intentosPin.delete(dni);
  return 0;
}

function registrarFalloPin(dni: string): number {
  const reg = intentosPin.get(dni) || { fallos: 0, bloqueadoHasta: 0 };
  reg.fallos += 1;
  if (reg.fallos >= MAX_INTENTOS_PIN) {
    reg.bloqueadoHasta = Date.now() + BLOQUEO_PIN_MS;
  }
  intentosPin.set(dni, reg);
  return Math.max(0, MAX_INTENTOS_PIN - reg.fallos);
}

const CLIENTE_INCLUDE = {
  user: true,
  remiseria: {
    select: {
      id: true,
      nombreFantasia: true,
      telefono: true,
      direccion: true,
      valorKm: true,
      bajadaBandera: true,
    },
  },
} as const;

async function emitirSesion(res: Response, cliente: any, message: string, status = 200) {
  const jwtSecret = process.env.JWT_SECRET;
  const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET;
  if (!jwtSecret || !jwtRefreshSecret) {
    console.error('JWT secrets not configured');
    return res.status(500).json({ success: false, error: 'Error de configuración del servidor' });
  }

  const user = cliente.user;
  const claims = { id: user.id, email: user.email, rol: user.rol };
  const accessToken = jwt.sign(claims, jwtSecret, { expiresIn: ACCESS_TOKEN_TTL });
  const refreshToken = jwt.sign(claims, jwtRefreshSecret, { expiresIn: REFRESH_TOKEN_TTL });

  const { empresasAdministradas, empresasAutorizadas } = await obtenerContextoEmpresasCliente(
    cliente.id,
    cliente.dni
  );

  const { user: _u, ...clienteSinUser } = cliente;
  const payload = {
    token: accessToken,
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      email: user.email,
      rol: user.rol,
      cliente: {
        ...clienteSinUser,
        empresasAdministradas,
        empresasAutorizadas,
      },
    },
  };

  return res.status(status).json({ success: true, message, data: payload, ...payload });
}

async function emailDisponible(email: string, exceptoUserId?: string): Promise<boolean> {
  const [user, cliente] = await Promise.all([
    prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } }),
    prisma.cliente.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { userId: true } }),
  ]);
  if (user && user.id !== exceptoUserId) return false;
  if (cliente && cliente.userId !== exceptoUserId) return false;
  return true;
}

function validarPinNuevo(pin: string): string | null {
  if (!/^\d{4,6}$/.test(pin)) return 'El PIN debe tener entre 4 y 6 números';
  if (PINES_POR_DEFECTO.includes(pin)) return 'Elegí un PIN distinto de 123456';
  return null;
}

async function buscarClientePorDni(dni: string) {
  return prisma.cliente.findUnique({ where: { dni }, include: CLIENTE_INCLUDE });
}

/** Deja constancia de que el pasajero aceptó los Términos y Condiciones (versión vigente en la app). */
async function registrarAceptacionTerminos(req: Request, userId: string, email: string) {
  if (req.body?.aceptaTerminos !== true) return;
  const version = String(req.body?.versionTerminos ?? '').slice(0, 20) || null;
  try {
    await prisma.appUsage.create({
      data: {
        userId,
        userEmail: email,
        action: 'CLIENTE_ACEPTA_TERMINOS',
        details: JSON.stringify({ version }),
        ipAddress: req.ip,
        userAgent: req.get('User-Agent') || null,
      },
    });
  } catch {}
}

const ESTADOS_VIAJE_EN_CURSO = ['PENDIENTE', 'ACEPTADO', 'EN_CAMINO', 'EN_CURSO'] as const;

// ------------------------------------------------------------------------------
// Endpoints públicos (App de Clientes)
// ------------------------------------------------------------------------------

export const clienteAccesoController = {
  /** POST /api/auth/cliente/estado  { dni } */
  async estado(req: Request, res: Response) {
    try {
      const dni = limpiarDni(req.body?.dni);
      if (!/^\d{7,8}$/.test(dni)) {
        return res.status(400).json({ success: false, error: 'Ingresá un DNI válido (7 u 8 números)' });
      }

      const cliente = await buscarClientePorDni(dni);
      if (!cliente || !cliente.user) {
        return res.json({ success: true, data: { estado: 'NUEVO' } });
      }
      if (!cliente.activo || !cliente.user.activo) {
        return res.status(403).json({
          success: false,
          code: 'CUENTA_INACTIVA',
          error: 'Tu cuenta está deshabilitada. Comunicate con la remisería.',
        });
      }

      const [conPin, cantHuellas] = await Promise.all([
        tienePinPropio(cliente.user.passwordHash, dni),
        prisma.webAuthnCredencial.count({ where: { userId: cliente.userId } }),
      ]);
      return res.json({
        success: true,
        // Sin el nombre: este endpoint es público y no debe revelar de quién es un DNI
        data: { estado: conPin ? 'CON_PIN' : 'SIN_PIN', tieneHuella: cantHuellas > 0 },
      });
    } catch (error) {
      console.error('Error en estado de cliente:', error);
      return res.status(500).json({ success: false, error: 'Error al consultar tu cuenta' });
    }
  },

  /** POST /api/auth/cliente/login  { dni, pin } */
  async login(req: Request, res: Response) {
    try {
      const dni = limpiarDni(req.body?.dni ?? req.body?.identificador);
      const pin = limpiarPin(req.body?.pin);
      if (!/^\d{7,8}$/.test(dni) || !pin) {
        return res.status(400).json({ success: false, error: 'Ingresá tu DNI y tu PIN' });
      }

      const restante = estaBloqueado(dni);
      if (restante) {
        const minutos = Math.ceil(restante / 60000);
        return res.status(429).json({
          success: false,
          code: 'PIN_BLOQUEADO',
          error: `Demasiados intentos. Probá de nuevo en ${minutos} min o creá un PIN nuevo con "Olvidé mi PIN".`,
        });
      }

      const cliente = await buscarClientePorDni(dni);
      if (!cliente || !cliente.user) {
        return res.status(404).json({ success: false, code: 'CLIENTE_NO_ENCONTRADO', error: 'No encontramos una cuenta con ese DNI' });
      }
      if (!cliente.activo || !cliente.user.activo) {
        return res.status(403).json({ success: false, code: 'CUENTA_INACTIVA', error: 'Tu cuenta está deshabilitada. Comunicate con la remisería.' });
      }
      if (!(await tienePinPropio(cliente.user.passwordHash, dni))) {
        return res.status(409).json({ success: false, code: 'SIN_PIN', error: 'Antes de entrar tenés que crear tu PIN' });
      }

      const ok = await bcrypt.compare(pin, cliente.user.passwordHash);
      if (!ok) {
        const quedan = registrarFalloPin(dni);
        return res.status(401).json({
          success: false,
          code: quedan === 0 ? 'PIN_BLOQUEADO' : 'PIN_INCORRECTO',
          error:
            quedan === 0
              ? 'PIN incorrecto. Bloqueamos el ingreso por 15 minutos. Podés crear un PIN nuevo con "Olvidé mi PIN".'
              : `PIN incorrecto. Te quedan ${quedan} intento${quedan === 1 ? '' : 's'}.`,
        });
      }

      intentosPin.delete(dni);
      return await emitirSesion(res, cliente, `¡Hola ${cliente.nombre}!`);
    } catch (error) {
      console.error('Error en login de cliente:', error);
      return res.status(500).json({ success: false, error: 'Error al ingresar' });
    }
  },

  /** POST /api/auth/cliente/registro  { dni, codigoDni, telefono, email, pin, direccion? } */
  async registro(req: Request, res: Response) {
    try {
      const dniIngresado = limpiarDni(req.body?.dni);
      const parsedDni = parsearCodigoDni(req.body?.codigoDni);
      if (!parsedDni) {
        return res.status(400).json({
          success: false,
          code: 'DNI_BARCODE_INVALIDO',
          error: 'Escaneá el código de barras que trae el frente de tu DNI para validar tu cuenta.',
        });
      }
      if (dniIngresado && parsedDni.dni !== dniIngresado) {
        return res.status(400).json({
          success: false,
          code: 'DNI_NO_COINCIDE',
          error: 'El código de barras escaneado corresponde a otro DNI. Verificá que sea tu documento.',
        });
      }

      const dni = parsedDni.dni;
      const nombre = parsedDni.nombre;
      const apellido = parsedDni.apellido;
      const telefono = String(req.body?.telefono ?? '').replace(/\D/g, '');
      const email = normalizarEmail(req.body?.email);
      const pin = limpiarPin(req.body?.pin);
      const direccion = String(req.body?.direccion ?? '').trim();

      if (!/^\d{8,15}$/.test(telefono)) return res.status(400).json({ success: false, error: 'Ingresá un celular válido (al menos 8 números)' });
      if (!EMAIL_REGEX.test(email) || esEmailAutogeneradoCliente(email)) return res.status(400).json({ success: false, error: 'Ingresá un correo válido' });
      const errorPin = validarPinNuevo(pin);
      if (errorPin) return res.status(400).json({ success: false, error: errorPin });

      if (await prisma.cliente.findUnique({ where: { dni }, select: { id: true } })) {
        return res.status(409).json({
          success: false,
          code: 'DNI_EXISTENTE',
          error: 'Ya hay una cuenta con ese DNI. Ingresá con tu PIN.',
        });
      }
      if (!(await emailDisponible(email))) {
        return res.status(409).json({
          success: false,
          code: 'EMAIL_EN_USO',
          error: 'Ese correo ya está usado en otra cuenta. Usá otro o escribí a la remisería.',
        });
      }

      const passwordHash = await bcrypt.hash(pin, 10);
      const remiseria = await prisma.remiseria.findFirst({ where: { estado: true }, select: { id: true } });

      const creado = await prisma.$transaction(async (tx: any) => {
        const user = await tx.user.create({ data: { email, passwordHash, rol: 'CLIENTE' } });
        return tx.cliente.create({
          data: {
            nombre,
            apellido,
            dni,
            telefono,
            email,
            direccion: direccion || 'Chivilcoy, Buenos Aires',
            fechaNacimiento: parsedDni.fechaNacimiento,
            genero: parsedDni.genero,
            userId: user.id,
            remiseriaId: remiseria?.id || null,
          },
          include: CLIENTE_INCLUDE,
        });
      });

      await registrarAceptacionTerminos(req, creado.userId, email);
      return await emitirSesion(res, creado, '¡Cuenta creada! Ya podés pedir tu remís', 201);
    } catch (error: any) {
      if (error?.code === 'P2002') {
        return res.status(409).json({ success: false, error: 'El DNI o el correo ya están registrados' });
      }
      console.error('Error en registro de cliente:', error);
      return res.status(500).json({ success: false, error: 'Error al crear la cuenta' });
    }
  },

  /** POST /api/auth/cliente/activar  { dni, email, pin }  (cuenta existente sin PIN propio) */
  async activar(req: Request, res: Response) {
    try {
      const dni = limpiarDni(req.body?.dni);
      const email = normalizarEmail(req.body?.email);
      const pin = limpiarPin(req.body?.pin);

      if (!/^\d{7,8}$/.test(dni)) return res.status(400).json({ success: false, error: 'DNI inválido' });
      if (!EMAIL_REGEX.test(email) || esEmailAutogeneradoCliente(email)) return res.status(400).json({ success: false, error: 'Ingresá un correo válido' });
      const errorPin = validarPinNuevo(pin);
      if (errorPin) return res.status(400).json({ success: false, error: errorPin });

      const cliente = await buscarClientePorDni(dni);
      if (!cliente || !cliente.user) {
        return res.status(404).json({ success: false, code: 'CLIENTE_NO_ENCONTRADO', error: 'No encontramos una cuenta con ese DNI' });
      }
      if (!cliente.activo || !cliente.user.activo) {
        return res.status(403).json({ success: false, code: 'CUENTA_INACTIVA', error: 'Tu cuenta está deshabilitada. Comunicate con la remisería.' });
      }
      if (await tienePinPropio(cliente.user.passwordHash, dni)) {
        return res.status(409).json({ success: false, code: 'YA_TIENE_PIN', error: 'Esta cuenta ya tiene PIN. Ingresá con él o usá "Olvidé mi PIN".' });
      }
      if (!(await emailDisponible(email, cliente.userId))) {
        return res.status(409).json({
          success: false,
          code: 'EMAIL_EN_USO',
          error: 'Ese correo ya está usado en otra cuenta. Usá otro o escribí a la remisería.',
        });
      }

      const passwordHash = await bcrypt.hash(pin, 10);
      await prisma.$transaction([
        prisma.user.update({ where: { id: cliente.userId }, data: { email, passwordHash } }),
        prisma.cliente.update({ where: { id: cliente.id }, data: { email } }),
      ]);

      const actualizado = await buscarClientePorDni(dni);
      intentosPin.delete(dni);
      await registrarAceptacionTerminos(req, cliente.userId, email);
      return await emitirSesion(res, actualizado, `¡Listo ${cliente.nombre}! Tu cuenta quedó activada`);
    } catch (error: any) {
      if (error?.code === 'P2002') {
        return res.status(409).json({ success: false, code: 'EMAIL_EN_USO', error: 'Ese correo ya está usado en otra cuenta' });
      }
      console.error('Error activando cuenta de cliente:', error);
      return res.status(500).json({ success: false, error: 'Error al activar la cuenta' });
    }
  },

  /** POST /api/auth/cliente/recuperar-pin  { dni } → envía un código de 6 dígitos al correo */
  async recuperarPin(req: Request, res: Response) {
    try {
      const dni = limpiarDni(req.body?.dni);
      if (!/^\d{7,8}$/.test(dni)) return res.status(400).json({ success: false, error: 'DNI inválido' });

      const cliente = await buscarClientePorDni(dni);
      if (!cliente || !cliente.user) {
        return res.status(404).json({ success: false, code: 'CLIENTE_NO_ENCONTRADO', error: 'No encontramos una cuenta con ese DNI' });
      }

      const email = cliente.user.email;
      if (esEmailAutogeneradoCliente(email)) {
        return res.status(409).json({
          success: false,
          code: 'SIN_EMAIL',
          error: 'Tu cuenta no tiene un correo cargado. Escribí a la remisería para recuperar el acceso.',
        });
      }

      const user = cliente.user;
      const pendiente =
        user.resetPasswordToken?.startsWith(PREFIJO_CODIGO) && user.resetPasswordExpires
          ? user.resetPasswordExpires.getTime() - CODIGO_TTL_MS
          : 0;
      if (pendiente && Date.now() - pendiente < CODIGO_REENVIO_MS) {
        const seg = Math.ceil((CODIGO_REENVIO_MS - (Date.now() - pendiente)) / 1000);
        return res.status(429).json({ success: false, error: `Esperá ${seg} segundos para pedir otro código` });
      }

      const codigo = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
      await prisma.user.update({
        where: { id: user.id },
        data: {
          resetPasswordToken: hashCodigo(codigo),
          resetPasswordExpires: new Date(Date.now() + CODIGO_TTL_MS),
        },
      });
      intentosCodigo.delete(dni);

      try {
        await sendClientePinResetCode(email, cliente.nombre, codigo);
      } catch {
        return res.status(502).json({
          success: false,
          code: 'EMAIL_NO_ENVIADO',
          error: 'No pudimos enviar el correo. Probá en unos minutos o escribí a la remisería.',
        });
      }

      return res.json({
        success: true,
        message: `Te enviamos un código a ${enmascararEmail(email)}`,
        data: { emailEnmascarado: enmascararEmail(email) },
      });
    } catch (error) {
      console.error('Error en recuperar PIN de cliente:', error);
      return res.status(500).json({ success: false, error: 'Error al enviar el código' });
    }
  },

  /** POST /api/auth/cliente/restablecer-pin  { dni, codigo, pin } */
  async restablecerPin(req: Request, res: Response) {
    try {
      const dni = limpiarDni(req.body?.dni);
      const codigo = String(req.body?.codigo ?? '').replace(/\D/g, '');
      const pin = limpiarPin(req.body?.pin);

      if (!/^\d{7,8}$/.test(dni) || !/^\d{6}$/.test(codigo)) {
        return res.status(400).json({ success: false, error: 'Ingresá el código de 6 números que te llegó por correo' });
      }
      const errorPin = validarPinNuevo(pin);
      if (errorPin) return res.status(400).json({ success: false, error: errorPin });

      const cliente = await buscarClientePorDni(dni);
      const user = cliente?.user;
      if (!cliente || !user || !user.resetPasswordToken?.startsWith(PREFIJO_CODIGO) || !user.resetPasswordExpires) {
        return res.status(400).json({ success: false, code: 'CODIGO_INVALIDO', error: 'Pedí un código nuevo' });
      }
      if (user.resetPasswordExpires.getTime() < Date.now()) {
        return res.status(400).json({ success: false, code: 'CODIGO_VENCIDO', error: 'El código venció. Pedí uno nuevo.' });
      }

      const esperado = Buffer.from(user.resetPasswordToken);
      const recibido = Buffer.from(hashCodigo(codigo));
      const coincide = esperado.length === recibido.length && crypto.timingSafeEqual(esperado, recibido);

      if (!coincide) {
        const fallos = (intentosCodigo.get(dni) || 0) + 1;
        intentosCodigo.set(dni, fallos);
        if (fallos >= MAX_INTENTOS_CODIGO) {
          intentosCodigo.delete(dni);
          await prisma.user.update({ where: { id: user.id }, data: { resetPasswordToken: null, resetPasswordExpires: null } });
          return res.status(400).json({ success: false, code: 'CODIGO_INVALIDO', error: 'Demasiados intentos. Pedí un código nuevo.' });
        }
        return res.status(400).json({ success: false, code: 'CODIGO_INCORRECTO', error: 'El código no es correcto' });
      }

      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: await bcrypt.hash(pin, 10), resetPasswordToken: null, resetPasswordExpires: null },
      });
      intentosCodigo.delete(dni);
      intentosPin.delete(dni);

      const actualizado = await buscarClientePorDni(dni);
      return await emitirSesion(res, actualizado, '¡PIN actualizado!');
    } catch (error) {
      console.error('Error restableciendo PIN de cliente:', error);
      return res.status(500).json({ success: false, error: 'Error al crear el PIN nuevo' });
    }
  },

  /**
   * POST /api/cliente/cuenta/baja  { pin }  (pasajero logueado)
   *
   * Da de baja la cuenta del pasajero. No borra la fila: la anonimiza, porque los viajes
   * hechos se conservan para la contabilidad de la remisería y los choferes. Libera el DNI
   * y el correo (puede volver a registrarse), cancela sus reservas activas, borra sus avisos
   * push y corta la sesión. No se permite con un viaje en curso o con deudas pendientes.
   */
  async darDeBaja(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ success: false, error: 'Usuario no autenticado' });

      const cliente = await prisma.cliente.findUnique({ where: { userId }, include: { user: true } });
      if (!cliente || !cliente.user) {
        return res.status(404).json({ success: false, error: 'No encontramos tu cuenta' });
      }

      const pin = limpiarPin(req.body?.pin);
      if (!pin || !(await bcrypt.compare(pin, cliente.user.passwordHash))) {
        return res.status(400).json({ success: false, code: 'PIN_INCORRECTO', error: 'El PIN no es correcto' });
      }

      const [viajeActivo, deudas, impagos] = await Promise.all([
        prisma.viaje.findFirst({
          where: { clienteId: cliente.id, estado: { in: [...ESTADOS_VIAJE_EN_CURSO] } },
          select: { id: true },
        }),
        prisma.deudaCancelacion.count({ where: { clienteId: cliente.id, estado: 'PENDIENTE' } }),
        prisma.viaje.count({ where: { clienteId: cliente.id, estado: 'IMPAGO' } }),
      ]);
      if (viajeActivo) {
        return res.status(409).json({
          success: false,
          code: 'VIAJE_EN_CURSO',
          error: 'Tenés un viaje pedido o en curso. Esperá a que termine (o cancelalo) para dar de baja la cuenta.',
        });
      }
      if (deudas > 0 || impagos > 0 || (cliente.cuentaCorrienteHabilitada && cliente.saldoCuentaCorriente !== 0)) {
        return res.status(409).json({
          success: false,
          code: 'SALDO_PENDIENTE',
          error: 'Tu cuenta tiene saldos pendientes con la remisería. Comunicate con la central para regularizarlos antes de darla de baja.',
        });
      }

      const emailBaja = `baja_${cliente.userId}@cliente.brunoremises.local`;
      const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);

      await prisma.$transaction([
        prisma.reserva.updateMany({
          where: { clienteId: cliente.id, estado: 'ACTIVA' },
          data: { estado: 'CANCELADA' },
        }),
        prisma.pushSubscription.deleteMany({ where: { userId } }),
        prisma.fcmToken.deleteMany({ where: { userId } }),
        prisma.cliente.update({
          where: { id: cliente.id },
          data: {
            nombre: 'Cuenta',
            apellido: 'dada de baja',
            dni: `BAJA-${cliente.id}`,
            telefono: '',
            email: emailBaja,
            direccion: '',
            genero: null,
            fotoUrl: null,
            direccionesFrecuentes: null,
            observaciones: null,
            activo: false,
          },
        }),
        prisma.user.update({
          where: { id: userId },
          data: {
            email: emailBaja,
            passwordHash,
            activo: false,
            resetPasswordToken: null,
            resetPasswordExpires: null,
          },
        }),
      ]);

      invalidateAuthUserCache(userId);
      intentosPin.delete(cliente.dni);
      intentosCodigo.delete(cliente.dni);

      try {
        await prisma.appUsage.create({
          data: {
            userId,
            userEmail: emailBaja,
            action: 'CLIENTE_BAJA_CUENTA',
            details: JSON.stringify({ clienteId: cliente.id, motivo: String(req.body?.motivo ?? '').slice(0, 300) || null }),
            ipAddress: req.ip,
            userAgent: req.get('User-Agent') || null,
          },
        });
      } catch {}

      return res.json({ success: true, message: 'Tu cuenta fue dada de baja' });
    } catch (error) {
      console.error('Error dando de baja la cuenta del cliente:', error);
      return res.status(500).json({ success: false, error: 'No pudimos dar de baja la cuenta' });
    }
  },

  // ----------------------------------------------------------------------------
  // Endpoints de la central (coordinador / dueño)
  // ----------------------------------------------------------------------------

  /** GET /api/coordinator-dashboard/clientes/acceso/:dni */
  async consultarAcceso(req: AuthenticatedRequest, res: Response) {
    try {
      const dni = limpiarDni(req.params.dni);
      const cliente = await buscarClientePorDni(dni);
      if (!cliente || !cliente.user) {
        return res.status(404).json({ success: false, message: 'No hay un cliente con ese DNI' });
      }
      const email = esEmailAutogeneradoCliente(cliente.user.email) ? null : cliente.user.email;
      return res.json({
        success: true,
        data: {
          id: cliente.id,
          dni: cliente.dni,
          nombre: cliente.nombre,
          apellido: cliente.apellido,
          telefono: cliente.telefono,
          email,
          tienePin: await tienePinPropio(cliente.user.passwordHash, dni),
          bloqueado: estaBloqueado(dni) > 0,
        },
      });
    } catch (error) {
      console.error('Error consultando acceso de cliente:', error);
      return res.status(500).json({ success: false, message: 'Error al consultar el cliente' });
    }
  },

  /** PATCH /api/coordinator-dashboard/clientes/acceso/:dni  { email?, resetearPin? } */
  async actualizarAcceso(req: AuthenticatedRequest, res: Response) {
    try {
      const dni = limpiarDni(req.params.dni);
      const cliente = await buscarClientePorDni(dni);
      if (!cliente || !cliente.user) {
        return res.status(404).json({ success: false, message: 'No hay un cliente con ese DNI' });
      }

      const userData: Record<string, unknown> = {};
      const clienteData: Record<string, unknown> = {};

      if (req.body?.email !== undefined) {
        const email = normalizarEmail(req.body.email);
        if (!EMAIL_REGEX.test(email) || esEmailAutogeneradoCliente(email)) {
          return res.status(400).json({ success: false, message: 'Correo inválido' });
        }
        if (!(await emailDisponible(email, cliente.userId))) {
          return res.status(409).json({ success: false, message: 'Ese correo ya está usado en otra cuenta' });
        }
        userData.email = email;
        clienteData.email = email;
      }

      if (req.body?.resetearPin === true) {
        // Vuelve la cuenta al estado SIN_PIN: el cliente elige uno nuevo la próxima vez que entra.
        userData.passwordHash = await bcrypt.hash(PINES_POR_DEFECTO[0], 10);
        userData.resetPasswordToken = null;
        userData.resetPasswordExpires = null;
        intentosPin.delete(dni);
        intentosCodigo.delete(dni);
      }

      if (!Object.keys(userData).length) {
        return res.status(400).json({ success: false, message: 'No hay cambios para guardar' });
      }

      await prisma.$transaction([
        prisma.user.update({ where: { id: cliente.userId }, data: userData }),
        ...(Object.keys(clienteData).length
          ? [prisma.cliente.update({ where: { id: cliente.id }, data: clienteData })]
          : []),
      ]);

      try {
        await prisma.appUsage.create({
          data: {
            userId: req.user?.id || cliente.userId,
            userEmail: req.user?.email || '',
            action: req.body?.resetearPin === true ? 'CENTRAL_RESET_PIN_CLIENTE' : 'CENTRAL_UPDATE_EMAIL_CLIENTE',
            details: JSON.stringify({ clienteId: cliente.id, dni }),
            ipAddress: req.ip,
            userAgent: req.get('User-Agent') || null,
          },
        });
      } catch {}

      return res.json({ success: true, message: 'Cliente actualizado' });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        return res.status(409).json({ success: false, message: 'Ese correo ya está usado en otra cuenta' });
      }
      console.error('Error actualizando acceso de cliente:', error);
      return res.status(500).json({ success: false, message: 'Error al actualizar el cliente' });
    }
  },
};
