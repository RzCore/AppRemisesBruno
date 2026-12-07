import { prisma } from '../lib/prisma';

/**
 * Extrae los últimos 8 dígitos de un teléfono para emparejar formatos
 * distintos (ej: "5492346123456", "2346-123456", "02346 15 123456").
 */
export function normalizarTelefonoSufijo(tel?: string | null): string | null {
  if (!tel) return null;
  const digits = String(tel).replace(/\D/g, '');
  if (digits.length < 7) return null;
  return digits.slice(-8);
}

export async function registrarDeudaCancelacion(params: {
  remiseriaId: string;
  clienteId?: string | null;
  clienteTelefono?: string | null;
  clienteNombre?: string | null;
  viajeOrigenId: string;
  choferAcreedorId?: string | null;
  monto?: number | null;
  motivo: 'CANCELACION_MENOS_10_CUADRAS' | 'PASAJERO_AUSENTE';
  observaciones?: string | null;
}) {
  const {
    remiseriaId,
    clienteId,
    clienteTelefono,
    clienteNombre,
    viajeOrigenId,
    choferAcreedorId,
    monto,
    motivo,
    observaciones,
  } = params;

  if (!choferAcreedorId || !monto || monto <= 0) {
    return null;
  }

  // Si no hay ni clienteId ni teléfono válido, no podremos identificarlo en su próximo viaje
  const telLimpio = clienteTelefono ? String(clienteTelefono).replace(/\D/g, '') : null;
  if (!clienteId && (!telLimpio || telLimpio.length < 7)) {
    return null;
  }

  try {
    return await prisma.deudaCancelacion.upsert({
      where: { viajeOrigenId },
      update: {
        monto,
        motivo,
        observaciones: observaciones || undefined,
      },
      create: {
        remiseriaId,
        clienteId: clienteId || null,
        clienteTelefono: telLimpio || null,
        clienteNombre: clienteNombre || null,
        viajeOrigenId,
        choferAcreedorId,
        monto,
        motivo,
        estado: 'PENDIENTE',
        observaciones: observaciones || null,
      },
      include: {
        choferAcreedor: {
          select: {
            id: true,
            numeroChofer: true,
            nombre: true,
            apellido: true,
          },
        },
      },
    });
  } catch (err) {
    console.error('Error registrando deuda de cancelación:', err);
    return null;
  }
}

