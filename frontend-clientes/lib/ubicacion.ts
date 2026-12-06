/**
 * Ubicación del pasajero: lectura precisa del GPS y conversión a dirección.
 *
 * Problemas que resuelve:
 * 1. La primera lectura del teléfono suele venir de wifi/antenas (error de 20 a 100 m).
 *    Se escucha el GPS unos segundos y se queda la lectura más precisa.
 * 2. Pedirle al mapa "la casa con número más cercana" puede devolver una casa de la calle
 *    de la vuelta (en Chivilcoy hay pocas casas cargadas con número). Se pide también
 *    "la calle más cercana" y, si no coinciden, gana la calle y no se inventa el número.
 */

export interface PosicionPrecisa {
  lat: number;
  lon: number;
  /** Margen de error en metros que informa el teléfono */
  precisionM: number;
}

export interface DireccionGps {
  calle: string;
  /** Altura solo si la casa encontrada está sobre la misma calle; si no, vacío */
  altura: string;
  ciudad: string;
}

/** Precisión con la que se deja de esperar (metros) */
const PRECISION_BUSCADA_M = 15;
/** Tiempo máximo esperando una lectura mejor */
const ESPERA_MAXIMA_MS = 8000;

export function obtenerPosicionPrecisa(): Promise<PosicionPrecisa> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(Object.assign(new Error('Sin geolocalización'), { code: 2 }));
      return;
    }

    let mejor: PosicionPrecisa | null = null;
    let terminado = false;
    let watchId: number | null = null;

    const terminar = () => {
      if (terminado) return;
      terminado = true;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      clearTimeout(limite);
      if (mejor) resolve(mejor);
      else reject(Object.assign(new Error('Tiempo agotado'), { code: 3 }));
    };

    const limite = setTimeout(terminar, ESPERA_MAXIMA_MS);

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lectura: PosicionPrecisa = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          precisionM: Math.round(pos.coords.accuracy || 9999),
        };
        if (!mejor || lectura.precisionM < mejor.precisionM) mejor = lectura;
        if (lectura.precisionM <= PRECISION_BUSCADA_M) terminar();
      },
      (error) => {
        // Si ya hay alguna lectura, se usa; si no, se informa el error (permiso, etc.)
        if (mejor) return terminar();
        terminado = true;
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        clearTimeout(limite);
        reject(error);
      },
      // maximumAge 0: nunca usar una posición vieja guardada por el teléfono
      { enableHighAccuracy: true, maximumAge: 0, timeout: ESPERA_MAXIMA_MS }
    );
  });
}

const normalizar = (t: string) =>
  String(t || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

async function reverso(lat: number, lon: number, zoom: number): Promise<any | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=${zoom}&addressdetails=1&accept-language=es`,
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const calleDe = (a: any) => a?.road || a?.pedestrian || a?.street || a?.residential || '';
const ciudadDe = (a: any) => a?.city || a?.town || a?.village || a?.municipality || '';

/**
 * Devuelve calle, altura y ciudad para unas coordenadas.
 * zoom 17 = calle más cercana (confiable para el nombre de la calle).
 * zoom 18 = edificio/casa más cercana (aporta la altura, pero puede ser de otra calle).
 */
export async function direccionDesdeCoords(lat: number, lon: number): Promise<DireccionGps | null> {
  const [calleCercana, casaCercana] = await Promise.all([reverso(lat, lon, 17), reverso(lat, lon, 18)]);

  const aCalle = calleCercana?.address;
  const aCasa = casaCercana?.address;
  const calle = calleDe(aCalle) || calleDe(aCasa);
  if (!calle) return null;

  const mismaCalle = normalizar(calleDe(aCasa)) === normalizar(calle);
  const altura = mismaCalle ? String(aCasa?.house_number || '').trim() : '';

  return {
    calle,
    altura,
    ciudad: ciudadDe(aCalle) || ciudadDe(aCasa) || 'Chivilcoy',
  };
}

export function textoDireccion(d: DireccionGps): string {
  return `${d.calle}${d.altura ? ` ${d.altura}` : ''}, ${d.ciudad}`;
}
