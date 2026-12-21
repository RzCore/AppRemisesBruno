'use client';

import { subscribeToPushNotifications } from '@/lib/pushNotifications';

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
  esAppNativa: boolean;
}

function getClienteAppInfoPlugin(): any | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as any).Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
  return (
    cap.Plugins?.ClienteAppInfo ||
    (typeof cap.registerPlugin === 'function' ? cap.registerPlugin('ClienteAppInfo') : null)
  );
}

export async function verificarSaludDispositivoCliente(): Promise<SaludDispositivoCliente> {
  const advertencias: string[] = [];
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  if (!online) {
    advertencias.push('Sin conexión a internet');
  }

  const plugin = getClienteAppInfoPlugin();
  const esAppNativa = Boolean(plugin);

  let gpsEstado: SaludDispositivoCliente['gpsEstado'] = 'unknown';
  let notificacionesEstado: SaludDispositivoCliente['notificacionesEstado'] = 'unknown';

  if (plugin && typeof plugin.estadoPermisos === 'function') {
    try {
      const res = await plugin.estadoPermisos();
      if (res?.gps === 'granted' || res?.gps === 'prompt' || res?.gps === 'denied') {
        gpsEstado = res.gps;
      }
      if (
        res?.notificaciones === 'granted' ||
        res?.notificaciones === 'default' ||
        res?.notificaciones === 'denied'
      ) {
        notificacionesEstado = res.notificaciones;
      }
    } catch {
      // Fallback a APIs web
    }
  }

  if (gpsEstado === 'unknown' && typeof navigator !== 'undefined' && 'permissions' in navigator) {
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

  if (notificacionesEstado === 'unknown' && typeof window !== 'undefined') {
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
    esAppNativa,
  };
}

export async function solicitarPermisoGpsCliente(): Promise<'granted' | 'denied'> {
  const plugin = getClienteAppInfoPlugin();
  if (plugin && typeof plugin.solicitarPermisoUbicacion === 'function') {
    try {
      const res = await plugin.solicitarPermisoUbicacion();
      if (res?.gps === 'granted') return 'granted';
      return 'denied';
    } catch {
      // Continuar al fallback web
    }
  }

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

export async function solicitarPermisoNotificacionesCliente(): Promise<{
  success: boolean;
  message?: string;
}> {
  const plugin = getClienteAppInfoPlugin();
  if (plugin && typeof plugin.solicitarPermisoNotificaciones === 'function') {
    try {
      const res = await plugin.solicitarPermisoNotificaciones();
      if (res?.notificaciones === 'granted') {
        return { success: true };
      }
      return {
        success: false,
        message: 'Las notificaciones están bloqueadas. Podés habilitarlas en Ajustes del celular.',
      };
    } catch {
      return {
        success: false,
        message: 'No se pudo solicitar el permiso de notificaciones.',
      };
    }
  }

  return subscribeToPushNotifications();
}

export async function abrirAjustesAppCliente(): Promise<void> {
  const plugin = getClienteAppInfoPlugin();
  if (plugin && typeof plugin.abrirAjustesApp === 'function') {
    try {
      await plugin.abrirAjustesApp();
    } catch {
      // Ignorar
    }
  }
}
