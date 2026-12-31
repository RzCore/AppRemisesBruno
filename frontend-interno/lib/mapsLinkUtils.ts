export interface ParsedCoords {
  lat: number;
  lng: number;
}

/**
 * Extrae coordenadas lat/lng desde:
 * - Un campo detallado en JSON: {"lat":-34.89,"lng":-60.01} o {"lat":-34.89,"lon":-60.01}
 * - Un string "lat,lng": "-34.8957,-60.0189"
 * - Un texto con coordenadas entre paréntesis: "Ubicación GPS (-34.8957, -60.0189)"
 * - Un link de Google Maps con ?q=lat,lng o @lat,lng o destination=lat,lng
 */
export function extractCoordsFromLocation(
  text?: string | null,
  detallado?: string | null
): ParsedCoords | null {
  const tryParsePair = (raw?: string | null): ParsedCoords | null => {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    // 1. JSON { lat, lng } o { lat, lon }
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        const lat = Number(parsed?.lat ?? parsed?.latitude);
        const lng = Number(parsed?.lng ?? parsed?.lon ?? parsed?.longitude);
        if (!isNaN(lat) && !isNaN(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)) {
          return { lat, lng };
        }
      } catch {
        // continuar
      }
    }

    // 2. Formato directo "-34.8957,-60.0189"
    const directMatch = trimmed.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
    if (directMatch) {
      const lat = parseFloat(directMatch[1]);
      const lng = parseFloat(directMatch[2]);
      if (!isNaN(lat) && !isNaN(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        return { lat, lng };
      }
    }

    // 3. Coordenadas dentro de texto (ej: "Ubicación GPS (-34.8957, -60.0189)" o URL de Maps)
    const embeddedMatch = trimmed.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
    if (embeddedMatch) {
      const lat = parseFloat(embeddedMatch[1]);
      const lng = parseFloat(embeddedMatch[2]);
      if (!isNaN(lat) && !isNaN(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        return { lat, lng };
      }
    }

    return null;
  };

  return tryParsePair(detallado) || tryParsePair(text);
}

/**
 * Determina si una dirección proviene de una ubicación GPS compartida por el pasajero.
 */
export function isSharedLocationText(text?: string | null, detallado?: string | null): boolean {
  if (text && /ubicaci[oó]n\s*gps|destino\s*gps|mi\s*ubicaci[oó]n|google\.com\/maps|maps\.google|maps\.app\.goo\.gl/i.test(text)) {
    return true;
  }
  return Boolean(extractCoordsFromLocation(text, detallado));
}

const REGIONAL_CITY_ONLY_REGEX =
  /^(bragado|alberti|suipacha|moquehu[aá]|gorostiaga|chacabuco|25\s+de\s+mayo|9\s+de\s+julio|jun[ií]n|luj[aá]n|mercedes|saladillo|lobos|navarro|roque\s+p[eé]rez|la\s+plata|ezeiza|caba|capital\s+federal|retiro|aeroparque)$/i;

/**
 * Indica si el texto ingresado representa explícitamente un pin GPS / enlace de mapa / par de coordenadas
 * (en cuyo caso conviene navegar por coordenadas exactas y no por texto).
 */
export function isExplicitGpsPinText(text?: string | null): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return true;
  if (/ubicaci[oó]n\s*gps|destino\s*gps|mi\s*ubicaci[oó]n|google\.com\/maps|maps\.google|maps\.app\.goo\.gl/i.test(trimmed)) {
    return true;
  }
  return Boolean(extractCoordsFromLocation(trimmed, null));
}

/**
 * Devuelve el destino óptimo para navegación externa (Google Maps / Waze):
 * - Si existen coordenadas exactas (pin GPS o geocodificación guardada en `detallado`),
 *   usa `lat,lng` para evitar que Google Maps reinterprete alturas desconocidas o
 *   incompletas en Chivilcoy (ej: "Pascual Grisolia 1270" -> "Pascual Grisolia 800").
 * - Si no hay coordenadas disponibles, preserva el texto de la dirección agregando
 *   Chivilcoy / Buenos Aires cuando falta la ciudad.
 */
export function resolveNavigationTarget(
  text?: string | null,
  detallado?: string | null
): string {
  const trimmed = (text || '').trim();
  const coords = extractCoordsFromLocation(trimmed, detallado);

  if (coords) {
    return `${coords.lat},${coords.lng}`;
  }

  if (isExplicitGpsPinText(trimmed)) {
    return trimmed;
  }

  if (
    !trimmed.includes(',') &&
    !/chivilcoy|buenos\s+aires|argentina|caba|capital\s+federal|ezeiza|aeroparque/i.test(trimmed)
  ) {
    if (REGIONAL_CITY_ONLY_REGEX.test(trimmed)) {
      return `${trimmed}, Buenos Aires, Argentina`;
    }
    return `${trimmed}, Chivilcoy, Buenos Aires, Argentina`;
  }

  return trimmed;
}

/**
 * Construye una URL de Google Maps lista para abrir en navegador o app nativa de Maps.
 */
export function buildGoogleMapsUrl(
  text?: string | null,
  detallado?: string | null,
  mode: 'dir' | 'search' = 'dir'
): string {
  const query = resolveNavigationTarget(text, detallado);
  if (!query) return 'https://www.google.com/maps';

  if (mode === 'search') {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}&travelmode=driving`;
}

/**
 * Construye una URL de Google Maps con parada intermedia:
 * Ubicación actual del chofer -> Origen (parada) -> Destino final.
 * Si no hay destino definido (ej: "A indicar por el pasajero"), navega solo al origen.
 */
export function buildGoogleMapsRouteWithStopUrl(
  waypointText?: string | null,
  waypointDetallado?: string | null,
  destText?: string | null,
  destDetallado?: string | null
): string {
  const rawDest = (destText || '').trim();
  if (!rawDest || /indicar\s+por\s+el\s+pasajero|a\s+convenir/i.test(rawDest)) {
    return buildGoogleMapsUrl(waypointText, waypointDetallado, 'dir');
  }

  const stopQuery = resolveNavigationTarget(waypointText, waypointDetallado);
  const destQuery = resolveNavigationTarget(destText, destDetallado);

  if (!stopQuery || stopQuery === destQuery) {
    return buildGoogleMapsUrl(destText, destDetallado, 'dir');
  }

  return `https://www.google.com/maps/dir/?api=1&waypoints=${encodeURIComponent(stopQuery)}&destination=${encodeURIComponent(destQuery)}&travelmode=driving`;
}

/**
 * Abre una URL externa de navegación (Google Maps / Waze):
 * - En APK Capacitor (`isNative`), usa `window.location.href` para que `shouldOverrideUrlLoading`
 *   dispare el Intent nativo de Android sin ser bloqueado por `window.open(..., '_blank')`.
 * - En navegador web, intenta `window.open(..., '_blank')` con fallback a `window.location.href`
 *   si el bloqueador de popups lo impide.
 */
export function openExternalNavigationUrl(url: string, isNative = false): void {
  if (typeof window === 'undefined' || !url) return;
  if (isNative) {
    window.location.href = url;
    return;
  }
  const win = window.open(url, '_blank', 'noopener,noreferrer');
  if (!win) {
    window.location.href = url;
  }
}
