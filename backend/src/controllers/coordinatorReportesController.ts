import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';
import { getCoordinadorByUserId } from '../lib/coordinadorLookupCache';
import { resolveRemiseriaScope } from '../lib/remiseriaScope';

export const coordinatorReportesController = {
  async getAuditoriaCancelaciones(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      let remiseriaIdScope: string | null = coordinador?.remiseriaId || null;
      if (!remiseriaIdScope && req.user?.rol === 'DUENIO') {
        const duenio = await prisma.duenio.findUnique({
          where: { userId: coordinadorId },
          include: { remiserias: { select: { remiseriaId: true } } },
        });
        remiseriaIdScope = duenio?.remiserias?.[0]?.remiseriaId || null;
      }

      if (!remiseriaIdScope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const { fechaDesde, fechaHasta, canceladoPor } = req.query;

      const whereClause: any = {
        remiseriaId: remiseriaIdScope,
        estado: 'CANCELADO',
      };

      if (
        canceladoPor &&
        typeof canceladoPor === 'string' &&
        ['CLIENTE', 'CHOFER', 'COORDINADOR'].includes(canceladoPor.toUpperCase())
      ) {
        whereClause.canceladoPor = canceladoPor.toUpperCase();
      }

      if (fechaDesde || fechaHasta) {
        whereClause.fecha = {};
        if (fechaDesde && typeof fechaDesde === 'string') {
          whereClause.fecha.gte = new Date(fechaDesde);
        }
        if (fechaHasta && typeof fechaHasta === 'string') {
          const hasta = new Date(fechaHasta);
          if (fechaHasta.length === 10) hasta.setHours(23, 59, 59, 999);
          whereClause.fecha.lte = hasta;
        }
      }

      const viajesCancelados = await prisma.viaje.findMany({
        where: whereClause,
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
            },
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              vehiculo: true,
            },
          },
        },
        orderBy: {
          fecha: 'desc',
        },
        take: 300,
      });

      const totalCancelados = viajesCancelados.length;
      const canceladosCliente = viajesCancelados.filter((v) => v.canceladoPor === 'CLIENTE').length;
      const canceladosChofer = viajesCancelados.filter((v) => v.canceladoPor === 'CHOFER').length;
      const canceladosCoordinador = viajesCancelados.filter(
        (v) => v.canceladoPor === 'COORDINADOR' || !v.canceladoPor
      ).length;
      const conCostoMinimo = viajesCancelados.filter(
        (v) => v.debeAbonarMinimo || (v.costoCancelacion && v.costoCancelacion > 0)
      ).length;
      const totalRecaudadoCancelaciones = viajesCancelados.reduce((acc, v) => acc + (v.costoCancelacion || 0), 0);

      const motivosConteo: Record<string, number> = {};
      viajesCancelados.forEach((v) => {
        const motivoKey = (v.motivoCancelacion || 'Sin motivo especificado').trim();
        motivosConteo[motivoKey] = (motivosConteo[motivoKey] || 0) + 1;
      });

      const rankingMotivos = Object.entries(motivosConteo)
        .map(([motivo, cantidad]) => ({ motivo, cantidad }))
        .sort((a, b) => b.cantidad - a.cantidad);

      res.json({
        success: true,
        data: {
          metricas: {
            totalCancelados,
            canceladosCliente,
            canceladosChofer,
            canceladosCoordinador,
            conCostoMinimo,
            totalRecaudadoCancelaciones,
            rankingMotivos,
          },
          viajes: viajesCancelados,
        },
      });
    } catch (error) {
      console.error('Error obteniendo auditoría de cancelaciones:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async getReportesMetricas(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      const rol = req.user?.rol;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const coordinador = await prisma.coordinador.findFirst({ where: { userId } });
      let remiseriaId = coordinador?.remiseriaId || null;

      if (!remiseriaId && rol === 'DUENIO') {
        const duenio = await prisma.duenio.findUnique({
          where: { userId },
          include: { remiserias: true },
        });
        remiseriaId = duenio?.remiserias?.[0]?.remiseriaId || null;
      }
      if (!remiseriaId) {
        const remDefault =
          (await prisma.remiseria.findFirst({ where: { estado: true } })) || (await prisma.remiseria.findFirst());
        remiseriaId = remDefault?.id || null;
      }

      if (!remiseriaId) {
        return res.status(404).json({ success: false, message: 'Remisería no encontrada' });
      }

      const periodo = String(req.query.periodo || 'hoy').toLowerCase();
      const ARG_OFFSET_MS = 3 * 60 * 60 * 1000;
      const ahoraArg = new Date(Date.now() - ARG_OFFSET_MS);
      const y = ahoraArg.getUTCFullYear();
      const m = ahoraArg.getUTCMonth();
      const d = ahoraArg.getUTCDate();

      let desde: Date;
      let hasta: Date;

      if (periodo === 'ayer') {
        desde = new Date(Date.UTC(y, m, d - 1, 3, 0, 0, 0));
        hasta = new Date(Date.UTC(y, m, d, 2, 59, 59, 999));
      } else if (periodo === 'semana') {
        const dayOfWeek = ahoraArg.getUTCDay();
        const diffLunes = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
        desde = new Date(Date.UTC(y, m, d - diffLunes, 3, 0, 0, 0));
        hasta = new Date(Date.UTC(y, m, d + 1, 2, 59, 59, 999));
      } else if (periodo === 'mes') {
        desde = new Date(Date.UTC(y, m, 1, 3, 0, 0, 0));
        hasta = new Date(Date.UTC(y, m, d + 1, 2, 59, 59, 999));
      } else {
        desde = new Date(Date.UTC(y, m, d, 3, 0, 0, 0));
        hasta = new Date(Date.UTC(y, m, d + 1, 2, 59, 59, 999));
      }

      const viajes = await prisma.viaje.findMany({
        where: {
          remiseriaId,
          estado: 'COMPLETADO',
          fecha: { gte: desde, lte: hasta },
        },
        select: {
          id: true,
          precio: true,
          fecha: true,
          choferId: true,
          vehiculoId: true,
          chofer: {
            select: {
              id: true,
              numeroChofer: true,
              nombre: true,
              apellido: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true,
                },
              },
            },
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
      });

      const porAutoMap = new Map<
        string,
        {
          key: string;
          numeroMovil: string;
          patente: string;
          vehiculo: string;
          choferes: Set<string>;
          cantidadViajes: number;
          totalFacturado: number;
        }
      >();

      const horasCount = Array.from({ length: 24 }, (_, h) => ({
        hora: `${String(h).padStart(2, '0')}:00`,
        horaNum: h,
        cantidad: 0,
      }));

      let totalFacturadoGeneral = 0;

      for (const v of viajes) {
        const precio = Number(v.precio) || 0;
        totalFacturadoGeneral += precio;

        const fechaArg = new Date(new Date(v.fecha).getTime() - ARG_OFFSET_MS);
        const hArg = fechaArg.getUTCHours();
        if (hArg >= 0 && hArg < 24) {
          horasCount[hArg].cantidad += 1;
        }

        const veh = v.vehiculo || v.chofer?.vehiculo || null;
        const autoKey = veh?.id || v.choferId || 'sin-asignar';
        const numeroMovil = v.chofer?.numeroChofer || '-';
        const patente = veh?.patente || 'Sin patente';
        const modelo = veh ? `${veh.marca || ''} ${veh.modelo || ''}`.trim() : 'Móvil';
        const choferNombre = v.chofer ? `${v.chofer.nombre || ''} ${v.chofer.apellido || ''}`.trim() : 'Sin chofer';

        let entry = porAutoMap.get(autoKey);
        if (!entry) {
          entry = {
            key: autoKey,
            numeroMovil,
            patente,
            vehiculo: modelo || 'Móvil',
            choferes: new Set<string>(),
            cantidadViajes: 0,
            totalFacturado: 0,
          };
          porAutoMap.set(autoKey, entry);
        }
        if (entry.numeroMovil === '-' && numeroMovil !== '-') {
          entry.numeroMovil = numeroMovil;
        }
        if (choferNombre) entry.choferes.add(choferNombre);
        entry.cantidadViajes += 1;
        entry.totalFacturado += precio;
      }

      const autos = Array.from(porAutoMap.values())
        .map((a) => ({
          id: a.key,
          numeroMovil: a.numeroMovil,
          patente: a.patente,
          vehiculo: a.vehiculo,
          choferNombre: Array.from(a.choferes).join(' / '),
          cantidadViajes: a.cantidadViajes,
          totalFacturado: Math.round(a.totalFacturado * 100) / 100,
        }))
        .sort((a, b) => b.totalFacturado - a.totalFacturado);

      const horaPicoObj = horasCount.reduce((best, cur) => (cur.cantidad > best.cantidad ? cur : best), horasCount[0]);

      return res.json({
        success: true,
        data: {
          periodo,
          desde: desde.toISOString(),
          hasta: hasta.toISOString(),
          totalViajes: viajes.length,
          totalFacturado: Math.round(totalFacturadoGeneral * 100) / 100,
          autosActivos: autos.length,
          horaPico: horaPicoObj && horaPicoObj.cantidad > 0 ? horaPicoObj.hora : null,
          maxViajesHora: horaPicoObj?.cantidad || 0,
          autos,
          viajesPorHora: horasCount,
        },
      });
    } catch (error) {
      console.error('Error obteniendo reportes y métricas del coordinador:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async getAuditoriaAppChoferes(req: AuthenticatedRequest, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'No se encontró una remisería asociada' });
      }

      const dias = Math.min(30, Math.max(1, Number(req.query.dias) || 7));
      const desde = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);

      const choferes = await prisma.chofer.findMany({
        where: { remiseriaId: scope.remiseriaId },
        select: {
          id: true,
          userId: true,
          numeroChofer: true,
          nombre: true,
          apellido: true,
          vehiculo: { select: { patente: true } },
        },
      });

      const userIds = choferes.map((c) => c.userId).filter((id): id is string => Boolean(id));
      const choferByUserId = new Map(choferes.filter((c) => c.userId).map((c) => [c.userId!, c]));

      if (userIds.length === 0) {
        return res.json({ success: true, data: [] });
      }

      const logs = await prisma.appUsage.findMany({
        where: {
          userId: { in: userIds },
          createdAt: { gte: desde },
          action: {
            in: [
              'CHOFER_APP_CERRADA_EN_TURNO',
              'CHOFER_APP_SEGUNDO_PLANO_EN_TURNO',
              'CHOFER_APP_REABIERTA_EN_TURNO',
            ],
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });

      const data = logs.map((log) => {
        let parsed: any = {};
        try {
          parsed = log.details ? JSON.parse(log.details) : {};
        } catch {}
        const chofer = choferByUserId.get(log.userId);
        return {
          id: log.id,
          action: log.action,
          createdAt: log.createdAt,
          choferId: parsed.choferId || chofer?.id || null,
          numeroChofer: parsed.numeroChofer || chofer?.numeroChofer || '',
          choferNombre:
            parsed.choferNombre || (chofer ? `${chofer.nombre} ${chofer.apellido}`.trim() : log.userEmail),
          patente: parsed.patente || chofer?.vehiculo?.patente || null,
          enViaje: Boolean(parsed.enViaje),
          viajeId: parsed.viajeId || null,
          viajeEstado: parsed.viajeEstado || null,
          duracionSegundos: parsed.duracionSegundos ?? null,
          reason: parsed.reason || null,
          lat: parsed.lat ?? null,
          lng: parsed.lng ?? null,
        };
      });

      return res.json({ success: true, data });
    } catch (error) {
      console.error('Error obteniendo auditoría de app de choferes:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },
};
