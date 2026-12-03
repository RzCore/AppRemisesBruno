// Calcula el precio que se le cobra a un cliente empresa (tarifa pactada por el dueño) al crear un
// viaje desde el panel, una reserva o la app. Ver lib/tarifaEmpresa.ts.

import { prisma } from '../lib/prisma';
import {
  SELECT_TARIFA_EMPRESA,
  aplicaTarifaEmpresa,
  precioEmpresaParaDistancia,
} from '../lib/tarifaEmpresa';

const parsearCoords = (s?: string | null): { lat?: number; lon?: number } => {
  if (!s || !s.includes(',')) return {};
  const [a, b] = s.split(',');
  const lat = parseFloat(a);
  const lon = parseFloat(b);
  return isNaN(lat) || isNaN(lon) ? {} : { lat, lon };
};

/**
 * Precio para la empresa de un viaje, o null si el cliente no tiene tarifa pactada en cuenta
 * corriente (en ese caso el viaje se cobra a lista normal y alcanza con viaje.precio).
 * Si falla el cálculo de ruta, devuelve null: el viaje se crea igual y el dueño lo ve a lista normal.
 */
export async function calcularPrecioEmpresaViaje(params: {
  clienteId?: string | null;
  metodoPago?: string | null;
  remiseriaId?: string | null;
  origen: string;
  destino: string;
  origenDetallado?: string | null;
  destinoDetallado?: string | null;
  cantidadParadas?: number;
}): Promise<number | null> {
  if (!params.clienteId) return null;
  try {
    const cliente = await prisma.cliente.findUnique({
      where: { id: params.clienteId },
      select: SELECT_TARIFA_EMPRESA,
    });
    if (!cliente || !aplicaTarifaEmpresa(cliente, params.metodoPago)) return null;

    const o = parsearCoords(params.origenDetallado);
    const d = parsearCoords(params.destinoDetallado);
    // Import diferido: clienteController importa del panel del coordinador (evita el ciclo)
    const { calcularPrecioViaje } = await import('../controllers/clienteController');
    const [cotizacion, remiseria] = await Promise.all([
      calcularPrecioViaje(params.origen, params.destino, o.lat, o.lon, d.lat, d.lon),
      params.remiseriaId
        ? prisma.remiseria.findUnique({ where: { id: params.remiseriaId }, select: { bajadaBandera: true, valorKm: true } })
        : null,
    ]);
    return precioEmpresaParaDistancia(cliente, cotizacion.distanciaKm, {
      bajadaBanderaDefault: remiseria?.bajadaBandera || 3500,
      valorKmDefault: remiseria?.valorKm || 1200,
      cantidadParadas: params.cantidadParadas,
    });
  } catch (err) {
    console.warn('No se pudo calcular el precio para la empresa:', err);
    return null;
  }
}
