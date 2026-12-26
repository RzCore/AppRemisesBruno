export interface OsmGeomPoint {
  lat: number;
  lon: number;
}

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, any>;
  nodes?: number[];
  geometry?: OsmGeomPoint[];
  members?: Array<{
    type: 'node' | 'way' | 'relation';
    ref: number;
    role?: string;
  }>;
}

export interface RadarEnriquecido {
  osmId: string;
  nodeId: number;
  nombre: string;
  ruta: string | null;
  latitud: number;
  longitud: number;
  velocidadMaxima: number | null;
  sentido: string | null;
  wayIds: string[];
  headings: number[];
  highwayType: string | null;
}

const CARDINAL_MAP: Record<string, number> = {
  N: 0,
  NNE: 23,
  NE: 45,
  ENE: 68,
  E: 90,
  ESE: 113,
  SE: 135,
  SSE: 158,
  S: 180,
  SSW: 203,
  SW: 225,
  WSW: 248,
  W: 270,
  WNW: 293,
  NW: 315,
  NNW: 338,
};

const HIGHWAY_PRIORITY: string[] = [
  'motorway',
  'motorway_link',
  'trunk',
  'trunk_link',
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
  'tertiary',
  'tertiary_link',
  'unclassified',
  'residential',
  'living_street',
];

export const HIGHWAYS_EXCLUIDOS_HUERFANOS = new Set([
  'footway',
  'pedestrian',
  'path',
  'steps',
  'cycleway',
  'service',
  'corridor',
  'bridleway',
  'track',
]);

export function normalizarAngulo(deg: number): number {
  return ((Math.round(deg) % 360) + 360) % 360;
}

export function calcularBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  const rad = Math.atan2(y, x);
  return normalizarAngulo((rad * 180) / Math.PI);
}

export function parsearVelocidadMaxima(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  const str = String(raw).trim();
  if (!str) return null;
  // Ignorar etiquetas no numéricas como "signals", "none", "variable", "AR:urban"
  if (!/^\d{2,3}(\s*(km\/h|kmh|kph))?$/i.test(str)) {
    const match = str.match(/\b(\d{2,3})\s*(?:km\/h|kmh|kph)\b/i);
    if (!match) return null;
    const v = parseInt(match[1], 10);
    return v >= 10 && v <= 160 ? v : null;
  }
  const v = parseInt(str, 10);
  return v >= 10 && v <= 160 ? v : null;
}

export function esWayManoUnica(tags?: Record<string, any>): { oneway: boolean; reverse: boolean } {
  if (!tags) return { oneway: false, reverse: false };
  const oneway = String(tags.oneway ?? '').trim().toLowerCase();
  if (oneway === '-1' || oneway === 'reverse') {
    return { oneway: true, reverse: true };
  }
  if (
    oneway === 'yes' ||
    oneway === 'true' ||
    oneway === '1' ||
    tags.highway === 'motorway' ||
    tags.junction === 'roundabout'
  ) {
    return { oneway: true, reverse: false };
  }
  return { oneway: false, reverse: false };
}

export function calcularWayBearingEnNodo(way: OsmElement, nodeId: number): number | null {
  const nodes = way.nodes;
  const geom = way.geometry;
  if (!Array.isArray(nodes) || !Array.isArray(geom) || nodes.length !== geom.length || geom.length < 2) {
    return null;
  }
  const idx = nodes.indexOf(nodeId);
  if (idx === -1) return null;

  const pPrev = idx > 0 ? geom[idx - 1] : geom[0];
  const pNext = idx < geom.length - 1 ? geom[idx + 1] : geom[geom.length - 1];
  if (!pPrev || !pNext) return null;
  if (pPrev.lat === pNext.lat && pPrev.lon === pNext.lon) return null;

  return calcularBearing(pPrev.lat, pPrev.lon, pNext.lat, pNext.lon);
}

