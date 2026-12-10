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
