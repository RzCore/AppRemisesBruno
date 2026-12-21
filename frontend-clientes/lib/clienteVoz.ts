'use client';

const STORAGE_VOZ_LLEGADA_KEY = 'cliente_voz_llegada_enabled';

function obtenerPluginClienteAppInfo(): any | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as any).Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
  return (
    cap.Plugins?.ClienteAppInfo ||
    (typeof cap.registerPlugin === 'function' ? cap.registerPlugin('ClienteAppInfo') : null)
  );
}

export function getVozClienteHabilitada(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = localStorage.getItem(STORAGE_VOZ_LLEGADA_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setVozClienteHabilitada(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_VOZ_LLEGADA_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignorar errores de almacenamiento
  }
}

/**
 * Lee en voz alta un aviso para el pasajero usando el TTS nativo de Android (ClienteAppInfo.hablar)
 * o Web Speech API (es-AR) como respaldo en navegador.
 */
export async function hablarTextoCliente(texto: string): Promise<boolean> {
  if (typeof window === 'undefined' || !texto.trim()) return false;

  const plugin = obtenerPluginClienteAppInfo();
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
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      return false;
    }
  }

  return false;
}