export function parsearDirectionTag(raw: string, wayBearing?: number | null): number[] {
  const partes = raw
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  const resultados: number[] = [];
  for (const parte of partes) {
    const upper = parte.toUpperCase();
    if (upper === 'BOTH') continue;
    if (upper === 'FORWARD') {
      if (wayBearing !== null && wayBearing !== undefined) {
        resultados.push(normalizarAngulo(wayBearing));
      }
      continue;
    }
    if (upper === 'BACKWARD') {
      if (wayBearing !== null && wayBearing !== undefined) {
        resultados.push(normalizarAngulo(wayBearing + 180));
      }
      continue;
    }
    if (upper in CARDINAL_MAP) {
      resultados.push(CARDINAL_MAP[upper]);
      continue;
    }
    const num = Number(parte);
    if (Number.isFinite(num)) {
      resultados.push(normalizarAngulo(num));
    }
  }
  return Array.from(new Set(resultados));
}

function seleccionarHighwayType(ways: OsmElement[]): string | null {
  const tipos = ways
    .map((w) => (w.tags?.highway ? String(w.tags.highway).trim() : ''))
    .filter(Boolean);
  if (tipos.length === 0) return null;
  for (const p of HIGHWAY_PRIORITY) {
    if (tipos.includes(p)) return p;
  }
  return tipos[0];
}

function distanciaPuntoASegmentoMetros(
  pLat: number,
  pLon: number,
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number
): number {
  const latRef = ((aLat + bLat) / 2) * (Math.PI / 180);
  const mPerDegLat = 111132.92;
  const mPerDegLon = 111412.84 * Math.cos(latRef);

  const ax = (aLon - pLon) * mPerDegLon;
  const ay = (aLat - pLat) * mPerDegLat;
  const bx = (bLon - pLon) * mPerDegLon;
  const by = (bLat - pLat) * mPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(ax, ay);

  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(projX, projY);
}

function extraerVelocidadDeWayTags(wt?: Record<string, any>): number | null {
  if (!wt) return null;
  return (
    parsearVelocidadMaxima(wt.maxspeed) ??
    parsearVelocidadMaxima(wt['maxspeed:forward']) ??
    parsearVelocidadMaxima(wt['maxspeed:backward'])
  );
}

function extraerRutaDeWayTags(wt?: Record<string, any>): string | null {
  if (!wt) return null;
  const partes: string[] = [];
  if (wt.ref) partes.push(String(wt.ref).trim());
  if (wt.name && String(wt.name).trim() !== String(wt.ref || '').trim()) {
    partes.push(String(wt.name).trim());
  }
  return partes.length > 0 ? partes.join(' · ').slice(0, 140) : null;
}

