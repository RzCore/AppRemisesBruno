import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';

/**
 * Direcciones recientes del pasajero, armadas desde su historial de viajes
 * (no hace falta guardar nada aparte: cada viaje ya tiene el texto y las coordenadas).
 * Si el pasajero corrigió una dirección y viajó, la versión corregida aparece acá.
 */

const MAX_DIRECCIONES = 10;
const VIAJES_A_REVISAR = 60;

/** Acepta "lat,lon" o "LAT=-34.9 LON=-60.0" */
export function coordsDesdeDetallado(detallado?: string | null): { lat: number; lon: number } | null {
  if (!detallado) return null;
  const etiquetado = detallado.match(/LAT=([-\d.]+).*?LON=([-\d.]+)/i);
  const partes = etiquetado ? [etiquetado[1], etiquetado[2]] : detallado.split(',');
  if (partes.length < 2) return null;
  const lat = parseFloat(partes[0]);
  const lon = parseFloat(partes[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return null;
  return { lat, lon };
}

export const normalizarDireccion = (t: string) =>
  String(t || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Textos que no son una dirección útil para recomendar
const NO_RECOMENDABLE = /^(tu ubicacion actual|mi ubicacion actual|ubicacion gps|ubicacion actual)/;

export const getDireccionesRecientes = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ success: false, error: 'Usuario no autenticado' });

    const cliente = await prisma.cliente.findUnique({ where: { userId }, select: { id: true } });
    if (!cliente) return res.json({ success: true, data: [] });

    const viajes = await prisma.viaje.findMany({
      where: { clienteId: cliente.id, estado: { not: 'CANCELADO' } },
      orderBy: { createdAt: 'desc' },
      take: VIAJES_A_REVISAR,
      select: {
        origen: true,
        destino: true,
        origenDetallado: true,
        destinoDetallado: true,
        createdAt: true,
      },
    });

    type Item = { direccion: string; lat: number | null; lon: number | null; usos: number; ultimoUso: Date };
    const porClave = new Map<string, Item>();

    const sumar = (texto: string, detallado: string | null, fecha: Date) => {
      const direccion = String(texto || '').trim();
      const clave = normalizarDireccion(direccion);
      if (clave.length < 4 || NO_RECOMENDABLE.test(clave)) return;
      const coords = coordsDesdeDetallado(detallado);
      const previo = porClave.get(clave);
      if (previo) {
        previo.usos += 1;
        // Los viajes vienen del más nuevo al más viejo: se conservan las coordenadas más recientes
        if (previo.lat === null && coords) {
          previo.lat = coords.lat;
          previo.lon = coords.lon;
        }
      } else {
        porClave.set(clave, {
          direccion,
          lat: coords?.lat ?? null,
          lon: coords?.lon ?? null,
          usos: 1,
          ultimoUso: fecha,
        });
      }
    };

    for (const v of viajes) {
      sumar(v.origen, v.origenDetallado, v.createdAt);
      sumar(v.destino, v.destinoDetallado, v.createdAt);
    }

    // Lo más reciente primero; a igual día, la más usada
    const data = Array.from(porClave.values())
      .sort((a, b) => {
        const dia = (d: Date) => Math.floor(d.getTime() / 86_400_000);
        return dia(b.ultimoUso) - dia(a.ultimoUso) || b.usos - a.usos;
      })
      .slice(0, MAX_DIRECCIONES)
      .map((d) => ({ ...d, ultimoUso: d.ultimoUso.toISOString() }));

    return res.json({ success: true, data });
  } catch (error) {
    console.error('Error obteniendo direcciones recientes:', error);
    return res.status(500).json({ success: false, error: 'No se pudieron obtener las direcciones recientes' });
  }
};

/**
 * GET /cliente/direccion-desde-coords?lat=&lon= : calle, altura y ciudad de un punto
 * (GPS del pasajero o pin del mapa). Ver lib/geocodificacionInversa.ts para el orden de consulta.
 */
