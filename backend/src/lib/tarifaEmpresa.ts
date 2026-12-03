// Tarifa diferenciada de clientes empresa en cuenta corriente (lo mismo que ya se hace con las ART).
//
// Cuando el dueño le pacta a una empresa una tarifa personalizada (tipoTarifa = PERSONALIZADA):
//  - viaje.precio         = lo que gana el chofer: tarifa especial del chofer (pagaChoferTipo =
//                           PERSONALIZADO) o la lista normal de la remisería. Es lo único que ven el
//                           chofer, el coordinador y el pasajero.
//  - viaje.precioEmpresa  = lo que se le cobra a la empresa (tarifa pactada por el dueño). Es lo que
//                           se carga en la cuenta corriente y solo lo ve el dueño.
//
// viaje.precioEmpresa está omitido por defecto en el cliente de Prisma (lib/prisma.ts): para leerlo
// hay que pedirlo explícitamente (select o omit: { precioEmpresa: false }).

import { calcularPrecioTarifaNormal } from './pricingUtils';

export interface ClienteTarifaEmpresa {
  cuentaCorrienteHabilitada: boolean;
  tipoTarifa: string;
  tarifaPrecioTramo: number | null;
  tarifaValorKm: number | null;
  tarifaValorHoraEspera: number | null;
  pagaChoferTipo: string;
  choferPrecioTramo: number | null;
  choferValorKm: number | null;
  choferValorHoraEspera: number | null;
}

/** Campos del cliente necesarios para resolver las tarifas (para usar en `select`). */
export const SELECT_TARIFA_EMPRESA = {
  cuentaCorrienteHabilitada: true,
  tipoTarifa: true,
  tarifaPrecioTramo: true,
  tarifaValorKm: true,
  tarifaValorHoraEspera: true,
  pagaChoferTipo: true,
  choferPrecioTramo: true,
  choferValorKm: true,
  choferValorHoraEspera: true,
} as const;

export type TarifasCustom = { bajadaBandera?: number; valorKm?: number };

const positivo = (n: number | null | undefined): number | undefined =>
  typeof n === 'number' && n > 0 ? n : undefined;

/**
 * ¿Este viaje se cobra a la empresa con su tarifa pactada?
 * Solo en cuenta corriente: si la empresa paga en efectivo o transferencia, se cobra lista normal.
 */
export function aplicaTarifaEmpresa(
  cliente: Pick<ClienteTarifaEmpresa, 'cuentaCorrienteHabilitada' | 'tipoTarifa'> | null | undefined,
  metodoPago?: string | null
): boolean {
  if (!cliente || !cliente.cuentaCorrienteHabilitada || cliente.tipoTarifa !== 'PERSONALIZADA') return false;
  return !metodoPago || metodoPago === 'CUENTA_CORRIENTE';
}

/** Tarifa con la que se calcula lo que gana el chofer (undefined = lista normal de la remisería). */
export function tarifasChofer(cliente: ClienteTarifaEmpresa | null | undefined): TarifasCustom | undefined {
  if (!cliente || cliente.pagaChoferTipo !== 'PERSONALIZADO') return undefined;
  const bajadaBandera = positivo(cliente.choferPrecioTramo);
  const valorKm = positivo(cliente.choferValorKm);
  return bajadaBandera || valorKm ? { bajadaBandera, valorKm } : undefined;
}

/** Valor hora de espera para el chofer (null = el de la remisería). */
export function valorHoraEsperaChofer(cliente: ClienteTarifaEmpresa | null | undefined): number | null {
  if (!cliente || cliente.pagaChoferTipo !== 'PERSONALIZADO') return null;
  return positivo(cliente.choferValorHoraEspera) ?? null;
}

/**
 * Precio que se le cobra a la empresa por una distancia facturable (misma fórmula que la tarifa
 * personalizada de siempre: bajada + (km - 1) × valor km, más recargo por parada; múltiplos de $100).
 */
export function precioEmpresaParaDistancia(
  cliente: ClienteTarifaEmpresa,
  distanciaFacturableKm: number,
  opciones: { bajadaBanderaDefault: number; valorKmDefault: number; cantidadParadas?: number }
): number {
  const bajadaBandera = positivo(cliente.tarifaPrecioTramo) ?? opciones.bajadaBanderaDefault;
  const valorKm = positivo(cliente.tarifaValorKm) ?? opciones.valorKmDefault;
  const { precio, valorKmAplicado } = calcularPrecioTarifaNormal({
    distanciaFacturableKm: Math.max(0, distanciaFacturableKm || 0),
    bajadaBandera,
    valorKm,
    esTarifaPersonalizada: true,
  });
  let total = precio;
  const paradas = opciones.cantidadParadas || 0;
  if (paradas > 0) {
    total += paradas * Math.round((valorKmAplicado * 1.5) / 100) * 100;
  }
  return Math.round(total / 100) * 100;
}

/** Costo de espera para la empresa (tarifa pactada o, si no tiene, la de la remisería). */
export function costoEsperaEmpresa(
  cliente: ClienteTarifaEmpresa,
  segundosEspera: number,
  valorHoraRemiseria: number
): number {
  if (!segundosEspera || segundosEspera <= 0) return 0;
  const valorHora = positivo(cliente.tarifaValorHoraEspera) ?? valorHoraRemiseria;
  return Math.round(((segundosEspera / 3600) * valorHora) / 100) * 100;
}
