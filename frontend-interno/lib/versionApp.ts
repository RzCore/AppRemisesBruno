/**
 * Versión de la APK del chofer que está instalada en el celular.
 *
 * Desde la APK 1.0.5 el plugin RastreoChofer expone infoApp(), que lee versionName/versionCode
 * de Android. Las APK anteriores no lo traen, así que la versión se deduce por los plugins
 * nativos que incluye cada una:
 *   - RastreoChofer          → 1.0.4
 *   - PushNotifications      → 1.0.3
 *   - ninguno de los dos     → 1.0.2 o anterior
 */

export type InfoVersionApp =
  | { tipo: 'apk'; version: string; build: number | null; exacta: boolean }
  | { tipo: 'web' };

function getCapacitor(): any | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as any).Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
  return cap;
}

function pluginDisponible(cap: any, nombre: string): boolean {
  return typeof cap.isPluginAvailable === 'function' && cap.isPluginAvailable(nombre);
}

export async function obtenerVersionApp(): Promise<InfoVersionApp> {
  const cap = getCapacitor();
  if (!cap) return { tipo: 'web' };

  if (pluginDisponible(cap, 'RastreoChofer')) {
    const plugin =
      cap.Plugins?.RastreoChofer ||
      (typeof cap.registerPlugin === 'function' ? cap.registerPlugin('RastreoChofer') : null);
    if (plugin && typeof plugin.infoApp === 'function') {
      try {
        const info = await plugin.infoApp();
        if (info?.version) {
          const build = Number(info.build);
          return {
            tipo: 'apk',
            version: String(info.version),
            build: Number.isFinite(build) ? build : null,
            exacta: true,
          };
        }
      } catch {
        // APK 1.0.4: el método no existe y la llamada se rechaza
      }
    }
    return { tipo: 'apk', version: '1.0.4', build: 5, exacta: true };
  }

  if (pluginDisponible(cap, 'PushNotifications')) {
    return { tipo: 'apk', version: '1.0.3', build: null, exacta: true };
  }

  return { tipo: 'apk', version: '1.0.2', build: null, exacta: false };
}