export const getDireccionDesdeCoords = async (req: AuthenticatedRequest, res: Response) => {
  const lat = parseFloat(String(req.query.lat || ''));
  const lon = parseFloat(String(req.query.lon || ''));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return res.status(400).json({ success: false, error: 'Coordenadas inválidas' });
  }
  try {
    const { direccionDesdeCoordenadas } = await import('../lib/geocodificacionInversa');
    const data = await direccionDesdeCoordenadas(lat, lon);
    return res.json({ success: true, data });
  } catch (error) {
    console.error('Error en dirección desde coordenadas:', error);
    return res.status(500).json({ success: false, error: 'No se pudo obtener la dirección' });
  }
};

const tokenSesionValido = (t: unknown) => (typeof t === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(t) ? t : undefined);

/**
 * GET /cliente/sugerencias?q=&sesion= : sugerencias mientras el pasajero escribe.
 * Primero direcciones confirmadas por los autos, después OpenStreetMap; Google Autocomplete solo
 * si ninguno la tiene exacta (así casi no se gasta la cuota). Las de Google vienen sin coordenadas
 * (place_id): se completan con /cliente/sugerencias/detalle al elegir una.
 */
export const getSugerenciasDireccion = async (req: AuthenticatedRequest, res: Response) => {
  const q = String(req.query.q || '').trim().slice(0, 120);
  if (q.length < 3) return res.json({ success: true, data: [] });
  const sesion = tokenSesionValido(req.query.sesion);
  try {
    const [{ buscarDireccionesConfirmadas }, { autocompletarGoogle }, { buscarDireccionesOsm }] = await Promise.all([
      import('../services/direccionesConfirmadasService'),
      import('../lib/googleMapsUtils'),
      import('./coordinatorDashboardController'),
    ]);
    // 1. Confirmadas por los autos y 2. OpenStreetMap (Photon: el que admite buscar mientras se escribe)
    const [confirmadas, osm] = await Promise.all([
      buscarDireccionesConfirmadas(q, 3),
      buscarDireccionesOsm(q, 5, { soloPhoton: true }),
    ]);
    // Una confirmada con altura ya es exacta
    const confirmadaExacta = confirmadas.length > 0 && /\d/.test(q);
    // 3. Google solo si ni las confirmadas ni OSM la tienen exacta (calles sin numeración, comercios)
    let resto: any[] = osm.data;
    if (!confirmadaExacta && !osm.exacta && sesion) {
      const google = await autocompletarGoogle(q, sesion);
      if (google && google.length > 0) resto = google;
    }
    const vistas = new Set(confirmadas.map((c) => normalizarDireccion(c.display_name)));
    const data = [
      ...confirmadas,
      ...(resto || []).filter((r: any) => !vistas.has(normalizarDireccion(r?.display_name || ''))),
    ].slice(0, 6);
    return res.json({ success: true, data });
  } catch (error) {
    console.error('Error en sugerencias de dirección:', error);
    return res.json({ success: true, data: [] });
  }
};

/** GET /cliente/sugerencias/detalle?id=&sesion= : coordenadas de una sugerencia de Google */
export const getDetalleSugerencia = async (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.query.id || '');
  if (!/^[A-Za-z0-9_-]{10,300}$/.test(id)) {
    return res.status(400).json({ success: false, error: 'Lugar inválido' });
  }
  try {
    const { detallesLugarGoogle, textoDeSugerenciaGoogle } = await import('../lib/googleMapsUtils');
    const data = await detallesLugarGoogle(id, tokenSesionValido(req.query.sesion));
    if (data) return res.json({ success: true, data });

    // Google no respondió (por ejemplo, se alcanzó el tope diario): se busca el mismo texto en OpenStreetMap
    const texto = textoDeSugerenciaGoogle(id);
    if (texto) {
      const { searchNominatimCached } = await import('./coordinatorDashboardController');
      const [osm] = (await searchNominatimCached(texto, 1)) || [];
      if (osm?.lat && osm?.lon) {
        return res.json({ success: true, data: { display_name: texto, lat: String(osm.lat), lon: String(osm.lon) } });
      }
    }
    return res.status(502).json({ success: false, error: 'No pudimos ubicar esa dirección' });
  } catch (error) {
    console.error('Error en detalle de sugerencia:', error);
    return res.status(500).json({ success: false, error: 'No pudimos ubicar esa dirección' });
  }
};

