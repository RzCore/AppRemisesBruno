/**
 * Detecta si el navegador corre en iPhone, iPad o iPod para adaptar
 * los textos e íconos de biometría WebAuthn a Face ID en lugar de huella.
 */
export function esDispositivoApple(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function getClienteBiometriaPlugin(): any | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as any).Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
  return (
    cap.Plugins?.ClienteBiometria ||
    (typeof cap.registerPlugin === 'function' ? cap.registerPlugin('ClienteBiometria') : null)
  );
}

export async function esBiometriaNativaDisponible(): Promise<boolean> {
  const plugin = getClienteBiometriaPlugin();
  if (!plugin || typeof plugin.disponible !== 'function') return false;
  try {
    const res = await plugin.disponible();
    return Boolean(res?.disponible);
  } catch {
    return false;
  }
}

export async function estadoBiometriaNativa(
  dni: string
): Promise<{ disponible: boolean; activa: boolean }> {
  const plugin = getClienteBiometriaPlugin();
  if (!plugin || typeof plugin.estado !== 'function') {
    return { disponible: false, activa: false };
  }
  try {
    const res = await plugin.estado({ dni });
    return {
      disponible: Boolean(res?.disponible),
      activa: Boolean(res?.activa),
    };
  } catch {
    return { disponible: false, activa: false };
  }
}

export async function activarBiometriaNativa(dni: string, pin: string): Promise<boolean> {
  const plugin = getClienteBiometriaPlugin();
  if (!plugin || typeof plugin.activar !== 'function') {
    throw new Error('Biometría nativa no disponible');
  }
  const res = await plugin.activar({ dni, pin });
  return Boolean(res?.ok);
}

export async function autenticarBiometriaNativa(
  dni: string
): Promise<{ dni: string; pin: string } | null> {
  const plugin = getClienteBiometriaPlugin();
  if (!plugin || typeof plugin.autenticar !== 'function') return null;
  const res = await plugin.autenticar({ dni });
  if (res?.ok && res?.pin) {
    return { dni: String(res.dni || dni), pin: String(res.pin) };
  }
  return null;
}

export async function quitarBiometriaNativa(dni: string): Promise<void> {
  const plugin = getClienteBiometriaPlugin();
  if (!plugin || typeof plugin.quitar !== 'function') return;
  try {
    await plugin.quitar({ dni });
  } catch {
    // Ignorar errores al limpiar credencial local
  }
}
