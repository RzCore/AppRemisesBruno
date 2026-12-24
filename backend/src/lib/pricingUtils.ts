// Utilidades compartidas de tarificación para traslados desde base (origen fuera del radio urbano)
import { calcularRutaAsfaltada } from './routingUtils';

export const DEFAULT_BASE_LAT = -34.8957; // Chivilcoy centro
export const DEFAULT_BASE_LON = -60.0189;
export const RADIO_URBANO_BASE_KM = 12; // Radio urbano de la base (coincide con isEnChivilcoy)
export const UMBRAL_KM_RUTA = 20; // A partir de 20 km aplica tarifa Km en Ruta (sin bajada de bandera)
export const UMBRAL_LARGA_DISTANCIA_KM = 20; // A partir de 20 km requiere cotización manual del coordinador (R5) y comisión 15%
export const DEFAULT_VALOR_KM_RUTA = 900;
export const DEFAULT_ANILLO2_RADIO_KM = 2.5;
export const DEFAULT_ANILLO2_RECARGO_PCT = 30;
export const DEFAULT_ANILLO3_RADIO_KM = 5.0;
export const DEFAULT_ANILLO3_RECARGO_PCT = 85;

/**
 * Calcula el precio mínimo según el anillo de distancia desde la base al origen.
 * Se expresa como porcentaje sobre `bajadaBandera` para que al subir la tarifa base
 * los mínimos por zona se actualicen automáticamente.
 * Solo aplica dentro del radio urbano (<= 12 km); fuera de 12 km aplica `calcularAjusteOrigenRemoto`.
 */
export function calcularMinimoPorAnillo(params: {
  latOrigen?: number;
  lonOrigen?: number;
  baseLat?: number | null;
  baseLon?: number | null;
  bajadaBandera: number;
  anillo2RadioKm?: number | null;
  anillo2RecargoPorcentaje?: number | null;
  anillo3RadioKm?: number | null;
  anillo3RecargoPorcentaje?: number | null;
  esTarifaPersonalizada?: boolean;
}): { anillo: 1 | 2 | 3; precioMinimo: number; distBaseAOrigenKm: number } {
  const {
    latOrigen,
    lonOrigen,
    bajadaBandera,
    esTarifaPersonalizada = false,
  } = params;

  if (
    esTarifaPersonalizada ||
    typeof latOrigen !== 'number' ||
    typeof lonOrigen !== 'number' ||
    isNaN(latOrigen) ||
    isNaN(lonOrigen)
  ) {
    return { anillo: 1, precioMinimo: bajadaBandera, distBaseAOrigenKm: 0 };
  }

  const baseLat =
    typeof params.baseLat === 'number' && !isNaN(params.baseLat)
      ? params.baseLat
      : DEFAULT_BASE_LAT;
  const baseLon =
    typeof params.baseLon === 'number' && !isNaN(params.baseLon)
      ? params.baseLon
      : DEFAULT_BASE_LON;

  const distBaseAOrigenKm =
    Math.round(calcularDistanciaHaversineKm(baseLat, baseLon, latOrigen, lonOrigen) * 10) / 10;

  if (distBaseAOrigenKm > RADIO_URBANO_BASE_KM) {
    return { anillo: 1, precioMinimo: bajadaBandera, distBaseAOrigenKm };
  }

  const r2 =
    typeof params.anillo2RadioKm === 'number' && params.anillo2RadioKm > 0
      ? params.anillo2RadioKm
      : DEFAULT_ANILLO2_RADIO_KM;
  const pct2 =
    typeof params.anillo2RecargoPorcentaje === 'number' && params.anillo2RecargoPorcentaje >= 0
      ? params.anillo2RecargoPorcentaje
      : DEFAULT_ANILLO2_RECARGO_PCT;

  const r3 =
    typeof params.anillo3RadioKm === 'number' && params.anillo3RadioKm > 0
      ? params.anillo3RadioKm
      : DEFAULT_ANILLO3_RADIO_KM;
  const pct3 =
    typeof params.anillo3RecargoPorcentaje === 'number' && params.anillo3RecargoPorcentaje >= 0
      ? params.anillo3RecargoPorcentaje
      : DEFAULT_ANILLO3_RECARGO_PCT;

  if (distBaseAOrigenKm >= r3 && pct3 > 0) {
    return {
      anillo: 3,
      precioMinimo: redondearPrecioMultiplo500(bajadaBandera * (1 + pct3 / 100)),
      distBaseAOrigenKm,
    };
  }

  if (distBaseAOrigenKm >= r2 && pct2 > 0) {
    return {
      anillo: 2,
      precioMinimo: redondearPrecioMultiplo500(bajadaBandera * (1 + pct2 / 100)),
      distBaseAOrigenKm,
    };
  }

  return { anillo: 1, precioMinimo: bajadaBandera, distBaseAOrigenKm };
}

