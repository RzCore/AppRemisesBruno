import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';
import bcrypt from 'bcryptjs';
import { batchDispatchService } from '../services/batchDispatchService';
import { checkAgenciaEstado } from '../services/agencyScheduleService';
import { buscarLugaresChivilcoy } from '../lib/lugaresChivilcoy';
import { calcularAjusteOrigenRemoto, calcularDistanciaRutaKm, calcularMinimoPorAnillo, calcularPrecioTarifaNormal, detectarPeajesEnRecorrido, DEFAULT_BASE_LAT, DEFAULT_BASE_LON, redondearKmArt, redondearPrecioMultiplo100, UMBRAL_LARGA_DISTANCIA_KM } from '../lib/pricingUtils';
import { calcularVehiculosPorPasajeros } from '../lib/passengerUtils';
import { calcularRutaAsfaltada } from '../lib/routingUtils';
import { hasGoogleMapsKey, searchGooglePlaces } from '../lib/googleMapsUtils';
import { verificarBloqueoMutuoDb } from '../lib/blockingUtils';
import { enviarAvisoViajeAsignadoOffline } from '../services/driverAssignmentNotificationService';
import { getLiveGpsSnapshot } from '../lib/socket';
import { getDuenioRemiseriasInfo } from '../lib/duenioLookupCache';
import { getStartOfTodayArgentina } from './liquidacionController';
import { getCoordinadorByUserId, getRemiseriaCached, invalidateRemiseriaCache } from '../lib/coordinadorLookupCache';
import { esViajeProgramado, limiteViajeVigente } from '../lib/viajesAsignados';
import { SELECT_TARIFA_EMPRESA, aplicaTarifaEmpresa, precioEmpresaParaDistancia, tarifasChofer } from '../lib/tarifaEmpresa';
import { calcularPrecioEmpresaViaje } from '../services/precioEmpresaService';

const SOLO_LETRAS_REGEX = /^[a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]+$/;

function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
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

const GEOCODE_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas en memoria
const geocodeSearchCache = new Map<string, { data: any[]; expiresAt: number }>();
const geocodeInFlightMap = new Map<string, Promise<any[]>>();
const osrmDistanceCache = new Map<string, { distanceKm: number; expiresAt: number }>();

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

