// Cola de viajes asignados por la central (dueño / coordinador) a un chofer.
//
// Mientras el chofer no acepta ni rechaza:
//  - se le recuerda (push + alerta en la app) cada minuto si el viaje es para ahora, o cada 15 min
//    si es programado;
//  - si no responde, se le avisa al dueño (panel + push) para que lo reasigne:
//      * viaje para ahora: a los 3 minutos;
//      * programado: a los 30 minutos o cuando falte 1 hora para el viaje (lo que ocurra primero).
// Además, cuando un programado ya aceptado entra en su ventana (30 min antes), se le avisa al chofer.
// Los tiempos están en lib/viajesAsignados.ts.

import { prisma } from '../lib/prisma';
import { getIO } from '../lib/socket';
import { pushNotificationService } from './pushNotificationService';
import {
  AVISO_DUENIO_INMEDIATO_MIN,
  AVISO_DUENIO_PROGRAMADO_ANTES_MIN,
  AVISO_DUENIO_PROGRAMADO_MIN,
  RECORDATORIO_INMEDIATO_MS,
  RECORDATORIO_MAX_ATRASO_MS,
  RECORDATORIO_PROGRAMADO_MS,
  esViajeProgramado,
  formatearFechaHoraArgentina,
  limiteViajeVigente,
} from '../lib/viajesAsignados';

const CICLO_MS = 30 * 1000;
const MAX_POR_CICLO = 200;

const MIN_MS = 60 * 1000;

interface ChoferResumen {
  id: string;
  nombre: string;
  apellido: string;
  numeroChofer: string | null;
}

interface ViajeResumen {
  id: string;
  fecha: Date;
  origen: string;
  destino: string;
  remiseriaId: string;
  asignadoPorRol: string | null;
  artEmpresaId?: string | null;
}

function nombreChofer(c: ChoferResumen): string {
  const movil = c.numeroChofer ? `Móvil #${c.numeroChofer} ` : '';
  return `${movil}${`${c.nombre} ${c.apellido}`.trim()}`.trim();
}

