import { Response } from 'express';
import { normalizarDatosTransferencia } from '../lib/datosTransferencia';
import { prisma } from '../lib/prisma';
import { getCoordinadorByUserId } from '../lib/coordinadorLookupCache';
import { getDuenioRemiseriasInfo } from '../lib/duenioLookupCache';
import { AuthenticatedRequest } from '../types';
import bcrypt from 'bcryptjs';
import { evaluarDocumentacionChoferYVehiculo, emitirAlertaDocumentacionSiCorresponde } from '../services/documentacionService';
import {
  esParBloqueado,
  normalizarTelefonoBloqueo,
  obtenerBloqueosActivosRemiseria,
  verificarBloqueoMutuoDb,
} from '../lib/blockingUtils';
import { getIO, limpiarGpsChofer, procesarActualizacionGpsChofer } from '../lib/socket';
import { DeudaCancelacionError } from '../services/deudaCancelacionService';
import { esViajeProgramado, formatearFechaHoraArgentina, limiteViajeVigente } from '../lib/viajesAsignados';
import { SELECT_TARIFA_EMPRESA, costoEsperaEmpresa, precioEmpresaParaDistancia } from '../lib/tarifaEmpresa';
import { registrarDireccionConfirmada } from '../services/direccionesConfirmadasService';
import { UMBRAL_LARGA_DISTANCIA_KM, calcularPrecioTarifaNormal } from '../lib/pricingUtils';
import { calcularBaseLiquidacionViaje } from './liquidacionController';

function resolverDistanciaConPasajeroAlFinalizar(params: {
  distanciaExistente: number | null | undefined;
  distanciaGps: number | undefined;
  precioOriginal: number;
  precioFinal?: number;
}): number | undefined {
  const { distanciaExistente, distanciaGps, precioOriginal, precioFinal } = params;
  if (distanciaGps === undefined || !Number.isFinite(distanciaGps) || distanciaGps < 0) {
    return undefined;
  }
  const existente = Number(distanciaExistente || 0);
  if (existente > 0 && distanciaGps < 0.2) {
    return existente;
  }
  if (existente >= UMBRAL_LARGA_DISTANCIA_KM && distanciaGps < UMBRAL_LARGA_DISTANCIA_KM) {
    const precioReducido = precioFinal !== undefined && Number.isFinite(precioFinal) && precioFinal < precioOriginal;
    if (!precioReducido) {
      return existente;
    }
  }
  return distanciaGps;
}

// ============================================================================
// SISTEMA DE TABLAS (COLA FIFO) + DESPACHO POR PROXIMIDAD (A POCAS CUADRAS)
// ============================================================================
interface OfertaViajeState {
  choferOfertadoId: string;
  motivoOferta: 'CERCANIA' | 'TABLA' | 'ENCADENADO';
  puestoTabla: number;
  distanciaMetros: number | null;
  etaTotalEncadenadoMin?: number | null;
  expiraEn: number;
  rechazadosIds: Set<string>;
}

const OFERTA_TIMEOUT_MS = 20000; // 20 segundos para choferes con la app abierta en pantalla
const OFERTA_TIMEOUT_SIN_APP_MS = 8000; // 8 segundos para choferes online en BD sin sesión activa abierta
const HEARTBEAT_ACTIVO_MS = 20000; // 20 segundos máximo sin latido para detectar sesión activa en navegador
const RADIO_CERCANIA_METROS = 600; // ~5 a 6 cuadras del pedido
const VENTAJA_MINIMA_CERCANIA_METROS = 250; // Al menos 2.5 cuadras más cerca que el #1 de la tabla
const RADIO_FIN_VIAJE_ENCADENADO_METROS = 2000; // Máx. 2 km restantes para terminar viaje EN_CURSO (~4-5 min)
const RADIO_DESTINO_ENCADENADO_METROS = 1500; // Máx. 1.5 km entre el destino del viaje actual y el nuevo pasajero
// Nota de los viajes que la central le pasa al chofer por teléfono y él carga desde su app
// (ej. corte de luz). Se guardan con asignadoPorRol = 'CENTRAL': son de la remisería, no pedidos propios.
const NOTA_VIAJE_CENTRAL = '[Viaje de la central]';
export const ESPERA_GRACIA_SEGUNDOS = 180; // 3 minutos de cortesía luego de llegar a la puerta

export const ofertasViajesMap = new Map<string, OfertaViajeState>();
export const choferHeartbeatMap = new Map<string, number>();

type EventoOfertaInput =
  | {
      tipo: 'OFRECIDO';
      choferId: string;
      choferNombre: string;
      numeroChofer?: string | null;
      motivoOferta: string;
      puestoTabla: number;
    }
  | {
      tipo: 'ACEPTADO' | 'EXPIRADO' | 'RECHAZADO';
      choferId: string;
      choferNombre?: string;
      numeroChofer?: string | null;
      motivo?: string | null;
    };

async function registrarEventoOfertaViaje(viajeId: string, evento: EventoOfertaInput) {
  try {
    const actual = await prisma.viaje.findUnique({
      where: { id: viajeId },
      select: { historialOfertas: true },
    });
    if (!actual) return;

    let lista: any[] = [];
    if (actual.historialOfertas) {
      try {
        const parsed = JSON.parse(actual.historialOfertas);
        if (Array.isArray(parsed)) lista = parsed;
      } catch {}
    }

    const ahoraIso = new Date().toISOString();

    if (evento.tipo === 'OFRECIDO') {
      const ultima = lista[lista.length - 1];
      if (ultima && ultima.choferId === evento.choferId && ultima.resultado === 'PENDIENTE') {
        return;
      }
      lista.push({
        choferId: evento.choferId,
        choferNombre: evento.choferNombre,
        numeroChofer: evento.numeroChofer || null,
        motivoOferta: evento.motivoOferta,
        puestoTabla: evento.puestoTabla,
        ofrecidoEn: ahoraIso,
        resultado: 'PENDIENTE',
      });
    } else {
      let idx = -1;
      for (let i = lista.length - 1; i >= 0; i--) {
        if (lista[i]?.choferId === evento.choferId && lista[i]?.resultado === 'PENDIENTE') {
          idx = i;
          break;
        }
      }
      if (idx >= 0) {
        lista[idx] = {
          ...lista[idx],
          resultado: evento.tipo,
          respondidoEn: ahoraIso,
          ...(evento.motivo ? { motivo: evento.motivo } : {}),
        };
      } else {
        let choferNombre = evento.choferNombre;
        let numeroChofer = evento.numeroChofer ?? null;
        if (!choferNombre) {
          const ch = await prisma.chofer.findUnique({
            where: { id: evento.choferId },
            select: { nombre: true, apellido: true, numeroChofer: true },
          });
          if (ch) {
            choferNombre = `${ch.nombre} ${ch.apellido}`.trim();
            numeroChofer = ch.numeroChofer || null;
          }
        }
        lista.push({
          choferId: evento.choferId,
          choferNombre: choferNombre || 'Chofer',
          numeroChofer,
          ofrecidoEn: ahoraIso,
          respondidoEn: ahoraIso,
          resultado: evento.tipo,
          ...(evento.motivo ? { motivo: evento.motivo } : {}),
        });
      }
    }

    await prisma.viaje.update({
      where: { id: viajeId },
      data: { historialOfertas: JSON.stringify(lista) },
    });
  } catch (err) {
    console.warn('Aviso al registrar evento de oferta en viaje:', err);
  }
}
export const viajeEnCaminoAtMap = new Map<string, number>();

function resolverEnCaminoAtMs(viaje: {
  id: string;
  estado?: string;
  updatedAt?: Date | string | null;
}): number | null {
  if (viaje.estado !== 'EN_CAMINO') return null;
  let ts = viajeEnCaminoAtMap.get(viaje.id);
  if (!ts && viaje.updatedAt) {
    const parsed = new Date(viaje.updatedAt).getTime();
    if (Number.isFinite(parsed) && parsed > 0) {
      ts = parsed;
      viajeEnCaminoAtMap.set(viaje.id, ts);
    }
  }
  return ts ?? null;
}

async function resolverChoferFallbackId(): Promise<string | undefined> {
  // 1) Priorizar chofer que actualmente tenga un viaje activo en curso (excluyendo ART programados en ACEPTADO)
  const viajeActivo = await prisma.viaje.findFirst({
    where: {
      choferId: { not: null },
      OR: [
        { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
        { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } },
      ],
    },
    orderBy: { updatedAt: 'desc' },
    select: { choferId: true },
  });
  if (viajeActivo?.choferId) return viajeActivo.choferId;

  // 2) Priorizar chofer con heartbeat activo en la app
  const ahora = Date.now();
  let mejorHeartbeatChoferId: string | undefined;
  let mejorTs = 0;
  for (const [id, ts] of choferHeartbeatMap.entries()) {
    if (ahora - ts <= HEARTBEAT_ACTIVO_MS && ts > mejorTs) {
      mejorTs = ts;
      mejorHeartbeatChoferId = id;
    }
  }
  if (mejorHeartbeatChoferId) return mejorHeartbeatChoferId;

  // 3) Priorizar chofer en Parada Virtual / Tabla
  const enTabla = await prisma.chofer.findFirst({
    where: { estado: 'ACTIVO', isOnline: true, enParadaVirtual: true },
    orderBy: { paradaVirtualIngreso: 'asc' },
    select: { id: true },
  });
  if (enTabla?.id) return enTabla.id;

  // 4) Fallback general
  const fallback =
    (await prisma.chofer.findFirst({
      where: { estado: 'ACTIVO', isOnline: true },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    })) ||
    (await prisma.chofer.findFirst({
      where: { estado: 'ACTIVO' },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    }));
  return fallback?.id;
}

