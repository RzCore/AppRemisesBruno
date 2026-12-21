'use client';

const STORAGE_VOZ_LLEGADA_KEY = 'cliente_voz_llegada_enabled';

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
 * Lee en voz alta un aviso para el pasajero usando Web Speech API (es-AR).
 */
export function hablarTextoCliente(texto: string): boolean {
  if (typeof window === 'undefined' || !texto.trim()) return false;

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
