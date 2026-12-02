import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';

// Viajes que el chofer marcó como IMPAGOS (el pasajero no pagó).
// Mientras estén en estado IMPAGO no entran en ninguna liquidación: ni comisión para la agencia
// ni ganancia para el chofer. El dueño los resuelve:
//  - COBRADO_CHOFER:  el chofer cobró después en efectivo -> pasa a COMPLETADO (EFECTIVO) y se liquida normal.
//  - COBRADO_AGENCIA: la agencia cobró la deuda -> pasa a COMPLETADO (TRANSFERENCIA a CUENTA_AGENCIA):
//                     el chofer recibe su parte en la liquidación.
//  - PERDIDA:         no se cobró -> queda IMPAGO para siempre (no suma a nadie).

const RESOLUCIONES = ['COBRADO_CHOFER', 'COBRADO_AGENCIA', 'PERDIDA'] as const;
type Resolucion = (typeof RESOLUCIONES)[number];

async function getRemiseriaIdsPermitidas(req: AuthenticatedRequest): Promise<string[] | null> {
  if (req.user?.rol === 'ADMIN') return null; // sin restricción
  const duenio = await prisma.duenio.findFirst({
    where: { userId: req.user?.id },
    include: { remiserias: { select: { remiseriaId: true } } },
  });
  return duenio ? duenio.remiserias.map((r) => r.remiseriaId) : [];
}

