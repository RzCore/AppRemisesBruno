export const TELEFONOS_FIJOS = [
  { display: '2346-427637', tel: '2346427637', label: 'Línea Fija 1' },
  { display: '2346-433000', tel: '2346433000', label: 'Línea Fija 2' },
];

export const MENSAJE_TELEFONOS_FALLBACK =
  'Hubo un inconveniente temporal en el sistema. Para no demorar tu viaje, comunicate a nuestros teléfonos fijos: 2346-427637 o 2346-433000.';

/**
 * WhatsApp de la central (solo dígitos, con código de país, ej: 5492346123456).
 * Se usa para que el pasajero pida ayuda si no puede recuperar su PIN.
 * Se puede cambiar con NEXT_PUBLIC_WHATSAPP_REMISERIA. Si queda vacío, se muestran los teléfonos fijos.
 */
export const WHATSAPP_REMISERIA = (process.env.NEXT_PUBLIC_WHATSAPP_REMISERIA || '5492346416730').replace(/\D/g, '');
