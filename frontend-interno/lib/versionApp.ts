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

export interface EstadoActualizacionApk {
  hayActualizacion: boolean;
  versionActual: string | null;
  versionDisponible: string | null;
  urlDescarga: string | null;
  notas: string | null;
}

export function compararVersiones(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function verificarActualizacionApk(): Promise<EstadoActualizacionApk> {
  try {
    const actual = await obtenerVersionApp();
    if (actual.tipo !== 'apk') {
      return {
        hayActualizacion: false,
        versionActual: null,
        versionDisponible: null,
        urlDescarga: null,
        notas: null,
      };
    }

    const res = await fetch('/chofer-apk-version.json', { cache: 'no-store' });
    if (!res.ok) {
      return {
        hayActualizacion: false,
        versionActual: actual.version,
        versionDisponible: null,
        urlDescarga: null,
        notas: null,
      };
    }

    const data = await res.json();
    const versionDisponible = data?.version ? String(data.version) : null;
    const hayActualizacion = Boolean(
      versionDisponible && compararVersiones(versionDisponible, actual.version) > 0
    );

    return {
      hayActualizacion,
      versionActual: actual.version,
      versionDisponible,
      urlDescarga: data?.url ? String(data.url) : null,
      notas: data?.notas ? String(data.notas) : null,
    };
  } catch {
    return {
      hayActualizacion: false,
      versionActual: null,
      versionDisponible: null,
      urlDescarga: null,
      notas: null,
    };
  }
}
