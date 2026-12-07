// Resumen mensual para facturarle a cada remisería: USD 150 fijos + 1% del valor de cada viaje finalizado.
import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';

export const ABONO_FIJO_USD = 150;
export const PORCENTAJE_POR_VIAJE = 1;

/** Inicio y fin del mes en hora de Argentina (UTC-3). mes = "AAAA-MM" */
export function rangoMesArgentina(mes: string): { desde: Date; hasta: Date } | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(mes || '');
  if (!m) return null;
  const anio = Number(m[1]);
  const nroMes = Number(m[2]);
  const desde = new Date(Date.UTC(anio, nroMes - 1, 1, 3, 0, 0));
  const hasta = new Date(Date.UTC(anio, nroMes, 1, 3, 0, 0));
  return { desde, hasta };
}

export const comisionDe = (total: number) => Math.round(total * PORCENTAJE_POR_VIAJE) / 100;

/** GET /api/admin/facturacion?mes=AAAA-MM */
export const getResumenFacturacion = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const ahoraAr = new Date(Date.now() - 3 * 3600_000);
    const mesPorDefecto = `${ahoraAr.getUTCFullYear()}-${String(ahoraAr.getUTCMonth() + 1).padStart(2, '0')}`;
    const mes = String(req.query.mes || mesPorDefecto);
    const rango = rangoMesArgentina(mes);
    if (!rango) return res.status(400).json({ success: false, error: 'Mes inválido (formato AAAA-MM)' });

    // Los cargos por cancelación o pasajero ausente generan un viaje "completado" para la comisión del chofer:
    // no son viajes finalizados, así que no llevan el 1%.
    const cargos = await prisma.deudaCancelacion.findMany({
      where: { viajeComisionId: { not: null } },
      select: { viajeComisionId: true },
    });
    const idsCargos = cargos.map((c) => c.viajeComisionId as string);

    const [remiserias, grupos] = await Promise.all([
      prisma.remiseria.findMany({ select: { id: true, nombreFantasia: true }, orderBy: { nombreFantasia: 'asc' } }),
      prisma.viaje.groupBy({
        by: ['remiseriaId'],
        where: {
          estado: 'COMPLETADO',
          fecha: { gte: rango.desde, lt: rango.hasta },
          ...(idsCargos.length > 0 ? { id: { notIn: idsCargos } } : {}),
        },
        _count: { _all: true },
        _sum: { precio: true },
      }),
    ]);

    const porRemiseria = new Map(grupos.map((g) => [g.remiseriaId, g]));
    const filas = remiserias.map((r) => {
      const g = porRemiseria.get(r.id);
      const totalViajes = Math.round(Number(g?._sum.precio ?? 0) * 100) / 100;
      return {
        remiseriaId: r.id,
        nombre: r.nombreFantasia,
        viajes: g?._count._all ?? 0,
        totalViajes,
        comision: comisionDe(totalViajes),
      };
    });

    return res.json({
      success: true,
      data: {
        mes,
        desde: rango.desde,
        hasta: rango.hasta,
        abonoFijoUsd: ABONO_FIJO_USD,
        porcentaje: PORCENTAJE_POR_VIAJE,
        remiserias: filas,
      },
    });
  } catch (error) {
    console.error('Error en getResumenFacturacion:', error);
    return res.status(500).json({ success: false, error: 'No se pudo armar el resumen' });
  }
};
