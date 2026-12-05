import { initializeApp, cert, getApps, App } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { prisma } from '../lib/prisma';

/**
 * Push nativo por Firebase Cloud Messaging para la APK del chofer (Capacitor).
 * El WebView de Android no soporta Web Push, así que la APK registra un token FCM
 * y el backend le envía por acá, además del push web a los navegadores.
 *
 * Credenciales: FIREBASE_SERVICE_ACCOUNT con el JSON de la cuenta de servicio
 * (tal cual o codificado en base64).
 */

// Canal de notificación creado por la APK (MainActivity): importancia alta, con sonido y vibración
export const CANAL_ANDROID_VIAJES = 'viajes';

function leerCuentaDeServicio(): Record<string, any> | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (!raw) return null;
  try {
    const texto = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const json = JSON.parse(texto);
    if (typeof json.private_key === 'string') {
      // Algunos paneles guardan los saltos de línea de la clave como "\n" literales
      json.private_key = json.private_key.replace(/\\n/g, '\n');
    }
    return json;
  } catch (err) {
    console.error('⚠️ FIREBASE_SERVICE_ACCOUNT inválido (no es JSON ni base64 de JSON):', err);
    return null;
  }
}

let app: App | null = null;
const cuenta = leerCuentaDeServicio();
if (cuenta) {
  try {
    app = getApps()[0] || initializeApp({ credential: cert(cuenta as any) });
    console.log(`🔔 Firebase Cloud Messaging inicializado (proyecto ${cuenta.project_id}).`);
  } catch (err) {
    console.error('Error inicializando Firebase Admin:', err);
  }
} else {
  console.warn(
    '⚠️ FIREBASE_SERVICE_ACCOUNT no configurado: la APK del chofer no recibirá notificaciones push.'
  );
}

export const isFcmConfigured = () => app !== null;

// Errores de FCM que indican que el token ya no sirve (app desinstalada, datos borrados, etc.)
const TOKEN_INVALIDO = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

export interface FcmPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  data?: Record<string, any>;
}

export const fcmService = {
  async guardarToken(params: {
    token: string;
    choferId?: string | null;
    userId?: string | null;
    plataforma?: string | null;
  }) {
    const { token, choferId, userId } = params;
    const plataforma = params.plataforma || 'android';
    return prisma.fcmToken.upsert({
      where: { token },
      // Si el teléfono cambia de usuario, el token pasa al nuevo
      update: { choferId: choferId || null, userId: userId || null, plataforma },
      create: { token, choferId: choferId || null, userId: userId || null, plataforma },
    });
  },

  async eliminarToken(token: string) {
    await prisma.fcmToken.deleteMany({ where: { token } });
  },

  /** Envía a todos los teléfonos (APK) de un chofer. Devuelve cuántos aceptó FCM. */
  async enviarAChofer(choferId: string, payload: FcmPayload): Promise<number> {
    if (!app || !choferId) return 0;

    const registros = await prisma.fcmToken.findMany({
      where: { choferId },
      select: { id: true, token: true },
    });
    if (registros.length === 0) return 0;

    // FCM exige que todos los valores de data sean strings
    const data: Record<string, string> = { url: payload.url || '/chofer/app' };
    for (const [k, v] of Object.entries(payload.data || {})) {
      if (v !== undefined && v !== null) data[k] = typeof v === 'string' ? v : JSON.stringify(v);
    }

    try {
      const res = await getMessaging(app).sendEachForMulticast({
        tokens: registros.map((r) => r.token),
        notification: { title: payload.title, body: payload.body },
        data,
        android: {
          priority: 'high',
          ttl: 5 * 60 * 1000, // un aviso de viaje viejo ya no sirve
          notification: {
            channelId: CANAL_ANDROID_VIAJES,
            sound: 'default',
            defaultVibrateTimings: true,
            visibility: 'public',
            ...(payload.tag ? { tag: payload.tag } : {}),
          },
        },
      });

      const invalidos: string[] = [];
      res.responses.forEach((r, i) => {
        if (r.success) return;
        const code = r.error?.code || '';
        if (TOKEN_INVALIDO.has(code)) {
          invalidos.push(registros[i].id);
        } else {
          console.warn(`Aviso enviando FCM a chofer ${choferId}: ${code} ${r.error?.message || ''}`);
        }
      });
      if (invalidos.length > 0) {
        console.warn(`FCM: ${invalidos.length} token(s) vencido(s) del chofer ${choferId}, se borran.`);
        await prisma.fcmToken.deleteMany({ where: { id: { in: invalidos } } }).catch(() => {});
      }
      return res.successCount;
    } catch (err) {
      console.error(`Error enviando FCM a chofer ${choferId}:`, err);
      return 0;
    }
  },
};
