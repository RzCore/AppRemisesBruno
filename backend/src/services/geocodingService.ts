import { buscarLugaresChivilcoy } from '../lib/lugaresChivilcoy';
import { DEFAULT_BASE_LAT, DEFAULT_BASE_LON } from '../lib/pricingUtils';
import { hasGoogleMapsKey, searchGooglePlaces } from '../lib/googleMapsUtils';

export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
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

export const GEOCODE_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas en memoria
const geocodeSearchCache = new Map<string, { data: any[]; expiresAt: number }>();
const geocodeInFlightMap = new Map<string, Promise<any[]>>();

interface KnownPlaceEntry {
  display_name: string;
  lat: string;
  lon: string;
  keywords: string[];
  address: Record<string, string>;
}

const CHIVILCOY_KNOWN_PLACES: KnownPlaceEntry[] = [
  {
    display_name: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
    lat: '-34.9011383',
    lon: '-60.0137782',
    keywords: [
      'agencia',
      'base',
      'remiseria',
      'remises bruno',
      'avenida sarmiento 271',
      'av sarmiento 271',
      'sarmiento 271',
    ],
    address: {
      amenity: 'Agencia Remises Bruno',
      road: 'Avenida Sarmiento',
      house_number: '271',
      city: 'Chivilcoy',
      state: 'Buenos Aires',
    },
  },
  {
    display_name: 'Universidad Nacional de Luján (UNLu) - Centro Regional Chivilcoy, El Grito de Alcorta 110, Chivilcoy',
    lat: '-34.9189524',
    lon: '-59.9946500',
    keywords: [
      'universidad nacional de lujan',
      'universidad de lujan',
      'unlu',
      'centro regional chivilcoy',
      'el grito de alcorta 110',
      'grito de alcorta 110',
      'universidad chivilcoy',
    ],
    address: {
      amenity: 'Universidad Nacional de Luján',
      road: 'El Grito de Alcorta',
      house_number: '110',
      city: 'Chivilcoy',
      state: 'Buenos Aires',
    },
  },
  {
    display_name: 'Parador La Posta (Ruta Nacional 5, Chivilcoy)',
    lat: '-34.9226067',
    lon: '-59.9886234',
    keywords: [
      'parador la posta',
      'la posta',
      'la posta chivilcoy',
      'posta ruta 5',
    ],
    address: {
      amenity: 'Parador La Posta',
      road: 'Ruta Nacional 5',
      city: 'Chivilcoy',
      state: 'Buenos Aires',
    },
  },
  {
    display_name: 'Parque Industrial Chivilcoy, Chivilcoy',
    lat: '-34.9284156',
    lon: '-59.9837861',
    keywords: [
      'parque industrial',
      'parque industrial chivilcoy',
      'acceso a parque industrial',
    ],
    address: {
      amenity: 'Parque Industrial Chivilcoy',
      road: 'Acceso a Parque Industrial',
      city: 'Chivilcoy',
      state: 'Buenos Aires',
    },
  },
  {
    display_name: 'Hospital Municipal de Chivilcoy "Dr. Santiago Fornos", Av. Hijas de San José 31, Chivilcoy',
    lat: '-34.9119734',
    lon: '-60.0372253',
    keywords: [
      'hospital',
      'hospital municipal',
      'hospital chivilcoy',
      'guardia del hospital',
      'guardia hospital',
      'santiago fornos',
    ],
    address: {
      amenity: 'Hospital Municipal de Chivilcoy',
      road: 'Avenida Hijas de San José',
      house_number: '31',
      city: 'Chivilcoy',
      state: 'Buenos Aires',
    },
  },
  {
    display_name: 'Terminal de Ómnibus de Chivilcoy, Pueyrredón, Chivilcoy',
    lat: '-34.8885470',
    lon: '-60.0123600',
    keywords: [
      'terminal',
      'terminal de omnibus',
      'terminal chivilcoy',
    ],
    address: {
      amenity: 'Terminal de Ómnibus',
      road: 'Pueyrredón',
      city: 'Chivilcoy',
      state: 'Buenos Aires',
    },
  },
];

