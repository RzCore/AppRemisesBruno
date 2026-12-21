import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { prisma } from './prisma';
import { limiteViajeVigente } from './viajesAsignados';

let io: Server | null = null;

// Caché en memoria para evitar saturar PostgreSQL con pings GPS cada 3 segundos
interface ChoferMetaCache {
  nombre: string;
  numeroChofer: string | null;
  vId?: string;
  patente: string;
  enParadaVirtual: boolean;
  baseLat: number;
  baseLng: number;
  isOnline: boolean;
  turnoActivo: boolean;
  enPausa: boolean;
  viajeActivo: boolean;
  updatedAt: number;
}

const choferMetaCache = new Map<string, ChoferMetaCache>();
const lastDbUpdateByVehiculo = new Map<string, number>();

export interface LiveGpsEntry {
  choferId?: string;
  vehiculoId?: string;
  remiseriaId: string;
  lat: number;
  lng: number;
  estado: string;
  velocidadKmh?: number | null;
  ultimaActualizacion: string;
  socketId?: string;
}

const liveGpsByChoferMap = new Map<string, LiveGpsEntry>();
const liveGpsByVehiculoMap = new Map<string, LiveGpsEntry>();
const activeChoferSockets = new Map<string, string>();
const pendingDisconnectTimers = new Map<string, NodeJS.Timeout>();
const lastAppCloseAuditAt = new Map<string, number>();

const CHOFER_DISCONNECT_GRACE_MS = 20000;
const APP_CLOSE_DEDUP_MS = 45000;

// Fórmula de Haversine para distancia en metros entre dos coordenadas GPS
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
  return R * c;
}

function normalizeOrigin(value?: string | null): string {
  return String(value || '').trim().replace(/\/+$/, '');
}

export function isAllowedCorsOrigin(origin?: string): boolean {
  if (!origin) return true;

  const normalizedOrigin = normalizeOrigin(origin);

  if (
    process.env.NODE_ENV !== 'production' &&
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:[0-9]+)?$/i.test(
      normalizedOrigin
    )
  ) {
    return true;
  }

  if (/^https:\/\/([a-z0-9-]+\.)?brunoremises\.com\.ar$/i.test(normalizedOrigin)) {
    return true;
  }

  const configuredOrigins = new Set<string>();
  const frontendUrl = normalizeOrigin(process.env.FRONTEND_URL);
  const frontendInternoUrl = normalizeOrigin(process.env.FRONTEND_INTERNO_URL);
  if (frontendUrl) configuredOrigins.add(frontendUrl);
  if (frontendInternoUrl) configuredOrigins.add(frontendInternoUrl);

  if (process.env.ALLOWED_ORIGINS) {
    for (const item of process.env.ALLOWED_ORIGINS.split(',')) {
      const cleaned = normalizeOrigin(item);
      if (cleaned) configuredOrigins.add(cleaned);
    }
  }

  return configuredOrigins.has(normalizedOrigin);
}

export const corsOriginValidator = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
) => {
  if (isAllowedCorsOrigin(origin)) {
    return callback(null, true);
  }
  return callback(new Error('Bloqueado por CORS: ' + origin));
};

export interface ProcesarGpsInput {
  vehiculoId?: string;
  choferId?: string;
  lat: number;
  lng: number;
  remiseriaId: string;
  choferNombre?: string;
  estado?: string;
  velocidadKmh?: number | null;
  socketId?: string;
  onMetaResolved?: (meta: {
    choferId?: string;
    remiseriaId?: string;
    vehiculoId?: string;
  }) => void;
}

export interface ProcesarGpsResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  snapshot?: LiveGpsEntry;
}

/**
 * Procesa una actualización de ubicación GPS de un chofer o vehículo,
 * actualiza la caché de estado, el snapshot en tiempo real, la persistencia
 * throttled en DB y emite el evento `vehiculo_movido` por Socket.IO.
 * Compartido entre el evento socket `actualizar_gps` y `POST /api/choferes/ubicacion`.
 */
