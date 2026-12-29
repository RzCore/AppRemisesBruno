import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { getIO } from '../lib/socket';
import { pushNotificationService } from './pushNotificationService';
import { calcularVehiculosPorPasajeros } from '../lib/passengerUtils';
import { verificarBloqueoMutuoDb } from '../lib/blockingUtils';
import { limiteViajeVigente } from '../lib/viajesAsignados';

// Anticipación por defecto en minutos para disparar el viaje antes de la hora reservada
const ANTICIPACION_MINUTOS = 15;
// Anticipación en minutos para enviar recordatorio push al cliente antes de su reserva
const RECORDATORIO_CLIENTE_MINUTOS = 30;
// Ventana de tolerancia posterior (por si el servidor se reinició justo en el minuto exacto)
const TOLERANCIA_POSTERIOR_MINUTOS = 10;
// Offset fijo de Argentina (UTC-3, sin horario de verano)
const ARG_OFFSET_MS = 3 * 60 * 60 * 1000;
// Coordenadas por defecto de la base (Chivilcoy)
const BASE_LAT_DEFAULT = -34.8957;
const BASE_LNG_DEFAULT = -60.0167;

const DISTANCIAS_LOCALIDADES_DESDE_BASE_KM: Array<{ nombre: string; km: number }> = [
  { nombre: 'mercedes', km: 60 },
  { nombre: 'suipacha', km: 38 },
  { nombre: 'alberti', km: 32 },
  { nombre: 'bragado', km: 50 },
  { nombre: 'lujan', km: 95 },
  { nombre: 'luján', km: 95 },
  { nombre: '25 de mayo', km: 70 },
  { nombre: 'junin', km: 110 },
  { nombre: 'junín', km: 110 },
  { nombre: 'capital federal', km: 165 },
  { nombre: 'caba', km: 165 },
  { nombre: 'la plata', km: 210 },
];

