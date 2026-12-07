/**
 * Integración de Google Maps Platform (Places API New, Routes API, Geocoding API)
 * usada exclusivamente desde el backend con caché RAM y fallback automático a OSM/Valhalla.
 */

const CHIVILCOY_LAT = -34.8957;
const CHIVILCOY_LON = -60.0189;

const PLACES_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas
const placesCache = new Map<string, { data: any[]; expiresAt: number }>();

let googleConsecutiveErrors = 0;
let googleDisabledUntil = 0;

export function hasGoogleMapsKey(): boolean {
  const key = (process.env.GOOGLE_MAPS_API_KEY || '').trim();
  return key.length > 10 && Date.now() > googleDisabledUntil;
}

function getGoogleMapsKey(): string {
  return (process.env.GOOGLE_MAPS_API_KEY || '').trim();
}

// Pausa larga cuando Google corta por cuota (el tope diario configurado en Google Cloud) o por
// clave/facturación: no se arregla en un minuto, así que no tiene sentido seguir probando.
const PAUSA_CUOTA_MS = 15 * 60_000;

/** Errores de cuota agotada, tope diario, clave rechazada o facturación: Google no va a responder por un rato. */
export function esErrorDeCuotaGoogle(detail: unknown): boolean {
  const texto = String(detail ?? '');
  return /\b(429|403)\b|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|OVER_DAILY_LIMIT|REQUEST_DENIED|PERMISSION_DENIED/i.test(texto);
}

export function registerGoogleError(context: string, detail?: any) {
  googleConsecutiveErrors++;
  console.warn(`⚠️ Google Maps (${context}) error #${googleConsecutiveErrors}:`, detail || '');
  if (esErrorDeCuotaGoogle(detail)) {
    googleDisabledUntil = Date.now() + PAUSA_CUOTA_MS;
    console.warn('⚠️ Google Maps sin cuota o sin permiso: se usa OpenStreetMap durante 15 minutos.');
    return;
  }
  if (googleConsecutiveErrors >= 4) {
    googleDisabledUntil = Date.now() + 60_000;
    console.warn('⚠️ Circuit Breaker Google Maps activo por 60s (fallback automático a OSM/Valhalla).');
  }
}

export function registerGoogleSuccess() {
  googleConsecutiveErrors = 0;
}

/**
 * Decodifica una polyline estándar (precisión 1e5) de Google Routes API a [lat, lon][].
 */
export function decodeGooglePolyline5(encoded: string): [number, number][] {
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dlat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dlng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    coords.push([lat / 1e5, lng / 1e5]);
  }

  return coords;
}

/**
 * Búsqueda de direcciones, calles y comercios usando Google Places API (New).
 * Devuelve objetos compatibles con el formato esperado por los frontends (`lat`, `lon`, `display_name`, `address`).
 */
export async function searchGooglePlaces(
  rawQuery: string,
  limit = 5,
  hasCityConstraint = false
): Promise<any[] | null> {
  if (!hasGoogleMapsKey()) return null;

  const query = (rawQuery || '').trim();
  if (query.length < 3) return [];

  const cacheKey = `${limit}:${hasCityConstraint ? '1' : '0'}:${query.toLowerCase()}`;
  const ahora = Date.now();
  const cached = placesCache.get(cacheKey);
  if (cached && cached.expiresAt > ahora) {
    return cached.data;
  }

  const textQuery = hasCityConstraint ? query : `${query}, Chivilcoy, Buenos Aires, Argentina`;

  const body: any = {
    textQuery,
    languageCode: 'es',
    regionCode: 'AR',
    maxResultCount: Math.min(Math.max(1, limit), 8),
  };

  if (!hasCityConstraint) {
    body.locationBias = {
      circle: {
        center: { latitude: CHIVILCOY_LAT, longitude: CHIVILCOY_LON },
        radius: 25000.0,
      },
    };
  }

  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': getGoogleMapsKey(),
        'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => String(res.status));
      registerGoogleError('Places', `${res.status} ${errText.slice(0, 180)}`);
      return null;
    }

    const json = (await res.json()) as any;
    const places = Array.isArray(json?.places) ? json.places : [];
    registerGoogleSuccess();

    const mapped = places
      .filter((p: any) => p?.location && typeof p.location.latitude === 'number' && typeof p.location.longitude === 'number')
      .map((p: any) => {
        const name = (p.displayName?.text || '').trim();
        const formatted = (p.formattedAddress || '').replace(/,\s*Argentina$/i, '').trim();
        const nameNorm = name.toLowerCase();
        const fmtNorm = formatted.toLowerCase();
        const displayName =
          name && !fmtNorm.startsWith(nameNorm)
            ? `${name}, ${formatted}`
            : formatted || name;

        return {
          lat: String(p.location.latitude),
          lon: String(p.location.longitude),
          display_name: displayName,
          name,
          address: {
            road: formatted.split(',')[0]?.trim() || name,
            city: formatted.split(',')[1]?.trim() || '',
            state: 'Buenos Aires',
          },
          provider: 'google',
        };
      });

    if (placesCache.size >= 1500) {
      const oldestKey = placesCache.keys().next().value;
      if (oldestKey) placesCache.delete(oldestKey);
    }
    placesCache.set(cacheKey, { data: mapped, expiresAt: ahora + PLACES_CACHE_TTL_MS });
    return mapped;
  } catch (err: any) {
    registerGoogleError('Places', err?.message || err);
    return null;
  }
}

