import webpush from 'web-push';
import { prisma } from '../lib/prisma';
import { esParBloqueado, obtenerBloqueosActivosRemiseria } from '../lib/blockingUtils';
import { fcmService } from './fcmService';

// Claves VAPID configuradas exclusivamente por variables de entorno (sin fallbacks hardcodeados)
export const VAPID_PUBLIC_KEY = (process.env.VAPID_PUBLIC_KEY || '').trim();
export const VAPID_PRIVATE_KEY = (process.env.VAPID_PRIVATE_KEY || '').trim();
export const VAPID_EMAIL = (
  process.env.VAPID_EMAIL || 'mailto:notificaciones@brunoremises.com.ar'
).trim();
export const isVapidConfigured = Boolean(
  VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_EMAIL
);

// Inicializar configuración de web-push solo si las claves VAPID están configuradas
if (isVapidConfigured) {
  try {
    webpush.setVapidDetails(VAPID_EMAIL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    console.log('🔔 Servicio Web Push VAPID inicializado correctamente.');
  } catch (err) {
    console.error('Error inicializando VAPID en web-push:', err);
  }
} else {
  console.warn(
    '⚠️ Web Push VAPID no configurado (faltan VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY). Las notificaciones push web permanecerán deshabilitadas.'
  );
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  url?: string;
  tag?: string;
  data?: Record<string, any>;
  vibrate?: number[];
  requireInteraction?: boolean;
}

export const pushNotificationService = {
  getPublicKey() {
    return VAPID_PUBLIC_KEY;
  },

  /**
   * Registra o actualiza una suscripción Push en la base de datos
   */
  async guardarSuscripcion(params: {
    endpoint: string;
    p256dh: string;
    auth: string;
    choferId?: string | null;
    userId?: string | null;
    userAgent?: string | null;
  }) {
    const { endpoint, p256dh, auth, choferId, userId, userAgent } = params;

    if (!endpoint || !p256dh || !auth) {
      throw new Error('Datos de suscripción incompletos');
    }

    const db = prisma as any;
    return await db.pushSubscription.upsert({
      where: { endpoint },
      update: {
        p256dh,
        auth,
        choferId: choferId || undefined,
        userId: userId || undefined,
        userAgent: userAgent || undefined,
        updatedAt: new Date(),
      },
      create: {
        endpoint,
        p256dh,
        auth,
        choferId: choferId || undefined,
        userId: userId || undefined,
        userAgent: userAgent || undefined,
      },
    });
  },

  /**
   * Elimina una suscripción Push por endpoint (ej. al cerrar sesión)
   */
  async eliminarSuscripcion(endpoint: string) {
    try {
      const db = prisma as any;
      await db.pushSubscription.deleteMany({
        where: { endpoint },
      });
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Envía notificación Push nativa a todas las suscripciones de un chofer
   */
  async enviarAChofer(choferId: string, payload: PushNotificationPayload): Promise<boolean> {
    if (!choferId) return false;

    // Push nativo a la APK (FCM) y push web a navegadores, en paralelo
    const [enviadosApk, enviadoWeb] = await Promise.all([
      fcmService
        .enviarAChofer(choferId, {
          title: payload.title,
          body: payload.body,
          url: payload.url || '/chofer/app',
          tag: payload.tag,
          data: payload.data,
        })
        .catch(() => 0),
      this.enviarWebPushAChofer(choferId, payload),
    ]);
    return enviadosApk > 0 || enviadoWeb;
  },

  /**
   * Envía Web Push (VAPID) a los navegadores donde el chofer activó las alertas
   */
  async enviarWebPushAChofer(choferId: string, payload: PushNotificationPayload): Promise<boolean> {
    if (!isVapidConfigured) {
      console.warn('⚠️ Push Web omitido en enviarAChofer: VAPID no configurado.');
      return false;
    }

    try {
      const db = prisma as any;
      const suscripciones = await db.pushSubscription.findMany({
        where: { choferId },
      });

      if (!suscripciones || suscripciones.length === 0) return false;

      const formattedPayload = JSON.stringify({
        title: payload.title,
        body: payload.body,
        icon: payload.icon || '/pwa-192x192.png',
        badge: payload.badge || '/pwa-192x192.png',
        url: payload.url || '/chofer/app',
        tag: payload.tag || 'alerta-chofer',
        vibrate: payload.vibrate || [300, 150, 300, 150, 400],
        requireInteraction: payload.requireInteraction !== undefined ? payload.requireInteraction : true,
        data: payload.data || {},
      });

      let enviados = 0;
      const envios = suscripciones.map(async (sub: any) => {
        const pushConfig = {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        };

        try {
          await webpush.sendNotification(pushConfig, formattedPayload);
          enviados += 1;
        } catch (error: any) {
          // 404/410: endpoint vencido o revocado. 403: creado con otra clave VAPID; el navegador
          // genera una nueva suscripción la próxima vez que el chofer abre la app.
          if (error.statusCode === 404 || error.statusCode === 410 || error.statusCode === 403) {
            console.warn(
              `Push web rechazado (${error.statusCode}) para chofer ${choferId}, se borra la suscripción ${sub.id}: ${String(error.body || '').slice(0, 200)}`
            );
            await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
          } else {
            console.warn(`Aviso enviando Push a Chofer (${sub.id}):`, error.message);
          }
        }
      });

      await Promise.allSettled(envios);
      return enviados > 0;
    } catch (err) {
      console.error(`Error en enviarAChofer (${choferId}):`, err);
      return false;
    }
  },

  /**
   * Envía notificación Push nativa a todas las suscripciones de un usuario (ej. Cliente)
   */
  async enviarAUsuario(userId: string, payload: PushNotificationPayload) {
    if (!userId) return;
    if (!isVapidConfigured) {
      console.warn('⚠️ Push Web omitido en enviarAUsuario: VAPID no configurado.');
      return;
    }

    try {
      const db = prisma as any;
      const suscripciones = await db.pushSubscription.findMany({
        where: { userId },
      });

      if (!suscripciones || suscripciones.length === 0) return;

      const formattedPayload = JSON.stringify({
        title: payload.title,
        body: payload.body,
        icon: payload.icon || '/pwa-192x192.png',
        badge: payload.badge || '/pwa-192x192.png',
        url: payload.url || '/cliente/app',
        tag: payload.tag || 'alerta-cliente',
        vibrate: payload.vibrate || [400, 200, 400, 200, 600],
        requireInteraction: payload.requireInteraction !== undefined ? payload.requireInteraction : true,
        data: payload.data || {},
      });

      const envios = suscripciones.map(async (sub: any) => {
        const pushConfig = {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        };

        try {
          await webpush.sendNotification(pushConfig, formattedPayload);
        } catch (error: any) {
          if (error.statusCode === 404 || error.statusCode === 410 || error.statusCode === 403) {
            await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
          } else {
            console.warn(`Aviso enviando Push a Usuario (${sub.id}):`, error.message);
          }
        }
      });

      await Promise.allSettled(envios);
    } catch (err) {
      console.error(`Error en enviarAUsuario (${userId}):`, err);
    }
  },

  /**
   * Envía notificación Push a un Cliente a través de su clienteId
   */
  async enviarACliente(clienteId: string, payload: PushNotificationPayload) {
    if (!clienteId) return;

    try {
      const cliente = await prisma.cliente.findUnique({
        where: { id: clienteId },
        select: { userId: true },
      });

      if (cliente?.userId) {
        await this.enviarAUsuario(cliente.userId, payload);
      }
    } catch (err) {
      console.error(`Error enviando push a cliente (${clienteId}):`, err);
    }
  },

  /**
   * Envía notificación Push a todos los choferes conectados/activos de una remisería
   */
  async enviarAChoferesDeRemiseria(
    remiseriaId: string,
    payload: PushNotificationPayload,
    excludeChoferId?: string,
    preferenciaSexoOFiltros?:
      | string
      | null
      | {
          preferenciaSexoChofer?: string | null;
          conMascota?: boolean;
          conSillaRuedas?: boolean;
          conBaul?: boolean;
          clienteId?: string | null;
          clienteTelefono?: string | null;
        }
  ) {
    try {
      const filtrosObj =
        typeof preferenciaSexoOFiltros === 'object' && preferenciaSexoOFiltros !== null
          ? preferenciaSexoOFiltros
          : { preferenciaSexoChofer: preferenciaSexoOFiltros };

      const prefSexo = (filtrosObj.preferenciaSexoChofer || 'INDISTINTO').toUpperCase();
      const filtroSexo =
        prefSexo === 'FEMENINO' || prefSexo === 'MASCULINO' ? { sexo: prefSexo } : {};

      const [choferes, bloqueos] = await Promise.all([
        prisma.chofer.findMany({
          where: {
            remiseriaId,
            isOnline: true,
            estado: 'ACTIVO',
            ...filtroSexo,
            ...(filtrosObj.conMascota ? { aceptaMascotas: true } : {}),
            ...(filtrosObj.conSillaRuedas ? { aceptaSillaRuedas: true } : {}),
            ...(filtrosObj.conBaul ? { aceptaBaul: true } : {}),
            ...(excludeChoferId ? { id: { not: excludeChoferId } } : {}),
          },
          select: { id: true },
        }),
        filtrosObj.clienteId || filtrosObj.clienteTelefono
          ? obtenerBloqueosActivosRemiseria(remiseriaId)
          : Promise.resolve([]),
      ]);

      const choferesElegibles =
        bloqueos.length > 0
          ? choferes.filter(
              (c) =>
                !esParBloqueado(
                  bloqueos,
                  c.id,
                  filtrosObj.clienteId,
                  filtrosObj.clienteTelefono
                )
            )
          : choferes;

      if (!choferesElegibles || choferesElegibles.length === 0) return;

      const envios = choferesElegibles.map((c) => this.enviarAChofer(c.id, payload));
      await Promise.allSettled(envios);
    } catch (err) {
      console.error('Error enviando push a flota de remisería:', err);
    }
  },
};
