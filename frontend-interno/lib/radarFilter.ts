export interface RadarFiltrable {
  id: string;
  nombre: string;
  ruta?: string | null;
  latitud: number;
  longitud: number;
  velocidadMaxima?: number | null;
  sentido?: string | null;
  wayIds?: string[];
  headings?: number[];
  highwayType?: string | null;
}

export const RADAR_FILTER_CONFIG = {
  RADIO_ALERTA_M: 600,
  RADIO_SALIDA_M: 720,
  MAX_DIFF_RUMBO_DEG: 45,
  CONO_ADELANTE_DEG: 25,
  DISTANCIA_GUARDA_PROXIMIDAD_M: 35,
  VEL_MINIMA_HEADING_KMH: 8,
  VEL_AUTOPISTA_KMH: 75,
  MAXSPEED_CALLE_BAJA: 40,
  VENTANA_VELOCIDAD_SIZE: 3,
  VENTANA_VELOCIDAD_MAX_AGE_MS: 12000,
  FALLBACK_MIN_DELTA_M: 15,
};

const HIGHWAYS_INCOMPATIBLES_AUTOPISTA = new Set([
  'residential',
  'living_street',
  'service',
  'unclassified',
]);

export function distanciaMetros(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function calcularBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

export function diferenciaAngular(a: number, b: number): number {
  const normA = ((a % 360) + 360) % 360;
  const normB = ((b % 360) + 360) % 360;
  const diff = Math.abs(normA - normB);
  return Math.min(diff, 360 - diff);
}

export function parsearHeadingValido(heading?: number | null): number | null {
  if (typeof heading !== 'number' || !Number.isFinite(heading) || heading < 0 || heading > 360) {
    return null;
  }
  return heading % 360;
}

export function convertirMsAKmh(speedMs?: number | null): number | null {
  if (typeof speedMs !== 'number' || !Number.isFinite(speedMs) || speedMs < 0) {
    return null;
  }
  const kmh = speedMs * 3.6;
  return kmh <= 250 ? kmh : null;
}

export interface SpeedSample {
  kmh: number;
  timeMs: number;
}

export function actualizarVentanaVelocidad(
  ventanaActual: SpeedSample[],
  nuevaVelocidadKmh: number | null,
  ahoraMs = Date.now(),
  maxSize = RADAR_FILTER_CONFIG.VENTANA_VELOCIDAD_SIZE,
  maxAgeMs = RADAR_FILTER_CONFIG.VENTANA_VELOCIDAD_MAX_AGE_MS
): { ventana: SpeedSample[]; promedioKmh: number | null } {
  const vigentes = ventanaActual.filter((s) => ahoraMs - s.timeMs <= maxAgeMs);

  if (nuevaVelocidadKmh === null || !Number.isFinite(nuevaVelocidadKmh) || nuevaVelocidadKmh < 0) {
    const prom =
      vigentes.length > 0
        ? vigentes.reduce((acc, s) => acc + s.kmh, 0) / vigentes.length
        : null;
    return { ventana: vigentes, promedioKmh: prom };
  }
  const siguiente = [...vigentes, { kmh: nuevaVelocidadKmh, timeMs: ahoraMs }].slice(-maxSize);
  const promedioKmh = siguiente.reduce((acc, s) => acc + s.kmh, 0) / siguiente.length;
  return { ventana: siguiente, promedioKmh };
}

export interface EvaluarRadarParams {
  radar: RadarFiltrable;
  autoLat: number;
  autoLon: number;
  autoHeading: number | null;
  autoVelocidadKmh: number | null;
  velocidadSostenidaKmh: number | null;
  radioSalidaM?: number;
}

export interface EvaluarRadarResult {
  pasa: boolean;
  distanciaM: number;
  motivoDescarte?: 'FUERA_RADIO' | 'RUMBO_CONTRARIO' | 'FUERA_CONO' | 'AUTOPISTA_CALLE_BAJA';
}

export function evaluarRadarEnVivo({
  radar,
  autoLat,
  autoLon,
  autoHeading,
  autoVelocidadKmh,
  velocidadSostenidaKmh,
  radioSalidaM = RADAR_FILTER_CONFIG.RADIO_SALIDA_M,
}: EvaluarRadarParams): EvaluarRadarResult {
  const distanciaM = distanciaMetros(autoLat, autoLon, radar.latitud, radar.longitud);
  if (distanciaM > radioSalidaM) {
    return { pasa: false, distanciaM, motivoDescarte: 'FUERA_RADIO' };
  }

  const velParaHeading = autoVelocidadKmh ?? velocidadSostenidaKmh;
  const headingConfiable =
    autoHeading !== null &&
    (velParaHeading === null || velParaHeading >= RADAR_FILTER_CONFIG.VEL_MINIMA_HEADING_KMH);

  // 1. Diferencia de rumbo (<= 45°). Si radar.headings es vacío o no existe, no descartar por rumbo.
  if (headingConfiable && Array.isArray(radar.headings) && radar.headings.length > 0) {
    const coincideAlgunSentido = radar.headings.some(
      (h) => diferenciaAngular(autoHeading!, h) <= RADAR_FILTER_CONFIG.MAX_DIFF_RUMBO_DEG
    );
    if (!coincideAlgunSentido) {
      return { pasa: false, distanciaM, motivoDescarte: 'RUMBO_CONTRARIO' };
    }
  }

  // 2. Cono hacia adelante (±25°), con guarda de proximidad (< 35m) para evitar descartes por error lateral en curva
  if (headingConfiable && distanciaM >= RADAR_FILTER_CONFIG.DISTANCIA_GUARDA_PROXIMIDAD_M) {
    const azimutHaciaRadar = calcularBearing(autoLat, autoLon, radar.latitud, radar.longitud);
    if (diferenciaAngular(autoHeading!, azimutHaciaRadar) > RADAR_FILTER_CONFIG.CONO_ADELANTE_DEG) {
      return { pasa: false, distanciaM, motivoDescarte: 'FUERA_CONO' };
    }
  }

  // 3. Heurística de autopista vs calle inferior (velocidad sostenida >= 75 km/h)
  const velSostenida = velocidadSostenidaKmh ?? autoVelocidadKmh;
  if (velSostenida !== null && velSostenida >= RADAR_FILTER_CONFIG.VEL_AUTOPISTA_KMH) {
    const esMaxspeedBajo =
      typeof radar.velocidadMaxima === 'number' &&
      radar.velocidadMaxima <= RADAR_FILTER_CONFIG.MAXSPEED_CALLE_BAJA;
    const esViaIncompatible =
      Boolean(radar.highwayType) && HIGHWAYS_INCOMPATIBLES_AUTOPISTA.has(radar.highwayType!);

    if (esMaxspeedBajo || esViaIncompatible) {
      return { pasa: false, distanciaM, motivoDescarte: 'AUTOPISTA_CALLE_BAJA' };
    }
  }

  return { pasa: true, distanciaM };
}