function normalizarTextoBusqueda(str: string): string {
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
  includeGeoJson = false
): Promise<any[]> {
  try {
    const viewboxSuffix = viewboxParam ? `&${viewboxParam}&bounded=0` : '';
    const geoJsonSuffix = includeGeoJson ? '&polygon_geojson=1' : '';
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
      qParam
    )}&countrycodes=ar&limit=${limit}&addressdetails=1${viewboxSuffix}${geoJsonSuffix}`;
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

function expandirNombreCalleChivilcoy(raw: string): string[] {
  const clean = (raw || '').trim();
  if (!clean) return [];
  if (/^\d{1,3}$/.test(clean)) {
    return [`Calle ${clean}`, `Avenida ${clean}`];
  }
  const cMatch = clean.match(/^c\.?\s*(\d{1,3})$/i);
  if (cMatch) {
    return [`Calle ${cMatch[1]}`, `Avenida ${cMatch[1]}`];
  }
  const calleMatch = clean.match(/^calle\s+(\d{1,3})$/i);
  if (calleMatch) {
    return [`Calle ${calleMatch[1]}`, `Avenida ${calleMatch[1]}`];
  }
  const avMatch = clean.match(/^av(?:enida)?\.?\s+(\d{1,3})$/i);
  if (avMatch) {
    return [`Avenida ${avMatch[1]}`, `Calle ${avMatch[1]}`];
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

async function buscarCallesParaInterseccion(
  candidatos: string[],
  cityPart: string,
  viewboxParam: string,
  filtrarLocal: (lista: any[]) => any[]
): Promise<any[]> {
  for (const cand of candidatos) {
    const qStr = `${cand}, ${cityPart}`;
    const res = filtrarLocal(await fetchNominatimList(qStr, 8, viewboxParam, true));
    const conLinea = res.filter((it) => extraerLineStringsGeoJson(it).length > 0);
    if (conLinea.length > 0) return conLinea;
  }
  return [];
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
  const [items1, items2] = await Promise.all([
    buscarCallesParaInterseccion(cands1, cityPart, viewboxParam, filtrarLocal),
    buscarCallesParaInterseccion(cands2, cityPart, viewboxParam, filtrarLocal),
  ]);

  if (items1.length === 0 || items2.length === 0) return [];

  const punto = encontrarPuntoInterseccionCalles(items1, items2, cands1[0], cands2[0]);
  if (!punto) return [];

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

/** ¿El resultado de OSM es exactamente lo que se buscó? */
export function esResultadoOsmExacto(item: any, consulta: string): boolean {
  if (parsearInterseccion(consulta)) {
    return Boolean(item?.isIntersection);
  }
  const m = consulta.trim().match(/^(.*?)\s+(\d{1,5})(?:\s*,.*)?$/);
  const claves = palabrasClave(m ? m[1] : consulta);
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

function analizarConsulta(queryString: string) {
  const interseccion = parsearInterseccion(queryString);
  const sinComa = queryString.split(',')[0].trim();
  const esCalleNumeradaSinAltura = /^(?:calle|c\.?|av\.?|avenida|ruta|rn|rp)\s+\d{1,4}$/i.test(sinComa);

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

  // En Chivilcoy cada cuadra (~100 números) mide ~125 metros desde los ejes céntricos.
  const targetDistKm = Math.min(3.5, (num / 100) * 0.125);
  let remainingKm = Math.max(0, targetDistKm - distStart);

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
  // calcular el cruce real entre las trazas de ambas calles en OSM.
  if (q.interseccion && !opciones.soloPhoton) {
    const interMatches = await buscarInterseccionOsm(q.interseccion, q.viewboxParam, local);
    if (interMatches.length > 0) {
      return { data: interMatches.slice(0, limit), exacta: true };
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

async function geocodeAddressInternal(query: string): Promise<{ lat: number; lon: number } | null> {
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

export async function resolveRemiseriaScope(req: AuthenticatedRequest): Promise<{
  remiseriaId: string;
  remiseria: any;
  userEmail: string;
} | null> {
  const userId = req.user?.id;
  const rol = req.user?.rol;
  if (!userId) return null;

  const requestedId =
    (req.body?.remiseriaId && String(req.body.remiseriaId).trim()) ||
    (req.query?.remiseriaId && String(req.query.remiseriaId).trim()) ||
    null;

  const coord = await getCoordinadorByUserId(userId);
  const coordRemiseria = coord ? await getRemiseriaCached(coord.remiseriaId) : null;
  if (coord && coordRemiseria) {
    return {
      remiseriaId: coord.remiseriaId,
      remiseria: coordRemiseria,
      userEmail: coord.email || req.user?.email || 'coordinador@remisesbruno.com',
    };
  }

  if (rol === 'DUENIO') {
    const duenioInfo = await getDuenioRemiseriasInfo(userId);
    const ids = duenioInfo?.remiseriaIds || [];
    const targetId = requestedId && ids.includes(requestedId) ? requestedId : ids[0] || null;
    if (targetId) {
      const rem = await prisma.remiseria.findUnique({ where: { id: targetId } });
      if (rem) {
        return {
          remiseriaId: rem.id,
          remiseria: rem,
          userEmail: req.user?.email || 'duenio@remisesbruno.com',
        };
      }
    }
  }

  if (rol === 'ADMIN') {
    const rem = requestedId
      ? await prisma.remiseria.findUnique({ where: { id: requestedId } })
      : (await prisma.remiseria.findFirst({ where: { estado: true } })) ||
        (await prisma.remiseria.findFirst());
    if (rem) {
      return {
        remiseriaId: rem.id,
        remiseria: rem,
        userEmail: req.user?.email || 'admin@remisesbruno.com',
      };
    }
  }

  return null;
}

export const coordinatorDashboardController = {
  // Obtener viajes en curso (incluye asignados/en camino/en curso)
  async getViajesEnCurso(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para el usuario'
        });
      }

      const viajes = await prisma.viaje.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          estado: {
            in: ['ACEPTADO', 'EN_CAMINO', 'EN_CURSO']
          }
        },
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true
                }
              }
            }
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true
            }
          },
          artEmpresa: { omit: { portalExternoPasswordEnc: true } }
        },
        orderBy: {
          fecha: 'desc'
        }
      });

      res.json({
        success: true,
        data: viajes
      });
    } catch (error) {
      console.error('Error getting viajes en curso:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener viajes finalizados y anulados (historial)
  async getViajesHistorial(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      let remiseriaId: string | null = null;
      const coordinador = await getCoordinadorByUserId(coordinadorId);
      if (coordinador) {
        remiseriaId = coordinador.remiseriaId;
      } else if ((req.user as any)?.remiseriaId) {
        remiseriaId = (req.user as any).remiseriaId;
      }

      if (!remiseriaId) {
        return res.status(404).json({
          success: false,
          message: 'Coordinador o remisería no encontrada'
        });
      }

      const { estado, fechaDesde, fechaHasta, limit, choferId, vehiculoId } = req.query;

      const whereClause: any = {
        remiseriaId,
        estado: {
          in: ['COMPLETADO', 'CANCELADO', 'IMPAGO']
        }
      };

      if (estado && typeof estado === 'string' && ['COMPLETADO', 'CANCELADO', 'IMPAGO'].includes(estado.toUpperCase())) {
        whereClause.estado = estado.toUpperCase();
      }

      if (choferId && typeof choferId === 'string' && choferId.trim() !== '') {
        whereClause.choferId = choferId.trim();
      }

      if (vehiculoId && typeof vehiculoId === 'string' && vehiculoId.trim() !== '') {
        whereClause.OR = [
          { vehiculoId: vehiculoId.trim() },
          { chofer: { vehiculo: { id: vehiculoId.trim() } } }
        ];
      }

      if (fechaDesde || fechaHasta) {
        whereClause.fecha = {};
        if (fechaDesde && typeof fechaDesde === 'string') {
          whereClause.fecha.gte = new Date(fechaDesde);
        }
        if (fechaHasta && typeof fechaHasta === 'string') {
          const hasta = new Date(fechaHasta);
          if (fechaHasta.length === 10) {
            hasta.setHours(23, 59, 59, 999);
          }
          whereClause.fecha.lte = hasta;
        }
      }

      const take = limit ? Math.min(Number(limit), 1000) : 300;

      const viajes = await prisma.viaje.findMany({
        where: whereClause,
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              numeroChofer: true,
              telefono: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true
                }
              }
            }
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true
            }
          },
          artEmpresa: { omit: { portalExternoPasswordEnc: true } }
        },
        orderBy: {
          fecha: 'desc'
        },
        take
      });

      res.json({
        success: true,
        data: viajes
      });
    } catch (error) {
      console.error('Error getting viajes historial:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener viajes sin asignar
  async getViajesSinAsignar(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para el usuario'
        });
      }

      const viajes = await prisma.viaje.findMany({
        where: {
          estado: 'PENDIENTE',
          OR: [
            { remiseriaId: scope.remiseriaId },
            { clienteId: { not: null } }
          ],
          // Los viajes de ART pendientes de días anteriores ya no le sirven al coordinador:
          // solo se muestran los de hoy (día de Argentina) en adelante.
          AND: [
            { OR: [{ artEmpresaId: null }, { fecha: { gte: getStartOfTodayArgentina() } }] }
          ]
        },
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              vehiculo: true
            }
          },
          vehiculo: true,
          artEmpresa: {
            select: {
              id: true,
              nombre: true
            }
          }
        },
        orderBy: {
          fecha: 'asc'
        }
      });

      res.json({
        success: true,
        data: viajes
      });
    } catch (error) {
      console.error('Error getting viajes sin asignar:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Asignar chofer y vehículo a un viaje pendiente
  async asignarViaje(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { id } = req.params;
      const { choferId, vehiculoId, forzarBloqueo } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      if (!choferId) {
        return res.status(400).json({
          success: false,
          message: 'Debe seleccionar un chofer para asignar el viaje'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'No se encontró una remisería asociada al usuario'
        });
      }

      const viaje = await prisma.viaje.findUnique({
        where: { id },
        include: { cliente: true }
      });

      if (!viaje) {
        return res.status(404).json({
          success: false,
          message: 'Viaje no encontrado'
        });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        include: { vehiculo: true }
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado'
        });
      }

      if (!forzarBloqueo) {
        const bloqueo = await verificarBloqueoMutuoDb({
          remiseriaId: scope.remiseriaId,
          choferId: chofer.id,
          clienteId: viaje.clienteId,
          clienteTelefono: viaje.clienteTelefono || viaje.cliente?.telefono || null,
        });
        if (bloqueo) {
          return res.status(409).json({
            success: false,
            code: 'BLOQUEO_MUTUO_EXISTENTE',
            message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
          });
        }
      }

      const rolAsignador = req.user?.rol || 'COORDINADOR';
      const finalVehiculoId = vehiculoId || chofer.vehiculoId || null;
      // Tanto viajes normales como de ART se ofrecen al chofer: queda PENDIENTE hasta que
      // lo acepte o rechace (recordatorios y aviso al dueño en ofertasDirectasService).
      const updatedViaje = await prisma.viaje.update({
        where: { id },
        data: {
          choferId: chofer.id,
          vehiculoId: finalVehiculoId,
          remiseriaId: scope.remiseriaId,
          estado: 'PENDIENTE',
          asignadoPorRol: rolAsignador,
          ofertaDirectaEn: new Date(),
          ofertaRecordatorioEn: null,
          ofertaAvisoDuenioEn: null,
          clienteNombre: viaje.clienteNombre || (viaje.cliente ? `${viaje.cliente.nombre} ${viaje.cliente.apellido}` : undefined),
          clienteTelefono: viaje.clienteTelefono || viaje.cliente?.telefono || undefined,
          clienteEmail: viaje.clienteEmail || viaje.cliente?.email || undefined
        },
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true,
              isOnline: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true,
                  color: true
                }
              }
            }
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
              color: true
            }
          }
        }
      });

      await prisma.appUsage.create({
        data: {
          userId: coordinadorId,
          userEmail: scope.userEmail,
          action: rolAsignador === 'DUENIO' ? 'DUENIO_ASSIGN_VIAJE' : 'ASSIGN_VIAJE',
          details: JSON.stringify({
            viajeId: updatedViaje.id,
            choferId: chofer.id,
            vehiculoId: finalVehiculoId,
            asignadoPorRol: rolAsignador
          }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null
        }
      });

      // No se lo saca de la Tabla de espera: sale recién cuando acepta el viaje (aceptarViaje)

      const vehAsignado = updatedViaje.vehiculo || updatedViaje.chofer?.vehiculo;
      const nombreChoferAsignado = `${chofer.nombre} ${chofer.apellido}`.trim();
      const marcaAsignada = vehAsignado?.marca || 'Vehículo';
      const modeloAsignado = vehAsignado?.modelo || '';
      const colorAsignado = vehAsignado?.color || 'Color a confirmar';
      const patenteAsignada = vehAsignado?.patente || 'En trámite';
      const autoDescAsignado = `${marcaAsignada} ${modeloAsignado} - Color ${colorAsignado} (Patente ${patenteAsignada})`.trim();

      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io) {
          io.to(scope.remiseriaId).emit('viaje_asignado_directo', {
            choferId: chofer.id,
            asignadoPorRol: rolAsignador,
            viaje: updatedViaje
          });
          io.to(scope.remiseriaId).emit('viaje_estado_actualizado', {
            viajeId: updatedViaje.id,
            estado: 'PENDIENTE',
            choferId: chofer.id,
            asignadoPorRol: rolAsignador,
            esProgramadoArt: Boolean(updatedViaje.artEmpresaId),
            mensaje: 'Viaje ofrecido al chofer, pendiente de aceptación',
            viaje: updatedViaje
          });
        }
      } catch (sErr) {
        console.warn('Socket asignarViaje warning:', sErr);
      }

      // Al pasajero se le avisa recién cuando el chofer acepta en aceptarViaje.
      void nombreChoferAsignado;
      void autoDescAsignado;

      // Notificación al chofer (Push + WhatsApp/Email si desconectado o asignado por el dueño)
      const notificacionChofer = await enviarAvisoViajeAsignadoOffline({
        chofer,
        viaje: updatedViaje,
        asignadoPorRol: rolAsignador,
      });

      res.json({
        success: true,
        data: updatedViaje,
        notificacionChofer,
        message: 'Viaje enviado al chofer (pendiente de aceptación)'
      });
    } catch (error) {
      console.error('Error asignando viaje:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor al asignar el viaje'
      });
    }
  },

  // Actualizar estado de un viaje (EN_CAMINO, EN_CURSO, COMPLETADO, CANCELADO)
  async actualizarEstadoViaje(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { id } = req.params;
      const { estado } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const estadosValidos = ['PENDIENTE', 'ACEPTADO', 'EN_CAMINO', 'EN_CURSO', 'COMPLETADO', 'CANCELADO'];
      if (!estado || !estadosValidos.includes(estado)) {
        return res.status(400).json({
          success: false,
          message: 'Estado de viaje inválido'
        });
      }

      const updatedViaje = await prisma.viaje.update({
        where: { id },
        data: { estado },
        include: {
          cliente: true,
          chofer: { omit: { fotoUrl: true } },
          vehiculo: true
        }
      });

      // Notificación automática por WhatsApp al pasajero según cambio de estado
      try {
        const { whatsappBotService } = await import('../services/whatsappBotService');
        whatsappBotService.notificarCambioEstadoPasajero(updatedViaje, estado).catch(() => {});
      } catch {}

      res.json({
        success: true,
        data: updatedViaje,
        message: `Estado del viaje actualizado a ${estado}`
      });
    } catch (error) {
      console.error('Error actualizando estado de viaje:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener viajes reservados
  async getViajesReservados(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para el usuario'
        });
      }

      // Reservados muestra únicamente reservas de clientes particulares (excluye viajes/reservas de ART)
      const [reservas, remiseriaBase] = await Promise.all([
        prisma.reserva.findMany({
          where: {
            remiseriaId: scope.remiseriaId,
            estado: 'ACTIVA',
            artEmpresaId: null
          },
          include: {
            chofer: {
              select: {
                id: true,
                nombre: true,
                apellido: true,
                telefono: true
              }
            },
            vehiculo: {
              select: {
                id: true,
                patente: true,
                marca: true,
                modelo: true
              }
            }
          },
          orderBy: {
            fechaInicio: 'asc'
          }
        }),
        prisma.remiseria.findUnique({
          where: { id: scope.remiseriaId },
          select: { latitud: true, longitud: true }
        })
      ]);

      const cotizaciones = reservas.length
        ? await prisma.cotizacionLargaDistancia.findMany({
            where: {
              reservaId: { in: reservas.map((r) => r.id) },
              estado: 'ACEPTADA'
            },
            select: { reservaId: true, origenDetallado: true }
          })
        : [];
      const origenDetMap = new Map<string, string>();
      for (const c of cotizaciones) {
        if (c.reservaId && c.origenDetallado) origenDetMap.set(c.reservaId, c.origenDetallado);
      }

      const { calcularAnticipacionReserva } = await import('../services/reservaSchedulerService');
      const reservasConDisparo = reservas.map((r) => ({
        ...r,
        ...calcularAnticipacionReserva({
          origen: r.origen,
          horaInicio: r.horaInicio,
          remiseriaLat: remiseriaBase?.latitud,
          remiseriaLng: remiseriaBase?.longitud,
          origenDetallado: origenDetMap.get(r.id) || null
        })
      }));

      res.json({
        success: true,
        data: reservasConDisparo
      });
    } catch (error) {
      console.error('Error getting reservas:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Crear nuevo viaje
  async createViaje(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const {
        origen,
        destino,
        precio,
        fecha,
        clienteNombre,
        clienteTelefono,
        clienteEmail,
        clienteId,
        prioridad,
        origenDetallado,
        destinoDetallado,
        observaciones,
        choferId,
        vehiculoId,
        artEmpresaId,
        numeroSiniestro,
        metodoPago,
        preferenciaSexoChofer,
        conMascota,
        conSillaRuedas,
        conBaul,
        cantidadPasajeros: rawCantidadPasajeros,
        forzarBloqueo,
        distanciaKm: rawDistanciaKm,
        distanciaKmConPasajero: rawDistanciaKmConPasajero
      } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      let remiseriaIdFinal: string | null = coordinador?.remiseriaId || null;
      const userEmailAudit: string = coordinador?.email || req.user?.email || 'sistema@remisesbruno.com';

      // El Dueño (o Admin) también puede crear viajes desde su módulo sin depender del coordinador
      if (!remiseriaIdFinal && (req.user?.rol === 'DUENIO' || req.user?.rol === 'ADMIN')) {
        const requestedRemiseriaId = req.body?.remiseriaId ? String(req.body.remiseriaId).trim() : null;
        if (req.user.rol === 'DUENIO') {
          const duenio = await prisma.duenio.findUnique({
            where: { userId: coordinadorId },
            include: { remiserias: { select: { remiseriaId: true } } }
          });
          if (duenio) {
            const idsDuenio = duenio.remiserias.map((r) => r.remiseriaId);
            remiseriaIdFinal =
              requestedRemiseriaId && idsDuenio.includes(requestedRemiseriaId)
                ? requestedRemiseriaId
                : idsDuenio[0] || null;
          }
        } else if (requestedRemiseriaId) {
          remiseriaIdFinal = requestedRemiseriaId;
        } else {
          const primeraRem = await prisma.remiseria.findFirst({ select: { id: true } });
          remiseriaIdFinal = primeraRem?.id || null;
        }
      }

      if (!remiseriaIdFinal) {
        return res.status(404).json({
          success: false,
          message: 'No se encontró una remisería asociada al usuario'
        });
      }

      // Validar que el chofer elegido (si lo hay) pertenezca a la misma remisería
      if (choferId && String(choferId).trim() !== '') {
        const choferValido = await prisma.chofer.findFirst({
          where: { id: String(choferId).trim(), remiseriaId: remiseriaIdFinal },
          select: { id: true }
        });
        if (!choferValido) {
          return res.status(400).json({
            success: false,
            message: 'El chofer seleccionado no pertenece a esta remisería'
          });
        }
      }

      let metodoPagoFinal: 'EFECTIVO' | 'TRANSFERENCIA' | 'CUENTA_CORRIENTE' = 'EFECTIVO';
      if (metodoPago === 'CUENTA_CORRIENTE' || metodoPago === 'TRANSFERENCIA' || metodoPago === 'EFECTIVO') {
        metodoPagoFinal = metodoPago;
      } else if (clienteId) {
        const cl = await prisma.cliente.findUnique({
          where: { id: clienteId },
          select: { cuentaCorrienteHabilitada: true }
        });
        if (cl?.cuentaCorrienteHabilitada) {
          metodoPagoFinal = 'CUENTA_CORRIENTE';
        }
      }

      if (metodoPagoFinal === 'CUENTA_CORRIENTE' && !artEmpresaId) {
        if (!clienteId) {
          return res.status(400).json({
            success: false,
            message: 'Para usar Cuenta Corriente debés seleccionar o dar de alta un cliente registrado con cuenta corriente habilitada.'
          });
        }
        const clCta = await prisma.cliente.findUnique({
          where: { id: clienteId },
          select: { id: true, cuentaCorrienteHabilitada: true }
        });
        if (!clCta || !clCta.cuentaCorrienteHabilitada) {
          return res.status(400).json({
            success: false,
            message: 'El cliente seleccionado no tiene habilitada la Cuenta Corriente.'
          });
        }
      }

      let preferenciaSexoFinal = 'INDISTINTO';
      if (preferenciaSexoChofer === 'FEMENINO' || preferenciaSexoChofer === 'MASCULINO' || preferenciaSexoChofer === 'INDISTINTO') {
        preferenciaSexoFinal = preferenciaSexoChofer;
      } else if (clienteId) {
        const clPref = await prisma.cliente.findUnique({
          where: { id: clienteId },
          select: { preferenciaSexoChofer: true }
        });
        if (clPref?.preferenciaSexoChofer) {
          preferenciaSexoFinal = clPref.preferenciaSexoChofer;
        }
      }

      const { cantidadPasajeros, cantidadVehiculos } = calcularVehiculosPorPasajeros(rawCantidadPasajeros);

      // Si el coordinador seleccionó un chofer específico y no envió vehiculoId, resolver el vehículo asignado al chofer
      const choferIdLimpio = choferId && String(choferId).trim() !== '' ? String(choferId).trim() : null;
      let vehiculoIdFinal = vehiculoId && String(vehiculoId).trim() !== '' ? String(vehiculoId).trim() : null;
      let choferAsignadoObj: any = null;
      if (choferIdLimpio) {
        choferAsignadoObj = await prisma.chofer.findUnique({
          where: { id: choferIdLimpio },
          select: {
            id: true,
            nombre: true,
            apellido: true,
            telefono: true,
            email: true,
            isOnline: true,
            vehiculoId: true,
          }
        });
        if (!vehiculoIdFinal && choferAsignadoObj?.vehiculoId) {
          vehiculoIdFinal = choferAsignadoObj.vehiculoId;
        }

        if (!forzarBloqueo) {
          const bloqueo = await verificarBloqueoMutuoDb({
            remiseriaId: remiseriaIdFinal,
            choferId: choferIdLimpio,
            clienteId: clienteId || null,
            clienteTelefono: clienteTelefono || null,
          });
          if (bloqueo) {
            return res.status(409).json({
              success: false,
              code: 'BLOQUEO_MUTUO_EXISTENTE',
              message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
            });
          }
        }
      }

      const rolCreador = req.user?.rol || 'COORDINADOR';

      // Para viajes de ART con chofer asignado se mantiene ACEPTADO (programado).
      // Para viajes normales, queda en PENDIENTE:
      // - con choferId => se oferta directamente a ese chofer en su app (ASIGNADO_DIRECTO)
      // - sin choferId => entra al despacho automático del sistema (Tabla / Cercanía / Encadenado / Lotes)
      const estadoInicial = artEmpresaId && choferIdLimpio ? 'ACEPTADO' : 'PENDIENTE';
      const telefonoLimpio =
        clienteTelefono !== undefined && clienteTelefono !== null && String(clienteTelefono).trim() !== ''
          ? String(clienteTelefono).trim()
          : null;

      // Cliente empresa con tarifa pactada (cuenta corriente): precio aparte para la empresa,
      // viaje.precio queda como lo que gana el chofer
      const precioEmpresa = artEmpresaId
        ? null
        : await calcularPrecioEmpresaViaje({
            clienteId: clienteId || null,
            metodoPago: metodoPagoFinal,
            remiseriaId: remiseriaIdFinal,
            origen,
            destino,
            origenDetallado,
            destinoDetallado,
          });

      const distanciaBody = Number(rawDistanciaKmConPasajero ?? rawDistanciaKm);
      let distanciaKmConPasajeroFinal =
        Number.isFinite(distanciaBody) && distanciaBody > 0 ? Math.round(distanciaBody * 100) / 100 : 0;

      if (distanciaKmConPasajeroFinal <= 0 && origenDetallado && destinoDetallado) {
        const parseCoords = (raw: string) => {
          const parts = String(raw).split(',').map((s) => Number(s.trim()));
          return parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])
            ? { lat: parts[0], lon: parts[1] }
            : null;
        };
        const coordsO = parseCoords(origenDetallado);
        const coordsD = parseCoords(destinoDetallado);
        if (coordsO && coordsD) {
          try {
            const rutaKm = await calcularDistanciaRutaKm(coordsO.lat, coordsO.lon, coordsD.lat, coordsD.lon);
            if (Number.isFinite(rutaKm) && rutaKm > 0) {
              distanciaKmConPasajeroFinal = Math.round(rutaKm * 100) / 100;
            }
          } catch {}
        }
      }

      let precioViajeFinal = parseFloat(precio) || 0;
      if (!artEmpresaId && precioViajeFinal <= 0) {
        const remTarifa = await prisma.remiseria.findUnique({
          where: { id: remiseriaIdFinal },
          select: { bajadaBandera: true, valorKm: true, valorKmRuta: true }
        });
        const bajada = Number(remTarifa?.bajadaBandera) || 3500;
        const vKm = Number(remTarifa?.valorKm) || 1300;
        const vKmRuta = remTarifa?.valorKmRuta ?? Math.round(vKm * 0.75);
        const distCalc = distanciaKmConPasajeroFinal > 0 ? distanciaKmConPasajeroFinal : 1;
        const calcFallback = calcularPrecioTarifaNormal({
          distanciaFacturableKm: distCalc,
          bajadaBandera: bajada,
          valorKm: vKm,
          valorKmRuta: vKmRuta,
        });
        precioViajeFinal = Math.max(bajada, calcFallback.precio);
      }

      const viaje = await prisma.viaje.create({
        data: {
          origen,
          destino,
          precio: precioViajeFinal,
          ...(precioEmpresa !== null ? { precioEmpresa } : {}),
          fecha: new Date(fecha),
          clienteNombre,
          clienteTelefono: telefonoLimpio,
          clienteEmail,
          clienteId: clienteId || null,
          prioridad: prioridad || 'NORMAL',
          preferenciaSexoChofer: preferenciaSexoFinal,
          conMascota: Boolean(conMascota),
          conSillaRuedas: Boolean(conSillaRuedas),
          conBaul: Boolean(conBaul),
          cantidadPasajeros,
          cantidadVehiculos,
          metodoPago: metodoPagoFinal,
          origenDetallado,
          destinoDetallado,
          distanciaKmConPasajero: distanciaKmConPasajeroFinal,
          observaciones,
          choferId: choferIdLimpio,
          vehiculoId: vehiculoIdFinal,
          artEmpresaId: artEmpresaId || null,
          numeroSiniestro: numeroSiniestro ? String(numeroSiniestro).trim() : null,
          remiseriaId: remiseriaIdFinal,
          estado: estadoInicial,
          ...(estadoInicial === 'ACEPTADO' ? { aceptadoEn: new Date() } : {}),
          asignadoPorRol: choferIdLimpio ? rolCreador : null,
          // Asignado por la central a un chofer: queda en cola esperando que acepte o rechace
          ...(choferIdLimpio && !artEmpresaId ? { ofertaDirectaEn: new Date() } : {})
        },
        include: {
          cliente: true,
          artEmpresa: { omit: { portalExternoPasswordEnc: true } },
          chofer: { omit: { fotoUrl: true } },
          vehiculo: true
        }
      });

      // Emitir socket en tiempo real para que los choferes (o el chofer específico elegido) reciban el viaje al instante
      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io && !artEmpresaId) {
          io.to(remiseriaIdFinal).emit('nuevo_viaje_recibido', viaje);
          if (choferIdLimpio) {
            io.to(remiseriaIdFinal).emit('viaje_asignado', {
              choferId: choferIdLimpio,
              asignadoPorRol: rolCreador,
              viaje
            });
            io.to(remiseriaIdFinal).emit('viaje_estado_actualizado', {
              viajeId: viaje.id,
              estado: viaje.estado,
              choferId: choferIdLimpio,
              asignadoPorRol: rolCreador,
              viaje
            });
          }
        }
      } catch {}

      let notificacionChofer = null;
      if (choferIdLimpio && choferAsignadoObj) {
        notificacionChofer = await enviarAvisoViajeAsignadoOffline({
          chofer: choferAsignadoObj,
          viaje,
          asignadoPorRol: rolCreador,
        });
      }

      // Track the action
      await prisma.appUsage.create({
        data: {
          userId: coordinadorId,
          userEmail: userEmailAudit,
          action: req.user?.rol === 'DUENIO' ? 'DUENIO_CREATE_VIAJE' : 'CREATE_VIAJE',
          details: JSON.stringify({ viajeId: viaje.id, choferId: choferIdLimpio, asignadoPorRol: choferIdLimpio ? rolCreador : null }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null
        }
      });

      res.status(201).json({
        success: true,
        data: viaje,
        notificacionChofer,
        message: 'Viaje creado exitosamente'
      });
    } catch (error) {
      console.error('Error creating viaje:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Registrar cliente rápido (al vuelo)
  async createCliente(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const {
        nombre,
        apellido,
        dni,
        telefono,
        email,
        direccion,
        cuentaCorrienteHabilitada,
        remiseriaId: rawRemiseriaId
      } = req.body;

      if (!nombre || !apellido || !dni || !telefono) {
        return res.status(400).json({
          success: false,
          message: 'Campos requeridos faltantes (nombre, apellido, dni, telefono)'
        });
      }

      const direccionFinal = String(direccion || '').trim() || 'Sin especificar';

      const cleanDni = String(dni).replace(/\D/g, '');
      const cleanTel = String(telefono).replace(/\D/g, '');
      const cleanNombre = String(nombre).trim();
      const cleanApellido = String(apellido).trim();

      if (!/^\d{7,8}$/.test(cleanDni)) {
        return res.status(400).json({
          success: false,
          message: 'El DNI debe contener únicamente números (7 u 8 dígitos)'
        });
      }

      if (cleanNombre.length < 2 || !SOLO_LETRAS_REGEX.test(cleanNombre)) {
        return res.status(400).json({
          success: false,
          message: 'El nombre solo puede contener letras'
        });
      }

      if (cleanApellido.length < 2 || !SOLO_LETRAS_REGEX.test(cleanApellido)) {
        return res.status(400).json({
          success: false,
          message: 'El apellido solo puede contener letras'
        });
      }

      if (!/^\d{8,15}$/.test(cleanTel)) {
        return res.status(400).json({
          success: false,
          message: 'El teléfono debe contener únicamente números (al menos 8 dígitos)'
        });
      }

      // Verificar si ya existe un cliente con ese DNI
      const existingCliente = await prisma.cliente.findUnique({
        where: { dni: cleanDni }
      });

      if (existingCliente) {
        return res.status(400).json({
          success: false,
          message: 'El DNI ya está registrado en el sistema'
        });
      }

      // Generar email único si no se provee o verificar el existente
      let finalEmail = email;
      if (!finalEmail) {
        finalEmail = `${cleanDni}@appremises.com`;
      }

      const existingUser = await prisma.user.findUnique({
        where: { email: finalEmail }
      });

      if (existingUser) {
        finalEmail = `${cleanDni}-${Date.now()}@appremises.com`;
      }

      // Password por defecto
      const passwordHash = await bcrypt.hash('RemisDefault123!', 10);

      // Crear el registro de User
      const user = await prisma.user.create({
        data: {
          email: finalEmail,
          passwordHash,
          rol: 'CLIENTE',
          activo: true
        }
      });

      let remiseriaIdCliente: string | null = rawRemiseriaId ? String(rawRemiseriaId).trim() : null;
      if (!remiseriaIdCliente) {
        const coord = await getCoordinadorByUserId(coordinadorId);
        remiseriaIdCliente = coord?.remiseriaId || null;
      }
      if (!remiseriaIdCliente && req.user?.rol === 'DUENIO') {
        const duenio = await prisma.duenio.findUnique({
          where: { userId: coordinadorId },
          include: { remiserias: { select: { remiseriaId: true } } }
        });
        remiseriaIdCliente = duenio?.remiserias?.[0]?.remiseriaId || null;
      }

      const puedeHabilitarCtaCte = req.user?.rol === 'DUENIO' || req.user?.rol === 'ADMIN';

      // Crear el registro de Cliente
      const cliente = await prisma.cliente.create({
        data: {
          nombre: cleanNombre,
          apellido: cleanApellido,
          dni: cleanDni,
          telefono: cleanTel,
          email: finalEmail,
          direccion: direccionFinal,
          fechaNacimiento: new Date('1990-01-01'), // Fecha por defecto
          activo: true,
          userId: user.id,
          ...(remiseriaIdCliente ? { remiseriaId: remiseriaIdCliente } : {}),
          ...(puedeHabilitarCtaCte && cuentaCorrienteHabilitada !== undefined
            ? { cuentaCorrienteHabilitada: Boolean(cuentaCorrienteHabilitada) }
            : {})
        }
      });

      res.status(201).json({
        success: true,
        data: cliente,
        message: 'Cliente registrado exitosamente'
      });
    } catch (error) {
      console.error('Error creating cliente:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Calcular precio estimado basado en origen, destino y tarifas de la remisería
  async calcularPrecio(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { origen, destino, latOrigen, lonOrigen, latDestino, lonDestino, artEmpresaId, clienteId, esViajeLocal, cobrarDesdeBase } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      if (!origen || !destino) {
        return res.status(400).json({
          success: false,
          message: 'Origen y destino son requeridos'
        });
      }

      const coordinador = await prisma.coordinador.findFirst({
        where: { userId: coordinadorId },
        include: { remiseria: true }
      });

      let remiseriaActual = coordinador?.remiseria || null;
      const esDuenioSolicitante = req.user?.rol === 'DUENIO';

      if (!remiseriaActual && (esDuenioSolicitante || req.user?.rol === 'ADMIN')) {
        const requestedRemiseriaId = req.body?.remiseriaId ? String(req.body.remiseriaId).trim() : null;
        if (esDuenioSolicitante) {
          const duenio = await prisma.duenio.findUnique({
            where: { userId: coordinadorId },
            include: { remiserias: { include: { remiseria: true } } }
          });
          const match = requestedRemiseriaId
            ? duenio?.remiserias?.find((r) => r.remiseriaId === requestedRemiseriaId)?.remiseria
            : null;
          remiseriaActual = match || duenio?.remiserias?.[0]?.remiseria || null;
        } else if (requestedRemiseriaId) {
          remiseriaActual = await prisma.remiseria.findUnique({ where: { id: requestedRemiseriaId } });
        } else {
          remiseriaActual = await prisma.remiseria.findFirst();
        }
      }

      if (!remiseriaActual) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para el usuario'
        });
      }

      const rawValorKm = remiseriaActual?.valorKm;
      const rawBajadaBandera = remiseriaActual?.bajadaBandera;
      let valorKm = rawValorKm && rawValorKm > 0 ? rawValorKm : 1300;
      let bajadaBandera = rawBajadaBandera && rawBajadaBandera > 0 ? rawBajadaBandera : 3500;
      let artEmpresaAplicada: any = null;

      // Si se especificó una ART / Empresa:
      // CONFIDENCIALIDAD TOTAL: Al chofer y coordinador solo se les liquida:
      // O la tarifa especial acordada con el chofer, o la lista normal de precios.
      // El precio acordado entre el dueño y la ART nunca se divulga.
      let artObj: any = null;
      if (artEmpresaId) {
        const art = await prisma.artEmpresa.findUnique({
          where: { id: artEmpresaId }
        });
        if (art && art.activo) {
          artObj = art;
          artEmpresaAplicada = {
            id: art.id,
            nombre: art.nombre
          };
          if (art.pagaChoferTipo === 'PERSONALIZADO' && art.choferPrecioTramo && art.choferPrecioTramo > 0) {
            bajadaBandera = art.choferPrecioTramo;
            if (art.choferValorKm && art.choferValorKm > 0) {
              valorKm = art.choferValorKm;
            }
          }
          // Si pagaChoferTipo es 'LISTA_NORMAL', se mantiene la tarifa normal de la remisería
        }
      }

      // Cliente empresa con tarifa pactada por el dueño (igual que las ART): el precio del viaje es
      // lo que gana el chofer (tarifa especial del chofer o lista normal). El precio de la empresa
      // solo se le devuelve al dueño (precioEmpresaEstimado) y se guarda aparte al crear el viaje.
      let clienteTarifaAplicada: any = null;
      let clienteEmpresaObj: any = null;
      const bajadaBanderaRemiseria = bajadaBandera;
      const valorKmRemiseria = valorKm;
      if (!artEmpresaId && clienteId) {
        const clienteObj = await prisma.cliente.findUnique({
          where: { id: clienteId },
          select: { id: true, ...SELECT_TARIFA_EMPRESA }
        });
        if (clienteObj && aplicaTarifaEmpresa(clienteObj)) {
          clienteEmpresaObj = clienteObj;
          const tarifaChofer = tarifasChofer(clienteObj);
          if (tarifaChofer) {
            clienteTarifaAplicada = { id: clienteObj.id, tipoTarifa: 'PERSONALIZADA' };
            if (tarifaChofer.bajadaBandera) bajadaBandera = tarifaChofer.bajadaBandera;
            if (tarifaChofer.valorKm) valorKm = tarifaChofer.valorKm;
          }
        }
      }

      let distanciaKm = 0;
      let calculatedViaRoute = false;

      let finalLatOrigen = latOrigen ? parseFloat(latOrigen.toString()) : undefined;
      let finalLonOrigen = lonOrigen ? parseFloat(lonOrigen.toString()) : undefined;
      let finalLatDestino = latDestino ? parseFloat(latDestino.toString()) : undefined;
      let finalLonDestino = lonDestino ? parseFloat(lonDestino.toString()) : undefined;

      // Si faltan coordenadas pero tenemos los textos de las direcciones, geocodificamos automáticamente
      if ((!finalLatOrigen || !finalLonOrigen) && origen) {
        const geoO = await geocodeAddressInternal(origen);
        if (geoO) {
          finalLatOrigen = geoO.lat;
          finalLonOrigen = geoO.lon;
        }
      }

      if ((!finalLatDestino || !finalLonDestino) && destino && destino.toLowerCase() !== 'a convenir') {
        const geoD = await geocodeAddressInternal(destino);
        if (geoD) {
          finalLatDestino = geoD.lat;
          finalLonDestino = geoD.lon;
        }
      }

      // Si tenemos las coordenadas de origen y destino, calculamos por OSRM (con caché en memoria) o Haversine
      if (finalLatOrigen && finalLonOrigen && finalLatDestino && finalLonDestino) {
        const routeKey = `${finalLatOrigen.toFixed(4)},${finalLonOrigen.toFixed(4)}->${finalLatDestino.toFixed(4)},${finalLonDestino.toFixed(4)}`;
        const cachedRoute = osrmDistanceCache.get(routeKey);
        if (cachedRoute && cachedRoute.expiresAt > Date.now()) {
          distanciaKm = cachedRoute.distanceKm;
          calculatedViaRoute = true;
        } else {
          const rutaAsf = await calcularRutaAsfaltada(
            [
              { lat: finalLatOrigen, lon: finalLonOrigen },
              { lat: finalLatDestino, lon: finalLonDestino },
            ],
            { includeGeometry: false, timeoutMs: 2500 }
          );
          if (rutaAsf && rutaAsf.distanciaKm >= 0) {
            distanciaKm = rutaAsf.distanciaKm;
            calculatedViaRoute = true;
            if (osrmDistanceCache.size >= 1500) {
              const oldestKey = osrmDistanceCache.keys().next().value;
              if (oldestKey) osrmDistanceCache.delete(oldestKey);
            }
            osrmDistanceCache.set(routeKey, {
              distanceKm: distanciaKm,
              expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS,
            });
          }
        }

        if (!calculatedViaRoute) {
          const distLineal = haversineDistanceKm(finalLatOrigen, finalLonOrigen, finalLatDestino, finalLonDestino);
          distanciaKm = Math.round(distLineal * 1.3 * 10) / 10;
          calculatedViaRoute = true;
        }
      }

      // Si el destino es "a convenir" o no se pudo geolocalizar, estimamos viaje urbano base
      if (!calculatedViaRoute) {
        if (!destino || destino.toLowerCase() === 'a convenir') {
          distanciaKm = 1.0;
        } else {
          distanciaKm = 2.5; // Distancia urbana estándar promedio
        }
      }

      const esLocalArt = Boolean(artObj && esViajeLocal === true);
      const usarDesdeBase = Boolean(cobrarDesdeBase === true);

      let distanciaFacturable = distanciaKm;
      let distBaseAOrigenKm = 0;
      let ajusteRemoto: any = { esOrigenRemoto: false, kmAproximacion: 0, distanciaFacturableKm: distanciaKm };

      if (!esLocalArt && usarDesdeBase && finalLatOrigen && finalLonOrigen) {
        // Cobrar desde la base hasta el destino (Base -> Origen + Origen -> Destino)
        const baseLat = typeof remiseriaActual?.latitud === 'number' ? remiseriaActual.latitud : DEFAULT_BASE_LAT;
        const baseLon = typeof remiseriaActual?.longitud === 'number' ? remiseriaActual.longitud : DEFAULT_BASE_LON;
        distBaseAOrigenKm = await calcularDistanciaRutaKm(baseLat, baseLon, finalLatOrigen, finalLonOrigen);
        distanciaFacturable = Math.round((distBaseAOrigenKm + distanciaKm) * 10) / 10;
        ajusteRemoto = {
          esOrigenRemoto: true,
          kmAproximacion: distBaseAOrigenKm,
          distanciaFacturableKm: distanciaFacturable
        };
      } else if (!esLocalArt) {
        // Ajuste automático por origen fuera del radio urbano de la base (ej. pasajero en Alberti pidiendo móvil desde Chivilcoy)
        ajusteRemoto = await calcularAjusteOrigenRemoto({
          distanciaViajeKm: distanciaKm,
          latOrigen: finalLatOrigen,
          lonOrigen: finalLonOrigen,
          latDestino: finalLatDestino,
          lonDestino: finalLonDestino,
          baseLat: remiseriaActual?.latitud,
          baseLon: remiseriaActual?.longitud,
        });
        distanciaFacturable = ajusteRemoto.distanciaFacturableKm;
      }

      if (artObj && !esLocalArt) {
        distanciaFacturable = redondearKmArt(distanciaFacturable);
      }

      let precioEstimado = bajadaBandera;
      if (artObj && esViajeLocal !== undefined) {
        if (esLocalArt) {
          // Viaje Local ART: tarifa fija independientemente de la distancia
          if (artObj.pagaChoferTipo === 'PERSONALIZADO' && artObj.choferPrecioTramo && artObj.choferPrecioTramo > 0) {
            precioEstimado = artObj.choferPrecioTramo;
          } else {
            precioEstimado = bajadaBandera;
          }
        } else {
          // Viaje NO Local ART: se cobra por km recorrido redondeado (>0.5 arriba, <=0.5 abajo)
          if (artObj.pagaChoferTipo === 'PERSONALIZADO' && artObj.choferValorKm && artObj.choferValorKm > 0) {
            precioEstimado = Math.round(distanciaFacturable * artObj.choferValorKm);
          } else {
            precioEstimado = Math.round(distanciaFacturable * valorKm);
          }
        }
      } else {
        // Fórmula estándar de remisería:
        // - < 20 km (o tarifa personalizada de cliente): bajada de bandera + (km - 1) * valorKm
        // - >= 20 km (tarifa normal): km * valorKmRuta (sin bajada de bandera)
        const esTarifaPersonalizadaCliente = Boolean(
          clienteTarifaAplicada && clienteTarifaAplicada.tipoTarifa === 'PERSONALIZADA'
        );
        const { precio: precioNormal } = calcularPrecioTarifaNormal({
          distanciaFacturableKm: distanciaFacturable,
          bajadaBandera,
          valorKm,
          valorKmRuta: remiseriaActual?.valorKmRuta,
          esTarifaPersonalizada: esTarifaPersonalizadaCliente,
        });
        const minimoAnillo = calcularMinimoPorAnillo({
          latOrigen: finalLatOrigen,
          lonOrigen: finalLonOrigen,
          baseLat: remiseriaActual?.latitud,
          baseLon: remiseriaActual?.longitud,
          bajadaBandera,
          anillo2RadioKm: remiseriaActual?.anillo2RadioKm,
          anillo2RecargoPorcentaje: remiseriaActual?.anillo2RecargoPorcentaje,
          anillo3RadioKm: remiseriaActual?.anillo3RadioKm,
          anillo3RecargoPorcentaje: remiseriaActual?.anillo3RecargoPorcentaje,
          esTarifaPersonalizada: esTarifaPersonalizadaCliente,
        });
        precioEstimado = Math.max(precioNormal, minimoAnillo.precioMinimo);
      }

      const tienePeajes = detectarPeajesEnRecorrido({
        latOrigen: finalLatOrigen,
        lonOrigen: finalLonOrigen,
        latDestino: finalLatDestino,
        lonDestino: finalLonDestino,
        distanciaKm: distanciaFacturable,
      });

      // Precio confidencial ART (solo se devuelve al DUENIO)
      let precioArtEstimado: number | undefined = undefined;
      if (esDuenioSolicitante && artObj) {
        precioArtEstimado = esLocalArt
          ? (artObj.precioTramo || 0)
          : Math.round(distanciaFacturable * (artObj.valorKm || 0));
      }

      // Precio confidencial del cliente empresa (solo se devuelve al DUENIO)
      let precioEmpresaEstimado: number | undefined = undefined;
      if (esDuenioSolicitante && clienteEmpresaObj) {
        precioEmpresaEstimado = precioEmpresaParaDistancia(clienteEmpresaObj, distanciaFacturable, {
          bajadaBanderaDefault: bajadaBanderaRemiseria,
          valorKmDefault: valorKmRemiseria,
        });
      }

      const esLargaDistancia =
        distanciaFacturable >= UMBRAL_LARGA_DISTANCIA_KM ||
        distanciaKm >= UMBRAL_LARGA_DISTANCIA_KM;

      res.json({
        success: true,
        data: {
          origen,
          destino,
          distanciaKm: distanciaFacturable,
          distanciaViajeKm: distanciaKm,
          esLargaDistancia,
          distBaseAOrigenKm,
          esViajeLocal: esLocalArt,
          cobrarDesdeBase: usarDesdeBase,
          esOrigenRemoto: ajusteRemoto.esOrigenRemoto,
          kmAproximacion: ajusteRemoto.kmAproximacion,
          precio: precioEstimado,
          precioEstimado,
          precioSugerido: precioEstimado,
          ...(precioArtEstimado !== undefined ? { precioArtEstimado } : {}),
          ...(precioEmpresaEstimado !== undefined ? { precioEmpresaEstimado } : {}),
          bajadaBandera,
          valorKm,
          valorKmRuta: remiseriaActual?.valorKmRuta || 900,
          tienePeajes,
          calculatedViaRoute,
          artEmpresa: artEmpresaAplicada,
          esTarifaArt: !!artEmpresaAplicada,
          coords: {
            origen: finalLatOrigen && finalLonOrigen ? { lat: finalLatOrigen, lon: finalLonOrigen } : null,
            destino: finalLatDestino && finalLonDestino ? { lat: finalLatDestino, lon: finalLonDestino } : null
          }
        }
      });
    } catch (error) {
      console.error('Error al calcular precio estimado:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Geocodificación de direcciones (direcciones confirmadas + lugares conocidos + OSM + Google)
  async geocode(req: Request, res: Response) {
    try {
      const q = String(req.query.q || '').trim();
      if (!q) {
        return res.status(400).json({
          success: false,
          message: 'Query es requerido'
        });
      }

      const [confirmadas, principal] = await Promise.all([
        import('../services/direccionesConfirmadasService')
          .then(({ buscarDireccionesConfirmadas }) => buscarDireccionesConfirmadas(q, 2))
          .catch(() => []),
        searchNominatimCached(q, 5),
      ]);
      const vistas = new Set(confirmadas.map((c: any) => normalizarTextoBusqueda(c.display_name)));
      const data = [
        ...confirmadas,
        ...(principal || []).filter((r: any) => !vistas.has(normalizarTextoBusqueda(r?.display_name || ''))),
      ].slice(0, 5);

      res.json({
        success: true,
        data
      });
    } catch (error) {
      console.error('Error en geocodificación:', error);
      res.status(500).json({
        success: false,
        message: 'Error al buscar direcciones en el mapa'
      });
    }
  },

  // Crear nueva reserva
  async createReserva(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const {
        clienteNombre,
        clienteTelefono,
        clienteEmail,
        clienteId,
        choferId,
        vehiculoId,
        origen,
        destino,
        fechaInicio,
        fechaFin,
        horaInicio,
        horaFin,
        diasSemana,
        tipo,
        observaciones,
        preferenciaSexoChofer,
        conMascota,
        conSillaRuedas,
        conBaul,
        cantidadPasajeros: rawCantidadPasajeros,
        forzarBloqueo,
        distanciaKm: rawDistanciaKm,
        distanciaKmConPasajero: rawDistanciaKmConPasajero
      } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Usuario sin remisería asociada'
        });
      }

      const choferIdLimpio =
        choferId !== undefined && choferId !== null && String(choferId).trim() !== ''
          ? String(choferId).trim()
          : null;
      let vehiculoIdFinal =
        vehiculoId !== undefined && vehiculoId !== null && String(vehiculoId).trim() !== ''
          ? String(vehiculoId).trim()
          : null;
      const clienteIdFinal =
        clienteId !== undefined && clienteId !== null && String(clienteId).trim() !== ''
          ? String(clienteId).trim()
          : null;

      if (choferIdLimpio) {
        if (!vehiculoIdFinal) {
          const chofer = await prisma.chofer.findUnique({
            where: { id: choferIdLimpio },
            select: { id: true, vehiculoId: true }
          });
          vehiculoIdFinal = chofer?.vehiculoId || null;
        }

        if (!forzarBloqueo) {
          const bloqueo = await verificarBloqueoMutuoDb({
            remiseriaId: scope.remiseriaId,
            choferId: choferIdLimpio,
            clienteId: clienteIdFinal,
            clienteTelefono: clienteTelefono || null,
          });
          if (bloqueo) {
            return res.status(409).json({
              success: false,
              code: 'BLOQUEO_MUTUO_EXISTENTE',
              message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
            });
          }
        }
      }

      const { cantidadPasajeros: cantPasReserva, cantidadVehiculos: cantVehReserva } = calcularVehiculosPorPasajeros(rawCantidadPasajeros);

      const reserva = await prisma.reserva.create({
        data: {
          clienteNombre,
          clienteTelefono,
          clienteEmail,
          clienteId: clienteIdFinal,
          choferId: choferIdLimpio,
          vehiculoId: vehiculoIdFinal,
          origen,
          destino,
          fechaInicio: new Date(fechaInicio),
          fechaFin: fechaFin ? new Date(fechaFin) : null,
          horaInicio,
          horaFin,
          diasSemana: diasSemana ? JSON.stringify(diasSemana) : null,
          tipo: tipo || 'UNICA',
          preferenciaSexoChofer:
            preferenciaSexoChofer === 'FEMENINO' || preferenciaSexoChofer === 'MASCULINO'
              ? preferenciaSexoChofer
              : 'INDISTINTO',
          conMascota: Boolean(conMascota),
          conSillaRuedas: Boolean(conSillaRuedas),
          conBaul: Boolean(conBaul),
          cantidadPasajeros: cantPasReserva,
          cantidadVehiculos: cantVehReserva,
          observaciones,
          remiseriaId: scope.remiseriaId,
          estado: 'ACTIVA'
        }
      });

      // Track the action
      await prisma.appUsage.create({
        data: {
          userId: coordinadorId,
          userEmail: scope.userEmail,
          action: 'CREATE_RESERVA',
          details: JSON.stringify({ reservaId: reserva.id }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null
        }
      });

      res.status(201).json({
        success: true,
        data: reserva,
        message: 'Reserva creada exitosamente'
      });
    } catch (error) {
      console.error('Error creating reserva:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Actualizar reserva existente
  async updateReserva(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { id } = req.params;
      const {
        clienteNombre,
        clienteTelefono,
        clienteEmail,
        clienteId,
        choferId,
        vehiculoId,
        origen,
        destino,
        fechaInicio,
        fechaFin,
        horaInicio,
        horaFin,
        diasSemana,
        tipo,
        observaciones,
        preferenciaSexoChofer,
        conMascota,
        conSillaRuedas,
        conBaul,
        cantidadPasajeros: rawCantidadPasajeros,
        forzarBloqueo,
        distanciaKm: rawDistanciaKm,
        distanciaKmConPasajero: rawDistanciaKmConPasajero
      } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const existente = await prisma.reserva.findFirst({
        where: { id, remiseriaId: scope.remiseriaId }
      });

      if (!existente) {
        return res.status(404).json({ success: false, message: 'Reserva no encontrada' });
      }

      const targetChoferId =
        choferId !== undefined
          ? (choferId && String(choferId).trim() !== '' ? String(choferId).trim() : null)
          : existente.choferId;
      const targetClienteId =
        clienteId !== undefined
          ? (clienteId && String(clienteId).trim() !== '' ? String(clienteId).trim() : null)
          : existente.clienteId;
      const targetClienteTelefono =
        clienteTelefono !== undefined ? clienteTelefono : existente.clienteTelefono;

      let resolvedVehiculoId: string | null | undefined = undefined;
      if (vehiculoId !== undefined) {
        resolvedVehiculoId =
          vehiculoId && String(vehiculoId).trim() !== '' ? String(vehiculoId).trim() : null;
      } else if (choferId !== undefined) {
        if (targetChoferId) {
          const chofer = await prisma.chofer.findUnique({
            where: { id: targetChoferId },
            select: { id: true, vehiculoId: true }
          });
          resolvedVehiculoId = chofer?.vehiculoId || null;
        } else {
          resolvedVehiculoId = null;
        }
      }

      if (targetChoferId && !forzarBloqueo) {
        const bloqueo = await verificarBloqueoMutuoDb({
          remiseriaId: scope.remiseriaId,
          choferId: targetChoferId,
          clienteId: targetClienteId || null,
          clienteTelefono: targetClienteTelefono || null,
        });
        if (bloqueo) {
          return res.status(409).json({
            success: false,
            code: 'BLOQUEO_MUTUO_EXISTENTE',
            message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
          });
        }
      }

      const pasajerosUpdate =
        rawCantidadPasajeros !== undefined
          ? calcularVehiculosPorPasajeros(rawCantidadPasajeros)
          : null;

      const reservaActualizada = await prisma.reserva.update({
        where: { id },
        data: {
          ...(clienteNombre !== undefined ? { clienteNombre } : {}),
          ...(clienteTelefono !== undefined ? { clienteTelefono } : {}),
          ...(clienteEmail !== undefined ? { clienteEmail } : {}),
          ...(clienteId !== undefined ? { clienteId: targetClienteId } : {}),
          ...(choferId !== undefined ? { choferId: targetChoferId } : {}),
          ...(resolvedVehiculoId !== undefined ? { vehiculoId: resolvedVehiculoId } : {}),
          ...(origen !== undefined ? { origen } : {}),
          ...(destino !== undefined ? { destino } : {}),
          ...(fechaInicio ? { fechaInicio: new Date(fechaInicio) } : {}),
          ...(fechaFin !== undefined ? { fechaFin: fechaFin ? new Date(fechaFin) : null } : {}),
          ...(horaInicio !== undefined ? { horaInicio } : {}),
          ...(horaFin !== undefined ? { horaFin: horaFin || null } : {}),
          ...(diasSemana !== undefined ? { diasSemana: diasSemana ? JSON.stringify(diasSemana) : null } : {}),
          ...(tipo !== undefined ? { tipo } : {}),
          ...(preferenciaSexoChofer !== undefined
            ? {
                preferenciaSexoChofer:
                  preferenciaSexoChofer === 'FEMENINO' || preferenciaSexoChofer === 'MASCULINO'
                    ? preferenciaSexoChofer
                    : 'INDISTINTO'
              }
            : {}),
          ...(conMascota !== undefined ? { conMascota: Boolean(conMascota) } : {}),
          ...(conSillaRuedas !== undefined ? { conSillaRuedas: Boolean(conSillaRuedas) } : {}),
          ...(conBaul !== undefined ? { conBaul: Boolean(conBaul) } : {}),
          ...(pasajerosUpdate && !pasajerosUpdate.error
            ? {
                cantidadPasajeros: pasajerosUpdate.cantidadPasajeros,
                cantidadVehiculos: pasajerosUpdate.cantidadVehiculos,
              }
            : {}),
          ...(observaciones !== undefined ? { observaciones: observaciones ?? null } : {}),
        }
      });

      res.json({
        success: true,
        data: reservaActualizada,
        message: 'Reserva actualizada exitosamente'
      });
    } catch (error) {
      console.error('Error updating reserva:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Eliminar / cancelar reserva
  async deleteReserva(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { id } = req.params;

      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const existente = await prisma.reserva.findFirst({
        where: { id, remiseriaId: scope.remiseriaId }
      });

      if (!existente) {
        return res.status(404).json({ success: false, message: 'Reserva no encontrada' });
      }

      await prisma.reserva.update({
        where: { id },
        data: { estado: 'CANCELADA' }
      });

      res.json({
        success: true,
        message: 'Reserva eliminada exitosamente'
      });
    } catch (error) {
      console.error('Error deleting reserva:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Obtener vehículos en tiempo real
  async getVehiculosTiempoReal(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);

      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para el usuario'
        });
      }

      const gpsSnapshot = getLiveGpsSnapshot();

      const parseEnPausa = (obs?: string | null): boolean => {
        if (!obs || !obs.startsWith('{')) return false;
        try {
          const parsed = JSON.parse(obs);
          return Boolean(parsed?.enPausa);
        } catch {
          return false;
        }
      };

      const vehiculos = await prisma.vehiculo.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          estado: 'ACTIVO'
        },
        include: {
          choferes: {
            where: { estado: 'ACTIVO' },
            select: {
              id: true,
              numeroChofer: true,
              nombre: true,
              apellido: true,
              telefono: true,
              isOnline: true,
              esFranquero: true,
              observaciones: true,
              turnos: {
                where: { activo: true },
                select: { id: true }
              }
            }
          }
        }
      });

      // También traer choferes activos con turno activo/pausado y sin vehículo asignado
      const choferesSinVehiculo = await prisma.chofer.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          estado: 'ACTIVO',
          vehiculoId: null,
          OR: [
            { isOnline: true },
            { turnos: { some: { activo: true } } }
          ]
        },
        include: {
          turnos: {
            where: { activo: true },
            select: { id: true }
          }
        }
      });

      const viajesActivosFlota = await prisma.viaje.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          OR: [
            { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
            { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }
          ]
        },
        select: { choferId: true, vehiculoId: true }
      });
      const choferesEnViajeSet = new Set(viajesActivosFlota.map(v => v.choferId).filter(Boolean));
      const vehiculosEnViajeSet = new Set(viajesActivosFlota.map(v => v.vehiculoId).filter(Boolean));

      // Solo incluir vehículos que tengan al menos un chofer con turno activo o pausado (o en viaje)
      const vehiculosConEstado = vehiculos
        .map(v => {
          const choferesActivosEnTurno = (v.choferes || []).filter(
            c => c.isOnline || (c.turnos && c.turnos.length > 0) || choferesEnViajeSet.has(c.id)
          );
          if (choferesActivosEnTurno.length === 0 && !vehiculosEnViajeSet.has(v.id)) {
            return null;
          }

          // Priorizar el chofer que actualmente está operando este vehículo compartido:
          // 1) En viaje activo, 2) Online ahora (no pausado), 3) Online en pausa / turno activo, 4) Titular
          const choferesOrdenados = [...choferesActivosEnTurno].sort((a, b) => {
            const score = (c: typeof a) =>
              (choferesEnViajeSet.has(c.id) ? 8 : 0) +
              (c.isOnline && !parseEnPausa(c.observaciones) ? 4 : 0) +
              (c.isOnline || (c.turnos && c.turnos.length > 0) ? 2 : 0) +
              (!c.esFranquero ? 1 : 0);
            return score(b) - score(a);
          });
          const choferAsig = choferesOrdenados[0];
          const estaEnViaje =
            vehiculosEnViajeSet.has(v.id) ||
            choferesOrdenados.some(c => choferesEnViajeSet.has(c.id));
          const estaEnPausa = choferAsig ? parseEnPausa(choferAsig.observaciones) : false;

          const liveGps =
            gpsSnapshot.byVehiculo[v.id] ||
            (choferAsig ? gpsSnapshot.byChofer[choferAsig.id] : undefined);

          return {
            ...v,
            latitud: liveGps ? liveGps.lat : v.latitud,
            longitud: liveGps ? liveGps.lng : v.longitud,
            velocidadKmh: liveGps?.velocidadKmh ?? null,
            ultimaUbicacion: liveGps ? liveGps.ultimaActualizacion : v.ultimaUbicacion,
            choferes: choferesOrdenados,
            choferActivo: choferAsig || null,
            enViaje: Boolean(estaEnViaje),
            enPausa: Boolean(!estaEnViaje && estaEnPausa),
            estadoOperativo: estaEnViaje ? 'en_viaje' : (estaEnPausa ? 'en_pausa' : 'disponible')
          };
        })
        .filter((v): v is NonNullable<typeof v> => v !== null);

      const choferesMapeados = choferesSinVehiculo.map(c => {
        const estaEnViaje = choferesEnViajeSet.has(c.id);
        const estaEnPausa = !estaEnViaje && parseEnPausa(c.observaciones);
        const liveGps = gpsSnapshot.byChofer[c.id];
        return {
          id: c.id,
          patente: 'Auto Propio',
          marca: 'Chofer',
          modelo: 'Móvil',
          anio: 2024,
          color: 'Azul',
          tipo: 'Auto',
          capacidad: 4,
          estado: 'ACTIVO' as const,
          enViaje: Boolean(estaEnViaje),
          enPausa: Boolean(estaEnPausa),
          estadoOperativo: estaEnViaje ? 'en_viaje' : (estaEnPausa ? 'en_pausa' : 'disponible'),
          propietario: `${c.nombre} ${c.apellido}`,
          latitud: liveGps ? liveGps.lat : null,
          longitud: liveGps ? liveGps.lng : null,
          velocidadKmh: liveGps?.velocidadKmh ?? null,
          ultimaUbicacion: liveGps ? liveGps.ultimaActualizacion : null,
          remiseriaId: scope.remiseriaId,
          observaciones: estaEnViaje ? 'En viaje activo' : (estaEnPausa ? 'Turno en pausa' : 'Chofer conectado'),
          choferes: [{
            id: c.id,
            nombre: c.nombre,
            apellido: c.apellido,
            numeroChofer: c.numeroChofer,
            telefono: c.telefono,
            isOnline: c.isOnline
          }]
        };
      });

      res.json({
        success: true,
        data: [...vehiculosConEstado, ...choferesMapeados],
        remiseria: scope.remiseria ? {
          id: scope.remiseria.id,
          nombreFantasia: scope.remiseria.nombreFantasia,
          razonSocial: scope.remiseria.razonSocial,
          cuit: scope.remiseria.cuit,
          direccion: scope.remiseria.direccion,
          telefono: scope.remiseria.telefono,
          latitud: scope.remiseria.latitud,
          longitud: scope.remiseria.longitud,
        } : null
      });
    } catch (error) {
      console.error('Error getting vehiculos tiempo real:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener los datos y ubicación de la remisería del coordinador
  async getMiRemiseria(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope || !scope.remiseria) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para este usuario'
        });
      }

      res.json({
        success: true,
        data: scope.remiseria
      });
    } catch (error) {
      console.error('Error getting mi remiseria:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener choferes en tiempo real
  async getChoferesTiempoReal(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      if (!coordinador) {
        return res.status(404).json({
          success: false,
          message: 'Coordinador no encontrado'
        });
      }

      const hoyInicio = new Date();
      hoyInicio.setHours(0, 0, 0, 0);
      const hoyFin = new Date();
      hoyFin.setHours(23, 59, 59, 999);

      const [choferes, viajesEnCurso, viajesArtHoy, turnosActivos] = await Promise.all([
        prisma.chofer.findMany({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'ACTIVO',
            isOnline: true
          },
          // Sin la foto base64 (~190 KB por chofer): este endpoint se consulta cada 10 s
          omit: { fotoUrl: true },
          include: {
            vehiculo: {
              select: {
                id: true,
                patente: true,
                marca: true,
                modelo: true
              }
            }
          },
          orderBy: [
            { paradaVirtualIngreso: 'asc' },
            { updatedAt: 'asc' }
          ]
        }),
        prisma.viaje.findMany({
          where: {
            remiseriaId: coordinador.remiseriaId,
            choferId: { not: null },
            OR: [
              { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
              { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }
            ]
          },
          select: { choferId: true }
        }),
        prisma.viaje.findMany({
          where: {
            remiseriaId: coordinador.remiseriaId,
            artEmpresaId: { not: null },
            choferId: { not: null },
            estado: { in: ['ACEPTADO', 'EN_CAMINO', 'EN_CURSO', 'PENDIENTE'] },
            fecha: { gte: hoyInicio, lte: hoyFin }
          },
          include: {
            artEmpresa: { select: { nombre: true } }
          }
        }),
        prisma.turnoChofer.findMany({
          where: {
            activo: true,
            chofer: { remiseriaId: coordinador.remiseriaId, estado: 'ACTIVO', isOnline: true }
          },
          select: { choferId: true, fechaInicio: true }
        })
      ]);

      // Hora de ingreso: inicio del turno activo de cada chofer conectado
      const conectadoDesdeMap = new Map<string, Date>();
      for (const t of turnosActivos) {
        const previo = conectadoDesdeMap.get(t.choferId);
        if (!previo || t.fechaInicio < previo) conectadoDesdeMap.set(t.choferId, t.fechaInicio);
      }

      const viajesArtPorChoferMap = new Map<string, any>();
      for (const va of viajesArtHoy) {
        if (va.choferId && !viajesArtPorChoferMap.has(va.choferId)) {
          viajesArtPorChoferMap.set(va.choferId, va);
        }
      }

      const choferesOcupadosSet = new Set(viajesEnCurso.map(v => v.choferId));
      const choferesEnriquecidos = choferes.map(c => {
        const tieneViaje = choferesOcupadosSet.has(c.id);
        const viajeArt = viajesArtPorChoferMap.get(c.id);
        let enPausa = false;
        try {
          if (c.observaciones && c.observaciones.startsWith('{')) {
            enPausa = Boolean(JSON.parse(c.observaciones).enPausa);
          }
        } catch {}
        return {
          ...c,
          estado: tieneViaje ? 'en_viaje' : (enPausa ? 'en_pausa' : 'disponible'),
          enParadaVirtual: tieneViaje ? false : c.enParadaVirtual,
          conectadoDesde: conectadoDesdeMap.get(c.id) || null,
          comprometidoArt: Boolean(viajeArt),
          proximoViajeArt: viajeArt ? {
            id: viajeArt.id,
            artNombre: viajeArt.artEmpresa?.nombre || 'ART / Empresa',
            horaSalidaChofer: viajeArt.horaSalidaChofer || '08:00',
            horaTurno: viajeArt.horaTurno || '10:00',
            origen: viajeArt.origen,
            destino: viajeArt.destino,
            clienteNombre: viajeArt.clienteNombre,
            numeroSiniestro: viajeArt.numeroSiniestro
          } : null
        };
      });

      res.json({
        success: true,
        data: choferesEnriquecidos
      });
    } catch (error) {
      console.error('Error getting choferes tiempo real:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener estadísticas del dashboard
  async getDashboardStats(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      if (!coordinador) {
        return res.status(404).json({
          success: false,
          message: 'Coordinador no encontrado'
        });
      }

      const [
        viajesEnCurso,
        viajesSinAsignar,
        reservasActivas,
        totalVehiculos,
        totalChoferes,
        viajesFinalizados,
        viajesCancelados
      ] = await Promise.all([
        prisma.viaje.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            OR: [
              { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
              { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }
            ]
          }
        }),
        prisma.viaje.count({
          where: {
            estado: 'PENDIENTE',
            artEmpresaId: null,
            OR: [
              { remiseriaId: coordinador.remiseriaId },
              { clienteId: { not: null } }
            ]
          }
        }),
        prisma.reserva.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'ACTIVA',
            artEmpresaId: null
          }
        }),
        prisma.vehiculo.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'ACTIVO'
          }
        }),
        prisma.chofer.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'ACTIVO'
          }
        }),
        prisma.viaje.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'COMPLETADO'
          }
        }),
        prisma.viaje.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'CANCELADO'
          }
        })
      ]);

      res.json({
        success: true,
        data: {
          viajesEnCurso,
          viajesSinAsignar,
          reservasActivas,
          totalVehiculos,
          totalChoferes,
          viajesFinalizados,
          viajesCancelados,
          viajesHistorial: viajesFinalizados + viajesCancelados
        }
      });
    } catch (error) {
      console.error('Error getting dashboard stats:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener propuesta de despacho óptimo (Batch Matching)
  async getDespachoOptimo(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      if (!coordinador) {
        return res.status(404).json({
          success: false,
          message: 'Coordinador no encontrado'
        });
      }

      const optimizacion = await batchDispatchService.calcularLoteOptimo(coordinador.remiseriaId);
      res.json(optimizacion);
    } catch (error) {
      console.error('Error al calcular lote óptimo:', error);
      res.status(500).json({
        success: false,
        message: 'Error al calcular lote de despacho óptimo'
      });
    }
  },

  // Aplicar las asignaciones de un lote óptimo
  async aplicarDespachoOptimo(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      if (!coordinador) {
        return res.status(404).json({
          success: false,
          message: 'Coordinador no encontrado'
        });
      }

      const { matches } = req.body;
      if (!matches || !Array.isArray(matches) || matches.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Debe enviar un arreglo de asignaciones (matches) a aplicar'
        });
      }

      const resultado = await batchDispatchService.aplicarLote(
        coordinador.remiseriaId,
        matches,
        coordinadorId
      );

      res.json(resultado);
    } catch (error: any) {
      console.error('Error al aplicar lote óptimo:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Error al aplicar asignaciones en lote'
      });
    }
  },

  // 1. Búsqueda predictiva de pasajeros habituales por teléfono o nombre
  async searchClientesPredictivo(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { q } = req.query;

      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      if (!q || typeof q !== 'string' || q.trim().length < 2) {
        return res.json({ success: true, data: [] });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      let remiseriaIdScope: string | null = coordinador?.remiseriaId || null;
      if (!remiseriaIdScope && req.user?.rol === 'DUENIO') {
        const duenio = await prisma.duenio.findUnique({
          where: { userId: coordinadorId },
          include: { remiserias: { select: { remiseriaId: true } } }
        });
        remiseriaIdScope = duenio?.remiserias?.[0]?.remiseriaId || null;
      }

      if (!remiseriaIdScope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const searchTerm = q.trim();

      const clientes = await prisma.cliente.findMany({
        where: {
          OR: [
            { telefono: { contains: searchTerm, mode: 'insensitive' } },
            { nombre: { contains: searchTerm, mode: 'insensitive' } },
            { apellido: { contains: searchTerm, mode: 'insensitive' } },
            { dni: { contains: searchTerm } }
          ]
        },
        select: {
          id: true,
          nombre: true,
          apellido: true,
          telefono: true,
          email: true,
          direccion: true,
          observaciones: true,
          direccionesFrecuentes: true
        },
        take: 6
      });

      const clientesConHistorial = await Promise.all(
        clientes.map(async (c) => {
          const ultimosViajes = await prisma.viaje.findMany({
            where: {
              OR: [
                { clienteId: c.id },
                { clienteTelefono: c.telefono }
              ]
            },
            orderBy: { fecha: 'desc' },
            take: 3,
            select: {
              origen: true,
              destino: true,
              precio: true,
              fecha: true
            }
          });

          let lugaresFrecuentes: Array<{ alias: string; direccion: string; lat?: number; lon?: number }> = [];
          if (c.direccionesFrecuentes) {
            try {
              const parsed =
                typeof c.direccionesFrecuentes === 'string'
                  ? JSON.parse(c.direccionesFrecuentes)
                  : c.direccionesFrecuentes;
              if (Array.isArray(parsed)) {
                lugaresFrecuentes = parsed
                  .filter((d: any) => d && typeof d.direccion === 'string' && d.direccion.trim())
                  .map((d: any) => ({
                    alias: String(d.alias || 'Favorito').trim(),
                    direccion: String(d.direccion).trim(),
                    lat: d.lat !== undefined && !isNaN(Number(d.lat)) ? Number(d.lat) : undefined,
                    lon: d.lon !== undefined && !isNaN(Number(d.lon)) ? Number(d.lon) : undefined,
                  }));
              }
            } catch {}
          }

          const origenesHabituales = Array.from(new Set([
            ...lugaresFrecuentes.map((l) => l.direccion),
            ...(c.direccion ? [c.direccion] : []),
            ...ultimosViajes.map((v) => v.origen).filter(Boolean)
          ]));
          const destinosHabituales = Array.from(new Set([
            ...lugaresFrecuentes.map((l) => l.direccion),
            ...ultimosViajes.map((v) => v.destino).filter(Boolean)
          ]));

          return {
            ...c,
            nombreCompleto: `${c.nombre} ${c.apellido}`.trim(),
            lugaresFrecuentes,
            origenesHabituales,
            destinosHabituales,
            ultimoViaje: ultimosViajes[0] || null
          };
        })
      );

      res.json({
        success: true,
        data: clientesConHistorial
      });
    } catch (error) {
      console.error('Error buscando clientes predictivo:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // 2. Carga ultrarrápida de viaje express telefónico (< 5s)
  async crearViajeExpress(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const {
        telefono,
        nombre,
        apellido,
        origen,
        destino,
        precio,
        choferId,
        vehiculoId,
        observaciones,
        prioridad,
        recargoTipo,
        recargoMonto,
        artEmpresaId,
        numeroSiniestro,
        preferenciaSexoChofer,
        conMascota,
        conSillaRuedas,
        conBaul,
        cantidadPasajeros: rawCantidadPasajeros,
        forzarBloqueo,
        distanciaKm: rawDistanciaKm,
        distanciaKmConPasajero: rawDistanciaKmConPasajero
      } = req.body;

      const rawTelefono = telefono ?? req.body.clienteTelefono;

      if (!rawTelefono || !origen) {
        return res.status(400).json({
          success: false,
          message: 'Teléfono y dirección de origen son obligatorios'
        });
      }

      let clienteId: string | null = null;
      const cleanPhone = String(rawTelefono).replace(/\D/g, '');
      if (cleanPhone.length < 7) {
        return res.status(400).json({
          success: false,
          message: 'Ingrese un teléfono numérico válido'
        });
      }
      const cleanNomExpress = nombre ? String(nombre).replace(/[^a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]/g, '').trim() : '';
      const cleanApeExpress = apellido ? String(apellido).replace(/[^a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]/g, '').trim() : '';

      let cliente = await prisma.cliente.findFirst({
        where: { telefono: cleanPhone }
      });

      const choferIdLimpio =
        choferId !== undefined && choferId !== null && String(choferId).trim() !== ''
          ? String(choferId).trim()
          : null;
      let choferVehiculoId =
        vehiculoId !== undefined && vehiculoId !== null && String(vehiculoId).trim() !== ''
          ? String(vehiculoId).trim()
          : null;
      let choferEncontrado: any = null;

      if (choferIdLimpio) {
        choferEncontrado = await prisma.chofer.findUnique({
          where: { id: choferIdLimpio },
          select: {
            id: true,
            nombre: true,
            apellido: true,
            telefono: true,
            email: true,
            isOnline: true,
            vehiculoId: true,
          }
        });
        if (!choferVehiculoId && choferEncontrado?.vehiculoId) {
          choferVehiculoId = choferEncontrado.vehiculoId;
        }

        if (!forzarBloqueo) {
          const bloqueo = await verificarBloqueoMutuoDb({
            remiseriaId: scope.remiseriaId,
            choferId: choferIdLimpio,
            clienteId: cliente?.id || null,
            clienteTelefono: cleanPhone || null,
          });
          if (bloqueo) {
            return res.status(409).json({
              success: false,
              code: 'BLOQUEO_MUTUO_EXISTENTE',
              message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
            });
          }
        }
      }

      if (!cliente && cleanNomExpress) {
        try {
          const dummyEmail = `cliente_${cleanPhone || Date.now()}@bruno.local`;
          const dummyDni = `TEL_${cleanPhone.slice(-8) || Date.now()}`;
          const bcrypt = await import('bcryptjs');
          const hashedPassword = await bcrypt.default.hash('123456', 10);

          const nuevoUser = await prisma.user.create({
            data: {
              email: dummyEmail,
              passwordHash: hashedPassword,
              rol: 'CLIENTE'
            }
          });

          cliente = await prisma.cliente.create({
            data: {
              userId: nuevoUser.id,
              nombre: cleanNomExpress,
              apellido: cleanApeExpress,
              dni: dummyDni,
              telefono: cleanPhone,
              email: dummyEmail,
              direccion: origen,
              fechaNacimiento: new Date('1990-01-01'),
              remiseriaId: scope.remiseriaId
            }
          });
          clienteId = cliente.id;
        } catch (errCliente) {
          console.warn('Aviso creación cliente rápido:', errCliente);
        }
      } else if (cliente) {
        clienteId = cliente.id;
      }

      let precioFinal = parseFloat(precio) || 0;
      if (precioFinal <= 0 && clienteId && !artEmpresaId) {
        const clienteCC = await prisma.cliente.findUnique({ where: { id: clienteId }, select: SELECT_TARIFA_EMPRESA });
        if (clienteCC && aplicaTarifaEmpresa(clienteCC)) {
          // Lo que gana el chofer (tarifa especial del chofer o lista normal), nunca lo pactado con la empresa
          const tarifaChofer = tarifasChofer(clienteCC);
          const bBandera = tarifaChofer?.bajadaBandera || scope.remiseria.bajadaBandera || 3500;
          const vKm = tarifaChofer?.valorKm || scope.remiseria.valorKm || 1300;
          const kmEst = parseFloat(req.body.distanciaKm) || 1.0;
          let pEst = bBandera;
          if (kmEst > 1) {
            pEst += (kmEst - 1) * vKm;
          }
          precioFinal = Math.round(pEst / 50) * 50;
        }
      }
      if (precioFinal <= 0) {
        precioFinal = scope.remiseria.bajadaBandera || 3500;
      }

      // El viaje siempre se crea como PENDIENTE para que el chofer lo acepte voluntariamente
      const estadoInicial = 'PENDIENTE';
      const rolAsignador = req.user?.rol || 'COORDINADOR';

      // Cálculo del precio confidencial facturado a la ART
      // Regla ART:
      // - Si es viaje local (esViajeLocal === true): tarifa fija precioTramo (indistinta la distancia)
      // - Si NO es local (esViajeLocal === false): distanciaFacturable * valorKm (sin sumar tramo local)
      const esViajeLocalArt = req.body.esViajeLocal === true;
      const kmFacturableExpress = parseFloat(req.body.distanciaKm) || 0;
      let precioArtCalculado: number | null = null;
      if (artEmpresaId) {
        const art = await prisma.artEmpresa.findUnique({ where: { id: artEmpresaId } });
        if (art) {
          if (esViajeLocalArt) {
            precioArtCalculado = art.precioTramo || 0;
          } else {
            const kmEst = kmFacturableExpress > 0 ? kmFacturableExpress : 1.0;
            precioArtCalculado = Math.round(kmEst * (art.valorKm || 0));
          }
        }
      }

      const { cantidadPasajeros: cantPasExpress, cantidadVehiculos: cantVehExpress } = calcularVehiculosPorPasajeros(rawCantidadPasajeros);

      const nuevoViaje = await prisma.viaje.create({
        data: {
          remiseriaId: scope.remiseriaId,
          clienteId,
          clienteNombre: cleanNomExpress ? `${cleanNomExpress} ${cleanApeExpress}`.trim() : (cliente ? `${cliente.nombre} ${cliente.apellido}`.trim() : (req.body.clienteNombre ? String(req.body.clienteNombre).trim() : 'Pasajero Telefónico')),
          clienteTelefono: cleanPhone,
          origen: origen.trim(),
          destino: (destino || 'A convenir').trim(),
          distanciaKmConPasajero: kmFacturableExpress,
          precio: precioFinal,
          precioArt: precioArtCalculado,
          fecha: new Date(),
          estado: estadoInicial,
          observaciones: observaciones || null,
          prioridad: prioridad || 'NORMAL',
          preferenciaSexoChofer:
            preferenciaSexoChofer === 'FEMENINO' || preferenciaSexoChofer === 'MASCULINO' || preferenciaSexoChofer === 'INDISTINTO'
              ? preferenciaSexoChofer
              : (cliente?.preferenciaSexoChofer || 'INDISTINTO'),
          conMascota: Boolean(conMascota),
          conSillaRuedas: Boolean(conSillaRuedas),
          conBaul: Boolean(conBaul),
          cantidadPasajeros: cantPasExpress,
          cantidadVehiculos: cantVehExpress,
          choferId: choferIdLimpio,
          vehiculoId: choferVehiculoId,
          asignadoPorRol: choferIdLimpio ? rolAsignador : null,
          // Asignado por la central a un chofer: queda en cola esperando que acepte o rechace
          ...(choferIdLimpio ? { ofertaDirectaEn: new Date() } : {}),
          recargoTipo: null,
          recargoMonto: 0,
          artEmpresaId: artEmpresaId || null,
          numeroSiniestro: numeroSiniestro ? String(numeroSiniestro).trim() : null
        },
        include: {
          cliente: true,
          artEmpresa: {
            select: {
              id: true,
              nombre: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              vehiculo: true
            }
          },
          vehiculo: true
        }
      });

      await prisma.appUsage.create({
        data: {
          userId: coordinadorId,
          userEmail: scope.userEmail,
          action: 'CREATE_VIAJE_EXPRESS',
          details: JSON.stringify({ viajeId: nuevoViaje.id, choferId: choferIdLimpio, asignadoPorRol: choferIdLimpio ? rolAsignador : null, precio: precioFinal }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null
        }
      });

      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io) {
          io.to(scope.remiseriaId).emit('nuevo_viaje_recibido', nuevoViaje);
          io.to(scope.remiseriaId).emit('viaje_disponible', nuevoViaje);
          if (choferIdLimpio) {
            io.to(scope.remiseriaId).emit('viaje_asignado_directo', {
              choferId: choferIdLimpio,
              asignadoPorRol: rolAsignador,
              viaje: nuevoViaje
            });
            io.to(scope.remiseriaId).emit('viaje_asignado', {
              choferId: choferIdLimpio,
              asignadoPorRol: rolAsignador,
              viaje: nuevoViaje
            });
            io.to(scope.remiseriaId).emit('viaje_estado_actualizado', {
              viajeId: nuevoViaje.id,
              estado: 'PENDIENTE',
              choferId: choferIdLimpio,
              asignadoPorRol: rolAsignador,
              mensaje: 'Viaje ofrecido al chofer, pendiente de aceptación',
              viaje: nuevoViaje
            });
          }
        }
      } catch (socketErr) {
        console.warn('Aviso socket viaje express:', socketErr);
      }

      let notificacionChofer = null;
      if (choferIdLimpio && choferEncontrado) {
        notificacionChofer = await enviarAvisoViajeAsignadoOffline({
          chofer: choferEncontrado,
          viaje: nuevoViaje,
          asignadoPorRol: rolAsignador,
        });
      }

      res.status(201).json({
        success: true,
        data: nuevoViaje,
        notificacionChofer,
        message: choferIdLimpio ? 'Viaje despachado al móvil (pendiente de aceptación por el chofer)' : 'Viaje ingresado a la cola sin asignar'
      });
    } catch (error) {
      console.error('Error creando viaje express:', error);
      res.status(500).json({ success: false, message: 'Error al registrar viaje express' });
    }
  },

  // 3. Reasignación rápida de móvil en caliente (1 clic)
  async reasignarViaje(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { id } = req.params;
      const { nuevoChoferId, nuevoVehiculoId, motivo, forzarBloqueo } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      if (!nuevoChoferId) {
        return res.status(400).json({ success: false, message: 'Debe seleccionar el nuevo chofer' });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'No se encontró una remisería asociada al usuario' });
      }

      const viaje = await prisma.viaje.findUnique({
        where: { id },
        include: { chofer: { omit: { fotoUrl: true } }, cliente: true }
      });

      if (!viaje) {
        return res.status(404).json({ success: false, message: 'Viaje no encontrado' });
      }

      const choferAnteriorId = viaje.choferId;

      const nuevoChofer = await prisma.chofer.findUnique({
        where: { id: nuevoChoferId },
        omit: { fotoUrl: true },
        include: { vehiculo: true }
      });

      if (!nuevoChofer) {
        return res.status(404).json({ success: false, message: 'Nuevo chofer no encontrado' });
      }

      if (!forzarBloqueo) {
        const bloqueo = await verificarBloqueoMutuoDb({
          remiseriaId: scope.remiseriaId,
          choferId: nuevoChofer.id,
          clienteId: viaje.clienteId,
          clienteTelefono: viaje.clienteTelefono || viaje.cliente?.telefono || null,
        });
        if (bloqueo) {
          return res.status(409).json({
            success: false,
            code: 'BLOQUEO_MUTUO_EXISTENTE',
            message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
          });
        }
      }

      const rolAsignador = req.user?.rol || 'COORDINADOR';
      const finalVehiculoId = nuevoVehiculoId || nuevoChofer.vehiculoId || null;
      // Tanto viajes normales como de ART esperan aceptación o rechazo del nuevo chofer.
      const viajeActualizado = await prisma.viaje.update({
        where: { id },
        data: {
          choferId: nuevoChofer.id,
          vehiculoId: finalVehiculoId,
          choferAnteriorId: choferAnteriorId || undefined,
          motivoReasignacion: motivo || 'Reasignación operativa por central',
          estado: 'PENDIENTE',
          asignadoPorRol: rolAsignador,
          ofertaDirectaEn: new Date(),
          ofertaRecordatorioEn: null,
          ofertaAvisoDuenioEn: null
        },
        include: {
          cliente: true,
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true,
              isOnline: true,
              vehiculo: true
            }
          },
          vehiculo: true
        }
      });

      await prisma.appUsage.create({
        data: {
          userId: coordinadorId,
          userEmail: scope.userEmail,
          action: rolAsignador === 'DUENIO' ? 'DUENIO_REASSIGN_VIAJE' : 'REASSIGN_VIAJE',
          details: JSON.stringify({
            viajeId: id,
            choferAnteriorId,
            nuevoChoferId,
            motivo,
            asignadoPorRol: rolAsignador
          }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null
        }
      });

      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io) {
          if (choferAnteriorId) {
            io.to(scope.remiseriaId).emit('viaje_retirado_chofer', {
              choferId: choferAnteriorId,
              viajeId: id,
              motivo: motivo || 'Viaje reasignado a otro móvil por la central'
            });
          }

          io.to(scope.remiseriaId).emit('viaje_asignado_directo', {
            choferId: nuevoChofer.id,
            asignadoPorRol: rolAsignador,
            viaje: viajeActualizado
          });

          io.to(scope.remiseriaId).emit('viaje_estado_actualizado', {
            viajeId: id,
            estado: viajeActualizado.estado,
            choferId: nuevoChofer.id,
            asignadoPorRol: rolAsignador,
            esProgramadoArt: Boolean(viajeActualizado.artEmpresaId),
            mensaje: `Viaje ofrecido a ${nuevoChofer.nombre} ${nuevoChofer.apellido}, pendiente de aceptación`,
            viaje: viajeActualizado
          });

          // Al pasajero se le informa el nuevo chofer recién cuando acepta (aceptarViaje)
        }
      } catch (socketErr) {
        console.warn('Aviso socket reasignar viaje:', socketErr);
      }

      const notificacionChofer = await enviarAvisoViajeAsignadoOffline({
        chofer: nuevoChofer,
        viaje: viajeActualizado,
        asignadoPorRol: rolAsignador,
      });

      res.json({
        success: true,
        data: viajeActualizado,
        notificacionChofer,
        message: `Viaje enviado a ${nuevoChofer.nombre} ${nuevoChofer.apellido} (pendiente de aceptación)`
      });
    } catch (error) {
      console.error('Error al reasignar viaje:', error);
      res.status(500).json({ success: false, message: 'Error interno al reasignar el viaje' });
    }
  },

  // 4. Auditoría de cancelaciones
  async getAuditoriaCancelaciones(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      let remiseriaIdScope: string | null = coordinador?.remiseriaId || null;
      if (!remiseriaIdScope && req.user?.rol === 'DUENIO') {
        const duenio = await prisma.duenio.findUnique({
          where: { userId: coordinadorId },
          include: { remiserias: { select: { remiseriaId: true } } }
        });
        remiseriaIdScope = duenio?.remiserias?.[0]?.remiseriaId || null;
      }

      if (!remiseriaIdScope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const { fechaDesde, fechaHasta, canceladoPor } = req.query;

      const whereClause: any = {
        remiseriaId: remiseriaIdScope,
        estado: 'CANCELADO'
      };

      if (canceladoPor && typeof canceladoPor === 'string' && ['CLIENTE', 'CHOFER', 'COORDINADOR'].includes(canceladoPor.toUpperCase())) {
        whereClause.canceladoPor = canceladoPor.toUpperCase();
      }

      if (fechaDesde || fechaHasta) {
        whereClause.fecha = {};
        if (fechaDesde && typeof fechaDesde === 'string') {
          whereClause.fecha.gte = new Date(fechaDesde);
        }
        if (fechaHasta && typeof fechaHasta === 'string') {
          const hasta = new Date(fechaHasta);
          if (fechaHasta.length === 10) hasta.setHours(23, 59, 59, 999);
          whereClause.fecha.lte = hasta;
        }
      }

      const viajesCancelados = await prisma.viaje.findMany({
        where: whereClause,
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              vehiculo: true
            }
          }
        },
        orderBy: {
          fecha: 'desc'
        },
        take: 300
      });

      const totalCancelados = viajesCancelados.length;
      const canceladosCliente = viajesCancelados.filter((v) => v.canceladoPor === 'CLIENTE').length;
      const canceladosChofer = viajesCancelados.filter((v) => v.canceladoPor === 'CHOFER').length;
      const canceladosCoordinador = viajesCancelados.filter((v) => v.canceladoPor === 'COORDINADOR' || !v.canceladoPor).length;
      const conCostoMinimo = viajesCancelados.filter((v) => v.debeAbonarMinimo || (v.costoCancelacion && v.costoCancelacion > 0)).length;
      const totalRecaudadoCancelaciones = viajesCancelados.reduce((acc, v) => acc + (v.costoCancelacion || 0), 0);

      const motivosConteo: Record<string, number> = {};
      viajesCancelados.forEach((v) => {
        const motivoKey = (v.motivoCancelacion || 'Sin motivo especificado').trim();
        motivosConteo[motivoKey] = (motivosConteo[motivoKey] || 0) + 1;
      });

      const rankingMotivos = Object.entries(motivosConteo)
        .map(([motivo, cantidad]) => ({ motivo, cantidad }))
        .sort((a, b) => b.cantidad - a.cantidad);

      res.json({
        success: true,
        data: {
          metricas: {
            totalCancelados,
            canceladosCliente,
            canceladosChofer,
            canceladosCoordinador,
            conCostoMinimo,
            totalRecaudadoCancelaciones,
            rankingMotivos
          },
          viajes: viajesCancelados
        }
      });
    } catch (error) {
      console.error('Error obteniendo auditoría de cancelaciones:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // 5. Configuración de tarifas especiales (Lluvia, Nocturna, Feriado)
  async getConfiguracionTarifas(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const coordinador = await prisma.coordinador.findFirst({
        where: { userId: coordinadorId },
        include: { remiseria: true }
      });

      if (!coordinador) {
        return res.status(404).json({ success: false, message: 'Coordinador no encontrado' });
      }

      const rem = coordinador.remiseria;
      res.json({
        success: true,
        data: {
          tarifaEspecialActiva: rem.tarifaEspecialActiva || 'NORMAL',
          porcentajeRecargoTarifa: rem.porcentajeRecargoTarifa || 0,
          bajadaBandera: rem.bajadaBandera || 3500,
          valorKm: rem.valorKm || 1300,
          valorHoraEspera: rem.valorHoraEspera || 12000
        }
      });
    } catch (error) {
      console.error('Error al obtener configuración de tarifas:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async updateConfiguracionTarifas(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      let remiseriaIdScope: string | null = coordinador?.remiseriaId || null;
      if (!remiseriaIdScope && req.user?.rol === 'DUENIO') {
        const duenio = await prisma.duenio.findUnique({
          where: { userId: coordinadorId },
          include: { remiserias: { select: { remiseriaId: true } } }
        });
        remiseriaIdScope = duenio?.remiserias?.[0]?.remiseriaId || null;
      }

      if (!remiseriaIdScope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const { tarifaEspecialActiva, porcentajeRecargoTarifa, bajadaBandera, valorKm, valorHoraEspera } = req.body;

      const dataToUpdate: any = {};
      if (tarifaEspecialActiva !== undefined) dataToUpdate.tarifaEspecialActiva = tarifaEspecialActiva;
      if (porcentajeRecargoTarifa !== undefined) dataToUpdate.porcentajeRecargoTarifa = parseFloat(porcentajeRecargoTarifa);
      if (bajadaBandera !== undefined) dataToUpdate.bajadaBandera = parseFloat(bajadaBandera);
      if (valorKm !== undefined) dataToUpdate.valorKm = parseFloat(valorKm);
      if (valorHoraEspera !== undefined) dataToUpdate.valorHoraEspera = parseFloat(valorHoraEspera);

      const updatedRemiseria = await prisma.remiseria.update({
        where: { id: remiseriaIdScope },
        data: dataToUpdate
      });

      invalidateRemiseriaCache(updatedRemiseria.id);

      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io) {
          io.to(remiseriaIdScope).emit('tarifa_configuracion_actualizada', {
            tarifaEspecialActiva: updatedRemiseria.tarifaEspecialActiva,
            porcentajeRecargoTarifa: updatedRemiseria.porcentajeRecargoTarifa,
            bajadaBandera: updatedRemiseria.bajadaBandera,
            valorKm: updatedRemiseria.valorKm
          });
        }
      } catch (socketErr) {
        console.warn('Aviso socket tarifas:', socketErr);
      }

      res.json({
        success: true,
        data: updatedRemiseria,
        message: 'Configuración de tarifas actualizada exitosamente'
      });
    } catch (error) {
      console.error('Error actualizando tarifas:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // 6. Estado de Atención de la Central (Abierta / En Pausa por Tormenta, Emergencia o Fiestas)
  async getEstadoAtencionCentral(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const coordinador = await prisma.coordinador.findFirst({
        where: { userId },
        include: { remiseria: true }
      });

      let rem = coordinador?.remiseria || null;
      if (!rem) {
        rem = await prisma.remiseria.findFirst({ where: { estado: true } }) || await prisma.remiseria.findFirst();
      }

      if (!rem) {
        return res.status(404).json({ success: false, message: 'Remisería no encontrada' });
      }

      return res.json({
        success: true,
        data: {
          remiseriaId: rem.id,
          nombreFantasia: rem.nombreFantasia,
          agenciaAbierta: rem.agenciaAbierta !== false,
          mensajeCierre: rem.mensajeCierre || '',
          cierreAutomaticoFiestas: rem.cierreAutomaticoFiestas !== false,
          estadoOperativo: checkAgenciaEstado(rem)
        }
      });
    } catch (error) {
      console.error('Error obteniendo estado de atención de la central:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async updateEstadoAtencionCentral(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      const rol = req.user?.rol;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      if (rol !== 'COORDINADOR' && rol !== 'DUENIO' && rol !== 'ADMIN') {
        return res.status(403).json({ success: false, message: 'No autorizado' });
      }

      const coordinador = await prisma.coordinador.findFirst({
        where: { userId }
      });

      let targetRemiseriaId = coordinador?.remiseriaId || null;
      if (!targetRemiseriaId && rol === 'DUENIO') {
        const duenio = await prisma.duenio.findUnique({
          where: { userId },
          include: { remiserias: true }
        });
        targetRemiseriaId = duenio?.remiserias?.[0]?.remiseriaId || null;
      }
      if (!targetRemiseriaId) {
        const remDefault = await prisma.remiseria.findFirst({ where: { estado: true } }) || await prisma.remiseria.findFirst();
        targetRemiseriaId = remDefault?.id || null;
      }

      if (!targetRemiseriaId) {
        return res.status(404).json({ success: false, message: 'Remisería no encontrada' });
      }

      const { agenciaAbierta, mensajeCierre, cierreAutomaticoFiestas } = req.body;
      const dataToUpdate: any = {};

      if (agenciaAbierta !== undefined) dataToUpdate.agenciaAbierta = Boolean(agenciaAbierta);
      if (mensajeCierre !== undefined) dataToUpdate.mensajeCierre = String(mensajeCierre);
      if (cierreAutomaticoFiestas !== undefined) dataToUpdate.cierreAutomaticoFiestas = Boolean(cierreAutomaticoFiestas);

      const updatedRemiseria = await prisma.remiseria.update({
        where: { id: targetRemiseriaId },
        data: dataToUpdate
      });

      invalidateRemiseriaCache(updatedRemiseria.id);

      // Emitir actualización en vivo a App de Clientes, Panel Dueño y otros Coordinadores
      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io) {
          io.emit('agencia_estado_actualizado', {
            remiseriaId: updatedRemiseria.id,
            agenciaAbierta: updatedRemiseria.agenciaAbierta,
            mensajeCierre: updatedRemiseria.mensajeCierre,
            cierreAutomaticoFiestas: updatedRemiseria.cierreAutomaticoFiestas,
            estadoOperativo: checkAgenciaEstado(updatedRemiseria)
          });
        }
      } catch (socketErr) {
        console.warn('Aviso socket agencia_estado_actualizado:', socketErr);
      }

      return res.json({
        success: true,
        data: {
          remiseriaId: updatedRemiseria.id,
          agenciaAbierta: updatedRemiseria.agenciaAbierta,
          mensajeCierre: updatedRemiseria.mensajeCierre,
          cierreAutomaticoFiestas: updatedRemiseria.cierreAutomaticoFiestas,
          estadoOperativo: checkAgenciaEstado(updatedRemiseria)
        },
        message: updatedRemiseria.agenciaAbierta
          ? 'Central habilitada y recibiendo viajes'
          : 'Central puesta en pausa / cerrada temporalmente'
      });
    } catch (error) {
      console.error('Error actualizando estado de atención de la central:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Reportes y métricas simplificadas del coordinador: facturación y viajes por auto + picos por hora
  async getReportesMetricas(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      const rol = req.user?.rol;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const coordinador = await prisma.coordinador.findFirst({ where: { userId } });
      let remiseriaId = coordinador?.remiseriaId || null;

      if (!remiseriaId && rol === 'DUENIO') {
        const duenio = await prisma.duenio.findUnique({
          where: { userId },
          include: { remiserias: true }
        });
        remiseriaId = duenio?.remiserias?.[0]?.remiseriaId || null;
      }
      if (!remiseriaId) {
        const remDefault =
          (await prisma.remiseria.findFirst({ where: { estado: true } })) ||
          (await prisma.remiseria.findFirst());
        remiseriaId = remDefault?.id || null;
      }

      if (!remiseriaId) {
        return res.status(404).json({ success: false, message: 'Remisería no encontrada' });
      }

      const periodo = String(req.query.periodo || 'hoy').toLowerCase();
      const ARG_OFFSET_MS = 3 * 60 * 60 * 1000;
      const ahoraArg = new Date(Date.now() - ARG_OFFSET_MS);
      const y = ahoraArg.getUTCFullYear();
      const m = ahoraArg.getUTCMonth();
      const d = ahoraArg.getUTCDate();

      // Medianoche Argentina en UTC = 03:00:00Z
      let desde: Date;
      let hasta: Date;

      if (periodo === 'ayer') {
        desde = new Date(Date.UTC(y, m, d - 1, 3, 0, 0, 0));
        hasta = new Date(Date.UTC(y, m, d, 2, 59, 59, 999));
      } else if (periodo === 'semana') {
        const dayOfWeek = ahoraArg.getUTCDay(); // 0=Dom .. 6=Sab
        const diffLunes = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
        desde = new Date(Date.UTC(y, m, d - diffLunes, 3, 0, 0, 0));
        hasta = new Date(Date.UTC(y, m, d + 1, 2, 59, 59, 999));
      } else if (periodo === 'mes') {
        desde = new Date(Date.UTC(y, m, 1, 3, 0, 0, 0));
        hasta = new Date(Date.UTC(y, m, d + 1, 2, 59, 59, 999));
      } else {
        // hoy
        desde = new Date(Date.UTC(y, m, d, 3, 0, 0, 0));
        hasta = new Date(Date.UTC(y, m, d + 1, 2, 59, 59, 999));
      }

      const viajes = await prisma.viaje.findMany({
        where: {
          remiseriaId,
          estado: 'COMPLETADO',
          fecha: { gte: desde, lte: hasta }
        },
        select: {
          id: true,
          precio: true,
          fecha: true,
          choferId: true,
          vehiculoId: true,
          chofer: {
            select: {
              id: true,
              numeroChofer: true,
              nombre: true,
              apellido: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true
                }
              }
            }
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true
            }
          }
        }
      });

      const porAutoMap = new Map<
        string,
        {
          key: string;
          numeroMovil: string;
          patente: string;
          vehiculo: string;
          choferes: Set<string>;
          cantidadViajes: number;
          totalFacturado: number;
        }
      >();

      const horasCount = Array.from({ length: 24 }, (_, h) => ({
        hora: `${String(h).padStart(2, '0')}:00`,
        horaNum: h,
        cantidad: 0
      }));

      let totalFacturadoGeneral = 0;

      for (const v of viajes) {
        const precio = Number(v.precio) || 0;
        totalFacturadoGeneral += precio;

        // Hora en Argentina (UTC-3)
        const fechaArg = new Date(new Date(v.fecha).getTime() - ARG_OFFSET_MS);
        const hArg = fechaArg.getUTCHours();
        if (hArg >= 0 && hArg < 24) {
          horasCount[hArg].cantidad += 1;
        }

        const veh = v.vehiculo || v.chofer?.vehiculo || null;
        const autoKey = veh?.id || v.choferId || 'sin-asignar';
        const numeroMovil = v.chofer?.numeroChofer || '-';
        const patente = veh?.patente || 'Sin patente';
        const modelo = veh ? `${veh.marca || ''} ${veh.modelo || ''}`.trim() : 'Móvil';
        const choferNombre = v.chofer
          ? `${v.chofer.nombre || ''} ${v.chofer.apellido || ''}`.trim()
          : 'Sin chofer';

        let entry = porAutoMap.get(autoKey);
        if (!entry) {
          entry = {
            key: autoKey,
            numeroMovil,
            patente,
            vehiculo: modelo || 'Móvil',
            choferes: new Set<string>(),
            cantidadViajes: 0,
            totalFacturado: 0
          };
          porAutoMap.set(autoKey, entry);
        }
        if (entry.numeroMovil === '-' && numeroMovil !== '-') {
          entry.numeroMovil = numeroMovil;
        }
        if (choferNombre) entry.choferes.add(choferNombre);
        entry.cantidadViajes += 1;
        entry.totalFacturado += precio;
      }

      const autos = Array.from(porAutoMap.values())
        .map((a) => ({
          id: a.key,
          numeroMovil: a.numeroMovil,
          patente: a.patente,
          vehiculo: a.vehiculo,
          choferNombre: Array.from(a.choferes).join(' / '),
          cantidadViajes: a.cantidadViajes,
          totalFacturado: Math.round(a.totalFacturado * 100) / 100
        }))
        .sort((a, b) => b.totalFacturado - a.totalFacturado);

      const horaPicoObj = horasCount.reduce(
        (best, cur) => (cur.cantidad > best.cantidad ? cur : best),
        horasCount[0]
      );

      return res.json({
        success: true,
        data: {
          periodo,
          desde: desde.toISOString(),
          hasta: hasta.toISOString(),
          totalViajes: viajes.length,
          totalFacturado: Math.round(totalFacturadoGeneral * 100) / 100,
          autosActivos: autos.length,
          horaPico: horaPicoObj && horaPicoObj.cantidad > 0 ? horaPicoObj.hora : null,
          maxViajesHora: horaPicoObj?.cantidad || 0,
          autos,
          viajesPorHora: horasCount
        }
      });
    } catch (error) {
      console.error('Error obteniendo reportes y métricas del coordinador:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Listado de Empresas / Clientes con Cuenta Corriente habilitada (acceso 1 clic en Nuevo Viaje)
  async getClientesCuentaCorriente(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const coordinador = await prisma.coordinador.findFirst({ where: { userId } });
      const remiseriaId = coordinador?.remiseriaId || null;

      const clientes = await prisma.cliente.findMany({
        where: {
          activo: true,
          cuentaCorrienteHabilitada: true,
          AND: [
            ...(remiseriaId ? [{ OR: [{ remiseriaId }, { remiseriaId: null }] }] : []),
            {
              OR: [
                { apellido: { in: ['(Empresa)', '(Institución)'] } },
                { email: { endsWith: '@empresa.brunoremises.com.ar' } }
              ]
            }
          ]
        },
        select: {
          id: true,
          nombre: true,
          apellido: true,
          dni: true,
          telefono: true,
          email: true,
          direccion: true,
          cuentaCorrienteHabilitada: true,
          direccionesFrecuentes: true
        },
        orderBy: { nombre: 'asc' },
        take: 40
      });

      const data = clientes.map((c) => {
        let lugaresFrecuentes: Array<{ alias: string; direccion: string; lat?: number; lon?: number }> = [];
        if (c.direccionesFrecuentes) {
          try {
            const parsed =
              typeof c.direccionesFrecuentes === 'string'
                ? JSON.parse(c.direccionesFrecuentes)
                : c.direccionesFrecuentes;
            if (Array.isArray(parsed)) {
              lugaresFrecuentes = parsed
                .filter((d: any) => d && typeof d.direccion === 'string' && d.direccion.trim())
                .map((d: any) => ({
                  alias: String(d.alias || 'Favorito').trim(),
                  direccion: String(d.direccion).trim(),
                  lat: d.lat !== undefined && !isNaN(Number(d.lat)) ? Number(d.lat) : undefined,
                  lon: d.lon !== undefined && !isNaN(Number(d.lon)) ? Number(d.lon) : undefined,
                }));
            }
          } catch {}
        }
        return {
          ...c,
          nombreMostrar:
            c.apellido === '(Empresa)' ? c.nombre : `${c.nombre} ${c.apellido}`.trim(),
          lugaresFrecuentes
        };
      });

      return res.json({ success: true, data });
    } catch (error) {
      console.error('Error listando cuentas corrientes para coordinador:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // ==========================================================================
  // R5: COTIZACIONES DE LARGA DISTANCIA (>= 20 KM) PARA EL COORDINADOR
  // ==========================================================================

  async getCotizacionesLargaDistanciaPendientes(req: AuthenticatedRequest, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'No se encontró una remisería asociada' });
      }

      const pendientes = await prisma.cotizacionLargaDistancia.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          estado: 'PENDIENTE_PRECIO',
        },
        orderBy: { createdAt: 'asc' },
      });

      return res.json({
        success: true,
        data: pendientes,
      });
    } catch (error) {
      console.error('Error obteniendo cotizaciones de larga distancia pendientes:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async responderCotizacionLargaDistancia(req: AuthenticatedRequest, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'No se encontró una remisería asociada' });
      }

      const { id } = req.params;
      const { precio, notasCoordinador, mandadoPagoCompra } = req.body || {};
      const precioNum = Number(precio);

      if (!Number.isFinite(precioNum) || precioNum <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Ingresá un importe válido mayor a 0 para cotizar el viaje.',
        });
      }

      const cotizacion = await prisma.cotizacionLargaDistancia.findUnique({
        where: { id },
      });

      if (!cotizacion || cotizacion.remiseriaId !== scope.remiseriaId) {
        return res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      }

      if (cotizacion.estado === 'ACEPTADA' || cotizacion.estado === 'CANCELADA') {
        return res.status(400).json({
          success: false,
          message: `La cotización ya fue ${cotizacion.estado === 'ACEPTADA' ? 'aceptada' : 'cancelada'}.`,
        });
      }

      const mandadoPagoAcordado =
        cotizacion.tipoServicio === 'MANDADO'
          ? cotizacion.mandadoPagoCompra === 'PAGO_EN_COMERCIO'
            ? 'PAGO_EN_COMERCIO'
            : mandadoPagoCompra === 'TRANSFERENCIA_CHOFER' || mandadoPagoCompra === 'RETIRAR_EFECTIVO'
            ? mandadoPagoCompra
            : mandadoPagoCompra === 'PAGO_EN_COMERCIO'
            ? 'PAGO_EN_COMERCIO'
            : cotizacion.mandadoPagoCompra || 'COORDINAR_CON_CLIENTE'
          : null;

      const precioRedondeado = Math.round(precioNum);
      const updated = await prisma.cotizacionLargaDistancia.update({
        where: { id },
        data: {
          estado: 'COTIZADA',
          precioAsignado: precioRedondeado,
          notasCoordinador: notasCoordinador ? String(notasCoordinador).trim() : null,
          ...(mandadoPagoAcordado !== null ? { mandadoPagoCompra: mandadoPagoAcordado } : {}),
          coordinadorId: req.user?.id || null,
          cotizadaEn: new Date(),
        },
      });

      // Emitir evento en tiempo real a la sala de la remisería (App Cliente y Panel Coordinador)
      try {
        const { getIO } = await import('../lib/socket');
        getIO().to(scope.remiseriaId).emit('cotizacion_larga_distancia_respondida', {
          cotizacionId: updated.id,
          remiseriaId: updated.remiseriaId,
          clienteId: updated.clienteId,
          canal: updated.canal,
          estado: updated.estado,
          precioAsignado: updated.precioAsignado,
          notasCoordinador: updated.notasCoordinador,
          origen: updated.origen,
          destino: updated.destino,
          distanciaKm: updated.distanciaKm,
          tipoServicio: updated.tipoServicio,
          mandadoPagoCompra: updated.mandadoPagoCompra,
        });
      } catch (sockErr) {
        console.warn('Socket aviso responderCotizacionLargaDistancia:', sockErr);
      }

      // Notificar al cliente según canal de origen
      if (updated.canal === 'WHATSAPP' && updated.clienteTelefono) {
        try {
          const { whatsappBotService } = await import('../services/whatsappBotService');
          await whatsappBotService.notificarPrecioCotizacionLargaDistancia(updated);
        } catch (waErr) {
          console.warn('Error notificando cotización larga distancia por WhatsApp:', waErr);
        }
      } else if (updated.canal === 'APP' && updated.clienteId) {
        try {
          const { pushNotificationService } = await import('../services/pushNotificationService');
          const pushTitle =
            updated.tipoServicio === 'ENVIO'
              ? '📦 ¡Tu envío fue cotizado!'
              : updated.tipoServicio === 'MANDADO'
              ? '🛍️ ¡Tu mandado fue cotizado!'
              : '🛣️ ¡Tu viaje de larga distancia fue cotizado!';
          pushNotificationService
            .enviarACliente(updated.clienteId, {
              title: pushTitle,
              body: `${updated.origen} ➔ ${updated.destino}: $${precioRedondeado.toLocaleString('es-AR')}. Confirmalo en la app.`,
              url: updated.esReserva
                ? `/cliente/reserva?cotizacionId=${updated.id}`
                : `/cliente/app?cotizacionId=${updated.id}`,
              tag: `cotizacion-${updated.id}`,
              data: {
                cotizacionId: updated.id,
                precioAsignado: precioRedondeado,
                tipoServicio: updated.tipoServicio,
              },
            })
            .catch(() => {});
        } catch {}
      }

      return res.json({
        success: true,
        data: updated,
        message: 'Cotización guardada y notificada al cliente.',
      });
    } catch (error) {
      console.error('Error respondiendo cotización de larga distancia:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async cancelarCotizacionLargaDistancia(req: AuthenticatedRequest, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'No se encontró una remisería asociada' });
      }

      const { id } = req.params;
      const { motivo } = req.body || {};

      const cotizacion = await prisma.cotizacionLargaDistancia.findUnique({
        where: { id },
      });

      if (!cotizacion || cotizacion.remiseriaId !== scope.remiseriaId) {
        return res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      }

      const motivoFinal = motivo && String(motivo).trim()
        ? String(motivo).trim()
        : 'Cotización cancelada por el coordinador';

      const updated = await prisma.cotizacionLargaDistancia.update({
        where: { id },
        data: {
          estado: 'CANCELADA',
          notasCoordinador: motivoFinal,
          coordinadorId: req.user?.id || null,
        },
      });

      try {
        const { getIO } = await import('../lib/socket');
        getIO().to(scope.remiseriaId).emit('cotizacion_larga_distancia_respondida', {
          cotizacionId: updated.id,
          remiseriaId: updated.remiseriaId,
          clienteId: updated.clienteId,
          canal: updated.canal,
          estado: 'CANCELADA',
          precioAsignado: null,
          notasCoordinador: motivoFinal,
          origen: updated.origen,
          destino: updated.destino,
          distanciaKm: updated.distanciaKm,
          tipoServicio: updated.tipoServicio,
          mandadoPagoCompra: updated.mandadoPagoCompra,
        });
      } catch {}

      if (updated.canal === 'WHATSAPP' && updated.clienteTelefono) {
        try {
          const { whatsappService } = await import('../services/whatsappService');
          await whatsappService.enviarTexto(
            updated.clienteTelefono,
            `❌ *Solicitud de viaje cancelada*\n\nLa central no pudo confirmar el viaje (${updated.origen} ➔ ${updated.destino}).\nMotivo: ${motivoFinal}\n\nPodés comunicarte con nuestros teléfonos fijos (2346-427637 / 2346-433000) o escribirnos *MENU* para otro pedido.`
          );
        } catch {}
      } else if (updated.canal === 'APP' && updated.clienteId) {
        try {
          const { pushNotificationService } = await import('../services/pushNotificationService');
          pushNotificationService
            .enviarACliente(updated.clienteId, {
              title: 'Cotización cancelada por la central',
              body: `${updated.origen} ➔ ${updated.destino}: ${motivoFinal}`,
              url: '/cliente/app',
              tag: `cotizacion-cancel-${updated.id}`,
            })
            .catch(() => {});
        } catch {}
      }

      return res.json({
        success: true,
        data: updated,
        message: 'Cotización cancelada.',
      });
    } catch (error) {
      console.error('Error cancelando cotización de larga distancia:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async getAuditoriaAppChoferes(req: AuthenticatedRequest, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'No se encontró una remisería asociada' });
      }

      const dias = Math.min(30, Math.max(1, Number(req.query.dias) || 7));
      const desde = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);

      const choferes = await prisma.chofer.findMany({
        where: { remiseriaId: scope.remiseriaId },
        select: {
          id: true,
          userId: true,
          numeroChofer: true,
          nombre: true,
          apellido: true,
          vehiculo: { select: { patente: true } },
        },
      });

      const userIds = choferes.map((c) => c.userId).filter((id): id is string => Boolean(id));
      const choferByUserId = new Map(choferes.filter((c) => c.userId).map((c) => [c.userId!, c]));

      if (userIds.length === 0) {
        return res.json({ success: true, data: [] });
      }

      const logs = await prisma.appUsage.findMany({
        where: {
          userId: { in: userIds },
          createdAt: { gte: desde },
          action: {
            in: [
              'CHOFER_APP_CERRADA_EN_TURNO',
              'CHOFER_APP_SEGUNDO_PLANO_EN_TURNO',
              'CHOFER_APP_REABIERTA_EN_TURNO',
            ],
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });

      const data = logs.map((log) => {
        let parsed: any = {};
        try {
          parsed = log.details ? JSON.parse(log.details) : {};
        } catch {}
        const chofer = choferByUserId.get(log.userId);
        return {
          id: log.id,
          action: log.action,
          createdAt: log.createdAt,
          choferId: parsed.choferId || chofer?.id || null,
          numeroChofer: parsed.numeroChofer || chofer?.numeroChofer || '',
          choferNombre:
            parsed.choferNombre ||
            (chofer ? `${chofer.nombre} ${chofer.apellido}`.trim() : log.userEmail),
          patente: parsed.patente || chofer?.vehiculo?.patente || null,
          enViaje: Boolean(parsed.enViaje),
          viajeId: parsed.viajeId || null,
          viajeEstado: parsed.viajeEstado || null,
          duracionSegundos: parsed.duracionSegundos ?? null,
          reason: parsed.reason || null,
          lat: parsed.lat ?? null,
          lng: parsed.lng ?? null,
        };
      });

      return res.json({ success: true, data });
    } catch (error) {
      console.error('Error obteniendo auditoría de app de choferes:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  /**
   * Envía un mensaje directo desde la central (coordinador / dueño) a uno, varios o todos los choferes activos.
   * Emite por WebSocket en tiempo real y dispara notificación push para quienes tengan la app en segundo plano.
   */
  async enviarMensajeChoferes(req: Request, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(403).json({ success: false, message: 'No autorizado' });
      }

      const rawMensaje = typeof req.body?.mensaje === 'string' ? req.body.mensaje.trim() : '';
      if (!rawMensaje) {
        return res.status(400).json({ success: false, message: 'El mensaje no puede estar vacío' });
      }
      if (rawMensaje.length > 500) {
        return res.status(400).json({ success: false, message: 'El mensaje no puede superar los 500 caracteres' });
      }

      const todos = Boolean(req.body?.todos);
      const choferIdsInput: string[] = Array.isArray(req.body?.choferIds)
        ? req.body.choferIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)
        : [];

      if (!todos && choferIdsInput.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Seleccioná al menos un chofer o elegí enviar a todos',
        });
      }

      const destinatarios = await prisma.chofer.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          estado: 'ACTIVO',
          ...(todos ? {} : { id: { in: choferIdsInput } }),
        },
        select: {
          id: true,
          userId: true,
          nombre: true,
          apellido: true,
          numeroChofer: true,
        },
      });

      if (destinatarios.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'No se encontraron choferes activos destinatarios',
        });
      }

      const usuario = (req as any).user;
      const remitenteNombre =
        usuario?.coordinador?.nombre ||
        usuario?.duenio?.nombre ||
        (usuario?.rol === 'DUENIO' ? 'Dueño' : 'Coordinador');
      const remitenteRol = usuario?.rol || 'COORDINADOR';

      const payload = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        remiseriaId: scope.remiseriaId,
        mensaje: rawMensaje,
        remitenteNombre,
        remitenteRol,
        todos,
        choferIds: destinatarios.map((c) => c.id),
        fecha: new Date().toISOString(),
      };

      const { getIO } = await import('../lib/socket');
      const io = getIO();
      if (io) {
        io.to(scope.remiseriaId).emit('mensaje_central_chofer', payload);
      }

      const { pushNotificationService } = await import('../services/pushNotificationService');
      await Promise.allSettled(
        destinatarios
          .filter((c) => Boolean(c.userId))
          .map((c) =>
            pushNotificationService.enviarAUsuario(c.userId!, {
              title: `📢 Mensaje de ${remitenteNombre}`,
              body: rawMensaje,
              tag: `mensaje-central-${payload.id}`,
              url: '/chofer/app',
              requireInteraction: true,
              data: { tipo: 'MENSAJE_CENTRAL', ...payload },
            })
          )
      );

      return res.json({
        success: true,
        totalDestinatarios: destinatarios.length,
        message: todos
          ? `Mensaje enviado a todos los choferes (${destinatarios.length})`
          : `Mensaje enviado a ${destinatarios.length} chofer(es)`,
      });
    } catch (error) {
      console.error('Error enviando mensaje a choferes:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },
};
