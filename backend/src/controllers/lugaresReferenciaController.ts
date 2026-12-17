import { Response } from 'express';
import { AuthenticatedRequest } from '../types';
import { prisma } from '../lib/prisma';
import { recargarLugaresDesdeBD, normalizarLugar } from '../lib/lugaresChivilcoy';
import datosBase from '../data/lugaresChivilcoy.json';

const HOSTS_MAPS_PERMITIDOS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'www.google.com',
  'google.com',
  'maps.google.com',
  'www.google.com.ar',
  'google.com.ar',
]);

function esUrlMapsValida(rawUrl: string): URL | null {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!HOSTS_MAPS_PERMITIDOS.has(u.hostname.toLowerCase())) return null;
    return u;
  } catch {
    return null;
  }
}

async function seguirRedireccionesMaps(inicial: URL): Promise<string> {
  let actual = inicial;
  for (let i = 0; i < 4; i++) {
    const host = actual.hostname.toLowerCase();
    if (!host.includes('goo.gl') && actual.pathname.includes('/place/')) {
      return actual.toString();
    }
    const resp = await fetch(actual.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': 'AppRemisesBruno/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    const loc = resp.headers.get('location');
    if (!loc) return actual.toString();
    const siguiente = esUrlMapsValida(new URL(loc, actual).toString());
    if (!siguiente) return actual.toString();
    actual = siguiente;
  }
  return actual.toString();
}

function extraerDatosDeUrlMaps(urlFinal: string): {
  nombre: string;
  latitud: number | null;
  longitud: number | null;
} {
  let nombre = '';
  const placeMatch = urlFinal.match(/\/place\/([^/]+)/);
  if (placeMatch?.[1]) {
    try {
      nombre = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
    } catch {
      nombre = placeMatch[1].replace(/\+/g, ' ').trim();
    }
  }

  let latitud: number | null = null;
  let longitud: number | null = null;
  const pinMatch = urlFinal.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  const viewMatch = urlFinal.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  const qMatch = urlFinal.match(/[?&](?:q|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/);
  const coords = pinMatch || viewMatch || qMatch;
  if (coords) {
    const lat = parseFloat(coords[1]);
    const lon = parseFloat(coords[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      latitud = lat;
      longitud = lon;
    }
  }

  return { nombre, latitud, longitud };
}

async function sugerirDireccionOsm(lat: number, lon: number): Promise<string> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&accept-language=es`;
    const r = await fetch(url, {
      headers: { 'User-Agent': 'AppRemisesBruno/1.0' },
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return 'Chivilcoy';
    const json = (await r.json()) as any;
    const road = json?.address?.road || json?.address?.pedestrian || json?.address?.suburb || '';
    const city =
      json?.address?.city || json?.address?.town || json?.address?.village || 'Chivilcoy';
    if (road && road.toLowerCase() !== city.toLowerCase()) {
      return `${road}, ${city}`;
    }
    return city;
  } catch {
    return 'Chivilcoy';
  }
}

let tablaVerificada = false;

async function asegurarTablaLugares(): Promise<void> {
  if (tablaVerificada) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "lugares_referencia" (
      "id" TEXT NOT NULL,
      "nombre" TEXT NOT NULL,
      "alias" TEXT,
      "rubro" TEXT,
      "direccion" TEXT NOT NULL,
      "latitud" DOUBLE PRECISION NOT NULL,
      "longitud" DOUBLE PRECISION NOT NULL,
      "linkMaps" TEXT,
      "activo" BOOLEAN NOT NULL DEFAULT true,
      "creadoPorUserId" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "lugares_referencia_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "lugares_referencia" ADD COLUMN IF NOT EXISTS "alias" TEXT;`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "lugares_referencia_activo_idx" ON "lugares_referencia"("activo");`
  );
  tablaVerificada = true;
}

export const lugaresReferenciaController = {
  async listar(req: AuthenticatedRequest, res: Response) {
    const rawBase = Array.isArray((datosBase as any)?.lugares) ? (datosBase as any).lugares : [];
    let dbLugares: any[] = [];
    try {
      await asegurarTablaLugares();
      dbLugares = await prisma.lugarReferencia.findMany({
        where: { activo: true },
        orderBy: { createdAt: 'desc' },
      });
    } catch (error) {
      console.error('Error listando lugares de referencia en BD:', error);
    }
    const nombresGuardados = new Set(dbLugares.map((l) => normalizarLugar(l.nombre)));
    const base = rawBase.filter((l: any) => !nombresGuardados.has(normalizarLugar(l?.nombre || '')));
    return res.json({
      success: true,
      data: {
        guardados: dbLugares,
        base,
      },
    });
  },

  async resolverLink(req: AuthenticatedRequest, res: Response) {
    try {
      const rawLink = String(req.body?.link || '').trim();
      const urlInicial = esUrlMapsValida(rawLink);
      if (!urlInicial) {
        return res.status(400).json({
          success: false,
          message: 'Pegá un link válido de Google Maps (ej: https://maps.app.goo.gl/...)',
        });
      }

      const urlFinal = await seguirRedireccionesMaps(urlInicial);
      const { nombre, latitud, longitud } = extraerDatosDeUrlMaps(urlFinal);

      if (latitud === null || longitud === null) {
        return res.status(422).json({
          success: false,
          message: 'No pudimos encontrar las coordenadas en ese link. Verificá que apunte a un lugar marcado en Google Maps.',
        });
      }

      const direccion = await sugerirDireccionOsm(latitud, longitud);
      return res.json({
        success: true,
        data: {
          nombre: nombre || '',
          direccion,
          latitud,
          longitud,
          linkMaps: rawLink,
        },
      });
    } catch (error) {
      console.error('Error resolviendo link de Google Maps:', error);
      return res.status(502).json({
        success: false,
        message: 'No pudimos leer ese link de Google Maps. Probá de nuevo.',
      });
    }
  },

  async crear(req: AuthenticatedRequest, res: Response) {
    try {
      await asegurarTablaLugares();
      const nombre = String(req.body?.nombre || '').trim().slice(0, 140);
      const alias = String(req.body?.alias || '').trim().slice(0, 300) || null;
      const direccion = String(req.body?.direccion || '').trim().slice(0, 200);
      const rubro = String(req.body?.rubro || 'Empresa / Ruta').trim().slice(0, 80) || null;
      const linkMaps = String(req.body?.linkMaps || '').trim().slice(0, 500) || null;
      const latitud = Number(req.body?.latitud);
      const longitud = Number(req.body?.longitud);

      if (nombre.length < 2 || direccion.length < 2 || !Number.isFinite(latitud) || !Number.isFinite(longitud)) {
        return res.status(400).json({
          success: false,
          message: 'Completá nombre, dirección y coordenadas válidas.',
        });
      }

      const creado = await prisma.lugarReferencia.create({
        data: {
          nombre,
          alias,
          direccion,
          rubro,
          latitud,
          longitud,
          linkMaps,
          creadoPorUserId: req.user?.id || null,
        },
      });

      await recargarLugaresDesdeBD();
      return res.status(201).json({ success: true, data: creado });
    } catch (error) {
      console.error('Error creando lugar de referencia:', error);
      return res.status(500).json({ success: false, message: 'No pudimos guardar el lugar' });
    }
  },

  async actualizar(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const nombre = String(req.body?.nombre || '').trim().slice(0, 140);
      const alias =
        req.body?.alias !== undefined ? String(req.body.alias || '').trim().slice(0, 300) || null : undefined;
      const direccion = String(req.body?.direccion || '').trim().slice(0, 200);
      const rubro = String(req.body?.rubro || '').trim().slice(0, 80) || null;

      if (nombre.length < 2 || direccion.length < 2) {
        return res.status(400).json({
          success: false,
          message: 'Nombre y dirección son obligatorios.',
        });
      }

      const actualizado = await prisma.lugarReferencia.update({
        where: { id },
        data: {
          nombre,
          ...(alias !== undefined ? { alias } : {}),
          direccion,
          rubro,
        },
      });

      await recargarLugaresDesdeBD();
      return res.json({ success: true, data: actualizado });
    } catch (error) {
      console.error('Error actualizando lugar de referencia:', error);
      return res.status(500).json({ success: false, message: 'No pudimos actualizar el lugar' });
    }
  },

  async eliminar(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      await prisma.lugarReferencia.delete({ where: { id } });
      await recargarLugaresDesdeBD();
      return res.json({ success: true });
    } catch (error) {
      console.error('Error eliminando lugar de referencia:', error);
      return res.status(500).json({ success: false, message: 'No pudimos eliminar el lugar' });
    }
  },
};
