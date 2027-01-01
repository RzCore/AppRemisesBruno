import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { ApiResponse, LoginRequest, RegisterRequest } from '../types';
import { JwtPayload } from 'jsonwebtoken';
import { sendPasswordResetEmail, sendPasswordChangedEmail } from '../lib/mailer';
import { identityVerificationService } from '../services/identityVerificationService';
import { AuthenticatedRequest } from '../types';
import { procesarFotoPerfil } from '../services/r2Storage';

export const login = async (req: Request, res: Response) => {
  try {
    const { ensurePropietariosSchema } = await import('./vehiculoController');
    await ensurePropietariosSchema();
    const { email, password }: LoginRequest = req.body;

    // Buscar usuario
    const user = await prisma.user.findUnique({
      where: { email },
      include: { 
        duenio: {
          include: {
            remiserias: {
              include: {
                remiseria: true
              }
            }
          }
        },
        coordinador: {
          include: {
            remiseria: {
              select: {
                id: true,
                nombreFantasia: true,
                razonSocial: true,
                telefono: true,
                direccion: true
              }
            }
          }
        },
        cliente: {
          include: {
            remiseria: {
              select: {
                id: true,
                nombreFantasia: true,
                razonSocial: true,
                telefono: true,
                direccion: true,
                valorKm: true,
                bajadaBandera: true
              }
            }
          }
        },
        chofer: {
          include: {
            vehiculo: true,
            remiseria: {
              select: {
                id: true,
                nombreFantasia: true,
                razonSocial: true
              }
            }
          }
        }
      }
    });

    // Los pasajeros solo ingresan por /auth/cliente/login (DNI + PIN, con límite de intentos)
    if (!user || !user.activo || user.rol === 'CLIENTE') {
      return res.status(401).json({
        success: false,
        error: 'Credenciales inválidas'
      });
    }

    // Verificar contraseña
    const isValidPassword = await bcrypt.compare(password, user.passwordHash);

    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        error: 'Credenciales inválidas'
      });
    }

    // Generar tokens
    const jwtSecret = process.env.JWT_SECRET;
    const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET;

    if (!jwtSecret || !jwtRefreshSecret) {
      console.error('JWT secrets not configured');
      return res.status(500).json({
        success: false,
        error: 'Error de configuración del servidor'
      });
    }

    const accessToken = jwt.sign(
      { id: user.id, email: user.email, rol: user.rol },
      jwtSecret,
      { expiresIn: '24h' }
    );

    const refreshToken = jwt.sign(
      { id: user.id },
      jwtRefreshSecret,
      { expiresIn: '7d' }
    );

    // Track login activity
    await prisma.appUsage.create({
      data: {
        userId: user.id,
        userEmail: user.email,
        action: 'LOGIN',
        ipAddress: req.ip,
        userAgent: req.get('User-Agent') || null
      }
    });

    const response: ApiResponse = {
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          rol: user.rol,
          duenio: user.duenio,
          coordinador: user.coordinador,
          cliente: user.cliente,
          chofer: user.chofer
        },
        accessToken,
        refreshToken
      },
      message: 'Login exitoso'
    };

    res.json(response);
  } catch (error) {
    console.error('Error en login:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
};

export const register = async (req: Request, res: Response) => {
  try {
    const { email, password, nombre, telefono }: RegisterRequest = req.body;

    // Verificar si el usuario ya existe
    const existingUser = await prisma.user.findUnique({
      where: { email }
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        error: 'El email ya está registrado'
      });
    }

    // Encriptar contraseña
    const saltRounds = 12;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    // Generar tokens
    const jwtSecret = process.env.JWT_SECRET;
    const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET;

    if (!jwtSecret || !jwtRefreshSecret) {
      console.error('JWT secrets not configured');
      return res.status(500).json({
        success: false,
        error: 'Error de configuración del servidor'
      });
    }

    // Crear usuario y dueño en una transacción
    const result = await prisma.$transaction(async (tx: any) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          rol: 'DUENIO'
        }
      });

      const duenio = await tx.duenio.create({
        data: {
          nombre,
          telefono,
          userId: user.id
        }
      });

      return { user, duenio };
    });

    // Generar tokens después de crear el usuario
    const accessToken = jwt.sign(
      { id: result.user.id, email: result.user.email, rol: result.user.rol },
      jwtSecret,
      { expiresIn: '24h' }
    );

    const refreshToken = jwt.sign(
      { id: result.user.id },
      jwtRefreshSecret,
      { expiresIn: '7d' }
    );

    const response: ApiResponse = {
      success: true,
      data: {
        user: {
          id: result.user.id,
          email: result.user.email,
          rol: result.user.rol,
          duenio: result.duenio
        },
        accessToken,
        refreshToken
      },
      message: 'Usuario registrado exitosamente'
    };

    res.status(201).json(response);
  } catch (error) {
    console.error('Error en registro:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
};

const SOLO_LETRAS_REGEX = /^[a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]+$/;

export const registerCliente = async (req: Request, res: Response) => {
  try {
    const { email, password, nombre, apellido, dni, telefono, direccion, fechaNacimiento, fotoUrl } = req.body;

    const cleanDni = String(dni || '').replace(/\D/g, '');
    const cleanTel = String(telefono || '').replace(/\D/g, '');
    const cleanNombre = String(nombre || '').trim();
    const cleanApellido = String(apellido || '').trim();

    if (!/^\d{7,8}$/.test(cleanDni)) {
      return res.status(400).json({
        success: false,
        error: 'El DNI debe contener únicamente números (7 u 8 dígitos)'
      });
    }

    if (cleanNombre.length < 2 || !SOLO_LETRAS_REGEX.test(cleanNombre)) {
      return res.status(400).json({
        success: false,
        error: 'El nombre solo puede contener letras'
      });
    }

    if (cleanApellido.length < 2 || !SOLO_LETRAS_REGEX.test(cleanApellido)) {
      return res.status(400).json({
        success: false,
        error: 'El apellido solo puede contener letras'
      });
    }

    if (!/^\d{8,15}$/.test(cleanTel)) {
      return res.status(400).json({
        success: false,
        error: 'El teléfono debe contener únicamente números (al menos 8 dígitos)'
      });
    }

    // Verificar si el DNI ya existe
    const existingCliente = await prisma.cliente.findUnique({
      where: { dni: cleanDni }
    });

    if (existingCliente && existingCliente.dniVerificado) {
      return res.status(400).json({
        success: false,
        error: 'El DNI ya está registrado'
      });
    }

    // Verificar si el email ya pertenece a otro usuario distinto al pre-registrado
    const existingUser = await prisma.user.findUnique({
      where: { email }
    });

    if (existingUser && (!existingCliente || existingUser.id !== existingCliente.userId)) {
      return res.status(400).json({
        success: false,
        error: 'El email ya está registrado'
      });
    }

    // Encriptar contraseña
    const saltRounds = 12;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    // Generar tokens
    const jwtSecret = process.env.JWT_SECRET;
    const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET;

    if (!jwtSecret || !jwtRefreshSecret) {
      console.error('JWT secrets not configured');
      return res.status(500).json({
        success: false,
        error: 'Error de configuración del servidor'
      });
    }

    // Crear o reclamar/verificar usuario y cliente en una transacción
    const result = await prisma.$transaction(async (tx: any) => {
      if (existingCliente && !existingCliente.dniVerificado) {
        const user = await tx.user.update({
          where: { id: existingCliente.userId },
          data: {
            email,
            passwordHash,
            activo: true
          }
        });

        const cliente = await tx.cliente.update({
          where: { id: existingCliente.id },
          data: {
            nombre: cleanNombre,
            apellido: cleanApellido,
            telefono: cleanTel,
            email,
            direccion,
            fechaNacimiento: new Date(fechaNacimiento),
            fotoUrl: fotoUrl || existingCliente.fotoUrl || null,
            dniVerificado: true,
            activo: true
          }
        });

        return { user, cliente };
      }

      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          rol: 'CLIENTE'
        }
      });

      // Asignar a la remisería activa (Remises Bruno)
      let targetRemiseriaId = req.body.remiseriaId;
      if (!targetRemiseriaId) {
        const activeRemiseria = await tx.remiseria.findFirst({
          where: { estado: true }
        });
        targetRemiseriaId = activeRemiseria?.id || null;
      }

      const cliente = await tx.cliente.create({
        data: {
          nombre: cleanNombre,
          apellido: cleanApellido,
          dni: cleanDni,
          dniVerificado: true,
          telefono: cleanTel,
          email,
          direccion,
          fechaNacimiento: new Date(fechaNacimiento),
          fotoUrl: fotoUrl || null,
          userId: user.id,
          remiseriaId: targetRemiseriaId
        }
      });

      return { user, cliente };
    });

    if (fotoUrl !== undefined && fotoUrl !== null && String(fotoUrl).trim() !== '') {
      try {
        const finalFotoUrl = await procesarFotoPerfil(fotoUrl, {
          folder: 'clientes',
          entityId: result.cliente.id,
          previousUrl: existingCliente?.fotoUrl,
        });
        if (finalFotoUrl !== result.cliente.fotoUrl) {
          await prisma.cliente.update({
            where: { id: result.cliente.id },
            data: { fotoUrl: finalFotoUrl },
          });
          result.cliente.fotoUrl = finalFotoUrl;
        }
      } catch (r2Err) {
        console.warn('[registerCliente] No se pudo procesar fotoUrl en R2:', r2Err);
      }
    }

    // Generar tokens después de crear el usuario
    const accessToken = jwt.sign(
      { id: result.user.id, email: result.user.email, rol: result.user.rol },
      jwtSecret,
      { expiresIn: '24h' }
    );

    const refreshToken = jwt.sign(
      { id: result.user.id },
      jwtRefreshSecret,
      { expiresIn: '7d' }
    );

    const response: ApiResponse = {
      success: true,
      data: {
        user: {
          id: result.user.id,
          email: result.user.email,
          rol: result.user.rol,
          cliente: result.cliente
        },
        accessToken,
        refreshToken
      },
      message: 'Cliente registrado exitosamente'
    };

    res.status(201).json(response);
  } catch (error) {
    console.error('Error en registro de cliente:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
};

export const refreshToken = async (req: Request, res: Response) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        error: 'Refresh token requerido'
      });
    }

    const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET;
    const jwtSecret = process.env.JWT_SECRET;

    if (!jwtRefreshSecret || !jwtSecret) {
      console.error('JWT secrets not configured');
      return res.status(500).json({
        success: false,
        error: 'Error de configuración del servidor'
      });
    }

    // Soporte para sesión de Demo Fallback ÚNICAMENTE en desarrollo local
    if (refreshToken === 'demo-refresh-token' && process.env.NODE_ENV !== 'production') {
      return res.json({
        success: true,
        data: {
          accessToken: 'demo-access-token'
        }
      });
    }

    // Verificar refresh token
    const decoded = jwt.verify(refreshToken, jwtRefreshSecret) as { id: string };

    
    // Buscar usuario
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      include: { 
        duenio: true, 
        cliente: true, 
        coordinador: true,
        chofer: {
          include: {
            vehiculo: true
          }
        }
      }
    });

    if (!user || !user.activo) {
      return res.status(401).json({
        success: false,
        error: 'Usuario no encontrado o inactivo'
      });
    }

    // Generar nuevo access token
    const newAccessToken = jwt.sign(
      { id: user.id, email: user.email, rol: user.rol },
      jwtSecret,
      { expiresIn: '24h' }
    );

    // Pasajeros: sesión deslizante de 90 días (cada uso de la app la renueva)
    const newRefreshToken =
      user.rol === 'CLIENTE'
        ? jwt.sign({ id: user.id, email: user.email, rol: user.rol }, jwtRefreshSecret, { expiresIn: '90d' })
        : undefined;

    const response: ApiResponse = {
      success: true,
      data: {
        accessToken: newAccessToken,
        ...(newRefreshToken ? { refreshToken: newRefreshToken } : {})
      },
      message: 'Token renovado exitosamente'
    };

    res.json(response);
  } catch (error) {
    console.error('Error en refresh token:', error);
    res.status(401).json({
      success: false,
      error: 'Refresh token inválido'
    });
  }
}; 