// Límite de reportes por pasajero (en memoria): evita que alguien llene la casilla
const reportesPorUsuario = new Map<string, number[]>();
const MAX_REPORTES_POR_HORA = 5;

/** POST /cliente/reportar-problema : el pasajero cuenta qué falló; se le manda a RzCore por correo */
export const reportarProblemaCliente = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ success: false, error: 'Usuario no autenticado' });

    const mensaje = String(req.body?.mensaje || '').trim().slice(0, 2000);
    if (mensaje.length < 5) {
      return res.status(400).json({ success: false, error: 'Contanos un poco más qué pasó' });
    }

    const ahora = Date.now();
    const recientes = (reportesPorUsuario.get(userId) || []).filter((t) => ahora - t < 60 * 60 * 1000);
    if (recientes.length >= MAX_REPORTES_POR_HORA) {
      return res.status(429).json({ success: false, error: 'Ya recibimos varios reportes tuyos. Si es urgente, llamá a la central.' });
    }
    reportesPorUsuario.set(userId, [...recientes, ahora]);

    const cliente = await prisma.cliente.findUnique({
      where: { userId },
      select: {
        id: true,
        nombre: true,
        apellido: true,
        telefono: true,
        dni: true,
        user: { select: { email: true } },
        remiseria: { select: { nombreFantasia: true } },
      },
    });
    if (!cliente) return res.status(404).json({ success: false, error: 'Cliente no encontrado' });

    // Último viaje del pasajero (de las últimas 24 h), para saber de qué viaje habla
    const viaje = await prisma.viaje.findFirst({
      where: { clienteId: cliente.id, createdAt: { gte: new Date(ahora - 24 * 60 * 60 * 1000) } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        estado: true,
        origen: true,
        destino: true,
        createdAt: true,
        chofer: { select: { nombre: true, apellido: true } },
      },
    });

    const { sendReporteProblemaCliente } = await import('../lib/mailer');
    const { esEmailAutogeneradoCliente } = await import('./clienteAccesoController');
    const email = (cliente as any).user?.email as string | undefined;
    await sendReporteProblemaCliente({
      mensaje,
      cliente: {
        nombre: `${cliente.nombre} ${cliente.apellido || ''}`.trim(),
        telefono: cliente.telefono,
        dni: (cliente as any).dni,
        // Los correos que genera el sistema (cliente sin correo propio) no sirven para responder
        email: email && !esEmailAutogeneradoCliente(email) ? email : null,
      },
      remiseria: (cliente as any).remiseria?.nombreFantasia || null,
      pantalla: String(req.body?.pantalla || '').slice(0, 200) || null,
      dispositivo: String(req.headers['user-agent'] || '').slice(0, 300) || null,
      viaje: viaje
        ? {
            id: viaje.id,
            estado: viaje.estado,
            origen: viaje.origen,
            destino: viaje.destino,
            fecha: viaje.createdAt.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }),
            chofer: viaje.chofer ? `${viaje.chofer.nombre} ${viaje.chofer.apellido || ''}`.trim() : null,
          }
        : null,
    });

    // Aunque falle el correo, el reporte queda en los registros del servidor: al pasajero se le confirma igual
    return res.json({ success: true });
  } catch (error) {
    console.error('Error recibiendo reporte de problema:', error);
    return res.status(500).json({ success: false, error: 'No pudimos enviar el reporte. Probá de nuevo.' });
  }
};
