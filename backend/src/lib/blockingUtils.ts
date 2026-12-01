import { prisma } from './prisma';

export interface BloqueoRecord {
  id?: string;
  choferId: string;
  clienteId?: string | null;
  clienteTelefono?: string | null;
  bloqueadoPor?: string;
  motivo?: string | null;
  activo?: boolean;
}

/**
 * Normaliza un número de teléfono a solo dígitos para comparaciones de bloqueo.
 */
export function normalizarTelefonoBloqueo(tel?: string | null): string | null {
  if (!tel) return null;
  const digits = String(tel).replace(/\D/g, '');
  return digits.length >= 6 ? digits : null;
}

function extraerVariantesTelefonoBloqueo(digits: string): string[] {
  const variantes = new Set<string>([digits]);

  const sinInternacional: string[] = [digits];
  if (digits.startsWith('0054') && digits.length > 8) {
    sinInternacional.push(digits.slice(4));
  } else if (digits.startsWith('54') && digits.length > 8) {
    sinInternacional.push(digits.slice(2));
  }

  const baseSinPrefijos: string[] = [];
  for (const cand of sinInternacional) {
    baseSinPrefijos.push(cand);
    if (cand.startsWith('9') && cand.length >= 11) {
      baseSinPrefijos.push(cand.slice(1));
    }
  }

  for (const cand of baseSinPrefijos) {
    const sinCero = cand.replace(/^0+/, '');
    if (!sinCero) continue;
    variantes.add(sinCero);

    // Formato argentino con prefijo móvil 15 tras código de área de 2, 3 o 4 dígitos (total 12 dígitos sin 0)
    if (sinCero.length === 12) {
      for (const areaLen of [2, 3, 4]) {
        if (sinCero.slice(areaLen, areaLen + 2) === '15') {
          variantes.add(sinCero.slice(0, areaLen) + sinCero.slice(areaLen + 2));
        }
      }
    }
  }

  return Array.from(variantes);
}

/**
 * Compara dos teléfonos normalizados teniendo en cuenta prefijos argentinos
 * (+54, +54 9, 0<área>-15<número>, formato nacional 10 dígitos y locales).
 */
export function telefonosBloqueoCoinciden(telA?: string | null, telB?: string | null): boolean {
  const normA = normalizarTelefonoBloqueo(telA);
  const normB = normalizarTelefonoBloqueo(telB);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const varsA = extraerVariantesTelefonoBloqueo(normA);
  const varsB = extraerVariantesTelefonoBloqueo(normB);

  for (const a of varsA) {
    for (const b of varsB) {
      if (a === b) return true;
      if (a.length >= 8 && b.length >= 8 && Math.min(a.length, b.length) < 10) {
        if (a.slice(-8) === b.slice(-8)) return true;
      }
    }
  }
  return false;
}

/**
 * Evalúa si existe un bloqueo bidireccional activo entre un chofer y un pasajero
 * (ya sea que el bloqueo haya sido creado por el CLIENTE o por el CHOFER).
 */
export function esParBloqueado(
  bloqueos: BloqueoRecord[],
  choferId?: string | null,
  clienteId?: string | null,
  clienteTelefono?: string | null
): boolean {
  if (!choferId || !Array.isArray(bloqueos) || bloqueos.length === 0) {
    return false;
  }

  for (const b of bloqueos) {
    if (b.activo === false) continue;
    if (b.choferId !== choferId) continue;

    if (clienteId && b.clienteId && b.clienteId === clienteId) {
      return true;
    }

    if (clienteTelefono && b.clienteTelefono && telefonosBloqueoCoinciden(clienteTelefono, b.clienteTelefono)) {
      return true;
    }
  }

  return false;
}

/**
 * Devuelve el registro de bloqueo activo coincidente entre chofer y pasajero (si existe).
 */
export function encontrarBloqueoCoincidente(
  bloqueos: BloqueoRecord[],
  choferId?: string | null,
  clienteId?: string | null,
  clienteTelefono?: string | null
): BloqueoRecord | null {
  if (!choferId || !Array.isArray(bloqueos) || bloqueos.length === 0) {
    return null;
  }

  for (const b of bloqueos) {
    if (b.activo === false) continue;
    if (b.choferId !== choferId) continue;

    if (clienteId && b.clienteId && b.clienteId === clienteId) {
      return b;
    }

    if (clienteTelefono && b.clienteTelefono && telefonosBloqueoCoinciden(clienteTelefono, b.clienteTelefono)) {
      return b;
    }
  }

  return null;
}

/**
 * Consulta todos los bloqueos activos de una remisería para evaluación en memoria (despacho / push).
 */
export async function obtenerBloqueosActivosRemiseria(remiseriaId: string): Promise<BloqueoRecord[]> {
  if (!remiseriaId) return [];
  return prisma.bloqueoClienteChofer.findMany({
    where: {
      remiseriaId,
      activo: true,
    },
    select: {
      id: true,
      choferId: true,
      clienteId: true,
      clienteTelefono: true,
      bloqueadoPor: true,
      motivo: true,
      activo: true,
    },
  });
}

/**
 * Verifica contra la base de datos si existe un bloqueo mutuo activo para un par chofer-pasajero.
 */
export async function verificarBloqueoMutuoDb(params: {
  remiseriaId: string;
  choferId: string;
  clienteId?: string | null;
  clienteTelefono?: string | null;
}): Promise<BloqueoRecord | null> {
  const { remiseriaId, choferId, clienteId, clienteTelefono } = params;
  if (!remiseriaId || !choferId) return null;
  if (!clienteId && !normalizarTelefonoBloqueo(clienteTelefono)) return null;

  const bloqueosChofer = await prisma.bloqueoClienteChofer.findMany({
    where: {
      remiseriaId,
      choferId,
      activo: true,
    },
    select: {
      id: true,
      choferId: true,
      clienteId: true,
      clienteTelefono: true,
      bloqueadoPor: true,
      motivo: true,
      activo: true,
    },
  });

  return encontrarBloqueoCoincidente(bloqueosChofer, choferId, clienteId, clienteTelefono);
}