function calcularDistanciaMetros(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000; // Radio de la Tierra en metros
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function parsearCoordenadasOrigen(origenDetallado?: string | null): { lat: number; lng: number } | null {
  if (!origenDetallado) return null;
  try {
    if (origenDetallado.startsWith('{')) {
      const obj = JSON.parse(origenDetallado);
      if (obj.lat && obj.lng) return { lat: parseFloat(obj.lat), lng: parseFloat(obj.lng) };
    }
    const parts = origenDetallado.split(',');
    if (parts.length >= 2) {
      const lat = parseFloat(parts[0].trim());
      const lng = parseFloat(parts[1].trim());
      if (!isNaN(lat) && !isNaN(lng)) return { lat, lng };
    }
  } catch {
    // ignore
  }
  return null;
}

function estaChoferEnPausa(observaciones?: string | null): boolean {
  if (!observaciones || !observaciones.startsWith('{')) return false;
  try {
    const obs = JSON.parse(observaciones);
    return Boolean(obs.enPausa);
  } catch {
    return false;
  }
}

/**
 * Al terminar un viaje (COMPLETADO o IMPAGO): si el chofer tiene un viaje encadenado ACEPTADO en cola,
 * lo devuelve para que pase a ser su viaje activo; si no, lo reingresa a la Tabla:
 *  - al FINAL (caso normal), o
 *  - en el puesto #1 (`alPrincipio`), p. ej. cuando el pasajero no pagó: el chofer no cobró ese viaje,
 *    así que recupera su lugar para salir primero.
 */
async function liberarChoferTrasFinViaje(
  choferId: string,
  viajeId: string,
  opciones: { alPrincipio?: boolean; remiseriaId?: string } = {}
) {
  ofertasViajesMap.delete(viajeId);
  const siguienteViajeEncadenado = await prisma.viaje.findFirst({
    where: {
      choferId,
      estado: 'ACEPTADO',
      artEmpresaId: null,
      id: { not: viajeId },
    },
    include: {
      cliente: {
        select: {
          id: true,
          nombre: true,
          apellido: true,
          telefono: true,
          fotoUrl: true,
        },
      },
      vehiculo: {
        select: {
          id: true,
          patente: true,
          marca: true,
          modelo: true,
          color: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  if (!siguienteViajeEncadenado) {
    // La Tabla se ordena por paradaVirtualIngreso ASC: para quedar #1 basta con ingresar
    // un segundo antes que el chofer que hoy encabeza la parada de su remisería.
    let ingreso = new Date();
    if (opciones.alPrincipio && opciones.remiseriaId) {
      const primero = await prisma.chofer.findFirst({
        where: {
          remiseriaId: opciones.remiseriaId,
          enParadaVirtual: true,
          paradaVirtualIngreso: { not: null },
          id: { not: choferId },
        },
        orderBy: { paradaVirtualIngreso: 'asc' },
        select: { paradaVirtualIngreso: true },
      });
      const masAntiguo = Math.min(Date.now(), primero?.paradaVirtualIngreso?.getTime() ?? Date.now());
      ingreso = new Date(masAntiguo - 1000);
    }
    await prisma.chofer.update({
      where: { id: choferId },
      data: {
        enParadaVirtual: true,
        paradaVirtualIngreso: ingreso,
      },
    });
    if (opciones.alPrincipio) {
      try {
        const { invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(choferId);
      } catch {}
    }
  }
  return siguienteViajeEncadenado;
}

/** Emite por socket el viaje encadenado que se activa o el reingreso del chofer a la Tabla. */
function emitirLiberacionChofer(ioInstance: any, remiseriaId: string, choferId: string | null, siguienteViajeEncadenado: any) {
  if (siguienteViajeEncadenado) {
    ioInstance.to(remiseriaId).emit('viaje_estado_actualizado', {
      viajeId: siguienteViajeEncadenado.id,
      estado: 'ACEPTADO',
      choferFinalizandoViajeAnterior: false,
      mensaje: '¡Tu chofer ya finalizó su viaje anterior y se dirige hacia vos!',
      viaje: {
        ...siguienteViajeEncadenado,
        choferFinalizandoViajeAnterior: false,
      },
    });
  } else {
    ioInstance.to(remiseriaId).emit('parada_virtual_actualizada', {
      choferId,
      accion: 'INGRESO_FIN_VIAJE',
    });
  }
}

async function resolverChoferIdDeUsuario(req: AuthenticatedRequest): Promise<string | null> {
  if (req.user?.chofer?.id) return req.user.chofer.id;
  if (!req.user?.id) return null;
  const ch = await prisma.chofer.findFirst({ where: { userId: req.user.id }, select: { id: true } });
  return ch?.id || null;
}

// Avisa en vivo a los dos choferes (el que cobró y el dueño de la plata) que cambió un cobro de cancelación
function avisarCambioDeuda(
  remiseriaId: string,
  deuda: { id: string; estado: string; choferAcreedorId: string; choferCobradorId: string | null }
) {
  try {
    getIO().to(remiseriaId).emit('deuda_cancelacion_actualizada', {
      deudaId: deuda.id,
      estado: deuda.estado,
      choferAcreedorId: deuda.choferAcreedorId,
      choferCobradorId: deuda.choferCobradorId,
    });
  } catch {}
}

export const choferController = {
  // Obtener todos los choferes
  async getAll(req: AuthenticatedRequest, res: Response) {
    try {
      const { rol, id: userId } = req.user!;
      let whereClause: any = {};

      if (rol === 'DUENIO') {
        const remiseriaIds = (await getDuenioRemiseriasInfo(userId))?.remiseriaIds || [];
        whereClause = { remiseriaId: { in: remiseriaIds } };
      } else if (rol === 'COORDINADOR') {
        const coordinador = await getCoordinadorByUserId(userId);
        whereClause = { remiseriaId: coordinador?.remiseriaId || '' };
      }

      const choferes = await prisma.chofer.findMany({
        where: whereClause,
        // La foto se guarda en base64 (~190 KB c/u): los listados no la usan
        omit: { fotoUrl: true },
        include: {
          remiseria: {
            select: {
              id: true,
              nombreFantasia: true,
              direccion: true,
              latitud: true,
              longitud: true,
            },
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
      });

      res.json({
        success: true,
        data: choferes,
      });
    } catch (error) {
      console.error('Error getting choferes:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Obtener choferes por remisería
  async getByRemiseria(req: AuthenticatedRequest, res: Response) {
    try {
      const { remiseriaId } = req.params;
      const { rol, id: userId } = req.user!;

      // Validar acceso a la remiseriaId
      if (rol === 'DUENIO') {
        const remiseriaIds = (await getDuenioRemiseriasInfo(userId))?.remiseriaIds || [];
        if (!remiseriaIds.includes(remiseriaId)) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos para acceder a esta remisería',
          });
        }
      } else if (rol === 'COORDINADOR') {
        const coordinador = await getCoordinadorByUserId(userId);
        if (coordinador?.remiseriaId !== remiseriaId) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos para acceder a esta remisería',
          });
        }
      }

      const choferes = await prisma.chofer.findMany({
        where: {
          remiseriaId,
        },
        // La foto se guarda en base64 (~190 KB c/u): los listados no la usan
        omit: { fotoUrl: true },
        include: {
          remiseria: {
            select: {
              id: true,
              nombreFantasia: true,
              direccion: true,
              latitud: true,
              longitud: true,
            },
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
      });

      res.json({
        success: true,
        data: choferes,
      });
    } catch (error) {
      console.error('Error getting choferes by remiseria:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Obtener chofer por ID
  async getById(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { rol, id: userId } = req.user!;

      const chofer = await prisma.chofer.findFirst({
        where: {
          id,
        },
        include: {
          remiseria: {
            select: {
              id: true,
              nombreFantasia: true,
              direccion: true,
              latitud: true,
              longitud: true,
            },
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      // Validar acceso
      if (rol === 'DUENIO') {
        const remiseriaIds = (await getDuenioRemiseriasInfo(userId))?.remiseriaIds || [];
        if (!remiseriaIds.includes(chofer.remiseriaId)) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos para ver este chofer',
          });
        }
      } else if (rol === 'COORDINADOR') {
        const coordinador = await getCoordinadorByUserId(userId);
        if (coordinador?.remiseriaId !== chofer.remiseriaId) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos para ver este chofer',
          });
        }
      }

      res.json({
        success: true,
        data: chofer,
      });
    } catch (error) {
      console.error('Error getting chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Crear chofer
  async create(req: AuthenticatedRequest, res: Response) {
    try {
      const { 
        numeroChofer, 
        nombre, 
        apellido, 
        dni, 
        sexo,
        telefono, 
        email, 
        direccion, 
        categoriaLicencia, 
        vtoLicencia, 
        observaciones, 
        remiseriaId, 
        vehiculoId,
        esPropietario,
        esFranquero,
        aceptaMascotas,
        aceptaSillaRuedas,
        aceptaBaul,
        comisionPorcentaje,
        fotoUrl
      } = req.body;

      // Validar campos requeridos
      const faltantes = [
        [numeroChofer, 'número de chofer'],
        [nombre, 'nombre'],
        [apellido, 'apellido'],
        [dni, 'DNI'],
        [telefono, 'teléfono'],
        [categoriaLicencia, 'categoría de licencia'],
        [vtoLicencia, 'vencimiento de licencia'],
        [remiseriaId, 'remisería'],
      ]
        .filter(([valor]) => !String(valor ?? '').trim())
        .map(([, etiqueta]) => etiqueta);
      if (faltantes.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Falta completar: ${faltantes.join(', ')}`,
        });
      }

      // Nota: numeroChofer puede compartirse entre chofer titular y franquero/relevo del mismo móvil.

      // Verificar si el DNI ya existe
      const existingChofer = await prisma.chofer.findFirst({
        where: {
          dni,
        },
      });

      if (existingChofer) {
        return res.status(400).json({
          success: false,
          message: 'El DNI ya está registrado',
        });
      }

      // Verificar que la remisería existe
      const remiseria = await prisma.remiseria.findUnique({
        where: { id: remiseriaId },
      });

      if (!remiseria) {
        return res.status(400).json({
          success: false,
          message: 'Remisería no encontrada',
        });
      }

      // Validar acceso exclusivo del Dueño (o Admin) para dar de alta choferes
      const { rol, id: userId } = req.user!;
      if (rol !== 'DUENIO' && rol !== 'ADMIN') {
        return res.status(403).json({
          success: false,
          message: 'Solo el dueño puede dar de alta choferes',
        });
      }
      if (rol === 'DUENIO') {
        const remiseriaIds = (await getDuenioRemiseriasInfo(userId))?.remiseriaIds || [];
        if (!remiseriaIds.includes(remiseriaId)) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos para crear choferes en esta remisería',
          });
        }
      }

      // Verificar que el vehículo existe si se proporciona
      if (vehiculoId) {
        const vehiculo = await prisma.vehiculo.findUnique({
          where: { id: vehiculoId },
        });

        if (!vehiculo) {
          return res.status(400).json({
            success: false,
            message: 'Vehículo no encontrado',
          });
        }
      }

      // El email del chofer será el provisto, o si no se provee, generaremos uno único con el dominio oficial
      const emailProvisto = email && email.trim() ? email.trim().toLowerCase() : null;
      const numSlug = String(numeroChofer).trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'chofer';
      const dniSlug = String(dni).replace(/\D/g, '') || Date.now().toString().slice(-6);
      let choferEmail = emailProvisto || `${numSlug}@brunoremises.com.ar`;

      // Verificar si el email ya está en uso por otro usuario
      const existingUser = await prisma.user.findUnique({
        where: { email: choferEmail },
      });

      if (existingUser) {
        if (emailProvisto) {
          return res.status(400).json({
            success: false,
            message: 'El email proporcionado ya está en uso por otro usuario.',
          });
        }
        // Si el email autogenerado ya existe (ej: otro chofer/titular comparte el mismo número de móvil),
        // generar automáticamente uno único combinando móvil + DNI
        choferEmail = `${numSlug}.${dniSlug}@brunoremises.com.ar`;
        const existingAlt = await prisma.user.findUnique({
          where: { email: choferEmail },
        });
        if (existingAlt) {
          choferEmail = `${numSlug}.${dniSlug}.${Date.now().toString().slice(-4)}@brunoremises.com.ar`;
        }
      }

      // La contraseña por defecto será su DNI
      const passwordHash = await bcrypt.hash(dni, 10);

      // Usar transacción para crear el Usuario y el Chofer
      const result = await prisma.$transaction(async (prisma) => {
        const user = await prisma.user.create({
          data: {
            email: choferEmail,
            passwordHash,
            rol: 'CHOFER',
            activo: true,
          },
        });

        const chofer = await prisma.chofer.create({
          data: {
            numeroChofer,
            nombre,
            apellido,
            dni,
            sexo: typeof sexo === 'string' && sexo.toUpperCase() === 'FEMENINO' ? 'FEMENINO' : 'MASCULINO',
            telefono,
            email: choferEmail,
            direccion,
            categoriaLicencia,
            vtoLicencia: new Date(vtoLicencia),
            estado: 'ACTIVO',
            observaciones: observaciones || null,
            esPropietario: esPropietario || false,
            esFranquero: Boolean(esFranquero),
            aceptaMascotas: Boolean(aceptaMascotas),
            aceptaSillaRuedas: aceptaSillaRuedas !== undefined ? Boolean(aceptaSillaRuedas) : true,
            aceptaBaul: aceptaBaul !== undefined ? Boolean(aceptaBaul) : true,
            comisionPorcentaje: comisionPorcentaje !== undefined ? parseFloat(comisionPorcentaje) : 30.0,
            remiseriaId,
            vehiculoId: vehiculoId || null,
            fotoUrl: fotoUrl || null,
            userId: user.id,
          },
          include: {
            remiseria: {
              select: {
                id: true,
                nombreFantasia: true,
              },
            },
            vehiculo: {
              select: {
                id: true,
                patente: true,
                marca: true,
                modelo: true,
              },
            },
          },
        });

        return chofer;
      });

      // Registrar log de auditoría
      if (req.user) {
        await prisma.appUsage.create({
          data: {
            userId: req.user.id,
            userEmail: req.user.email,
            action: 'CREATE_CHOFER',
            details: JSON.stringify({ choferId: result.id, nombre: `${result.nombre} ${result.apellido}`, numeroChofer: result.numeroChofer }),
            ipAddress: req.ip,
            userAgent: req.get('User-Agent') || null
          }
        });
      }

      // Evaluar documentación si se asoció vehículo en el alta
      let resumenDocumentacion = null;
      if (vehiculoId) {
        resumenDocumentacion = await emitirAlertaDocumentacionSiCorresponde(result.id, remiseriaId);
      }

      res.status(201).json({
        success: true,
        data: result,
        resumenDocumentacion,
        alertasVencimiento: resumenDocumentacion?.alertas || [],
        message: 'Chofer creado exitosamente. Contraseña temporal: DNI',
      });
    } catch (error) {
      console.error('Error creating chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Actualizar chofer
  async update(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { 
        numeroChofer, 
        nombre, 
        apellido, 
        dni, 
        sexo,
        telefono, 
        email, 
        direccion, 
        categoriaLicencia, 
        vtoLicencia, 
        observaciones, 
        estado, 
        vehiculoId,
        esPropietario,
        esFranquero,
        aceptaMascotas,
        aceptaSillaRuedas,
        aceptaBaul,
        comisionPorcentaje,
        fotoUrl
      } = req.body;

      // Verificar que el chofer existe
      const existingChofer = await prisma.chofer.findFirst({
        where: {
          id,
        },
      });

      if (!existingChofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      // Validar acceso exclusivo del Dueño (o Admin)
      const { rol, id: userId } = req.user!;
      if (rol !== 'DUENIO' && rol !== 'ADMIN') {
        return res.status(403).json({
          success: false,
          message: 'Solo el dueño puede modificar choferes',
        });
      }
      if (rol === 'DUENIO') {
        const remiseriaIds = (await getDuenioRemiseriasInfo(userId))?.remiseriaIds || [];
        if (!remiseriaIds.includes(existingChofer.remiseriaId)) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos para modificar choferes de esta remisería',
          });
        }
      }

      // Nota: numeroChofer puede compartirse entre chofer titular y franquero/relevo del mismo móvil.

      // Si se está cambiando el DNI, verificar que no exista
      if (dni && dni !== existingChofer.dni) {
        const dniExists = await prisma.chofer.findFirst({
          where: {
            dni,
            id: { not: id },
          },
        });

        if (dniExists) {
          return res.status(400).json({
            success: false,
            message: 'El DNI ya está registrado',
          });
        }
      }

      // Verificar que el vehículo existe si se proporciona
      if (vehiculoId) {
        const vehiculo = await prisma.vehiculo.findUnique({
          where: { id: vehiculoId },
        });

        if (!vehiculo) {
          return res.status(400).json({
            success: false,
            message: 'Vehículo no encontrado',
          });
        }
      }

      // Preparar datos de actualización
      const updateData: any = {};
      if (numeroChofer) updateData.numeroChofer = numeroChofer;
      if (nombre) updateData.nombre = nombre;
      if (apellido) updateData.apellido = apellido;
      if (dni) updateData.dni = dni;
      if (sexo !== undefined && (String(sexo).toUpperCase() === 'MASCULINO' || String(sexo).toUpperCase() === 'FEMENINO')) {
        updateData.sexo = String(sexo).toUpperCase();
      }
      if (telefono) updateData.telefono = telefono;
      if (email !== undefined) updateData.email = email;
      if (direccion !== undefined) updateData.direccion = direccion;
      if (categoriaLicencia) updateData.categoriaLicencia = categoriaLicencia;
      if (vtoLicencia) updateData.vtoLicencia = new Date(vtoLicencia);
      if (observaciones !== undefined) updateData.observaciones = observaciones;
      if (estado !== undefined) updateData.estado = estado;
      if (vehiculoId !== undefined) updateData.vehiculoId = vehiculoId || null;
      if (esPropietario !== undefined) updateData.esPropietario = esPropietario;
      if (esFranquero !== undefined) updateData.esFranquero = Boolean(esFranquero);
      if (aceptaMascotas !== undefined) updateData.aceptaMascotas = Boolean(aceptaMascotas);
      if (aceptaSillaRuedas !== undefined) updateData.aceptaSillaRuedas = Boolean(aceptaSillaRuedas);
      if (aceptaBaul !== undefined) updateData.aceptaBaul = Boolean(aceptaBaul);
      if (comisionPorcentaje !== undefined) updateData.comisionPorcentaje = parseFloat(comisionPorcentaje);
      if (fotoUrl !== undefined) updateData.fotoUrl = fotoUrl;

      const chofer = await prisma.chofer.update({
        where: { id },
        data: updateData,
        include: {
          remiseria: {
            select: {
              id: true,
              nombreFantasia: true,
              direccion: true,
              latitud: true,
              longitud: true,
            },
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
      });

      // Registrar log de auditoría
      if (req.user) {
        await prisma.appUsage.create({
          data: {
            userId: req.user.id,
            userEmail: req.user.email,
            action: 'UPDATE_CHOFER',
            details: JSON.stringify({ choferId: chofer.id, nombre: `${chofer.nombre} ${chofer.apellido}`, numeroChofer: chofer.numeroChofer }),
            ipAddress: req.ip,
            userAgent: req.get('User-Agent') || null
          }
        });
      }

      // Si se actualizó vehículo o vencimiento de licencia, re-evaluar y alertar
      let resumenDocumentacion = null;
      if (vehiculoId !== undefined || vtoLicencia !== undefined) {
        resumenDocumentacion = await emitirAlertaDocumentacionSiCorresponde(chofer.id, chofer.remiseriaId);
      }

      res.json({
        success: true,
        data: chofer,
        resumenDocumentacion,
        alertasVencimiento: resumenDocumentacion?.alertas || [],
        message: 'Chofer actualizado exitosamente',
      });
    } catch (error) {
      console.error('Error updating chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Asignar o cambiar vehículo de un chofer (Dueño, Admin y Coordinador)
  async asignarVehiculo(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { vehiculoId } = req.body;
      const { rol, id: userId } = req.user!;

      if (rol !== 'DUENIO' && rol !== 'ADMIN' && rol !== 'COORDINADOR') {
        return res.status(403).json({
          success: false,
          message: 'No tenés permisos para asignar vehículos a choferes',
        });
      }

      const existingChofer = await prisma.chofer.findUnique({ where: { id } });
      if (!existingChofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      if (rol === 'DUENIO') {
        const remiseriaIds = (await getDuenioRemiseriasInfo(userId))?.remiseriaIds || [];
        if (!remiseriaIds.includes(existingChofer.remiseriaId)) {
          return res.status(403).json({
            success: false,
            message: 'No tenés permisos para modificar choferes de esta remisería',
          });
        }
      } else if (rol === 'COORDINADOR') {
        const coordinador = await prisma.coordinador.findFirst({ where: { userId } });
        if (!coordinador || coordinador.remiseriaId !== existingChofer.remiseriaId) {
          return res.status(403).json({
            success: false,
            message: 'No tenés permisos para modificar choferes de otra remisería',
          });
        }
      }

      const vehiculoIdFinal = vehiculoId ? String(vehiculoId).trim() : null;
      if (vehiculoIdFinal) {
        const vehiculo = await prisma.vehiculo.findUnique({ where: { id: vehiculoIdFinal } });
        if (!vehiculo) {
          return res.status(400).json({
            success: false,
            message: 'Vehículo no encontrado',
          });
        }
        if (vehiculo.remiseriaId !== existingChofer.remiseriaId) {
          return res.status(403).json({
            success: false,
            message: 'El vehículo no pertenece a la misma remisería que el chofer',
          });
        }
      }

      const chofer = await prisma.chofer.update({
        where: { id },
        data: { vehiculoId: vehiculoIdFinal },
        include: {
          remiseria: {
            select: {
              id: true,
              nombreFantasia: true,
              direccion: true,
              latitud: true,
              longitud: true,
            },
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
              color: true,
            },
          },
        },
      });

      try {
        const { invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(chofer.id);
      } catch {}

      if (req.user) {
        await prisma.appUsage.create({
          data: {
            userId: req.user.id,
            userEmail: req.user.email,
            action: 'ASSIGN_VEHICULO_CHOFER',
            details: JSON.stringify({
              choferId: chofer.id,
              nombre: `${chofer.nombre} ${chofer.apellido}`,
              vehiculoId: vehiculoIdFinal,
              patente: chofer.vehiculo?.patente || null,
              rolOperador: rol,
            }),
            ipAddress: req.ip,
            userAgent: req.get('User-Agent') || null,
          },
        });
      }

      const resumenDocumentacion = await emitirAlertaDocumentacionSiCorresponde(chofer.id, chofer.remiseriaId);

      return res.json({
        success: true,
        data: chofer,
        resumenDocumentacion,
        alertasVencimiento: resumenDocumentacion?.alertas || [],
        message: vehiculoIdFinal
          ? `Vehículo ${chofer.vehiculo?.patente || ''} asignado a ${chofer.nombre} ${chofer.apellido}`
          : `Vehículo desasignado de ${chofer.nombre} ${chofer.apellido}`,
      });
    } catch (error) {
      console.error('Error asignando vehículo a chofer:', error);
      return res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Desconectar a un chofer desde la central (Coordinador, Dueño o Admin — ej. control de turno día/noche)
  async desconectarPorCentral(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { motivo } = req.body || {};
      const { rol, id: userId } = req.user!;

      if (rol !== 'COORDINADOR' && rol !== 'DUENIO' && rol !== 'ADMIN') {
        return res.status(403).json({
          success: false,
          message: 'No tenés permisos para desconectar choferes',
        });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id },
        include: {
          vehiculo: { select: { id: true, patente: true, latitud: true, longitud: true } },
        },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      if (rol === 'DUENIO') {
        const remiseriaIds = (await getDuenioRemiseriasInfo(userId))?.remiseriaIds || [];
        if (!remiseriaIds.includes(chofer.remiseriaId)) {
          return res.status(403).json({
            success: false,
            message: 'No tenés permisos para desconectar choferes de esta remisería',
          });
        }
      } else if (rol === 'COORDINADOR') {
        const coordinador = await prisma.coordinador.findFirst({ where: { userId } });
        if (!coordinador || coordinador.remiseriaId !== chofer.remiseriaId) {
          return res.status(403).json({
            success: false,
            message: 'No tenés permisos para desconectar choferes de otra remisería',
          });
        }
      }

      // Evitar desconectar si está en medio de un viaje activo
      const viajeActivo = await prisma.viaje.findFirst({
        where: {
          choferId: chofer.id,
          OR: [
            { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
            { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } },
          ],
        },
        select: { id: true, estado: true },
      });

      if (viajeActivo) {
        return res.status(409).json({
          success: false,
          message: `${chofer.nombre} ${chofer.apellido} tiene un viaje activo en curso. Esperá a que finalice para desconectarlo.`,
        });
      }

      const ahora = new Date();
      const motivoTexto = motivo && String(motivo).trim() ? String(motivo).trim() : 'Desconectado por la central (fuera de turno)';

      // Desconectar chofer, quitar de la Tabla y resetear rechazos
      const updated = await prisma.chofer.update({
        where: { id: chofer.id },
        data: {
          isOnline: false,
          enParadaVirtual: false,
          paradaVirtualIngreso: null,
          rechazosConsecutivos: 0,
        },
      });

      // Cerrar cualquier turno abierto
      await prisma.turnoChofer.updateMany({
        where: { choferId: chofer.id, activo: true },
        data: {
          activo: false,
          fechaFin: ahora,
          observaciones: motivoTexto,
        },
      });

      // Limpiar heartbeat y ofertas activas apuntando a este chofer para que pasen de inmediato al siguiente
      choferHeartbeatMap.delete(chofer.id);
      limpiarGpsChofer(chofer.id, chofer.vehiculoId);
      for (const st of ofertasViajesMap.values()) {
        if (st.choferOfertadoId === chofer.id) {
          st.choferOfertadoId = '';
          st.expiraEn = 0;
        }
      }

      // Emitir notificaciones WebSocket inmediatas a la app del chofer y a la central
      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(chofer.id);
        const io = getIO();
        if (io && chofer.remiseriaId) {
          io.to(chofer.remiseriaId).emit('chofer_desconectado_por_central', {
            choferId: chofer.id,
            choferNombre: `${chofer.nombre} ${chofer.apellido}`.trim(),
            motivo: motivoTexto,
            rolOperador: rol,
          });
          io.to(chofer.remiseriaId).emit('parada_virtual_actualizada', {
            choferId: chofer.id,
            accion: 'DESCONEXION_CENTRAL',
          });
          if (chofer.vehiculo) {
            io.to(chofer.remiseriaId).emit('vehiculo_movido', {
              id: chofer.vehiculo.id,
              choferId: chofer.id,
              patente: chofer.vehiculo.patente,
              chofer: `${chofer.nombre} ${chofer.apellido}`.trim(),
              estado: 'fuera_servicio',
              ubicacion: {
                lat: Number(chofer.vehiculo.latitud ?? -34.901138),
                lng: Number(chofer.vehiculo.longitud ?? -60.013778),
              },
              ultimaActualizacion: ahora.toISOString(),
            });
          }
        }
      } catch (wsErr) {
        console.warn('Aviso socket desconectarPorCentral:', wsErr);
      }

      if (req.user) {
        await prisma.appUsage.create({
          data: {
            userId: req.user.id,
            userEmail: req.user.email,
            action: 'FORCE_OFFLINE_CHOFER',
            details: JSON.stringify({
              choferId: chofer.id,
              nombre: `${chofer.nombre} ${chofer.apellido}`,
              motivo: motivoTexto,
              rolOperador: rol,
            }),
            ipAddress: req.ip,
            userAgent: req.get('User-Agent') || null,
          },
        });
      }

      return res.json({
        success: true,
        data: updated,
        message: `${chofer.nombre} ${chofer.apellido} fue desconectado exitosamente.`,
      });
    } catch (error) {
      console.error('Error desconectando chofer desde la central:', error);
      return res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Baja lógica del chofer
  async delete(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;

      // Verificar que el chofer existe
      const chofer = await prisma.chofer.findFirst({
        where: {
          id,
        },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      // Validar acceso exclusivo del Dueño (o Admin)
      const { rol, id: userId } = req.user!;
      if (rol !== 'DUENIO' && rol !== 'ADMIN') {
        return res.status(403).json({
          success: false,
          message: 'Solo el dueño puede dar de baja choferes',
        });
      }
      if (rol === 'DUENIO') {
        const remiseriaIds = (await getDuenioRemiseriasInfo(userId))?.remiseriaIds || [];
        if (!remiseriaIds.includes(chofer.remiseriaId)) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos para eliminar choferes de esta remisería',
          });
        }
      }

      // Baja lógica (marcar como dado de baja)
      await prisma.chofer.update({
        where: { id },
        data: { estado: 'DADO_DE_BAJA' },
      });

      // Registrar log de auditoría
      if (req.user) {
        await prisma.appUsage.create({
          data: {
            userId: req.user.id,
            userEmail: req.user.email,
            action: 'DELETE_CHOFER',
            details: JSON.stringify({ choferId: chofer.id, nombre: `${chofer.nombre} ${chofer.apellido}` }),
            ipAddress: req.ip,
            userAgent: req.get('User-Agent') || null
          }
        });
      }

      res.json({
        success: true,
        message: 'Chofer eliminado exitosamente',
      });
    } catch (error) {
      console.error('Error deleting chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Cambiar estado del chofer (activar/suspender/dar de baja)
  async toggleStatus(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;

      const chofer = await prisma.chofer.findUnique({
        where: { id },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      // Validar acceso exclusivo del Dueño (o Admin)
      const { rol, id: userId } = req.user!;
      if (rol !== 'DUENIO' && rol !== 'ADMIN') {
        return res.status(403).json({
          success: false,
          message: 'Solo el dueño puede cambiar el estado de los choferes',
        });
      }
      if (rol === 'DUENIO') {
        const remiseriaIds = (await getDuenioRemiseriasInfo(userId))?.remiseriaIds || [];
        if (!remiseriaIds.includes(chofer.remiseriaId)) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos para modificar choferes de esta remisería',
          });
        }
      }

      // Cambiar estado: ACTIVO -> SUSPENDIDO -> DADO_DE_BAJA -> ACTIVO
      let newEstado: 'ACTIVO' | 'SUSPENDIDO' | 'DADO_DE_BAJA';
      let message: string;

      switch (chofer.estado) {
        case 'ACTIVO':
          newEstado = 'SUSPENDIDO';
          message = 'Chofer suspendido exitosamente';
          break;
        case 'SUSPENDIDO':
          newEstado = 'DADO_DE_BAJA';
          message = 'Chofer dado de baja exitosamente';
          break;
        case 'DADO_DE_BAJA':
          newEstado = 'ACTIVO';
          message = 'Chofer activado exitosamente';
          break;
        default:
          newEstado = 'ACTIVO';
          message = 'Chofer activado exitosamente';
      }

      const updatedChofer = await prisma.chofer.update({
        where: { id },
        data: { estado: newEstado },
        include: {
          remiseria: {
            select: {
              id: true,
              nombreFantasia: true,
              direccion: true,
              latitud: true,
              longitud: true,
            },
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
      });

      // Registrar log de auditoría
      if (req.user) {
        await prisma.appUsage.create({
          data: {
            userId: req.user.id,
            userEmail: req.user.email,
            action: 'TOGGLE_CHOFER_STATUS',
            details: JSON.stringify({ choferId: updatedChofer.id, nombre: `${updatedChofer.nombre} ${updatedChofer.apellido}`, estado: newEstado }),
            ipAddress: req.ip,
            userAgent: req.get('User-Agent') || null
          }
        });
      }

      res.json({
        success: true,
        data: updatedChofer,
        message,
      });
    } catch (error) {
      console.error('Error toggling chofer status:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },
  // Cambiar estado online del chofer
  async updateOnlineStatus(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || req.body?.choferId;
      const { isOnline } = req.body;

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          omit: { fotoUrl: true },
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no es un chofer',
        });
      }

      if (typeof isOnline !== 'boolean') {
        return res.status(400).json({
          success: false,
          message: 'El estado isOnline es requerido',
        });
      }

      const choferActual = await prisma.chofer.findUnique({
        omit: { fotoUrl: true },
        where: { id: choferId },
        include: {
          vehiculo: {
            select: { id: true, patente: true },
          },
        },
      });

      if (!choferActual) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      if (isOnline && choferActual.estado !== 'ACTIVO') {
        const msg =
          choferActual.estado === 'PENDIENTE_APROBACION'
            ? 'Tu cuenta está pendiente de aprobación por el dueño de la remisería. No puedes conectarte aún.'
            : choferActual.estado === 'RECHAZADO'
            ? `Tu solicitud fue rechazada por la remisería.${choferActual.motivoRechazo ? ' Motivo: ' + choferActual.motivoRechazo : ''}`
            : 'Tu cuenta de chofer se encuentra suspendida o dada de baja.';
        return res.status(403).json({
          success: false,
          message: msg,
          estado: choferActual.estado,
        });
      }

      // Control de relevo / vehículo compartido (titular y franquero):
      // Si este chofer se conecta con un vehículo asignado y otro chofer con el mismo vehículo
      // sigue conectado, desconectarlo automáticamente (salvo que tenga un viaje activo en curso).
      let choferesDesconectadosRelevo: Array<{ id: string; nombre: string; apellido: string }> = [];
      if (isOnline && choferActual.vehiculoId) {
        const otrosOnlineMismoAuto = await prisma.chofer.findMany({
          where: {
            vehiculoId: choferActual.vehiculoId,
            id: { not: choferId },
            isOnline: true,
          },
          select: {
            id: true,
            nombre: true,
            apellido: true,
          },
        });

        if (otrosOnlineMismoAuto.length > 0) {
          const otrosIds = otrosOnlineMismoAuto.map((c) => c.id);
          const viajeActivoOtro = await prisma.viaje.findFirst({
            where: {
              choferId: { in: otrosIds },
              OR: [
                { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
                { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } },
              ],
            },
            include: {
              chofer: { select: { nombre: true, apellido: true } },
            },
          });

          if (viajeActivoOtro) {
            const nombreOtro = viajeActivoOtro.chofer
              ? `${viajeActivoOtro.chofer.nombre} ${viajeActivoOtro.chofer.apellido}`.trim()
              : 'otro chofer';
            return res.status(409).json({
              success: false,
              message: `El vehículo ${choferActual.vehiculo?.patente || ''} está actualmente en un viaje en curso con ${nombreOtro}. Esperá a que finalice para conectarte.`,
            });
          }

          // Desconectar automáticamente a los otros choferes del mismo vehículo y cerrar sus turnos abiertos
          await prisma.chofer.updateMany({
            where: { id: { in: otrosIds } },
            data: {
              isOnline: false,
              enParadaVirtual: false,
              paradaVirtualIngreso: null,
            },
          });

          await prisma.turnoChofer.updateMany({
            where: {
              choferId: { in: otrosIds },
              activo: true,
            },
            data: {
              activo: false,
              fechaFin: new Date(),
            },
          });

          for (const otro of otrosOnlineMismoAuto) {
            choferHeartbeatMap.delete(otro.id);
          }
          choferesDesconectadosRelevo = otrosOnlineMismoAuto;

          try {
            const { getIO, invalidarChoferCache } = await import('../lib/socket');
            for (const otro of otrosOnlineMismoAuto) {
              invalidarChoferCache(otro.id);
            }
            const io = getIO();
            if (io && choferActual.remiseriaId) {
              io.to(choferActual.remiseriaId).emit('chofer_relevo_vehiculo', {
                vehiculoId: choferActual.vehiculoId,
                patente: choferActual.vehiculo?.patente || null,
                nuevoChoferId: choferId,
                nuevoChoferNombre: `${choferActual.nombre} ${choferActual.apellido}`.trim(),
                choferesDesconectadosIds: otrosIds,
              });
            }
          } catch {
            // Socket puede no estar inicializado en tests/scripts
          }
        }
      }

      try {
        const { invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(choferId);
      } catch {
        // ignore
      }

      const updatedChofer = await prisma.chofer.update({
        where: { id: choferId },
        data: {
          isOnline,
          rechazosConsecutivos: 0,
          // Sistema de Tablas: al conectarse entra al final de la cola; al desconectarse sale de la cola
          enParadaVirtual: isOnline ? true : false,
          paradaVirtualIngreso: isOnline
            ? (choferActual.enParadaVirtual && choferActual.paradaVirtualIngreso
                ? choferActual.paradaVirtualIngreso
                : new Date())
            : null,
        },
      });

      // Actualizar heartbeat en memoria inmediatamente al cambiar estado online/offline
      if (isOnline) {
        choferHeartbeatMap.set(choferId, Date.now());
      } else {
        choferHeartbeatMap.delete(choferId);
        limpiarGpsChofer(choferId, updatedChofer.vehiculoId);
        for (const st of ofertasViajesMap.values()) {
          if (st.choferOfertadoId === choferId) {
            st.choferOfertadoId = '';
            st.expiraEn = 0;
          }
        }
      }

      // Manejar automáticamente el turno activo según el estado online
      let turnoActivo = null;
      if (isOnline) {
        turnoActivo = await prisma.turnoChofer.findFirst({
          where: { choferId, activo: true },
        });
        if (!turnoActivo) {
          const odometroInicio = req.body?.odometroInicio ? parseFloat(req.body.odometroInicio) : null;
          turnoActivo = await prisma.turnoChofer.create({
            data: {
              choferId,
              vehiculoId: updatedChofer.vehiculoId || null,
              activo: true,
              odometroInicio: odometroInicio !== null && !isNaN(odometroInicio) ? odometroInicio : null,
            },
          });
        }
      } else {
        const turnosActivos = await prisma.turnoChofer.findMany({
          where: { choferId, activo: true },
        });
        const odometroFin = req.body?.odometroFin ? parseFloat(req.body.odometroFin) : null;
        for (const t of turnosActivos) {
          await prisma.turnoChofer.update({
            where: { id: t.id },
            data: {
              activo: false,
              fechaFin: new Date(),
              odometroFin: odometroFin !== null && !isNaN(odometroFin) ? odometroFin : null,
            },
          });
        }

        // Notificar al mapa en vivo para quitar al chofer inmediatamente
        try {
          const { getIO, invalidarChoferCache } = await import('../lib/socket');
          invalidarChoferCache(choferId);
          const io = getIO();
          if (io && updatedChofer.remiseriaId) {
            io.to(updatedChofer.remiseriaId).emit('vehiculo_movido', {
              id: updatedChofer.vehiculoId || updatedChofer.id,
              choferId: updatedChofer.id,
              vehiculoId: updatedChofer.vehiculoId,
              chofer: `${updatedChofer.nombre} ${updatedChofer.apellido}`.trim(),
              estado: 'fuera_servicio',
              desconectado: true,
              ultimaActualizacion: new Date().toISOString(),
            });
          }
        } catch (wsErr) {
          console.warn('Aviso socket al desconectar chofer:', wsErr);
        }
      }

      const relevoMsg =
        choferesDesconectadosRelevo.length > 0
          ? ` (Se desconectó automáticamente a ${choferesDesconectadosRelevo.map((c) => `${c.nombre} ${c.apellido}`.trim()).join(', ')} que tenía el mismo vehículo activo)`
          : '';

      res.json({
        success: true,
        data: {
          ...updatedChofer,
          turnoActivo,
          choferesDesconectadosRelevo,
        },
        message: isOnline
          ? `Chofer conectado exitosamente${relevoMsg}`
          : 'Chofer desconectado exitosamente',
      });
    } catch (error) {
      console.error('Error updating online status:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Obtener estado actual del chofer, viaje en curso y alertas de viajes disponibles
  async getMiEstado(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId) {
        choferId = await resolverChoferFallbackId();
      }

      if (!choferId) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        select: {
          id: true,
          numeroChofer: true,
          nombre: true,
          apellido: true,
          dni: true,
          sexo: true,
          telefono: true,
          email: true,
          estado: true,
          motivoRechazo: true,
          observaciones: true,
          esPropietario: true,
          esFranquero: true,
          aceptaMascotas: true,
          aceptaSillaRuedas: true,
          aceptaBaul: true,
          comisionPorcentaje: true,
          isOnline: true,
          enParadaVirtual: true,
          paradaVirtualIngreso: true,
          rechazosConsecutivos: true,
          remiseriaId: true,
          vehiculoId: true,
          categoriaLicencia: true,
          vtoLicencia: true,
          updatedAt: true,
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
              color: true,
              vtoVtv: true,
              vtoMatafuego: true,
              vtoSeguro: true,
            },
          },
          remiseria: {
            select: {
              id: true,
              nombreFantasia: true,
              direccion: true,
              latitud: true,
              longitud: true,
            },
          },
        },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      // Viajes programados de ART/Empresa asignados a este chofer (en cola de espera): van en el
      // mismo grupo paralelo para no sumar otro viaje a la base
      const hace24hs = new Date(Date.now() - 24 * 60 * 60 * 1000);

      // Ejecutar en paralelo las consultas de estado del chofer y de la flota
      const [viajesActivosChofer, viajesEnCursoRemiseria, choferesOnlineRemiseria, turnoActivo, bloqueosActivos, reservasPropias, viajesProgramados, viajesAsignados] =
        await Promise.all([
          prisma.viaje.findMany({
            where: {
              choferId: chofer.id,
              OR: [
                { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
                { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }
              ]
            },
            include: {
              cliente: {
                select: {
                  id: true,
                  nombre: true,
                  apellido: true,
                  telefono: true,
                  fotoUrl: true,
                },
              },
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true,
                  color: true,
                },
              },
            },
            orderBy: {
              createdAt: 'asc',
            },
          }),
          prisma.viaje.findMany({
            where: {
              remiseriaId: chofer.remiseriaId,
              choferId: { not: null },
              OR: [
                { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
                { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } },
              ],
            },
            select: {
              id: true,
              choferId: true,
              estado: true,
              destinoDetallado: true,
              artEmpresaId: true,
            },
          }),
          prisma.chofer.findMany({
            where: {
              remiseriaId: chofer.remiseriaId,
              estado: 'ACTIVO',
              isOnline: true,
            },
            select: {
              id: true,
              nombre: true,
              apellido: true,
              sexo: true,
              aceptaMascotas: true,
              aceptaSillaRuedas: true,
              aceptaBaul: true,
              isOnline: true,
              enParadaVirtual: true,
              paradaVirtualIngreso: true,
              updatedAt: true,
              observaciones: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  latitud: true,
                  longitud: true,
                },
              },
            },
          }),
          prisma.turnoChofer.findFirst({
            where: {
              choferId: chofer.id,
              activo: true,
            },
            orderBy: {
              fechaInicio: 'desc',
            },
          }),
          obtenerBloqueosActivosRemiseria(chofer.remiseriaId),
          prisma.reserva.findMany({
            where: {
              choferId: chofer.id,
              estado: 'ACTIVA',
              artEmpresaId: null,
            },
            orderBy: { fechaInicio: 'asc' },
          }),
          prisma.viaje.findMany({
            where: {
              choferId: chofer.id,
              artEmpresaId: { not: null },
              estado: { in: ['ACEPTADO', 'PENDIENTE'] },
              fecha: { gte: hace24hs }
            },
            include: {
              // Sin la contraseña cifrada del portal de la ART ni la foto base64 del pasajero
              artEmpresa: { omit: { portalExternoPasswordEnc: true } },
              vehiculo: true,
              cliente: { omit: { fotoUrl: true } }
            },
            orderBy: {
              fecha: 'asc'
            }
          }),
          // Viajes asignados por la central: los que esperan que el chofer acepte/rechace (cola) y
          // los programados ya aceptados que todavía no entraron en su ventana de activación
          prisma.viaje.findMany({
            where: {
              choferId: chofer.id,
              artEmpresaId: null,
              OR: [
                { estado: 'PENDIENTE', ofertaDirectaEn: { not: null } },
                { estado: 'ACEPTADO', fecha: { gt: limiteViajeVigente() } },
              ],
            },
            select: {
              id: true,
              estado: true,
              fecha: true,
              origen: true,
              destino: true,
              observaciones: true,
              clienteNombre: true,
              clienteTelefono: true,
              precio: true,
              metodoPago: true,
              cantidadPasajeros: true,
              conMascota: true,
              conSillaRuedas: true,
              conBaul: true,
              tipoServicio: true,
              detalleEncargo: true,
              destinatarioNombre: true,
              destinatarioTelefono: true,
              montoCompraEstimado: true,
              mandadoPagoCompra: true,
              asignadoPorRol: true,
              ofertaDirectaEn: true,
            },
            orderBy: { fecha: 'asc' },
            take: 30,
          }),
        ]);

      // Resolver viajeActual (prioridad: EN_CURSO > EN_CAMINO > ACEPTADO más antiguo)
      // y viajeEnColaEncadenado (si tiene un segundo viaje ACEPTADO en cola mientras finaliza el actual)
      const prioridadEstadoViaje: Record<string, number> = {
        EN_CURSO: 3,
        EN_CAMINO: 2,
        ACEPTADO: 1,
      };
      const viajesActivosOrdenados = [...viajesActivosChofer].sort((a, b) => {
        const diff = (prioridadEstadoViaje[b.estado] || 0) - (prioridadEstadoViaje[a.estado] || 0);
        if (diff !== 0) return diff;
        // Entre aceptados, primero el de horario más temprano (un programado que entra en su ventana
        // no le gana a un viaje para ahora aceptado después)
        const diffFecha = new Date(a.fecha).getTime() - new Date(b.fecha).getTime();
        if (diffFecha !== 0) return diffFecha;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
      const viajeActual = viajesActivosOrdenados[0] || null;
      const viajeEnColaEncadenado =
        viajesActivosOrdenados.length > 1
          ? viajesActivosOrdenados.find(
              (v) => v.id !== viajeActual?.id && v.estado === 'ACEPTADO' && !v.artEmpresaId
            ) || null
          : null;

      // Extraer datos de pausa de observaciones
      let enPausa = false;
      let motivoPausa = null;
      let pausaInicio = null;
      try {
        if (chofer.observaciones && chofer.observaciones.startsWith('{')) {
          const obs = JSON.parse(chofer.observaciones);
          enPausa = Boolean(obs.enPausa);
          motivoPausa = obs.motivoPausa || null;
          pausaInicio = obs.pausaInicio || null;
        }
      } catch {
        // no es JSON
      }

      // ======================================================================
      // CALCULAR LA "TABLA" (COLA FIFO DE CHOFERES LIBRES CON APP ABIERTA)
      // ======================================================================
      const ahoraHeartbeatMs = Date.now();
      if (chofer.isOnline) {
        choferHeartbeatMap.set(chofer.id, ahoraHeartbeatMs);
      } else {
        choferHeartbeatMap.delete(chofer.id);
      }

      const choferesOcupadosSet = new Set(viajesEnCursoRemiseria.map((v) => v.choferId));

      // Filtrar choferes realmente libres (online, sin viaje en curso y sin pausa)
      // Todos los choferes libres conectados forman parte de la Tabla en orden FIFO
      // (paradaVirtualIngreso ASC / updatedAt ASC), sin excluir a quienes tienen
      // la app minimizada o sin latido reciente en los últimos 20s (el heartbeat solo
      // acorta el timeout de respuesta a 8s al ofertar viajes en ofertasViajesMap).
      const libresCandidatos = choferesOnlineRemiseria.filter(
        (c) => !choferesOcupadosSet.has(c.id) && !estaChoferEnPausa(c.observaciones)
      );

      const tablaChoferesLibres = [...libresCandidatos].sort((a, b) => {
        const aEnTabla = a.enParadaVirtual ? 1 : 0;
        const bEnTabla = b.enParadaVirtual ? 1 : 0;
        if (aEnTabla !== bEnTabla) return bEnTabla - aEnTabla;

        const timeA = a.paradaVirtualIngreso
          ? new Date(a.paradaVirtualIngreso).getTime()
          : new Date(a.updatedAt).getTime();
        const timeB = b.paradaVirtualIngreso
          ? new Date(b.paradaVirtualIngreso).getTime()
          : new Date(b.updatedAt).getTime();
        return timeA - timeB;
      });

      const miIndiceTabla = tablaChoferesLibres.findIndex((c) => c.id === chofer.id);
      const puestoEnTabla = miIndiceTabla !== -1 ? miIndiceTabla + 1 : null;
      const totalEnTabla = tablaChoferesLibres.length;

      // Si no tiene viaje activo (modo normal) O está en viaje EN_CURSO sin un segundo viaje en cola (modo encadenado),
      // buscar viajes pendientes y aplicar:
      // 1) Proximidad si algún chofer libre está a pocas cuadras (<= 600m) del pedido y más cerca que la base/#1
      // 2) Si no, respetar estrictamente el orden de la Tabla (#1, luego #2 si rechaza/vence, etc.)
      // 3) Si NO hay choferes libres elegibles, ofrecer como VIAJE ENCADENADO (Back-to-Back) al chofer EN_CURSO
      //    que esté próximo a finalizar (<= 2 km) y cuyo destino quede cerca del nuevo pasajero (<= 1.5 km).
      let viajesDisponibles: any[] = [];
      let viajeEnColaTabla: {
        viajeId: string;
        puestoOfertado: number;
        choferOfertadoNombre: string;
        segundosRestantes: number;
      } | null = null;
      const puedeRecibirOfertaNormal = !viajeActual && !enPausa && chofer.isOnline;
      const puedeRecibirOfertaEncadenada =
        Boolean(viajeActual && viajeActual.estado === 'EN_CURSO' && !viajeEnColaEncadenado && !enPausa && chofer.isOnline);
      const puedeVerAsignadoDirectoOffline = !viajeActual && !chofer.isOnline;

      if (puedeRecibirOfertaNormal || puedeRecibirOfertaEncadenada || puedeVerAsignadoDirectoOffline) {
        const candidatosViajes = await prisma.viaje.findMany({
          where: {
            estado: 'PENDIENTE',
            // Los viajes de ART son programados y de asignación manual; nunca entran al despacho automático
            artEmpresaId: null,
            ...(puedeVerAsignadoDirectoOffline
              ? { choferId: chofer.id }
              : {
                  OR: [
                    // 1. Asignado específicamente a este chofer
                    { choferId: chofer.id },
                    // 2. O pedido pendiente sin chofer asignado (los mandados se asignan manualmente por coordinación)
                    {
                      choferId: null,
                      tipoServicio: { not: 'MANDADO' },
                      fecha: { lte: limiteViajeVigente() },
                      OR: [
                        { remiseriaId: chofer.remiseriaId },
                        { clienteId: { not: null } },
                      ],
                    },
                  ],
                }),
          },
          include: {
            cliente: {
              select: {
                id: true,
                nombre: true,
                apellido: true,
                telefono: true,
                fotoUrl: true,
              },
            },
          },
          orderBy: [
            { prioridad: 'desc' },
            { createdAt: 'asc' },
          ],
        });

        const ahoraMs = Date.now();
        const baseLat = chofer.remiseria?.latitud ?? -34.901138;
        const baseLng = chofer.remiseria?.longitud ?? -60.013778;

        // Mapa de choferes EN_CURSO elegibles para despacho encadenado (sin otro viaje ACEPTADO en cola)
        const choferesConViajeAceptadoEnCola = new Set(
          viajesEnCursoRemiseria
            .filter((vr) => vr.estado === 'ACEPTADO' && !vr.artEmpresaId && vr.choferId)
            .map((vr) => vr.choferId as string)
        );
        const viajeEnCursoPorChoferMap = new Map<string, { destinoDetallado: string | null }>();
        for (const vr of viajesEnCursoRemiseria) {
          if (vr.estado === 'EN_CURSO' && vr.choferId) {
            viajeEnCursoPorChoferMap.set(vr.choferId, { destinoDetallado: vr.destinoDetallado });
          }
        }
        const candidatosEncadenadosBase = choferesOnlineRemiseria.filter((c) => {
          if (estaChoferEnPausa(c.observaciones)) return false;
          if (!viajeEnCursoPorChoferMap.has(c.id)) return false;
          if (choferesConViajeAceptadoEnCola.has(c.id)) return false;
          const destStr = viajeEnCursoPorChoferMap.get(c.id)?.destinoDetallado;
          return Boolean(parsearCoordenadasOrigen(destStr));
        });

        // Limpiar ofertas en memoria de viajes que ya no están en PENDIENTE (solo cuando se consultaron todos los pendientes)
        if (!puedeVerAsignadoDirectoOffline) {
          const idsPendientesSet = new Set(candidatosViajes.map((cv) => cv.id));
          for (const key of ofertasViajesMap.keys()) {
            if (!idsPendientesSet.has(key)) {
              ofertasViajesMap.delete(key);
            }
          }
        }

        // Asignaciones directas de la central esperando respuesta (se agregan al final de la lista)
        const ofertasDirectasEnCola: any[] = [];

        // Control para despacho paralelo (1 oferta simultánea por chofer libre de la Tabla)
        // Así si entran 5 pedidos juntos y hay 5 autos en la Tabla, salen los 5 en paralelo (#1, #2, #3, #4, #5)
        const choferesConOfertaActiva = new Set<string>();

        for (const v of candidatosViajes) {
          // Si fue asignado explícitamente a este chofer, mostrarlo directo (incluso estando desconectado)
          if (v.choferId === chofer.id) {
            // Asignación directa de la central: va en cola, DESPUÉS de las ofertas normales (que vencen
            // en segundos) para que el chofer pueda tomar otro viaje mientras decide. Se le mandan los
            // datos del viaje para que pueda decidir (horario, origen y destino).
            const esDirecta = Boolean(v.ofertaDirectaEn);
            (esDirecta ? ofertasDirectasEnCola : viajesDisponibles).push({
              ...(esDirecta
                ? {
                    esAsignacionDirecta: true,
                    esProgramado: esViajeProgramado(v.fecha),
                    fechaTexto: formatearFechaHoraArgentina(v.fecha),
                    origen: v.origen,
                    destino: v.destino,
                    observaciones: v.observaciones,
                    clienteNombre: v.clienteNombre,
                    detalleEncargo: v.detalleEncargo ?? null,
                    destinatarioNombre: v.destinatarioNombre ?? null,
                    destinatarioTelefono: v.destinatarioTelefono ?? null,
                    montoCompraEstimado: v.montoCompraEstimado ?? null,
                    mandadoPagoCompra: v.mandadoPagoCompra ?? null,
                  }
                : {}),
              id: v.id,
              estado: v.estado,
              prioridad: v.prioridad,
              fecha: v.fecha,
              createdAt: v.createdAt,
              esArt: Boolean(v.artEmpresaId),
              tipoServicio: v.tipoServicio || 'VIAJE',
              conMascota: Boolean(v.conMascota),
              conSillaRuedas: Boolean(v.conSillaRuedas),
              conBaul: Boolean(v.conBaul),
              cantidadPasajeros: v.cantidadPasajeros ?? 1,
              cantidadVehiculos: v.cantidadVehiculos ?? 1,
              vehiculoNumero: v.vehiculoNumero ?? 1,
              grupoViajeId: v.grupoViajeId ?? null,
              asignadoPorRol: v.asignadoPorRol ?? null,
              motivoOferta: viajeActual ? 'ENCADENADO' : 'ASIGNADO_DIRECTO',
              puestoTabla: puestoEnTabla || 1,
              esEncadenado: Boolean(viajeActual),
            });
            continue;
          }

          if (puedeVerAsignadoDirectoOffline) continue;

          // Filtrar por preferencia de sexo del chofer, mascota, silla de ruedas y bloqueo mutuo
          const prefSexoViaje = (v.preferenciaSexoChofer || 'INDISTINTO').toUpperCase();
          const telViajeCliente = v.clienteTelefono || v.cliente?.telefono || null;
          const cumpleFiltrosChofer = (c: (typeof choferesOnlineRemiseria)[number]) => {
            if (esParBloqueado(bloqueosActivos, c.id, v.clienteId, telViajeCliente)) {
              return false;
            }
            if (
              (prefSexoViaje === 'FEMENINO' || prefSexoViaje === 'MASCULINO') &&
              (c.sexo || 'MASCULINO').toUpperCase() !== prefSexoViaje
            ) {
              return false;
            }
            if (v.conMascota && !c.aceptaMascotas) return false;
            if (v.conSillaRuedas && !c.aceptaSillaRuedas) return false;
            if (v.conBaul && !c.aceptaBaul) return false;
            return true;
          };

          const tablaElegiblePorSexo = tablaChoferesLibres.filter(cumpleFiltrosChofer);

          let state = ofertasViajesMap.get(v.id);
          if (!state) {
            state = {
              choferOfertadoId: '',
              motivoOferta: 'TABLA',
              puestoTabla: 1,
              distanciaMetros: null,
              etaTotalEncadenadoMin: null,
              expiraEn: 0,
              rechazadosIds: new Set<string>(),
            };
            ofertasViajesMap.set(v.id, state);
          }

          // Si la oferta actual venció por tiempo, pasar al siguiente chofer
          if (state.choferOfertadoId && ahoraMs >= state.expiraEn) {
            const choferExpiradoId = state.choferOfertadoId;
            state.rechazadosIds.add(choferExpiradoId);
            state.choferOfertadoId = '';
            void registrarEventoOfertaViaje(v.id, {
              tipo: 'EXPIRADO',
              choferId: choferExpiradoId,
            });
          }

          // Si este chofer ya tiene otra oferta activa de mayor prioridad/antigüedad en este ciclo,
          // reasignar este viaje al siguiente chofer libre para evitar embudo
          if (state.choferOfertadoId && choferesConOfertaActiva.has(state.choferOfertadoId)) {
            state.choferOfertadoId = '';
          }

          // === MODO NORMAL: HAY CHOFERES LIBRES ELEGIBLES EN LA TABLA ===
          if (tablaElegiblePorSexo.length > 0) {
            // Si la oferta previa era ENCADENADO pero ahora se liberó un chofer en Tabla, priorizar al libre
            if (state.motivoOferta === 'ENCADENADO') {
              state.choferOfertadoId = '';
            }

            const ofertadoSigueLibre =
              state.choferOfertadoId &&
              !state.rechazadosIds.has(state.choferOfertadoId) &&
              tablaElegiblePorSexo.some((c) => c.id === state!.choferOfertadoId);

            if (ofertadoSigueLibre) {
              choferesConOfertaActiva.add(state.choferOfertadoId);
            } else {
              let elegibles = tablaElegiblePorSexo.filter(
                (c) => !state!.rechazadosIds.has(c.id) && !choferesConOfertaActiva.has(c.id)
              );

              if (elegibles.length === 0) {
                const libresSinOtraOferta = tablaElegiblePorSexo.filter(
                  (c) => !choferesConOfertaActiva.has(c.id)
                );
                if (libresSinOtraOferta.length > 0) {
                  state.rechazadosIds.clear();
                  elegibles = libresSinOtraOferta;
                }
              }

              if (elegibles.length > 0) {
                const primeroTabla = elegibles[0];
                let ganador = primeroTabla;
                let motivo: 'CERCANIA' | 'TABLA' = 'TABLA';
                let distGanadorMetros: number | null = null;

                const coordsPedido = parsearCoordenadasOrigen(v.origenDetallado);
                if (coordsPedido) {
                  const latPrimero = primeroTabla.vehiculo?.latitud ?? baseLat;
                  const lngPrimero = primeroTabla.vehiculo?.longitud ?? baseLng;
                  const distPrimero = calcularDistanciaMetros(
                    latPrimero,
                    lngPrimero,
                    coordsPedido.lat,
                    coordsPedido.lng
                  );
                  distGanadorMetros = distPrimero;

                  // Buscar si hay algún chofer libre "a pocas cuadras" (<= 600m) del pedido
                  // y al menos 250m más cerca que el #1 elegible de la tabla
                  let mejorCercano: typeof primeroTabla | null = null;
                  let menorDistanciaCercano = Infinity;

                  for (const cand of elegibles) {
                    const cLat = cand.vehiculo?.latitud ?? baseLat;
                    const cLng = cand.vehiculo?.longitud ?? baseLng;
                    const dMetros = calcularDistanciaMetros(cLat, cLng, coordsPedido.lat, coordsPedido.lng);

                    if (
                      dMetros <= RADIO_CERCANIA_METROS &&
                      dMetros + VENTAJA_MINIMA_CERCANIA_METROS < distPrimero &&
                      dMetros < menorDistanciaCercano
                    ) {
                      menorDistanciaCercano = dMetros;
                      mejorCercano = cand;
                    }
                  }

                  if (mejorCercano) {
                    ganador = mejorCercano;
                    motivo = 'CERCANIA';
                    distGanadorMetros = menorDistanciaCercano;
                  }
                }

                const puestoGanador = tablaChoferesLibres.findIndex((c) => c.id === ganador.id) + 1;
                const ganadorLatido = choferHeartbeatMap.get(ganador.id) || 0;
                const tieneAppAbierta = ahoraMs - ganadorLatido <= HEARTBEAT_ACTIVO_MS;
                const timeoutMs = tieneAppAbierta ? OFERTA_TIMEOUT_MS : OFERTA_TIMEOUT_SIN_APP_MS;

                state.choferOfertadoId = ganador.id;
                state.motivoOferta = motivo;
                state.puestoTabla = puestoGanador > 0 ? puestoGanador : 1;
                state.distanciaMetros = distGanadorMetros;
                state.etaTotalEncadenadoMin = null;
                state.expiraEn = ahoraMs + timeoutMs;
                choferesConOfertaActiva.add(ganador.id);
                void registrarEventoOfertaViaje(v.id, {
                  tipo: 'OFRECIDO',
                  choferId: ganador.id,
                  choferNombre: `${ganador.nombre} ${ganador.apellido}`.trim(),
                  numeroChofer: (ganador as any).numeroChofer || null,
                  motivoOferta: motivo,
                  puestoTabla: state.puestoTabla,
                });
              }
            }
          } else {
            // === MODO ENCADENADO (BACK-TO-BACK): TODOS LOS CHOFERES ESTÁN OCUPADOS ===
            const coordsPedido = parsearCoordenadasOrigen(v.origenDetallado);
            const encadenablesElegibles = coordsPedido
              ? candidatosEncadenadosBase
                  .filter(cumpleFiltrosChofer)
                  .map((cand) => {
                    const destCoords = parsearCoordenadasOrigen(
                      viajeEnCursoPorChoferMap.get(cand.id)?.destinoDetallado
                    )!;
                    const cLat = cand.vehiculo?.latitud ?? baseLat;
                    const cLng = cand.vehiculo?.longitud ?? baseLng;
                    const distRestanteMetros = calcularDistanciaMetros(
                      cLat,
                      cLng,
                      destCoords.lat,
                      destCoords.lng
                    );
                    const distDestinoNuevoMetros = calcularDistanciaMetros(
                      destCoords.lat,
                      destCoords.lng,
                      coordsPedido.lat,
                      coordsPedido.lng
                    );
                    return {
                      cand,
                      distRestanteMetros,
                      distDestinoNuevoMetros,
                      distTotalMetros: distRestanteMetros + distDestinoNuevoMetros,
                    };
                  })
                  .filter(
                    (item) =>
                      item.distRestanteMetros <= RADIO_FIN_VIAJE_ENCADENADO_METROS &&
                      item.distDestinoNuevoMetros <= RADIO_DESTINO_ENCADENADO_METROS
                  )
                  .sort((a, b) => a.distTotalMetros - b.distTotalMetros)
              : [];

            if (encadenablesElegibles.length === 0) continue;

            const ofertadoSigueEncadenable =
              state.choferOfertadoId &&
              state.motivoOferta === 'ENCADENADO' &&
              !state.rechazadosIds.has(state.choferOfertadoId) &&
              encadenablesElegibles.some((item) => item.cand.id === state!.choferOfertadoId);

            if (ofertadoSigueEncadenable) {
              choferesConOfertaActiva.add(state.choferOfertadoId);
            } else {
              const elegiblesEnc = encadenablesElegibles.filter(
                (item) =>
                  !state!.rechazadosIds.has(item.cand.id) &&
                  !choferesConOfertaActiva.has(item.cand.id)
              );

              if (elegiblesEnc.length > 0) {
                const mejor = elegiblesEnc[0];
                const distTotalKm = Math.max(0.5, mejor.distTotalMetros / 1000);
                const etaTotalMin = Math.max(2, Math.round(((distTotalKm * 1.3) / 28) * 60));
                const ganadorLatido = choferHeartbeatMap.get(mejor.cand.id) || 0;
                const tieneAppAbierta = ahoraMs - ganadorLatido <= HEARTBEAT_ACTIVO_MS;
                const timeoutMs = tieneAppAbierta ? OFERTA_TIMEOUT_MS : OFERTA_TIMEOUT_SIN_APP_MS;

                state.choferOfertadoId = mejor.cand.id;
                state.motivoOferta = 'ENCADENADO';
                state.puestoTabla = 0;
                state.distanciaMetros = mejor.distDestinoNuevoMetros;
                state.etaTotalEncadenadoMin = etaTotalMin;
                state.expiraEn = ahoraMs + timeoutMs;
                choferesConOfertaActiva.add(mejor.cand.id);
                void registrarEventoOfertaViaje(v.id, {
                  tipo: 'OFRECIDO',
                  choferId: mejor.cand.id,
                  choferNombre: `${mejor.cand.nombre} ${mejor.cand.apellido}`.trim(),
                  numeroChofer: (mejor.cand as any).numeroChofer || null,
                  motivoOferta: 'ENCADENADO',
                  puestoTabla: 0,
                });
              }
            }
          }

          // Solo notificar si ESTE chofer es el destinatario actual según la Tabla, Cercanía o Encadenado.
          // Por privacidad y equidad, no se envían origen, destino, tarifa ni pasajero antes de aceptar.
          if (state.choferOfertadoId === chofer.id) {
            viajesDisponibles.push({
              id: v.id,
              estado: v.estado,
              prioridad: v.prioridad,
              fecha: v.fecha,
              createdAt: v.createdAt,
              esArt: Boolean(v.artEmpresaId),
              tipoServicio: v.tipoServicio || 'VIAJE',
              conMascota: Boolean(v.conMascota),
              conSillaRuedas: Boolean(v.conSillaRuedas),
              conBaul: Boolean(v.conBaul),
              cantidadPasajeros: v.cantidadPasajeros ?? 1,
              cantidadVehiculos: v.cantidadVehiculos ?? 1,
              vehiculoNumero: v.vehiculoNumero ?? 1,
              grupoViajeId: v.grupoViajeId ?? null,
              motivoOferta: state.motivoOferta,
              puestoTabla: state.puestoTabla,
              distanciaOfertaMetros: state.distanciaMetros,
              etaTotalEncadenadoMin: state.etaTotalEncadenadoMin ?? null,
              esEncadenado: state.motivoOferta === 'ENCADENADO',
              segundosParaAceptar: Math.max(1, Math.ceil((state.expiraEn - ahoraMs) / 1000)),
            });
          } else if (
            puedeRecibirOfertaNormal &&
            !viajeEnColaTabla &&
            state.choferOfertadoId &&
            !esParBloqueado(bloqueosActivos, chofer.id, v.clienteId, telViajeCliente) &&
            (prefSexoViaje === 'INDISTINTO' ||
              (chofer.sexo || 'MASCULINO').toUpperCase() === prefSexoViaje) &&
            (!v.conMascota || chofer.aceptaMascotas) &&
            (!v.conSillaRuedas || chofer.aceptaSillaRuedas) &&
            (!v.conBaul || chofer.aceptaBaul)
          ) {
            const choferOfertadoObj = tablaChoferesLibres.find((c) => c.id === state!.choferOfertadoId);
            viajeEnColaTabla = {
              viajeId: v.id,
              puestoOfertado: state.puestoTabla,
              choferOfertadoNombre: choferOfertadoObj
                ? `${choferOfertadoObj.nombre} ${choferOfertadoObj.apellido || ''}`.trim()
                : `Puesto #${state.puestoTabla}`,
              segundosRestantes: Math.max(1, Math.ceil((state.expiraEn - ahoraMs) / 1000)),
            };
          }
        }

        viajesDisponibles.push(...ofertasDirectasEnCola);
      }


      // Evaluar estado de vencimientos de documentación
      const documentacion = evaluarDocumentacionChoferYVehiculo(chofer, chofer.vehiculo);

      // Si hay un viaje activo, consultar si el pasajero tiene pagos pendientes de cancelaciones/ausencias previas
      let viajeActualConDeudas: any = viajeActual;
      if (viajeActual) {
        const { obtenerDeudasPendientesPasajero } = await import('../services/deudaCancelacionService');
        const deudasPendientesPasajero = await obtenerDeudasPendientesPasajero({
          remiseriaId: viajeActual.remiseriaId,
          clienteId: viajeActual.clienteId,
          clienteTelefono: viajeActual.clienteTelefono || viajeActual.cliente?.telefono || null,
        });
        const enCaminoAtMs = resolverEnCaminoAtMs(viajeActual);
        viajeActualConDeudas = {
          ...viajeActual,
          deudasPendientesPasajero,
          ...(enCaminoAtMs ? { enCaminoAt: new Date(enCaminoAtMs).toISOString() } : {}),
        };
      }

      res.json({
        success: true,
        data: {
          chofer: {
            ...chofer,
            enPausa,
            motivoPausa,
            pausaInicio,
            puestoEnTabla,
            totalEnTabla,
          },
          documentacion,
          viajeActual: viajeActualConDeudas,
          viajeEnColaEncadenado,
          viajesDisponibles,
          viajeEnColaTabla,
          viajesProgramados,
          viajesAsignados: viajesAsignados.map((v) => ({
            ...v,
            esProgramado: esViajeProgramado(v.fecha),
            fechaTexto: formatearFechaHoraArgentina(v.fecha),
          })),
          reservasPropias,
          turnoActivo,
          enPausa,
          motivoPausa,
          pausaInicio,
          puestoEnTabla,
          totalEnTabla,
        },
      });
    } catch (error) {
      console.error('Error getting estado del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Pausar o reanudar el turno del chofer (sin cerrar sesión ni finalizar turno)
  async togglePausa(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || req.body?.choferId;
      const { enPausa, motivo } = req.body;

      if (!choferId && req.user?.id) {
        const choferByUser = await prisma.chofer.findFirst({
          where: { userId: req.user.id },
        });
        if (choferByUser) choferId = choferByUser.id;
      }

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(401).json({
          success: false,
          message: 'No se pudo identificar al chofer',
        });
      }

      if (enPausa) {
        const viajeActivo = await prisma.viaje.findFirst({
          where: {
            choferId,
            OR: [
              { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
              { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }
            ]
          }
        });
        if (viajeActivo) {
          return res.status(400).json({
            success: false,
            message: 'No puedes pausar tu turno mientras tienes un viaje en curso.',
          });
        }
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        include: { vehiculo: true }
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      let obsObj: any = {};
      try {
        if (chofer.observaciones && chofer.observaciones.startsWith('{')) {
          obsObj = JSON.parse(chofer.observaciones);
        }
      } catch (e) {
        obsObj = {};
      }

      obsObj.enPausa = Boolean(enPausa);
      obsObj.motivoPausa = enPausa ? (motivo || 'Descanso') : null;
      obsObj.pausaInicio = enPausa ? new Date().toISOString() : null;

      const updatedChofer = await prisma.chofer.update({
        where: { id: choferId },
        data: {
          observaciones: JSON.stringify(obsObj),
          // Sistema de Tablas: si se pausa sale de la tabla; al reanudar entra al final de la cola
          enParadaVirtual: enPausa ? false : true,
          paradaVirtualIngreso: enPausa ? null : new Date(),
        },
        include: { vehiculo: true }
      });

      // Notificar por WebSockets a la sala de la remisería
      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(chofer.id);
        const io = getIO();
        if (io && chofer.remiseriaId) {
          const estadoVehiculo = enPausa ? 'en_pausa' : 'disponible';
          io.to(chofer.remiseriaId).emit('chofer_pausa_cambiada', {
            choferId,
            enPausa: Boolean(enPausa),
            motivo: obsObj.motivoPausa,
            nombre: `${chofer.nombre} ${chofer.apellido}`,
            estado: estadoVehiculo
          });

          io.to(chofer.remiseriaId).emit('vehiculo_movido', {
            id: chofer.vehiculoId || chofer.id,
            choferId: chofer.id,
            vehiculoId: chofer.vehiculoId,
            patente: chofer.vehiculo?.patente || 'Auto Propio',
            chofer: `${chofer.nombre} ${chofer.apellido}`,
            estado: estadoVehiculo,
            motivoPausa: obsObj.motivoPausa
          });
        }
      } catch (wsErr) {
        console.warn('Aviso socket al pausar turno:', wsErr);
      }

      res.json({
        success: true,
        data: {
          enPausa: Boolean(enPausa),
          motivoPausa: obsObj.motivoPausa,
          pausaInicio: obsObj.pausaInicio,
        },
        message: enPausa
          ? `Turno pausado (${obsObj.motivoPausa}). No recibirás viajes hasta reanudar.`
          : '¡Turno reanudado! Ya estás disponible para recibir viajes.',
      });
    } catch (error) {
      console.error('Error al cambiar pausa de turno:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Aceptar un viaje pendiente desde la app del chofer
  async aceptarViaje(req: AuthenticatedRequest, res: Response) {
    try {
      const { viajeId } = req.params;
      let choferId = req.user?.chofer?.id || req.body?.choferId;

      if (!choferId) {
        choferId = await resolverChoferFallbackId();
      }

      if (!choferId) {
        return res.status(401).json({
          success: false,
          message: 'No se pudo identificar al chofer',
        });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const viaje = await prisma.viaje.findUnique({
        where: { id: viajeId },
      });

      if (!viaje) {
        return res.status(404).json({
          success: false,
          message: 'El viaje no existe',
        });
      }

      if (viaje.estado === 'CANCELADO') {
        return res.status(400).json({
          success: false,
          message: 'El viaje fue cancelado por el cliente',
        });
      }

      const prefSexoViaje = (viaje.preferenciaSexoChofer || 'INDISTINTO').toUpperCase();
      const sexoChofer = (chofer.sexo || 'MASCULINO').toUpperCase();
      if (
        viaje.choferId !== chofer.id &&
        (prefSexoViaje === 'FEMENINO' || prefSexoViaje === 'MASCULINO') &&
        sexoChofer !== prefSexoViaje
      ) {
        return res.status(403).json({
          success: false,
          message: `Este viaje requiere chofer ${prefSexoViaje === 'FEMENINO' ? 'mujer' : 'hombre'}`,
        });
      }
      if (viaje.choferId !== chofer.id && viaje.conMascota && !chofer.aceptaMascotas) {
        return res.status(403).json({
          success: false,
          message: 'Este viaje indica traslado con mascota y tu perfil no acepta mascotas',
        });
      }
      if (viaje.choferId !== chofer.id && viaje.conSillaRuedas && !chofer.aceptaSillaRuedas) {
        return res.status(403).json({
          success: false,
          message: 'Este viaje indica traslado con silla de ruedas y tu perfil no tiene habilitada esta opción',
        });
      }
      if (viaje.choferId !== chofer.id && viaje.conBaul && !chofer.aceptaBaul) {
        return res.status(403).json({
          success: false,
          message: 'Este viaje solicita vehículo con baúl y tu perfil no tiene habilitada esta opción',
        });
      }

      if (viaje.choferId !== chofer.id) {
        const bloqueoExistente = await verificarBloqueoMutuoDb({
          remiseriaId: viaje.remiseriaId,
          choferId: chofer.id,
          clienteId: viaje.clienteId,
          clienteTelefono: viaje.clienteTelefono,
        });
        if (bloqueoExistente) {
          return res.status(403).json({
            success: false,
            message: 'No podés aceptar este viaje porque existe un bloqueo activo entre pasajero y chofer.',
          });
        }
      }

      // Verificar si el chofer está aceptando un viaje encadenado (Back-to-Back mientras está EN_CURSO)
      // y garantizar como máximo 1 viaje encadenado en cola.
      const viajesActivosDelChofer = await prisma.viaje.findMany({
        where: {
          choferId: chofer.id,
          id: { not: viajeId },
          OR: [
            { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
            { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } },
          ],
        },
        select: { id: true, estado: true },
      });

      // Viaje programado (horario fuera de la ventana de activación): se confirma sin tocar lo que el
      // chofer está haciendo ahora; pasa a ser su viaje actual recién cerca del horario.
      const esProgramado = esViajeProgramado(viaje.fecha);
      const tieneViajeEnCurso = viajesActivosDelChofer.some((va) => va.estado === 'EN_CURSO');
      const yaTieneViajeEnCola = viajesActivosDelChofer.some((va) => va.estado === 'ACEPTADO');

      if (!esProgramado && tieneViajeEnCurso && yaTieneViajeEnCola) {
        return res.status(409).json({
          success: false,
          message: 'Ya tenés un próximo viaje en cola. Completá tu viaje actual antes de aceptar otro.',
        });
      }

      const esViajeEncadenado = !esProgramado && tieneViajeEnCurso;

      // ATOMIC UPDATE (Blindaje Concurrencia QA):
      // Garantiza a nivel de PostgreSQL que si dos choferes aceptan en el mismo milisegundo,
      // solo uno gane el viaje y se evite la doble asignación (Race Condition).
      const updateResult = await prisma.viaje.updateMany({
        where: {
          id: viajeId,
          OR: [
            { estado: 'PENDIENTE' },
            { choferId: chofer.id }
          ]
        },
        data: {
          choferId: chofer.id,
          vehiculoId: chofer.vehiculoId || viaje.vehiculoId || null,
          estado: 'ACEPTADO',
          ...(viaje.aceptadoEn ? {} : { aceptadoEn: new Date() }),
          // Programado: queda pendiente el aviso de "ya es hora" (lo manda ofertasDirectasService)
          ...(viaje.ofertaDirectaEn ? { ofertaRecordatorioEn: esProgramado ? null : new Date() } : {}),
        },
      });

      if (updateResult.count === 0) {
        return res.status(409).json({
          success: false,
          message: 'Este viaje ya fue tomado por otro conductor',
        });
      }

      void registrarEventoOfertaViaje(viajeId, {
        tipo: 'ACEPTADO',
        choferId: chofer.id,
        choferNombre: `${chofer.nombre} ${chofer.apellido}`.trim(),
        numeroChofer: (chofer as any).numeroChofer || null,
      });

      const viajeActualizado = await prisma.viaje.findUnique({
        where: { id: viajeId },
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true,
              fotoUrl: true,
            },
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              fotoUrl: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true,
                  color: true,
                  latitud: true,
                  longitud: true,
                  ultimaUbicacion: true,
                },
              },
            },
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
              color: true,
              latitud: true,
              longitud: true,
              ultimaUbicacion: true,
            },
          },
          remiseria: {
            select: {
              id: true,
              nombreFantasia: true,
              direccion: true,
              latitud: true,
              longitud: true,
              bajadaBandera: true,
              valorKm: true,
              valorKmRuta: true,
              valorHoraEspera: true,
            },
          },
        },
      });

      if (!viajeActualizado) {
        return res.status(500).json({
          success: false,
          message: 'Error al recuperar el viaje actualizado',
        });
      }

      // Al tomar el viaje, sale de la Tabla y limpiamos la oferta activa y cualquier otra oferta apuntando a este chofer
      ofertasViajesMap.delete(viajeId);
      if (esProgramado) {
        // Viaje para más adelante: el chofer sigue disponible (Tabla, ofertas, conexión) como estaba
        await prisma.chofer.update({ where: { id: chofer.id }, data: { rechazosConsecutivos: 0 } });
        try {
          const { getIO, invalidarChoferCache } = await import('../lib/socket');
          invalidarChoferCache(chofer.id);
          const io = getIO();
          if (io && viaje.remiseriaId) {
            io.to(viaje.remiseriaId).emit('viaje_estado_actualizado', {
              viajeId: viajeActualizado.id,
              estado: 'ACEPTADO',
              asignadoPorRol: viajeActualizado.asignadoPorRol ?? null,
              esProgramado: true,
              esProgramadoArt: Boolean(viajeActualizado.artEmpresaId),
              mensaje: `${chofer.nombre} ${chofer.apellido}`.trim() + ' confirmó el viaje programado para el ' + formatearFechaHoraArgentina(viaje.fecha) + ' hs.',
              viaje: viajeActualizado,
            });
          }
        } catch (wsErr) {
          console.warn('Aviso socket al aceptar viaje programado:', wsErr);
        }
        if (viaje.ofertaDirectaEn || ['DUENIO', 'COORDINADOR', 'ADMIN'].includes(String(viaje.asignadoPorRol || '').toUpperCase())) {
          const { avisarAceptacionOfertaDirecta } = await import('../services/ofertasDirectasService');
          avisarAceptacionOfertaDirecta(viaje, chofer).catch(() => {});
        }
        return res.json({
          success: true,
          esViajeEncadenado: false,
          esProgramado: true,
          data: { ...viajeActualizado, esViajeEncadenado: false, esProgramado: true },
          message: 'Viaje programado confirmado para el ' + formatearFechaHoraArgentina(viaje.fecha) + ' hs. Te vamos a avisar cuando sea la hora.',
        });
      }
      for (const st of ofertasViajesMap.values()) {
        if (st.choferOfertadoId === chofer.id) {
          st.choferOfertadoId = '';
          st.expiraEn = 0;
        }
      }
      await prisma.chofer.update({
        where: { id: chofer.id },
        data: {
          ...(!chofer.isOnline ? { isOnline: true } : {}),
          enParadaVirtual: false,
          paradaVirtualIngreso: null,
          rechazosConsecutivos: 0,
        },
      });

      // Si el chofer aceptó un viaje asignado directamente mientras estaba desconectado,
      // asegurar que entre en servicio limpiamente con un TurnoChofer activo.
      if (!chofer.isOnline) {
        choferHeartbeatMap.set(chofer.id, Date.now());
        const turnoExistente = await prisma.turnoChofer.findFirst({
          where: { choferId: chofer.id, activo: true },
        });
        if (!turnoExistente) {
          await prisma.turnoChofer.create({
            data: {
              choferId: chofer.id,
              vehiculoId: chofer.vehiculoId || viaje.vehiculoId || null,
              activo: true,
            },
          });
        }
      }

      const veh = viajeActualizado.vehiculo || viajeActualizado.chofer?.vehiculo;
      const nombreChofer = `${chofer.nombre} ${chofer.apellido}`.trim();
      const marcaAuto = veh?.marca || 'Vehículo';
      const modeloAuto = veh?.modelo || '';
      const colorAuto = veh?.color || 'Color a confirmar';
      const patenteAuto = veh?.patente || 'En trámite';
      const autoDescripcion = `${marcaAuto} ${modeloAuto} - Color ${colorAuto} (Patente ${patenteAuto})`.trim();

      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(chofer.id);
        const io = getIO();
        if (io && viaje.remiseriaId) {
          io.to(viaje.remiseriaId).emit('parada_virtual_actualizada', {
            choferId: chofer.id,
            accion: 'SALIDA_VIAJE',
          });
          io.to(viaje.remiseriaId).emit('viaje_estado_actualizado', {
            viajeId: viajeActualizado.id,
            estado: 'ACEPTADO',
            asignadoPorRol: viajeActualizado.asignadoPorRol ?? null,
            choferFinalizandoViajeAnterior: esViajeEncadenado,
            mensaje: esViajeEncadenado
              ? `¡Tu viaje fue aceptado por ${nombreChofer}! Está finalizando un viaje cercano y enseguida va hacia vos. Auto: ${autoDescripcion}`
              : `¡Tu viaje fue aceptado por ${nombreChofer}! Auto: ${autoDescripcion}`,
            choferNombre: nombreChofer,
            vehiculo: {
              marca: marcaAuto,
              modelo: modeloAuto,
              color: colorAuto,
              patente: patenteAuto,
            },
            viaje: {
              ...viajeActualizado,
              choferFinalizandoViajeAnterior: esViajeEncadenado,
            },
          });
          const baseLat = viajeActualizado.remiseria?.latitud ?? -34.901138;
          const baseLng = viajeActualizado.remiseria?.longitud ?? -60.013778;
          io.to(viaje.remiseriaId).emit('vehiculo_movido', {
            id: veh?.id || chofer.id,
            choferId: chofer.id,
            patente: patenteAuto,
            chofer: nombreChofer,
            estado: 'en_viaje',
            ubicacion: {
              lat: Number(veh?.latitud ?? baseLat),
              lng: Number(veh?.longitud ?? baseLng),
            },
            ultimaActualizacion: new Date().toISOString(),
          });
        }
      } catch (wsErr) {
        console.warn('Aviso socket al aceptar viaje:', wsErr);
      }

      if (viaje.ofertaDirectaEn || ['DUENIO', 'COORDINADOR', 'ADMIN'].includes(String(viaje.asignadoPorRol || '').toUpperCase())) {
        const { avisarAceptacionOfertaDirecta } = await import('../services/ofertasDirectasService');
        avisarAceptacionOfertaDirecta(viaje, chofer).catch(() => {});
      }

      // Notificación inmediata al cliente por WhatsApp
      const telefonoCliente = viajeActualizado.clienteTelefono || viajeActualizado.cliente?.telefono;
      if (telefonoCliente) {
        try {
          const { whatsappService } = await import('../services/whatsappService');
          const msgWhatsApp =
            `🚕 *¡TU VIAJE FUE ACEPTADO!*\n` +
            `━━━━━━━━━━━━━━━━━━━\n` +
            `👤 *Chofer:* ${nombreChofer}\n` +
            `🚗 *Auto:* ${marcaAuto} ${modeloAuto}\n` +
            `🎨 *Color:* ${colorAuto}\n` +
            `🔢 *Patente:* *${patenteAuto}*\n` +
            `━━━━━━━━━━━━━━━━━━━\n` +
            `📍 *Origen:* ${viajeActualizado.origen}\n` +
            `${viajeActualizado.codigoPin ? `🔒 *PIN de seguridad:* *${viajeActualizado.codigoPin}*\n\n` : '\n'}` +
            `El chofer ya va en camino hacia tu ubicación. Te avisaremos en cuanto llegue a la puerta.`;

          await whatsappService.enviarTexto(telefonoCliente, msgWhatsApp);
        } catch (waErr) {
          console.warn('Aviso envío WhatsApp viaje aceptado choferController:', waErr);
        }
      }

      const { obtenerDeudasPendientesPasajero } = await import('../services/deudaCancelacionService');
      const deudasPendientesPasajero = await obtenerDeudasPendientesPasajero({
        remiseriaId: viajeActualizado.remiseriaId,
        clienteId: viajeActualizado.clienteId,
        clienteTelefono: viajeActualizado.clienteTelefono || viajeActualizado.cliente?.telefono || null,
      });

      res.json({
        success: true,
        esViajeEncadenado,
        data: {
          ...viajeActualizado,
          deudasPendientesPasajero,
          esViajeEncadenado,
        },
        message: esViajeEncadenado
          ? 'Siguiente viaje cargado en cola. Se activará automáticamente al finalizar tu viaje actual.'
          : 'Viaje aceptado exitosamente',
      });
    } catch (error) {
      console.error('Error aceptando viaje:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Rechazar un viaje pendiente o asignado desde la app del chofer
  async rechazarViaje(req: AuthenticatedRequest, res: Response) {
    try {
      const { viajeId } = req.params;
      const choferId = req.user?.chofer?.id || req.body?.choferId || (await resolverChoferFallbackId());

      const viaje = await prisma.viaje.findUnique({
        where: { id: viajeId },
        include: { chofer: true }
      });

      if (!viaje) {
        return res.status(404).json({ success: false, message: 'Viaje no encontrado' });
      }

      // Viaje asignado por la central (dueño/coordinador) a este chofer: rechazarlo no suma a la
      // sanción por rechazos seguidos. Vuelve a quedar sin chofer y se le avisa al dueño para que
      // lo reasigne (si es para ahora, también entra al despacho automático).
      if (viaje.estado === 'PENDIENTE' && viaje.ofertaDirectaEn && choferId && viaje.choferId === choferId) {
        const liberado = await prisma.viaje.updateMany({
          where: { id: viajeId, estado: 'PENDIENTE', choferId },
          data: {
            choferId: null,
            vehiculoId: null,
            choferAnteriorId: choferId,
            asignadoPorRol: null,
            ofertaDirectaEn: null,
            ofertaRecordatorioEn: null,
            ofertaAvisoDuenioEn: null,
          },
        });
        if (liberado.count > 0) {
          try {
            const { getIO } = await import('../lib/socket');
            const io = getIO();
            if (io && viaje.remiseriaId) {
              const viajeLiberado = await prisma.viaje.findUnique({ where: { id: viajeId }, include: { cliente: { omit: { fotoUrl: true } } } });
              io.to(viaje.remiseriaId).emit('viaje_estado_actualizado', { viajeId, estado: 'PENDIENTE', viaje: viajeLiberado });
            }
          } catch (sErr) {
            console.warn('Socket error rechazarViaje (asignación directa):', sErr);
          }
          if (viaje.chofer) {
            const { avisarRechazoOfertaDirecta } = await import('../services/ofertasDirectasService');
            avisarRechazoOfertaDirecta(viaje, viaje.chofer).catch(() => {});
          }
        }
        return res.json({
          success: true,
          sancionAplicada: false,
          rechazosConsecutivos: viaje.chofer?.rechazosConsecutivos ?? 0,
          esAsignacionDirecta: true,
          message: 'Viaje rechazado. Le avisamos a la central para que lo reasigne.',
        });
      }

      // Registrar el rechazo en el gestor de la Tabla para que pase inmediatamente al siguiente chofer
      if (choferId) {
        let state = ofertasViajesMap.get(viajeId);
        if (!state) {
          state = {
            choferOfertadoId: '',
            motivoOferta: 'TABLA',
            puestoTabla: 1,
            distanciaMetros: null,
            expiraEn: 0,
            rechazadosIds: new Set<string>(),
          };
          ofertasViajesMap.set(viajeId, state);
        }
        state.rechazadosIds.add(choferId);
        if (state.choferOfertadoId === choferId) {
          state.choferOfertadoId = '';
          state.expiraEn = 0;
        }
        void registrarEventoOfertaViaje(viajeId, {
          tipo: 'RECHAZADO',
          choferId,
          motivo: typeof req.body?.motivo === 'string' && req.body.motivo.trim() ? req.body.motivo.trim() : null,
        });
      }

      // Control de rechazos consecutivos: al 2do rechazo seguido, sanción al último puesto de la Tabla
      let sancionAplicada = false;
      let rechazosConsecutivosActual = 0;

      if (choferId) {
        const choferActual = await prisma.chofer.findUnique({
          where: { id: choferId },
          select: { id: true, rechazosConsecutivos: true, remiseriaId: true, isOnline: true },
        });

        if (choferActual) {
          const nuevoConteo = (choferActual.rechazosConsecutivos || 0) + 1;
          if (nuevoConteo >= 2) {
            sancionAplicada = true;
            rechazosConsecutivosActual = 0;
            await prisma.chofer.update({
              where: { id: choferId },
              data: {
                rechazosConsecutivos: 0,
                enParadaVirtual: choferActual.isOnline ? true : false,
                paradaVirtualIngreso: choferActual.isOnline ? new Date() : null,
              },
            });

            try {
              const { getIO, invalidarChoferCache } = await import('../lib/socket');
              invalidarChoferCache(choferId);
              const io = getIO();
              if (io && choferActual.remiseriaId) {
                io.to(choferActual.remiseriaId).emit('parada_virtual_actualizada', {
                  choferId,
                  accion: 'SANCION_ULTIMO_LUGAR',
                });
              }
            } catch {}
          } else {
            rechazosConsecutivosActual = nuevoConteo;
            await prisma.chofer.update({
              where: { id: choferId },
              data: { rechazosConsecutivos: nuevoConteo },
            });
          }
        }
      }

      // Si el viaje estaba asignado a este chofer pero aún estaba PENDIENTE, liberarlo
      if (viaje.estado === 'PENDIENTE') {
        const viajeLiberado = await prisma.viaje.update({
          where: { id: viajeId },
          data: {
            choferId: null,
            vehiculoId: null
          },
          include: {
            cliente: true,
            chofer: true
          }
        });

        try {
          const { getIO } = await import('../lib/socket');
          const io = getIO();
          if (io && viaje.remiseriaId) {
            io.to(viaje.remiseriaId).emit('viaje_rechazado_por_chofer', {
              viajeId: viaje.id,
              choferId,
              sancionAplicada,
              mensaje: sancionAplicada
                ? `El móvil rechazó 2 viajes seguidos y fue enviado al último lugar de la tabla.`
                : `El móvil asignado rechazó el viaje. Ha vuelto a la cola sin asignar.`
            });
            io.to(viaje.remiseriaId).emit('viaje_estado_actualizado', {
              viajeId: viaje.id,
              estado: 'PENDIENTE',
              viaje: viajeLiberado
            });
          }
        } catch (sErr) {
          console.warn('Socket error rechazarViaje:', sErr);
        }
      }

      res.json({
        success: true,
        sancionAplicada,
        rechazosConsecutivos: rechazosConsecutivosActual,
        message: sancionAplicada
          ? 'Sanción aplicada: por rechazar 2 viajes seguidos fuiste enviado al último lugar de la lista.'
          : 'Viaje rechazado (1/2). Atención: si rechazás el próximo viaje pasarás al último lugar de la lista.',
      });
    } catch (error) {
      console.error('Error al rechazar viaje:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Actualizar el estado del viaje en curso desde la app del chofer (EN_CAMINO, EN_CURSO, COMPLETADO, CANCELADO)
  async actualizarEstadoViaje(req: AuthenticatedRequest, res: Response) {
    try {
      const { viajeId } = req.params;
      const { estado, distanciaKmConPasajero, distanciaKmSinPasajero, metodoPago, destinoTransferencia } = req.body;

      const estadosValidos = ['ACEPTADO', 'EN_CAMINO', 'EN_CURSO', 'COMPLETADO', 'CANCELADO'];
      if (!estado || !estadosValidos.includes(estado)) {
        return res.status(400).json({
          success: false,
          message: 'Estado de viaje inválido',
        });
      }

      const viaje = await prisma.viaje.findUnique({
        where: { id: viajeId },
      });

      if (!viaje) {
        return res.status(404).json({
          success: false,
          message: 'Viaje no encontrado',
        });
      }

      // Validación de Código PIN de 4 dígitos para iniciar viaje (estilo Uber)
      // Aplica cuando el viaje tiene codigoPin (solicitado por app de cliente) y el chofer intenta pasar a 'EN_CURSO'
      if (estado === 'EN_CURSO' && viaje.codigoPin) {
        const pinEnviado = String(req.body.pin || req.body.codigoPin || '').trim();
        if (!pinEnviado) {
          return res.status(400).json({
            success: false,
            requierePin: true,
            message: 'Este viaje requiere el código PIN de 4 dígitos que figura en la pantalla del pasajero.',
          });
        }
        if (pinEnviado !== viaje.codigoPin) {
          return res.status(400).json({
            success: false,
            requierePin: true,
            pinIncorrecto: true,
            message: 'Código PIN incorrecto. Pedile al pasajero que te dicte los 4 números que figuran en su pantalla.',
          });
        }
      }

      const distCon = distanciaKmConPasajero !== undefined ? parseFloat(distanciaKmConPasajero) : undefined;
      const distSin = distanciaKmSinPasajero !== undefined ? parseFloat(distanciaKmSinPasajero) : undefined;

      const updateData: any = { estado };
      const precioFinalNum =
        req.body.precioFinal !== undefined &&
        !isNaN(Number(req.body.precioFinal)) &&
        Number(req.body.precioFinal) > 0
          ? Math.round(Number(req.body.precioFinal) / 100) * 100
          : undefined;
      const distConFinal = resolverDistanciaConPasajeroAlFinalizar({
        distanciaExistente: viaje.distanciaKmConPasajero,
        distanciaGps: distCon,
        precioOriginal: Number(viaje.precio || 0),
        precioFinal: precioFinalNum,
      });
      if (distConFinal !== undefined) {
        updateData.distanciaKmConPasajero = distConFinal;
      }
      if (distSin !== undefined && !isNaN(distSin)) {
        updateData.distanciaKmSinPasajero = distSin;
      }
      if (viaje.artEmpresaId) {
        updateData.metodoPago = 'CUENTA_CORRIENTE';
        updateData.destinoTransferencia = null;
      } else {
        if (metodoPago && ['EFECTIVO', 'TRANSFERENCIA', 'CUENTA_CORRIENTE'].includes(metodoPago)) {
          updateData.metodoPago = metodoPago;
        }
        const metodoPagoEfectivo = updateData.metodoPago || viaje.metodoPago;
        if (metodoPagoEfectivo === 'TRANSFERENCIA') {
          if (destinoTransferencia && ['CUENTA_PROPIA', 'CUENTA_AGENCIA'].includes(destinoTransferencia)) {
            updateData.destinoTransferencia = destinoTransferencia;
          }
        } else if (metodoPago && metodoPago !== 'TRANSFERENCIA') {
          updateData.destinoTransferencia = null;
        }
      }

      // Peajes abonados durante el viaje reportados al finalizar
      if (req.body.montoPeajes !== undefined) {
        const peajes = parseFloat(req.body.montoPeajes) || 0;
        updateData.montoPeajes = peajes;
        if (req.body.observacionesPeaje) {
          updateData.observacionesPeaje = String(req.body.observacionesPeaje).trim();
        }
      }

      // Si el chofer recalcula la tarifa por desvío/km reales recorridos (nunca permitir <= 0)
      if (precioFinalNum !== undefined && precioFinalNum > 0) {
        updateData.precio = precioFinalNum;
      }

      // Resguardo: un viaje normal completado nunca debe quedar con importe $0
      if (
        estado === 'COMPLETADO' &&
        !viaje.artEmpresaId &&
        Number(updateData.precio ?? viaje.precio ?? 0) <= 0
      ) {
        const remTarifa = await prisma.remiseria.findUnique({
          where: { id: viaje.remiseriaId },
          select: { bajadaBandera: true, valorKm: true, valorKmRuta: true },
        });
        const bajada = Number(remTarifa?.bajadaBandera) || 3500;
        const vKm = Number(remTarifa?.valorKm) || 1200;
        const vKmRuta = remTarifa?.valorKmRuta ?? Math.round(vKm * 0.75);
        const distCalc = Number(updateData.distanciaKmConPasajero ?? viaje.distanciaKmConPasajero ?? 0) || 1;
        const calcFallback = calcularPrecioTarifaNormal({
          distanciaFacturableKm: distCalc,
          bajadaBandera: bajada,
          valorKm: vKm,
          valorKmRuta: vKmRuta,
        });
        updateData.precio = Math.max(bajada, calcFallback.precio);
      }

      // Si el viaje se completa y estaba en espera, finalizar la espera y sumar al precio final redondeado a múltiplos de 100
      if (estado === 'EN_CAMINO' && !viaje.enCaminoEn) {
        updateData.enCaminoEn = new Date();
      } else if (estado === 'EN_CURSO' && !viaje.enCursoEn) {
        updateData.enCursoEn = new Date();
      } else if ((estado === 'COMPLETADO' || estado === 'IMPAGO') && !viaje.finalizadoEn) {
        updateData.finalizadoEn = new Date();
      }

      if (estado === 'COMPLETADO' && viaje.enEspera && viaje.inicioEsperaActual) {
        const remiseriaObj = await prisma.remiseria.findUnique({ where: { id: viaje.remiseriaId } });
        const valorHora = remiseriaObj?.valorHoraEspera || 12000;
        const delta = Math.max(0, Math.round((new Date().getTime() - new Date(viaje.inicioEsperaActual).getTime()) / 1000));
        const totalSegundos = (viaje.tiempoEsperaSegundos || 0) + delta;
        // Siempre redondear en múltiplos de 100
        const costoEspera = Math.round(((totalSegundos / 3600) * valorHora) / 100) * 100;
        const precioBase = updateData.precio !== undefined 
          ? updateData.precio 
          : Number(viaje.precio) - (Number(viaje.costoEspera) || 0);
        updateData.enEspera = false;
        updateData.inicioEsperaActual = null;
        updateData.tiempoEsperaSegundos = totalSegundos;
        updateData.costoEspera = costoEspera;
        updateData.precio = precioBase + costoEspera;
      }

      const viajeActualizado = await prisma.viaje.update({
        where: { id: viajeId },
        data: updateData,
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true,
              fotoUrl: true,
            },
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              fotoUrl: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true,
                  color: true,
                  latitud: true,
                  longitud: true,
                  ultimaUbicacion: true,
                },
              },
            },
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
              color: true,
              latitud: true,
              longitud: true,
              ultimaUbicacion: true,
            },
          },
          remiseria: {
            select: {
              id: true,
              nombreFantasia: true,
              direccion: true,
              latitud: true,
              longitud: true,
              bajadaBandera: true,
              valorKm: true,
              valorKmRuta: true,
              valorHoraEspera: true,
            },
          },
        },
      });

      if (!viajeActualizado) {
        return res.status(500).json({
          success: false,
          message: 'Error al recuperar el viaje actualizado',
        });
      }

      if (estado === 'EN_CAMINO') {
        if (viaje.estado !== 'EN_CAMINO' || !viajeEnCaminoAtMap.has(viaje.id)) {
          viajeEnCaminoAtMap.set(viaje.id, Date.now());
        }
      } else if (estado === 'EN_CURSO' || estado === 'COMPLETADO' || estado === 'CANCELADO') {
        viajeEnCaminoAtMap.delete(viaje.id);
      }

      // Aprender dónde quedan realmente las direcciones: posición del auto al subir el pasajero
      // (origen) y al terminar (destino). Sin await: no demora la respuesta al chofer.
      if ((estado === 'EN_CURSO' && viaje.estado !== 'EN_CURSO') || (estado === 'COMPLETADO' && viaje.estado !== 'COMPLETADO')) {
        const auto = (viajeActualizado as any).vehiculo || (viajeActualizado as any).chofer?.vehiculo;
        void registrarDireccionConfirmada(viaje, estado === 'EN_CURSO' ? 'origen' : 'destino', auto);
      }

      const enCaminoAtMs = resolverEnCaminoAtMs(viajeActualizado);
      const viajeConTimestamp: any = enCaminoAtMs
        ? { ...viajeActualizado, enCaminoAt: new Date(enCaminoAtMs).toISOString() }
        : viajeActualizado;

      // Si el viaje se completa o avanza y trae distancias, acumular al turno activo del chofer
      const choferId = viaje.choferId;
      if (choferId && ((distCon && distCon > 0) || (distSin && distSin > 0))) {
        const turnoActivo = await prisma.turnoChofer.findFirst({
          where: { choferId, activo: true },
        });
        if (turnoActivo) {
          const deltaCon = (distCon && distCon > 0) ? distCon : 0;
          const deltaSin = (distSin && distSin > 0) ? distSin : 0;
          await prisma.turnoChofer.update({
            where: { id: turnoActivo.id },
            data: {
              kmConPasajero: { increment: deltaCon },
              kmSinPasajero: { increment: deltaSin },
              kmTotalConectado: { increment: deltaCon + deltaSin },
            },
          });
        }
      }

      // Sistema de Tablas + Viajes Encadenados:
      // Si el chofer finaliza el viaje y YA tiene un viaje encadenado ACEPTADO en cola,
      // NO vuelve a la Tabla: ese viaje pasa a ser automáticamente su viaje activo.
      // Si NO tiene viaje en cola, reingresa al FINAL de la Tabla.
      let siguienteViajeEncadenado: any = null;
      if (choferId && estado === 'COMPLETADO') {
        siguienteViajeEncadenado = await liberarChoferTrasFinViaje(choferId, viaje.id);
      }

      // Si el viaje finalizado es en Cuenta Corriente, sumamos al saldo adeudado del cliente.
      // Empresa con tarifa pactada: se carga el precio de la empresa (precioEmpresa), no lo que gana
      // el chofer. Se recalcula con los km reales si el chofer ajustó el precio, y se suma la espera
      // con la tarifa de espera de la empresa.
      if (estado === 'COMPLETADO' && viaje.clienteId && viajeActualizado.metodoPago === 'CUENTA_CORRIENTE') {
        try {
          let montoCuentaCorriente = Number(viajeActualizado.precio || 0);
          const privado = await prisma.viaje.findUnique({
            where: { id: viaje.id },
            select: { precioEmpresa: true, tiempoEsperaSegundos: true, remiseriaId: true },
          });
          if (privado?.precioEmpresa !== null && privado?.precioEmpresa !== undefined) {
            const [clienteTarifa, remTarifa] = await Promise.all([
              prisma.cliente.findUnique({ where: { id: viaje.clienteId }, select: SELECT_TARIFA_EMPRESA }),
              prisma.remiseria.findUnique({
                where: { id: privado.remiseriaId },
                select: { bajadaBandera: true, valorKm: true, valorHoraEspera: true },
              }),
            ]);
            let base = Number(privado.precioEmpresa);
            const kmReales = distCon !== undefined && !isNaN(distCon) ? distCon : 0;
            if (clienteTarifa && req.body.precioFinal !== undefined && kmReales > 0) {
              base = precioEmpresaParaDistancia(clienteTarifa, kmReales, {
                bajadaBanderaDefault: remTarifa?.bajadaBandera || 3500,
                valorKmDefault: remTarifa?.valorKm || 1200,
              });
            }
            const espera = clienteTarifa
              ? costoEsperaEmpresa(clienteTarifa, privado.tiempoEsperaSegundos || 0, remTarifa?.valorHoraEspera || 12000)
              : 0;
            montoCuentaCorriente = base + espera;
            await prisma.viaje.update({ where: { id: viaje.id }, data: { precioEmpresa: montoCuentaCorriente } });
          }
          await prisma.cliente.update({
            where: { id: viaje.clienteId },
            data: {
              saldoCuentaCorriente: {
                increment: montoCuentaCorriente
              }
            }
          });
        } catch (errCC) {
          console.warn('Aviso incrementando saldo cuenta corriente:', errCC);
        }
      }

      // Emitir evento por socket para notificar al cliente y coordinador en tiempo real
      try {
        const { getIO } = await import('../lib/socket');
        const ioInstance = getIO();
        ioInstance.to(viaje.remiseriaId).emit('viaje_estado_actualizado', {
          viajeId: viaje.id,
          estado,
          mensaje: estado === 'EN_CAMINO' ? '¡El chofer está esperando afuera!' : undefined,
          viaje: viajeActualizado,
        });
        if (estado === 'COMPLETADO') {
          emitirLiberacionChofer(ioInstance, viaje.remiseriaId, choferId, siguienteViajeEncadenado);
        }
      } catch (errSocket) {
        // Sockets opcional
      }

      // Notificación Push nativa al cliente en su celular bloqueado
      if (viaje.clienteId) {
        try {
          const { pushNotificationService } = await import('../services/pushNotificationService');
          const choferNombre = viajeActualizado.chofer?.nombre || 'Tu chofer';
          const vehiculo = viajeActualizado.vehiculo;
          const autoStr = vehiculo ? ` (${vehiculo.marca} ${vehiculo.modelo} - ${vehiculo.patente})` : '';

          if (estado === 'EN_CAMINO') {
            const titleEnCamino =
              viaje.tipoServicio === 'ENVIO'
                ? '📦 ¡El chofer llegó a retirar tu envío!'
                : viaje.tipoServicio === 'MANDADO'
                ? '🛍️ ¡El chofer llegó al lugar del mandado!'
                : '🚕 ¡Tu remis está esperando afuera!';
            const bodyEnCamino =
              viaje.tipoServicio === 'ENVIO'
                ? `${choferNombre} ya está en el punto de retiro${autoStr}.`
                : viaje.tipoServicio === 'MANDADO'
                ? `${choferNombre} ya llegó para realizar tu mandado${autoStr}.`
                : `${choferNombre} ya está en tu puerta${autoStr}. ¡Ya podés salir a subirte!`;
            pushNotificationService.enviarACliente(viaje.clienteId, {
              title: titleEnCamino,
              body: bodyEnCamino,
              url: '/cliente/app',
              tag: `afuera-${viaje.id}`,
              vibrate: [500, 200, 500, 200, 700],
            }).catch((e) => console.warn('Push error cliente esperando afuera:', e));
          } else if (estado === 'ACEPTADO') {
            const titleAceptado =
              viaje.tipoServicio === 'ENVIO'
                ? '📦 ¡Envío confirmado!'
                : viaje.tipoServicio === 'MANDADO'
                ? '🛍️ ¡Mandado confirmado!'
                : '🚕 ¡Viaje confirmado!';
            const bodyAceptado =
              viaje.tipoServicio === 'ENVIO'
                ? `${choferNombre} aceptó tu envío y va a retirar el paquete${autoStr}.`
                : viaje.tipoServicio === 'MANDADO'
                ? `${choferNombre} aceptó tu mandado y ya está en camino${autoStr}.`
                : `${choferNombre} aceptó tu viaje y va en camino a buscarte${autoStr}.`;
            pushNotificationService.enviarACliente(viaje.clienteId, {
              title: titleAceptado,
              body: bodyAceptado,
              url: '/cliente/app',
              tag: `confirmado-${viaje.id}`,
            }).catch((e) => console.warn('Push error cliente aceptado:', e));
          }
        } catch (errPush) {
          console.warn('Aviso enviando Push al cliente en actualización de estado:', errPush);
        }
      }

      // Notificación automática por WhatsApp al pasajero
      try {
        const { whatsappBotService } = await import('../services/whatsappBotService');
        whatsappBotService.notificarCambioEstadoPasajero(viajeActualizado, estado).catch(() => {});
      } catch {}

      res.json({
        success: true,
        data: viajeConTimestamp,
        siguienteViajeEncadenado,
        message: siguienteViajeEncadenado
          ? 'Viaje completado. Se activó automáticamente tu próximo viaje en cola.'
          : 'Estado del viaje actualizado',
      });
    } catch (error) {
      console.error('Error actualizando estado del viaje del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Reportar que el chofer llegó al domicilio y el pasajero ya se fue (no-show):
  // cancela el viaje y deja cargado el viaje mínimo pendiente a favor de este chofer X
  async reportarPasajeroAusente(req: AuthenticatedRequest, res: Response) {
    try {
      const { viajeId } = req.params;
      const { observaciones } = req.body || {};

      const viaje = await prisma.viaje.findUnique({
        where: { id: viajeId },
        include: {
          cliente: true,
          chofer: true,
          remiseria: true,
        },
      });

      if (!viaje) {
        return res.status(404).json({ success: false, message: 'Viaje no encontrado' });
      }

      if (viaje.estado === 'COMPLETADO' || viaje.estado === 'CANCELADO') {
        return res.status(400).json({
          success: false,
          message: 'El viaje ya fue finalizado o cancelado',
        });
      }

      const montoMinimo = Number(viaje.remiseria?.bajadaBandera || 3500);
      const choferId = viaje.choferId || req.user?.chofer?.id || null;

      const updatedViaje = await prisma.viaje.update({
        where: { id: viajeId },
        data: {
          estado: 'CANCELADO',
          canceladoPor: 'CHOFER',
          motivoCancelacion:
            observaciones?.trim() || 'Pasajero ausente / ya se retiró del domicilio al llegar el móvil',
          debeAbonarMinimo: true,
          costoCancelacion: montoMinimo,
          canceladoEn: new Date(),
        },
        include: {
          cliente: true,
          chofer: true,
          vehiculo: true,
        },
      });

      // Registrar deuda pendiente a favor del chofer que asistió al domicilio
      const { registrarDeudaCancelacion } = await import('../services/deudaCancelacionService');
      const deuda = await registrarDeudaCancelacion({
        remiseriaId: viaje.remiseriaId,
        clienteId: viaje.clienteId,
        clienteTelefono: viaje.clienteTelefono || viaje.cliente?.telefono || null,
        clienteNombre:
          viaje.clienteNombre ||
          (viaje.cliente ? `${viaje.cliente.nombre} ${viaje.cliente.apellido}`.trim() : null),
        viajeOrigenId: viaje.id,
        choferAcreedorId: choferId,
        monto: montoMinimo,
        motivo: 'PASAJERO_AUSENTE',
        observaciones:
          observaciones?.trim() || 'El móvil llegó al domicilio y el pasajero ya no se encontraba',
      });

      // Reingresar al chofer en la tabla/cola virtual
      if (choferId) {
        ofertasViajesMap.delete(viaje.id);
        await prisma.chofer.update({
          where: { id: choferId },
          data: {
            enParadaVirtual: true,
            paradaVirtualIngreso: new Date(),
          },
        });
      }

      // Notificar vía Socket.IO a central y cliente
      try {
        const { getIO } = await import('../lib/socket');
        const ioInstance = getIO();
        ioInstance.to(viaje.remiseriaId).emit('viaje_cancelado', {
          viajeId: viaje.id,
          motivo: updatedViaje.motivoCancelacion,
          canceladoPor: 'CHOFER',
          debeAbonarMinimo: true,
          costoCancelacion: montoMinimo,
          deudaRegistrada: deuda,
          viaje: updatedViaje,
        });
        ioInstance.to(viaje.remiseriaId).emit('viaje_estado_actualizado', {
          viajeId: viaje.id,
          estado: 'CANCELADO',
          mensaje: `Pasajero ausente: se registró viaje mínimo de $${montoMinimo.toLocaleString('es-AR')} para cobrar en el próximo viaje.`,
          viaje: updatedViaje,
        });
      } catch {}

      res.json({
        success: true,
        data: { viaje: updatedViaje, deuda, montoMinimo },
        message: deuda
          ? `Se registró el viaje mínimo ($${montoMinimo.toLocaleString('es-AR')}) como pago pendiente del pasajero a tu favor.`
          : `Viaje cancelado por pasajero ausente ($${montoMinimo.toLocaleString('es-AR')}).`,
      });
    } catch (error) {
      console.error('Error reportando pasajero ausente:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Reportar que el pasajero NO pagó el viaje (se bajó y salió corriendo, se bajó a buscar la plata y no volvió, etc.).
  // El viaje pasa a IMPAGO: queda registrado para que el dueño lo resuelva, y mientras tanto
  // NO entra en la liquidación (sin comisión para la agencia ni ganancia para el chofer).
  async reportarViajeImpago(req: AuthenticatedRequest, res: Response) {
    try {
      const { viajeId } = req.params;
      const { motivo, observaciones, distanciaKmConPasajero, distanciaKmSinPasajero, precioFinal } = req.body || {};

      const motivosValidos = ['SE_ESCAPO', 'NO_VOLVIO', 'OTRO'];
      if (!motivo || !motivosValidos.includes(motivo)) {
        return res.status(400).json({ success: false, message: 'Indicá qué pasó con el pago del viaje.' });
      }
      const obs = typeof observaciones === 'string' ? observaciones.trim().slice(0, 500) : '';
      if (motivo === 'OTRO' && !obs) {
        return res.status(400).json({ success: false, message: 'Contá brevemente qué pasó.' });
      }

      let choferSolicitanteId = req.user?.chofer?.id;
      if (!choferSolicitanteId && req.user?.id) {
        const ch = await prisma.chofer.findFirst({ where: { userId: req.user.id }, select: { id: true } });
        choferSolicitanteId = ch?.id;
      }

      const viaje = await prisma.viaje.findUnique({ where: { id: viajeId } });
      if (!viaje) {
        return res.status(404).json({ success: false, message: 'Viaje no encontrado' });
      }
      if (!choferSolicitanteId || viaje.choferId !== choferSolicitanteId) {
        return res.status(403).json({ success: false, message: 'Este viaje no está asignado a vos' });
      }
      if (viaje.estado !== 'EN_CURSO') {
        return res.status(400).json({
          success: false,
          message: 'Solo se puede marcar como impago un viaje en curso (con el pasajero ya a bordo).',
        });
      }
      if (viaje.artEmpresaId || viaje.metodoPago === 'CUENTA_CORRIENTE') {
        return res.status(400).json({
          success: false,
          message: 'Este viaje se factura a la empresa / cuenta corriente: no lo paga el pasajero en el momento.',
        });
      }

      const distCon = distanciaKmConPasajero !== undefined ? parseFloat(distanciaKmConPasajero) : NaN;
      const distSin = distanciaKmSinPasajero !== undefined ? parseFloat(distanciaKmSinPasajero) : NaN;

      // Importe que quedó sin cobrar (mismo cálculo que al finalizar: tarifa recalculada + espera)
      let precio =
        precioFinal !== undefined && !isNaN(Number(precioFinal)) && Number(precioFinal) > 0
          ? Math.round(Number(precioFinal) / 100) * 100
          : Number(viaje.precio);
      const updateData: any = {
        estado: 'IMPAGO',
        impagoMotivo: motivo,
        impagoObservaciones: obs || null,
        impagoReportadoEn: new Date(),
        impagoResolucion: 'PENDIENTE',
      };
      const distConFinal = resolverDistanciaConPasajeroAlFinalizar({
        distanciaExistente: viaje.distanciaKmConPasajero,
        distanciaGps: !isNaN(distCon) ? distCon : undefined,
        precioOriginal: Number(viaje.precio || 0),
        precioFinal: precio,
      });
      if (distConFinal !== undefined) updateData.distanciaKmConPasajero = distConFinal;
      if (!isNaN(distSin)) updateData.distanciaKmSinPasajero = distSin;

      if (viaje.enEspera && viaje.inicioEsperaActual) {
        const remiseriaObj = await prisma.remiseria.findUnique({ where: { id: viaje.remiseriaId } });
        const valorHora = remiseriaObj?.valorHoraEspera || 12000;
        const delta = Math.max(0, Math.round((Date.now() - new Date(viaje.inicioEsperaActual).getTime()) / 1000));
        const totalSegundos = (viaje.tiempoEsperaSegundos || 0) + delta;
        const costoEspera = Math.round(((totalSegundos / 3600) * valorHora) / 100) * 100;
        const precioBase =
          precioFinal !== undefined && !isNaN(Number(precioFinal)) && Number(precioFinal) > 0
            ? precio
            : Number(viaje.precio) - (Number(viaje.costoEspera) || 0);
        updateData.tiempoEsperaSegundos = totalSegundos;
        updateData.costoEspera = costoEspera;
        precio = precioBase + costoEspera;
      }
      updateData.enEspera = false;
      updateData.inicioEsperaActual = null;
      updateData.precio = precio;
      updateData.impagoMonto = precio;

      const viajeActualizado = await prisma.viaje.update({
        where: { id: viajeId },
        data: updateData,
        include: {
          cliente: { select: { id: true, nombre: true, apellido: true, telefono: true } },
          chofer: { select: { id: true, nombre: true, apellido: true, numeroChofer: true } },
        },
      });

      viajeEnCaminoAtMap.delete(viaje.id);

      // Los km se recorrieron igual: se suman al turno activo del chofer
      const choferId = viaje.choferId as string;
      if ((distCon > 0) || (distSin > 0)) {
        const turnoActivo = await prisma.turnoChofer.findFirst({ where: { choferId, activo: true } });
        if (turnoActivo) {
          const deltaCon = distCon > 0 ? distCon : 0;
          const deltaSin = distSin > 0 ? distSin : 0;
          await prisma.turnoChofer.update({
            where: { id: turnoActivo.id },
            data: {
              kmConPasajero: { increment: deltaCon },
              kmSinPasajero: { increment: deltaSin },
              kmTotalConectado: { increment: deltaCon + deltaSin },
            },
          });
        }
      }

      // No cobró el viaje: vuelve a la Tabla en el puesto #1 para salir primero
      const siguienteViajeEncadenado = await liberarChoferTrasFinViaje(choferId, viaje.id, {
        alPrincipio: true,
        remiseriaId: viaje.remiseriaId,
      });

      try {
        const { getIO } = await import('../lib/socket');
        const ioInstance = getIO();
        ioInstance.to(viaje.remiseriaId).emit('viaje_estado_actualizado', {
          viajeId: viaje.id,
          estado: 'IMPAGO',
          viaje: viajeActualizado,
        });
        ioInstance.to(viaje.remiseriaId).emit('viaje_impago_reportado', {
          viajeId: viaje.id,
          monto: precio,
          motivo,
          chofer: viajeActualizado.chofer,
        });
        emitirLiberacionChofer(ioInstance, viaje.remiseriaId, choferId, siguienteViajeEncadenado);
      } catch {}

      res.json({
        success: true,
        data: viajeActualizado,
        siguienteViajeEncadenado,
        message: siguienteViajeEncadenado
          ? `Viaje registrado como impago ($${precio.toLocaleString('es-AR')}). No se te descuenta comisión. Se activó tu próximo viaje en cola.`
          : `Viaje registrado como impago ($${precio.toLocaleString('es-AR')}). No se te descuenta comisión y volvés a la Tabla en el puesto #1.`,
      });
    } catch (error) {
      console.error('Error reportando viaje impago:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Marcar como cobrada una deuda pendiente de cancelación/ausencia (cobrada por el chofer Y para entregar al chofer X)
  async cobrarDeudaCancelacion(req: AuthenticatedRequest, res: Response) {
    try {
      const { deudaId } = req.params;
      const { viajeCobroId, observaciones } = req.body || {};

      const choferCobradorId = await resolverChoferIdDeUsuario(req);
      if (!choferCobradorId) {
        return res.status(401).json({ success: false, message: 'No se pudo identificar al chofer cobrador' });
      }

      const { marcarDeudaCancelacionCobrada } = await import('../services/deudaCancelacionService');
      const deuda = await marcarDeudaCancelacionCobrada({
        deudaId,
        choferCobradorId,
        viajeCobroId: viajeCobroId || null,
        observaciones: observaciones || null,
      });

      const monto = `$${Number(deuda.monto).toLocaleString('es-AR')}`;
      const acreedor = deuda.choferAcreedor;
      const esPropia = deuda.choferAcreedorId === choferCobradorId;

      if (!esPropia) {
        avisarCambioDeuda(deuda.remiseriaId, deuda);
        const cobrador = deuda.choferCobrador;
        const fechaOrigen = deuda.viajeOrigen?.fecha
          ? new Date(deuda.viajeOrigen.fecha).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' })
          : null;
        try {
          const { pushNotificationService } = await import('../services/pushNotificationService');
          pushNotificationService
            .enviarAChofer(deuda.choferAcreedorId, {
              title: `💵 Cobraron ${monto} a tu favor`,
              body: `El Móvil #${cobrador?.numeroChofer} (${cobrador?.nombre} ${cobrador?.apellido}) le cobró al pasajero la cancelación${fechaOrigen ? ` del ${fechaOrigen}` : ''}. Te lo tiene que entregar: cuando lo recibas, confirmalo en la app.`,
              url: '/chofer/app',
              tag: `deuda-cobrada-${deuda.id}`,
              data: { deudaId: deuda.id },
            })
            .catch(() => {});
        } catch {}
      }

      res.json({
        success: true,
        data: deuda,
        message: esPropia
          ? `Cobro de ${monto} registrado. Era tuyo: se suma a tu liquidación y pagás la comisión como en un viaje.`
          : `Cobro de ${monto} registrado. Tenés que entregárselo al Móvil #${acreedor.numeroChofer} (${acreedor.nombre} ${acreedor.apellido}); ya le avisamos.`,
      });
    } catch (error: any) {
      if (error instanceof DeudaCancelacionError) {
        return res.status(error.status).json({ success: false, message: error.message });
      }
      console.error('Error marcando deuda de cancelación como cobrada:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Cobros de cancelaciones entre choferes que falta confirmar como entregados
  async getEntregasDeudas(req: AuthenticatedRequest, res: Response) {
    try {
      const choferId = await resolverChoferIdDeUsuario(req);
      if (!choferId) return res.status(401).json({ success: false, message: 'Chofer no identificado' });

      const { listarEntregasPendientesChofer } = await import('../services/deudaCancelacionService');
      const data = await listarEntregasPendientesChofer(choferId);
      res.json({ success: true, data });
    } catch (error) {
      console.error('Error listando entregas de deudas:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // El chofer X confirma que el chofer Y le entregó la plata que cobró por él
  async confirmarEntregaDeuda(req: AuthenticatedRequest, res: Response) {
    try {
      const choferId = await resolverChoferIdDeUsuario(req);
      if (!choferId) return res.status(401).json({ success: false, message: 'Chofer no identificado' });

      const { confirmarEntregaDeuda } = await import('../services/deudaCancelacionService');
      const deuda = await confirmarEntregaDeuda({ deudaId: req.params.deudaId, choferAcreedorId: choferId });

      avisarCambioDeuda(deuda.remiseriaId, deuda);
      const monto = `$${Number(deuda.monto).toLocaleString('es-AR')}`;
      if (deuda.choferCobradorId) {
        try {
          const { pushNotificationService } = await import('../services/pushNotificationService');
          pushNotificationService
            .enviarAChofer(deuda.choferCobradorId, {
              title: '✅ Entrega confirmada',
              body: `El Móvil #${deuda.choferAcreedor.numeroChofer} confirmó que le entregaste los ${monto}.`,
              url: '/chofer/app',
              tag: `deuda-entregada-${deuda.id}`,
            })
            .catch(() => {});
        } catch {}
      }

      res.json({
        success: true,
        data: deuda,
        message: `Listo: confirmaste que recibiste ${monto}. Se suma a tu liquidación y pagás la comisión como en un viaje.`,
      });
    } catch (error: any) {
      if (error instanceof DeudaCancelacionError) {
        return res.status(error.status).json({ success: false, message: error.message });
      }
      console.error('Error confirmando entrega de deuda:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Avisar al cliente que el chofer está llegando (a pocas cuadras)
  async avisarLlegando(req: AuthenticatedRequest, res: Response) {
    try {
      const viajeId = req.params.viajeId || req.params.id;
      const viaje = await prisma.viaje.findUnique({
        where: { id: viajeId },
        include: {
          chofer: true,
          vehiculo: true,
          cliente: true,
        },
      });

      if (!viaje) {
        return res.status(404).json({ success: false, message: 'Viaje no encontrado' });
      }

      const choferNombre = viaje.chofer?.nombre || 'El chofer';
      const vehiculo = viaje.vehiculo;
      const autoStr = vehiculo ? ` (${vehiculo.marca} ${vehiculo.modelo} - ${vehiculo.patente})` : '';

      try {
        const { getIO } = await import('../lib/socket');
        const ioInstance = getIO();
        ioInstance.to(viaje.remiseriaId).emit('chofer_llegando', {
          viajeId: viaje.id,
          mensaje: `🚕 ¡${choferNombre}${autoStr} está llegando a tu ubicación! Podés ir preparándote.`,
          choferNombre,
          vehiculo,
          viaje,
        });
      } catch (errSocket) {}

      // Notificación Push nativa al cliente en su celular bloqueado
      if (viaje.clienteId) {
        try {
          const { pushNotificationService } = await import('../services/pushNotificationService');
          pushNotificationService.enviarACliente(viaje.clienteId, {
            title: '🚕 ¡Tu remis está llegando!',
            body: `${choferNombre}${autoStr} está a pocas cuadras. ¡Podés ir preparándote!`,
            url: '/cliente/app',
            tag: `llegando-${viaje.id}`,
            vibrate: [400, 200, 400, 200, 600],
          }).catch((e) => console.warn('Push error cliente chofer llegando:', e));
        } catch (errPush) {
          console.warn('Aviso enviando Push al cliente en avisarLlegando:', errPush);
        }
      }

      // Notificación automática por WhatsApp al pasajero
      try {
        const { whatsappBotService } = await import('../services/whatsappBotService');
        whatsappBotService.notificarCambioEstadoPasajero(viaje, 'LLEGANDO').catch(() => {});
      } catch {}

      res.json({
        success: true,
        message: 'Aviso de llegada enviado al cliente',
      });
    } catch (error) {
      console.error('Error al avisar que el chofer está llegando:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Agregar parada intermedia desde la app del chofer (a pedido del pasajero o desvío)
  async agregarParada(req: AuthenticatedRequest, res: Response) {
    try {
      const viajeId = req.params.viajeId || req.params.id;
      const { direccion, lat, lon } = req.body;

      if (!direccion || !direccion.trim()) {
        return res.status(400).json({ success: false, message: 'La dirección de la parada es requerida' });
      }

      const viaje = await prisma.viaje.findUnique({
        where: { id: viajeId },
        include: { remiseria: true, chofer: true, vehiculo: true, cliente: true },
      });

      if (!viaje) {
        return res.status(404).json({ success: false, message: 'Viaje no encontrado' });
      }

      if (!['PENDIENTE', 'ACEPTADO', 'EN_CAMINO', 'EN_CURSO'].includes(viaje.estado)) {
        return res.status(400).json({ success: false, message: 'No se pueden agregar paradas a un viaje finalizado o cancelado' });
      }

      let paradasActuales: any[] = [];
      if (viaje.paradas) {
        try {
          paradasActuales = JSON.parse(viaje.paradas);
          if (!Array.isArray(paradasActuales)) paradasActuales = [];
        } catch {
          paradasActuales = [];
        }
      }

      const nuevaParada = {
        id: `parada-${Date.now()}`,
        direccion: direccion.trim(),
        lat: lat ? parseFloat(lat) : undefined,
        lon: lon ? parseFloat(lon) : undefined,
        completada: false,
        orden: paradasActuales.length + 1,
      };

      paradasActuales.push(nuevaParada);

      let latO: number | undefined;
      let lonO: number | undefined;
      let latD: number | undefined;
      let lonD: number | undefined;

      if (viaje.origenDetallado && viaje.origenDetallado.includes(',')) {
        const parts = viaje.origenDetallado.split(',');
        latO = parseFloat(parts[0]);
        lonO = parseFloat(parts[1]);
      }
      if (viaje.destinoDetallado && viaje.destinoDetallado.includes(',')) {
        const parts = viaje.destinoDetallado.split(',');
        latD = parseFloat(parts[0]);
        lonD = parseFloat(parts[1]);
      }

      const { calcularPrecioViaje } = await import('./clienteController');
      const remiseria = viaje.remiseria || (await prisma.remiseria.findFirst());
      const valorKm = remiseria?.valorKm || 1200;
      const precioBaseAnterior = Number(viaje.precio) - (Number(viaje.costoEspera) || 0);

      const cotizacion = await calcularPrecioViaje(
        viaje.origen,
        viaje.destino,
        latO,
        lonO,
        latD,
        lonD,
        paradasActuales
      );

      const costoParadaAdicional = Math.round((valorKm * 1.5) / 100) * 100;
      const nuevoPrecioBase = Math.max(cotizacion.precio, precioBaseAnterior + costoParadaAdicional);
      const precioFinal = Math.round((nuevoPrecioBase + (viaje.costoEspera || 0)) / 100) * 100;

      const updatedViaje = await prisma.viaje.update({
        where: { id: viajeId },
        data: {
          paradas: JSON.stringify(paradasActuales),
          precio: precioFinal,
        },
        include: {
          chofer: true,
          vehiculo: true,
          cliente: true,
        },
      });

      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        if (updatedViaje.choferId) invalidarChoferCache(updatedViaje.choferId);
        const io = getIO();
        io.to(viaje.remiseriaId).emit('parada_agregada', {
          viajeId,
          nuevaParada,
          paradas: paradasActuales,
          nuevoPrecio: precioFinal,
          viaje: updatedViaje,
        });
      } catch {}

      res.json({
        success: true,
        data: updatedViaje,
        message: 'Parada intermedia agregada exitosamente',
      });
    } catch (error) {
      console.error('Error al agregar parada desde chofer:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Control de Espera (Iniciar / Pausar espera con recargo dinámico)
  async controlarEspera(req: AuthenticatedRequest, res: Response) {
    try {
      const { viajeId } = req.params;
      const { accion } = req.body; // 'INICIAR' | 'PAUSAR'

      const viaje = await prisma.viaje.findUnique({
        where: { id: viajeId },
        include: { remiseria: true },
      });

      if (!viaje) {
        return res.status(404).json({ success: false, message: 'Viaje no encontrado' });
      }

      const valorHoraEspera = viaje.remiseria?.valorHoraEspera || 12000;
      let nuevoTiempoEspera = viaje.tiempoEsperaSegundos || 0;
      let enEspera = viaje.enEspera;
      let inicioEsperaActual = viaje.inicioEsperaActual;

      if (accion === 'INICIAR') {
        if (viaje.estado === 'EN_CAMINO' && !viaje.enEspera && (viaje.tiempoEsperaSegundos || 0) === 0) {
          const enCaminoAtMs = resolverEnCaminoAtMs(viaje);
          if (enCaminoAtMs !== null) {
            const transcurridosSeg = Math.max(0, Math.floor((Date.now() - enCaminoAtMs) / 1000));
            if (transcurridosSeg < ESPERA_GRACIA_SEGUNDOS) {
              const restantesSeg = ESPERA_GRACIA_SEGUNDOS - transcurridosSeg;
              const mins = Math.floor(restantesSeg / 60);
              const secs = restantesSeg % 60;
              return res.status(400).json({
                success: false,
                esperaBloqueadaPorGracia: true,
                segundosRestantesGracia: restantesSeg,
                enCaminoAt: new Date(enCaminoAtMs).toISOString(),
                message: `Esperá los 3 minutos de cortesía antes de activar la espera (faltan ${mins}:${secs < 10 ? '0' : ''}${secs}).`,
              });
            }
          }
        }
        enEspera = true;
        inicioEsperaActual = new Date();
      } else if (accion === 'PAUSAR') {
        if (enEspera && inicioEsperaActual) {
          const deltaSegundos = Math.max(
            0,
            Math.round((new Date().getTime() - new Date(inicioEsperaActual).getTime()) / 1000)
          );
          nuevoTiempoEspera += deltaSegundos;
        }
        enEspera = false;
        inicioEsperaActual = null;
      }

      // Redondear siempre en múltiplos de 100
      const costoEspera = Math.round(((nuevoTiempoEspera / 3600) * valorHoraEspera) / 100) * 100;
      const precioBase = Number(viaje.precio) - (Number(viaje.costoEspera) || 0);
      const precioTotal = precioBase + costoEspera;

      const updatedViaje = await prisma.viaje.update({
        where: { id: viajeId },
        data: {
          enEspera,
          inicioEsperaActual,
          tiempoEsperaSegundos: nuevoTiempoEspera,
          costoEspera,
          precio: precioTotal,
        },
      });

      try {
        const { getIO } = await import('../lib/socket');
        const ioInstance = getIO();
        ioInstance.to(viaje.remiseriaId).emit('espera_actualizada', {
          viajeId,
          enEspera,
          inicioEsperaActual,
          tiempoEsperaSegundos: nuevoTiempoEspera,
          costoEspera,
          valorHoraEspera,
          nuevoPrecio: precioTotal,
          viaje: updatedViaje,
        });
      } catch (errSocket) {}

      res.json({
        success: true,
        data: {
          enEspera,
          inicioEsperaActual,
          tiempoEsperaSegundos: nuevoTiempoEspera,
          costoEspera,
          precioTotal,
        },
        message: accion === 'INICIAR' ? 'Espera iniciada' : 'Espera pausada',
      });
    } catch (error) {
      console.error('Error al controlar espera del viaje:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Enviar mensaje de chat desde la app del chofer (Deshabilitado en R1 -> HTTP 410 Gone)
  async enviarMensajeChat(_req: AuthenticatedRequest, res: Response) {
    return res.status(410).json({
      success: false,
      message: 'El chat interno entre pasajero y chofer fue deshabilitado.',
    });
  },

  // Obtener historial de viajes del chofer
  async getMisViajes(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId && req.user?.id) {
        const choferByUser = await prisma.chofer.findFirst({
          where: { userId: req.user.id },
        });
        if (choferByUser) choferId = choferByUser.id;
      }

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const { fecha, desde, hasta } = req.query;
      const whereClause: any = { choferId };

      if (fecha && typeof fecha === 'string') {
        const parts = fecha.split('-');
        if (parts.length === 3) {
          const year = parseInt(parts[0], 10);
          const month = parseInt(parts[1], 10) - 1;
          const day = parseInt(parts[2], 10);
          const startOfDay = new Date(year, month, day, 0, 0, 0, 0);
          const endOfDay = new Date(year, month, day, 23, 59, 59, 999);
          whereClause.fecha = { gte: startOfDay, lte: endOfDay };
        }
      } else if (desde || hasta) {
        whereClause.fecha = {};
        if (desde && typeof desde === 'string') {
          const parts = desde.split('-');
          whereClause.fecha.gte =
            parts.length === 3 && !desde.includes('T')
              ? new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 0, 0, 0, 0)
              : new Date(desde);
        }
        if (hasta && typeof hasta === 'string') {
          const parts = hasta.split('-');
          whereClause.fecha.lte =
            parts.length === 3 && !hasta.includes('T')
              ? new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 23, 59, 59, 999)
              : new Date(hasta);
        }
      }

      // Paginación (opcional): ?limit=N&cursor=<id del último viaje recibido>. Sin limit devuelve todo
      // (compatibilidad). Orden estable por fecha e id para que el cursor no saltee ni repita viajes.
      const limitNum = Math.min(Math.max(parseInt(String(req.query.limit || '0'), 10) || 0, 0), 500);
      const cursor = typeof req.query.cursor === 'string' && req.query.cursor ? req.query.cursor : null;

      // Los totales del período se calculan en la base (solo en la primera página), así el historial
      // muestra la recaudación y los km correctos aunque no estén cargados todos los viajes.
      const resumenPromise =
        limitNum && !cursor
          ? Promise.all([
              prisma.viaje.count({ where: whereClause }),
              prisma.viaje.aggregate({
                where: { ...whereClause, estado: 'COMPLETADO' },
                _sum: { precio: true },
              }),
              prisma.viaje.aggregate({ where: whereClause, _sum: { distanciaKmConPasajero: true } }),
            ])
          : Promise.resolve(null);

      const viajesPromise = prisma.viaje.findMany({
        where: whereClause,
        ...(limitNum ? { take: limitNum + 1 } : {}),
        ...(limitNum && cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: {
          cliente: {
            // Sin fotoUrl: el historial no la muestra y es base64 (~190 KB por pasajero con foto)
            select: {
              nombre: true,
              apellido: true,
              telefono: true,
            },
          },
          vehiculo: {
            select: {
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
        orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
      });

      const [viajesPagina, resumen] = await Promise.all([viajesPromise, resumenPromise]);
      const hayMas = Boolean(limitNum) && viajesPagina.length > limitNum;
      const viajes = hayMas ? viajesPagina.slice(0, limitNum) : viajesPagina;

      res.json({
        success: true,
        data: viajes,
        ...(limitNum
          ? {
              paginacion: {
                hayMas,
                siguienteCursor: hayMas ? viajes[viajes.length - 1]?.id ?? null : null,
              },
            }
          : {}),
        ...(resumen
          ? {
              resumen: {
                totalViajes: resumen[0],
                totalRecaudado: Number(resumen[1]._sum.precio || 0),
                totalKmConPas: Number(resumen[2]._sum.distanciaKmConPasajero || 0),
              },
            }
          : {}),
      });
    } catch (error) {
      console.error('Error obteniendo viajes del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Obtener historial de turnos del chofer (con métricas y vehículo)
  async getMisTurnos(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId && req.user?.id) {
        const choferByUser = await prisma.chofer.findFirst({
          where: { userId: req.user.id },
        });
        if (choferByUser) choferId = choferByUser.id;
      }

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const { fecha, desde, hasta } = req.query;
      const whereClause: any = { choferId };

      if (fecha && typeof fecha === 'string') {
        const parts = fecha.split('-');
        if (parts.length === 3) {
          const year = parseInt(parts[0], 10);
          const month = parseInt(parts[1], 10) - 1;
          const day = parseInt(parts[2], 10);
          const startOfDay = new Date(year, month, day, 0, 0, 0, 0);
          const endOfDay = new Date(year, month, day, 23, 59, 59, 999);
          whereClause.OR = [
            { fechaInicio: { gte: startOfDay, lte: endOfDay } },
            { fechaFin: { gte: startOfDay, lte: endOfDay } },
            { activo: true, fechaInicio: { lte: endOfDay } },
          ];
        }
      } else if (desde || hasta) {
        let dDate: Date | null = null;
        let hDate: Date | null = null;

        if (desde && typeof desde === 'string') {
          const parts = desde.split('-');
          dDate =
            parts.length === 3
              ? new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 0, 0, 0, 0)
              : new Date(desde);
        }
        if (hasta && typeof hasta === 'string') {
          const parts = hasta.split('-');
          hDate =
            parts.length === 3
              ? new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 23, 59, 59, 999)
              : new Date(hasta);
        }

        if (dDate && hDate) {
          whereClause.OR = [
            { fechaInicio: { gte: dDate, lte: hDate } },
            { fechaFin: { gte: dDate, lte: hDate } },
            { activo: true, fechaInicio: { lte: hDate } },
          ];
        } else if (dDate) {
          whereClause.OR = [
            { fechaInicio: { gte: dDate } },
            { fechaFin: { gte: dDate } },
            { activo: true },
          ];
        } else if (hDate) {
          whereClause.fechaInicio = { lte: hDate };
        }
      }

      const turnos = await prisma.turnoChofer.findMany({
        where: whereClause,
        include: {
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
              color: true,
            },
          },
        },
        orderBy: {
          fechaInicio: 'desc',
        },
      });

      res.json({
        success: true,
        data: turnos,
      });
    } catch (error) {
      console.error('Error obteniendo turnos del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // ==========================================
  // TURNOS Y TRACKING DE KILOMETRAJE
  // ==========================================

  // Obtener el turno activo actual del chofer
  async getTurnoActivo(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          omit: { fotoUrl: true },
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const turnoActivo = await prisma.turnoChofer.findFirst({
        where: { choferId, activo: true },
        include: {
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
        orderBy: { fechaInicio: 'desc' },
      });

      res.json({
        success: true,
        data: turnoActivo,
      });
    } catch (error) {
      console.error('Error al obtener turno activo:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Iniciar manualmente un turno de trabajo
  async iniciarTurno(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || req.body?.choferId;
      const { odometroInicio, observaciones } = req.body;

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(401).json({
          success: false,
          message: 'No se pudo identificar al chofer',
        });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      // Si ya hay un turno activo, lo retornamos
      let turno = await prisma.turnoChofer.findFirst({
        where: { choferId, activo: true },
      });

      if (!turno) {
        const odoVal = odometroInicio !== undefined ? parseFloat(odometroInicio) : null;
        turno = await prisma.turnoChofer.create({
          data: {
            choferId,
            vehiculoId: chofer.vehiculoId || null,
            activo: true,
            odometroInicio: odoVal !== null && !isNaN(odoVal) ? odoVal : null,
            observaciones,
          },
        });
      }

      // Asegurar que el chofer quede en estado online
      await prisma.chofer.update({
        where: { id: choferId },
        data: { isOnline: true },
      });

      res.json({
        success: true,
        data: turno,
        message: 'Turno iniciado correctamente',
      });
    } catch (error) {
      console.error('Error al iniciar turno:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Finalizar el turno activo del chofer con cálculo de Arqueo de Caja
  async finalizarTurno(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || req.body?.choferId;
      const { odometroFin, observaciones, gastoCombustible, otroGasto } = req.body || {};

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(401).json({
          success: false,
          message: 'No se pudo identificar al chofer',
        });
      }

      const choferInfo = await prisma.chofer.findUnique({
        where: { id: choferId },
        include: { vehiculo: true },
      });

      const ahoraCierre = new Date();

      // Registrar gastos olvidados ingresados al cerrar turno (combustible/GNC y/u otros gastos)
      const gastosACrear: Array<{
        choferId: string;
        vehiculoId: string | null;
        tipo: any;
        subtipoCombustible?: any;
        monto: number;
        fecha: Date;
        descripcion: string | null;
      }> = [];

      if (gastoCombustible && Number(gastoCombustible.monto) > 0) {
        const subtipo =
          gastoCombustible.subtipoCombustible === 'GNC' ? 'GNC' : 'NAFTA_GASOIL';
        gastosACrear.push({
          choferId,
          vehiculoId: choferInfo?.vehiculoId || null,
          tipo: 'COMBUSTIBLE',
          subtipoCombustible: subtipo,
          monto: parseFloat(String(gastoCombustible.monto)),
          fecha: ahoraCierre,
          descripcion:
            (gastoCombustible.descripcion && String(gastoCombustible.descripcion).trim()) ||
            `Combustible (${subtipo === 'GNC' ? 'GNC' : 'Nafta/Gasoil'}) cargado al cierre de turno`,
        });
      }

      if (otroGasto && Number(otroGasto.monto) > 0) {
        const tiposValidos = ['REPARACION', 'MANTENIMIENTO', 'PEAJE', 'LAVADO', 'OTRO'];
        const tipoElegido = tiposValidos.includes(otroGasto.tipo) ? otroGasto.tipo : 'OTRO';
        gastosACrear.push({
          choferId,
          vehiculoId: choferInfo?.vehiculoId || null,
          tipo: tipoElegido,
          monto: parseFloat(String(otroGasto.monto)),
          fecha: ahoraCierre,
          descripcion:
            (otroGasto.descripcion && String(otroGasto.descripcion).trim()) ||
            'Gasto cargado al cierre de turno',
        });
      }

      if (gastosACrear.length > 0) {
        await prisma.gastoChofer.createMany({ data: gastosACrear });
      }

      const turnosActivos = await prisma.turnoChofer.findMany({
        where: { choferId, activo: true },
      });

      const odoVal = odometroFin !== undefined && odometroFin !== null && odometroFin !== '' ? parseFloat(odometroFin) : null;
      let ultimoTurnoId: string | undefined = undefined;

      for (const t of turnosActivos) {
        ultimoTurnoId = t.id;
        await prisma.turnoChofer.update({
          where: { id: t.id },
          data: {
            activo: false,
            fechaFin: ahoraCierre,
            odometroFin: odoVal !== null && !isNaN(odoVal) ? odoVal : null,
            observaciones: observaciones || t.observaciones,
          },
        });
      }

      // Desconectar al chofer, quitarlo de parada virtual y resetear rechazos consecutivos
      await prisma.chofer.update({
        where: { id: choferId },
        data: {
          isOnline: false,
          enParadaVirtual: false,
          paradaVirtualIngreso: null,
          rechazosConsecutivos: 0,
        },
      });

      // Notificar al mapa en vivo para quitar al chofer al finalizar turno
      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(choferId);
        const io = getIO();
        if (io && choferInfo?.remiseriaId) {
          io.to(choferInfo.remiseriaId).emit('vehiculo_movido', {
            id: choferInfo.vehiculoId || choferInfo.id,
            choferId: choferInfo.id,
            vehiculoId: choferInfo.vehiculoId,
            patente: choferInfo.vehiculo?.patente || 'Auto Propio',
            chofer: `${choferInfo.nombre} ${choferInfo.apellido}`.trim(),
            estado: 'fuera_servicio',
            desconectado: true,
            ultimaActualizacion: ahoraCierre.toISOString(),
          });
        }
      } catch (wsErr) {
        console.warn('Aviso socket al finalizar turno:', wsErr);
      }

      choferHeartbeatMap.delete(choferId);
      limpiarGpsChofer(choferId, choferInfo?.vehiculoId);
      try {
        const { invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(choferId);
      } catch {}

      // Calcular Arqueo de Cierre del Turno finalizado
      const resumenCierre = await choferController.calcularArqueoInterno(choferId, ultimoTurnoId);

      // Si el chofer NO es propietario, enviar email automático al dueño del vehículo con el detalle del turno
      if (resumenCierre && choferInfo && !choferInfo.esPropietario) {
        const vehiculoTurno = resumenCierre.vehiculo || choferInfo.vehiculo;
        const emailPropietario = (vehiculoTurno as any)?.propietarioEmail;
        if (emailPropietario) {
          import('../lib/mailer')
            .then(({ sendCierreTurnoPropietarioEmail }) =>
              sendCierreTurnoPropietarioEmail(emailPropietario, {
                propietarioNombre: (vehiculoTurno as any)?.propietario || 'Propietario',
                choferNombre: `${choferInfo.nombre} ${choferInfo.apellido}`.trim(),
                numeroChofer: choferInfo.numeroChofer,
                vehiculoPatente: vehiculoTurno?.patente || 'Sin patente',
                vehiculoModelo: `${vehiculoTurno?.marca || ''} ${vehiculoTurno?.modelo || ''}`.trim() || 'Vehículo',
                fechaInicio: resumenCierre.turno.fechaInicio,
                fechaFin: resumenCierre.turno.fechaFin || ahoraCierre,
                totalViajes: resumenCierre.viajes.total,
                kmTotalConectado: resumenCierre.turno.kmTotalConectado,
                kmConPasajero: resumenCierre.turno.kmConPasajero,
                bruto: resumenCierre.viajes.totalBruto,
                comisionChofer30: resumenCierre.liquidacion.comisionChofer,
                comisionAgencia20: resumenCierre.liquidacion.comisionAgencia20,
                comisionAgencia15: resumenCierre.liquidacion.comisionAgencia15,
                combustible: resumenCierre.gastos.totalCombustible,
                otrosGastos: resumenCierre.gastos.totalOtrosGastos,
                netoAuto: resumenCierre.liquidacion.netoAuto,
                totalEfectivo: resumenCierre.viajes.totalEfectivo,
                totalTransferenciaAgencia: resumenCierre.viajes.totalTransferenciaAgencia,
                totalTransferenciaPropia: resumenCierre.viajes.totalTransferenciaPropia,
                totalCuentaCorriente: resumenCierre.viajes.totalCuentaCorriente,
                gastosDetalle: resumenCierre.gastos.items,
              })
            )
            .catch((mailErr) => console.warn('Aviso envío email cierre turno propietario:', mailErr));
        } else {
          console.info(
            `[CierreTurno] Chofer no propietario ${choferInfo.nombre} cerró turno con ${vehiculoTurno?.patente || 'sin vehículo'}; el vehículo aún no tiene propietarioEmail configurado.`
          );
        }
      }

      res.json({
        success: true,
        message: 'Turno finalizado correctamente',
        data: {
          resumenCierre,
        },
      });
    } catch (error) {
      console.error('Error al finalizar turno:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Actualizar kilometraje acumulado en tiempo real en el turno activo
  async actualizarKmTurno(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || req.body?.choferId;
      const { kmConPasajeroDelta, kmSinPasajeroDelta } = req.body;

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          omit: { fotoUrl: true },
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(401).json({
          success: false,
          message: 'No se pudo identificar al chofer',
        });
      }

      let turnoActivo = await prisma.turnoChofer.findFirst({
        where: { choferId, activo: true },
        orderBy: { fechaInicio: 'desc' },
      });

      if (!turnoActivo) {
        // Si no tiene turno activo pero está sumando km, creamos uno
        const chofer = await prisma.chofer.findUnique({ omit: { fotoUrl: true }, where: { id: choferId } });
        turnoActivo = await prisma.turnoChofer.create({
          data: {
            choferId,
            vehiculoId: chofer?.vehiculoId || null,
            activo: true,
          },
        });
      }

      const deltaCon = kmConPasajeroDelta ? Math.max(0, parseFloat(kmConPasajeroDelta)) : 0;
      const deltaSin = kmSinPasajeroDelta ? Math.max(0, parseFloat(kmSinPasajeroDelta)) : 0;
      const deltaTotal = deltaCon + deltaSin;

      if (deltaTotal > 0) {
        turnoActivo = await prisma.turnoChofer.update({
          where: { id: turnoActivo.id },
          data: {
            kmConPasajero: { increment: deltaCon },
            kmSinPasajero: { increment: deltaSin },
            kmTotalConectado: { increment: deltaTotal },
          },
        });
      }

      res.json({
        success: true,
        data: turnoActivo,
      });
    } catch (error) {
      console.error('Error al actualizar km del turno:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // ==========================================
  // GASTOS DEL CHOFER (COMBUSTIBLE, REPARACIONES, ETC.)
  // ==========================================

  // Listar gastos cargados por el chofer
  async getMisGastos(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const { tipo, subtipoCombustible, fechaDesde, fechaHasta } = req.query;
      let whereClause: any = { choferId };

      if (tipo && typeof tipo === 'string' && tipo !== 'TODOS') {
        if (tipo === 'NAFTA_GASOIL') {
          whereClause.tipo = 'COMBUSTIBLE';
          whereClause.subtipoCombustible = 'NAFTA_GASOIL';
        } else if (tipo === 'GNC') {
          whereClause.tipo = 'COMBUSTIBLE';
          whereClause.subtipoCombustible = 'GNC';
        } else {
          whereClause.tipo = tipo;
        }
      }

      if (subtipoCombustible && typeof subtipoCombustible === 'string') {
        whereClause.subtipoCombustible = subtipoCombustible;
      }

      if (fechaDesde || fechaHasta) {
        whereClause.fecha = {};
        if (fechaDesde) whereClause.fecha.gte = new Date(fechaDesde as string);
        if (fechaHasta) whereClause.fecha.lte = new Date(fechaHasta as string);
      }

      const gastos = await prisma.gastoChofer.findMany({
        where: whereClause,
        include: {
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
        orderBy: { fecha: 'desc' },
      });

      res.json({
        success: true,
        data: gastos,
      });
    } catch (error) {
      console.error('Error al obtener gastos del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Registrar un nuevo gasto
  async crearGasto(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || req.body?.choferId;
      const { tipo, subtipoCombustible, monto, kilometraje, litros, descripcion, comprobanteUrl, fecha } = req.body;

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(401).json({
          success: false,
          message: 'No se pudo identificar al chofer',
        });
      }

      const tiposValidos = ['COMBUSTIBLE', 'REPARACION', 'MANTENIMIENTO', 'PEAJE', 'LAVADO', 'OTRO'];
      if (!tipo || !tiposValidos.includes(tipo)) {
        return res.status(400).json({
          success: false,
          message: 'Tipo de gasto inválido',
        });
      }

      const montoFloat = parseFloat(monto);
      if (isNaN(montoFloat) || montoFloat <= 0) {
        return res.status(400).json({
          success: false,
          message: 'El monto debe ser un número mayor a 0',
        });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        select: { id: true, vehiculoId: true },
      });

      const kmFloat = kilometraje !== undefined && kilometraje !== '' ? parseFloat(kilometraje) : null;
      const litrosFloat = litros !== undefined && litros !== '' ? parseFloat(litros) : null;

      let subTipoVal: 'NAFTA_GASOIL' | 'GNC' | null = null;
      if (tipo === 'COMBUSTIBLE') {
        subTipoVal = subtipoCombustible === 'GNC' ? 'GNC' : 'NAFTA_GASOIL';
      }

      const gasto = await prisma.gastoChofer.create({
        data: {
          choferId,
          vehiculoId: chofer?.vehiculoId || null,
          tipo,
          subtipoCombustible: subTipoVal,
          monto: montoFloat,
          kilometraje: kmFloat !== null && !isNaN(kmFloat) ? kmFloat : null,
          litros: litrosFloat !== null && !isNaN(litrosFloat) ? litrosFloat : null,
          descripcion: descripcion || null,
          comprobanteUrl: comprobanteUrl || null,
          fecha: fecha ? new Date(fecha) : new Date(),
        },
        include: {
          vehiculo: {
            select: {
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
      });

      res.status(201).json({
        success: true,
        data: gasto,
        message: 'Gasto registrado correctamente',
      });
    } catch (error) {
      console.error('Error al crear gasto del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Eliminar un gasto
  async eliminarGasto(req: AuthenticatedRequest, res: Response) {
    try {
      const { gastoId } = req.params;
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      const gasto = await prisma.gastoChofer.findUnique({
        where: { id: gastoId },
      });

      if (!gasto) {
        return res.status(404).json({
          success: false,
          message: 'Gasto no encontrado',
        });
      }

      // Validar que pertenezca al chofer si no es DUENIO/ADMIN
      if (req.user?.rol === 'CHOFER' && gasto.choferId !== choferId) {
        return res.status(403).json({
          success: false,
          message: 'No tienes permiso para eliminar este gasto',
        });
      }

      await prisma.gastoChofer.delete({
        where: { id: gastoId },
      });

      res.json({
        success: true,
        message: 'Gasto eliminado exitosamente',
      });
    } catch (error) {
      console.error('Error al eliminar gasto:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Resumen financiero y de métricas (Recaudación, Gastos, Ganancia Neta y Rendimiento Km)
  async getResumenFinanciero(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          omit: { fotoUrl: true },
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const chofer = await prisma.chofer.findUnique({
        omit: { fotoUrl: true },
        where: { id: choferId },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      // Rango de fechas: por defecto mes actual
      const ahora = new Date();
      const inicioMes = new Date(ahora.getFullYear(), ahora.getMonth(), 1);
      const finMes = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0, 23, 59, 59);

      const fechaDesde = req.query.fechaDesde ? new Date(req.query.fechaDesde as string) : inicioMes;
      const fechaHasta = req.query.fechaHasta ? new Date(req.query.fechaHasta as string) : finMes;

      // Viajes completados, gastos y turnos del período: independientes entre sí, van en paralelo
      const [viajes, gastos, turnos] = await Promise.all([
        prisma.viaje.findMany({
          where: {
            choferId,
            estado: 'COMPLETADO',
            fecha: {
              gte: fechaDesde,
              lte: fechaHasta,
            },
          },
        }),
        prisma.gastoChofer.findMany({
          where: {
            choferId,
            fecha: {
              gte: fechaDesde,
              lte: fechaHasta,
            },
          },
        }),
        prisma.turnoChofer.findMany({
          where: {
            choferId,
            fechaInicio: {
              gte: fechaDesde,
              lte: fechaHasta,
            },
          },
        }),
      ]);

      const totalRecaudado = viajes.reduce((sum, v) => sum + Number(v.precio || 0), 0);
      const comisionPorcentaje = chofer.comisionPorcentaje || 30;
      const gananciaChoferEstimada = (totalRecaudado * (100 - comisionPorcentaje)) / 100;


      let totalCombustible = 0;
      let totalNaftaGasoil = 0;
      let totalLitrosNaftaGasoil = 0;
      let totalGNC = 0;
      let totalM3GNC = 0;
      let totalReparaciones = 0;
      let totalMantenimiento = 0;
      let totalOtros = 0;

      for (const g of gastos) {
        if (g.tipo === 'COMBUSTIBLE') {
          totalCombustible += g.monto;
          if (g.subtipoCombustible === 'GNC') {
            totalGNC += g.monto;
            if (g.litros) totalM3GNC += g.litros;
          } else {
            totalNaftaGasoil += g.monto;
            if (g.litros) totalLitrosNaftaGasoil += g.litros;
          }
        } else if (g.tipo === 'REPARACION') {
          totalReparaciones += g.monto;
        } else if (g.tipo === 'MANTENIMIENTO') {
          totalMantenimiento += g.monto;
        } else {
          totalOtros += g.monto;
        }
      }

      const totalGastos = totalCombustible + totalReparaciones + totalMantenimiento + totalOtros;
      const gananciaNetaReal = gananciaChoferEstimada - totalGastos;


      const kmTotalConectado = turnos.reduce((sum, t) => sum + (t.kmTotalConectado || 0), 0);
      const kmConPasajero = turnos.reduce((sum, t) => sum + (t.kmConPasajero || 0), 0);
      const kmSinPasajero = turnos.reduce((sum, t) => sum + (t.kmSinPasajero || 0), 0);

      // Costo por kilómetro
      const costoPorKm = kmTotalConectado > 0 ? totalGastos / kmTotalConectado : 0;
      const totalVolumenCombustible = totalLitrosNaftaGasoil + totalM3GNC;
      const rendimientoCombustibleKmPorUnidad =
        totalVolumenCombustible > 0 && kmTotalConectado > 0
          ? kmTotalConectado / totalVolumenCombustible
          : null;

      res.json({
        success: true,
        data: {
          periodo: {
            desde: fechaDesde,
            hasta: fechaHasta,
          },
          ingresos: {
            totalViajes: viajes.length,
            totalRecaudado,
            gananciaChoferEstimada,
            comisionPorcentaje,
          },
          gastos: {
            totalGastos,
            totalCombustible,
            totalNaftaGasoil,
            totalLitrosNaftaGasoil,
            totalGNC,
            totalM3GNC,
            totalReparaciones,
            totalMantenimiento,
            totalOtros,
            cantidadRegistros: gastos.length,
          },
          balance: {
            gananciaNetaReal,
          },
          kilometraje: {
            kmTotalConectado: Number(kmTotalConectado.toFixed(1)),
            kmConPasajero: Number(kmConPasajero.toFixed(1)),
            kmSinPasajero: Number(kmSinPasajero.toFixed(1)),
            porcentajeOcupado:
              kmTotalConectado > 0
                ? Number(((kmConPasajero / kmTotalConectado) * 100).toFixed(1))
                : 0,
            costoPorKm: Number(costoPorKm.toFixed(2)),
            rendimientoKmPorLitro: rendimientoCombustibleKmPorUnidad
              ? Number(rendimientoCombustibleKmPorUnidad.toFixed(2))
              : null,
          },
        },
      });
    } catch (error) {
      console.error('Error al obtener resumen financiero del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // ==========================================
  // AUTO-REGISTRO Y APROBACIÓN DE CHOFERES
  // ==========================================

  // Registro público para que un chofer cree su propia cuenta (queda PENDIENTE_APROBACION)
  async registroPublico(req: any, res: Response) {
    try {
      const {
        nombre,
        apellido,
        dni,
        sexo,
        telefono,
        email,
        password,
        direccion,
        categoriaLicencia,
        vtoLicencia,
        remiseriaId,
        esPropietario,
        observaciones,
        fotoUrl,
      } = req.body;

      // Validar campos obligatorios
      // Si no se proporcionó remiseriaId, asignar la remisería activa (Remises Bruno)
      let targetRemiseriaId = remiseriaId;
      if (!targetRemiseriaId) {
        const activeRem = await prisma.remiseria.findFirst({ where: { estado: true } });
        targetRemiseriaId = activeRem?.id;
      }

      if (
        !nombre ||
        !apellido ||
        !dni ||
        !telefono ||
        !email ||
        !password ||
        !categoriaLicencia ||
        !vtoLicencia ||
        !targetRemiseriaId
      ) {
        return res.status(400).json({
          success: false,
          message:
            'Todos los campos obligatorios deben completarse (Nombre, Apellido, DNI, Teléfono, Email, Contraseña, Categoría y Vencimiento de Licencia).',
        });
      }

      if (password.length < 6) {
        return res.status(400).json({
          success: false,
          message: 'La contraseña debe tener al menos 6 caracteres.',
        });
      }

      // Verificar que el email no exista en User
      const existingUser = await prisma.user.findUnique({
        where: { email: email.toLowerCase().trim() },
      });
      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: 'El correo electrónico ya se encuentra registrado en el sistema.',
        });
      }

      // Verificar que el DNI no exista en Chofer
      const existingChoferDni = await prisma.chofer.findUnique({
        where: { dni: dni.trim() },
      });
      if (existingChoferDni) {
        return res.status(400).json({
          success: false,
          message: 'El DNI ya se encuentra registrado en el sistema.',
        });
      }

      // Verificar que la remisería exista y esté activa
      const remiseria = await prisma.remiseria.findUnique({
        where: { id: targetRemiseriaId },
      });
      if (!remiseria || !remiseria.estado) {
        return res.status(400).json({
          success: false,
          message: 'La remisería seleccionada no está disponible o no existe.',
        });
      }

      // Generar número de chofer sugerido
      const count = await prisma.chofer.count({ where: { remiseriaId } });
      let numeroChofer = `CH-${String(count + 1).padStart(3, '0')}`;
      let existeNum = await prisma.chofer.findFirst({ where: { remiseriaId, numeroChofer } });
      if (existeNum) {
        numeroChofer = `CH-${Date.now().toString().slice(-4)}`;
      }

      // Encriptar contraseña
      const passwordHash = await bcrypt.hash(password, 10);

      // Transacción para crear User y Chofer
      const resultado = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: email.toLowerCase().trim(),
            passwordHash,
            rol: 'CHOFER',
            activo: true, // Puede loguearse para ver su estado
          },
        });

        const chofer = await tx.chofer.create({
          data: {
            userId: user.id,
            remiseriaId,
            numeroChofer,
            nombre: nombre.trim(),
            apellido: apellido.trim(),
            dni: dni.trim(),
            sexo: typeof sexo === 'string' && sexo.toUpperCase() === 'FEMENINO' ? 'FEMENINO' : 'MASCULINO',
            telefono: telefono.trim(),
            email: email.toLowerCase().trim(),
            direccion: direccion ? direccion.trim() : null,
            categoriaLicencia: categoriaLicencia.trim(),
            vtoLicencia: new Date(vtoLicencia),
            esPropietario: Boolean(esPropietario),
            comisionPorcentaje: remiseria.comisionPorcentaje || 30.0,
            observaciones: observaciones ? observaciones.trim() : null,
            fotoUrl: fotoUrl || null,
            estado: 'PENDIENTE_APROBACION',
            isOnline: false,
          },
          include: {
            remiseria: {
              select: {
                id: true,
                nombreFantasia: true,
              },
            },
          },
        });

        return { user, chofer };
      });

      res.status(201).json({
        success: true,
        data: resultado.chofer,
        message:
          '¡Solicitud enviada con éxito! El dueño de la remisería revisará tu documentación y te habilitará para comenzar a operar.',
      });
    } catch (error) {
      console.error('Error en registro público de chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor al procesar el registro.',
      });
    }
  },

  // Obtener remiserías activas para el select del registro público de choferes
  async getRemiseriasDisponibles(req: any, res: Response) {
    try {
      const remiserias = await prisma.remiseria.findMany({
        where: { estado: true },
        select: {
          id: true,
          nombreFantasia: true,
          direccion: true,
          telefono: true,
        },
        orderBy: { nombreFantasia: 'asc' },
      });

      res.json({
        success: true,
        data: remiserias,
      });
    } catch (error) {
      console.error('Error al obtener remiserías disponibles:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Aprobar chofer por parte del Dueño o Coordinador
  async aprobarChofer(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { comisionPorcentaje, vehiculoId, numeroChofer, esFranquero } = req.body;
      const { rol, id: userId } = req.user!;

      const chofer = await prisma.chofer.findUnique({
        where: { id },
        include: { user: true },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      // Validar permisos del dueño/coordinador sobre esta remisería
      if (rol === 'DUENIO') {
        const remiseriaIds = (await getDuenioRemiseriasInfo(userId))?.remiseriaIds || [];
        if (!remiseriaIds.includes(chofer.remiseriaId)) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos sobre esta remisería',
          });
        }
      } else if (rol === 'COORDINADOR') {
        const coordinador = await prisma.coordinador.findFirst({
          where: { userId },
        });
        if (coordinador?.remiseriaId !== chofer.remiseriaId) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos sobre esta remisería',
          });
        }
      }

      const updateData: any = {
        estado: 'ACTIVO',
        motivoRechazo: null,
      };

      if (comisionPorcentaje !== undefined && !isNaN(parseFloat(comisionPorcentaje))) {
        updateData.comisionPorcentaje = parseFloat(comisionPorcentaje);
      }
      if (vehiculoId !== undefined) {
        updateData.vehiculoId = vehiculoId || null;
      }
      if (numeroChofer && numeroChofer.trim()) {
        updateData.numeroChofer = numeroChofer.trim();
      }
      if (esFranquero !== undefined) {
        updateData.esFranquero = Boolean(esFranquero);
      }

      const updatedChofer = await prisma.chofer.update({
        where: { id },
        data: updateData,
        include: {
          remiseria: { select: { nombreFantasia: true } },
          vehiculo: { select: { patente: true, marca: true, modelo: true } },
        },
      });

      // Asegurar que el usuario esté activo
      if (chofer.userId) {
        await prisma.user.update({
          where: { id: chofer.userId },
          data: { activo: true },
        });
      }

      // Evaluar y notificar en la app del chofer si se le asignó un vehículo al aprobar
      let resumenDocumentacion = null;
      if (vehiculoId) {
        resumenDocumentacion = await emitirAlertaDocumentacionSiCorresponde(updatedChofer.id, updatedChofer.remiseriaId);
      }

      res.json({
        success: true,
        data: updatedChofer,
        resumenDocumentacion,
        alertasVencimiento: resumenDocumentacion?.alertas || [],
        message: `Chofer ${updatedChofer.nombre} ${updatedChofer.apellido} aprobado exitosamente.`,
      });
    } catch (error) {
      console.error('Error al aprobar chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor al aprobar chofer',
      });
    }
  },

  // Rechazar chofer por parte del Dueño o Coordinador
  async rechazarChofer(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { motivoRechazo } = req.body;
      const { rol, id: userId } = req.user!;

      const chofer = await prisma.chofer.findUnique({
        where: { id },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      // Validar permisos
      if (rol === 'DUENIO') {
        const remiseriaIds = (await getDuenioRemiseriasInfo(userId))?.remiseriaIds || [];
        if (!remiseriaIds.includes(chofer.remiseriaId)) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos sobre esta remisería',
          });
        }
      } else if (rol === 'COORDINADOR') {
        const coordinador = await prisma.coordinador.findFirst({
          where: { userId },
        });
        if (coordinador?.remiseriaId !== chofer.remiseriaId) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permisos sobre esta remisería',
          });
        }
      }

      const updatedChofer = await prisma.chofer.update({
        where: { id },
        data: {
          estado: 'RECHAZADO',
          motivoRechazo: motivoRechazo || 'Solicitud rechazada por la administración de la remisería',
          isOnline: false,
        },
      });

      res.json({
        success: true,
        data: updatedChofer,
        message: `Solicitud de chofer rechazada.`,
      });
    } catch (error) {
      console.error('Error al rechazar chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor al rechazar chofer',
      });
    }
  },

  // Obtener vehículos disponibles para que el chofer pueda seleccionar/cambiar su unidad
  async getVehiculosDisponibles(req: AuthenticatedRequest, res: Response) {
    try {
      const { chofer, rol, id: userId } = req.user!;
      let remiseriaId = chofer?.remiseriaId;

      if (!remiseriaId) {
        if (rol === 'CHOFER') {
          const ch = await prisma.chofer.findFirst({ where: { userId } });
          remiseriaId = ch?.remiseriaId;
        }
      }

      if (!remiseriaId) {
        return res.status(400).json({
          success: false,
          message: 'No se pudo determinar la remisería del chofer',
        });
      }

      const vehiculos = await prisma.vehiculo.findMany({
        where: {
          remiseriaId,
          estado: 'ACTIVO',
        },
        select: {
          id: true,
          patente: true,
          marca: true,
          modelo: true,
          anio: true,
          color: true,
          tipo: true,
          capacidad: true,
          estado: true,
        },
        orderBy: {
          patente: 'asc',
        },
      });

      res.json({
        success: true,
        data: vehiculos,
      });
    } catch (error) {
      console.error('Error al obtener vehículos disponibles para chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Permitir al chofer actualizar su perfil (vehículo asignado, foto de perfil, fechas de vencimiento de documentación)
  async updateMiPerfil(req: AuthenticatedRequest, res: Response) {
    try {
      const { chofer: reqChofer, id: userId } = req.user!;
      const { 
        vehiculoId, 
        fotoUrl,
        vtoLicencia,
        vtoVtv,
        vtoSeguro,
        vtoMatafuego,
        aceptaMascotas,
        aceptaSillaRuedas,
        aceptaBaul
      } = req.body;

      let choferId = reqChofer?.id;
      if (!choferId) {
        const ch = await prisma.chofer.findFirst({ where: { userId } });
        choferId = ch?.id;
      }

      if (!choferId) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const choferActual = await prisma.chofer.findUnique({
        where: { id: choferId },
        include: { vehiculo: true },
      });

      if (!choferActual) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const dataToUpdate: any = {};

      if (vehiculoId !== undefined) {
        if (vehiculoId === null || vehiculoId === '') {
          dataToUpdate.vehiculoId = null;
        } else {
          const vehiculo = await prisma.vehiculo.findFirst({
            where: {
              id: vehiculoId,
              remiseriaId: choferActual.remiseriaId,
            },
          });

          if (!vehiculo) {
            return res.status(400).json({
              success: false,
              message: 'El vehículo seleccionado no es válido para su agencia',
            });
          }

          dataToUpdate.vehiculoId = vehiculoId;
        }
      }

      if (fotoUrl !== undefined) {
        dataToUpdate.fotoUrl = fotoUrl;
      }

      if (aceptaMascotas !== undefined) {
        dataToUpdate.aceptaMascotas = Boolean(aceptaMascotas);
      }

      if (aceptaSillaRuedas !== undefined) {
        dataToUpdate.aceptaSillaRuedas = Boolean(aceptaSillaRuedas);
      }

      if (aceptaBaul !== undefined) {
        dataToUpdate.aceptaBaul = Boolean(aceptaBaul);
      }

      // Cuenta propia para recibir transferencias (opcional: si viene todo vacío, se borra)
      const transferencia = normalizarDatosTransferencia(req.body);
      if (transferencia && 'error' in transferencia) {
        return res.status(400).json({ success: false, message: transferencia.error });
      }
      if (transferencia) Object.assign(dataToUpdate, transferencia.data);

      // Helper para parsear fecha evitando desfasajes de zona horaria
      const parseDateInput = (val: any): Date | null => {
        if (!val) return null;
        const match = String(val).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
        if (match) {
          return new Date(Date.UTC(parseInt(match[1], 10), parseInt(match[2], 10) - 1, parseInt(match[3], 10), 12, 0, 0));
        }
        const d = new Date(val);
        return isNaN(d.getTime()) ? null : d;
      };

      // Actualizar vencimiento de licencia (propio del chofer)
      if (vtoLicencia !== undefined) {
        const parsedLicencia = parseDateInput(vtoLicencia);
        if (parsedLicencia) {
          dataToUpdate.vtoLicencia = parsedLicencia;
        }
      }

      // Determinar cuál es el vehículo objetivo para actualizar su documentación
      const targetVehiculoId = vehiculoId !== undefined ? (dataToUpdate.vehiculoId || null) : choferActual.vehiculoId;

      if (targetVehiculoId && (vtoVtv !== undefined || vtoSeguro !== undefined || vtoMatafuego !== undefined)) {
        const vehiculoData: any = {};

        if (vtoVtv !== undefined) vehiculoData.vtoVtv = parseDateInput(vtoVtv);
        if (vtoSeguro !== undefined) vehiculoData.vtoSeguro = parseDateInput(vtoSeguro);
        if (vtoMatafuego !== undefined) vehiculoData.vtoMatafuego = parseDateInput(vtoMatafuego);

        if (Object.keys(vehiculoData).length > 0) {
          await prisma.vehiculo.update({
            where: { id: targetVehiculoId },
            data: vehiculoData,
          });
        }
      }

      const choferActualizado = await prisma.chofer.update({
        where: { id: choferId },
        data: dataToUpdate,
        include: {
          vehiculo: true,
          remiseria: {
            select: {
              id: true,
              nombreFantasia: true,
              direccion: true,
              latitud: true,
              longitud: true,
            },
          },
        },
      });

      // Si cambió de vehículo y tiene un turno activo, actualizar también el turno activo
      if (vehiculoId !== undefined) {
        await prisma.turnoChofer.updateMany({
          where: { choferId, activo: true },
          data: { vehiculoId: dataToUpdate.vehiculoId || null },
        });

        // Y si tiene un viaje en curso o aceptado, actualizar también el vehículo del viaje
        await prisma.viaje.updateMany({
          where: {
            choferId,
            estado: { in: ['ACEPTADO', 'EN_CAMINO', 'EN_CURSO'] },
          },
          data: { vehiculoId: dataToUpdate.vehiculoId || null },
        });
      }

      // Notificar en tiempo real en la app del chofer sobre la documentación
      const resumenDocumentacion = await emitirAlertaDocumentacionSiCorresponde(choferId, choferActual.remiseriaId);

      res.json({
        success: true,
        data: choferActualizado,
        resumenDocumentacion,
        alertasVencimiento: resumenDocumentacion?.alertas || [],
        message: 'Perfil de chofer actualizado correctamente',
      });
    } catch (error) {
      console.error('Error actualizando perfil del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Helper interno para cálculo de Arqueo y Cierre de Turno
  async calcularArqueoInterno(choferId: string, turnoId?: string) {
    // El chofer y el turno se buscan en paralelo (son independientes)
    const [chofer, turno] = await Promise.all([
      prisma.chofer.findUnique({
        where: { id: choferId },
        omit: { fotoUrl: true },
        include: { remiseria: true, vehiculo: true },
      }),
      (async () => {
        let t = null;
        if (turnoId) {
          t = await prisma.turnoChofer.findUnique({
            where: { id: turnoId },
            include: { vehiculo: true },
          });
        }
        if (!t) {
          t = await prisma.turnoChofer.findFirst({
            where: { choferId, activo: true },
            orderBy: { fechaInicio: 'desc' },
            include: { vehiculo: true },
          });
        }
        if (!t) {
          t = await prisma.turnoChofer.findFirst({
            where: { choferId },
            orderBy: { fechaInicio: 'desc' },
            include: { vehiculo: true },
          });
        }
        return t;
      })(),
    ]);
    if (!chofer) return null;

    const inicioTurno = turno?.fechaInicio || new Date(new Date().setHours(0, 0, 0, 0));
    const finTurno = turno?.fechaFin || new Date();

    // Viajes y gastos del turno en paralelo.
    // Los viajes de ART son programados (su `fecha` es el horario de salida pactado, que puede
    // quedar fuera de [inicioTurno, finTurno] si el chofer se conectó después o finalizó antes),
    // por lo que también incluimos ART completados en este turno aún sin liquidar.
    const [viajes, gastos] = await Promise.all([
      prisma.viaje.findMany({
        where: {
          choferId,
          estado: 'COMPLETADO',
          OR: [
            { fecha: { gte: inicioTurno, lte: finTurno } },
            {
              artEmpresaId: { not: null },
              liquidacionId: null,
              updatedAt: { gte: inicioTurno, lte: finTurno },
            },
          ],
        },
        include: {
          cliente: {
            select: {
              pagaChoferTipo: true,
              choferPrecioTramo: true,
              choferValorKm: true,
              choferValorHoraEspera: true,
            },
          },
        },
        orderBy: { fecha: 'asc' },
      }),
      prisma.gastoChofer.findMany({
        where: {
          choferId,
          fecha: { gte: inicioTurno, lte: finTurno },
        },
        orderBy: { fecha: 'desc' },
      }),
    ]);

    let totalEfectivo = 0;
    let totalTransferencia = 0;
    let totalTransferenciaAgencia = 0;
    let totalTransferenciaPropia = 0;
    let totalCuentaCorriente = 0;
    let totalOtros = 0;

    let totalCortaDistancia = 0;
    let totalLargaDistancia = 0;
    let comisionAgencia20 = 0;
    let comisionAgencia15 = 0;

    const round2 = (n: number) => Math.round(n * 100) / 100;

    const comisionLargaPct = Number(chofer.remiseria?.comisionLargaDistancia ?? 15);
    const comisionCortaPct = Number(chofer.remiseria?.comisionDuenioAuto ?? 20);
    const comisionChoferNoPropPct = Number(chofer.comisionPorcentaje ?? chofer.remiseria?.comisionPorcentaje ?? 30);

    for (const v of viajes) {
      const monto = calcularBaseLiquidacionViaje(v);
      const km = Number(v.distanciaKmConPasajero || 0);
      if (km >= UMBRAL_LARGA_DISTANCIA_KM) {
        totalLargaDistancia += monto;
        comisionAgencia15 += (monto * comisionLargaPct) / 100;
      } else {
        totalCortaDistancia += monto;
        comisionAgencia20 += (monto * comisionCortaPct) / 100;
      }

      if (v.artEmpresaId || v.metodoPago === 'CUENTA_CORRIENTE') {
        totalCuentaCorriente += monto;
      } else if (v.metodoPago === 'EFECTIVO') {
        totalEfectivo += monto;
      } else if (v.metodoPago === 'TRANSFERENCIA') {
        totalTransferencia += monto;
        if (v.destinoTransferencia === 'CUENTA_PROPIA') {
          totalTransferenciaPropia += monto;
        } else {
          totalTransferenciaAgencia += monto;
        }
      } else {
        totalOtros += monto;
      }
    }

    const totalBruto = round2(totalEfectivo + totalTransferencia + totalCuentaCorriente + totalOtros);
    comisionAgencia20 = round2(comisionAgencia20);
    comisionAgencia15 = round2(comisionAgencia15);
    const comisionRemiseria = round2(comisionAgencia20 + comisionAgencia15);


    const totalCombustible = round2(
      gastos.filter((g) => g.tipo === 'COMBUSTIBLE').reduce((sum, g) => sum + Number(g.monto || 0), 0)
    );
    const totalOtrosGastos = round2(
      gastos.filter((g) => g.tipo !== 'COMBUSTIBLE').reduce((sum, g) => sum + Number(g.monto || 0), 0)
    );
    const totalGastos = round2(totalCombustible + totalOtrosGastos);

    const comisionChoferPct = chofer.esPropietario ? 0 : comisionChoferNoPropPct;
    const comisionChofer = chofer.esPropietario
      ? round2(totalBruto - comisionRemiseria)
      : round2((totalBruto * comisionChoferNoPropPct) / 100);

    const netoAuto = chofer.esPropietario
      ? round2(totalBruto - comisionRemiseria - totalCombustible - totalOtrosGastos)
      : round2(totalBruto - comisionChofer - comisionAgencia20 - comisionAgencia15 - totalCombustible - totalOtrosGastos);

    const gananciaNetaChofer = chofer.esPropietario
      ? netoAuto
      : comisionChofer;
    const saldoEfectivoEnMano = round2(totalEfectivo + totalTransferenciaPropia - totalGastos);
    const aRendirCentral = comisionRemiseria;
    const vehiculoRef = turno?.vehiculo || chofer.vehiculo || null;

    return {
      chofer: {
        id: chofer.id,
        nombre: chofer.nombre,
        apellido: chofer.apellido,
        numeroChofer: chofer.numeroChofer,
        esPropietario: chofer.esPropietario,
        esFranquero: chofer.esFranquero,
      },
      vehiculo: vehiculoRef
        ? {
            id: vehiculoRef.id,
            patente: vehiculoRef.patente,
            marca: vehiculoRef.marca,
            modelo: vehiculoRef.modelo,
            propietario: vehiculoRef.propietario,
            propietarioEmail: vehiculoRef.propietarioEmail,
          }
        : null,
      turno: {
        id: turno?.id || 'sin-turno',
        activo: turno?.activo ?? false,
        fechaInicio: inicioTurno,
        fechaFin: turno?.fechaFin || null,
        kmTotalConectado: Number((turno?.kmTotalConectado || 0).toFixed(1)),
        kmConPasajero: Number((turno?.kmConPasajero || 0).toFixed(1)),
        kmSinPasajero: Number((turno?.kmSinPasajero || 0).toFixed(1)),
        odometroInicio: turno?.odometroInicio || null,
        odometroFin: turno?.odometroFin || null,
      },
      viajes: {
        total: viajes.length,
        totalEfectivo: round2(totalEfectivo),
        totalTransferencia: round2(totalTransferencia),
        totalTransferenciaAgencia: round2(totalTransferenciaAgencia),
        totalTransferenciaPropia: round2(totalTransferenciaPropia),
        totalCuentaCorriente: round2(totalCuentaCorriente),
        totalOtros: round2(totalOtros),
        totalCortaDistancia: round2(totalCortaDistancia),
        totalLargaDistancia: round2(totalLargaDistancia),
        totalBruto,
        lista: viajes.map((v) => ({
          id: v.id,
          origen: v.origen,
          destino: v.destino,
          precio: Number(v.precio),
          metodoPago: v.metodoPago,
          destinoTransferencia: v.destinoTransferencia,
          distanciaKmConPasajero: v.distanciaKmConPasajero,
          fecha: v.fecha,
          esViajeCalle: v.esViajeCalle,
          esArt: Boolean(v.artEmpresaId),
        })),
      },
      gastos: {
        total: totalGastos,
        totalCombustible,
        totalOtrosGastos,
        items: gastos.map((g) => ({
          id: g.id,
          tipo: g.tipo,
          subtipoCombustible: g.subtipoCombustible,
          monto: Number(g.monto),
          descripcion: g.descripcion,
          fecha: g.fecha,
        })),
      },
      liquidacion: {
        esPropietario: chofer.esPropietario,
        comisionPorcentaje: comisionChoferPct,
        comisionChofer,
        comisionAgencia20,
        comisionAgencia15,
        comisionRemiseria,
        netoAuto,
        gananciaNetaChofer,
        saldoEfectivoEnMano,
        aRendirCentral,
      },
    };
  },

  // Obtener Resumen de Arqueo y Cierre de Turno del Chofer
  async getResumenCierreTurno(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId: string | undefined = req.user?.chofer?.id || (req.query?.choferId as string | undefined);
      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          omit: { fotoUrl: true },
          where: { userId: req.user?.id },
        });
        choferId = fallbackChofer?.id;
      }
      if (!choferId) {
        return res.status(401).json({ success: false, message: 'No se pudo identificar al chofer' });
      }

      const turnoId = req.query?.turnoId as string | undefined;
      const resumen = await choferController.calcularArqueoInterno(choferId, turnoId);

      if (!resumen) {
        return res.status(404).json({ success: false, message: 'No se encontraron datos para el arqueo' });
      }

      return res.json({ success: true, data: resumen });
    } catch (error) {
      console.error('Error al obtener resumen de cierre de turno:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Calificar al Pasajero desde la app del chofer
  async calificarPasajero(req: AuthenticatedRequest, res: Response) {
    try {
      const { viajeId } = req.params;
      const { estrellas, tags, comentario, pasajeroConflictivo } = req.body;
      let choferId = req.user?.chofer?.id;

      if (!choferId) {
        const chofer = await prisma.chofer.findFirst({ where: { userId: req.user?.id } });
        choferId = chofer?.id;
      }

      const viaje = await prisma.viaje.findUnique({
        where: { id: viajeId },
        include: { cliente: true },
      });

      if (!viaje) {
        return res.status(404).json({ success: false, message: 'Viaje no encontrado' });
      }

      if (viaje.choferId && choferId && viaje.choferId !== choferId) {
        return res.status(403).json({ success: false, message: 'No tienes permiso para calificar este viaje' });
      }

      const viajeActualizado = await prisma.viaje.update({
        where: { id: viajeId },
        data: {
          calificacionClienteEstrellas: estrellas ? Number(estrellas) : 5,
          calificacionClienteTags: tags ? JSON.stringify(tags) : null,
          calificacionClienteComentario: comentario || null,
          pasajeroConflictivo: Boolean(pasajeroConflictivo),
        },
      });

      // Si tiene cliente registrado y fue marcado conflictivo, actualizar registro del cliente
      if (viaje.clienteId && pasajeroConflictivo) {
        const cliente = await prisma.cliente.findUnique({ where: { id: viaje.clienteId } });
        if (cliente) {
          let obsObj: any = {};
          try {
            if (cliente.observaciones && cliente.observaciones.startsWith('{')) {
              obsObj = JSON.parse(cliente.observaciones);
            }
          } catch {}
          obsObj.conflictivo = true;
          obsObj.motivoConflictivo = comentario || 'Marcado como conflictivo por chofer';
          obsObj.fechaConflictivo = new Date().toISOString();
          await prisma.cliente.update({
            where: { id: viaje.clienteId },
            data: { observaciones: JSON.stringify(obsObj) },
          });
        }
      }

      return res.json({
        success: true,
        message: 'Calificación del pasajero registrada correctamente',
        data: viajeActualizado,
      });
    } catch (error) {
      console.error('Error al calificar pasajero:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Anotarse en Parada Virtual de Base (Turnero)
  async anotarseParadaVirtual(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || req.body?.choferId;
      if (!choferId) {
        const chofer = await prisma.chofer.findFirst({ omit: { fotoUrl: true }, where: { userId: req.user?.id } });
        choferId = chofer?.id || (await resolverChoferFallbackId());
      }
      if (!choferId) return res.status(401).json({ success: false, message: 'Chofer no autenticado' });

      const chofer = await prisma.chofer.findUnique({
        omit: { fotoUrl: true },
        where: { id: choferId },
        include: { vehiculo: true, remiseria: true },
      });
      if (!chofer) return res.status(404).json({ success: false, message: 'Chofer no encontrado' });

      // Si el chofer ya tiene un viaje activo asignado, no debe anotarse en la Tabla
      const viajeEnCurso = await prisma.viaje.findFirst({
        where: {
          choferId,
          OR: [
            { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
            { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }
          ]
        },
        select: { id: true },
      });
      if (viajeEnCurso) {
        return res.json({
          success: true,
          message: 'Chofer en viaje activo',
          data: {
            enParadaVirtual: false,
            puesto: null,
            totalEnCola: 0,
            cola: [],
          },
        });
      }

      // Si ya estaba en la parada conserva su lugar (p. ej. al reabrir la app);
      // si no, entra al final de la cola.
      await prisma.chofer.update({
        where: { id: choferId },
        data: {
          enParadaVirtual: true,
          paradaVirtualIngreso:
            chofer.enParadaVirtual && chofer.paradaVirtualIngreso ? chofer.paradaVirtualIngreso : new Date(),
        },
      });

      // Notificar a la sala de la remisería
      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(chofer.id);
        const io = getIO();
        if (io && chofer.remiseriaId) {
          io.to(chofer.remiseriaId).emit('parada_virtual_actualizada', {
            choferId,
            accion: 'INGRESO',
            chofer: {
              id: chofer.id,
              nombre: `${chofer.nombre} ${chofer.apellido}`,
              numeroChofer: chofer.numeroChofer,
              vehiculo: chofer.vehiculo?.patente || 'Auto Propio',
            },
          });
        }
      } catch {}

      const cola = await prisma.chofer.findMany({
        omit: { fotoUrl: true },
        where: {
          remiseriaId: chofer.remiseriaId,
          enParadaVirtual: true,
          isOnline: true,
          estado: 'ACTIVO',
        },
        orderBy: { paradaVirtualIngreso: 'asc' },
        include: { vehiculo: true },
      });

      const puesto = cola.findIndex((c) => c.id === choferId) + 1;

      return res.json({
        success: true,
        message: `¡Anotado en Parada Central! Puesto #${puesto} en la cola.`,
        data: {
          enParadaVirtual: true,
          puesto,
          totalEnCola: cola.length,
          cola: cola.map((c, i) => ({
            puesto: i + 1,
            id: c.id,
            nombre: `${c.nombre} ${c.apellido}`,
            numeroChofer: c.numeroChofer,
            patente: c.vehiculo?.patente || 'S/D',
            ingreso: c.paradaVirtualIngreso,
          })),
        },
      });
    } catch (error) {
      console.error('Error al anotarse en parada virtual:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Salir de Parada Virtual de Base
  async salirParadaVirtual(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id;
      if (!choferId) {
        const chofer = await prisma.chofer.findFirst({ omit: { fotoUrl: true }, where: { userId: req.user?.id } });
        choferId = chofer?.id;
      }
      if (!choferId) return res.status(401).json({ success: false, message: 'Chofer no autenticado' });

      const chofer = await prisma.chofer.findUnique({ omit: { fotoUrl: true }, where: { id: choferId } });
      if (!chofer) return res.status(404).json({ success: false, message: 'Chofer no encontrado' });

      await prisma.chofer.update({
        where: { id: choferId },
        data: {
          enParadaVirtual: false,
          paradaVirtualIngreso: null,
        },
      });

      // Notificar por WebSocket
      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(chofer.id);
        const io = getIO();
        if (io && chofer.remiseriaId) {
          io.to(chofer.remiseriaId).emit('parada_virtual_actualizada', {
            choferId,
            accion: 'SALIDA',
          });
        }
      } catch {}

      return res.json({
        success: true,
        message: 'Has salido de la parada virtual.',
        data: { enParadaVirtual: false },
      });
    } catch (error) {
      console.error('Error al salir de parada virtual:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Obtener estado y posición en la Parada Virtual
  async getEstadoParadaVirtual(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id;
      if (!choferId) {
        const chofer = await prisma.chofer.findFirst({ omit: { fotoUrl: true }, where: { userId: req.user?.id } });
        choferId = chofer?.id;
      }
      if (!choferId) return res.status(401).json({ success: false, message: 'Chofer no autenticado' });

      const chofer = await prisma.chofer.findUnique({ omit: { fotoUrl: true }, where: { id: choferId } });
      if (!chofer) return res.status(404).json({ success: false, message: 'Chofer no encontrado' });

      const cola = await prisma.chofer.findMany({
        omit: { fotoUrl: true },
        where: {
          remiseriaId: chofer.remiseriaId,
          enParadaVirtual: true,
          isOnline: true,
          estado: 'ACTIVO',
        },
        orderBy: { paradaVirtualIngreso: 'asc' },
        include: { vehiculo: true },
      });

      const puestoIndex = cola.findIndex((c) => c.id === choferId);
      const puesto = puestoIndex !== -1 ? puestoIndex + 1 : null;

      return res.json({
        success: true,
        data: {
          enParadaVirtual: Boolean(chofer.enParadaVirtual),
          puesto,
          totalEnCola: cola.length,
          ingreso: chofer.paradaVirtualIngreso,
          cola: cola.map((c, i) => ({
            puesto: i + 1,
            id: c.id,
            nombre: `${c.nombre} ${c.apellido}`,
            numeroChofer: c.numeroChofer,
            patente: c.vehiculo?.patente || 'S/D',
            ingreso: c.paradaVirtualIngreso,
          })),
        },
      });
    } catch (error) {
      console.error('Error al obtener estado de parada virtual:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Iniciar Viaje Espontáneo de Calle / Encadenado con Taxímetro Digital
  async crearViajeCalle(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id;
      if (!choferId) {
        const chofer = await prisma.chofer.findFirst({ where: { userId: req.user?.id } });
        choferId = chofer?.id;
      }
      if (!choferId) return res.status(401).json({ success: false, message: 'Chofer no autenticado' });

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        include: { vehiculo: true, remiseria: true },
      });
      if (!chofer) return res.status(404).json({ success: false, message: 'Chofer no encontrado' });

      // Verificar si ya tiene viaje en curso
      const viajeExistente = await prisma.viaje.findFirst({
        where: {
          choferId,
          OR: [
            { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
            { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }
          ]
        },
      });
      if (viajeExistente) {
        return res.status(400).json({
          success: false,
          message: 'Ya tienes un viaje activo. Finalízalo antes de tomar otro pasajero.',
        });
      }

      const {
        origen,
        destino,
        origenDetallado,
        destinoDetallado,
        clienteNombre,
        clienteTelefono,
        pinPasajero,
        precioInicial,
      } = req.body;

      const bajadaBandera = Number(chofer.remiseria?.bajadaBandera || 3500);
      const precioBase = precioInicial !== undefined ? Number(precioInicial) : bajadaBandera;

      // Buscar si el cliente ingresó un PIN o teléfono registrado
      let clienteId: string | null = null;
      let nombreFinal = clienteNombre || 'Pasajero de Calle';
      let telFinal = clienteTelefono || null;

      if (pinPasajero) {
        const clienteEncontrado = await prisma.cliente.findFirst({
          where: {
            remiseriaId: chofer.remiseriaId,
            OR: [
              { telefono: { contains: pinPasajero.trim() } },
              { dni: pinPasajero.trim() },
            ],
          },
        });
        if (clienteEncontrado) {
          clienteId = clienteEncontrado.id;
          nombreFinal = `${clienteEncontrado.nombre} ${clienteEncontrado.apellido}`;
          telFinal = clienteEncontrado.telefono;
        }
      }

      // Crear el viaje directamente EN_CURSO
      const nuevoViaje = await prisma.viaje.create({
        data: {
          remiseriaId: chofer.remiseriaId,
          choferId: chofer.id,
          vehiculoId: chofer.vehiculoId || null,
          clienteId,
          clienteNombre: nombreFinal,
          clienteTelefono: telFinal,
          origen: origen || 'Tomado en la calle / Parada',
          destino: destino || 'Destino a indicar por el pasajero (Taxímetro)',
          origenDetallado: origenDetallado || null,
          destinoDetallado: destinoDetallado || null,
          fecha: new Date(),
          estado: 'EN_CURSO',
          aceptadoEn: new Date(),
          enCursoEn: new Date(),
          precio: precioBase,
          metodoPago: 'EFECTIVO',
          esViajeCalle: true,
          distanciaKmConPasajero: 0.0,
          distanciaKmSinPasajero: 0.0,
        },
        include: {
          chofer: true,
          vehiculo: true,
          remiseria: true,
          cliente: true,
        },
      });

      // Si estaba en parada virtual, liberarlo
      if (chofer.enParadaVirtual) {
        await prisma.chofer.update({
          where: { id: chofer.id },
          data: { enParadaVirtual: false, paradaVirtualIngreso: null },
        });
      }

      // Notificar por WebSocket al coordinador y a la remisería
      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(chofer.id);
        const io = getIO();
        if (io && chofer.remiseriaId) {
          io.to(chofer.remiseriaId).emit('nuevo_viaje', nuevoViaje);
          io.to(chofer.remiseriaId).emit('vehiculo_movido', {
            id: chofer.vehiculoId || chofer.id,
            choferId: chofer.id,
            vehiculoId: chofer.vehiculoId,
            patente: chofer.vehiculo?.patente || 'Auto Propio',
            estado: 'en_viaje',
            choferNombre: `${chofer.nombre} ${chofer.apellido}`,
            viajeId: nuevoViaje.id,
          });
        }
      } catch {}

      return res.status(201).json({
        success: true,
        message: '¡Viaje de calle iniciado con éxito! Modo Taxímetro activo.',
        data: nuevoViaje,
      });
    } catch (error) {
      console.error('Error al crear viaje de calle:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // ==========================================================================
  // R2: BLOQUEO DE PASAJEROS POR EL CHOFER
  // ==========================================================================

  async getPasajerosBloqueados(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id;
      if (!choferId && req.user?.id) {
        const ch = await prisma.chofer.findFirst({ where: { userId: req.user.id }, select: { id: true } });
        choferId = ch?.id;
      }
      if (!choferId) {
        return res.status(401).json({ success: false, message: 'Chofer no autenticado' });
      }

      const bloqueos = await prisma.bloqueoClienteChofer.findMany({
        where: {
          choferId,
          bloqueadoPor: 'CHOFER',
          activo: true,
        },
        select: {
          id: true,
          clienteId: true,
          clienteTelefono: true,
          motivo: true,
          viajeOrigenId: true,
          createdAt: true,
          cliente: {
            select: {
              nombre: true,
              apellido: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      return res.json({ success: true, data: bloqueos });
    } catch (error) {
      console.error('Error listando pasajeros bloqueados:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async bloquearPasajero(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id;
      let remiseriaId = req.user?.chofer?.remiseriaId;
      if (!choferId && req.user?.id) {
        const ch = await prisma.chofer.findFirst({
          where: { userId: req.user.id },
          select: { id: true, remiseriaId: true },
        });
        choferId = ch?.id;
        remiseriaId = ch?.remiseriaId;
      }
      if (!choferId || !remiseriaId) {
        return res.status(401).json({ success: false, message: 'Chofer no autenticado' });
      }

      const { viajeOrigenId, clienteId: bodyClienteId, clienteTelefono: bodyTelefono, motivo } = req.body || {};
      let clienteId: string | null = bodyClienteId ? String(bodyClienteId) : null;
      let clienteTelefono: string | null = normalizarTelefonoBloqueo(bodyTelefono);

      if (viajeOrigenId && (!clienteId || !clienteTelefono)) {
        const viaje = await prisma.viaje.findUnique({
          where: { id: String(viajeOrigenId) },
          select: {
            clienteId: true,
            clienteTelefono: true,
            cliente: { select: { telefono: true } },
          },
        });
        if (viaje) {
          if (!clienteId && viaje.clienteId) clienteId = viaje.clienteId;
          if (!clienteTelefono) {
            clienteTelefono = normalizarTelefonoBloqueo(viaje.clienteTelefono || viaje.cliente?.telefono);
          }
        }
      }

      if (!clienteId && !clienteTelefono) {
        return res.status(400).json({
          success: false,
          message: 'Se requiere identificar al pasajero (clienteId o teléfono) para bloquearlo.',
        });
      }

      const orFilters: any[] = [];
      if (clienteId) orFilters.push({ clienteId });
      if (clienteTelefono) orFilters.push({ clienteTelefono });

      const existente = await prisma.bloqueoClienteChofer.findFirst({
        where: {
          remiseriaId,
          choferId,
          bloqueadoPor: 'CHOFER',
          OR: orFilters,
        },
      });

      const bloqueo = existente
        ? await prisma.bloqueoClienteChofer.update({
            where: { id: existente.id },
            data: {
              activo: true,
              clienteId: clienteId || existente.clienteId,
              clienteTelefono: clienteTelefono || existente.clienteTelefono,
              viajeOrigenId: viajeOrigenId ? String(viajeOrigenId) : existente.viajeOrigenId,
              motivo: motivo ? String(motivo).trim() : existente.motivo,
            },
            include: {
              cliente: { select: { nombre: true, apellido: true } },
            },
          })
        : await prisma.bloqueoClienteChofer.create({
            data: {
              remiseriaId,
              choferId,
              clienteId,
              clienteTelefono,
              bloqueadoPor: 'CHOFER',
              viajeOrigenId: viajeOrigenId ? String(viajeOrigenId) : null,
              motivo: motivo ? String(motivo).trim() : null,
              activo: true,
            },
            include: {
              cliente: { select: { nombre: true, apellido: true } },
            },
          });

      return res.status(201).json({
        success: true,
        data: bloqueo,
        message: 'Pasajero bloqueado. No volverás a recibir viajes suyos.',
      });
    } catch (error) {
      console.error('Error bloqueando pasajero:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async desbloquearPasajero(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id;
      if (!choferId && req.user?.id) {
        const ch = await prisma.chofer.findFirst({ where: { userId: req.user.id }, select: { id: true } });
        choferId = ch?.id;
      }
      if (!choferId) {
        return res.status(401).json({ success: false, message: 'Chofer no autenticado' });
      }

      const { id } = req.params;
      const bloqueo = await prisma.bloqueoClienteChofer.findUnique({ where: { id } });
      if (!bloqueo || bloqueo.choferId !== choferId || bloqueo.bloqueadoPor !== 'CHOFER') {
        return res.status(404).json({ success: false, message: 'Bloqueo no encontrado' });
      }

      await prisma.bloqueoClienteChofer.update({
        where: { id },
        data: { activo: false },
      });

      return res.json({
        success: true,
        data: { removed: true },
        message: 'Pasajero desbloqueado correctamente.',
      });
    } catch (error) {
      console.error('Error desbloqueando pasajero:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // ==========================================================================
  // R2 / R4: ALERTA SOS DISPARADA POR CHOFER -> PANEL DEL COORDINADOR
  // ==========================================================================

  async enviarAlertaSosChofer(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id;
      if (!choferId && req.user?.id) {
        const ch = await prisma.chofer.findFirst({ where: { userId: req.user.id }, select: { id: true } });
        choferId = ch?.id;
      }
      if (!choferId) {
        return res.status(401).json({ success: false, message: 'Chofer no autenticado' });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        include: { vehiculo: true },
      });
      if (!chofer) {
        return res.status(404).json({ success: false, message: 'Chofer no encontrado' });
      }

      const { viajeId, lat, lon, mensaje, silenciosa } = req.body || {};

      let viajeActivo = null;
      if (viajeId) {
        viajeActivo = await prisma.viaje.findUnique({
          where: { id: String(viajeId) },
          select: { id: true, clienteNombre: true, clienteTelefono: true },
        });
      } else {
        viajeActivo = await prisma.viaje.findFirst({
          where: {
            choferId: chofer.id,
            OR: [
              { estado: { in: ['EN_CURSO', 'EN_CAMINO'] } },
              { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } },
            ],
          },
          select: { id: true, clienteNombre: true, clienteTelefono: true },
          orderBy: { updatedAt: 'desc' },
        });
      }

      const latNum = lat !== undefined && lat !== null ? Number(lat) : chofer.vehiculo?.latitud ?? null;
      const lonNum = lon !== undefined && lon !== null ? Number(lon) : chofer.vehiculo?.longitud ?? null;
      const coords =
        latNum !== null && lonNum !== null && !isNaN(latNum) && !isNaN(lonNum)
          ? { lat: latNum, lon: lonNum }
          : undefined;

      const timestamp = new Date().toISOString();
      const choferNombre = `${chofer.nombre} ${chofer.apellido}`.trim();
      const vehiculoDesc = chofer.vehiculo
        ? `${chofer.vehiculo.marca} ${chofer.vehiculo.modelo} (${chofer.vehiculo.patente})`
        : 'Auto Propio';

      const payload = {
        id: `sos-ch-${Date.now()}`,
        tipoEmisor: 'CHOFER' as const,
        choferId: chofer.id,
        choferNombre,
        numeroChofer: chofer.numeroChofer,
        telefono: chofer.telefono,
        vehiculo: vehiculoDesc,
        patente: chofer.vehiculo?.patente || 'Auto Propio',
        viajeId: viajeActivo?.id || null,
        clienteNombre: viajeActivo?.clienteNombre || undefined,
        clienteTelefono: viajeActivo?.clienteTelefono || undefined,
        coords,
        mensaje: mensaje ? String(mensaje).trim() : 'Alerta SOS disparada por el chofer',
        // Botón de pánico oculto: el chofer no vio nada en pantalla y NO hay que llamarlo
        silenciosa: silenciosa === true,
        timestamp,
      };

      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        io.to(chofer.remiseriaId).emit('alerta_sos_recibida', payload);
      } catch {}

      try {
        await prisma.appUsage.create({
          data: {
            userId: req.user?.id || chofer.userId || chofer.id,
            userEmail: req.user?.email || chofer.email || 'chofer@remisesbruno.com',
            action: 'ALERTA_SOS_CHOFER',
            details: JSON.stringify(payload),
            ipAddress: req.ip,
            userAgent: req.get('User-Agent') || null,
          },
        });
      } catch {}

      return res.json({
        success: true,
        data: { emitido: true, timestamp },
        message: 'Alerta SOS enviada a la central',
      });
    } catch (error) {
      console.error('Error al emitir alerta SOS de chofer:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // ==========================================================================
  // R2: COTIZACIÓN Y PEDIDOS PROPIOS DEL CHOFER (INMEDIATO Y RESERVA PROPIA)
  // ==========================================================================

  async calcularPrecioChofer(req: AuthenticatedRequest, res: Response) {
    try {
      if (!req.user || req.user.rol !== 'CHOFER') {
        return res.status(403).json({
          success: false,
          message: 'Acceso denegado: solo los choferes pueden usar este calculador.',
        });
      }
      const { origen, destino, latitudOrigen, longitudOrigen, latitudDestino, longitudDestino } = req.body || {};
      if (!origen || !destino) {
        return res.status(400).json({
          success: false,
          message: 'Origen y destino son requeridos',
        });
      }

      const { calcularPrecioViaje, DireccionNoEncontradaError } = await import('./clienteController');
      try {
        const cotizacion = await calcularPrecioViaje(
          String(origen),
          String(destino),
          latitudOrigen !== undefined ? parseFloat(latitudOrigen) : undefined,
          longitudOrigen !== undefined ? parseFloat(longitudOrigen) : undefined,
          latitudDestino !== undefined ? parseFloat(latitudDestino) : undefined,
          longitudDestino !== undefined ? parseFloat(longitudDestino) : undefined
        );

        return res.json({
          success: true,
          data: {
            precioEstimado: cotizacion.precio,
            distancia: cotizacion.distanciaKm,
            distanciaViaje: cotizacion.distanciaViajeKm,
            tiempoEstimado: cotizacion.tiempoEstimado,
          },
        });
      } catch (err: any) {
        if (err instanceof DireccionNoEncontradaError) {
          return res.status(400).json({ success: false, message: err.message });
        }
        throw err;
      }
    } catch (error) {
      console.error('Error calculando precio para chofer:', error);
      return res.status(500).json({ success: false, message: 'Error al calcular tarifa del viaje' });
    }
  },

  async crearPedidoPropio(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id;
      if (!choferId && req.user?.id) {
        const ch = await prisma.chofer.findFirst({ where: { userId: req.user.id }, select: { id: true } });
        choferId = ch?.id;
      }
      if (!choferId) {
        return res.status(401).json({ success: false, message: 'Chofer no autenticado' });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        include: { vehiculo: true, remiseria: true },
      });
      if (!chofer) {
        return res.status(404).json({ success: false, message: 'Chofer no encontrado' });
      }

      const viajeExistente = await prisma.viaje.findFirst({
        where: {
          choferId: chofer.id,
          OR: [
            { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
            { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } },
          ],
        },
        select: { id: true },
      });
      if (viajeExistente) {
        return res.status(409).json({
          success: false,
          message: 'Ya tenés un viaje activo. Finalizalo antes de cargar otro pedido propio.',
        });
      }

      const {
        origen,
        destino,
        origenDetallado,
        destinoDetallado,
        clienteNombre,
        clienteTelefono,
        metodoPago,
        precio,
        observaciones,
        yaAbordo,
        deLaCentral,
      } = req.body || {};
      // Viaje que la central le pasó al chofer por teléfono (ej. corte de luz): es de la remisería, no del chofer
      const esDeLaCentral = deLaCentral === true;
      const rolCreador = esDeLaCentral ? 'CENTRAL' : 'CHOFER';

      if (!origen || !String(origen).trim()) {
        return res.status(400).json({ success: false, message: 'El origen es requerido' });
      }

      const destinoStr = destino && String(destino).trim() ? String(destino).trim() : null;
      const bajadaBandera = Number(chofer.remiseria?.bajadaBandera || 3500);
      let precioFinal =
        precio !== undefined && precio !== null && !isNaN(Number(precio)) && Number(precio) > 0
          ? Math.round(Number(precio) / 100) * 100
          : bajadaBandera;
      let distanciaKm = 0;

      if ((precio === undefined || precio === null || Number(precio) <= 0) && destinoStr) {
        try {
          const { calcularPrecioViaje } = await import('./clienteController');
          const parseDetCoords = (raw?: any): { lat?: number; lon?: number } => {
            if (!raw) return {};
            const str = String(raw).trim();
            if (str.startsWith('{')) {
              try {
                const parsed = JSON.parse(str);
                const lat = Number(parsed?.lat ?? parsed?.latitude);
                const lon = Number(parsed?.lng ?? parsed?.lon ?? parsed?.longitude);
                if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
              } catch {}
            } else if (str.includes(',')) {
              const p = str.split(',');
              const lat = parseFloat(p[0]);
              const lon = parseFloat(p[1]);
              if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
            }
            return {};
          };
          const { lat: latO, lon: lonO } = parseDetCoords(origenDetallado);
          const { lat: latD, lon: lonD } = parseDetCoords(destinoDetallado);
          const cot = await calcularPrecioViaje(String(origen).trim(), destinoStr, latO, lonO, latD, lonD);
          if (cot.precio > 0) precioFinal = cot.precio;
          distanciaKm = cot.distanciaKm || 0;
        } catch {
          // Mantener bajadaBandera como fallback si geocodificación falla
        }
      }

      const estadoInicial = Boolean(yaAbordo) ? 'EN_CURSO' : 'ACEPTADO';
      const metodoPagoFinal = metodoPago === 'TRANSFERENCIA' ? 'TRANSFERENCIA' : 'EFECTIVO';
      const notaBase = esDeLaCentral ? NOTA_VIAJE_CENTRAL : '[Pedido propio chofer]';
      const obsFinal = observaciones && String(observaciones).trim()
        ? `${notaBase} ${String(observaciones).trim()}`
        : notaBase;

      const nuevoViaje = await prisma.viaje.create({
        data: {
          remiseriaId: chofer.remiseriaId,
          choferId: chofer.id,
          vehiculoId: chofer.vehiculoId || null,
          clienteNombre: clienteNombre && String(clienteNombre).trim()
            ? String(clienteNombre).trim()
            : esDeLaCentral ? 'Pasajero de la central' : 'Pasajero propio',
          clienteTelefono: clienteTelefono && String(clienteTelefono).trim() ? String(clienteTelefono).trim() : null,
          origen: String(origen).trim(),
          destino: destinoStr || 'A indicar por el pasajero',
          origenDetallado: origenDetallado || null,
          destinoDetallado: destinoDetallado || null,
          distanciaKmConPasajero: distanciaKm,
          fecha: new Date(),
          estado: estadoInicial,
          aceptadoEn: new Date(),
          ...(estadoInicial === 'EN_CURSO' ? { enCursoEn: new Date() } : {}),
          precio: precioFinal,
          metodoPago: metodoPagoFinal,
          esViajeCalle: !destinoStr,
          observaciones: obsFinal,
          asignadoPorRol: rolCreador,
        },
        include: {
          chofer: true,
          vehiculo: true,
          remiseria: true,
          cliente: true,
        },
      });

      await prisma.chofer.update({
        where: { id: chofer.id },
        data: {
          isOnline: true,
          enParadaVirtual: false,
          paradaVirtualIngreso: null,
        },
      });
      choferHeartbeatMap.set(chofer.id, Date.now());

      const turnoExistente = await prisma.turnoChofer.findFirst({
        where: { choferId: chofer.id, activo: true },
      });
      if (!turnoExistente) {
        await prisma.turnoChofer.create({
          data: {
            choferId: chofer.id,
            vehiculoId: chofer.vehiculoId || null,
            activo: true,
          },
        });
      }

      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(chofer.id);
        const io = getIO();
        io.to(chofer.remiseriaId).emit('nuevo_viaje_recibido', nuevoViaje);
        io.to(chofer.remiseriaId).emit('viaje_estado_actualizado', {
          viajeId: nuevoViaje.id,
          estado: estadoInicial,
          asignadoPorRol: rolCreador,
          viaje: nuevoViaje,
        });
        io.to(chofer.remiseriaId).emit('vehiculo_movido', {
          id: chofer.vehiculoId || chofer.id,
          choferId: chofer.id,
          vehiculoId: chofer.vehiculoId,
          patente: chofer.vehiculo?.patente || 'Auto Propio',
          chofer: `${chofer.nombre} ${chofer.apellido}`.trim(),
          estado: 'en_viaje',
          viajeId: nuevoViaje.id,
          ultimaActualizacion: new Date().toISOString(),
        });
      } catch {}

      return res.status(201).json({
        success: true,
        data: nuevoViaje,
        message: 'Pedido propio cargado correctamente.',
      });
    } catch (error) {
      console.error('Error al crear pedido propio:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async crearReservaPropia(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id;
      if (!choferId && req.user?.id) {
        const ch = await prisma.chofer.findFirst({ where: { userId: req.user.id }, select: { id: true } });
        choferId = ch?.id;
      }
      if (!choferId) {
        return res.status(401).json({ success: false, message: 'Chofer no autenticado' });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        select: { id: true, remiseriaId: true, vehiculoId: true },
      });
      if (!chofer) {
        return res.status(404).json({ success: false, message: 'Chofer no encontrado' });
      }

      const {
        origen,
        destino,
        fechaInicio,
        horaInicio,
        clienteNombre,
        clienteTelefono,
        observaciones,
        precioEstimado,
        deLaCentral,
      } = req.body || {};
      const esDeLaCentral = deLaCentral === true;

      if (!origen || !destino || !fechaInicio || !horaInicio) {
        return res.status(400).json({
          success: false,
          message: 'Origen, destino, fecha y hora son requeridos para la reserva.',
        });
      }

      const fechaInicioDate =
        typeof fechaInicio === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fechaInicio)
          ? new Date(`${fechaInicio}T${horaInicio || '12:00'}:00-03:00`)
          : new Date(fechaInicio);

      if (isNaN(fechaInicioDate.getTime())) {
        return res.status(400).json({ success: false, message: 'Fecha de reserva inválida' });
      }

      const notaReserva = esDeLaCentral ? NOTA_VIAJE_CENTRAL : '[Reserva propia chofer]';
      const obsFinal = observaciones && String(observaciones).trim()
        ? `${notaReserva} ${String(observaciones).trim()}`
        : notaReserva;

      const reserva = await prisma.reserva.create({
        data: {
          remiseriaId: chofer.remiseriaId,
          choferId: chofer.id,
          vehiculoId: chofer.vehiculoId || null,
          clienteNombre: clienteNombre && String(clienteNombre).trim()
            ? String(clienteNombre).trim()
            : esDeLaCentral ? 'Pasajero de la central' : 'Pasajero propio',
          clienteTelefono: clienteTelefono && String(clienteTelefono).trim() ? String(clienteTelefono).trim() : '',
          origen: String(origen).trim(),
          destino: String(destino).trim(),
          fechaInicio: fechaInicioDate,
          horaInicio: String(horaInicio).trim(),
          tipo: 'UNICA',
          estado: 'ACTIVA',
          precioEstimado:
            precioEstimado !== undefined && precioEstimado !== null && !isNaN(Number(precioEstimado)) && Number(precioEstimado) > 0
              ? Number(precioEstimado)
              : null,
          observaciones: obsFinal,
        },
      });

      try {
        const { getIO } = await import('../lib/socket');
        getIO().to(chofer.remiseriaId).emit('nueva_reserva_recibida', reserva);
      } catch {}

      return res.status(201).json({
        success: true,
        data: reserva,
        message: 'Reserva propia agendada correctamente.',
      });
    } catch (error) {
      console.error('Error al crear reserva propia:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async iniciarReservaPropia(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id;
      if (!choferId && req.user?.id) {
        const ch = await prisma.chofer.findFirst({ where: { userId: req.user.id }, select: { id: true } });
        choferId = ch?.id;
      }
      if (!choferId) {
        return res.status(401).json({ success: false, message: 'Chofer no autenticado' });
      }

      const { id } = req.params;
      const reserva = await prisma.reserva.findUnique({ where: { id } });
      if (!reserva || reserva.choferId !== choferId) {
        return res.status(404).json({ success: false, message: 'Reserva propia no encontrada' });
      }
      if (reserva.estado !== 'ACTIVA') {
        return res.status(400).json({ success: false, message: 'La reserva ya fue iniciada o cancelada' });
      }

      const viajeExistente = await prisma.viaje.findFirst({
        where: {
          choferId,
          OR: [
            { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
            { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } },
          ],
        },
        select: { id: true },
      });
      if (viajeExistente) {
        return res.status(409).json({
          success: false,
          message: 'Ya tenés un viaje activo. Finalizalo antes de iniciar esta reserva.',
        });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        include: { vehiculo: true, remiseria: true },
      });
      if (!chofer) {
        return res.status(404).json({ success: false, message: 'Chofer no encontrado' });
      }

      const precioViaje =
        typeof reserva.precioEstimado === 'number' && reserva.precioEstimado > 0
          ? reserva.precioEstimado
          : Number(chofer.remiseria?.bajadaBandera || 3500);

      const rolReserva = reserva.observaciones?.startsWith(NOTA_VIAJE_CENTRAL) ? 'CENTRAL' : 'CHOFER';
      const nuevoViaje = await prisma.$transaction(async (tx) => {
        const v = await tx.viaje.create({
          data: {
            remiseriaId: reserva.remiseriaId,
            choferId: chofer.id,
            vehiculoId: reserva.vehiculoId || chofer.vehiculoId || null,
            clienteId: reserva.clienteId || null,
            clienteNombre: reserva.clienteNombre,
            clienteTelefono: reserva.clienteTelefono || null,
            clienteEmail: reserva.clienteEmail || null,
            origen: reserva.origen,
            destino: reserva.destino,
            fecha: new Date(),
            estado: 'ACEPTADO',
            aceptadoEn: new Date(),
            prioridad: 'ALTA',
            precio: precioViaje,
            preferenciaSexoChofer: reserva.preferenciaSexoChofer || 'INDISTINTO',
            conMascota: Boolean(reserva.conMascota),
            conSillaRuedas: Boolean(reserva.conSillaRuedas),
            conBaul: Boolean(reserva.conBaul),
            observaciones: reserva.observaciones || '[Reserva propia chofer]',
            asignadoPorRol: rolReserva,
          },
          include: {
            chofer: true,
            vehiculo: true,
            remiseria: true,
            cliente: true,
          },
        });

        await tx.reserva.update({
          where: { id: reserva.id },
          data: { estado: 'COMPLETADA' },
        });

        return v;
      });

      await prisma.chofer.update({
        where: { id: chofer.id },
        data: {
          isOnline: true,
          enParadaVirtual: false,
          paradaVirtualIngreso: null,
        },
      });
      choferHeartbeatMap.set(chofer.id, Date.now());

      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(chofer.id);
        const io = getIO();
        io.to(reserva.remiseriaId).emit('nuevo_viaje_recibido', nuevoViaje);
        io.to(reserva.remiseriaId).emit('viaje_estado_actualizado', {
          viajeId: nuevoViaje.id,
          estado: 'ACEPTADO',
          asignadoPorRol: rolReserva,
          viaje: nuevoViaje,
        });
      } catch {}

      return res.status(201).json({
        success: true,
        data: nuevoViaje,
        message: 'Reserva propia iniciada.',
      });
    } catch (error) {
      console.error('Error al iniciar reserva propia:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async cancelarReservaPropia(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id;
      if (!choferId && req.user?.id) {
        const ch = await prisma.chofer.findFirst({ where: { userId: req.user.id }, select: { id: true } });
        choferId = ch?.id;
      }
      if (!choferId) {
        return res.status(401).json({ success: false, message: 'Chofer no autenticado' });
      }

      const { id } = req.params;
      const reserva = await prisma.reserva.findUnique({ where: { id } });
      if (!reserva || reserva.choferId !== choferId) {
        return res.status(404).json({ success: false, message: 'Reserva propia no encontrada' });
      }
      if (reserva.estado !== 'ACTIVA') {
        return res.status(400).json({ success: false, message: 'La reserva ya no está activa' });
      }

      const cancelada = await prisma.reserva.update({
        where: { id },
        data: { estado: 'CANCELADA' },
      });

      return res.json({
        success: true,
        data: cancelada,
        message: 'Reserva propia cancelada.',
      });
    } catch (error) {
      console.error('Error cancelando reserva propia:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  /**
   * Recibe coordenadas GPS por HTTP (usado principalmente por el Foreground Service
   * nativo en Android cuando la app está minimizada o cerrada y el WebSocket duerme).
   */
  async actualizarUbicacion(req: AuthenticatedRequest, res: Response) {
    try {
      const choferIdFromUser = req.user?.chofer?.id;
      const userId = req.user?.id;

      let chofer = choferIdFromUser
        ? await prisma.chofer.findUnique({
            where: { id: choferIdFromUser },
            select: {
              id: true,
              remiseriaId: true,
              vehiculoId: true,
              nombre: true,
              apellido: true,
              esFranquero: true,
            },
          })
        : null;

      if (!chofer && userId) {
        chofer = await prisma.chofer.findFirst({
          where: { userId },
          select: {
            id: true,
            remiseriaId: true,
            vehiculoId: true,
            nombre: true,
            apellido: true,
            esFranquero: true,
          },
        });
      }

      if (!chofer) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no es un chofer',
        });
      }

      const lat = Number(req.body?.lat);
      const lng = Number(req.body?.lng);

      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180 ||
        (lat === 0 && lng === 0)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Coordenadas GPS inválidas',
        });
      }

      const nombreCompleto = `${chofer.nombre} ${chofer.apellido}${chofer.esFranquero ? ' (Franquero)' : ''}`.trim();
      const rawVel = Number(req.body?.velocidadKmh);
      const velocidadKmh = Number.isFinite(rawVel) && rawVel >= 0 ? rawVel : undefined;
      const result = await procesarActualizacionGpsChofer({
        choferId: chofer.id,
        vehiculoId: chofer.vehiculoId || undefined,
        remiseriaId: chofer.remiseriaId,
        choferNombre: nombreCompleto,
        lat,
        lng,
        estado: typeof req.body?.estado === 'string' ? req.body.estado : undefined,
        velocidadKmh,
        socketId: 'http-bg',
      });

      if (!result.skipped) {
        choferHeartbeatMap.set(chofer.id, Date.now());
      }

      return res.json({
        success: true,
        skipped: Boolean(result.skipped),
        reason: result.reason,
        data: result.snapshot,
      });
    } catch (error) {
      console.error('Error actualizando ubicación GPS por HTTP:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  /**
   * Permite al chofer responder a un mensaje enviado por la central.
   * Emite la respuesta por WebSocket a la sala de la remisería para que el coordinador la vea al instante.
   */
  async responderMensajeCentral(req: any, res: any) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'No autenticado' });
      }

      const rawRespuesta = typeof req.body?.respuesta === 'string' ? req.body.respuesta.trim() : '';
      if (!rawRespuesta) {
        return res.status(400).json({ success: false, message: 'Escribí una respuesta para enviar' });
      }
      if (rawRespuesta.length > 300) {
        return res.status(400).json({ success: false, message: 'La respuesta no puede superar los 300 caracteres' });
      }

      const chofer = await prisma.chofer.findFirst({
        where: { userId },
        select: {
          id: true,
          nombre: true,
          apellido: true,
          numeroChofer: true,
          remiseriaId: true,
        },
      });

      if (!chofer || !chofer.remiseriaId) {
        return res.status(404).json({ success: false, message: 'Chofer o remisería no encontrada' });
      }

      const payload = {
        id: `resp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        mensajeId: typeof req.body?.mensajeId === 'string' ? req.body.mensajeId : null,
        choferId: chofer.id,
        numeroChofer: chofer.numeroChofer || '',
        choferNombre: `${chofer.nombre} ${chofer.apellido}`.trim(),
        respuesta: rawRespuesta,
        fecha: new Date().toISOString(),
      };

      const { getIO } = await import('../lib/socket');
      const io = getIO();
      if (io) {
        io.to(chofer.remiseriaId).emit('respuesta_mensaje_chofer', payload);
      }

      return res.json({
        success: true,
        data: payload,
        message: 'Respuesta enviada a la central',
      });
    } catch (error) {
      console.error('Error enviando respuesta de chofer a la central:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },
}; 