export const viajeImpagoController = {
  async listar(req: AuthenticatedRequest, res: Response) {
    try {
      const remiseriaIds = await getRemiseriaIdsPermitidas(req);
      const filtro = typeof req.query.filtro === 'string' ? req.query.filtro : 'PENDIENTES';

      const where: any = { impagoResolucion: { not: null } };
      if (remiseriaIds) where.remiseriaId = { in: remiseriaIds };
      if (filtro === 'PENDIENTES') where.impagoResolucion = 'PENDIENTE';
      else if (filtro === 'RESUELTOS') where.impagoResolucion = { in: [...RESOLUCIONES] };

      const viajes = await prisma.viaje.findMany({
        where,
        orderBy: { impagoReportadoEn: 'desc' },
        take: 200,
        select: {
          id: true,
          fecha: true,
          origen: true,
          destino: true,
          precio: true,
          estado: true,
          clienteId: true,
          clienteNombre: true,
          clienteTelefono: true,
          distanciaKmConPasajero: true,
          liquidacionId: true,
          impagoMotivo: true,
          impagoObservaciones: true,
          impagoMonto: true,
          impagoReportadoEn: true,
          impagoResolucion: true,
          impagoResueltoEn: true,
          impagoNotaResolucion: true,
          cliente: { select: { id: true, nombre: true, apellido: true, telefono: true } },
          chofer: { select: { id: true, nombre: true, apellido: true, numeroChofer: true } },
          remiseria: { select: { id: true, nombreFantasia: true } },
        },
      });

      // Cuántos impagos acumula cada pasajero (para detectar reincidentes)
      const clienteIds = Array.from(new Set(viajes.map((v) => v.clienteId).filter(Boolean))) as string[];
      const telefonos = Array.from(
        new Set(viajes.filter((v) => !v.clienteId && v.clienteTelefono).map((v) => v.clienteTelefono as string))
      );
      const baseWhere: any = { impagoResolucion: { not: null } };
      if (remiseriaIds) baseWhere.remiseriaId = { in: remiseriaIds };
      const [porCliente, porTelefono] = await Promise.all([
        clienteIds.length
          ? prisma.viaje.groupBy({ by: ['clienteId'], where: { ...baseWhere, clienteId: { in: clienteIds } }, _count: { _all: true } })
          : Promise.resolve([] as any[]),
        telefonos.length
          ? prisma.viaje.groupBy({ by: ['clienteTelefono'], where: { ...baseWhere, clienteId: null, clienteTelefono: { in: telefonos } }, _count: { _all: true } })
          : Promise.resolve([] as any[]),
      ]);
      const mapCliente = new Map(porCliente.map((g: any) => [g.clienteId, g._count._all]));
      const mapTel = new Map(porTelefono.map((g: any) => [g.clienteTelefono, g._count._all]));

      // Cuántos impagos reportó cada chofer (total y últimos 30 días). Solo lo ve el dueño:
      // si siempre es el mismo chofer, puede ser una maña para no pagar comisión o salir #1.
      const hace30Dias = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const [choferTotal, chofer30d] = await Promise.all([
        prisma.viaje.groupBy({
          by: ['choferId'],
          where: { ...baseWhere, choferId: { not: null } },
          _count: { _all: true },
          _sum: { impagoMonto: true },
        }),
        prisma.viaje.groupBy({
          by: ['choferId'],
          where: { ...baseWhere, choferId: { not: null }, impagoReportadoEn: { gte: hace30Dias } },
          _count: { _all: true },
        }),
      ]);
      const map30d = new Map(chofer30d.map((g: any) => [g.choferId, g._count._all]));
      const choferIdsRanking = choferTotal.map((g: any) => g.choferId as string);
      const choferesInfo = choferIdsRanking.length
        ? await prisma.chofer.findMany({
            where: { id: { in: choferIdsRanking } },
            select: { id: true, nombre: true, apellido: true, numeroChofer: true },
          })
        : [];
      const infoMap = new Map(choferesInfo.map((ch) => [ch.id, ch]));
      const porChofer = choferTotal
        .map((g: any) => ({
          chofer: infoMap.get(g.choferId) || { id: g.choferId, nombre: 'Chofer', apellido: '', numeroChofer: '?' },
          total: g._count._all as number,
          ultimos30Dias: (map30d.get(g.choferId) as number) || 0,
          montoTotal: Number(g._sum?.impagoMonto || 0),
        }))
        .sort((a, b) => b.ultimos30Dias - a.ultimos30Dias || b.total - a.total);
      const mapChofer = new Map(porChofer.map((p) => [p.chofer.id, p]));

      const data = viajes.map((v) => ({
        ...v,
        precio: Number(v.precio),
        impagosDelPasajero: v.clienteId
          ? mapCliente.get(v.clienteId) || 1
          : v.clienteTelefono
          ? mapTel.get(v.clienteTelefono) || 1
          : 1,
        impagosDelChofer: v.chofer?.id ? mapChofer.get(v.chofer.id)?.total || 1 : 1,
        impagosDelChofer30d: v.chofer?.id ? mapChofer.get(v.chofer.id)?.ultimos30Dias || 0 : 0,
      }));

      const pendientes = data.filter((v) => v.impagoResolucion === 'PENDIENTE');
      res.json({
        success: true,
        data,
        resumen: {
          pendientes: pendientes.length,
          montoPendiente: pendientes.reduce((acc, v) => acc + Number(v.impagoMonto ?? v.precio ?? 0), 0),
        },
        porChofer,
      });
    } catch (error) {
      console.error('Error listando viajes impagos:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async resolver(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { resolucion, montoCobrado, nota } = req.body || {};

      if (!RESOLUCIONES.includes(resolucion)) {
        return res.status(400).json({ success: false, message: 'Resolución inválida' });
      }

      const viaje = await prisma.viaje.findUnique({ where: { id } });
      if (!viaje || !viaje.impagoResolucion) {
        return res.status(404).json({ success: false, message: 'Viaje impago no encontrado' });
      }
      const remiseriaIds = await getRemiseriaIdsPermitidas(req);
      if (remiseriaIds && !remiseriaIds.includes(viaje.remiseriaId)) {
        return res.status(403).json({ success: false, message: 'No tenés permisos sobre este viaje' });
      }
      if (viaje.liquidacionId) {
        return res.status(400).json({
          success: false,
          message: 'Este viaje ya fue incluido en una liquidación y no se puede modificar.',
        });
      }

      const r = resolucion as Resolucion;
      const montoOriginal = Number(viaje.impagoMonto ?? viaje.precio);
      const data: any = {
        impagoResolucion: r,
        impagoResueltoEn: new Date(),
        impagoResueltoPor: req.user?.id || null,
        impagoNotaResolucion: typeof nota === 'string' && nota.trim() ? nota.trim().slice(0, 500) : null,
      };

      if (r === 'PERDIDA') {
        data.estado = 'IMPAGO';
        data.precio = montoOriginal;
      } else {
        let monto = montoOriginal;
        if (montoCobrado !== undefined && montoCobrado !== null && montoCobrado !== '') {
          monto = Number(montoCobrado);
          if (!Number.isFinite(monto) || monto <= 0) {
            return res.status(400).json({ success: false, message: 'Monto cobrado inválido' });
          }
        }
        data.estado = 'COMPLETADO';
        data.precio = monto;
        if (r === 'COBRADO_CHOFER') {
          data.metodoPago = 'EFECTIVO';
          data.destinoTransferencia = null;
        } else {
          data.metodoPago = 'TRANSFERENCIA';
          data.destinoTransferencia = 'CUENTA_AGENCIA';
        }
      }

      const actualizado = await prisma.viaje.update({ where: { id }, data });

      res.json({
        success: true,
        data: { ...actualizado, precio: Number(actualizado.precio) },
        message:
          r === 'PERDIDA'
            ? 'Marcado como pérdida: no suma comisión ni ganancia.'
            : 'Marcado como cobrado: entra en la próxima liquidación del chofer.',
      });
    } catch (error) {
      console.error('Error resolviendo viaje impago:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },
};
