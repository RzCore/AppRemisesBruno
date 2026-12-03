import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';
import { resolveRemiseriaScope } from './coordinatorDashboardController';
import { limiteViajeVigente } from '../lib/viajesAsignados';

// ==============================================================================
// ORDEN MANUAL DE LA TABLA DE CHOFERES (cola FIFO de choferes libres)
// ==============================================================================
//
// El despacho ordena a los choferes libres por `paradaVirtualIngreso` (el más antiguo
// primero). Para que la central acomode la tabla a mano, se reescriben esas horas de
// ingreso con un segundo de diferencia entre cada chofer, en el orden elegido.
// Después la tabla sigue con sus reglas de siempre (quien termina un viaje o se
// conecta entra al final).

function estaEnPausa(observaciones?: string | null): boolean {
  if (!observaciones || !observaciones.startsWith('{')) return false;
  try {
    return Boolean(JSON.parse(observaciones).enPausa);
  } catch {
    return false;
  }
}

async function cargarTabla(remiseriaId: string) {
  const [choferes, viajesActivos] = await Promise.all([
    prisma.chofer.findMany({
      where: { remiseriaId, estado: 'ACTIVO', isOnline: true },
      select: {
        id: true,
        nombre: true,
        apellido: true,
        numeroChofer: true,
        enParadaVirtual: true,
        paradaVirtualIngreso: true,
        updatedAt: true,
        observaciones: true,
        vehiculo: { select: { patente: true } },
      },
    }),
    // Mismo criterio que usa el despacho para considerar a un chofer ocupado
    prisma.viaje.findMany({
      where: {
        remiseriaId,
        choferId: { not: null },
        OR: [{ estado: { in: ['EN_CAMINO', 'EN_CURSO'] } }, { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }],
      },
      select: { choferId: true },
    }),
  ]);

  const ocupados = new Set(viajesActivos.map((v) => v.choferId));
  const momento = (c: (typeof choferes)[number]) =>
    new Date(c.paradaVirtualIngreso ?? c.updatedAt).getTime();

  // Mismo orden que el despacho: primero los anotados en la parada, luego por hora de ingreso
  const ordenados = [...choferes].sort((a, b) => {
    if (a.enParadaVirtual !== b.enParadaVirtual) return a.enParadaVirtual ? -1 : 1;
    return momento(a) - momento(b);
  });

  return ordenados.map((c) => ({
    id: c.id,
    nombre: `${c.nombre} ${c.apellido}`.trim(),
    numeroChofer: c.numeroChofer,
    patente: c.vehiculo?.patente || null,
    ocupado: ocupados.has(c.id),
    enPausa: estaEnPausa(c.observaciones),
    ingreso: c.paradaVirtualIngreso,
  }));
}

export const tablaChoferesController = {
  /** GET /api/coordinator-dashboard/tabla-choferes */
  async obtener(req: AuthenticatedRequest, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });

      const tabla = await cargarTabla(scope.remiseriaId);
      return res.json({ success: true, data: tabla });
    } catch (error) {
      console.error('Error obteniendo tabla de choferes:', error);
      return res.status(500).json({ success: false, message: 'Error al obtener la tabla' });
    }
  },

  /** PUT /api/coordinator-dashboard/tabla-choferes/orden  { choferIds: string[] } */
  async guardarOrden(req: AuthenticatedRequest, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });

      const ids: string[] = Array.isArray(req.body?.choferIds)
        ? req.body.choferIds.map((x: unknown) => String(x))
        : [];
      if (!ids.length || new Set(ids).size !== ids.length) {
        return res.status(400).json({ success: false, message: 'Enviá la lista de choferes en el orden deseado' });
      }

      // Solo se ordenan choferes conectados y libres de esta remisería
      const tablaActual = await cargarTabla(scope.remiseriaId);
      const libres = new Map(tablaActual.filter((c) => !c.ocupado).map((c) => [c.id, c]));
      const aOrdenar = ids.filter((id) => libres.has(id));
      if (!aOrdenar.length) {
        return res.status(400).json({ success: false, message: 'Ninguno de esos choferes está conectado y libre' });
      }

      // Se ubican antes que cualquier chofer que ya esté en la parada (y que cualquiera que entre después)
      const anterior = await prisma.chofer.findFirst({
        where: { remiseriaId: scope.remiseriaId, enParadaVirtual: true, paradaVirtualIngreso: { not: null } },
        orderBy: { paradaVirtualIngreso: 'asc' },
        select: { paradaVirtualIngreso: true },
      });
      const masAntiguo = Math.min(Date.now(), anterior?.paradaVirtualIngreso?.getTime() ?? Date.now());
      const base = masAntiguo - (aOrdenar.length + 1) * 1000;

      await prisma.$transaction(
        aOrdenar.map((id, i) =>
          prisma.chofer.update({
            where: { id },
            data: { enParadaVirtual: true, paradaVirtualIngreso: new Date(base + i * 1000) },
          })
        )
      );

      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        aOrdenar.forEach((id) => invalidarChoferCache(id));
        getIO()?.to(scope.remiseriaId).emit('parada_virtual_actualizada', { accion: 'ORDEN_MANUAL' });
      } catch {}

      try {
        await prisma.appUsage.create({
          data: {
            userId: req.user?.id || '',
            userEmail: scope.userEmail,
            action: 'ORDEN_MANUAL_TABLA',
            details: JSON.stringify({ choferIds: aOrdenar }),
            ipAddress: req.ip,
            userAgent: req.get('User-Agent') || null,
          },
        });
      } catch {}

      const tabla = await cargarTabla(scope.remiseriaId);
      return res.json({
        success: true,
        message: `Tabla ordenada (${aOrdenar.length} choferes)`,
        data: tabla,
      });
    } catch (error) {
      console.error('Error guardando orden de la tabla:', error);
      return res.status(500).json({ success: false, message: 'Error al guardar el orden' });
    }
  },
};
