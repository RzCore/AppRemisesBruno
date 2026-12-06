import type { CSSProperties } from 'react';

/** Estado operativo de un chofer para la central. */
export type EstadoOperativoChofer = 'disponible' | 'en_viaje' | 'en_pausa' | 'desconectado';

const ESTADOS: Record<
  EstadoOperativoChofer,
  { icono: string; texto: string; style: CSSProperties }
> = {
  disponible: { icono: '🟢', texto: 'Disponible', style: { color: '#15803d', backgroundColor: '#f0fdf4' } },
  en_viaje: { icono: '🔴', texto: 'Ocupado', style: { color: '#b91c1c', backgroundColor: '#fef2f2' } },
  en_pausa: { icono: '🟡', texto: 'En pausa', style: { color: '#a16207', backgroundColor: '#fefce8' } },
  desconectado: { icono: '⚫', texto: 'Desconectado', style: { color: '#6b7280', backgroundColor: '#f3f4f6' } },
};

/**
 * Estado del chofer según la lista de conectados en tiempo real
 * (que trae `estado`: disponible | en_viaje | en_pausa). Si no está en esa lista, está desconectado.
 */
export function estadoOperativoChofer(
  choferId: string,
  conectados: Array<{ id: string; estado?: string }>
): EstadoOperativoChofer {
  const conectado = conectados.find((c) => c.id === choferId);
  if (!conectado) return 'desconectado';
  if (conectado.estado === 'en_viaje' || conectado.estado === 'en_pausa') return conectado.estado;
  return 'disponible';
}

export function infoEstadoChofer(estado: EstadoOperativoChofer) {
  return ESTADOS[estado];
}

/** Ordena por número de móvil (los que no tienen número van al final), luego por nombre. */
export function compararPorNumeroChofer(
  a: { numeroChofer?: string | number | null; nombre?: string; apellido?: string },
  b: { numeroChofer?: string | number | null; nombre?: string; apellido?: string }
) {
  const numA = Number(a.numeroChofer) || Number.MAX_SAFE_INTEGER;
  const numB = Number(b.numeroChofer) || Number.MAX_SAFE_INTEGER;
  if (numA !== numB) return numA - numB;
  return `${a.nombre || ''} ${a.apellido || ''}`.localeCompare(`${b.nombre || ''} ${b.apellido || ''}`);
}

/** "#12 " si el chofer tiene número de móvil. */
export function prefijoMovil(c: { numeroChofer?: string | number | null }) {
  return c.numeroChofer ? `#${c.numeroChofer} ` : '';
}

/** Leyenda de colores para mostrar debajo de los desplegables. */
export const LEYENDA_ESTADOS_CHOFER = (Object.keys(ESTADOS) as EstadoOperativoChofer[]).map((k) => ({
  estado: k,
  ...ESTADOS[k],
}));
