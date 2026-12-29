'use client';

export type SonidoNotificacionId = 'timbre' | 'cristal' | 'doble' | 'alerta' | 'silencio';

export interface OpcionSonido {
  id: SonidoNotificacionId;
  nombre: string;
  descripcion: string;
}

export const OPCIONES_SONIDO_CLIENTE: OpcionSonido[] = [
  { id: 'timbre', nombre: 'Timbre clásico', descripcion: 'Dos notas suaves al llegar' },
  { id: 'cristal', nombre: 'Campana cristal', descripcion: 'Acorde ascendente limpio' },
  { id: 'doble', nombre: 'Doble aviso', descripcion: 'Pulsos cortos y claros' },
  { id: 'alerta', nombre: 'Tono marcado', descripcion: 'Ideal para lugares ruidosos' },
  { id: 'silencio', nombre: 'Silencio', descripcion: 'Solo vibración o aviso visual' },
];

const STORAGE_SONIDO_KEY = 'cliente_sonido_notificacion';

export function getSonidoCliente(): SonidoNotificacionId {
  if (typeof window === 'undefined') return 'timbre';
  try {
    const val = localStorage.getItem(STORAGE_SONIDO_KEY) as SonidoNotificacionId | null;
    if (val && OPCIONES_SONIDO_CLIENTE.some((o) => o.id === val)) {
      return val;
    }
    return 'timbre';
  } catch {
    return 'timbre';
  }
}

export function setSonidoCliente(id: SonidoNotificacionId): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_SONIDO_KEY, id);
  } catch {
    // ignorar errores de almacenamiento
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

/**
 * Reproduce el sonido de notificación seleccionado por el cliente (o uno específico para previsualizar).
 */
export function reproducirSonidoNotificacion(sonidoOverride?: SonidoNotificacionId): boolean {
  if (typeof window === 'undefined') return false;
  const sonido = sonidoOverride || getSonidoCliente();
  if (sonido === 'silencio') return true;

  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return false;
    const ctx: AudioContext = new AudioContextClass();

    switch (sonido) {
      case 'cristal':
        tocarNota(ctx, 1046.5, 0, 0.28, 0.22, 'sine'); // C6
        tocarNota(ctx, 1318.51, 0.1, 0.32, 0.22, 'sine'); // E6
        tocarNota(ctx, 1567.98, 0.2, 0.45, 0.24, 'sine'); // G6
        break;
      case 'doble':
        tocarNota(ctx, 659.25, 0, 0.14, 0.3, 'triangle'); // E5
        tocarNota(ctx, 987.77, 0.16, 0.22, 0.32, 'triangle'); // B5
        break;
      case 'alerta':
        tocarNota(ctx, 783.99, 0, 0.14, 0.34, 'triangle'); // G5
        tocarNota(ctx, 987.77, 0.14, 0.14, 0.34, 'triangle'); // B5
        tocarNota(ctx, 1174.66, 0.28, 0.3, 0.38, 'triangle'); // D6
        break;
      case 'timbre':
      default:
        tocarNota(ctx, 587.33, 0, 0.35, 0.35, 'sine'); // D5
        tocarNota(ctx, 880.0, 0.14, 0.45, 0.32, 'sine'); // A5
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