function recortar(texto: string, max = 60): string {
  const t = (texto || '').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

async function usuariosDuenioDeRemiseria(remiseriaId: string): Promise<string[]> {
  const filas = await prisma.remiseriaDuenio.findMany({
    where: { remiseriaId },
    select: { duenio: { select: { userId: true } } },
  });
  return filas.map((f) => f.duenio?.userId).filter((id): id is string => Boolean(id));
}

/** Aviso a la central: alerta en el panel del coordinador/dueño (socket) + push al celular del dueño. */
async function avisarCentral(
  remiseriaId: string,
  evento: 'oferta_directa_sin_respuesta' | 'oferta_directa_rechazada' | 'oferta_directa_aceptada',
  payload: Record<string, unknown>,
  push: { title: string; body: string; tag: string }
) {
  try {
    getIO()?.to(remiseriaId).emit(evento, payload);
  } catch {
    // sin sockets (por ejemplo en tests): sigue con el push
  }
  try {
    const usuarios = await usuariosDuenioDeRemiseria(remiseriaId);
    await Promise.all(
      usuarios.map((userId) =>
        pushNotificationService
          .enviarAUsuario(userId, {
            ...push,
            url: '/coordinador/dashboard',
            requireInteraction: true,
            data: payload,
          })
          .catch(() => {})
      )
    );
  } catch (err) {
    console.warn('No se pudo enviar el push al dueño:', err);
  }
}

/** El chofer rechazó un viaje que le asignó la central: avisar al dueño para que lo reasigne. */
export async function avisarRechazoOfertaDirecta(viaje: ViajeResumen, chofer: ChoferResumen) {
  const programado = esViajeProgramado(viaje.fecha);
  const esArt = Boolean(viaje.artEmpresaId);
  const cuando = formatearFechaHoraArgentina(viaje.fecha);
  const etiquetaTipo = esArt ? 'de ART ' : '';
  await avisarCentral(
    viaje.remiseriaId,
    'oferta_directa_rechazada',
    {
      viajeId: viaje.id,
      choferId: chofer.id,
      choferNombre: nombreChofer(chofer),
      fecha: viaje.fecha.toISOString(),
      fechaTexto: cuando,
      origen: viaje.origen,
      destino: viaje.destino,
      esProgramado: programado,
      esArt,
      mensaje: `${nombreChofer(chofer)} rechazó el viaje ${etiquetaTipo}${programado ? `del ${cuando} hs` : 'para ahora'} (${recortar(viaje.origen)}). Reasignalo a otro chofer.`,
    },
    {
      title: esArt ? '❌ Viaje ART rechazado por el chofer' : '❌ Viaje rechazado por el chofer',
      body: `${nombreChofer(chofer)} rechazó el viaje ${etiquetaTipo}${programado ? `del ${cuando} hs` : 'para ahora'} desde ${recortar(viaje.origen)}. Reasignalo.`,
      tag: `oferta-rechazada-${viaje.id}`,
    }
  );
}

/** El chofer aceptó un viaje asignado por la central (normal o ART): avisar al dueño. */
export async function avisarAceptacionOfertaDirecta(viaje: ViajeResumen, chofer: ChoferResumen) {
  const programado = esViajeProgramado(viaje.fecha);
  const esArt = Boolean(viaje.artEmpresaId);
  const cuando = formatearFechaHoraArgentina(viaje.fecha);
  const etiquetaTipo = esArt ? 'de ART ' : '';
  await avisarCentral(
    viaje.remiseriaId,
    'oferta_directa_aceptada',
    {
      viajeId: viaje.id,
      choferId: chofer.id,
      choferNombre: nombreChofer(chofer),
      fecha: viaje.fecha.toISOString(),
      fechaTexto: cuando,
      origen: viaje.origen,
      destino: viaje.destino,
      esProgramado: programado,
      esArt,
      mensaje: `${nombreChofer(chofer)} aceptó el viaje ${etiquetaTipo}${programado ? `del ${cuando} hs` : 'para ahora'} (${recortar(viaje.origen)}).`,
    },
    {
      title: esArt ? '✅ Viaje ART aceptado por el chofer' : '✅ Viaje aceptado por el chofer',
      body: `${nombreChofer(chofer)} aceptó el viaje ${etiquetaTipo}${programado ? `del ${cuando} hs` : 'para ahora'} desde ${recortar(viaje.origen)}.`,
      tag: `oferta-aceptada-${viaje.id}`,
    }
  );
}

async function recordarAlChofer(viaje: ViajeResumen, choferId: string, programado: boolean) {
  const cuando = formatearFechaHoraArgentina(viaje.fecha);
  const esDuenio = viaje.asignadoPorRol === 'DUENIO';
  try {
    getIO()?.to(viaje.remiseriaId).emit('oferta_directa_recordatorio', {
      choferId,
      viajeId: viaje.id,
      esProgramado: programado,
    });
  } catch {
    // ignore
  }
  await pushNotificationService
    .enviarAChofer(choferId, {
      title: programado
        ? `📅 Viaje programado ${esDuenio ? 'del Dueño ' : ''}sin responder`
        : `${esDuenio ? '👑' : '🎯'} Viaje asignado: respondé ahora`,
      body: programado
        ? `${cuando} hs. Aceptalo o rechazalo en la app.`
        : 'Tocá para aceptar o rechazar.',
      url: '/chofer/app',
      tag: `oferta-directa-${viaje.id}`,
      requireInteraction: true,
      data: { viajeId: viaje.id },
    })
    .catch(() => {});
}

let revisando = false;

/** Un ciclo: recordatorios al chofer, avisos al dueño y avisos de "ya es hora" de los programados. */
export async function revisarOfertasDirectas() {
  if (revisando) return;
  revisando = true;
  try {
    const ahora = Date.now();

    // 1) Asignaciones de la central esperando respuesta del chofer
    const pendientes = await prisma.viaje.findMany({
      where: { estado: 'PENDIENTE', ofertaDirectaEn: { not: null }, choferId: { not: null } },
      select: {
        id: true,
        fecha: true,
        origen: true,
        destino: true,
        remiseriaId: true,
        asignadoPorRol: true,
        choferId: true,
        ofertaDirectaEn: true,
        ofertaRecordatorioEn: true,
        ofertaAvisoDuenioEn: true,
        chofer: { select: { id: true, nombre: true, apellido: true, numeroChofer: true } },
      },
      orderBy: { ofertaDirectaEn: 'asc' },
      take: MAX_POR_CICLO,
    });

    for (const v of pendientes) {
      if (!v.chofer || !v.choferId || !v.ofertaDirectaEn) continue;
      const programado = esViajeProgramado(v.fecha, ahora);
      const asignadoHaceMs = ahora - v.ofertaDirectaEn.getTime();

      // Recordatorio al chofer (mientras el viaje no haya quedado viejo)
      const viajeViejo = ahora - v.fecha.getTime() > RECORDATORIO_MAX_ATRASO_MS;
      const ultimoRecordatorio = (v.ofertaRecordatorioEn ?? v.ofertaDirectaEn).getTime();
      const intervalo = programado ? RECORDATORIO_PROGRAMADO_MS : RECORDATORIO_INMEDIATO_MS;
      if (!viajeViejo && ahora - ultimoRecordatorio >= intervalo) {
        const marcado = await prisma.viaje.updateMany({
          where: { id: v.id, estado: 'PENDIENTE', choferId: v.choferId, ofertaRecordatorioEn: v.ofertaRecordatorioEn },
          data: { ofertaRecordatorioEn: new Date(ahora) },
        });
        if (marcado.count > 0) await recordarAlChofer(v, v.choferId, programado);
      }

      // Aviso al dueño (una sola vez por asignación)
      if (!v.ofertaAvisoDuenioEn) {
        const faltaMs = v.fecha.getTime() - ahora;
        const corresponde = programado
          ? asignadoHaceMs >= AVISO_DUENIO_PROGRAMADO_MIN * MIN_MS ||
            faltaMs <= AVISO_DUENIO_PROGRAMADO_ANTES_MIN * MIN_MS
          : asignadoHaceMs >= AVISO_DUENIO_INMEDIATO_MIN * MIN_MS;
        if (corresponde) {
          const marcado = await prisma.viaje.updateMany({
            where: { id: v.id, estado: 'PENDIENTE', choferId: v.choferId, ofertaAvisoDuenioEn: null },
            data: { ofertaAvisoDuenioEn: new Date(ahora) },
          });
          if (marcado.count > 0) {
            const cuando = formatearFechaHoraArgentina(v.fecha);
            const minutos = Math.max(1, Math.round(asignadoHaceMs / MIN_MS));
            const quien = nombreChofer(v.chofer);
            await avisarCentral(
              v.remiseriaId,
              'oferta_directa_sin_respuesta',
              {
                viajeId: v.id,
                choferId: v.choferId,
                choferNombre: quien,
                fecha: v.fecha.toISOString(),
                fechaTexto: cuando,
                origen: v.origen,
                destino: v.destino,
                esProgramado: programado,
                minutosSinRespuesta: minutos,
                mensaje: `${quien} no respondió el viaje ${programado ? `del ${cuando} hs` : 'para ahora'} (${recortar(v.origen)}) hace ${minutos} min. Reasignalo a otro chofer.`,
              },
              {
                title: '⏰ Chofer sin responder un viaje',
                body: `${quien} no aceptó ni rechazó el viaje ${programado ? `del ${cuando} hs` : 'para ahora'} desde ${recortar(v.origen)}. Reasignalo.`,
                tag: `oferta-sin-respuesta-${v.id}`,
              }
            );
          }
        }
      }
    }

    // 2) Programados ya aceptados que entran en su ventana: avisar al chofer que es hora
    const porActivarse = await prisma.viaje.findMany({
      where: {
        estado: 'ACEPTADO',
        artEmpresaId: null,
        ofertaDirectaEn: { not: null },
        ofertaRecordatorioEn: null,
        choferId: { not: null },
        fecha: { lte: limiteViajeVigente(ahora), gte: new Date(ahora - RECORDATORIO_MAX_ATRASO_MS) },
      },
      select: { id: true, fecha: true, origen: true, destino: true, remiseriaId: true, choferId: true },
      take: MAX_POR_CICLO,
    });
    for (const v of porActivarse) {
      if (!v.choferId) continue;
      const marcado = await prisma.viaje.updateMany({
        where: { id: v.id, ofertaRecordatorioEn: null },
        data: { ofertaRecordatorioEn: new Date(ahora) },
      });
      if (marcado.count === 0) continue;
      try {
        getIO()?.to(v.remiseriaId).emit('oferta_directa_recordatorio', {
          choferId: v.choferId,
          viajeId: v.id,
          esActivacion: true,
        });
      } catch {
        // ignore
      }
      await pushNotificationService
        .enviarAChofer(v.choferId, {
          title: '🚕 Es hora de tu viaje programado',
          body: `${formatearFechaHoraArgentina(v.fecha)} hs · ${recortar(v.origen)}. Ya figura como tu viaje actual.`,
          url: '/chofer/app',
          tag: `programado-activo-${v.id}`,
          requireInteraction: true,
          data: { viajeId: v.id },
        })
        .catch(() => {});
    }
  } catch (err) {
    console.error('Error revisando viajes asignados sin respuesta:', err);
  } finally {
    revisando = false;
  }
}

export function iniciarServicioOfertasDirectas() {
  console.log('📌 Cola de viajes asignados por la central iniciada (recordatorios y avisos al dueño cada 30 s).');
  setInterval(() => {
    revisarOfertasDirectas().catch(() => {});
  }, CICLO_MS);
}