/**
 * Calcula el precio de un viaje normal aplicando la tabla por cuadras de Remisería Bruno:
 * - Si es tarifa personalizada (ej. cliente CC con contrato): bajadaBandera + (km - 1) * valorKm (redondeado a $100)
 * - >= 20 km (ruta / larga distancia): km * valorKmRuta (redondeado a $500)
 * - <= 100 cuadras (<= 10 km, redondeando cuadras hacia arriba):
 *   - 1 a 10 cuadras: bajadaBandera ($3.500)
 *   - 11 a 15 cuadras: bajadaBandera + $500 ($4.000)
 *   - 16 a 20 cuadras: bajadaBandera + $1.500 ($5.000)
 *   - 21 a 100 cuadras: +$500 cada 5 cuadras (hasta $13.000 en 96-100 cuadras)
 * - > 100 cuadras (> 10 km y < 20 km): (cuadras / 10) * valorKm ($1.300/km), redondeado a $500
 */
export function calcularPrecioTarifaNormal(params: {
  distanciaFacturableKm: number;
  bajadaBandera: number;
  valorKm: number;
  valorKmRuta?: number | null;
  esTarifaPersonalizada?: boolean;
}): { precio: number; esTarifaRuta: boolean; valorKmAplicado: number } {
  const {
    distanciaFacturableKm,
    bajadaBandera,
    valorKm,
    valorKmRuta,
    esTarifaPersonalizada = false,
  } = params;

  if (esTarifaPersonalizada) {
    let precio = bajadaBandera;
    if (distanciaFacturableKm > 1) {
      precio += (distanciaFacturableKm - 1) * valorKm;
    }
    return {
      precio: redondearPrecioMultiplo100(precio),
      esTarifaRuta: false,
      valorKmAplicado: valorKm,
    };
  }

  if (distanciaFacturableKm >= UMBRAL_KM_RUTA) {
    const kmRuta =
      typeof valorKmRuta === 'number' && valorKmRuta > 0
        ? valorKmRuta
        : Math.round(valorKm * 0.75);
    return {
      precio: redondearPrecioMultiplo500(distanciaFacturableKm * kmRuta),
      esTarifaRuta: true,
      valorKmAplicado: kmRuta,
    };
  }

  // Convertir km a cuadras (1 cuadra = 100 m), siempre redondeando al entero hacia arriba
  const cuadras = Math.max(1, Math.ceil(Number((distanciaFacturableKm * 10).toFixed(4))));

  let precio: number;
  if (cuadras <= 10) {
    precio = bajadaBandera;
  } else if (cuadras <= 15) {
    precio = bajadaBandera + 500;
  } else if (cuadras <= 20) {
    precio = bajadaBandera + 1500;
  } else if (cuadras <= 100) {
    const tramos5Desde20 = Math.ceil((cuadras - 20) / 5);
    precio = bajadaBandera + 1500 + tramos5Desde20 * 500;
  } else {
    precio = (cuadras / 10) * valorKm;
  }

  return {
    precio: redondearPrecioMultiplo500(precio),
    esTarifaRuta: false,
    valorKmAplicado: valorKm,
  };
}

/**
 * Determina si el recorrido real pasa por peajes.
 * Prioriza la detección geométrica exacta de Valhalla (`has_toll` + proximidad a cabinas reales).
 * Solo si no hubo resultado de ruteo (fallback), aplica verificación geográfica estricta
 * (sin regex sobre nombres de calles para evitar falsos positivos).
 */