/**
 * Calcula una ruta vehicular usando Google Routes API (Essentials - TRAFFIC_UNAWARE).
 * Evita caminos rurales de tierra, devuelve distancia exacta, duración, polilínea y peajes.
 */
export async function calcularRutaGoogleRoutes(
  puntos: Array<{ lat: number; lon: number }>,
  options?: { includeGeometry?: boolean; timeoutMs?: number }
): Promise<{
  distanciaKm: number;
  duracionMin: number;
  coords: [number, number][];
  hasTollFromGoogle: boolean;
} | null> {
  if (!hasGoogleMapsKey() || puntos.length < 2) return null;

  const includeGeometry = Boolean(options?.includeGeometry);
  const timeoutMs = options?.timeoutMs ?? 2800;

  const origin = puntos[0];
  const destination = puntos[puntos.length - 1];
  const intermediates =
    puntos.length > 2
      ? puntos.slice(1, -1).map((p) => ({
          location: { latLng: { latitude: p.lat, longitude: p.lon } },
        }))
      : undefined;

  const body: any = {
    origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lon } } },
    destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lon } } },
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_UNAWARE',
    languageCode: 'es-AR',
    units: 'METRIC',
  };
  if (intermediates && intermediates.length > 0) {
    body.intermediates = intermediates;
  }

  try {
    const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': getGoogleMapsKey(),
        // Solo campos de la categoría básica (Essentials). Los peajes no se le piden a Google:
        // se detectan con las cabinas de la zona sobre el recorrido (routingUtils).
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => String(res.status));
      registerGoogleError('Routes', `${res.status} ${errText.slice(0, 180)}`);
      return null;
    }

    const json = (await res.json()) as any;
    const route = Array.isArray(json?.routes) ? json.routes[0] : null;
    if (!route || typeof route.distanceMeters !== 'number') {
      return null;
    }

    registerGoogleSuccess();
    const distanciaKm = Math.round((route.distanceMeters / 1000) * 10) / 10;
    const durationSec = parseInt(String(route.duration || '0').replace(/\D/g, ''), 10) || 0;
    const duracionMin = Math.max(3, Math.round(durationSec / 60));
    const encoded = route.polyline?.encodedPolyline || '';
    const decoded = encoded ? decodeGooglePolyline5(encoded) : [];
    const hasTollFromGoogle = Boolean(
      route.travelAdvisory?.tollInfo &&
        Array.isArray(route.travelAdvisory.tollInfo.estimatedPrice) &&
        route.travelAdvisory.tollInfo.estimatedPrice.length > 0
    );

    return {
      distanciaKm,
      duracionMin,
      coords: includeGeometry ? decoded : decoded, // siempre devolvemos decoded para chequear cabinas
      hasTollFromGoogle,
    };
  } catch (err: any) {
    registerGoogleError('Routes', err?.message || err);
    return null;
  }
}

/**
 * Reverse Geocoding (GPS lat/lon -> calle, altura y ciudad) con Google Geocoding API.
 */