export function enriquecerRadaresOsm(elements: OsmElement[]): RadarEnriquecido[] {
  const nodesById = new Map<number, OsmElement>();
  const waysByNodeId = new Map<number, OsmElement[]>();
  const enforcementByDeviceId = new Map<number, Array<{ fromId?: number; toId?: number }>>();
  const cameraNodes: OsmElement[] = [];

  for (const el of elements) {
    if (el.type === 'node' && typeof el.id === 'number') {
      nodesById.set(el.id, el);
      if (el.tags?.highway === 'speed_camera' && typeof el.lat === 'number' && typeof el.lon === 'number') {
        cameraNodes.push(el);
      }
    } else if (el.type === 'way' && Array.isArray(el.nodes) && el.tags?.highway) {
      for (const nId of el.nodes) {
        const list = waysByNodeId.get(nId) || [];
        list.push(el);
        waysByNodeId.set(nId, list);
      }
    } else if (el.type === 'relation' && el.tags?.type === 'enforcement' && Array.isArray(el.members)) {
      let fromId: number | undefined;
      let toId: number | undefined;
      const deviceIds: number[] = [];
      for (const m of el.members) {
        if (m.type !== 'node') continue;
        if (m.role === 'from') fromId = m.ref;
        else if (m.role === 'to') toId = m.ref;
        else if (m.role === 'device' || m.role === 'camera' || !m.role) deviceIds.push(m.ref);
      }
      for (const devId of deviceIds) {
        const list = enforcementByDeviceId.get(devId) || [];
        list.push({ fromId, toId });
        enforcementByDeviceId.set(devId, list);
      }
    }
  }

  const resultados: RadarEnriquecido[] = [];

  for (const cam of cameraNodes) {
    const lat = cam.lat as number;
    const lon = cam.lon as number;
    const tags = cam.tags || {};
    const ways = waysByNodeId.get(cam.id) || [];
    const wayIds = Array.from(new Set(ways.map((w) => String(w.id))));
    const highwayType = seleccionarHighwayType(ways);

    const headingsSet = new Set<number>();

    // Prioridad 1: sentido del way si es mano única
    const oneWayBearings: number[] = [];
    const allWayBearings: number[] = [];
    for (const w of ways) {
      const b = calcularWayBearingEnNodo(w, cam.id);
      if (b === null) continue;
      allWayBearings.push(b);
      const { oneway, reverse } = esWayManoUnica(w.tags);
      if (oneway) {
        oneWayBearings.push(reverse ? normalizarAngulo(b + 180) : b);
      }
    }

    if (oneWayBearings.length > 0) {
      oneWayBearings.forEach((b) => headingsSet.add(b));
    } else {
      // Prioridad 2: relación type=enforcement (from -> to o from -> device)
      const rels = enforcementByDeviceId.get(cam.id) || [];
      for (const rel of rels) {
        if (rel.fromId) {
          const fromNode = nodesById.get(rel.fromId);
          const targetNode = (rel.toId ? nodesById.get(rel.toId) : undefined) || cam;
          if (
            fromNode &&
            typeof fromNode.lat === 'number' &&
            typeof fromNode.lon === 'number' &&
            typeof targetNode.lat === 'number' &&
            typeof targetNode.lon === 'number' &&
            (fromNode.lat !== targetNode.lat || fromNode.lon !== targetNode.lon)
          ) {
            headingsSet.add(calcularBearing(fromNode.lat, fromNode.lon, targetNode.lat, targetNode.lon));
          }
        }
      }

      // Prioridad 3: tag direction del nodo
      if (headingsSet.size === 0 && tags.direction) {
        const refBearing = allWayBearings.length > 0 ? allWayBearings[0] : null;
        const parsedDirs = parsearDirectionTag(String(tags.direction), refBearing);
        parsedDirs.forEach((d) => headingsSet.add(d));
      }

      // Prioridad 4: doble mano sin datos -> ambos sentidos
      if (headingsSet.size === 0 && allWayBearings.length > 0) {
        for (const b of allWayBearings) {
          headingsSet.add(b);
          headingsSet.add(normalizarAngulo(b + 180));
        }
      }
    }

    let velocidadMaxima = parsearVelocidadMaxima(tags.maxspeed);
    if (velocidadMaxima === null) {
      for (const w of ways) {
        velocidadMaxima = extraerVelocidadDeWayTags(w.tags);
        if (velocidadMaxima !== null) break;
      }
    }

    let ruta = [tags.ref, tags.road, tags.street, tags['addr:street']].filter(Boolean).join(' · ') || null;
    if (!ruta) {
      for (const w of ways) {
        ruta = extraerRutaDeWayTags(w.tags);
        if (ruta) break;
      }
    }
    const nombre = (tags.name && String(tags.name).trim()) || (ruta ? `Radar ${ruta}` : 'Radar');

    resultados.push({
      osmId: `node/${cam.id}`,
      nodeId: cam.id,
      nombre: nombre.slice(0, 120),
      ruta: ruta ? ruta.slice(0, 140) : null,
      latitud: lat,
      longitud: lon,
      velocidadMaxima,
      sentido: tags.direction ? String(tags.direction).slice(0, 60) : null,
      wayIds,
      headings: Array.from(headingsSet),
      highwayType,
    });
  }

  return resultados;
}