// Validar token
export const validateToken = async (req: Request, res: Response) => {
  try {
    const token = req.headers.authorization?.replace('Bearer ', '');
    
    if (!token) {
      return res.status(401).json({ 
        success: false, 
        error: 'Token no proporcionado' 
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as JwtPayload;
    
    // Buscar el usuario en la base de datos
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      include: {
        duenio: true,
        coordinador: true,
        cliente: true,
        chofer: {
          include: {
            vehiculo: true
          }
        }
      }
    });

    if (!user || !user.activo) {
      return res.status(401).json({ 
        success: false, 
        error: 'Usuario no encontrado o inactivo' 
      });
    }

    // Retornar información del usuario sin la contraseña
    const { passwordHash, ...userWithoutPassword } = user;
    
    res.json({
      success: true,
      data: {
        user: userWithoutPassword,
        valid: true
      }
    });
  } catch (error) {
    console.error('Error validando token:', error);
    res.status(401).json({ 
      success: false, 
      error: 'Token inválido' 
    });
  }
}; 

// Solicitar recuperación de contraseña (exclusivo Choferes, Coordinadores y Dueño/Admin)
export const forgotPassword = async (req: Request, res: Response) => {
  try {
    const rawEmail = req.body?.email;

    if (!rawEmail || typeof rawEmail !== 'string') {
      return res.status(400).json({ success: false, error: 'El email es requerido' });
    }

    const emailNorm = rawEmail.trim().toLowerCase();

    // Buscar usuario de personal activo (respuesta genérica por seguridad)
    const user = await prisma.user.findFirst({
      where: {
        email: { equals: emailNorm, mode: 'insensitive' },
      },
    });

    const staffRoles = ['CHOFER', 'COORDINADOR', 'DUENIO', 'ADMIN'];

    if (user && user.activo && staffRoles.includes(user.rol)) {
      // Generar token seguro
      const token = crypto.randomBytes(32).toString('hex');
      const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hora

      await prisma.user.update({
        where: { id: user.id },
        data: {
          resetPasswordToken: token,
          resetPasswordExpires: expires,
        },
      });

      // Determinar subdominio exacto según el rol del usuario o el origen de la petición
      const reqOrigin = req.headers.origin;
      const isAllowedOrigin =
        reqOrigin &&
        (/^https:\/\/(choferes|coordinacion|coordinador|admin|duenio)\.brunoremises\.com\.ar$/i.test(reqOrigin) ||
          /^http:\/\/localhost:\d+$/i.test(reqOrigin));

      const roleProdSubdomain =
        user.rol === 'CHOFER'
          ? 'https://choferes.brunoremises.com.ar'
          : user.rol === 'COORDINADOR'
          ? 'https://coordinacion.brunoremises.com.ar'
          : 'https://admin.brunoremises.com.ar';

      const frontendUrl =
        (isAllowedOrigin ? reqOrigin : null) ||
        process.env.FRONTEND_INTERNO_URL ||
        (process.env.NODE_ENV === 'production' ? roleProdSubdomain : 'http://localhost:3002');

      const resetUrl = `${frontendUrl}/reset-password?token=${token}`;

      const rolLabel =
        user.rol === 'CHOFER'
          ? 'Portal Choferes'
          : user.rol === 'COORDINADOR'
          ? 'Central de Coordinación'
          : 'Administración / Dueño';

      await sendPasswordResetEmail(user.email, resetUrl, rolLabel);
    }

    res.json({
      success: true,
      message: 'Si el email existe en nuestro sistema, recibirás un link para restablecer tu contraseña.',
    });
  } catch (error) {
    console.error('Error en forgotPassword:', error);
    res.status(500).json({ success: false, error: 'Error al enviar el correo de recuperación. Verificá que tu email sea válido.' });
  }
};

// Restablecer contraseña con token
export const resetPassword = async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body;

    if (!token || !password) {
      return res.status(400).json({ success: false, error: 'Token y contraseña son requeridos' });
    }

    if (password.length < 6) {
      return res.status(400).json({ success: false, error: 'La contraseña debe tener al menos 6 caracteres' });
    }

    // Buscar usuario con token válido y no expirado
    const user = await prisma.user.findFirst({
      where: {
        resetPasswordToken: token,
        resetPasswordExpires: { gt: new Date() },
      },
    });

    if (!user) {
      return res.status(400).json({
        success: false,
        error: 'El link de recuperación es inválido o ha expirado.',
      });
    }

    // Hashear nueva contraseña y limpiar token
    const passwordHash = await bcrypt.hash(password, 12);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        resetPasswordToken: null,
        resetPasswordExpires: null,
      },
    });

    sendPasswordChangedEmail(user.email).catch(() => {});

    res.json({ success: true, message: 'Contraseña restablecida exitosamente. Ya podés iniciar sesión.' });
  } catch (error) {
    console.error('Error en resetPassword:', error);
    res.status(500).json({ success: false, error: 'Error interno del servidor' });
  }
};

