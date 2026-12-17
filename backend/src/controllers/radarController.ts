import { Response } from 'express';
import { AuthenticatedRequest } from '../types';
import { prisma } from '../lib/prisma';

let estructuraRadaresVerificada = false;

export async function asegurarEstructuraRadares(): Promise<void> {
  if (estructuraRadaresVerificada) return;
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "choferes" ADD COLUMN IF NOT EXISTS "alertaRadaresActiva" BOOLEAN NOT NULL DEFAULT false;`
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
  await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "radares_osmId_key" ON "radares"("osmId");`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "radares_activo_idx" ON "radares"("activo");`);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "radares_latitud_longitud_idx" ON "radares"("latitud", "longitud");`
  );
  estructuraRadaresVerificada = true;
}

const REGIONES_OSM: Array<{ provincia: string; areaFilter: string }> = [
  { provincia: 'Buenos Aires', areaFilter: 'area["ISO3166-2"="AR-B"][admin_level=4]' },
  { provincia: 'CABA', areaFilter: 'area["ISO3166-2"="AR-C"][admin_level=4]' },
  { provincia: 'Santa Fe', areaFilter: 'area["ISO3166-2"="AR-S"][admin_level=4]' },
];

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

function parsearVelocidadMaxima(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  const match = String(raw).match(/\d{2,3}/);
  if (!match) return null;
  const v = parseInt(match[0], 10);
  return v >= 10 && v <= 160 ? v : null;
}

async function consultarOverpassArea(areaFilter: string): Promise<any[]> {
  const query = `[out:json][timeout:35];${areaFilter}->.searchArea;(node["highway"="speed_camera"](area.searchArea););out body;`;
  let lastErr: unknown = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'AppRemisesBruno/1.0',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(40000),
      });
      if (!resp.ok) {
        lastErr = new Error(`Overpass ${resp.status}`);
        continue;
      }
      const json = (await resp.json()) as any;
      return Array.isArray(json?.elements) ? json.elements : [];
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Overpass no disponible');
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
          remiseria: { select: { id: true, nombreFantasia: true } },
        },
      });

      const filtrados = q
        ? choferes.filter((c) =>
            `${c.nombre} ${c.apellido} ${c.dni} ${c.numeroChofer} ${c.remiseria?.nombreFantasia || ''}`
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
      await asegurarEstructuraRadares();
      let importados = 0;
      let actualizados = 0;
      const porProvincia: Record<string, number> = {};

      for (const region of REGIONES_OSM) {
        const elements = await consultarOverpassArea(region.areaFilter);
        porProvincia[region.provincia] = elements.length;

        for (const el of elements) {
          if (typeof el?.lat !== 'number' || typeof el?.lon !== 'number' || !el?.id) continue;
          const tags = el.tags || {};
          const osmId = `node/${el.id}`;
          const velocidadMaxima = parsearVelocidadMaxima(tags.maxspeed);
          const ruta = [tags.ref, tags.road, tags.street, tags['addr:street']].filter(Boolean).join(' · ') || null;
          const nombre =
            (tags.name && String(tags.name).trim()) ||
            (ruta ? `Radar ${ruta}` : `Radar ${region.provincia}`);
          const sentido = tags.direction ? String(tags.direction).slice(0, 60) : null;

          const existente = await prisma.radar.findUnique({ where: { osmId }, select: { id: true } });
          if (existente) {
            await prisma.radar.update({
              where: { osmId },
              data: {
                latitud: el.lat,
                longitud: el.lon,
                provincia: region.provincia,
                ...(velocidadMaxima ? { velocidadMaxima } : {}),
                ...(ruta ? { ruta } : {}),
              },
            });
            actualizados++;
          } else {
            await prisma.radar.create({
              data: {
                osmId,
                nombre: nombre.slice(0, 120),
                ruta: ruta ? ruta.slice(0, 140) : null,
                provincia: region.provincia,
                latitud: el.lat,
                longitud: el.lon,
                velocidadMaxima,
                sentido,
                origen: 'OSM',
              },
            });
            importados++;
          }
        }
      }

      const total = await prisma.radar.count({ where: { activo: true } });
      return res.json({
        success: true,
        data: { importados, actualizados, total, porProvincia },
      });
    } catch (error) {
      console.error('Error importando radares desde OpenStreetMap:', error);
      return res.status(502).json({
        success: false,
        message: 'OpenStreetMap (Overpass) no respondió a tiempo. Probá de nuevo en unos segundos.',
      });
    }
  },

  // ===== CHOFER =====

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
};