function parseCoordsDetallado(raw?: string | null): { lat: number; lon: number } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const lat = Number(parsed?.lat ?? parsed?.latitud);
    const lon = Number(parsed?.lon ?? parsed?.lng ?? parsed?.longitud);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) > 0.1) {
      return { lat, lon };
    }
  } catch {}
  const match = String(raw).match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  if (match) {
    const lat = Number(match[1]);
    const lon = Number(match[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  }
  return null;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function calcularAnticipacionReserva(params: {
  origen?: string | null;
  horaInicio?: string | null;
  remiseriaLat?: number | null;
  remiseriaLng?: number | null;
  origenDetallado?: string | null;
}): {
  anticipacionMinutos: number;
  distanciaBaseKm: number;
  horaDisparoAutomatico: string | null;
  disparoDiaAnterior: boolean;
} {
  let distBaseKm = 0;
  const baseLat = Number(params.remiseriaLat) || BASE_LAT_DEFAULT;
  const baseLng = Number(params.remiseriaLng) || BASE_LNG_DEFAULT;

  const coords = parseCoordsDetallado(params.origenDetallado) || parseCoordsDetallado(params.origen);
  if (coords) {
    distBaseKm = Math.round(haversineKm(baseLat, baseLng, coords.lat, coords.lon));
  } else if (params.origen) {
    const origLower = params.origen.toLowerCase();
    if (!origLower.includes('chivilcoy')) {
      const hit = DISTANCIAS_LOCALIDADES_DESDE_BASE_KM.find((l) => origLower.includes(l.nombre));
      if (hit) distBaseKm = hit.km;
    }
  }

  let anticipacionMinutos = ANTICIPACION_MINUTOS;
  if (distBaseKm > 8) {
    const minutosTrasladoBase = Math.round(((distBaseKm * 1.15) / 65) * 60);
    anticipacionMinutos = Math.min(180, ANTICIPACION_MINUTOS + minutosTrasladoBase);
  }

  let horaDisparoAutomatico: string | null = null;
  let disparoDiaAnterior = false;
  if (params.horaInicio && /^\d{1,2}:\d{2}$/.test(params.horaInicio.trim())) {
    const [hStr, mStr] = params.horaInicio.trim().split(':');
    const totalMins = parseInt(hStr, 10) * 60 + parseInt(mStr, 10) - anticipacionMinutos;
    if (totalMins < 0) disparoDiaAnterior = true;
    const modMins = ((totalMins % 1440) + 1440) % 1440;
    const hh = String(Math.floor(modMins / 60)).padStart(2, '0');
    const mm = String(modMins % 60).padStart(2, '0');
    horaDisparoAutomatico = `${hh}:${mm}`;
  }

  return {
    anticipacionMinutos,
    distanciaBaseKm: distBaseKm,
    horaDisparoAutomatico,
    disparoDiaAnterior,
  };
}

// Registro en memoria para evitar evaluaciones duplicadas en el mismo ciclo/día: `${reservaId}:${YYYY-MM-DD}`
const reservasDisparadas = new Set<string>();
// Registro en memoria para no repetir el recordatorio push de 30 min al cliente en el mismo día
const recordatoriosClienteEnviados = new Set<string>();

function getArgDateParts(date: Date) {
  const argDate = new Date(date.getTime() - ARG_OFFSET_MS);
  const year = argDate.getUTCFullYear();
  const month = argDate.getUTCMonth() + 1;
  const day = argDate.getUTCDate();
  const dayOfWeek = argDate.getUTCDay(); // 0=Dom, 1=Lun, ..., 6=Sab
  const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, dayOfWeek, ymd };
}

/**
 * Extrae el YYYY-MM-DD de una fecha de reserva (fechaInicio / fechaFin).
 * Si viene guardada exactamente como medianoche UTC (ej. de new Date('2026-11-27')),
 * conserva el día calendario UTC para evitar corrimiento de -1 día en Argentina.
 */
function getReservaYMD(date: Date): string {
  if (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  ) {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return getArgDateParts(date).ymd;
}

const DIA_NOMBRE_A_NUMERO: Record<string, string> = {
  '0': '0',
  DOMINGO: '0',
  DOM: '0',
  '1': '1',
  LUNES: '1',
  LUN: '1',
  '2': '2',
  MARTES: '2',
  MAR: '2',
  '3': '3',
  MIERCOLES: '3',
  MIÉRCOLES: '3',
  MIE: '3',
  '4': '4',
  JUEVES: '4',
  JUE: '4',
  '5': '5',
  VIERNES: '5',
  VIE: '5',
  '6': '6',
  SABADO: '6',
  SÁBADO: '6',
  SAB: '6',
};

function parseDiasSemana(diasSemana: string | null): string[] {
  if (!diasSemana) return [];
  let rawItems: string[] = [];
  try {
    const parsed = JSON.parse(diasSemana);
    if (Array.isArray(parsed)) {
      rawItems = parsed.map((d) => String(d).trim());
    }
  } catch {
    rawItems = diasSemana
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return rawItems
    .map((item) => DIA_NOMBRE_A_NUMERO[item.toUpperCase()])
    .filter((v): v is string => Boolean(v));
}

/**
 * Procesa todas las reservas activas y genera automáticamente el Viaje en estado PENDIENTE
 * cuando faltan <= ANTICIPACION_MINUTOS para la hora pactada.
 */
export async function procesarReservasProgramadas() {
  const ahora = new Date();
  const ahoraMs = ahora.getTime();

  // Evaluamos tanto el día de hoy como el de mañana (hora Argentina) para cubrir
  // correctamente reservas de medianoche/madrugada (ej. 00:05 o 00:30 cuando son las 23:50 del día anterior).
  const hoyArg = getArgDateParts(ahora);
  const mananaArg = getArgDateParts(new Date(ahoraMs + 24 * 60 * 60 * 1000));
  const diasCandidatos = [hoyArg, mananaArg];

  const reservasActivas = await prisma.reserva.findMany({
    where: {
      estado: 'ACTIVA',
    },
    include: {
      cliente: {
        select: {
          id: true,
          nombre: true,
          apellido: true,
          telefono: true,
          email: true,
        },
      },
      remiseria: {
        select: {
          latitud: true,
          longitud: true,
        },
      },
    },
  });

  if (!reservasActivas || reservasActivas.length === 0) return;

  const cotizacionesAceptadas = await prisma.cotizacionLargaDistancia.findMany({
    where: {
      reservaId: { in: reservasActivas.map((r) => r.id) },
      estado: 'ACEPTADA',
    },
    select: {
      reservaId: true,
      origenDetallado: true,
    },
  });
  const origenDetalladoPorReserva = new Map<string, string>();
  for (const c of cotizacionesAceptadas) {
    if (c.reservaId && c.origenDetallado) {
      origenDetalladoPorReserva.set(c.reservaId, c.origenDetallado);
    }
  }

  let io: any = null;
  try {
    io = getIO();
  } catch {
    io = null;
  }

  for (const reserva of reservasActivas) {
    if (!reserva.horaInicio) continue;

    const [hStr, mStr] = reserva.horaInicio.split(':');
    const hora = parseInt(hStr, 10);
    const minuto = parseInt(mStr, 10);
    if (isNaN(hora) || isNaN(minuto)) continue;

    const fechaInicioYMD = getReservaYMD(new Date(reserva.fechaInicio));
    const fechaFinYMD = reserva.fechaFin ? getReservaYMD(new Date(reserva.fechaFin)) : null;

    // Si es periódica con fechaFin ya vencida (anterior a hoy), marcarla como COMPLETADA
    if (reserva.tipo === 'PERIODICA' && fechaFinYMD && fechaFinYMD < hoyArg.ymd) {
      await prisma.reserva.update({
        where: { id: reserva.id },
        data: { estado: 'COMPLETADA' },
      });
      continue;
    }

    const diasPermitidos = parseDiasSemana(reserva.diasSemana);

    for (const candidato of diasCandidatos) {
      // 1. Validar que el día candidato corresponda a la reserva
      if (reserva.tipo === 'UNICA') {
        if (candidato.ymd !== fechaInicioYMD) continue;
      } else {
        // PERIODICA
        if (candidato.ymd < fechaInicioYMD) continue;
        if (fechaFinYMD && candidato.ymd > fechaFinYMD) continue;
        if (diasPermitidos.length > 0 && !diasPermitidos.includes(String(candidato.dayOfWeek))) {
          continue;
        }
      }

      // 2. Calcular timestamp UTC exacto de esta ocurrencia (hora Argentina = UTC-3 => sumar 3h a UTC)
      const ocurrenciaMs = Date.UTC(
        candidato.year,
        candidato.month - 1,
        candidato.day,
        hora + 3,
        minuto,
        0,
        0
      );
      const diffMinutos = (ocurrenciaMs - ahoraMs) / 60000;

      const { anticipacionMinutos } = calcularAnticipacionReserva({
        origen: reserva.origen,
        horaInicio: reserva.horaInicio,
        remiseriaLat: reserva.remiseria?.latitud,
        remiseriaLng: reserva.remiseria?.longitud,
        origenDetallado: origenDetalladoPorReserva.get(reserva.id) || null,
      });

      // Recordatorio push al cliente 30 minutos antes de la reserva
      const claveRecordatorio = `${reserva.id}:${candidato.ymd}`;
      if (
        reserva.clienteId &&
        diffMinutos <= RECORDATORIO_CLIENTE_MINUTOS &&
        diffMinutos > anticipacionMinutos &&
        !recordatoriosClienteEnviados.has(claveRecordatorio)
      ) {
        recordatoriosClienteEnviados.add(claveRecordatorio);
        const minsRestantes = Math.max(1, Math.round(diffMinutos));
        pushNotificationService
          .enviarACliente(reserva.clienteId, {
            title: `Recordatorio: tu reserva de las ${reserva.horaInicio} hs`,
            body: `Faltan ${minsRestantes} min · ${reserva.origen} → ${reserva.destino}`,
            url: '/cliente/viajes',
            tag: `recordatorio-reserva-${reserva.id}-${candidato.ymd}`,
            requireInteraction: false,
            data: {
              tipo: 'RECORDATORIO_RESERVA',
              reservaId: reserva.id,
            },
          })
          .catch(() => {});
      }

      // Disparar cuando falten <= anticipacionMinutos y no haya pasado más de TOLERANCIA_POSTERIOR_MINUTOS
      if (diffMinutos > anticipacionMinutos || diffMinutos < -TOLERANCIA_POSTERIOR_MINUTOS) {
        continue;
      }

      const claveDisparo = `${reserva.id}:${candidato.ymd}`;
      if (reservasDisparadas.has(claveDisparo)) {
        continue;
      }

      // 3. Verificar en base de datos para garantizar idempotencia incluso tras reinicios del servidor
      const ventanaDesde = new Date(ocurrenciaMs - 60 * 60 * 1000);
      const ventanaHasta = new Date(ocurrenciaMs + 60 * 60 * 1000);
      const yaExiste = await prisma.viaje.findFirst({
        where: {
          remiseriaId: reserva.remiseriaId,
          origen: reserva.origen,
          destino: reserva.destino,
          clienteTelefono: reserva.clienteTelefono,
          fecha: {
            gte: ventanaDesde,
            lte: ventanaHasta,
          },
        },
        select: { id: true },
      });

      if (yaExiste) {
        reservasDisparadas.add(claveDisparo);
        if (reserva.tipo === 'UNICA') {
          await prisma.reserva.update({
            where: { id: reserva.id },
            data: { estado: 'COMPLETADA' },
          });
        }
        continue;
      }

      // 4. Crear 1, 2 o 3 viajes en estado PENDIENTE según cantidad de pasajeros (máx. 4 por vehículo)
      let choferAsignadoId = reserva.choferId || null;
      let vehiculoAsignadoId = reserva.vehiculoId || null;
      let notaBloqueoScheduler: string | null = null;

      if (choferAsignadoId) {
        const bloqueoActivo = await verificarBloqueoMutuoDb({
          remiseriaId: reserva.remiseriaId,
          choferId: choferAsignadoId,
          clienteId: reserva.clienteId || null,
          clienteTelefono: reserva.clienteTelefono || reserva.cliente?.telefono || null,
        });
        if (bloqueoActivo) {
          console.warn(
            `⚠️ [Reserva Automática] Reserva #${reserva.id}: preasignación a chofer ${choferAsignadoId} omitida por bloqueo mutuo activo; se despacha sin chofer preasignado.`
          );
          choferAsignadoId = null;
          vehiculoAsignadoId = null;
          notaBloqueoScheduler = 'Preasignación omitida por bloqueo mutuo activo';
        }
      }

      const notaReserva = `📅 Reserva automática (${reserva.horaInicio} hs)`;
      const baseObservaciones = reserva.observaciones
        ? `${notaReserva} • ${reserva.observaciones}`
        : notaReserva;
      const observacionesFinal = notaBloqueoScheduler
        ? `${baseObservaciones} • ${notaBloqueoScheduler}`
        : baseObservaciones;

      const { cantidadPasajeros, cantidadVehiculos } = calcularVehiculosPorPasajeros(
        reserva.cantidadPasajeros || 1
      );
      const grupoViajeId = cantidadVehiculos > 1 ? crypto.randomBytes(10).toString('hex') : null;

      // Preservar tarifa cotizada (ej. >= 20 km cotizada por coordinador o reserva propia de chofer)
      const cotizacionVinculada = await prisma.cotizacionLargaDistancia.findFirst({
        where: { reservaId: reserva.id, estado: 'ACEPTADA' },
        select: {
          precioAsignado: true,
          distanciaKm: true,
          origenDetallado: true,
          destinoDetallado: true,
        },
      });
      const precioEstimadoReserva =
        typeof reserva.precioEstimado === 'number' && reserva.precioEstimado > 0
          ? reserva.precioEstimado
          : cotizacionVinculada?.precioAsignado && cotizacionVinculada.precioAsignado > 0
          ? cotizacionVinculada.precioAsignado
          : 0;
      const distKmViaje = cotizacionVinculada?.distanciaKm ?? 0;

      const viajesCreados = await prisma.$transaction(
        Array.from({ length: cantidadVehiculos }, (_, idx) => {
          const vehiculoNumero = idx + 1;
          const esPreasignado = vehiculoNumero === 1 && Boolean(choferAsignadoId);
          return prisma.viaje.create({
            data: {
              origen: reserva.origen,
              destino: reserva.destino,
              precio: precioEstimadoReserva,
              fecha: new Date(ocurrenciaMs),
              estado: 'PENDIENTE',
              prioridad: 'ALTA',
              clienteNombre: reserva.clienteNombre,
              clienteTelefono: reserva.clienteTelefono,
              clienteEmail: reserva.clienteEmail || null,
              clienteId: reserva.clienteId || null,
              choferId: vehiculoNumero === 1 ? choferAsignadoId : null,
              vehiculoId: vehiculoNumero === 1 ? vehiculoAsignadoId : null,
              remiseriaId: reserva.remiseriaId,
              preferenciaSexoChofer: reserva.preferenciaSexoChofer || 'INDISTINTO',
              conMascota: Boolean(reserva.conMascota),
              conSillaRuedas: Boolean(reserva.conSillaRuedas),
              conBaul: Boolean(reserva.conBaul),
              cantidadPasajeros,
              cantidadVehiculos,
              vehiculoNumero,
              grupoViajeId,
              observaciones: observacionesFinal,
              distanciaKmConPasajero: distKmViaje,
              origenDetallado: cotizacionVinculada?.origenDetallado || null,
              destinoDetallado: cotizacionVinculada?.destinoDetallado || null,
              asignadoPorRol: esPreasignado ? 'SISTEMA' : null,
            },
            include: {
              cliente: { omit: { fotoUrl: true } },
              chofer: { omit: { fotoUrl: true } },
              vehiculo: true,
            },
          });
        })
      );

      const nuevoViaje = viajesCreados[0];

      reservasDisparadas.add(claveDisparo);

      if (reserva.tipo === 'UNICA') {
        await prisma.reserva.update({
          where: { id: reserva.id },
          data: { estado: 'COMPLETADA' },
        });
      }

      console.log(
        `📅 [Reserva Automática] ${cantidadVehiculos} viaje(s) generado(s) (#${nuevoViaje.id}) para ${reserva.clienteNombre} (${cantidadPasajeros} pas., ${candidato.ymd} ${reserva.horaInicio} hs)`
      );

      // 4b. Recordatorio al pasajero: su reserva ya está en marcha
      if (reserva.clienteId) {
        pushNotificationService
          .enviarACliente(reserva.clienteId, {
            title: '📅 Tu reserva está en marcha',
            body: `Estamos asignando tu remís de las ${reserva.horaInicio} hs. Te avisamos cuando el chofer esté en camino.`,
            url: '/cliente/app',
            tag: `reserva-${reserva.id}`,
            requireInteraction: false,
          })
          .catch(() => {});
      }

      // 4c. Notificación push al chofer preasignado (suena aunque esté desconectado o con la app cerrada)
      if (choferAsignadoId && nuevoViaje) {
        pushNotificationService
          .enviarAChofer(choferAsignadoId, {
            title: `📅 Reserva de las ${reserva.horaInicio} hs`,
            body: `${reserva.clienteNombre || 'Pasajero'} · ${reserva.origen} → ${reserva.destino}`,
            url: '/chofer/app',
            tag: `reserva-chofer-${reserva.id}`,
            requireInteraction: true,
            data: {
              tipo: 'RESERVA_CHOFER',
              viajeId: nuevoViaje.id,
              reservaId: reserva.id,
            },
          })
          .catch(() => {});
      }

      // 5. Notificar en tiempo real a la central y a los choferes conectados
      if (io) {
        for (const vCreado of viajesCreados) {
          io.to(reserva.remiseriaId).emit('nuevo_viaje_recibido', vCreado);
        }
        if (choferAsignadoId && nuevoViaje) {
          io.to(reserva.remiseriaId).emit('viaje_asignado', {
            choferId: choferAsignadoId,
            asignadoPorRol: 'SISTEMA',
            viaje: nuevoViaje,
          });
        }

        // 6. Si no tiene chofer preasignado, verificar si hay móviles libres ahora mismo.
        // Si no hay ningún vehículo disponible, emitir alerta prioritaria al coordinador.
        if (!choferAsignadoId) {
          const [choferesOnline, viajesActivos] = await Promise.all([
            prisma.chofer.findMany({
              where: {
                remiseriaId: reserva.remiseriaId,
                estado: 'ACTIVO',
                isOnline: true,
              },
              select: { id: true, sexo: true, aceptaMascotas: true, aceptaSillaRuedas: true, aceptaBaul: true, observaciones: true },
            }),
            prisma.viaje.findMany({
              where: {
                remiseriaId: reserva.remiseriaId,
                choferId: { not: null },
                OR: [
                  { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
                  { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } },
                ],
              },
              select: { choferId: true },
            }),
          ]);

          const ocupadosSet = new Set(viajesActivos.map((v) => v.choferId).filter(Boolean));
          const prefSexoReserva = (reserva.preferenciaSexoChofer || 'INDISTINTO').toUpperCase();
          const libres = choferesOnline.filter((c) => {
            if (ocupadosSet.has(c.id)) return false;
            if (prefSexoReserva !== 'INDISTINTO' && (c.sexo || 'MASCULINO').toUpperCase() !== prefSexoReserva) {
              return false;
            }
            if (reserva.conMascota && !c.aceptaMascotas) return false;
            if (reserva.conSillaRuedas && !c.aceptaSillaRuedas) return false;
            if (reserva.conBaul && !c.aceptaBaul) return false;
            if (c.observaciones && c.observaciones.startsWith('{')) {
              try {
                if (JSON.parse(c.observaciones).enPausa === true) return false;
              } catch {}
            }
            return true;
          });

          if (libres.length === 0) {
            console.log(
              `⚠️ [Reserva Automática] Sin móviles libres para viaje #${nuevoViaje.id} (${reserva.clienteNombre}, ${reserva.horaInicio} hs)`
            );
            io.to(reserva.remiseriaId).emit('reserva_sin_moviles_disponibles', {
              viajeId: nuevoViaje.id,
              reservaId: reserva.id,
              horaInicio: reserva.horaInicio,
              clienteNombre: reserva.clienteNombre,
              clienteTelefono: reserva.clienteTelefono,
              origen: reserva.origen,
              destino: reserva.destino,
              choferesOnline: choferesOnline.length,
              choferesEnViaje: ocupadosSet.size,
              mensaje: `Reserva de ${reserva.clienteNombre} (${reserva.horaInicio} hs) sin móviles disponibles en este momento.`,
            });
          }
        }
      }
    }
  }

  // Limpieza simple del set en memoria para no crecer indefinidamente
  if (reservasDisparadas.size > 500) {
    reservasDisparadas.clear();
  }
  if (recordatoriosClienteEnviados.size > 500) {
    recordatoriosClienteEnviados.clear();
  }
}

/**
 * Inicia el monitor periódico (cada 60 segundos) que dispara reservas programadas automáticamente.
 */
export function iniciarServicioReservasAutomaticas() {
  console.log(
    `📅 Servicio de disparo automático de reservas iniciado (${ANTICIPACION_MINUTOS} min de anticipación).`
  );

  // Primera pasada a los 5 segundos de iniciar el servidor
  setTimeout(() => {
    procesarReservasProgramadas().catch((err) =>
      console.error('Error en revisión inicial de reservas automáticas:', err)
    );
  }, 5000);

  // Revisión continua cada 60 segundos
  setInterval(() => {
    procesarReservasProgramadas().catch((err) =>
      console.error('Error en el servicio de reservas automáticas:', err)
    );
  }, 60 * 1000);
}
