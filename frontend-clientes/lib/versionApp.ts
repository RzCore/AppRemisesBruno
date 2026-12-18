export type InfoVersionApp =
  | { tipo: 'app'; version: string; build: number | null }
  | { tipo: 'web' };

function getCapacitor(): any | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as any).Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
  return cap;
}

export async function obtenerVersionApp(): Promise<InfoVersionApp> {
  const cap = getCapacitor();
  if (!cap) return { tipo: 'web' };

  const plugin =
    cap.Plugins?.ClienteAppInfo ||
    (typeof cap.registerPlugin === 'function' ? cap.registerPlugin('ClienteAppInfo') : null);

  if (plugin && typeof plugin.infoApp === 'function') {
    try {
      const info = await plugin.infoApp();
      if (info?.version) {
        const build = Number(info.build);
        return {
          tipo: 'app',
          version: String(info.version),
          build: Number.isFinite(build) ? build : null,
        };
      }
    } catch {
      // Fallback si el plugin nativo no está disponible
    }
  }

  return { tipo: 'app', version: '1.0.0', build: 1 };
}
