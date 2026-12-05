import { pushNotificationService } from './pushNotificationService';
import { whatsappService } from './whatsappService';
import { esEmailRealChofer, sendViajeAsignadoEmail } from '../lib/mailer';

export interface DriverAssignmentNotifResult {
  isOnline: boolean;
  canales: {
    push: boolean;
    whatsapp: boolean;
    email: boolean;
  };
}

export function construirMensajesAsignacion(params: {
  asignadoPorRol?: string | null;
  choferNombre: string;
  pasajeroNombre?: string | null;
  pasajeroTelefono?: string | null;
  origen: string;
  destino: string;
  precio?: number | null;
  fecha?: Date | string | null;
  esArt?: boolean;
  horaSalidaChofer?: string | null;
  horaTurno?: string | null;
}) {
  const rolNorm = String(params.asignadoPorRol || 'COORDINADOR').toUpperCase();
  const esDuenio = rolNorm === 'DUENIO';
  const etiquetaOrigen = esDuenio ? 'asignado por el dueño' : 'asignado por la coordinación';
  const pushTitle = esDuenio
    ? '🚖 ¡Viaje asignado por el Dueño!'
    : '🚕 ¡Viaje asignado por la Coordinación!';

  const pasajero = params.pasajeroNombre || 'Pasajero';
  const telStr = params.pasajeroTelefono ? ` (${params.pasajeroTelefono})` : '';
  const precioStr =
    typeof params.precio === 'number' && params.precio > 0
      ? `$${Number(params.precio).toLocaleString('es-AR')}`
      : null;

  // Sin recorrido, precio ni datos del pasajero: los ve en la app, recién al aceptar
  const pushBody = `${params.esArt ? 'Viaje ART. ' : ''}Abrí la app para verlo y responder.`;

  const fechaStr = params.fecha
    ? new Date(params.fecha).toLocaleString('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const whatsappTexto =
    `🚖 *Nuevo viaje ${etiquetaOrigen}*${params.esArt ? ' *(ART)*' : ''}\n` +
    `━━━━━━━━━━━━━━━━━━━\n` +
    `👤 *Chofer:* ${params.choferNombre}\n` +
    `🙋 *Pasajero:* ${pasajero}${telStr}\n` +
    `🟢 *Origen:* ${params.origen}\n` +
    `🔴 *Destino:* ${params.destino}\n` +
    (fechaStr ? `🗓️ *Fecha/Hora:* ${fechaStr} hs\n` : '') +
    (params.horaSalidaChofer
      ? `⏰ *Salida:* ${params.horaSalidaChofer} hs${params.horaTurno ? ` · Turno ${params.horaTurno} hs` : ''}\n`
      : '') +
    (precioStr ? `💵 *Tarifa:* ${precioStr}\n` : '') +
    `━━━━━━━━━━━━━━━━━━━\n` +
    `Ingresá a la *App de Choferes* para ver el detalle y gestionar el viaje.`;

  return {
    esDuenio,
    etiquetaOrigen,
    pushTitle,
    pushBody,
    whatsappTexto,
  };
}

export async function enviarAvisoViajeAsignadoOffline(params: {
  chofer: {
    id: string;
    nombre: string;
    apellido?: string | null;
    telefono?: string | null;
    email?: string | null;
    isOnline?: boolean | null;
  };
  viaje: {
    id: string;
    origen: string;
    destino: string;
    clienteNombre?: string | null;
    clienteTelefono?: string | null;
    precio?: any;
    fecha?: Date | string | null;
    artEmpresaId?: string | null;
    horaSalidaChofer?: string | null;
    horaTurno?: string | null;
    observaciones?: string | null;
  };
  asignadoPorRol?: string | null;
}): Promise<DriverAssignmentNotifResult> {
  const { chofer, viaje, asignadoPorRol } = params;
  const isOnline = Boolean(chofer.isOnline);
  const rolNorm = String(asignadoPorRol || 'COORDINADOR').toUpperCase();
  const esDuenio = rolNorm === 'DUENIO';
  const choferNombre = `${chofer.nombre || ''} ${chofer.apellido || ''}`.trim() || 'Chofer';
  const precioNum = viaje.precio !== undefined && viaje.precio !== null ? Number(viaje.precio) : null;

  const mensajes = construirMensajesAsignacion({
    asignadoPorRol: rolNorm,
    choferNombre,
    pasajeroNombre: viaje.clienteNombre,
    pasajeroTelefono: viaje.clienteTelefono,
    origen: viaje.origen,
    destino: viaje.destino,
    precio: precioNum,
    fecha: viaje.fecha,
    esArt: Boolean(viaje.artEmpresaId),
    horaSalidaChofer: viaje.horaSalidaChofer,
    horaTurno: viaje.horaTurno,
  });

  const canales = {
    push: false,
    whatsapp: false,
    email: false,
  };

  // Push siempre para viaje asignado (especialmente útil si app está cerrada o en segundo plano)
  const pushPromise = pushNotificationService
    .enviarAChofer(chofer.id, {
      title: mensajes.pushTitle,
      body: mensajes.pushBody,
      url: '/chofer/app',
      tag: `viaje-asignado-${viaje.id}`,
      data: {
        viajeId: viaje.id,
        asignadoPorRol: rolNorm,
      },
    })
    .then((ok) => {
      canales.push = Boolean(ok);
    })
    .catch(() => {});

  // Si fue asignado por el Dueño O el chofer está desconectado, notificar además por WhatsApp y Email
  const enviarCanalesExternos = esDuenio || !isOnline;

  let waPromise: Promise<void> = Promise.resolve();
  if (enviarCanalesExternos && chofer.telefono) {
    const cleanDigits = String(chofer.telefono).replace(/\D/g, '');
    if (cleanDigits.length >= 8) {
      waPromise = whatsappService
        .enviarTexto(chofer.telefono, mensajes.whatsappTexto)
        .then((res) => {
          canales.whatsapp = Boolean(res?.success);
        })
        .catch(() => {});
    }
  }

  let emailPromise: Promise<void> = Promise.resolve();
  if (enviarCanalesExternos && chofer.email && esEmailRealChofer(chofer.email)) {
    emailPromise = sendViajeAsignadoEmail(chofer.email, {
      choferNombre,
      asignadoPorRol: rolNorm,
      origen: viaje.origen,
      destino: viaje.destino,
      clienteNombre: viaje.clienteNombre,
      clienteTelefono: viaje.clienteTelefono,
      fecha: viaje.fecha,
      precio: precioNum,
      esArt: Boolean(viaje.artEmpresaId),
      horaSalidaChofer: viaje.horaSalidaChofer,
      horaTurno: viaje.horaTurno,
      observaciones: viaje.observaciones,
    })
      .then((ok) => {
        canales.email = Boolean(ok);
      })
      .catch(() => {});
  }

  await Promise.allSettled([pushPromise, waPromise, emailPromise]);

  return {
    isOnline,
    canales,
  };
}
