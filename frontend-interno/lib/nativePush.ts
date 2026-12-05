import { pushService } from './api';

/**
 * Push nativo para la APK del chofer (Capacitor + Firebase Cloud Messaging).
 * El WebView de Android no soporta Web Push: dentro de la APK las alertas de viajes
 * llegan por FCM, usando el plugin @capacitor/push-notifications que trae la APK.
 * La web se carga desde el servidor, así que el plugin se usa por window.Capacitor.
 */

const TOKEN_STORAGE_KEY = 'chofer_fcm_token';

export type EstadoPermisoNativo = 'granted' | 'denied' | 'default';

function getCapacitor(): any | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as any).Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
  return cap;
}

/** true si la web corre dentro de la APK (Capacitor) */
export function isNativeApp(): boolean {
  return getCapacitor() !== null;
}

function getPlugin(): any | null {
  const cap = getCapacitor();
  if (!cap) return null;
  // Las APK viejas no traen el plugin: hay que actualizar la app
  if (typeof cap.isPluginAvailable === 'function' && !cap.isPluginAvailable('PushNotifications')) {
    return null;
  }
  return (
    cap.Plugins?.PushNotifications ||
    (typeof cap.registerPlugin === 'function' ? cap.registerPlugin('PushNotifications') : null)
  );
}

/** true si la APK instalada tiene push nativo (versión 1.0.3 en adelante) */
export function isNativePushAvailable(): boolean {
  return getPlugin() !== null;
}

function mapearPermiso(receive: string | undefined): EstadoPermisoNativo {
  if (receive === 'granted') return 'granted';
  if (receive === 'denied') return 'denied';
  return 'default';
}

export async function getNativePermissionState(): Promise<EstadoPermisoNativo | 'unsupported'> {
  const plugin = getPlugin();
  if (!plugin) return 'unsupported';
  try {
    const res = await plugin.checkPermissions();
    return mapearPermiso(res?.receive);
  } catch {
    return 'unsupported';
  }
}

let registroEnCurso: Promise<{ success: boolean; message?: string }> | null = null;

/**
 * Pide permiso, registra el teléfono en Firebase y guarda el token en el backend.
 */
export function registrarPushNativo(): Promise<{ success: boolean; message?: string }> {
  if (registroEnCurso) return registroEnCurso;
  registroEnCurso = registrar().finally(() => {
    registroEnCurso = null;
  });
  return registroEnCurso;
}

async function registrar(): Promise<{ success: boolean; message?: string }> {
  const plugin = getPlugin();
  if (!plugin) {
    return {
      success: false,
      message: 'Actualizá la app de choferes para recibir avisos de viajes.',
    };
  }

  try {
    let permiso = mapearPermiso((await plugin.checkPermissions())?.receive);
    if (permiso === 'default') {
      permiso = mapearPermiso((await plugin.requestPermissions())?.receive);
    }
    if (permiso !== 'granted') {
      return {
        success: false,
        message: 'Permiso de notificaciones denegado. Habilitalo en Ajustes > Apps > Remises Bruno Choferes.',
      };
    }

    // El token llega por el evento 'registration' después de llamar a register()
    const token = await new Promise<string>(async (resolve, reject) => {
      const handles: any[] = [];
      const limpiar = () => handles.forEach((h) => h?.remove?.());
      const timer = setTimeout(() => {
        limpiar();
        reject(new Error('Firebase no respondió al registrar el teléfono.'));
      }, 20000);
      try {
        handles.push(
          await plugin.addListener('registration', (t: { value: string }) => {
            clearTimeout(timer);
            limpiar();
            resolve(t.value);
          })
        );
        handles.push(
          await plugin.addListener('registrationError', (e: { error: string }) => {
            clearTimeout(timer);
            limpiar();
            reject(new Error(e?.error || 'Error registrando el teléfono en Firebase.'));
          })
        );
        await plugin.register();
      } catch (err) {
        clearTimeout(timer);
        limpiar();
        reject(err);
      }
    });

    const res = await pushService.registrarTokenFcm(token);
    if (!res.success) {
      return { success: false, message: res.message || 'No se pudo guardar el token en el servidor.' };
    }
    try {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } catch {}
    return { success: true, message: '¡Avisos de viajes activados!' };
  } catch (err: any) {
    console.warn('Push nativo no activado:', err);
    return { success: false, message: err?.message || 'No se pudieron activar los avisos.' };
  }
}

/** Al cerrar sesión: el teléfono deja de recibir avisos de este chofer */
export function olvidarPushNativo(): void {
  if (typeof window === 'undefined') return;
  try {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!token) return;
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    pushService.eliminarTokenFcm(token).catch(() => {});
  } catch {}
}