export async function obtenerDeudasPendientesPasajero(params: {
  remiseriaId: string;
  clienteId?: string | null;
  clienteTelefono?: string | null;
}) {
  const { remiseriaId, clienteId, clienteTelefono } = params;
  const sufijo = normalizarTelefonoSufijo(clienteTelefono);

  if (!clienteId && !sufijo) {
    return [];
  }

  const orConditions: any[] = [];
  if (clienteId) {
    orConditions.push({ clienteId });
  }
  if (sufijo) {
    orConditions.push({ clienteTelefono: { endsWith: sufijo } });
  }

  try {
    return await prisma.deudaCancelacion.findMany({
      where: {
        remiseriaId,
        estado: 'PENDIENTE',
        OR: orConditions,
      },
      include: {
        choferAcreedor: {
          select: {
            id: true,
            numeroChofer: true,
            nombre: true,
            apellido: true,
          },
        },
        viajeOrigen: {
          select: {
            id: true,
            origen: true,
            destino: true,
            fecha: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  } catch (err) {
    console.warn('Error consultando deudas pendientes del pasajero:', err);
    return [];
  }
}

const SELECT_CHOFER_DEUDA = {
  id: true,
  numeroChofer: true,
  nombre: true,
  apellido: true,
} as const;

export class DeudaCancelacionError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/**
 * Un chofer cobra la deuda en un viaje posterior.
 * Si la cobra el mismo chofer X, queda ENTREGADA; si la cobra otro (Y), queda COBRADA
 * hasta que X confirme que Y le entregó la plata.
 */
export async function marcarDeudaCancelacionCobrada(params: {
  deudaId: string;
  choferCobradorId: string;
  viajeCobroId?: string | null;
  observaciones?: string | null;
}) {
  const { deudaId, choferCobradorId, viajeCobroId, observaciones } = params;

  const [deuda, cobrador] = await Promise.all([
    prisma.deudaCancelacion.findUnique({
      where: { id: deudaId },
      select: { id: true, estado: true, remiseriaId: true, choferAcreedorId: true },
    }),
    prisma.chofer.findUnique({ where: { id: choferCobradorId }, select: { remiseriaId: true } }),
  ]);

  if (!deuda || !cobrador || deuda.remiseriaId !== cobrador.remiseriaId) {
    throw new DeudaCancelacionError(404, 'No se encontró el pago pendiente');
  }
  if (deuda.estado !== 'PENDIENTE') {
    throw new DeudaCancelacionError(409, 'Este pago pendiente ya fue cobrado');
  }

  const esPropia = deuda.choferAcreedorId === choferCobradorId;
  const ahora = new Date();

  // updateMany con estado PENDIENTE: si dos choferes la marcan a la vez, solo uno la cobra
  const { count } = await prisma.deudaCancelacion.updateMany({
    where: { id: deudaId, estado: 'PENDIENTE' },
    data: {
      estado: esPropia ? 'ENTREGADA' : 'COBRADA',
      choferCobradorId,
      viajeCobroId: viajeCobroId || null,
      fechaCobro: ahora,
      entregadaEn: esPropia ? ahora : null,
      ...(observaciones ? { observaciones } : {}),
    },
  });
  if (count === 0) {
    throw new DeudaCancelacionError(409, 'Este pago pendiente ya fue cobrado');
  }

  // Lo cobró el mismo chofer X: ya tiene la plata, entra en su liquidación
  if (esPropia) await generarViajeComisionDeuda(deudaId);

  return await prisma.deudaCancelacion.findUniqueOrThrow({
    where: { id: deudaId },
    include: {
      choferAcreedor: { select: SELECT_CHOFER_DEUDA },
      choferCobrador: { select: SELECT_CHOFER_DEUDA },
      viajeOrigen: { select: { fecha: true, origen: true } },
    },
  });
}

/**
 * Cuando la plata del cargo llega al chofer X (la cobró él o confirmó que se la entregaron),
 * se genera un viaje COMPLETADO en EFECTIVO a su nombre por el monto. Así entra en su próxima
 * liquidación (aunque hayan pasado días) y paga la comisión como cualquier viaje corto.
 * Idempotente: si ya tiene viaje generado, no crea otro.
 */
export async function generarViajeComisionDeuda(deudaId: string) {
  return await prisma.$transaction(async (tx) => {
    const deuda = await tx.deudaCancelacion.findUnique({
      where: { id: deudaId },
      include: {
        viajeOrigen: { select: { origen: true, destino: true, vehiculoId: true, fecha: true } },
      },
    });
    if (!deuda || deuda.estado !== 'ENTREGADA' || deuda.viajeComisionId) return null;

    const motivo = deuda.motivo === 'PASAJERO_AUSENTE' ? 'pasajero ausente' : 'cancelación con el móvil cerca';
    const fechaOrigen = deuda.viajeOrigen?.fecha
      ? new Date(deuda.viajeOrigen.fecha).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })
      : '';

    const viaje = await tx.viaje.create({
      data: {
        remiseriaId: deuda.remiseriaId,
        choferId: deuda.choferAcreedorId,
        vehiculoId: deuda.viajeOrigen?.vehiculoId || null,
        origen: `Cargo por ${motivo}`,
        destino: deuda.viajeOrigen?.origen || deuda.viajeOrigen?.destino || '-',
        precio: deuda.monto,
        fecha: deuda.entregadaEn || new Date(),
        estado: 'COMPLETADO',
        metodoPago: 'EFECTIVO',
        clienteNombre: deuda.clienteNombre,
        clienteTelefono: deuda.clienteTelefono,
        asignadoPorRol: 'SISTEMA',
        distanciaKmConPasajero: 0,
        distanciaKmSinPasajero: 0,
        observaciones: `Cargo por ${motivo}${fechaOrigen ? ` del ${fechaOrigen}` : ''}, cobrado al pasajero. Generado automáticamente para liquidar la comisión.`,
      },
      select: { id: true },
    });

    await tx.deudaCancelacion.update({ where: { id: deudaId }, data: { viajeComisionId: viaje.id } });
    return viaje;
  });
}

/**
 * Deudas cobradas por un chofer para otro que todavía no se confirmaron como entregadas:
 * - aRecibir: otro chofer cobró plata que es mía
 * - aEntregar: yo cobré plata de otro chofer y tengo que dársela
 */
export async function listarEntregasPendientesChofer(choferId: string) {
  const include = {
    choferAcreedor: { select: SELECT_CHOFER_DEUDA },
    choferCobrador: { select: SELECT_CHOFER_DEUDA },
    viajeOrigen: { select: { fecha: true, origen: true } },
  } as const;

  const [aRecibir, aEntregar] = await Promise.all([
    prisma.deudaCancelacion.findMany({
      where: {
        choferAcreedorId: choferId,
        estado: 'COBRADA',
        OR: [{ choferCobradorId: null }, { choferCobradorId: { not: choferId } }],
      },
      include,
      orderBy: { fechaCobro: 'asc' },
    }),
    prisma.deudaCancelacion.findMany({
      where: { choferCobradorId: choferId, estado: 'COBRADA', NOT: { choferAcreedorId: choferId } },
      include,
      orderBy: { fechaCobro: 'asc' },
    }),
  ]);

  return { aRecibir, aEntregar };
}

/** El chofer X (dueño de la plata) confirma que el chofer Y se la entregó. */
export async function confirmarEntregaDeuda(params: { deudaId: string; choferAcreedorId: string }) {
  const { deudaId, choferAcreedorId } = params;

  const deuda = await prisma.deudaCancelacion.findUnique({
    where: { id: deudaId },
    select: { id: true, estado: true, choferAcreedorId: true },
  });
  if (!deuda || deuda.choferAcreedorId !== choferAcreedorId) {
    throw new DeudaCancelacionError(404, 'No se encontró el cobro a tu favor');
  }
  if (deuda.estado === 'ENTREGADA') {
    throw new DeudaCancelacionError(409, 'Ya habías confirmado que te lo entregaron');
  }
  if (deuda.estado !== 'COBRADA') {
    throw new DeudaCancelacionError(409, 'Este pago todavía no fue cobrado');
  }

  // Solo si sigue COBRADA: un doble toque no genera dos viajes de comisión
  const { count } = await prisma.deudaCancelacion.updateMany({
    where: { id: deudaId, estado: 'COBRADA' },
    data: { estado: 'ENTREGADA', entregadaEn: new Date() },
  });
  if (count === 0) {
    throw new DeudaCancelacionError(409, 'Ya habías confirmado que te lo entregaron');
  }

  // X ya tiene la plata: entra en su liquidación y paga la comisión
  await generarViajeComisionDeuda(deudaId);

  return await prisma.deudaCancelacion.findUniqueOrThrow({
    where: { id: deudaId },
    include: {
      choferAcreedor: { select: SELECT_CHOFER_DEUDA },
      choferCobrador: { select: SELECT_CHOFER_DEUDA },
    },
  });
}

/** El pasajero pagó en la agencia: la central la marca cobrada y la agencia le entrega la plata al chofer X. */
export async function marcarDeudaCobradaEnAgencia(params: {
  deudaId: string;
  userId: string;
  remiseriaIds: string[] | null; // null = sin restricción (admin)
}) {
  const { deudaId, userId, remiseriaIds } = params;

  const deuda = await prisma.deudaCancelacion.findUnique({
    where: { id: deudaId },
    select: { id: true, estado: true, remiseriaId: true },
  });
  if (!deuda || (remiseriaIds && !remiseriaIds.includes(deuda.remiseriaId))) {
    throw new DeudaCancelacionError(404, 'No se encontró el cargo pendiente');
  }

  const { count } = await prisma.deudaCancelacion.updateMany({
    where: { id: deudaId, estado: 'PENDIENTE' },
    data: {
      estado: 'COBRADA',
      cobradaEnAgencia: true,
      cobradaPorUserId: userId,
      choferCobradorId: null,
      fechaCobro: new Date(),
    },
  });
  if (count === 0) {
    throw new DeudaCancelacionError(409, 'Este cargo ya fue cobrado');
  }

  return await prisma.deudaCancelacion.findUniqueOrThrow({
    where: { id: deudaId },
    include: {
      choferAcreedor: { select: SELECT_CHOFER_DEUDA },
      viajeOrigen: { select: { fecha: true, origen: true } },
    },
  });
}

/** Solo el dueño: anula un cargo que el pasajero todavía no pagó (queda CONDONADA y nadie lo cobra). */
export async function anularDeuda(params: {
  deudaId: string;
  userId: string;
  remiseriaIds: string[] | null;
  motivo: string;
}) {
  const { deudaId, userId, remiseriaIds } = params;
  const motivo = params.motivo.trim().slice(0, 300);
  if (motivo.length < 3) {
    throw new DeudaCancelacionError(400, 'Escribí el motivo de la anulación');
  }

  const deuda = await prisma.deudaCancelacion.findUnique({
    where: { id: deudaId },
    select: { id: true, remiseriaId: true },
  });
  if (!deuda || (remiseriaIds && !remiseriaIds.includes(deuda.remiseriaId))) {
    throw new DeudaCancelacionError(404, 'No se encontró el cargo pendiente');
  }

  const { count } = await prisma.deudaCancelacion.updateMany({
    where: { id: deudaId, estado: 'PENDIENTE' },
    data: { estado: 'CONDONADA', anuladaEn: new Date(), anuladaPorUserId: userId, motivoAnulacion: motivo },
  });
  if (count === 0) {
    throw new DeudaCancelacionError(409, 'Solo se puede anular un cargo que todavía no se cobró');
  }

  return await prisma.deudaCancelacion.findUniqueOrThrow({
    where: { id: deudaId },
    include: { choferAcreedor: { select: SELECT_CHOFER_DEUDA } },
  });
}

/** Cargos de pasajeros para la central: pendientes, o cobrados que el chofer X todavía no confirmó. */
export async function listarDeudasCentral(params: {
  remiseriaIds: string[] | null;
  estado: 'PENDIENTE' | 'COBRADA';
  busqueda?: string;
}) {
  const { remiseriaIds, estado, busqueda } = params;
  const where: any = { estado };
  if (remiseriaIds) where.remiseriaId = { in: remiseriaIds };

  const q = (busqueda || '').trim();
  if (q) {
    const digitos = q.replace(/\D/g, '');
    const or: any[] = [
      { clienteNombre: { contains: q, mode: 'insensitive' } },
      { cliente: { nombre: { contains: q, mode: 'insensitive' } } },
      { cliente: { apellido: { contains: q, mode: 'insensitive' } } },
    ];
    if (digitos.length >= 4) {
      or.push({ clienteTelefono: { contains: digitos } });
      or.push({ cliente: { telefono: { contains: digitos } } });
      or.push({ cliente: { dni: { contains: digitos } } });
    }
    where.OR = or;
  }

  return await prisma.deudaCancelacion.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      cliente: { select: { nombre: true, apellido: true, telefono: true, dni: true } },
      choferAcreedor: { select: SELECT_CHOFER_DEUDA },
      choferCobrador: { select: SELECT_CHOFER_DEUDA },
      viajeOrigen: { select: { fecha: true, origen: true } },
    },
  });
}
