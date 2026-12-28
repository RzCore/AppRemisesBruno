'use client';

import { isSharedLocationText } from '@/lib/mapsLinkUtils';

const STORAGE_VOZ_VIAJES_KEY = 'chofer_voz_viajes_enabled';

function obtenerPluginRastreo(): any | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as any).Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
  return (
    cap.Plugins?.RastreoChofer ||
    (typeof cap.registerPlugin === 'function' ? cap.registerPlugin('RastreoChofer') : null)
  );
}

export function getVozViajesHabilitada(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = localStorage.getItem(STORAGE_VOZ_VIAJES_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setVozViajesHabilitada(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_VOZ_VIAJES_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignorar errores de almacenamiento
  }
}

/**
 * Lee en voz alta un texto usando el TTS nativo de Android (RastreoChofer.hablar)
 * o Web Speech API como respaldo en navegador.
 */
export async function hablarTextoChofer(texto: string): Promise<boolean> {
  if (typeof window === 'undefined' || !texto.trim()) return false;

  const plugin = obtenerPluginRastreo();
  if (plugin && typeof plugin.hablar === 'function') {
    try {
      const res = await plugin.hablar({ texto });
      if (res?.ok) return true;
    } catch {
      // Continuar al fallback web
    }
  }

  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(texto);
      utterance.lang = 'es-AR';
      utterance.rate = 1.02;
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

function limpiarDireccionParaVoz(
  direccion?: string | null,
  detallado?: string | null
): string {
  const dir = typeof direccion === 'string' ? direccion.trim() : '';
  const det = typeof detallado === 'string' ? detallado.trim() : '';

  if (dir && !isSharedLocationText(dir)) {
    return dir;
  }
  if (det && !isSharedLocationText(det)) {
    return det;
  }
  if (dir || det) {
    return 'ubicación compartida en el mapa';
  }
  return '';
}

export type TipoViajeVoz = 'normal' | 'encadenado' | 'programado' | 'art';

export interface DatosViajeParaVoz {
  origen?: string | null;
  destino?: string | null;
  origenDetallado?: string | null;
  destinoDetallado?: string | null;
  paradas?: any[] | null;
}

/**
 * Lee en voz alta el origen y destino del viaje recién aceptado por el chofer.
 */
export async function anunciarRecorridoViajeAceptado(
  viaje?: DatosViajeParaVoz | null,
  tipo: TipoViajeVoz = 'normal'
): Promise<boolean> {
  if (!viaje || !getVozViajesHabilitada()) return false;

  const origen = limpiarDireccionParaVoz(viaje.origen, viaje.origenDetallado);
  const destino = limpiarDireccionParaVoz(viaje.destino, viaje.destinoDetallado);
  if (!origen && !destino) return false;

  const encabezado =
    tipo === 'encadenado'
      ? 'Viaje en cola aceptado.'
      : tipo === 'programado'
      ? 'Viaje programado confirmado.'
      : tipo === 'art'
      ? 'Viaje A R T aceptado.'
      : 'Viaje aceptado.';

  const partes: string[] = [encabezado];

  if (origen && destino) {
    partes.push(`Desde ${origen}, hasta ${destino}.`);
  } else if (origen) {
    partes.push(`Origen: ${origen}.`);
  } else if (destino) {
    partes.push(`Destino: ${destino}.`);
  }

  if (Array.isArray(viaje.paradas) && viaje.paradas.length > 0) {
    partes.push(
      viaje.paradas.length === 1
        ? 'Con una parada intermedia.'
        : `Con ${viaje.paradas.length} paradas intermedias.`
    );
  }

  return hablarTextoChofer(partes.join(' '));
}