// Cambiar contraseña estando autenticado (Choferes, Coordinadores y Dueño)
export const changePassword = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const { currentPassword, newPassword } = req.body;

    if (!userId) {
      return res.status(401).json({ success: false, message: 'No autorizado' });
    }

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Debés ingresar tu contraseña actual y la nueva contraseña',
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'La nueva contraseña debe tener al menos 6 caracteres',
      });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
    }

    const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: 'La contraseña actual ingresada es incorrecta',
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        resetPasswordToken: null,
        resetPasswordExpires: null,
      },
    });

    sendPasswordChangedEmail(user.email).catch(() => {});

    return res.json({
      success: true,
      message: '¡Contraseña actualizada exitosamente!',
    });
  } catch (error) {
    console.error('Error en changePassword:', error);
    return res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
};

/**
 * Consulta y valida la identidad de un titular ante ARCA (ex-AFIP) / ANSES
 * por su número de DNI para registro de choferes, clientes y dueños
 */
export const verificarDni = async (req: Request, res: Response) => {
  try {
    const { dni } = req.params;

    if (!dni) {
      return res.status(400).json({
        success: false,
        error: 'El parámetro DNI es requerido'
      });
    }

    const resultado = await identityVerificationService.verificarPorDni(dni);

    return res.json({
      success: true,
      data: resultado,
      message: resultado.mensaje || 'Identidad verificada exitosamente'
    });
  } catch (error: any) {
    console.error('Error en verificarDni:', error);
    return res.status(400).json({
      success: false,
      error: error.message || 'Error al verificar el DNI ante el padrón oficial'
    });
  }
};

