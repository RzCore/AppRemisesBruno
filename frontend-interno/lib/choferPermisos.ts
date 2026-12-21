'use client';

const STORAGE_LETRA_EXTRA_CLARA_KEY = 'chofer_letra_extra_clara';
export const EVENTO_ACCESIBILIDAD_CHOFER = 'chofer-accesibilidad-change';

export function getLetraExtraClara(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(STORAGE_LETRA_EXTRA_CLARA_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setLetraExtraClara(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_LETRA_EXTRA_CLARA_KEY, enabled ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent(EVENTO_ACCESIBILIDAD_CHOFER, { detail: enabled }));
  } catch {
    // ignorar errores de almacenamiento
  }
}

/**
 * Normaliza un teléfono argentino para enlaces wa.me.
 */
export function buildWhatsAppUrl(telefono?: string | null, mensaje?: string): string | null {
  if (!telefono) return null;
  let digits = String(telefono).replace(/\D/g, '');
  if (digits.length < 6) return null;

  // Quitar 0 inicial si viene con formato local (ej: 011..., 0341...)
  if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  // Agregar prefijo 549 si es un número local argentino de 10 dígitos
  if (digits.length === 10 && !digits.startsWith('54')) {
    digits = `549${digits}`;
  } else if (digits.startsWith('54') && !digits.startsWith('549') && digits.length === 12) {
    digits = `549${digits.slice(2)}`;
  }

  const query = mensaje ? `?text=${encodeURIComponent(mensaje)}` : '';
  return `https://wa.me/${digits}${query}`;
}

export interface SaludDispositivoChofer {
  online: boolean;
  gpsEstado: 'granted' | 'prompt' | 'denied' | 'unknown';
  notificacionesEstado: 'granted' | 'default' | 'denied' | 'unknown';
  advertencias: string[];
}

export async function verificarSaludDispositivoChofer(): Promise<SaludDispositivoChofer> {
  const advertencias: string[] = [];
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  if (!online) {
    advertencias.push('Sin conexión a internet');
  }

  let gpsEstado: SaludDispositivoChofer['gpsEstado'] = 'unknown';
  if (typeof navigator !== 'undefined' && 'permissions' in navigator) {
    try {
      const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      gpsEstado = status.state;
    } catch {
      gpsEstado = 'unknown';
    }
  }
  if (gpsEstado === 'denied') {
    advertencias.push('El permiso de ubicación (GPS) está bloqueado en el celular');
  }

  let notificacionesEstado: SaludDispositivoChofer['notificacionesEstado'] = 'unknown';
  if (typeof window !== 'undefined') {
    const cap = (window as any).Capacitor;
    const pushPlugin = cap?.Plugins?.PushNotifications;
    if (pushPlugin && typeof pushPlugin.checkPermissions === 'function') {
      try {
        const res = await pushPlugin.checkPermissions();
        if (res?.receive === 'granted') notificacionesEstado = 'granted';
        else if (res?.receive === 'denied') notificacionesEstado = 'denied';
        else notificacionesEstado = 'default';
      } catch {
        notificacionesEstado = 'unknown';
      }
    } else if ('Notification' in window) {
      notificacionesEstado = Notification.permission;
    }
  }
  if (notificacionesEstado === 'denied') {
    advertencias.push('Las notificaciones están desactivadas (podés perder avisos de viajes)');
  }

  return {
    online,
    gpsEstado,
    notificacionesEstado,
    advertencias,
  };
}
