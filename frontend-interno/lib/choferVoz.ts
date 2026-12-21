'use client';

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