// Login exclusivo para Choferes únicamente con número de DNI (sin contraseña)
export const loginChofer = async (req: Request, res: Response) => {
  try {
    const rawDni = String(req.body?.dni || '').trim();
    const cleanDni = rawDni.replace(/\D/g, '');

    if (!cleanDni || cleanDni.length < 6 || cleanDni.length > 10) {
      return res.status(400).json({
        success: false,
        message: 'Ingresá un número de DNI válido (sin puntos ni espacios).',
      });
    }

    // Buscar chofer tolerando DNI guardado con o sin puntos
    const formattedDni = cleanDni.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const chofer = await prisma.chofer.findFirst({
      where: {
        OR: [
          { dni: cleanDni },
          { dni: rawDni },
          { dni: formattedDni },
        ],
      },
      include: {
        user: true,
        vehiculo: true,
        remiseria: {
          select: {
            id: true,
            nombreFantasia: true,
            razonSocial: true,
          },
        },
      },
    });

    if (!chofer) {
      return res.status(401).json({
        success: false,
        message: 'No encontramos ningún chofer registrado con ese DNI.',
      });
    }

    if (chofer.estado === 'DADO_DE_BAJA') {
      return res.status(403).json({
        success: false,
        message: 'Tu cuenta de chofer se encuentra dada de baja. Contactá a la agencia.',
      });
    }

    if (chofer.estado === 'SUSPENDIDO') {
      return res.status(403).json({
        success: false,
        message: 'Tu cuenta de chofer se encuentra suspendida. Contactá a la agencia.',
      });
    }

    if (chofer.estado === 'RECHAZADO') {
      return res.status(403).json({
        success: false,
        message: `Tu solicitud fue rechazada.${chofer.motivoRechazo ? ' Motivo: ' + chofer.motivoRechazo : ''}`,
      });
    }

    const user = chofer.user;
    if (!user || !user.activo) {
      return res.status(401).json({
        success: false,
        message: 'Tu usuario no está activo en el sistema. Contactá a la agencia.',
      });
    }

    const jwtSecret = process.env.JWT_SECRET;
    const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET;
    if (!jwtSecret || !jwtRefreshSecret) {
      console.error('JWT secrets not configured');
      return res.status(500).json({
        success: false,
        message: 'Error de configuración del servidor',
      });
    }

    const accessToken = jwt.sign(
      { id: user.id, email: user.email, rol: user.rol },
      jwtSecret,
      { expiresIn: '24h' }
    );

    const refreshToken = jwt.sign(
      { id: user.id },
      jwtRefreshSecret,
      { expiresIn: '7d' }
    );

    await prisma.appUsage.create({
      data: {
        userId: user.id,
        userEmail: user.email,
        action: 'LOGIN_CHOFER_DNI',
        details: JSON.stringify({ choferId: chofer.id, numeroChofer: chofer.numeroChofer, dni: cleanDni }),
        ipAddress: req.ip,
        userAgent: req.get('User-Agent') || null,
      },
    });

    const { user: _omitUser, ...choferData } = chofer;

    return res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          rol: user.rol,
          chofer: choferData,
        },
        accessToken,
        refreshToken,
      },
      message: 'Login exitoso',
    });
  } catch (error) {
    console.error('Error en loginChofer:', error);
    return res.status(500).json({
      success: false,
      message: 'Error interno del servidor',
    });
  }
};