export function normalizarTextoBusqueda(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[,.;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buscarLugaresConocidos(rawQuery: string): any[] {
  const norm = normalizarTextoBusqueda(rawQuery);
  if (norm.length < 3) return [];
  const sinChivilcoy = norm.replace(/\bchivilcoy\b/g, '').replace(/\s+/g, ' ').trim();
  const matches: any[] = [];

  for (const place of CHIVILCOY_KNOWN_PLACES) {
    const matched = place.keywords.some((kw) => {
      if (norm.includes(kw) || kw.includes(norm)) return true;
      if (sinChivilcoy.length >= 3 && (sinChivilcoy.includes(kw) || kw.includes(sinChivilcoy))) {
        return true;
      }
      return false;
    });
    if (matched) {
      matches.push({
        lat: place.lat,
        lon: place.lon,
        display_name: place.display_name,
        address: place.address,
        lugar: true,
      });
    }
  }
  // Comercios y lugares del listado de Chivilcoy (por nombre)
  for (const lugar of buscarLugaresChivilcoy(rawQuery, 3)) {
    if (!matches.some((m) => m.lat === lugar.lat && m.lon === lugar.lon)) matches.push(lugar);
  }
  return matches;
}

function formatSuggestionDisplayName(
  addr: any,
  fallbackDisplay: string,
  houseNumberOverride?: string,
  poiName?: string
): string {
  const road = addr?.road || addr?.pedestrian || addr?.street || addr?.residential || '';
  const houseNumber = addr?.house_number || houseNumberOverride || '';
  const city =
    addr?.city ||
    addr?.town ||
    addr?.village ||
    addr?.municipality ||
    addr?.county ||
    addr?.state ||
    '';

  const cleanPoi = (poiName || addr?.amenity || '').trim();
  const poiDifferentFromRoad =
    cleanPoi &&
    road &&
    normalizarTextoBusqueda(cleanPoi) !== normalizarTextoBusqueda(road);

  if (road) {
    const roadHasNumber = houseNumber ? new RegExp(`\\b${houseNumber}\\b`).test(road) : false;
    const streetPart = houseNumber && !roadHasNumber ? `${road} ${houseNumber}` : road;
    const base = city ? `${streetPart}, ${city}` : streetPart;
    return poiDifferentFromRoad ? `${cleanPoi}, ${base}` : base;
  }
  return fallbackDisplay;
}

async function fetchNominatimList(
  qParam: string,
  limit: number,
  viewboxParam: string,
  includeGeoJson = false,
  dedupeZero = false
): Promise<any[]> {
  try {
    const viewboxSuffix = viewboxParam ? `&${viewboxParam}&bounded=0` : '';
    const geoJsonSuffix = includeGeoJson ? '&polygon_geojson=1' : '';
    const dedupeSuffix = dedupeZero ? '&dedupe=0' : '';
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
      qParam
    )}&countrycodes=ar&limit=${limit}&addressdetails=1${viewboxSuffix}${geoJsonSuffix}${dedupeSuffix}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'RemisesBrunoApp/1.1 (contacto@brunoremises.com.ar)',
        'Accept-Language': 'es-AR,es;q=0.9',
      },
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function fetchPhotonFallback(qParam: string, limit: number, houseNumberOverride?: string): Promise<any[]> {
  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
      qParam
    )}&lat=-34.8968&lon=-60.0190&limit=${limit}`;
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return [];
    const json = (await response.json()) as any;
    if (!Array.isArray(json?.features)) return [];

    return json.features
      .filter((f: any) => {
        const country = (f?.properties?.countrycode || f?.properties?.country || '').toLowerCase();
        return !country || country === 'ar' || country.includes('argentina');
      })
      .map((f: any) => {
        const props = f.properties || {};
        const coords = f.geometry?.coordinates || [];
        const road = props.street || props.name || '';
        const house_number = props.housenumber || houseNumberOverride || '';
        const city = props.city || props.town || props.locality || props.county || props.state || '';
        const state = props.state || 'Buenos Aires';
        const addr = { road, house_number, city, state };
        const rawDisplay = [road, house_number, city, state].filter(Boolean).join(', ');
        return {
          lat: coords[1] !== undefined ? String(coords[1]) : '',
          lon: coords[0] !== undefined ? String(coords[0]) : '',
          display_name: formatSuggestionDisplayName(addr, rawDisplay, houseNumberOverride),
          address: addr,
          // Altura que OSM tiene cargada de verdad (la de address puede ser la que escribió el usuario)
          alturaOsm: String(props.housenumber || ''),
          name: props.street && props.name ? props.name : undefined,
        };
      })
      .filter((item: any) => item.lat && item.lon && item.display_name);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Búsqueda de direcciones: OpenStreetMap primero, Google solo si OSM no la tiene exacta.
//  1. Lugares conocidos de Chivilcoy (lista fija).
//  2. OpenStreetMap: Photon (hecho para buscar mientras se escribe) y, para búsquedas sueltas, Nominatim.
//     Solo cuenta como "encontrada" si es exacta: con altura, la misma calle y la misma altura;
//     sin altura, un lugar o calle que coincida con lo escrito y que quede cerca de Chivilcoy.
//  3. Google, solo si OSM no la tiene exacta (por ejemplo, calles sin numeración cargada o comercios).
// Así casi todas las búsquedas son gratis y no se gasta la cuota de Google.
// ---------------------------------------------------------------------------

const PALABRAS_VACIAS_CALLE = new Set(['av', 'avenida', 'calle', 'de', 'del', 'la', 'las', 'los', 'el', 'y', 'chivilcoy', 'pasaje', 'diagonal']);

function palabrasClave(texto: string): string[] {
  return normalizarTextoBusqueda(texto)
    .split(' ')
    .filter((w) => w.length >= 3 && !PALABRAS_VACIAS_CALLE.has(w) && !/^\d+$/.test(w));
}

function alturaReal(item: any): string {
  if (item?.alturaOsm !== undefined) return String(item.alturaOsm || '');
  return String(item?.address?.house_number || '');
}

function textoDelResultado(item: any): string {
  const a = item?.address || {};
  return [item?.name, a.road, a.pedestrian, a.street, a.amenity, a.shop, item?.display_name].filter(Boolean).join(' ');
}

function parsearInterseccion(queryString: string): { calle1: string; calle2: string; citySuffix: string } | null {
  const trimmed = (queryString || '').trim();
  if (!trimmed) return null;

  // Separar sufijo de localidad si existe (ej: "10 y 21, Chivilcoy")
  const commaIdx = trimmed.indexOf(',');
  const mainPart = (commaIdx >= 0 ? trimmed.slice(0, commaIdx) : trimmed).trim();
  const citySuffix = commaIdx >= 0 ? trimmed.slice(commaIdx + 1).trim() : '';

  const match = mainPart.match(/^(.+?)\s+(?:y|e|esq\.?|esquina)\s+(.+)$|^(.+?)\s*[\/&]\s*(.+)$/i);
  if (!match) return null;

  const calle1 = (match[1] ?? match[3] ?? '').trim();
  const calle2 = (match[2] ?? match[4] ?? '').trim();
  if (!calle1 || !calle2) return null;

  return { calle1, calle2, citySuffix };
}

const ALIASES_CALLES_CHIVILCOY: Record<string, string[]> = {
  // Eje NE (Suárez / Eva Perón - impares)
  '1': ['Calle 1', 'Sessarego de Bogliasco', 'Avenida 1'],
  '3': ['Calle 3', 'Raúl Gutiérrez'],
  '5': ['Calle 5', 'El Tropero'],
  '7': ['Calle 7', 'Francisco Menta', 'Paseo Aurora Serio de Santilli'],
  '9': ['Calle 9', 'Avenida Pastor Obligado', 'Avenida Protesta de los Labradores'],
  '11': ['Calle 11', 'María Cura', 'Nuestra Señora de Fátima'],
  '13': ['Calle 13', 'Gaspar Astarita', 'Domingo Zerpa'],
  '15': ['Calle 15', 'Patricia Leiva', 'Ernesto Marrone'],
  '17': ['Calle 17', 'Avenida Carlos Gardel', 'Avenida Gato y Mancha', 'Avenida 17'],
  '19': ['Calle 19', 'Pascual Contursi', 'Mauricio Birabent'],
  '21': ['Calle 21', 'Antonio Bardi', '11 de Septiembre'],
  '23': ['Calle 23', 'Julio Cortázar', 'Diego Rositto'],
  '25': ['Calle 25', 'Augusto Krause', 'Antártida Argentina'],
  '27': ['Calle 27', 'Conesa', 'Paunero'],
  '29': ['Calle 29', 'Monteagudo', 'Viamonte'],
  '31': ['Calle 31', 'Industria'],
  // Eje NO (Tomaso - pares)
  '6': ['Calle 6', 'Doctor Francisco José Falabella', 'Avenida 6'],
  '8': ['Calle 8', 'Avenida Alfonso Bonduel', 'Avenida René Favaloro', 'Avenida 8'],
  '10': ['Calle 10', 'Vicente Abriola', 'Avenida 10'],
  // Eje SE (Mitre / Alfonsín - pares)
  '72': ['Calle 72', 'Bomberos Voluntarios', 'Manuel López'],
  '74': ['Calle 74', 'Gabriel Ramírez', 'Ángel Greco'],
  '76': ['Calle 76', 'Cayetano Castro', 'Bartolomé Benitez'],
  '78': ['Calle 78', 'Argentino Galván', 'Gregorio Molina'],
  '80': ['Calle 80', 'Anastasio Chávez', 'Roque Maceira'],
  '82': ['Calle 82', 'Pedro San Mauro', 'Valentín Rebollo'],
  '84': ['Calle 84', 'Avenida Aimé Tschiffely', 'Avenida Francisco Laborde', '84 derecha', '84 izquierda'],
  '86': ['Calle 86', 'Argentino Ortelli', 'Carlos Fajardo', '86 derecha'],
  '88': ['Calle 88', 'Antonio Bermejo', 'Ceferino Namuncurá'],
  '90': ['Calle 90', 'Carlota Guzmán', 'Clarisa Villamil'],
  '92': ['Calle 92', 'Avenida Juan Manuel de Rosas', 'Avenida Jorge Newbery'],
  '94': ['Calle 94', 'De los Fomentistas'],
  '96': ['Calle 96', 'Federico González', 'Soldado de Malvinas'],
  '98': ['Calle 98', 'Monseñor Angelelli', 'Presbítero Badano'],
  '100': ['Calle 100', 'Alfredo Palacios', 'José Estrada'],
  '102': ['Calle 102', 'Bruno Medina'],
  '104': ['Calle 104', 'Venancio Saravia', 'Intendente Saturnino López'],
  '106': ['Calle 106', 'Juan Gómez'],
  '108': ['Calle 108', 'Rafael Becerra', 'Scalabrini Ortíz'],
  '110': ['Calle 110', 'Grito de Alcorta'],
  '112': ['Calle 112', 'Hilario Vignales'],
  '114': ['Calle 114', 'Monseñor Luis Conti', 'De los Fundadores'],
  '116': ['Calle 116', 'Andrés Pierretti'],
  // Eje SO (Villarino / Calderón / Hijas de San José - impares)
  '75': ['Calle 75', 'Basso Dastugue'],
  '77': ['Calle 77', 'Italia', 'Padre Zacarías'],
  '79': ['Calle 79', 'Francia', 'Carlos Ortíz'],
  '81': ['Calle 81', 'España', 'De los Inmigrantes'],
  '83': ['Calle 83', 'Crucero General Belgrano', 'Rogelio Ventemiglia'],
  '85': ['Calle 85', 'Malvinas Argentinas', 'Santiago Fornos'],
  '87': ['Calle 87', 'Portugal', 'Antonio Novaro'],
  '89': ['Calle 89', 'Avenida La Razón', 'Avenida Lisandro de la Torre'],
  '91': ['Calle 91', 'Siria', 'Polonia'],
  '93': ['Calle 93', 'Rumania', 'Líbano'],
  '95': ['Calle 95', 'Irlanda', 'Luis Piedrabuena'],
  '97': ['Calle 97', 'José Moras', 'Francisco Viñas'],
  '99': ['Calle 99', 'Cecilia Grierson'],
  '103': ['Calle 103', 'Indira Gandhi'],
  '105': ['Calle 105', 'Eustaquia Sánchez'],
  '107': ['Calle 107', 'Sor Juana Inés de la Cruz'],
};

function expandirNombreCalleChivilcoy(raw: string): string[] {
  const clean = (raw || '').trim();
  if (!clean) return [];
  const numOnly = clean.match(/^(?:(?:calle|c\.?|av(?:enida)?\.?)\s+)?(\d{1,3})$/i);
  if (numOnly) {
    const n = numOnly[1];
    if (ALIASES_CALLES_CHIVILCOY[n]) return ALIASES_CALLES_CHIVILCOY[n];
    const esAv = /^av(?:enida)?\.?\s+/i.test(clean);
    return esAv ? [`Avenida ${n}`, `Calle ${n}`] : [`Calle ${n}`, `Avenida ${n}`];
  }
  return [clean];
}

function extraerLineStringsGeoJson(item: any): Array<Array<[number, number]>> {
  const gj = item?.geojson;
  if (!gj || !Array.isArray(gj.coordinates)) return [];
  if (gj.type === 'LineString') {
    const pts = gj.coordinates.filter((c: any) => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number');
    return pts.length >= 2 ? [pts] : [];
  }
  if (gj.type === 'MultiLineString') {
    return gj.coordinates
      .map((line: any) =>
        Array.isArray(line)
          ? line.filter((c: any) => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number')
          : []
      )
      .filter((pts: any[]) => pts.length >= 2);
  }
  return [];
}

function interseccionSegmentos2D(
  a1: [number, number],
  a2: [number, number],
  b1: [number, number],
  b2: [number, number]
): [number, number] | null {
  const dx1 = a2[0] - a1[0];
  const dy1 = a2[1] - a1[1];
  const dx2 = b2[0] - b1[0];
  const dy2 = b2[1] - b1[1];
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-12) return null;

  const t = ((b1[0] - a1[0]) * dy2 - (b1[1] - a1[1]) * dx2) / denom;
  const u = ((b1[0] - a1[0]) * dy1 - (b1[1] - a1[1]) * dx1) / denom;
  if (t >= -0.02 && t <= 1.02 && u >= -0.02 && u <= 1.02) {
    return [a1[0] + t * dx1, a1[1] + t * dy1];
  }
  return null;
}

function nombreCalleDesdeItemOsm(item: any, fallback: string): string {
  const addr = item?.address || {};
  return addr.road || addr.pedestrian || addr.street || addr.residential || item?.name || fallback;
}

function encontrarPuntoInterseccionCalles(
  items1: any[],
  items2: any[],
  fallback1: string,
  fallback2: string
): { lat: number; lon: number; nombre1: string; nombre2: string; city: string } | null {
  let mejorCercano: { distKm: number; lat: number; lon: number; item1: any; item2: any } | null = null;

  for (const it1 of items1) {
    const lines1 = extraerLineStringsGeoJson(it1);
    if (lines1.length === 0) continue;
    for (const it2 of items2) {
      const lines2 = extraerLineStringsGeoJson(it2);
      if (lines2.length === 0) continue;

      for (const l1 of lines1) {
        for (const l2 of lines2) {
          for (let i = 0; i < l1.length - 1; i++) {
            for (let j = 0; j < l2.length - 1; j++) {
              const cruce = interseccionSegmentos2D(l1[i], l1[i + 1], l2[j], l2[j + 1]);
              if (cruce) {
                const city =
                  it1?.address?.city || it1?.address?.town || it1?.address?.village || it2?.address?.city || 'Chivilcoy';
                return {
                  lat: cruce[1],
                  lon: cruce[0],
                  nombre1: nombreCalleDesdeItemOsm(it1, fallback1),
                  nombre2: nombreCalleDesdeItemOsm(it2, fallback2),
                  city,
                };
              }
            }
          }

          // Respaldo por proximidad de vértices (< 60 m) para rotondas o esquinas en T
          for (const p1 of l1) {
            for (const p2 of l2) {
              const d = haversineDistanceKm(p1[1], p1[0], p2[1], p2[0]);
              if (d <= 0.06 && (!mejorCercano || d < mejorCercano.distKm)) {
                mejorCercano = {
                  distKm: d,
                  lat: (p1[1] + p2[1]) / 2,
                  lon: (p1[0] + p2[0]) / 2,
                  item1: it1,
                  item2: it2,
                };
              }
            }
          }
        }
      }
    }
  }

  if (mejorCercano) {
    const city =
      mejorCercano.item1?.address?.city ||
      mejorCercano.item1?.address?.town ||
      mejorCercano.item2?.address?.city ||
      'Chivilcoy';
    return {
      lat: mejorCercano.lat,
      lon: mejorCercano.lon,
      nombre1: nombreCalleDesdeItemOsm(mejorCercano.item1, fallback1),
      nombre2: nombreCalleDesdeItemOsm(mejorCercano.item2, fallback2),
      city,
    };
  }

  return null;
}

const streetGeoCache = new Map<string, { data: any[]; expiresAt: number }>();

async function buscarCallesParaInterseccion(
  candidatos: string[],
  cityPart: string,
  viewboxParam: string,
  filtrarLocal: (lista: any[]) => any[]
): Promise<any[]> {
  const vistos = new Set<string>();
  const acumulados: any[] = [];
  const ahora = Date.now();

  for (const cand of candidatos) {
    const qStr = `${cand}, ${cityPart}`;
    const cacheKey = `${qStr.toLowerCase()}|${viewboxParam}`;
    const cached = streetGeoCache.get(cacheKey);
    let conLinea: any[];
    if (cached && cached.expiresAt > ahora) {
      conLinea = cached.data;
    } else {
      const raw = await fetchNominatimList(qStr, 20, viewboxParam, true, true);
      conLinea = filtrarLocal(raw).filter((it) => extraerLineStringsGeoJson(it).length > 0);
      if (conLinea.length > 0) {
        if (streetGeoCache.size >= 500) {
          const oldest = streetGeoCache.keys().next().value;
          if (oldest) streetGeoCache.delete(oldest);
        }
        streetGeoCache.set(cacheKey, { data: conLinea, expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS });
      }
    }

    for (const it of conLinea) {
      const id = String(it?.osm_id || `${it?.lat},${it?.lon}`);
      if (!vistos.has(id)) {
        vistos.add(id);
        acumulados.push(it);
      }
    }
  }

  // Priorizar calles del casco urbano de Chivilcoy sobre localidades vecinas (ej. Emilio Ayarza)
  acumulados.sort((a, b) => {
    const dA = haversineDistanceKm(DEFAULT_BASE_LAT, DEFAULT_BASE_LON, parseFloat(a.lat), parseFloat(a.lon));
    const dB = haversineDistanceKm(DEFAULT_BASE_LAT, DEFAULT_BASE_LON, parseFloat(b.lat), parseFloat(b.lon));
    return dA - dB;
  });

  return acumulados;
}

async function buscarInterseccionOsm(
  inter: { calle1: string; calle2: string; citySuffix: string },
  viewboxParam: string,
  filtrarLocal: (lista: any[]) => any[]
): Promise<any[]> {
  const cands1 = expandirNombreCalleChivilcoy(inter.calle1);
  const cands2 = expandirNombreCalleChivilcoy(inter.calle2);
  if (cands1.length === 0 || cands2.length === 0) return [];

  const cityPart = inter.citySuffix || 'Chivilcoy';
  const items1 = await buscarCallesParaInterseccion(cands1, cityPart, viewboxParam, filtrarLocal);
  const items2 = await buscarCallesParaInterseccion(cands2, cityPart, viewboxParam, filtrarLocal);

  if (items1.length > 0 && items2.length > 0) {
    const punto = encontrarPuntoInterseccionCalles(items1, items2, cands1[0], cands2[0]);
    if (punto) {
      const roadLabel = `${punto.nombre1} y ${punto.nombre2}`;
      return [
        {
          lat: String(punto.lat),
          lon: String(punto.lon),
          display_name: `${roadLabel}, ${punto.city}`,
          address: {
            road: roadLabel,
            city: punto.city,
            state: 'Buenos Aires',
          },
          isIntersection: true,
          provider: 'osm-intersection',
        },
      ];
    }
  }

  // Respaldo geométrico sobre Av. Antonio de Tomaso (calles pares 30..2 y 500..580)
  const n1 = esCalleNumeradaDeTomaso(inter.calle1);
  const n2 = esCalleNumeradaDeTomaso(inter.calle2);
  const esTomaso1 = /tomaso/i.test(inter.calle1);
  const esTomaso2 = /tomaso/i.test(inter.calle2);
  const numEnTomaso = esTomaso1 && n2 !== null ? n2 : esTomaso2 && n1 !== null ? n1 : null;
  if (numEnTomaso !== null) {
    const cruce = estimarCruceEnTomaso(numEnTomaso);
    const roadLabel = `Calle ${numEnTomaso} y Avenida Antonio de Tomaso`;
    return [
      {
        lat: String(cruce.lat),
        lon: String(cruce.lon),
        display_name: `${roadLabel}, Chivilcoy`,
        address: {
          road: roadLabel,
          city: 'Chivilcoy',
          state: 'Buenos Aires',
        },
        isIntersection: true,
        provider: 'tomaso-grid',
      },
    ];
  }

  return [];
}

function extraerLadoSalida(raw: string): { querySinLado: string; ladoSalida: 'derecha' | 'izquierda' | null } {
  const texto = (raw || '').trim();
  const match = texto.match(
    /\b(?:(?:hacia|a)\s+la\s+|mano\s+|lado\s+|sentido\s+)?(derecha|der\.?|izquierda|izq\.?)(?:\s+saliendo(?:\s+del\s+centro)?)?\b/i
  );
  if (!match) return { querySinLado: texto, ladoSalida: null };
  const ladoSalida = /^der/i.test(match[1]) ? 'derecha' : 'izquierda';
  const querySinLado = texto
    .replace(match[0], ' ')
    .replace(/\s*,\s*,+/g, ',')
    .replace(/\s+/g, ' ')
    .replace(/^,\s*|,\s*$/g, '')
    .trim();
  return { querySinLado, ladoSalida };
}

function puntoMedioItemGeo(item: any): { lat: number; lon: number } | null {
  const lines = extraerLineStringsGeoJson(item);
  if (lines.length > 0 && lines[0].length > 0) {
    const pts = lines.flat();
    let sumLon = 0;
    let sumLat = 0;
    for (const [lon, lat] of pts) {
      sumLon += lon;
      sumLat += lat;
    }
    return { lon: sumLon / pts.length, lat: sumLat / pts.length };
  }
  const lat = parseFloat(item?.lat);
  const lon = parseFloat(item?.lon);
  if (isNaN(lat) || isNaN(lon)) return null;
  return { lat, lon };
}

function esCalleNumeradaDeTomaso(raw: string): number | null {
  const m = (raw || '').trim().match(/^(?:(?:calle|c\.?|av(?:enida)?\.?)\s+)?(\d{1,3})$/i);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!Number.isFinite(n) || n % 2 !== 0) return null;
  if ((n >= 2 && n <= 30) || (n >= 500 && n <= 580)) return n;
  return null;
}

function estimarCruceEnTomaso(n: number): { lat: number; lon: number } {
  // Referencia real en OSM: Calle 500 (-34.880651, -60.039984) -> Calle 530 (-34.870705, -60.052754)
  const idx = n >= 500 ? (n - 500) / 2 : -(n / 2);
  return {
    lat: -34.880651 + idx * 0.00066307,
    lon: -60.039984 - idx * 0.00085133,
  };
}

function ladoRespectoTomaso(pt: { lat: number; lon: number }): 'derecha' | 'izquierda' {
  // Vector saliendo del centro por Av. Antonio de Tomaso (SE -> NO)
  const baseLat = -34.880651;
  const baseLon = -60.039984;
  const cosLat = Math.cos((baseLat * Math.PI) / 180);
  const vx = -0.00085133 * cosLat;
  const vy = 0.00066307;
  const wx = (pt.lon - baseLon) * cosLat;
  const wy = pt.lat - baseLat;
  return vx * wy - vy * wx < 0 ? 'derecha' : 'izquierda';
}

function crearTramoSinteticoTomaso(n: number, lado: 'derecha' | 'izquierda'): any {
  const cruce = estimarCruceEnTomaso(n);
  const sign = lado === 'derecha' ? 1 : -1;
  // Perpendicular a Av. Antonio de Tomaso: (+NE derecha / -SO izquierda)
  const dLatPerKm = 0.00652 * sign;
  const dLonPerKm = 0.00754 * sign;
  const pinLat = cruce.lat + 0.25 * dLatPerKm;
  const pinLon = cruce.lon + 0.25 * dLonPerKm;
  return {
    lat: String(pinLat),
    lon: String(pinLon),
    name: `Calle ${n}`,
    address: { road: `Calle ${n}`, city: 'Chivilcoy', state: 'Buenos Aires' },
    geojson: {
      type: 'LineString',
      coordinates: [
        [cruce.lon, cruce.lat],
        [cruce.lon + 0.5 * dLonPerKm, cruce.lat + 0.5 * dLatPerKm],
        [cruce.lon + 1.0 * dLonPerKm, cruce.lat + 1.0 * dLatPerKm],
      ],
    },
    provider: 'tomaso-grid',
  };
}

function clasificarTramosPorLadoSalida(items: any[], numTomaso: number | null = null): {
  derechaItem: any | null;
  izquierdaItem: any | null;
  tieneAmbosLados: boolean;
} {
  const conPunto = items
    .map((item) => ({ item, pt: puntoMedioItemGeo(item) }))
    .filter((x): x is { item: any; pt: { lat: number; lon: number } } => Boolean(x.pt));

  if (conPunto.length === 0) return { derechaItem: null, izquierdaItem: null, tieneAmbosLados: false };
  if (conPunto.length === 1) {
    if (numTomaso !== null) {
      const ladoReal = ladoRespectoTomaso(conPunto[0].pt);
      return {
        derechaItem: ladoReal === 'derecha' ? conPunto[0].item : null,
        izquierdaItem: ladoReal === 'izquierda' ? conPunto[0].item : null,
        tieneAmbosLados: false,
      };
    }
    return { derechaItem: conPunto[0].item, izquierdaItem: conPunto[0].item, tieneAmbosLados: false };
  }

  // Centro geométrico de Chivilcoy (Plaza 25 de Mayo)
  const centerLat = -34.8957;
  const centerLon = -60.0189;
  const cosLat = Math.cos((centerLat * Math.PI) / 180);

  let sumX = 0;
  let sumY = 0;
  for (const { pt } of conPunto) {
    sumX += (pt.lon - centerLon) * cosLat;
    sumY += pt.lat - centerLat;
  }
  const vx = sumX / conPunto.length;
  const vy = sumY / conPunto.length;

  const conCross = conPunto.map(({ item, pt }) => {
    const wx = (pt.lon - centerLon) * cosLat;
    const wy = pt.lat - centerLat;
    // Producto cruzado 2D (Eje X=Este, Y=Norte): < 0 es derecha saliendo del centro, > 0 es izquierda
    const cross = vx * wy - vy * wx;
    return { item, pt, cross };
  });

  conCross.sort((a, b) => a.cross - b.cross);
  const masDerecha = conCross[0];
  const masIzquierda = conCross[conCross.length - 1];
  const distKm = haversineDistanceKm(masDerecha.pt.lat, masDerecha.pt.lon, masIzquierda.pt.lat, masIzquierda.pt.lon);
  const tieneAmbosLados = masDerecha.cross < 0 && masIzquierda.cross > 0 && distKm >= 0.15;

  return {
    derechaItem: masDerecha.item,
    izquierdaItem: masIzquierda.item,
    tieneAmbosLados,
  };
}

/** ¿El resultado de OSM es exactamente lo que se buscó? */
export function esResultadoOsmExacto(item: any, consulta: string): boolean {
  const { querySinLado } = extraerLadoSalida(consulta);
  const consultaLimpia = querySinLado || consulta;
  if (parsearInterseccion(consultaLimpia)) {
    return Boolean(item?.isIntersection);
  }
  const m = consultaLimpia.trim().match(/^(.*?)\s+(\d{1,5})(?:\s*,.*)?$/);
  const claves = palabrasClave(m ? m[1] : consultaLimpia);
  if (claves.length === 0) return false;
  const texto = normalizarTextoBusqueda(textoDelResultado(item));
  const coincide = claves.every((c) => texto.includes(c));
  if (!coincide) return false;
  // Con altura: OSM tiene que tener esa misma altura cargada (si no, el pin caería en cualquier punto de la calle)
  if (m) return alturaReal(item) === m[2];
  return true;
}

function cercaDeChivilcoy(item: any): boolean {
  const lat = parseFloat(item?.lat);
  const lon = parseFloat(item?.lon);
  if (isNaN(lat) || isNaN(lon)) return false;
  return haversineDistanceKm(DEFAULT_BASE_LAT, DEFAULT_BASE_LON, lat, lon) <= 35;
}

/** Arma el texto de la sugerencia (con la altura escrita si OSM solo tiene la calle) */
function prolijarResultadoOsm(item: any, typedHouseNumber?: string): any {
  if (item.provider === 'google') return item;
  const addr = { ...(item.address || {}) };
  if (typedHouseNumber && !addr.house_number && (addr.road || addr.pedestrian || addr.street)) {
    addr.house_number = typedHouseNumber;
  }
  return {
    ...item,
    address: addr,
    display_name: formatSuggestionDisplayName(addr, item.display_name || '', typedHouseNumber, item.name),
  };
}

function analizarConsulta(rawQueryString: string) {
  const { querySinLado, ladoSalida } = extraerLadoSalida(rawQueryString);
  const queryBase = querySinLado || rawQueryString;
  const queryString =
    ladoSalida && /^\d{1,4}(?:\s*,.*)?$/i.test(queryBase) ? `Calle ${queryBase}` : queryBase;
  const interseccion = parsearInterseccion(queryString);
  const sinComa = queryString.split(',')[0].trim();
  const esCalleNumeradaSinAltura = /^(?:calle|c\.?|av\.?|avenida|ruta|rn|rp)\s+\d{1,4}$/i.test(sinComa);
  const esCalleNumerada = esCalleNumeradaSinAltura || /^(?:calle|c\.?|av\.?|avenida)\s+\d{1,4}\b/i.test(sinComa);

  // Extraer altura / número de calle si el usuario lo ingresó (ej: "Sarmiento 340", "Calle 21 350", "Junin 15")
  // Nunca interpretar el segundo término de una intersección ("10 y 21") ni el número de una calle numerada ("Calle 21") como altura.
  const houseNumMatch =
    !interseccion && !esCalleNumeradaSinAltura
      ? queryString.match(/^(.*?)\s+(?:al\s+)?(\d{1,5})(?:\s*,.*)?$/i)
      : null;
  const candidateStreet = houseNumMatch ? houseNumMatch[1].trim() : '';
  const isStreetPrefixOnly = /^(?:calle|c\.?|av\.?|avenida|ruta|rn|rp)$/i.test(candidateStreet);
  const streetOnly = houseNumMatch && !isStreetPrefixOnly ? candidateStreet : '';
  const typedHouseNumber = houseNumMatch && !isStreetPrefixOnly ? houseNumMatch[2] : undefined;

  // Calles céntricas de Chivilcoy homónimas a ciudades (ej: "Junín 15", "25 de Mayo 300", "Alberti 120")
  // NO deben interpretarse como viaje interurbano cuando incluyen altura sin coma/provincia.
  const hasCityConstraint =
    /,/g.test(queryString) ||
    /chivilcoy|buenos\s+aires|caba|capital\s+federal|federal|ezeiza|retiro|aeroparque/i.test(queryString) ||
    (!typedHouseNumber &&
      !interseccion &&
      /bragado|alberti|suipacha|moquehu[aá]|gorostiaga|chacabuco|25\s+de\s+mayo|9\s+de\s+julio|jun[ií]n|luj[aá]n|mercedes|la\s+plata|saladillo|lobos|navarro|roque\s+p[eé]rez|san\s+andres\s+de\s+giles/i.test(
        queryString
      ));
  const mencionaChivilcoy = /chivilcoy/i.test(queryString);
  const viewboxParam = !hasCityConstraint || mencionaChivilcoy ? 'viewbox=-60.55,-34.55,-59.35,-35.20' : '';

  // Si el usuario escribió solo el nombre de una localidad bonaerense (ej. "Bragado"),
  // agregar ", Buenos Aires, Argentina" para evitar confusiones con calles homónimas en Chivilcoy.
  const esSoloLocalidadRegional =
    !queryString.includes(',') &&
    !typedHouseNumber &&
    !interseccion &&
    /^(bragado|alberti|suipacha|moquehu[aá]|gorostiaga|chacabuco|25\s+de\s+mayo|9\s+de\s+julio|jun[ií]n|luj[aá]n|mercedes|saladillo|lobos|navarro|roque\s+p[eé]rez|la\s+plata|ezeiza)$/i.test(
      queryString
    );

  const primaryQuery = esSoloLocalidadRegional
    ? `${queryString}, Buenos Aires, Argentina`
    : hasCityConstraint
    ? queryString
    : `${queryString}, Chivilcoy`;

  return {
    queryString,
    ladoSalida,
    esCalleNumerada,
    esCalleNumeradaSinAltura,
    interseccion,
    streetOnly,
    typedHouseNumber,
    hasCityConstraint,
    mencionaChivilcoy,
    viewboxParam,
    esSoloLocalidadRegional,
    primaryQuery,
  };
}

/**
 * Cuando OSM conoce la calle en Chivilcoy pero no la altura exacta, interpola la posición
 * aproximada a lo largo de la traza de la calle (~125 m por cada 100 números desde el centro)
 * para evitar que todas las direcciones sin altura colapsen al centro de la ciudad.
 */
export function interpolarAlturaEnCalleChivilcoy(item: any, typedHouseNumber?: string): any {
  if (!typedHouseNumber || !item || alturaReal(item) === typedHouseNumber) return item;
  const num = parseInt(typedHouseNumber, 10);
  if (!Number.isFinite(num) || num <= 0 || num > 4000) return item;
  if (!cercaDeChivilcoy(item)) return item;
  if (item.geojson?.type !== 'LineString' || !Array.isArray(item.geojson.coordinates) || item.geojson.coordinates.length < 2) {
    return item;
  }

  const rawCoords: Array<[number, number]> = item.geojson.coordinates.filter(
    (c: any) => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number'
  );
  if (rawCoords.length < 2) return item;

  const dFirst = haversineDistanceKm(DEFAULT_BASE_LAT, DEFAULT_BASE_LON, rawCoords[0][1], rawCoords[0][0]);
  const dLast = haversineDistanceKm(
    DEFAULT_BASE_LAT,
    DEFAULT_BASE_LON,
    rawCoords[rawCoords.length - 1][1],
    rawCoords[rawCoords.length - 1][0]
  );
  const coords = dLast < dFirst ? [...rawCoords].reverse() : rawCoords;
  const distStart = Math.min(dFirst, dLast);

  // En Chivilcoy cada cuadra (~100 números) mide ~125 metros.
  // Si la calle arranca fuera del casco céntrico (>= 350 m del centro), su numeración 0..100 empieza en la avenida (coords[0]).
  const targetDistKm = Math.min(3.5, (num / 100) * 0.125);
  let remainingKm = distStart >= 0.35 ? targetDistKm : Math.max(0, targetDistKm - distStart);

  let targetLat = coords[0][1];
  let targetLon = coords[0][0];
  let reached = remainingKm === 0;

  if (!reached) {
    let accum = 0;
    for (let i = 0; i < coords.length - 1; i++) {
      const [lon1, lat1] = coords[i];
      const [lon2, lat2] = coords[i + 1];
      const segLen = haversineDistanceKm(lat1, lon1, lat2, lon2);
      if (segLen <= 0) continue;
      if (accum + segLen >= remainingKm) {
        const t = (remainingKm - accum) / segLen;
        targetLat = lat1 + (lat2 - lat1) * t;
        targetLon = lon1 + (lon2 - lon1) * t;
        reached = true;
        break;
      }
      accum += segLen;
    }

    if (!reached) {
      const extraKm = remainingKm - accum;
      const [startLon, startLat] = coords[0];
      const [endLon, endLat] = coords[coords.length - 1];
      const segTotal = haversineDistanceKm(startLat, startLon, endLat, endLon);
      if (segTotal > 0.01) {
        const dBaseEnd = haversineDistanceKm(DEFAULT_BASE_LAT, DEFAULT_BASE_LON, endLat, endLon);
        const maxExtra = Math.max(0, Math.min(extraKm, 3.5 - dBaseEnd));
        const ratio = maxExtra / segTotal;
        targetLat = endLat + (endLat - startLat) * ratio;
        targetLon = endLon + (endLon - startLon) * ratio;
      } else {
        targetLat = endLat;
        targetLon = endLon;
      }
    }
  }

  return {
    ...item,
    lat: String(targetLat),
    lon: String(targetLon),
  };
}

/**
 * Solo OpenStreetMap (nunca Google). `soloPhoton` para las sugerencias mientras se escribe:
 * Nominatim no permite usarse letra por letra.
 * Devuelve los resultados y si alguno es exacto.
 */
export async function buscarDireccionesOsm(
  rawQuery: string,
  limit = 5,
  opciones: { soloPhoton?: boolean } = {}
): Promise<{ data: any[]; exacta: boolean }> {
  const queryString = (rawQuery || '').trim();
  if (queryString.length < 3) return { data: [], exacta: false };

  const q = analizarConsulta(queryString);
  const knownMatches = buscarLugaresConocidos(queryString);
  // En Chivilcoy (o sin otra ciudad escrita) solo valen resultados cercanos: evita homónimos a 150 km
  const local = (lista: any[]) => (q.hasCityConstraint && !q.mencionaChivilcoy ? lista : lista.filter(cercaDeChivilcoy));
  const hayExacto = (lista: any[]) => knownMatches.length > 0 || lista.some((i) => esResultadoOsmExacto(i, queryString));

  // Intersecciones / esquinas (ej: "10 y 21", "Sarmiento y Calle 21", "Calle 10 esq 21"):
  // calcular el cruce real entre las trazas de ambas calles en OSM (con caché de trazas para autocompletado).
  if (q.interseccion) {
    const interMatches = await buscarInterseccionOsm(q.interseccion, q.viewboxParam, local);
    if (interMatches.length > 0) {
      return { data: interMatches.slice(0, limit), exacta: true };
    }
    // Si es una intersección y no pudimos cruzar ambas calles en OSM, no devolver calles al azar de Photon
    return { data: knownMatches.slice(0, limit), exacta: knownMatches.length > 0 };
  }
  // Calles numeradas con sentido derecha/izquierda saliendo del centro (ej: "Calle 508 derecha", "510 izq", "Calle 510")
  if (q.ladoSalida || (q.esCalleNumeradaSinAltura && !q.hasCityConstraint)) {
    const calleNombre = q.streetOnly || q.queryString.split(',')[0].trim();
    const numTomaso = esCalleNumeradaDeTomaso(calleNombre);
    const candidatos = expandirNombreCalleChivilcoy(calleNombre);
    const tramos = await buscarCallesParaInterseccion(candidatos, 'Chivilcoy', q.viewboxParam, local);
    if (tramos.length > 0 || numTomaso !== null) {
      const clasif = clasificarTramosPorLadoSalida(tramos, numTomaso);
      const derechaItem = clasif.derechaItem ?? (numTomaso !== null ? crearTramoSinteticoTomaso(numTomaso, 'derecha') : null);
      const izquierdaItem =
        clasif.izquierdaItem ?? (numTomaso !== null ? crearTramoSinteticoTomaso(numTomaso, 'izquierda') : null);
      const tieneAmbosLados = clasif.tieneAmbosLados || (numTomaso !== null && Boolean(derechaItem && izquierdaItem));

      const formatearConLado = (baseItem: any, lado: 'derecha' | 'izquierda' | null) => {
        const conAltura = q.typedHouseNumber ? interpolarAlturaEnCalleChivilcoy(baseItem, q.typedHouseNumber) : baseItem;
        const prolijo = prolijarResultadoOsm(conAltura, q.typedHouseNumber);
        if (!lado) return prolijo;
        const etiquetaLado = lado === 'derecha' ? 'Derecha saliendo del centro' : 'Izquierda saliendo del centro';
        const roadBase = prolijo.address?.road || nombreCalleDesdeItemOsm(baseItem, calleNombre);
        const numPart = q.typedHouseNumber ? ` ${q.typedHouseNumber}` : '';
        const city = prolijo.address?.city || 'Chivilcoy';
        return {
          ...prolijo,
          ladoSalida: lado,
          display_name: `${roadBase}${numPart} (${etiquetaLado}), ${city}`,
        };
      };

      if (q.ladoSalida) {
        const elegido = q.ladoSalida === 'derecha' ? derechaItem : izquierdaItem;
        if (elegido) {
          return { data: [formatearConLado(elegido, q.ladoSalida)], exacta: true };
        }
      } else if (tieneAmbosLados && derechaItem && izquierdaItem) {
        return {
          data: [formatearConLado(derechaItem, 'derecha'), formatearConLado(izquierdaItem, 'izquierda')].slice(0, limit),
          exacta: !q.typedHouseNumber,
        };
      }
    }
  }

  const filtrarAlturaErronea = (lista: any[]) => {
    if (!q.typedHouseNumber) return lista;
    const filtrados = lista.filter((i) => {
      const alt = alturaReal(i);
      return !alt || alt === q.typedHouseNumber;
    });
    return filtrados.length > 0 ? filtrados : lista;
  };

  // Photon primero: rápido y con buena numeración en el centro
  let data = filtrarAlturaErronea(local(await fetchPhotonFallback(q.primaryQuery, limit)));

  if (!hayExacto(data) && !opciones.soloPhoton) {
    let nominatim = filtrarAlturaErronea(
      local(await fetchNominatimList(q.primaryQuery, limit, q.viewboxParam, Boolean(q.typedHouseNumber)))
    );
    // Si el usuario incluyó coma en un lugar/institución, reintentar sin comas (Nominatim resuelve mejor los POI)
    if (nominatim.length === 0 && q.primaryQuery.includes(',')) {
      const sinComas = q.primaryQuery.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
      nominatim = filtrarAlturaErronea(
        local(await fetchNominatimList(sinComas, limit, q.viewboxParam, Boolean(q.typedHouseNumber)))
      );
    }
    if (hayExacto(nominatim) || data.length === 0) data = nominatim;
  }

  // Sin nada, o sin altura exacta en Chivilcoy cuando no es autocompletado: buscar la traza de la calle para interpolar
  const necesitaTrazaCalle =
    q.streetOnly.length >= 3 &&
    (data.length === 0 || (!opciones.soloPhoton && Boolean(q.typedHouseNumber) && !hayExacto(data)));

  if (necesitaTrazaCalle) {
    const calle = q.hasCityConstraint ? q.streetOnly : `${q.streetOnly}, Chivilcoy`;
    if (data.length === 0) {
      data = filtrarAlturaErronea(local(await fetchPhotonFallback(calle, limit, q.typedHouseNumber)));
    }
    if (!opciones.soloPhoton) {
      const nomLimit = q.typedHouseNumber ? Math.max(limit, 5) : limit;
      const nomCalle = filtrarAlturaErronea(
        local(await fetchNominatimList(calle, nomLimit, q.viewboxParam, Boolean(q.typedHouseNumber)))
      );
      if (nomCalle.length > 0) {
        if (q.typedHouseNumber) {
          nomCalle.sort((a, b) => {
            const lenA = a?.geojson?.type === 'LineString' && Array.isArray(a.geojson.coordinates) ? a.geojson.coordinates.length : 0;
            const lenB = b?.geojson?.type === 'LineString' && Array.isArray(b.geojson.coordinates) ? b.geojson.coordinates.length : 0;
            return lenB - lenA;
          });
        }
        data = nomCalle;
      }
    }
  }

  const exacta = hayExacto(data);
  const esChivilcoy = !q.hasCityConstraint || q.mencionaChivilcoy;
  // Los exactos primero
  const ordenados = [
    ...data.filter((i) => esResultadoOsmExacto(i, queryString)),
    ...data.filter((i) => !esResultadoOsmExacto(i, queryString)),
  ].map((i) => {
    const conAltura = esChivilcoy && q.typedHouseNumber ? interpolarAlturaEnCalleChivilcoy(i, q.typedHouseNumber) : i;
    return prolijarResultadoOsm(conAltura, q.typedHouseNumber);
  });

  const merged = [
    ...knownMatches,
    ...ordenados.filter((d: any) => !knownMatches.some((k) => k.lat === String(d.lat) && k.lon === String(d.lon))),
  ].slice(0, limit);

  return { data: merged, exacta };
}

/**
 * Búsqueda completa para la central y para ubicar origen/destino al calcular el precio:
 * OpenStreetMap primero y Google solo si OSM no la tiene exacta.
 */
export async function searchNominatimCached(
  rawQuery: string,
  limit = 5,
  opciones: { permitirGoogle?: boolean } = {}
): Promise<any[]> {
  const queryString = (rawQuery || '').trim();
  if (!queryString || queryString.length < 3) return [];
  // Rutas públicas (sin sesión) no usan Google: cualquiera podría gastar la cuota
  const permitirGoogle = opciones.permitirGoogle !== false;

  const cacheKey = `${permitirGoogle ? 'g' : 'o'}:${limit}:${queryString.toLowerCase()}`;
  const ahora = Date.now();
  const cached = geocodeSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > ahora) {
    return cached.data;
  }

  // Deduplicar peticiones simultáneas idénticas en hora pico
  const inFlight = geocodeInFlightMap.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const fetchPromise = (async () => {
    try {
      const osm = await buscarDireccionesOsm(queryString, limit);
      let finalData = osm.data;

      if (!osm.exacta && permitirGoogle && hasGoogleMapsKey()) {
        const q = analizarConsulta(queryString);
        const googleRes = await searchGooglePlaces(
          q.esSoloLocalidadRegional ? `${queryString}, Buenos Aires, Argentina` : queryString,
          limit,
          q.hasCityConstraint || q.esSoloLocalidadRegional
        );
        if (Array.isArray(googleRes) && googleRes.length > 0) finalData = googleRes.slice(0, limit);
      }

      if (finalData.length > 0) {
        if (geocodeSearchCache.size >= 1500) {
          const oldestKey = geocodeSearchCache.keys().next().value;
          if (oldestKey) geocodeSearchCache.delete(oldestKey);
        }
        geocodeSearchCache.set(cacheKey, {
          data: finalData,
          expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS,
        });
      }
      return finalData;
    } finally {
      geocodeInFlightMap.delete(cacheKey);
    }
  })();

  geocodeInFlightMap.set(cacheKey, fetchPromise);
  return fetchPromise;
}

export async function geocodeAddressInternal(query: string): Promise<{ lat: number; lon: number } | null> {
  try {
    const data = await searchNominatimCached(query, 1);
    if (data && data.length > 0 && data[0].lat && data[0].lon) {
      return { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon) };
    }
    return null;
  } catch (e) {
    return null;
  }
}
