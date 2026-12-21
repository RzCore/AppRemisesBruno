'use client';

/**
 * Normaliza un teléfono argentino para enlaces wa.me.
 */
export function buildWhatsAppUrl(telefono?: string | null, mensaje?: string): string | null {
  if (!telefono) return null;
  let digits = String(telefono).replace(/\D/g, '');
  if (digits.length < 6) return null;

  // Quitar 0 inicial si viene con formato local (ej: 011..., 02346...)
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

export interface SaludDispositivoCliente {
  online: boolean;
  gpsEstado: 'granted' | 'prompt' | 'denied' | 'unknown';
  notificacionesEstado: 'granted' | 'default' | 'denied' | 'unknown';
  advertencias: string[];
}

export async function verificarSaludDispositivoCliente(): Promise<SaludDispositivoCliente> {
  const advertencias: string[] = [];
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  if (!online) {
    advertencias.push('Sin conexión a internet');
  }

  let gpsEstado: SaludDispositivoCliente['gpsEstado'] = 'unknown';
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

  let notificacionesEstado: SaludDispositivoCliente['notificacionesEstado'] = 'unknown';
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
    advertencias.push('Las notificaciones están desactivadas (podés perder avisos cuando llega el auto)');
  }

  return {
    online,
    gpsEstado,
    notificacionesEstado,
    advertencias,
  };
}

export function solicitarPermisoGpsCliente(): Promise<'granted' | 'denied'> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      resolve('denied');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      () => resolve('granted'),
      () => resolve('denied'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });
}