export function detectarPeajesEnRecorrido(params: {
  rutaTienePeajes?: boolean;
  latOrigen?: number;
  lonOrigen?: number;
  latDestino?: number;
  lonDestino?: number;
  distanciaKm?: number;
}): boolean {
  const { rutaTienePeajes, latOrigen, lonOrigen, latDestino, lonDestino, distanciaKm = 0 } = params;
  if (distanciaKm > 0 && distanciaKm < UMBRAL_KM_RUTA) {
    return false;
  }

  // Si el ruteador real (Valhalla + cabinas reales sobre la polilínea) respondió, confiar 100% en eso
  if (typeof rutaTienePeajes === 'boolean') {
    return rutaTienePeajes;
  }

  // Fallback puramente geográfico si no hubo ruteo:
  // - Al este de Peaje Olivera (lon > -59.28) -> Luján, Acceso Oeste, CABA, Ezeiza, La Plata
  // - Al oeste de Peaje 9 de Julio (lon < -60.72) -> 9 de Julio, Carlos Casares, Pehuajó
  const puntos = [
    { lat: latOrigen, lon: lonOrigen },
    { lat: latDestino, lon: lonDestino },
  ];

  for (const pt of puntos) {
    if (typeof pt.lon === 'number' && !isNaN(pt.lon)) {
      if (pt.lon > -59.28 || pt.lon < -60.72) return true;
    }
  }

  return false;
}

/**
 * Redondea el importe al múltiplo de 100 más cercano (ej: 10450 -> 10500).
 * Usado en tarifas personalizadas / contratos.
 */
export function redondearPrecioMultiplo100(precio: number): number {
  if (!isFinite(precio) || precio <= 0) return 0;
  return Math.round(precio / 100) * 100;
}

/**
 * Redondea el importe de un viaje normal al múltiplo de 500 más cercano (incluye múltiplos de 500 y 1000).
 */
export function redondearPrecioMultiplo500(precio: number): number {
  if (!isFinite(precio) || precio <= 0) return 0;
  return Math.round(precio / 500) * 500;
}

/**
 * Normaliza y aplica/quita la etiqueta `[Con retorno]` en `observaciones` de viajes y reservas.
 */
export function aplicarEtiquetaRetorno(observaciones?: string | null, conRetorno?: boolean): string | null {
  const limpia = String(observaciones || '').replace(/\[Con retorno\]\s*/gi, '').trim();
  if (conRetorno) {
    return limpia ? `[Con retorno] ${limpia}` : '[Con retorno]';
  }
  return limpia || null;
}

/**
 * Redondea kilómetros de viajes ART:
 * - Fracción > 0.5 redondea hacia arriba (ej: 183.7 -> 184)
 * - Fracción <= 0.5 redondea hacia abajo (ej: 183.5 -> 183)
 */
export function redondearKmArt(km: number): number {
  if (!isFinite(km) || km <= 0) return 0;
  const entero = Math.floor(km);
  const decimal = Math.round((km - entero) * 1000) / 1000;
  return decimal > 0.5 ? entero + 1 : entero;
}

interface RemoteRouteCacheEntry {
  distanciaKm: number;
  timestamp: number;
}

const remoteRouteCache = new Map<string, RemoteRouteCacheEntry>();
const REMOTE_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hora

export function calcularDistanciaHaversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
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

export async function calcularDistanciaRutaKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): Promise<number> {
  const lineal = calcularDistanciaHaversineKm(lat1, lon1, lat2, lon2);
  if (lineal < 0.05) return 0;

  const key = `${lat1.toFixed(3)},${lon1.toFixed(3)}->${lat2.toFixed(3)},${lon2.toFixed(3)}`;
  const ahora = Date.now();
  const cached = remoteRouteCache.get(key);
  if (cached && ahora - cached.timestamp < REMOTE_CACHE_TTL_MS) {
    return cached.distanciaKm;
  }

  let distanciaKm: number | null = null;
  const ruta = await calcularRutaAsfaltada(
    [
      { lat: lat1, lon: lon1 },
      { lat: lat2, lon: lon2 },
    ],
    { includeGeometry: false, timeoutMs: 2200 }
  );
  if (ruta && ruta.distanciaKm > 0) {
    distanciaKm = ruta.distanciaKm;
  }

  if (distanciaKm === null) {
    // En tramos interurbanos (ruta), el factor de desvío sobre línea recta es ~1.2
    distanciaKm = Math.round(lineal * 1.2 * 10) / 10;
  }

  if (remoteRouteCache.size >= 1000) {
    const oldestKey = remoteRouteCache.keys().next().value;
    if (oldestKey) remoteRouteCache.delete(oldestKey);
  }
  remoteRouteCache.set(key, { distanciaKm, timestamp: ahora });

  return distanciaKm;
}

export interface AjusteOrigenRemotoResult {
  esOrigenRemoto: boolean;
  distanciaViajeKm: number;
  distanciaBaseAOrigenKm: number;
  distanciaDestinoABaseKm: number;
  distanciaFacturableKm: number;
  kmAproximacion: number;
}

