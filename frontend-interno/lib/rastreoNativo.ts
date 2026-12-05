import { getApiBaseUrl } from './api';

/**
 * Rastreo GPS nativo de la APK del chofer (plugin propio RastreoChofer, APK 1.0.4 en adelante).
 * El servicio de Android envía la ubicación directo al servidor, así que el chofer sigue
 * apareciendo en el mapa aunque cierre la app. Las APK anteriores no lo traen: ahí se sigue
 * usando el plugin BackgroundGeolocation, que se corta al cerrar la app.
 */

function getPlugin(): any | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as any).Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
  if (typeof cap.isPluginAvailable === 'function' && !cap.isPluginAvailable('RastreoChofer')) {
    return null;
  }
  return (
    cap.Plugins?.RastreoChofer ||
    (typeof cap.registerPlugin === 'function' ? cap.registerPlugin('RastreoChofer') : null)
  );
}

export function isRastreoNativoDisponible(): boolean {
  return getPlugin() !== null;
}

function leerSesion(): { accessToken: string | null; refreshToken: string | null } {
  try {
    return {
      accessToken:
        sessionStorage.getItem('interno_accessToken') || localStorage.getItem('interno_accessToken'),
      refreshToken:
        sessionStorage.getItem('interno_refreshToken') || localStorage.getItem('interno_refreshToken'),
    };
  } catch {
    return { accessToken: null, refreshToken: null };
  }
}

/** Arranca el rastreo (o actualiza la sesión si ya estaba corriendo) */
export async function iniciarRastreoNativo(): Promise<boolean> {
  const plugin = getPlugin();
  if (!plugin) return false;
  const { accessToken, refreshToken } = leerSesion();
  if (!accessToken) return false;
  try {
    await plugin.iniciar({
      apiUrl: getApiBaseUrl(),
      accessToken,
      refreshToken: refreshToken || '',
    });
    return true;
  } catch (err) {
    console.warn('No se pudo iniciar el rastreo nativo:', err);
    return false;
  }
}

export async function detenerRastreoNativo(): Promise<void> {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    await plugin.detener();
  } catch {}
}

/** Ubicaciones del servicio mientras la página está abierta. Devuelve la función para dejar de escuchar. */
export async function escucharUbicacionNativa(
  cb: (loc: { latitude: number; longitude: number; accuracy: number | null; speed: number | null }) => void
): Promise<() => void> {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.addListener !== 'function') return () => {};
  try {
    const handle = await plugin.addListener('ubicacion', cb);
    return () => {
      try {
        handle?.remove?.();
      } catch {}
    };
  } catch {
    return () => {};
  }
}
