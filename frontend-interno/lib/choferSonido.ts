'use client';

export type SonidoChoferId = 'timbre' | 'campana' | 'doble' | 'alerta' | 'personalizado' | 'silencio';

export interface OpcionSonidoChofer {
  id: Exclude<SonidoChoferId, 'personalizado'>;
  nombre: string;
  descripcion: string;
}

export const OPCIONES_SONIDO_CHOFER: OpcionSonidoChofer[] = [
  { id: 'timbre', nombre: 'Timbre clásico', descripcion: 'Dos notas claras al entrar un viaje' },
  { id: 'campana', nombre: 'Campana cristal', descripcion: 'Acorde ascendente suave' },
  { id: 'doble', nombre: 'Doble pulso', descripcion: 'Corto y directo' },
  { id: 'alerta', nombre: 'Tono marcado', descripcion: 'Ideal con ruido en la calle' },
  { id: 'silencio', nombre: 'Silencio', descripcion: 'Solo aviso visual o por voz' },
];

const STORAGE_SONIDO_KEY = 'chofer_sonido_notificacion';
const STORAGE_CUSTOM_NAME_KEY = 'chofer_sonido_personalizado_nombre';
const IDB_NAME = 'remises_bruno_chofer_db';
const IDB_STORE = 'sonidos';
const IDB_KEY = 'custom_alert';
const MAX_AUDIO_BYTES = 3 * 1024 * 1024; // 3 MB máximo

export function getSonidoChofer(): SonidoChoferId {
  if (typeof window === 'undefined') return 'timbre';
  try {
    const val = localStorage.getItem(STORAGE_SONIDO_KEY) as SonidoChoferId | null;
    if (
      val === 'timbre' ||
      val === 'campana' ||
      val === 'doble' ||
      val === 'alerta' ||
      val === 'personalizado' ||
      val === 'silencio'
    ) {
      return val;
    }
    return 'timbre';
  } catch {
    return 'timbre';
  }
}

export function setSonidoChofer(id: SonidoChoferId): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_SONIDO_KEY, id);
  } catch {
    // ignorar errores de almacenamiento
  }
}

export function getNombreSonidoPersonalizadoChofer(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(STORAGE_CUSTOM_NAME_KEY);
  } catch {
    return null;
  }
}

function abrirDbSonidos(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Error abriendo IndexedDB'));
  });
}

export async function guardarSonidoPersonalizadoChofer(file: File): Promise<{ ok: boolean; error?: string }> {
  if (!file) return { ok: false, error: 'No se seleccionó ningún archivo' };
  const esAudio =
    file.type.startsWith('audio/') ||
    /\.(mp3|wav|ogg|m4a|aac|opus|webm)$/i.test(file.name || '');
  if (!esAudio) {
    return { ok: false, error: 'El archivo debe ser un audio (.mp3, .wav, .ogg, .m4a)' };
  }
  if (file.size > MAX_AUDIO_BYTES) {
    return { ok: false, error: 'El audio es muy pesado (máximo 3 MB)' };
  }

  try {
    const db = await abrirDbSonidos();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(file, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Error guardando audio'));
    });
    db.close();

    localStorage.setItem(STORAGE_CUSTOM_NAME_KEY, file.name);
    setSonidoChofer('personalizado');
    return { ok: true };
  } catch {
    return { ok: false, error: 'No pudimos guardar el sonido en este dispositivo' };
  }
}

export async function eliminarSonidoPersonalizadoChofer(): Promise<void> {
  try {
    const db = await abrirDbSonidos();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {}
  try {
    localStorage.removeItem(STORAGE_CUSTOM_NAME_KEY);
    if (getSonidoChofer() === 'personalizado') {
      setSonidoChofer('timbre');
    }
  } catch {}
}

async function leerBlobPersonalizado(): Promise<Blob | null> {
  try {
    const db = await abrirDbSonidos();
    const blob = await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => resolve(null);
    });
    db.close();
    return blob;
  } catch {
    return null;
  }
}

function tocarNota(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = 'sine'
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration);
}

function reproducirTonoSintetizado(sonido: Exclude<SonidoChoferId, 'personalizado' | 'silencio'>): boolean {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return false;
    const ctx: AudioContext = new AudioContextClass();

    switch (sonido) {
      case 'campana':
        tocarNota(ctx, 1046.5, 0, 0.28, 0.25, 'sine');
        tocarNota(ctx, 1318.51, 0.1, 0.32, 0.25, 'sine');
        tocarNota(ctx, 1567.98, 0.2, 0.45, 0.28, 'sine');
        break;
      case 'doble':
        tocarNota(ctx, 659.25, 0, 0.14, 0.32, 'triangle');
        tocarNota(ctx, 987.77, 0.16, 0.22, 0.35, 'triangle');
        break;
      case 'alerta':
        tocarNota(ctx, 783.99, 0, 0.14, 0.36, 'triangle');
        tocarNota(ctx, 987.77, 0.14, 0.14, 0.36, 'triangle');
        tocarNota(ctx, 1174.66, 0.28, 0.3, 0.4, 'triangle');
        break;
      case 'timbre':
      default:
        tocarNota(ctx, 587.33, 0, 0.35, 0.35, 'sine');
        tocarNota(ctx, 880.0, 0.14, 0.45, 0.32, 'sine');
        break;
    }

    setTimeout(() => {
      try {
        ctx.close();
      } catch {}
    }, 1000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reproduce el sonido de notificación del chofer (incluye archivos descargados por el chofer).
 */
export async function reproducirSonidoChofer(sonidoOverride?: SonidoChoferId): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const sonido = sonidoOverride || getSonidoChofer();
  if (sonido === 'silencio') return true;

  if (sonido === 'personalizado') {
    const blob = await leerBlobPersonalizado();
    if (blob) {
      try {
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = () => URL.revokeObjectURL(url);
        audio.onerror = () => URL.revokeObjectURL(url);
        await audio.play();
        return true;
      } catch {
        // Fallback al timbre clásico si el navegador bloqueó o falló el audio personalizado
      }
    }
    return reproducirTonoSintetizado('timbre');
  }

  return reproducirTonoSintetizado(sonido);
}