export async function procesarActualizacionGpsChofer({
  vehiculoId,
  choferId,
  lat,
  lng,
  remiseriaId,
  choferNombre,
  estado,
  velocidadKmh,
  socketId,
  onMetaResolved,
}: ProcesarGpsInput): Promise<ProcesarGpsResult> {
  if (
    (!vehiculoId && !choferId) ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    (lat === 0 && lng === 0) ||
    !remiseriaId
  ) {
    return { ok: false, skipped: true, reason: 'invalid_payload' };
  }

  const ahora = Date.now();
  let vId = vehiculoId;
  let nombre = choferNombre;
  let numeroChofer: string | null = null;
  let patente = 'Auto Propio';
  let estadoVehiculo = estado || 'disponible';

  // 1. Obtener metadata del chofer (con caché en memoria de 25 segundos para no saturar DB)
  if (choferId) {
    try {
      let cached = choferMetaCache.get(choferId);
      if (!cached || ahora - cached.updatedAt > 25000) {
        const choferActual = await prisma.chofer.findUnique({
          omit: { fotoUrl: true },
          where: { id: choferId },
          include: {
            vehiculo: true,
            remiseria: true,
            turnos: {
              where: { activo: true },
              select: { id: true },
            },
          },
        });

        if (choferActual) {
          const viajeActivo = await prisma.viaje.findFirst({
            where: {
              choferId,
              OR: [
                { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
                { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } },
              ],
            },
            select: { id: true },
          });

          let enPausa = false;
          if (choferActual.observaciones && choferActual.observaciones.startsWith('{')) {
            try {
              enPausa = Boolean(JSON.parse(choferActual.observaciones)?.enPausa);
            } catch {
              enPausa = false;
            }
          }

          cached = {
            nombre: `${choferActual.nombre} ${choferActual.apellido}${choferActual.esFranquero ? ' (Franquero)' : ''}`.trim(),
            numeroChofer: choferActual.numeroChofer || null,
            vId: choferActual.vehiculoId || undefined,
            patente: choferActual.vehiculo?.patente || 'Auto Propio',
            enParadaVirtual: Boolean(choferActual.enParadaVirtual),
            baseLat: choferActual.remiseria?.latitud ?? -34.901138,
            baseLng: choferActual.remiseria?.longitud ?? -60.013778,
            isOnline: Boolean(choferActual.isOnline),
            turnoActivo: Boolean(choferActual.turnos && choferActual.turnos.length > 0),
            enPausa,
            viajeActivo: Boolean(viajeActivo),
            updatedAt: ahora,
          };
          choferMetaCache.set(choferId, cached);
        }
      }

      if (cached) {
        // Si el chofer está desconectado (sin turno activo ni viaje en curso), no mostrarlo en el mapa
        if (!cached.isOnline && !cached.turnoActivo && !cached.viajeActivo) {
          return { ok: false, skipped: true, reason: 'offline' };
        }

        if (!nombre) nombre = cached.nombre;
        if (!numeroChofer) numeroChofer = cached.numeroChofer;
        if (!vId && cached.vId) vId = cached.vId;
        if (cached.patente) patente = cached.patente;

        if (cached.viajeActivo) {
          estadoVehiculo = 'en_viaje';
          if (cached.enParadaVirtual) {
            cached.enParadaVirtual = false;
            // Desacoplado: actualizar en segundo plano
            prisma.chofer
              .update({
                where: { id: choferId },
                data: { enParadaVirtual: false, paradaVirtualIngreso: null },
              })
              .catch(() => {});
          }
        } else if (cached.enPausa) {
          estadoVehiculo = 'en_pausa';
        } else if (cached.isOnline && estadoVehiculo === 'disponible') {
          const distMetros = calcularDistanciaMetros(lat, lng, cached.baseLat, cached.baseLng);
          if (!cached.enParadaVirtual) {
            cached.enParadaVirtual = true;
            prisma.chofer
              .update({
                where: { id: choferId },
                data: { enParadaVirtual: true, paradaVirtualIngreso: new Date() },
              })
              .catch(() => {});
            io?.to(remiseriaId).emit('parada_virtual_actualizada', {
              choferId,
              accion: 'INGRESO_AUTOMATICO',
              distanciaMetros: Math.round(distMetros),
            });
          }
        }
      }
    } catch (errChofer) {
      console.error('Aviso al buscar chofer por id en GPS:', errChofer);
    }
  }

  // 2. Actualizar snapshot GPS en memoria (para getVehiculosTiempoReal, incluyendo Auto Propio)
  const isoNow = new Date(ahora).toISOString();
  const existingSnapshot =
    (choferId ? liveGpsByChoferMap.get(choferId) : undefined) ||
    (vId ? liveGpsByVehiculoMap.get(vId) : undefined);

  // Resolver velocidad en km/h: priorizar dato nativo del GPS y evitar picos por saltos de antena/WiFi
  let resolvedVelocidadKmh: number | null = null;
  const prevVel =
    typeof existingSnapshot?.velocidadKmh === 'number' ? existingSnapshot.velocidadKmh : null;

  if (typeof velocidadKmh === 'number' && Number.isFinite(velocidadKmh) && velocidadKmh >= 0) {
    const rawKmh = velocidadKmh < 3 ? 0 : Math.min(160, Math.round(velocidadKmh));
    if (prevVel !== null && rawKmh > 0) {
      // Suavizado exponencial para filtrar lecturas puntuales ruidosas del chip GPS
      resolvedVelocidadKmh = Math.round(prevVel * 0.4 + rawKmh * 0.6);
    } else {
      resolvedVelocidadKmh = rawKmh;
    }
  } else if (existingSnapshot) {
    const dtSec = (ahora - new Date(existingSnapshot.ultimaActualizacion).getTime()) / 1000;
    if (dtSec >= 5 && dtSec <= 45) {
      const toRad = (deg: number) => (deg * Math.PI) / 180;
      const dLat = toRad(lat - existingSnapshot.lat);
      const dLng = toRad(lng - existingSnapshot.lng);
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(existingSnapshot.lat)) * Math.cos(toRad(lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
      const distKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      if (distKm < 0.03) {
        // Menos de 30 metros en >= 5s suele ser deriva de GPS estando detenido
        resolvedVelocidadKmh = 0;
      } else {
        const estKmh = (distKm / dtSec) * 3600;
        if (estKmh <= 130) {
          resolvedVelocidadKmh = prevVel !== null ? Math.round(prevVel * 0.4 + estKmh * 0.6) : Math.round(estKmh);
        } else {
          // Salto irreal de GPS (>130 km/h por triangulación): conservar la última velocidad válida
          resolvedVelocidadKmh = prevVel;
        }
      }
    } else if (dtSec > 45) {
      resolvedVelocidadKmh = 0;
    } else {
      // < 5s entre pings sin velocidad nativa: mantener último valor sin recalcular sobre ventana corta
      resolvedVelocidadKmh = prevVel;
    }
  }

  const resolvedSocketId = socketId || existingSnapshot?.socketId || 'http-bg';
  const snapshotEntry: LiveGpsEntry = {
    choferId,
    vehiculoId: vId,
    remiseriaId,
    lat,
    lng,
    estado: estadoVehiculo,
    velocidadKmh: resolvedVelocidadKmh,
    ultimaActualizacion: isoNow,
    socketId: resolvedSocketId,
  };

  if (choferId) {
    if (socketId && socketId !== 'http-bg') {
      activeChoferSockets.set(choferId, socketId);
    }
    const pending = pendingDisconnectTimers.get(choferId);
    if (pending) {
      clearTimeout(pending);
      pendingDisconnectTimers.delete(choferId);
    }
    liveGpsByChoferMap.set(choferId, snapshotEntry);
  }
  if (vId) {
    liveGpsByVehiculoMap.set(vId, snapshotEntry);
  }

  if (onMetaResolved) {
    onMetaResolved({ choferId, remiseriaId, vehiculoId: vId });
  }

  // 3. Persistencia en base de datos: Throttling a 25 segundos por vehículo
  // En lugar de escribir en disco cada 3 segundos, se persiste cada 25s, reduciendo 90% el I/O
  if (vId) {
    const ultimoUpdate = lastDbUpdateByVehiculo.get(vId) || 0;
    if (ahora - ultimoUpdate > 25000) {
      lastDbUpdateByVehiculo.set(vId, ahora);
      prisma.vehiculo
        .update({
          where: { id: vId },
          data: {
            latitud: lat,
            longitud: lng,
            ultimaUbicacion: new Date(),
          },
        })
        .catch(() => {
          // Silencioso para no romper el ciclo de sockets
        });
    }
  }

  // 4. Transmisión en tiempo real SIEMPRE (cero delay para el mapa y los clientes)
  io?.to(remiseriaId).emit('vehiculo_movido', {
    id: vId || choferId,
    choferId: choferId,
    vehiculoId: vId,
    patente: patente,
    numeroChofer: numeroChofer,
    chofer: nombre || 'Chofer',
    estado: estadoVehiculo,
    velocidadKmh: resolvedVelocidadKmh,
    ubicacion: { lat, lng },
    ultimaActualizacion: isoNow,
    direccionActual: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
  });

  return { ok: true, snapshot: snapshotEntry };
}

export const initSocket = (server: HttpServer): Server => {
  io = new Server(server, {
    cors: {
      origin: corsOriginValidator,
      methods: ['GET', 'POST'],
      credentials: true
    }
  });

  console.log('⚡ Servidor de Sockets inicializado exitosamente.');

  io.on('connection', (socket: Socket) => {
    console.log(`🔌 Cliente conectado: ${socket.id}`);

    // Unirse a una sala específica de una remisería (Aislamiento Multi-tenant)
    socket.on('join_room', ({ remiseriaId }: { remiseriaId: string }) => {
      if (remiseriaId) {
        socket.join(remiseriaId);
        socket.data.remiseriaId = remiseriaId;
        console.log(`👤 Socket ${socket.id} se unió a la sala de Remisería: ${remiseriaId}`);
      }
    });

    // Sala para monitoreo en vivo de alertas de radares en el panel Admin
    socket.on('join_admin_radares', () => {
      socket.join('admin_radares');
    });

    // Registrar sesión activa del chofer para detectar cierres inesperados en turno/viaje
    socket.on(
      'registrar_chofer_sesion',
      ({
        choferId,
        remiseriaId,
        vehiculoId,
      }: {
        choferId?: string;
        remiseriaId?: string;
        vehiculoId?: string | null;
      }) => {
        if (!choferId) return;
        socket.data.choferId = choferId;
        if (remiseriaId) {
          socket.data.remiseriaId = remiseriaId;
          socket.join(remiseriaId);
        }
        if (vehiculoId) {
          socket.data.vehiculoId = vehiculoId;
        }
        activeChoferSockets.set(choferId, socket.id);
        const pending = pendingDisconnectTimers.get(choferId);
        if (pending) {
          clearTimeout(pending);
          pendingDisconnectTimers.delete(choferId);
        }
      }
    );

    // Actualización de GPS del Chofer / Vehículo en tiempo real (Optimizado con RAM Cache)
    socket.on('actualizar_gps', async ({
      vehiculoId,
      choferId,
      lat,
      lng,
      remiseriaId,
      choferNombre,
      estado,
      velocidadKmh
    }: {
      vehiculoId?: string;
      choferId?: string;
      lat: number;
      lng: number;
      remiseriaId: string;
      choferNombre?: string;
      estado?: string;
      velocidadKmh?: number | null;
    }) => {
      try {
        await procesarActualizacionGpsChofer({
          vehiculoId,
          choferId,
          lat,
          lng,
          remiseriaId,
          choferNombre,
          estado,
          velocidadKmh,
          socketId: socket.id,
          onMetaResolved: (meta) => {
            if (meta.choferId) socket.data.choferId = meta.choferId;
            if (meta.remiseriaId) socket.data.remiseriaId = meta.remiseriaId;
            if (meta.vehiculoId) socket.data.vehiculoId = meta.vehiculoId;
          },
        });
      } catch (error) {
        console.error('❌ Error al actualizar ubicación GPS en socket:', error);
      }
    });

    // Notificar creación de nuevo viaje
    socket.on('crear_viaje', ({ remiseriaId, viaje }: { remiseriaId: string; viaje: any }) => {
      if (remiseriaId && viaje) {
        socket.to(remiseriaId).emit('nuevo_viaje_recibido', viaje);
      }
    });

    // Notificar cambio de estado de viaje (ej: chofer avisa que está esperando afuera)
    socket.on('viaje_estado_cambiado', ({ remiseriaId, viajeId, estado, mensaje, viaje }: { remiseriaId: string; viajeId: string; estado: string; mensaje?: string; viaje?: any }) => {
      if (remiseriaId) {
        io?.to(remiseriaId).emit('viaje_estado_actualizado', { viajeId, estado, mensaje, viaje });
      }
    });

    // Notificar que el chofer está llegando (a pocas cuadras)
    socket.on('notificar_chofer_llegando', ({ remiseriaId, viajeId, choferNombre, autoStr, viaje }: any) => {
      if (remiseriaId) {
        io?.to(remiseriaId).emit('chofer_llegando', {
          viajeId,
          mensaje: `🚕 ¡${choferNombre || 'El chofer'}${autoStr || ''} está llegando a tu ubicación! Podés ir preparándote.`,
          choferNombre,
          viaje,
        });
      }
    });

    // Notificar cancelación inmediata con sonido y motivo
    socket.on('viaje_cancelado_cliente', ({ remiseriaId, viajeId, motivo, debeAbonarMinimo, costoCancelacion, viaje }: any) => {
      if (remiseriaId) {
        io?.to(remiseriaId).emit('viaje_cancelado', {
          viajeId,
          motivo,
          debeAbonarMinimo,
          costoCancelacion,
          canceladoPor: 'CLIENTE',
          viaje
        });
      }
    });

    // Chat rápido entre cliente y chofer deshabilitado (R1)
    socket.on('enviar_mensaje_chat', () => {
      // Deshabilitado permanentemente por política de producto (R1)
    });

    // Alerta SOS de emergencia
    socket.on('emitir_alerta_sos', ({ remiseriaId, viajeId, pasajeroNombre, clienteNombre, telefono, clienteTelefono, coords, mensaje }: any) => {
      if (remiseriaId) {
        io?.to(remiseriaId).emit('alerta_sos_recibida', {
          id: `sos-sock-${Date.now()}`,
          tipoEmisor: 'CLIENTE',
          viajeId: viajeId || null,
          clienteNombre: clienteNombre || pasajeroNombre || 'Pasajero',
          pasajeroNombre: clienteNombre || pasajeroNombre || 'Pasajero',
          clienteTelefono: clienteTelefono || telefono || undefined,
          telefono: clienteTelefono || telefono || undefined,
          coords,
          mensaje,
          timestamp: new Date().toISOString()
        });
      }
    });

    // Actualización de espera (botón de espera del chofer)
    socket.on('notificar_espera', ({ remiseriaId, viajeId, enEspera, tiempoEsperaSegundos, costoEspera, nuevoPrecio }: any) => {
      if (remiseriaId) {
        io?.to(remiseriaId).emit('espera_actualizada', {
          viajeId,
          enEspera,
          tiempoEsperaSegundos,
          costoEspera,
          nuevoPrecio
        });
      }
    });

    // Reanudar respuestas automáticas del bot de WhatsApp para un cliente
    socket.on('reanudar_bot_whatsapp', async ({ telefono }: { telefono: string }) => {
      try {
        const { whatsappBotService } = await import('../services/whatsappBotService');
        await whatsappBotService.reanudarBotParaCliente(telefono);
      } catch (err) {
        console.warn('Error al reanudar bot por socket:', err);
      }
    });

    // Desconexión
    socket.on('disconnect', (reason: string) => {
      console.log(`🔌 Cliente desconectado: ${socket.id} (${reason})`);
      const cId = socket.data?.choferId as string | undefined;
      const vId = socket.data?.vehiculoId as string | undefined;
      const rId = socket.data?.remiseriaId as string | undefined;
      let lastKnownCoords: { lat: number; lng: number } | null = null;

      if (cId) {
        const entry = liveGpsByChoferMap.get(cId);
        if (entry) {
          lastKnownCoords = { lat: entry.lat, lng: entry.lng };
        }
        if (entry && entry.socketId === socket.id) {
          liveGpsByChoferMap.delete(cId);
        }
      }
      if (vId) {
        const entryV = liveGpsByVehiculoMap.get(vId);
        if (entryV && entryV.socketId === socket.id) {
          liveGpsByVehiculoMap.delete(vId);
        }
      }

      if (cId && activeChoferSockets.get(cId) === socket.id) {
        const prevTimer = pendingDisconnectTimers.get(cId);
        if (prevTimer) clearTimeout(prevTimer);

        const timer = setTimeout(async () => {
          pendingDisconnectTimers.delete(cId);
          // Si ya se reconectó con otro socket, no registrar cierre
          if (activeChoferSockets.get(cId) !== socket.id) return;
          activeChoferSockets.delete(cId);

          try {
            const chofer = await prisma.chofer.findUnique({
              omit: { fotoUrl: true },
              where: { id: cId },
              include: {
                user: { select: { id: true, email: true } },
                vehiculo: { select: { patente: true } },
                turnos: { where: { activo: true }, select: { id: true } },
              },
            });
            if (!chofer) return;

            const viajeActivo = await prisma.viaje.findFirst({
              where: {
                choferId: cId,
                estado: { in: ['ACEPTADO', 'EN_CAMINO', 'EN_CURSO'] },
              },
              select: { id: true, estado: true, origen: true, destino: true },
            });

            const sigueEnTurno =
              Boolean(chofer.isOnline) ||
              (chofer.turnos && chofer.turnos.length > 0) ||
              Boolean(viajeActivo);

            if (!sigueEnTurno) return;

            const nowMs = Date.now();
            const lastAudit = lastAppCloseAuditAt.get(cId) || 0;
            if (nowMs - lastAudit < APP_CLOSE_DEDUP_MS) return;
            lastAppCloseAuditAt.set(cId, nowMs);

            const payload = {
              choferId: chofer.id,
              numeroChofer: chofer.numeroChofer,
              choferNombre: `${chofer.nombre} ${chofer.apellido}`.trim(),
              patente: chofer.vehiculo?.patente || null,
              remiseriaId: chofer.remiseriaId || rId,
              enViaje: Boolean(viajeActivo),
              viajeId: viajeActivo?.id || null,
              viajeEstado: viajeActivo?.estado || null,
              reason,
              lat: lastKnownCoords?.lat ?? null,
              lng: lastKnownCoords?.lng ?? null,
              timestamp: new Date(nowMs).toISOString(),
            };

            if (chofer.user?.id) {
              await prisma.appUsage.create({
                data: {
                  userId: chofer.user.id,
                  userEmail: chofer.user.email || chofer.email || `${chofer.numeroChofer}@chofer.local`,
                  action: 'CHOFER_APP_CERRADA_EN_TURNO',
                  details: JSON.stringify(payload),
                },
              });
            }

            if (payload.remiseriaId) {
              io?.to(payload.remiseriaId).emit('chofer_app_cerrada_alerta', payload);
            }
          } catch (err) {
            console.warn('Error registrando desconexión inesperada de chofer:', err);
          }
        }, CHOFER_DISCONNECT_GRACE_MS);

        pendingDisconnectTimers.set(cId, timer);
      }
    });
  });

  return io;
};

export const getIO = (): Server => {
  if (!io) {
    throw new Error('Socket.io no ha sido inicializado. Llama a initSocket primero.');
  }
  return io;
};

// Permite invalidar el caché en memoria inmediatamente cuando el chofer cambia de estado o viaje
export const invalidarChoferCache = (choferId: string) => {
  if (choferId) {
    choferMetaCache.delete(choferId);
  }
};

export const limpiarGpsChofer = (choferId?: string | null, vehiculoId?: string | null) => {
  if (choferId) liveGpsByChoferMap.delete(choferId);
  if (vehiculoId) liveGpsByVehiculoMap.delete(vehiculoId);
};

export const upsertLiveGps = (entry: LiveGpsEntry) => {
  if (entry.choferId) liveGpsByChoferMap.set(entry.choferId, entry);
  if (entry.vehiculoId) liveGpsByVehiculoMap.set(entry.vehiculoId, entry);
};

export const markChoferAppCloseLogged = (choferId?: string | null) => {
  if (choferId) {
    lastAppCloseAuditAt.set(choferId, Date.now());
  }
};

export const wasChoferAppCloseRecentlyLogged = (choferId?: string | null): boolean => {
  if (!choferId) return false;
  const last = lastAppCloseAuditAt.get(choferId) || 0;
  return Date.now() - last < APP_CLOSE_DEDUP_MS;
};

/**
 * ¿El chofer tiene la app abierta y conectada al servidor? (socket registrado o GPS en vivo en memoria).
 * Se vacía si el servidor se reinicia, hasta que las apps se reconectan (unos segundos).
 */
export const isChoferConectadoEnApp = (choferId?: string | null): boolean => {
  if (!choferId) return false;
  return activeChoferSockets.has(choferId) || liveGpsByChoferMap.has(choferId);
};

export const getLiveGpsSnapshot = () => {
  const byChofer: Record<string, LiveGpsEntry> = {};
  const byVehiculo: Record<string, LiveGpsEntry> = {};
  for (const [k, v] of liveGpsByChoferMap.entries()) {
    byChofer[k] = v;
  }
  for (const [k, v] of liveGpsByVehiculoMap.entries()) {
    byVehiculo[k] = v;
  }
  return { byChofer, byVehiculo };
};