/**
 * Paso secundario para nodos huérfanos (mapeados al costado de la calzada, sin wayIds).
 * Si encuentra una única vía vehicular clara cerca (<= 15m), infiere su rumbo; si es ambiguo o vacío, deja headings: [].
 */
export function enriquecerHuerfanoConWaysCercanos(
  radar: RadarEnriquecido,
  nearbyWays: OsmElement[]
): RadarEnriquecido {
  const vehiculares = nearbyWays.filter(
    (w) =>
      w.type === 'way' &&
      w.tags?.highway &&
      !HIGHWAYS_EXCLUIDOS_HUERFANOS.has(String(w.tags.highway).toLowerCase()) &&
      Array.isArray(w.geometry) &&
      w.geometry.length >= 2
  );

  if (vehiculares.length === 0) return radar;

  // Buscar segmentos cercanos dentro de <= 15m para detectar ambigüedad (ej. esquina)
  let mejorWay: OsmElement | null = null;
  let mejorDist = Infinity;
  let mejorBearing: number | null = null;
  const bearingsCercanos: number[] = [];

  for (const w of vehiculares) {
    const geom = w.geometry!;
    let minDistWay = Infinity;
    let bearingWay: number | null = null;
    for (let i = 0; i < geom.length - 1; i++) {
      const a = geom[i];
      const b = geom[i + 1];
      if (a.lat === b.lat && a.lon === b.lon) continue;
      const d = distanciaPuntoASegmentoMetros(radar.latitud, radar.longitud, a.lat, a.lon, b.lat, b.lon);
      if (d < minDistWay) {
        minDistWay = d;
        bearingWay = calcularBearing(a.lat, a.lon, b.lat, b.lon);
      }
    }
    if (minDistWay <= 15 && bearingWay !== null) {
      bearingsCercanos.push(bearingWay);
    }
    if (minDistWay < mejorDist && bearingWay !== null) {
      mejorDist = minDistWay;
      mejorWay = w;
      mejorBearing = bearingWay;
    }
  }

  if (!mejorWay || mejorDist > 30 || mejorBearing === null) {
    return radar;
  }

  // Si hay más de una vía con rumbos no paralelos dentro de 15m (intersección), es ambiguo -> dejar headings: []
  const esAmbiguo = bearingsCercanos.some((b) => {
    const diff = Math.abs(b - mejorBearing!);
    const minDiff = Math.min(diff, 360 - diff);
    return minDiff > 25 && Math.abs(minDiff - 180) > 25;
  });
  if (esAmbiguo) {
    return { ...radar, headings: [] };
  }

  const { oneway, reverse } = esWayManoUnica(mejorWay.tags);
  const wayIds = [String(mejorWay.id)];
  const highwayType = radar.highwayType || (mejorWay.tags?.highway ? String(mejorWay.tags.highway) : null);
  const ruta = radar.ruta || extraerRutaDeWayTags(mejorWay.tags);
  const velocidadMaxima = radar.velocidadMaxima ?? extraerVelocidadDeWayTags(mejorWay.tags);
  const nombre =
    radar.nombre === 'Radar' && ruta ? `Radar ${ruta}`.slice(0, 120) : radar.nombre;

  if (radar.headings.length > 0) {
    return { ...radar, wayIds, highwayType, ruta, velocidadMaxima, nombre };
  }

  if (oneway) {
    const h = reverse ? normalizarAngulo(mejorBearing + 180) : mejorBearing;
    return { ...radar, wayIds, highwayType, ruta, velocidadMaxima, nombre, headings: [h] };
  }

  // Si es doble mano y no tenía headings, ambos sentidos
  return {
    ...radar,
    wayIds,
    highwayType,
    ruta,
    velocidadMaxima,
    nombre,
    headings: [mejorBearing, normalizarAngulo(mejorBearing + 180)],
  };
}