/**
 * Ajusta la distancia facturable cuando el origen del viaje está fuera del radio urbano
 * de la agencia (ej. pasajero en Alberti pidiendo un móvil que sale desde Chivilcoy).
 *
 * Lógica comercial equivalente al cobro manual en base:
 * - Si el origen está dentro del radio urbano (<= 12 km de la base), no se aplica ningún recargo.
 * - Si el origen está fuera del radio urbano (> 12 km), el móvil recorre en total:
 *     Base -> Origen + Origen -> Destino + Destino -> Base
 *   Como el valor/km de la remisería está calibrado sobre distancia de ida (mitad del recorrido total),
 *   la distancia facturable equivalente es:
 *     max(distanciaViajeKm, (distBaseAOrigen + distanciaViajeKm + distDestinoABase) / 2)
 *
 * Ejemplos:
 * - Chivilcoy -> Chivilcoy (2 km): 2 km (sin cambio)
 * - Chivilcoy -> Alberti (30 km): 30 km (sin cambio)
 * - Alberti -> Alberti (2 km local): (30 + 2 + 30) / 2 = 31 km (viaje a Alberti + traslado local)
 * - Alberti -> Chivilcoy (30 km): (30 + 30 + 0) / 2 = 30 km (igual que Chivilcoy -> Alberti, sin cobrar doble)
 * - Alberti -> Bragado (20 km más lejos): (30 + 20 + 50) / 2 = 50 km (igual que Chivilcoy -> Bragado)
 */
export async function calcularAjusteOrigenRemoto(params: {
  distanciaViajeKm: number;
  latOrigen?: number;
  lonOrigen?: number;
  latDestino?: number;
  lonDestino?: number;
  baseLat?: number | null;
  baseLon?: number | null;
}): Promise<AjusteOrigenRemotoResult> {
  const {
    distanciaViajeKm,
    latOrigen,
    lonOrigen,
    latDestino,
    lonDestino,
  } = params;

  const baseLat = typeof params.baseLat === 'number' && !isNaN(params.baseLat) ? params.baseLat : DEFAULT_BASE_LAT;
  const baseLon = typeof params.baseLon === 'number' && !isNaN(params.baseLon) ? params.baseLon : DEFAULT_BASE_LON;

  if (
    typeof latOrigen !== 'number' ||
    typeof lonOrigen !== 'number' ||
    isNaN(latOrigen) ||
    isNaN(lonOrigen)
  ) {
    return {
      esOrigenRemoto: false,
      distanciaViajeKm,
      distanciaBaseAOrigenKm: 0,
      distanciaDestinoABaseKm: 0,
      distanciaFacturableKm: distanciaViajeKm,
      kmAproximacion: 0,
    };
  }

  const distLinealBaseAOrigen = calcularDistanciaHaversineKm(baseLat, baseLon, latOrigen, lonOrigen);
  if (distLinealBaseAOrigen <= RADIO_URBANO_BASE_KM) {
    return {
      esOrigenRemoto: false,
      distanciaViajeKm,
      distanciaBaseAOrigenKm: 0,
      distanciaDestinoABaseKm: 0,
      distanciaFacturableKm: distanciaViajeKm,
      kmAproximacion: 0,
    };
  }

  const hasDestino =
    typeof latDestino === 'number' &&
    typeof lonDestino === 'number' &&
    !isNaN(latDestino) &&
    !isNaN(lonDestino);

  const [distBaseAOrigen, distDestinoABase] = await Promise.all([
    calcularDistanciaRutaKm(baseLat, baseLon, latOrigen, lonOrigen),
    hasDestino
      ? calcularDistanciaRutaKm(latDestino!, lonDestino!, baseLat, baseLon)
      : Promise.resolve(-1),
  ]);

  const distVueltaBase = distDestinoABase >= 0 ? distDestinoABase : distBaseAOrigen;
  const distanciaEquivalenteIda =
    Math.round(((distBaseAOrigen + distanciaViajeKm + distVueltaBase) / 2) * 10) / 10;
  const distanciaFacturableKm = Math.max(distanciaViajeKm, distanciaEquivalenteIda);
  const kmAproximacion = Math.max(
    0,
    Math.round((distanciaFacturableKm - distanciaViajeKm) * 10) / 10
  );

  return {
    esOrigenRemoto: kmAproximacion > 0,
    distanciaViajeKm,
    distanciaBaseAOrigenKm: distBaseAOrigen,
    distanciaDestinoABaseKm: distVueltaBase,
    distanciaFacturableKm,
    kmAproximacion,
  };
}
