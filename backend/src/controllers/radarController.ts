import { Response } from 'express';
import { AuthenticatedRequest } from '../types';
import { prisma } from '../lib/prisma';
import { getIO } from '../lib/socket';
import radaresOsmSeed from '../data/radaresOsmSeed.json';
import estacionesGnc from '../data/estacionesGncArgentina.json';
import serviciosRuta from '../data/serviciosRutaArgentina.json';
import peajesArgentina from '../data/peajesArgentina.json';
import {
  enriquecerRadaresOsm,
  enriquecerHuerfanoConWaysCercanos,
  OsmElement,
  RadarEnriquecido,
} from '../lib/radarOsmEnrichment';

function distanciaKmSimple(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

let estructuraRadaresVerificada = false;
const serviciosCercanosCache = new Map<string, { ts: number; items: any[] }>();
const SERVICIOS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export async function asegurarEstructuraRadares(): Promise<void> {
  if (estructuraRadaresVerificada) return;
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "choferes" ADD COLUMN IF NOT EXISTS "alertaRadaresActiva" BOOLEAN NOT NULL DEFAULT false;`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "choferes" ADD COLUMN IF NOT EXISTS "ultimaRevisionMultasAt" TIMESTAMP(3);`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "choferes" ADD COLUMN IF NOT EXISTS "ultimaRevisionMultasEstado" TEXT;`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "choferes" ADD COLUMN IF NOT EXISTS "ultimaRevisionMultasNota" TEXT;`
  );
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "radares" (
      "id" TEXT NOT NULL,
      "nombre" TEXT NOT NULL,
      "ruta" TEXT,
      "provincia" TEXT,
      "latitud" DOUBLE PRECISION NOT NULL,
      "longitud" DOUBLE PRECISION NOT NULL,
      "velocidadMaxima" INTEGER,
      "sentido" TEXT,
      "origen" TEXT NOT NULL DEFAULT 'MANUAL',
      "osmId" TEXT,
      "activo" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "radares_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "radares" ADD COLUMN IF NOT EXISTS "wayIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "radares" ADD COLUMN IF NOT EXISTS "headings" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "radares" ADD COLUMN IF NOT EXISTS "highwayType" TEXT;`
  );
  await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "radares_osmId_key" ON "radares"("osmId");`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "radares_activo_idx" ON "radares"("activo");`);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "radares_latitud_longitud_idx" ON "radares"("latitud", "longitud");`
  );
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "radar_alertas" (
      "id" TEXT NOT NULL,
      "choferId" TEXT NOT NULL,
      "radarId" TEXT,
      "radarNombre" TEXT NOT NULL,
      "radarRuta" TEXT,
      "velocidadMaxima" INTEGER,
      "distanciaMetros" INTEGER NOT NULL,
      "modoAlerta" TEXT NOT NULL DEFAULT 'ambos',
      "latitudChofer" DOUBLE PRECISION NOT NULL,
      "longitudChofer" DOUBLE PRECISION NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "radar_alertas_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "radar_alertas_choferId_fkey" FOREIGN KEY ("choferId") REFERENCES "choferes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "radar_alertas_radarId_fkey" FOREIGN KEY ("radarId") REFERENCES "radares"("id") ON DELETE SET NULL ON UPDATE CASCADE
    );
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "radar_alertas_choferId_createdAt_idx" ON "radar_alertas"("choferId", "createdAt");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "radar_alertas_createdAt_idx" ON "radar_alertas"("createdAt");`
  );
  estructuraRadaresVerificada = true;

  const totalActual = await prisma.radar.count();
  if (totalActual === 0 && Array.isArray(radaresOsmSeed) && radaresOsmSeed.length > 0) {
    await prisma.radar.createMany({
      data: (radaresOsmSeed as any[]).map((r) => ({
        osmId: r.osmId,
        nombre: String(r.nombre || 'Radar').slice(0, 120),
        ruta: r.ruta ? String(r.ruta).slice(0, 140) : null,
        provincia: r.provincia || null,
        latitud: Number(r.latitud),
        longitud: Number(r.longitud),
        velocidadMaxima: typeof r.velocidadMaxima === 'number' ? r.velocidadMaxima : null,
        sentido: r.sentido ? String(r.sentido).slice(0, 60) : null,
        wayIds: Array.isArray(r.wayIds) ? r.wayIds.map(String) : [],
        headings: Array.isArray(r.headings) ? r.headings.filter((h: any) => typeof h === 'number') : [],
        highwayType: r.highwayType ? String(r.highwayType) : null,
        origen: 'OSM',
      })),
      skipDuplicates: true,
    });
  }
}

function esNombreGenericoRadar(nombre?: string | null): boolean {
  return !nombre || /^Radar(\s+(CABA|Buenos Aires|Santa Fe))?$/i.test(nombre.trim());
}

const BBOX_BA_CABA_SF = '-41.05,-63.40,-27.95,-56.65';

function inferirProvincia(lat: number, lon: number): string {
  if (lat >= -34.71 && lat <= -34.52 && lon >= -58.54 && lon <= -58.33) return 'CABA';
  if (lat > -34.4 && lon <= -58.85) return 'Santa Fe';
  return 'Buenos Aires';
}

const OVERPASS_ENDPOINTS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
];

function parsearVelocidadMaxima(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  const match = String(raw).match(/\d{2,3}/);
  if (!match) return null;
  const v = parseInt(match[0], 10);
  return v >= 10 && v <= 160 ? v : null;
}

async function consultarOverpassQuery(query: string, timeoutMs = 25000): Promise<OsmElement[]> {
  let lastErr: unknown = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const resp = await fetch(`${endpoint}?data=${encodeURIComponent(query)}`, {
        method: 'GET',
        headers: {
          Accept: '*/*',
          'User-Agent': 'AppRemisesBruno/1.0',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) {
        lastErr = new Error(`Overpass ${endpoint} -> ${resp.status}`);
        continue;
      }
      const text = await resp.text();
      if (!text.trim().startsWith('{')) {
        lastErr = new Error(`Overpass ${endpoint} devolvió respuesta no-JSON`);
        continue;
      }
      const json = JSON.parse(text) as any;
      return Array.isArray(json?.elements) ? json.elements : [];
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Overpass no disponible');
}

async function consultarOverpassRadares(): Promise<OsmElement[]> {
  const query = [
    '[out:json][timeout:45];',
    `node["highway"="speed_camera"](${BBOX_BA_CABA_SF})->.cams;`,
    'way(bn.cams)["highway"]->.roads;',
    'rel(bn.cams)["type"="enforcement"]->.rels;',
    'node(r.rels)->.relNodes;',
    '(.cams; .roads; .rels; .relNodes;);',
    'out geom;',
  ].join('');
  return consultarOverpassQuery(query, 45000);
}

async function enriquecerHuerfanosEnLotes(huerfanos: RadarEnriquecido[]): Promise<Map<string, RadarEnriquecido>> {
  const resultado = new Map<string, RadarEnriquecido>();
  const BATCH_SIZE = 25;

  for (let i = 0; i < huerfanos.length; i += BATCH_SIZE) {
    const lote = huerfanos.slice(i, i + BATCH_SIZE);
    const unionParts = lote
      .map((r) => `way(around:15,${r.latitud},${r.longitud})["highway"];`)
      .join('');
    const query = `[out:json][timeout:20];(${unionParts});out geom;`;

    let ways: OsmElement[] = [];
    for (let intento = 0; intento < 2; intento++) {
      try {
        ways = await consultarOverpassQuery(query, 20000);
        break;
      } catch {
        if (intento === 0) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    }

    if (ways.length === 0) {
      // Si la tanda falla o no hay vías, dejar esos radares con headings: [] sin abortar
      continue;
    }

    for (const r of lote) {
      resultado.set(r.osmId, enriquecerHuerfanoConWaysCercanos(r, ways));
    }

    if (i + BATCH_SIZE < huerfanos.length) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  return resultado;
}

async function guardarElementosOsm(elements: any[], resolverHuerfanos = false) {
  await asegurarEstructuraRadares();
  const existentes = await prisma.radar.findMany({
    where: { osmId: { not: null } },
    select: {
      id: true,
      osmId: true,
      nombre: true,
      ruta: true,
      provincia: true,
      velocidadMaxima: true,
      sentido: true,
    },
  });
  const existentesMap = new Map(existentes.map((e) => [e.osmId!, e]));

  let enriquecidos = enriquecerRadaresOsm(elements as OsmElement[]);

  if (resolverHuerfanos) {
    const huerfanos = enriquecidos.filter((r) => r.wayIds.length === 0);
    if (huerfanos.length > 0) {
      const resueltos = await enriquecerHuerfanosEnLotes(huerfanos);
      enriquecidos = enriquecidos.map((r) => resueltos.get(r.osmId) || r);
    }
  }

  const porProvincia: Record<string, number> = { 'Buenos Aires': 0, CABA: 0, 'Santa Fe': 0 };
  const nuevos: Array<{
    osmId: string;
    nombre: string;
    ruta: string | null;
    provincia: string;
    latitud: number;
    longitud: number;
    velocidadMaxima: number | null;
    sentido: string | null;
    wayIds: string[];
    headings: number[];
    highwayType: string | null;
    origen: string;
  }> = [];

  let actualizados = 0;

  for (const r of enriquecidos) {
    const provincia = inferirProvincia(r.latitud, r.longitud);
    porProvincia[provincia] = (porProvincia[provincia] || 0) + 1;

    const existente = existentesMap.get(r.osmId);
    if (existente) {
      // Resguardar ediciones manuales: no pisar nombre, ruta ni provincia si ya existen.
      // Actualizar velocidadMaxima y sentido solo cuando el nuevo parseo de OSM devuelva valor no nulo.
      await prisma.radar.update({
        where: { id: existente.id },
        data: {
          wayIds: r.wayIds,
          headings: r.headings,
          highwayType: r.highwayType,
          ...(r.velocidadMaxima !== null ? { velocidadMaxima: r.velocidadMaxima } : {}),
          ...(r.sentido !== null ? { sentido: r.sentido } : {}),
          ...(!existente.ruta && r.ruta ? { ruta: r.ruta } : {}),
          ...(esNombreGenericoRadar(existente.nombre) && r.nombre && !esNombreGenericoRadar(r.nombre)
            ? { nombre: r.nombre }
            : {}),
        },
      });
      actualizados++;
      continue;
    }

    nuevos.push({
      osmId: r.osmId,
      nombre: r.nombre === 'Radar' ? `Radar ${provincia}` : r.nombre,
      ruta: r.ruta,
      provincia,
      latitud: r.latitud,
      longitud: r.longitud,
      velocidadMaxima: r.velocidadMaxima,
      sentido: r.sentido,
      wayIds: r.wayIds,
      headings: r.headings,
      highwayType: r.highwayType,
      origen: 'OSM',
    });
  }

  if (nuevos.length > 0) {
    await prisma.radar.createMany({ data: nuevos, skipDuplicates: true });
  }

  const total = await prisma.radar.count({ where: { activo: true } });
  return { importados: nuevos.length, actualizados, total, porProvincia };
}

export const radarController = {
  // ===== ADMIN =====

  async listarChoferes(req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarEstructuraRadares();
      const q = String(req.query.q || '').trim().toLowerCase();
      const remiseriaId = String(req.query.remiseriaId || '').trim();

      const choferes = await prisma.chofer.findMany({
        where: remiseriaId ? { remiseriaId } : undefined,
        orderBy: [{ alertaRadaresActiva: 'desc' }, { nombre: 'asc' }],
        select: {
          id: true,
          numeroChofer: true,
          nombre: true,
          apellido: true,
          dni: true,
          telefono: true,
          isOnline: true,
          estado: true,
          alertaRadaresActiva: true,
          ultimaRevisionMultasAt: true,
          ultimaRevisionMultasEstado: true,
          ultimaRevisionMultasNota: true,
          vehiculo: { select: { id: true, patente: true, marca: true, modelo: true } },
          remiseria: { select: { id: true, nombreFantasia: true } },
        },
      });

      const filtrados = q
        ? choferes.filter((c) =>
            `${c.nombre} ${c.apellido} ${c.dni} ${c.numeroChofer} ${c.vehiculo?.patente || ''} ${c.remiseria?.nombreFantasia || ''}`
              .toLowerCase()
              .includes(q)
          )
        : choferes;

      return res.json({ success: true, data: filtrados });
    } catch (error) {
      console.error('Error listando choferes para radares:', error);
      return res.status(500).json({ success: false, message: 'No pudimos cargar los choferes' });
    }
  },

  async toggleChofer(req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarEstructuraRadares();
      const { id } = req.params;
      const activo = Boolean(req.body?.alertaRadaresActiva);

      const actualizado = await prisma.chofer.update({
        where: { id },
        data: { alertaRadaresActiva: activo },
        select: {
          id: true,
          nombre: true,
          apellido: true,
          alertaRadaresActiva: true,
        },
      });

      return res.json({ success: true, data: actualizado });
    } catch (error) {
      console.error('Error actualizando permiso de radares del chofer:', error);
      return res.status(500).json({ success: false, message: 'No pudimos actualizar el chofer' });
    }
  },

  async registrarRevisionMultas(req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarEstructuraRadares();
      const { id } = req.params;
      const estadoRaw = req.body?.estado;
      const estado =
        estadoRaw === 'SIN_MULTAS' || estadoRaw === 'CON_MULTAS' ? estadoRaw : null;
      const notaRaw = req.body?.nota;
      const nota =
        notaRaw !== undefined && notaRaw !== null && String(notaRaw).trim() !== ''
          ? String(notaRaw).trim().slice(0, 300)
          : null;

      const actualizado = await prisma.chofer.update({
        where: { id },
        data: {
          ultimaRevisionMultasAt: estado ? new Date() : null,
          ultimaRevisionMultasEstado: estado,
          ultimaRevisionMultasNota: estado ? nota : null,
        },
        select: {
          id: true,
          ultimaRevisionMultasAt: true,
          ultimaRevisionMultasEstado: true,
          ultimaRevisionMultasNota: true,
        },
      });

      return res.json({ success: true, data: actualizado });
    } catch (error) {
      console.error('Error registrando revisión de multas del chofer:', error);
      return res.status(500).json({ success: false, message: 'No pudimos guardar la revisión de multas' });
    }
  },

  async listarRadares(req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarEstructuraRadares();
      const provincia = String(req.query.provincia || '').trim();
      const origen = String(req.query.origen || '').trim();
      const q = String(req.query.q || '').trim().toLowerCase();

      const radares = await prisma.radar.findMany({
        where: {
          ...(provincia ? { provincia } : {}),
          ...(origen ? { origen } : {}),
        },
        orderBy: [{ origen: 'asc' }, { provincia: 'asc' }, { nombre: 'asc' }],
      });

      const filtrados = q
        ? radares.filter((r) =>
            `${r.nombre} ${r.ruta || ''} ${r.provincia || ''}`.toLowerCase().includes(q)
          )
        : radares;

      return res.json({ success: true, data: filtrados });
    } catch (error) {
      console.error('Error listando radares:', error);
      return res.status(500).json({ success: false, message: 'No pudimos cargar los radares' });
    }
  },

  async listarRadaresMapa(_req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarEstructuraRadares();
      const radares = await prisma.radar.findMany({
        where: { activo: true },
        select: {
          id: true,
          nombre: true,
          ruta: true,
          provincia: true,
          sentido: true,
          latitud: true,
          longitud: true,
          velocidadMaxima: true,
          wayIds: true,
          headings: true,
          highwayType: true,
        },
        orderBy: [{ provincia: 'asc' }, { nombre: 'asc' }],
      });
      return res.json({ success: true, data: radares });
    } catch (error) {
      console.error('Error listando radares para el mapa:', error);
      return res.status(500).json({ success: false, message: 'No pudimos cargar los radares' });
    }
  },

  async crearRadar(req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarEstructuraRadares();
      const nombre = String(req.body?.nombre || '').trim().slice(0, 120);
      const ruta = String(req.body?.ruta || '').trim().slice(0, 140) || null;
      const provincia = String(req.body?.provincia || 'Buenos Aires').trim().slice(0, 60) || null;
      const sentido = String(req.body?.sentido || '').trim().slice(0, 60) || null;
      const latitud = Number(req.body?.latitud);
      const longitud = Number(req.body?.longitud);
      const velRaw = req.body?.velocidadMaxima;
      const velocidadMaxima = velRaw !== undefined && velRaw !== '' && velRaw !== null ? parseInt(String(velRaw), 10) : null;

      if (nombre.length < 2 || !Number.isFinite(latitud) || !Number.isFinite(longitud)) {
        return res.status(400).json({
          success: false,
          message: 'Completá nombre y coordenadas válidas.',
        });
      }

      const creado = await prisma.radar.create({
        data: {
          nombre,
          ruta,
          provincia,
          latitud,
          longitud,
          velocidadMaxima: velocidadMaxima && Number.isFinite(velocidadMaxima) ? velocidadMaxima : null,
          sentido,
          origen: 'MANUAL',
        },
      });

      return res.status(201).json({ success: true, data: creado });
    } catch (error) {
      console.error('Error creando radar:', error);
      return res.status(500).json({ success: false, message: 'No pudimos guardar el radar' });
    }
  },

  async actualizarRadar(req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarEstructuraRadares();
      const { id } = req.params;
      const data: any = {};
      if (req.body?.nombre !== undefined) data.nombre = String(req.body.nombre).trim().slice(0, 120);
      if (req.body?.ruta !== undefined) data.ruta = String(req.body.ruta || '').trim().slice(0, 140) || null;
      if (req.body?.provincia !== undefined) data.provincia = String(req.body.provincia || '').trim().slice(0, 60) || null;
      if (req.body?.sentido !== undefined) data.sentido = String(req.body.sentido || '').trim().slice(0, 60) || null;
      if (req.body?.activo !== undefined) data.activo = Boolean(req.body.activo);
      if (req.body?.velocidadMaxima !== undefined) {
        const v = req.body.velocidadMaxima === '' || req.body.velocidadMaxima === null ? null : parseInt(String(req.body.velocidadMaxima), 10);
        data.velocidadMaxima = v && Number.isFinite(v) ? v : null;
      }

      const actualizado = await prisma.radar.update({ where: { id }, data });
      return res.json({ success: true, data: actualizado });
    } catch (error) {
      console.error('Error actualizando radar:', error);
      return res.status(500).json({ success: false, message: 'No pudimos actualizar el radar' });
    }
  },

  async eliminarRadar(req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarEstructuraRadares();
      const { id } = req.params;
      await prisma.radar.delete({ where: { id } });
      return res.json({ success: true });
    } catch (error) {
      console.error('Error eliminando radar:', error);
      return res.status(500).json({ success: false, message: 'No pudimos eliminar el radar' });
    }
  },

  async importarDesdeOsm(req: AuthenticatedRequest, res: Response) {
    try {
      const elements = await consultarOverpassRadares();
      const data = await guardarElementosOsm(elements, true);
      return res.json({ success: true, data });
    } catch {
      // Si Overpass público está caído/saturado, importamos desde el extracto offline de Geofabrik
      try {
        await asegurarEstructuraRadares();
        const existentes = await prisma.radar.findMany({
          where: { osmId: { not: null } },
          select: { id: true, osmId: true, nombre: true, ruta: true },
        });
        const existentesMap = new Map(existentes.map((e) => [e.osmId!, e]));
        const porProvincia: Record<string, number> = { 'Buenos Aires': 0, CABA: 0, 'Santa Fe': 0 };
        const nuevos: any[] = [];
        let actualizados = 0;
        for (const r of radaresOsmSeed as any[]) {
          if (r.provincia) porProvincia[r.provincia] = (porProvincia[r.provincia] || 0) + 1;
          if (!r.osmId) continue;
          const wayIds = Array.isArray(r.wayIds) ? r.wayIds.map(String) : [];
          const headings = Array.isArray(r.headings)
            ? r.headings.filter((h: any) => typeof h === 'number')
            : [];
          const highwayType = r.highwayType ? String(r.highwayType) : null;
          const velMax = typeof r.velocidadMaxima === 'number' ? r.velocidadMaxima : null;
          const sentido = r.sentido ? String(r.sentido).slice(0, 60) : null;
          const rutaSeed = r.ruta ? String(r.ruta).slice(0, 140) : null;
          const nombreSeed = r.nombre ? String(r.nombre).slice(0, 120) : null;

          const existente = existentesMap.get(r.osmId);
          if (existente) {
            await prisma.radar.update({
              where: { id: existente.id },
              data: {
                wayIds,
                headings,
                highwayType,
                ...(velMax !== null ? { velocidadMaxima: velMax } : {}),
                ...(sentido !== null ? { sentido } : {}),
                ...(!existente.ruta && rutaSeed ? { ruta: rutaSeed } : {}),
                ...(esNombreGenericoRadar(existente.nombre) &&
                nombreSeed &&
                !esNombreGenericoRadar(nombreSeed)
                  ? { nombre: nombreSeed }
                  : {}),
              },
            });
            actualizados++;
            continue;
          }
          existentesMap.set(r.osmId, { id: 'pending', osmId: r.osmId, nombre: nombreSeed || 'Radar', ruta: rutaSeed });
          nuevos.push({
            osmId: r.osmId,
            nombre: nombreSeed || 'Radar',
            ruta: rutaSeed,
            provincia: r.provincia || null,
            latitud: Number(r.latitud),
            longitud: Number(r.longitud),
            velocidadMaxima: velMax,
            sentido,
            wayIds,
            headings,
            highwayType,
            origen: 'OSM',
          });
        }
        if (nuevos.length > 0) {
          await prisma.radar.createMany({ data: nuevos, skipDuplicates: true });
        }
        const total = await prisma.radar.count({ where: { activo: true } });
        return res.json({
          success: true,
          data: { importados: nuevos.length, actualizados, total, porProvincia, fuente: 'geofabrik-seed' },
        });
      } catch (seedErr) {
        console.error('Error importando radares desde seed Geofabrik:', seedErr);
        return res.status(500).json({ success: false, message: 'No pudimos importar los radares' });
      }
    }
  },

  async importarLote(req: AuthenticatedRequest, res: Response) {
    try {
      const elements = Array.isArray(req.body?.elements) ? req.body.elements : null;
      if (!elements) {
        return res.status(400).json({ success: false, message: 'Listado inválido' });
      }
      const data = await guardarElementosOsm(elements);
      return res.json({ success: true, data });
    } catch (error) {
      console.error('Error guardando lote de radares OSM:', error);
      return res.status(500).json({ success: false, message: 'No pudimos guardar los radares' });
    }
  },

  // ===== CHOFER =====

  async listarAlertasAdmin(req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarEstructuraRadares();
      const q = String(req.query.q || '').trim().toLowerCase();
      const choferId = String(req.query.choferId || '').trim();
      const limite = Math.min(Math.max(parseInt(String(req.query.limite || '150'), 10) || 150, 1), 500);

      const alertas = await prisma.radarAlerta.findMany({
        where: choferId ? { choferId } : undefined,
        orderBy: { createdAt: 'desc' },
        take: q ? 500 : limite,
        include: {
          chofer: {
            select: {
              id: true,
              numeroChofer: true,
              nombre: true,
              apellido: true,
              telefono: true,
              isOnline: true,
              remiseria: { select: { id: true, nombreFantasia: true } },
            },
          },
          radar: {
            select: {
              id: true,
              provincia: true,
              sentido: true,
              latitud: true,
              longitud: true,
            },
          },
        },
      });

      const filtradas = q
        ? alertas
            .filter((a) =>
              `${a.chofer.nombre} ${a.chofer.apellido} ${a.chofer.numeroChofer} ${a.chofer.remiseria?.nombreFantasia || ''} ${a.radarNombre} ${a.radarRuta || ''} ${a.radar?.provincia || ''}`
                .toLowerCase()
                .includes(q)
            )
            .slice(0, limite)
        : alertas;

      return res.json({ success: true, data: filtradas });
    } catch (error) {
      console.error('Error listando alertas de radares:', error);
      return res.status(500).json({ success: false, message: 'No pudimos cargar el registro de alertas' });
    }
  },

  async registrarAlertaChofer(req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarEstructuraRadares();
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ success: false, message: 'No autenticado' });

      const chofer = await prisma.chofer.findUnique({
        where: { userId },
        select: {
          id: true,
          numeroChofer: true,
          nombre: true,
          apellido: true,
          telefono: true,
          isOnline: true,
          alertaRadaresActiva: true,
          remiseria: { select: { id: true, nombreFantasia: true } },
        },
      });

      if (!chofer || !chofer.alertaRadaresActiva) {
        return res.json({ success: true, data: { registrado: false } });
      }

      const radarIdRaw = req.body?.radarId ? String(req.body.radarId).trim() : null;
      const distanciaMetros = Math.max(0, Math.round(Number(req.body?.distanciaMetros) || 0));
      const latitudChofer = Number(req.body?.latitudChofer);
      const longitudChofer = Number(req.body?.longitudChofer);
      const modoRaw = String(req.body?.modoAlerta || 'ambos').toLowerCase();
      const modoAlerta = ['ambos', 'voz', 'sonido', 'silencio'].includes(modoRaw) ? modoRaw : 'ambos';

      if (!Number.isFinite(latitudChofer) || !Number.isFinite(longitudChofer)) {
        return res.status(400).json({ success: false, message: 'Coordenadas inválidas' });
      }

      const radarDb = radarIdRaw
        ? await prisma.radar.findUnique({
            where: { id: radarIdRaw },
            select: {
              id: true,
              nombre: true,
              ruta: true,
              velocidadMaxima: true,
              provincia: true,
              sentido: true,
              latitud: true,
              longitud: true,
            },
          })
        : null;

      const radarNombre = (radarDb?.nombre || String(req.body?.radarNombre || 'Radar')).slice(0, 120);
      const radarRuta = (radarDb?.ruta ?? (req.body?.radarRuta ? String(req.body.radarRuta) : null))?.slice(0, 140) || null;
      const velocidadMaxima =
        radarDb?.velocidadMaxima ??
        (typeof req.body?.velocidadMaxima === 'number' && Number.isFinite(req.body.velocidadMaxima)
          ? Math.round(req.body.velocidadMaxima)
          : null);

      // Evitar duplicados si el mismo chofer reporta el mismo radar dentro de los últimos 60s
      if (radarDb?.id) {
        const reciente = await prisma.radarAlerta.findFirst({
          where: {
            choferId: chofer.id,
            radarId: radarDb.id,
            createdAt: { gte: new Date(Date.now() - 60_000) },
          },
          select: { id: true },
        });
        if (reciente) {
          return res.json({ success: true, data: { registrado: false, duplicado: true } });
        }
      }

      const creada = await prisma.radarAlerta.create({
        data: {
          choferId: chofer.id,
          radarId: radarDb?.id || null,
          radarNombre,
          radarRuta,
          velocidadMaxima,
          distanciaMetros,
          modoAlerta,
          latitudChofer,
          longitudChofer,
        },
      });

      const payload = {
        ...creada,
        chofer: {
          id: chofer.id,
          numeroChofer: chofer.numeroChofer,
          nombre: chofer.nombre,
          apellido: chofer.apellido,
          telefono: chofer.telefono,
          isOnline: chofer.isOnline,
          remiseria: chofer.remiseria,
        },
        radar: radarDb
          ? {
              id: radarDb.id,
              provincia: radarDb.provincia,
              sentido: radarDb.sentido,
              latitud: radarDb.latitud,
              longitud: radarDb.longitud,
            }
          : null,
      };

      try {
        getIO().to('admin_radares').emit('radar_alerta_disparada', payload);
      } catch {
        // Socket.io no inicializado
      }

      return res.status(201).json({ success: true, data: { registrado: true, alerta: payload } });
    } catch (error) {
      console.error('Error registrando alerta de radar:', error);
      return res.status(500).json({ success: false, message: 'No pudimos registrar la alerta' });
    }
  },

  async getRadaresChofer(req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarEstructuraRadares();
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ success: false, message: 'No autenticado' });

      const chofer = await prisma.chofer.findUnique({
        where: { userId },
        select: { alertaRadaresActiva: true },
      });

      if (!chofer?.alertaRadaresActiva) {
        return res.json({ success: true, data: { habilitado: false, radares: [] } });
      }

      const radares = await prisma.radar.findMany({
        where: { activo: true },
        select: {
          id: true,
          nombre: true,
          ruta: true,
          latitud: true,
          longitud: true,
          velocidadMaxima: true,
          sentido: true,
          wayIds: true,
          headings: true,
          highwayType: true,
        },
      });

      return res.json({
        success: true,
        data: {
          habilitado: true,
          radares,
        },
      });
    } catch (error) {
      console.error('Error obteniendo radares para chofer:', error);
      return res.status(500).json({ success: false, message: 'Error al cargar radares' });
    }
  },

  async getGncCercanos(req: AuthenticatedRequest, res: Response) {
    const lat = parseFloat(String(req.query.lat || ''));
    const lon = parseFloat(String(req.query.lon || ''));
    const limite = Math.min(Math.max(parseInt(String(req.query.limite || '6'), 10) || 6, 1), 20);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ success: false, message: 'Coordenadas inválidas' });
    }
    const ordenadas = (estacionesGnc as any[])
      .map((e) => ({
        ...e,
        distanciaKm: Math.round(distanciaKmSimple(lat, lon, e.latitud, e.longitud) * 10) / 10,
      }))
      .sort((a, b) => a.distanciaKm - b.distanciaKm)
      .slice(0, limite);
    return res.json({ success: true, data: ordenadas });
  },

  async getServiciosCercanos(req: AuthenticatedRequest, res: Response) {
    const lat = parseFloat(String(req.query.lat || ''));
    const lon = parseFloat(String(req.query.lon || ''));
    const tipoRaw = String(req.query.tipo || 'gnc').trim().toLowerCase();
    const tipo: 'gnc' | 'gomeria' | 'auxilio' =
      tipoRaw === 'gomeria' ? 'gomeria' : tipoRaw === 'auxilio' ? 'auxilio' : 'gnc';
    const limite = Math.min(Math.max(parseInt(String(req.query.limite || '6'), 10) || 6, 1), 20);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ success: false, message: 'Coordenadas inválidas' });
    }

    if (tipo === 'gnc') {
      const ordenadas = (estacionesGnc as any[])
        .map((e) => ({
          ...e,
          tipo: 'gnc',
          distanciaKm: Math.round(distanciaKmSimple(lat, lon, e.latitud, e.longitud) * 10) / 10,
        }))
        .sort((a, b) => a.distanciaKm - b.distanciaKm)
        .slice(0, limite);
      return res.json({ success: true, data: ordenadas });
    }

    const cacheKey = `${tipo}:${lat.toFixed(2)}:${lon.toFixed(2)}`;
    const cached = serviciosCercanosCache.get(cacheKey);
    let baseItems: any[] | null =
      cached && Date.now() - cached.ts < SERVICIOS_CACHE_TTL_MS ? cached.items : null;

    if (!baseItems) {
      const delSeed = (serviciosRuta as any[])
        .filter((s) => s.tipo === tipo)
        .map((s) => ({
          ...s,
          distanciaKm: Math.round(distanciaKmSimple(lat, lon, s.latitud, s.longitud) * 10) / 10,
        }))
        .sort((a, b) => a.distanciaKm - b.distanciaKm);

      const cercanosSeed = delSeed.filter((s) => s.distanciaKm <= 80);
      if (cercanosSeed.length > 0) {
        return res.json({ success: true, data: cercanosSeed.slice(0, limite) });
      }

      // Fallback a Overpass en vivo solo si la zona no tiene datos en el seed local
      const filtros =
        tipo === 'gomeria'
          ? `nwr["shop"="tyres"](around:25000,${lat},${lon});nwr["craft"="tyre_repair"](around:25000,${lat},${lon});`
          : `nwr["shop"="car_repair"](around:25000,${lat},${lon});nwr["emergency"="roadside_assistance"](around:25000,${lat},${lon});nwr["service"="towing"](around:25000,${lat},${lon});`;
      const query = `[out:json][timeout:10];(${filtros});out center tags;`;

      try {
        const elements = await consultarOverpassQuery(query, 10000);
        const vistos = new Set<string>();
        baseItems = [];
        for (const el of elements as any[]) {
          const osmId = `${el.type}/${el.id}`;
          if (vistos.has(osmId)) continue;
          const elLat = Number(el.lat ?? el.center?.lat);
          const elLon = Number(el.lon ?? el.center?.lon);
          if (!Number.isFinite(elLat) || !Number.isFinite(elLon)) continue;
          vistos.add(osmId);
          const tags = el.tags || {};
          const direccion =
            [tags['addr:street'], tags['addr:housenumber'], tags['addr:city']]
              .filter(Boolean)
              .join(' ')
              .trim() || null;
          const telefono =
            String(tags.phone || tags['contact:phone'] || tags['contact:mobile'] || '').trim() || null;
          const horario = String(tags.opening_hours || '').trim() || null;
          const nombre =
            String(tags.name || tags.brand || tags.operator || '').trim() ||
            (tipo === 'gomeria' ? 'Gomería' : 'Auxilio / Taller mecánico');

          baseItems.push({
            osmId,
            tipo,
            nombre,
            direccion,
            telefono,
            horario,
            latitud: elLat,
            longitud: elLon,
          });
        }
        serviciosCercanosCache.set(cacheKey, { ts: Date.now(), items: baseItems });
      } catch (err) {
        console.warn(`Overpass no disponible para ${tipo}, devolviendo los más cercanos del seed:`, err);
        return res.json({ success: true, data: delSeed.slice(0, limite) });
      }
    }

    const ordenadas = baseItems
      .map((item) => ({
        ...item,
        distanciaKm: Math.round(distanciaKmSimple(lat, lon, item.latitud, item.longitud) * 10) / 10,
      }))
      .sort((a, b) => a.distanciaKm - b.distanciaKm)
      .slice(0, limite);

    return res.json({ success: true, data: ordenadas });
  },

  async getPeajesEnRuta(req: AuthenticatedRequest, res: Response) {
    const fromLat = parseFloat(String(req.query.fromLat || ''));
    const fromLon = parseFloat(String(req.query.fromLon || ''));
    const toLat = parseFloat(String(req.query.toLat || ''));
    const toLon = parseFloat(String(req.query.toLon || ''));
    if ([fromLat, fromLon, toLat, toLon].some((n) => !Number.isFinite(n))) {
      return res.status(400).json({ success: false, message: 'Coordenadas inválidas' });
    }
    const minLat = Math.min(fromLat, toLat) - 0.15;
    const maxLat = Math.max(fromLat, toLat) + 0.15;
    const minLon = Math.min(fromLon, toLon) - 0.15;
    const maxLon = Math.max(fromLon, toLon) + 0.15;
    const cercanos = (peajesArgentina as any[]).filter(
      (p) => p.latitud >= minLat && p.latitud <= maxLat && p.longitud >= minLon && p.longitud <= maxLon
    );
    return res.json({ success: true, data: cercanos });
  },
};
