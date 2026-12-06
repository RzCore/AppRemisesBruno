/**
 * Coordenadas -> calle, altura y ciudad (GPS del pasajero y pin del mapa).
 *
 * Orden de consulta (si uno no responde, se pasa al siguiente sin que el pasajero lo note):
 *   1. Direcciones confirmadas por el GPS de los autos (tienen la altura real).
 *   2. Google Geocoding, si hay clave y no está en pausa por errores.
 *   3. OpenStreetMap Nominatim (gratuito, con espera entre consultas porque admite 1 por segundo).
 * Las respuestas se recuerdan 24 h por punto (redondeado a ~1 m), así un mismo lugar no se paga dos veces.
 */

import { hasGoogleMapsKey, registerGoogleError, registerGoogleSuccess } from './googleMapsUtils';
import { direccionConfirmadaCercana } from '../services/direccionesConfirmadasService';

export interface DireccionEstructurada {
  calle: string;
  /** Vacío si no se pudo saber con seguridad */
  altura: string;
  ciudad: string;
  fuente: 'confirmada' | 'google' | 'osm';
}

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRADAS = 5000;
const cache = new Map<string, { data: DireccionEstructurada | null; vence: number }>();
const enCurso = new Map<string, Promise<DireccionEstructurada | null>>();

const normalizar = (t: string) =>
  String(t || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function guardar(clave: string, data: DireccionEstructurada | null) {
  if (cache.size >= MAX_ENTRADAS) {
    // Map conserva el orden de inserción: se descarta la más vieja
    const primera = cache.keys().next().value;
    if (primera !== undefined) cache.delete(primera);
  }
  cache.set(clave, { data, vence: Date.now() + (data ? TTL_MS : 5 * 60 * 1000) });
}

// ---------- 2. Google ----------
async function desdeGoogle(lat: number, lon: number): Promise<DireccionEstructurada | null> {
  if (!hasGoogleMapsKey()) return null;
  try {
    const key = (process.env.GOOGLE_MAPS_API_KEY || '').trim();
    const url =
      `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lon}` +
      `&language=es&region=ar&result_type=street_address|premise|route&key=${encodeURIComponent(key)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) {
      registerGoogleError('Geocoding inverso', res.status);
      return null;
    }
    const json = (await res.json()) as any;
    if (json?.status === 'ZERO_RESULTS') {
      registerGoogleSuccess();
      return null;
    }
    if (json?.status !== 'OK' || !Array.isArray(json.results) || json.results.length === 0) {
      // Clave inválida, sin facturación o cuota agotada: cuenta como error para pausar Google un rato
      registerGoogleError('Geocoding inverso', json?.status);
      return null;
    }
    registerGoogleSuccess();

    const comp = (r: any, tipo: string) =>
      (r?.address_components || []).find((c: any) => Array.isArray(c.types) && c.types.includes(tipo))?.long_name || '';

    // El primer resultado es el más cercano. Si es una dirección con número se usa completa.
    const primero = json.results[0];
    const calle = comp(primero, 'route');
    if (!calle) return null;
    const altura = comp(primero, 'street_number');
    const ciudad = comp(primero, 'locality') || comp(primero, 'administrative_area_level_2') || 'Chivilcoy';
    return { calle, altura: /^\d{1,5}$/.test(altura) ? altura : '', ciudad, fuente: 'google' };
  } catch (err: any) {
    registerGoogleError('Geocoding inverso', err?.message || err);
    return null;
  }
}

// ---------- 3. Nominatim ----------
// Nominatim pide como máximo 1 consulta por segundo desde un mismo servidor: se encolan.
// Si la fila es muy larga (mucha gente a la vez) no se espera: se responde sin dirección
// y el pasajero puede escribirla o mover el pin.
const ESPERA_MAXIMA_MS = 5000;
let proximoTurno = 0;
async function turnoNominatim(): Promise<boolean> {
  const ahora = Date.now();
  const espera = Math.max(0, proximoTurno - ahora);
  if (espera > ESPERA_MAXIMA_MS) return false;
  proximoTurno = Math.max(ahora, proximoTurno) + 1100;
  if (espera > 0) await new Promise((r) => setTimeout(r, espera));
  return true;
}

async function reversoOsm(lat: number, lon: number, zoom: number): Promise<any | null> {
  if (!(await turnoNominatim())) return null;
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=${zoom}&addressdetails=1&accept-language=es`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'RemisesBrunoApp/1.1 (contacto@brunoremises.com.ar)' },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const calleOsm = (a: any) => a?.road || a?.pedestrian || a?.street || a?.residential || '';
const ciudadOsm = (a: any) => a?.city || a?.town || a?.village || a?.municipality || '';

/**
 * zoom 17 = calle más cercana (confiable para el nombre).
 * zoom 18 = casa más cercana (aporta la altura, pero en Chivilcoy suele ser de la calle de la vuelta:
 * solo se usa si está sobre la misma calle).
 */
async function desdeOsm(lat: number, lon: number): Promise<DireccionEstructurada | null> {
  const calleCercana = await reversoOsm(lat, lon, 17);
  const casaCercana = await reversoOsm(lat, lon, 18);
  const calle = calleOsm(calleCercana?.address) || calleOsm(casaCercana?.address);
  if (!calle) return null;
  const mismaCalle = normalizar(calleOsm(casaCercana?.address)) === normalizar(calle);
  const altura = mismaCalle ? String(casaCercana?.address?.house_number || '').trim() : '';
  return {
    calle,
    altura: /^\d{1,5}$/.test(altura) ? altura : '',
    ciudad: ciudadOsm(calleCercana?.address) || ciudadOsm(casaCercana?.address) || 'Chivilcoy',
    fuente: 'osm',
  };
}

// ---------- 1. Confirmadas ----------
async function desdeConfirmadas(lat: number, lon: number): Promise<DireccionEstructurada | null> {
  const c = await direccionConfirmadaCercana(lat, lon);
  if (!c) return null;
  const [principal, ...resto] = c.direccion.split(',');
  const m = principal.trim().match(/^(.*\S)\s+(\d{1,5})$/);
  if (!m) return null;
  return { calle: m[1], altura: m[2], ciudad: resto.join(',').trim() || 'Chivilcoy', fuente: 'confirmada' };
}

export async function direccionDesdeCoordenadas(lat: number, lon: number): Promise<DireccionEstructurada | null> {
  // Las confirmadas se consultan siempre (no van a la memoria): cambian con cada viaje
  const confirmada = await desdeConfirmadas(lat, lon);
  if (confirmada) return confirmada;

  const clave = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  const guardada = cache.get(clave);
  if (guardada && guardada.vence > Date.now()) return guardada.data;

  const pendiente = enCurso.get(clave);
  if (pendiente) return pendiente;

  const consulta = (async () => {
    const google = await desdeGoogle(lat, lon);
    // Si Google no trae la altura, se prueba OSM por si la tiene; si tampoco, queda lo de Google
    let data = google;
    if (!google || !google.altura) {
      const osm = await desdeOsm(lat, lon);
      if (osm && (!google || (osm.altura && normalizar(osm.calle) === normalizar(google.calle)))) data = osm;
    }
    guardar(clave, data);
    return data;
  })().finally(() => enCurso.delete(clave));

  enCurso.set(clave, consulta);
  return consulta;
}
