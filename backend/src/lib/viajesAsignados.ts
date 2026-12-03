// Reglas compartidas para viajes programados y viajes asignados por la central (dueño / coordinador).
//
// - Un viaje ACEPTADO "ocupa" al chofer (pasa a ser su viaje actual) recién desde
//   ACTIVACION_PROGRAMADO_MIN minutos antes de su horario. Antes de eso el chofer puede seguir
//   tomando viajes normales y ve el programado en su lista de "Viajes asignados".
// - Un viaje PENDIENTE sin chofer y con horario lejano no entra al despacho automático hasta esa
//   misma ventana.
// - Un viaje asignado por la central (ofertaDirectaEn != null) y todavía sin respuesta queda en
//   cola: no bloquea al chofer, se le recuerda hasta que acepte o rechace y, si no responde, se le
//   avisa al dueño para que lo reasigne (ver services/ofertasDirectasService.ts).
//
// Archivo sin dependencias de sockets ni servicios: lo usan controladores, sockets y servicios.

/** Minutos antes del horario en que un viaje programado pasa a ser el viaje actual del chofer. */
export const ACTIVACION_PROGRAMADO_MIN = 30;

/** Sin respuesta del chofer: avisar al dueño a los N minutos (viaje para ahora). */
export const AVISO_DUENIO_INMEDIATO_MIN = 3;
/** Sin respuesta del chofer en un viaje programado: avisar al dueño a los N minutos... */
export const AVISO_DUENIO_PROGRAMADO_MIN = 30;
/** ...o cuando falten N minutos para el viaje (lo que ocurra primero). */
export const AVISO_DUENIO_PROGRAMADO_ANTES_MIN = 60;

/** Cada cuánto se le recuerda al chofer un viaje asignado sin respuesta. */
export const RECORDATORIO_INMEDIATO_MS = 60 * 1000;
export const RECORDATORIO_PROGRAMADO_MS = 15 * 60 * 1000;
/** No se le sigue recordando un viaje cuyo horario ya pasó hace más de esto (quedó viejo). */
export const RECORDATORIO_MAX_ATRASO_MS = 2 * 60 * 60 * 1000;

/** Límite de horario: los viajes con fecha hasta acá ya son "para ahora". */
export function limiteViajeVigente(ahoraMs: number = Date.now()): Date {
  return new Date(ahoraMs + ACTIVACION_PROGRAMADO_MIN * 60 * 1000);
}

/** ¿El viaje es programado (su horario todavía está fuera de la ventana de activación)? */
export function esViajeProgramado(fecha: Date | string | null | undefined, ahoraMs: number = Date.now()): boolean {
  if (!fecha) return false;
  const t = new Date(fecha).getTime();
  if (isNaN(t)) return false;
  return t > limiteViajeVigente(ahoraMs).getTime();
}

/** Hora corta en Argentina para mensajes ("mié 03/12 18:30"). */
export function formatearFechaHoraArgentina(fecha: Date | string): string {
  const d = new Date(fecha);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
