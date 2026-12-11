import { prisma } from '../lib/prisma';
import { coordsDesdeDetallado, normalizarDireccion } from '../controllers/clienteDireccionesController';

/**
 * Registro compartido de direcciones confirmadas en la calle.
 *
 * Cuando el pasajero sube (viaje EN_CURSO) se toma la posición GPS del auto como el punto real
 * del origen; cuando el viaje termina (COMPLETADO), como el punto real del destino.
 * Con varias confirmaciones el punto se promedia, así un error aislado pesa poco.
 * No se guarda quién viajó: solo la dirección y las coordenadas.
 */

/** La posición del auto tiene que ser reciente para valer como confirmación */
const GPS_VIGENTE_MS = 2 * 60 * 1000;
/** Si el auto está más lejos que esto del punto que se había pedido, no se toma (pudo marcar tarde) */
const DISTANCIA_MAXIMA_M = 250;
/** Al buscar, una dirección confirmada se usa solo si tiene al menos esta cantidad de confirmaciones */
const CONFIRMACIONES_MINIMAS = 3;

const distanciaM = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const R = 6371000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** Solo sirven direcciones con calle y altura (sin altura no hay nada que corregir) */
const tieneAltura = (direccion: string) => /[a-záéíóúñ.]\s+\d{1,5}\b/i.test(direccion);

interface ViajeParaConfirmar {
  origen: string;
  destino: string;
  origenDetallado?: string | null;
  destinoDetallado?: string | null;
  esViajeCalle?: boolean | null;
}

interface PosicionAuto {
  latitud?: number | null;
  longitud?: number | null;
  ultimaUbicacion?: Date | null;
}

export async function registrarDireccionConfirmada(
  viaje: ViajeParaConfirmar,
  momento: 'origen' | 'destino',
  auto: PosicionAuto | null | undefined
): Promise<void> {
  try {
    if (!auto || viaje.esViajeCalle) return;
    const { latitud, longitud, ultimaUbicacion } = auto;
    if (latitud == null || longitud == null || !ultimaUbicacion) return;
    if (Date.now() - new Date(ultimaUbicacion).getTime() > GPS_VIGENTE_MS) return;

    const direccion = String(momento === 'origen' ? viaje.origen : viaje.destino || '').trim();
    if (!direccion || !tieneAltura(direccion)) return;
    const clave = normalizarDireccion(direccion);
    if (clave.length < 6) return;

    const punto = { lat: latitud, lon: longitud };
    const pedido = coordsDesdeDetallado(momento === 'origen' ? viaje.origenDetallado : viaje.destinoDetallado);
    if (!pedido || distanciaM(pedido, punto) > DISTANCIA_MAXIMA_M) return;

    const existente = await prisma.direccionConfirmada.findUnique({ where: { clave } });
    if (!existente) {
      await prisma.direccionConfirmada.create({
        data: { clave, direccion, latitud: punto.lat, longitud: punto.lon },
      });
      return;
    }
    // Si el auto quedó muy lejos de lo ya confirmado, se ignora (probablemente marcó en otro lado)
    if (distanciaM({ lat: existente.latitud, lon: existente.longitud }, punto) > DISTANCIA_MAXIMA_M) return;
    // Promedio acumulado, con tope para que el punto se pueda seguir ajustando
    const n = Math.min(existente.confirmaciones, 9);
    await prisma.direccionConfirmada.update({
      where: { clave },
      data: {
        latitud: (existente.latitud * n + punto.lat) / (n + 1),
        longitud: (existente.longitud * n + punto.lon) / (n + 1),
        confirmaciones: { increment: 1 },
      },
    });
  } catch (err) {
    // Nunca debe frenar el cambio de estado del viaje
    console.warn('No se pudo registrar la dirección confirmada:', (err as any)?.message || err);
  }
}

/**
 * Busca direcciones confirmadas que coincidan con lo que escribe el pasajero.
 * Devuelve el mismo formato que Nominatim (display_name, lat, lon) para mezclarlas con esas sugerencias.
 */
export async function buscarDireccionesConfirmadas(q: string, limite = 3): Promise<any[]> {
  try {
    const clave = normalizarDireccion(q).replace(/\b(chivilcoy|buenos aires|argentina)\b/g, '').trim();
    if (clave.length < 4) return [];
    // Con altura escrita: tiene que coincidir calle y altura; sin altura: coincide el comienzo
    const conAltura = /\d/.test(clave);
    const encontradas = await prisma.direccionConfirmada.findMany({
      where: {
        clave: { startsWith: clave },
        confirmaciones: { gte: CONFIRMACIONES_MINIMAS },
      },
      orderBy: { confirmaciones: 'desc' },
      take: conAltura ? limite : Math.min(limite, 2),
      select: { direccion: true, latitud: true, longitud: true, confirmaciones: true },
    });
    return encontradas.map((d) => ({
      display_name: d.direccion,
      lat: String(d.latitud),
      lon: String(d.longitud),
      confirmada: true,
      confirmaciones: d.confirmaciones,
    }));
  } catch (err) {
    // Si la tabla todavía no existe (migración sin aplicar), se sigue solo con Nominatim
    console.warn('No se pudieron consultar direcciones confirmadas:', (err as any)?.message || err);
    return [];
  }
}

/** Radio para considerar que el pasajero está "en" una dirección confirmada */
const RADIO_CERCANA_M = 30;

/** Dirección confirmada más cercana a un punto GPS (dentro de 30 m), o null */
export async function direccionConfirmadaCercana(lat: number, lon: number) {
  try {
    const dLat = RADIO_CERCANA_M / 111_320;
    const dLon = RADIO_CERCANA_M / (111_320 * Math.cos((lat * Math.PI) / 180));
    const candidatas = await prisma.direccionConfirmada.findMany({
      where: {
        latitud: { gte: lat - dLat, lte: lat + dLat },
        longitud: { gte: lon - dLon, lte: lon + dLon },
        confirmaciones: { gte: CONFIRMACIONES_MINIMAS },
      },
      take: 20,
      select: { direccion: true, latitud: true, longitud: true, confirmaciones: true },
    });
    let mejor: (typeof candidatas)[number] | null = null;
    let mejorDist = Infinity;
    for (const c of candidatas) {
      const d = distanciaM({ lat, lon }, { lat: c.latitud, lon: c.longitud });
      if (d <= RADIO_CERCANA_M && d < mejorDist) {
        mejor = c;
        mejorDist = d;
      }
    }
    return mejor ? { ...mejor, distanciaM: Math.round(mejorDist) } : null;
  } catch (err) {
    console.warn('No se pudo consultar dirección confirmada cercana:', (err as any)?.message || err);
    return null;
  }
}