export async function reverseGeocodeGoogle(lat: number, lon: number): Promise<string | null> {
  if (!hasGoogleMapsKey()) return null;

  try {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lon}&language=es&region=ar&key=${encodeURIComponent(
      getGoogleMapsKey()
    )}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) {
      registerGoogleError('Geocoding', res.status);
      return null;
    }
    const json = (await res.json()) as any;
    if (json?.status === 'ZERO_RESULTS') {
      registerGoogleSuccess();
      return null;
    }
    if (json?.status !== 'OK' || !Array.isArray(json?.results) || json.results.length === 0) {
      // Geocoding responde 200 con status OVER_QUERY_LIMIT / REQUEST_DENIED: cuenta como error para pausar Google
      registerGoogleError('Geocoding', json?.status);
      return null;
    }
    registerGoogleSuccess();
    const first = json.results[0];
    const formatted = String(first.formatted_address || '')
      .replace(/,\s*Argentina$/i, '')
      .replace(/,\s*Provincia de Buenos Aires$/i, '')
      .trim();
    return formatted || null;
  } catch (err: any) {
    registerGoogleError('Geocoding', err?.message || err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Autocomplete (New) con sesiones: mientras el pasajero escribe, las consultas son gratis
// si llevan el mismo sessionToken y la sesión se cierra con un Place Details (Essentials),
// que es lo único que se cobra. Mucho más barato que Text Search para sugerir direcciones.
// ---------------------------------------------------------------------------

const AUTOCOMPLETE_TTL_MS = 24 * 60 * 60 * 1000;
const autocompleteCache = new Map<string, { data: any[]; expiresAt: number }>();
const detallesCache = new Map<string, { data: any; expiresAt: number }>();
// Texto de cada sugerencia de Google: si después Google no responde (tope alcanzado), se busca en OSM
const textoSugerencia = new Map<string, string>();

/** Texto que Google mostró para una sugerencia (para buscarla en OpenStreetMap si Google no responde). */
export function textoDeSugerenciaGoogle(placeId: string): string | null {
  return textoSugerencia.get(placeId) || null;
}

const limpiarTextoGoogle = (t: string) =>
  String(t || '')
    .replace(/,\s*Argentina$/i, '')
    .replace(/,\s*Provincia de Buenos Aires$/i, '')
    .trim();

function recortarCache(cache: Map<string, any>, max = 3000) {
  if (cache.size >= max) {
    const primera = cache.keys().next().value;
    if (primera !== undefined) cache.delete(primera);
  }
}

/**
 * Sugerencias de Google Autocomplete. Devuelve null si Google no está disponible
 * (sin clave, en pausa por errores o error), para que el que llama use OpenStreetMap.
 * Las sugerencias no traen coordenadas: se piden con detallesLugarGoogle al elegir una.
 */
export async function autocompletarGoogle(input: string, sessionToken: string): Promise<any[] | null> {
  if (!hasGoogleMapsKey()) return null;
  const q = input.trim();
  const claveCache = q.toLowerCase();
  const cached = autocompleteCache.get(claveCache);
  if (cached && cached.expiresAt > Date.now()) return cached.data;

  try {
    const res = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': getGoogleMapsKey(),
      },
      body: JSON.stringify({
        input: q,
        sessionToken,
        languageCode: 'es',
        includedRegionCodes: ['ar'],
        locationBias: {
          circle: { center: { latitude: CHIVILCOY_LAT, longitude: CHIVILCOY_LON }, radius: 30000 },
        },
      }),
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      registerGoogleError('Autocomplete', `${res.status} ${(await res.text().catch(() => '')).slice(0, 160)}`);
      return null;
    }
    registerGoogleSuccess();
    const json = (await res.json()) as any;
    const data = (Array.isArray(json?.suggestions) ? json.suggestions : [])
      .map((s: any) => s?.placePrediction)
      .filter((p: any) => p?.placeId && p?.text?.text)
      .slice(0, 6)
      .map((p: any) => ({
        display_name: limpiarTextoGoogle(p.text.text),
        place_id: p.placeId,
        lat: '',
        lon: '',
      }));
    recortarCache(autocompleteCache);
    autocompleteCache.set(claveCache, { data, expiresAt: Date.now() + AUTOCOMPLETE_TTL_MS });
    for (const s of data) {
      recortarCache(textoSugerencia, 5000);
      textoSugerencia.set(s.place_id, s.display_name);
    }
    return data;
  } catch (err: any) {
    registerGoogleError('Autocomplete', err?.message || err);
    return null;
  }
}

/**
 * Coordenadas y dirección prolija de una sugerencia elegida (cierra la sesión de Autocomplete).
 * Solo pide campos de la categoría Essentials.
 */
export async function detallesLugarGoogle(
  placeId: string,
  sessionToken?: string
): Promise<{ display_name: string; lat: string; lon: string } | null> {
  const cached = detallesCache.get(placeId);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  // En pausa (tope alcanzado o errores): el que llama la busca en OpenStreetMap
  if (!hasGoogleMapsKey()) return null;

  try {
    const params = new URLSearchParams({ languageCode: 'es' });
    if (sessionToken) params.set('sessionToken', sessionToken);
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?${params}`, {
      headers: {
        'X-Goog-Api-Key': getGoogleMapsKey(),
        'X-Goog-FieldMask': 'location,formattedAddress,addressComponents',
      },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      registerGoogleError('Place Details', res.status);
      return null;
    }
    registerGoogleSuccess();
    const json = (await res.json()) as any;
    const lat = json?.location?.latitude;
    const lon = json?.location?.longitude;
    if (typeof lat !== 'number' || typeof lon !== 'number') return null;

    const comp = (tipo: string) =>
      (json.addressComponents || []).find((c: any) => Array.isArray(c.types) && c.types.includes(tipo))?.longText || '';
    const calle = comp('route');
    const altura = comp('street_number');
    const ciudad = comp('locality') || comp('administrative_area_level_2');
    // "Calle 123, Ciudad" sin código postal; si no es una dirección (comercio, plaza) se usa la de Google
    const display_name = calle
      ? `${calle}${altura ? ` ${altura}` : ''}${ciudad ? `, ${ciudad}` : ''}`
      : limpiarTextoGoogle(json.formattedAddress || '');

    const data = { display_name, lat: String(lat), lon: String(lon) };
    recortarCache(detallesCache);
    detallesCache.set(placeId, { data, expiresAt: Date.now() + AUTOCOMPLETE_TTL_MS });
    return data;
  } catch (err: any) {
    registerGoogleError('Place Details', err?.message || err);
    return null;
  }
}
