import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';
import { getIO, limpiarGpsChofer } from '../lib/socket';
import { UMBRAL_LARGA_DISTANCIA_KM } from '../lib/pricingUtils';
import { choferHeartbeatMap } from '../lib/choferHeartbeat';
import { calcularBaseLiquidacionViaje } from './liquidacionController';

export const choferTurnosFinanzasController = {
  // Obtener historial de turnos del chofer (con métricas y vehículo)
  async getMisTurnos(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId && req.user?.id) {
        const choferByUser = await prisma.chofer.findFirst({
          where: { userId: req.user.id },
        });
        if (choferByUser) choferId = choferByUser.id;
      }

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const { fecha, desde, hasta } = req.query;
      const whereClause: any = { choferId };

      if (fecha && typeof fecha === 'string') {
        const parts = fecha.split('-');
        if (parts.length === 3) {
          const year = parseInt(parts[0], 10);
          const month = parseInt(parts[1], 10) - 1;
          const day = parseInt(parts[2], 10);
          const startOfDay = new Date(year, month, day, 0, 0, 0, 0);
          const endOfDay = new Date(year, month, day, 23, 59, 59, 999);
          whereClause.OR = [
            { fechaInicio: { gte: startOfDay, lte: endOfDay } },
            { fechaFin: { gte: startOfDay, lte: endOfDay } },
            { activo: true, fechaInicio: { lte: endOfDay } },
          ];
        }
      } else if (desde || hasta) {
        let dDate: Date | null = null;
        let hDate: Date | null = null;

        if (desde && typeof desde === 'string') {
          const parts = desde.split('-');
          dDate =
            parts.length === 3
              ? new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 0, 0, 0, 0)
              : new Date(desde);
        }
        if (hasta && typeof hasta === 'string') {
          const parts = hasta.split('-');
          hDate =
            parts.length === 3
              ? new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 23, 59, 59, 999)
              : new Date(hasta);
        }

        if (dDate && hDate) {
          whereClause.OR = [
            { fechaInicio: { gte: dDate, lte: hDate } },
            { fechaFin: { gte: dDate, lte: hDate } },
            { activo: true, fechaInicio: { lte: hDate } },
          ];
        } else if (dDate) {
          whereClause.OR = [
            { fechaInicio: { gte: dDate } },
            { fechaFin: { gte: dDate } },
            { activo: true },
          ];
        } else if (hDate) {
          whereClause.fechaInicio = { lte: hDate };
        }
      }

      const turnos = await prisma.turnoChofer.findMany({
        where: whereClause,
        include: {
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
              color: true,
            },
          },
        },
        orderBy: {
          fechaInicio: 'desc',
        },
      });

      res.json({
        success: true,
        data: turnos,
      });
    } catch (error) {
      console.error('Error obteniendo turnos del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // ==========================================
  // TURNOS Y TRACKING DE KILOMETRAJE
  // ==========================================

  // Obtener el turno activo actual del chofer
  async getTurnoActivo(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          omit: { fotoUrl: true },
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const turnoActivo = await prisma.turnoChofer.findFirst({
        where: { choferId, activo: true },
        include: {
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
        orderBy: { fechaInicio: 'desc' },
      });

      res.json({
        success: true,
        data: turnoActivo,
      });
    } catch (error) {
      console.error('Error al obtener turno activo:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Iniciar manualmente un turno de trabajo
  async iniciarTurno(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || req.body?.choferId;
      const { odometroInicio, observaciones } = req.body;

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(401).json({
          success: false,
          message: 'No se pudo identificar al chofer',
        });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      // Si ya hay un turno activo, lo retornamos
      let turno = await prisma.turnoChofer.findFirst({
        where: { choferId, activo: true },
      });

      if (!turno) {
        const odoVal = odometroInicio !== undefined ? parseFloat(odometroInicio) : null;
        turno = await prisma.turnoChofer.create({
          data: {
            choferId,
            vehiculoId: chofer.vehiculoId || null,
            activo: true,
            odometroInicio: odoVal !== null && !isNaN(odoVal) ? odoVal : null,
            observaciones,
          },
        });
      }

      // Asegurar que el chofer quede en estado online
      await prisma.chofer.update({
        where: { id: choferId },
        data: { isOnline: true },
      });

      res.json({
        success: true,
        data: turno,
        message: 'Turno iniciado correctamente',
      });
    } catch (error) {
      console.error('Error al iniciar turno:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Finalizar el turno activo del chofer con cálculo de Arqueo de Caja
  async finalizarTurno(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || req.body?.choferId;
      const { odometroFin, observaciones, gastoCombustible, otroGasto } = req.body || {};

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(401).json({
          success: false,
          message: 'No se pudo identificar al chofer',
        });
      }

      const choferInfo = await prisma.chofer.findUnique({
        where: { id: choferId },
        include: { vehiculo: true },
      });

      const ahoraCierre = new Date();

      // Registrar gastos olvidados ingresados al cerrar turno (combustible/GNC y/u otros gastos)
      const gastosACrear: Array<{
        choferId: string;
        vehiculoId: string | null;
        tipo: any;
        subtipoCombustible?: any;
        monto: number;
        fecha: Date;
        descripcion: string | null;
      }> = [];

      if (gastoCombustible && Number(gastoCombustible.monto) > 0) {
        const subtipo =
          gastoCombustible.subtipoCombustible === 'GNC' ? 'GNC' : 'NAFTA_GASOIL';
        gastosACrear.push({
          choferId,
          vehiculoId: choferInfo?.vehiculoId || null,
          tipo: 'COMBUSTIBLE',
          subtipoCombustible: subtipo,
          monto: parseFloat(String(gastoCombustible.monto)),
          fecha: ahoraCierre,
          descripcion:
            (gastoCombustible.descripcion && String(gastoCombustible.descripcion).trim()) ||
            `Combustible (${subtipo === 'GNC' ? 'GNC' : 'Nafta/Gasoil'}) cargado al cierre de turno`,
        });
      }

      if (otroGasto && Number(otroGasto.monto) > 0) {
        const tiposValidos = ['REPARACION', 'MANTENIMIENTO', 'PEAJE', 'LAVADO', 'OTRO'];
        const tipoElegido = tiposValidos.includes(otroGasto.tipo) ? otroGasto.tipo : 'OTRO';
        gastosACrear.push({
          choferId,
          vehiculoId: choferInfo?.vehiculoId || null,
          tipo: tipoElegido,
          monto: parseFloat(String(otroGasto.monto)),
          fecha: ahoraCierre,
          descripcion:
            (otroGasto.descripcion && String(otroGasto.descripcion).trim()) ||
            'Gasto cargado al cierre de turno',
        });
      }

      if (gastosACrear.length > 0) {
        await prisma.gastoChofer.createMany({ data: gastosACrear });
      }

      const turnosActivos = await prisma.turnoChofer.findMany({
        where: { choferId, activo: true },
      });

      const odoVal = odometroFin !== undefined && odometroFin !== null && odometroFin !== '' ? parseFloat(odometroFin) : null;
      let ultimoTurnoId: string | undefined = undefined;

      for (const t of turnosActivos) {
        ultimoTurnoId = t.id;
        await prisma.turnoChofer.update({
          where: { id: t.id },
          data: {
            activo: false,
            fechaFin: ahoraCierre,
            odometroFin: odoVal !== null && !isNaN(odoVal) ? odoVal : null,
            observaciones: observaciones || t.observaciones,
          },
        });
      }

      // Desconectar al chofer, quitarlo de parada virtual y resetear rechazos consecutivos
      await prisma.chofer.update({
        where: { id: choferId },
        data: {
          isOnline: false,
          enParadaVirtual: false,
          paradaVirtualIngreso: null,
          rechazosConsecutivos: 0,
        },
      });

      // Notificar al mapa en vivo para quitar al chofer al finalizar turno
      try {
        const { getIO, invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(choferId);
        const io = getIO();
        if (io && choferInfo?.remiseriaId) {
          io.to(choferInfo.remiseriaId).emit('vehiculo_movido', {
            id: choferInfo.vehiculoId || choferInfo.id,
            choferId: choferInfo.id,
            vehiculoId: choferInfo.vehiculoId,
            patente: choferInfo.vehiculo?.patente || 'Auto Propio',
            chofer: `${choferInfo.nombre} ${choferInfo.apellido}`.trim(),
            estado: 'fuera_servicio',
            desconectado: true,
            ultimaActualizacion: ahoraCierre.toISOString(),
          });
        }
      } catch (wsErr) {
        console.warn('Aviso socket al finalizar turno:', wsErr);
      }

      choferHeartbeatMap.delete(choferId);
      limpiarGpsChofer(choferId, choferInfo?.vehiculoId);
      try {
        const { invalidarChoferCache } = await import('../lib/socket');
        invalidarChoferCache(choferId);
      } catch {}

      // Calcular Arqueo de Cierre del Turno finalizado
      const resumenCierre = await choferTurnosFinanzasController.calcularArqueoInterno(choferId, ultimoTurnoId);

      // Si el chofer NO es propietario, enviar email automático al dueño del vehículo con el detalle del turno
      if (resumenCierre && choferInfo && !choferInfo.esPropietario) {
        const vehiculoTurno = resumenCierre.vehiculo || choferInfo.vehiculo;
        const emailPropietario = (vehiculoTurno as any)?.propietarioEmail;
        if (emailPropietario) {
          import('../lib/mailer')
            .then(({ sendCierreTurnoPropietarioEmail }) =>
              sendCierreTurnoPropietarioEmail(emailPropietario, {
                propietarioNombre: (vehiculoTurno as any)?.propietario || 'Propietario',
                choferNombre: `${choferInfo.nombre} ${choferInfo.apellido}`.trim(),
                numeroChofer: choferInfo.numeroChofer,
                vehiculoPatente: vehiculoTurno?.patente || 'Sin patente',
                vehiculoModelo: `${vehiculoTurno?.marca || ''} ${vehiculoTurno?.modelo || ''}`.trim() || 'Vehículo',
                fechaInicio: resumenCierre.turno.fechaInicio,
                fechaFin: resumenCierre.turno.fechaFin || ahoraCierre,
                totalViajes: resumenCierre.viajes.total,
                kmTotalConectado: resumenCierre.turno.kmTotalConectado,
                kmConPasajero: resumenCierre.turno.kmConPasajero,
                bruto: resumenCierre.viajes.totalBruto,
                comisionChofer30: resumenCierre.liquidacion.comisionChofer,
                comisionAgencia20: resumenCierre.liquidacion.comisionAgencia20,
                comisionAgencia15: resumenCierre.liquidacion.comisionAgencia15,
                combustible: resumenCierre.gastos.totalCombustible,
                otrosGastos: resumenCierre.gastos.totalOtrosGastos,
                netoAuto: resumenCierre.liquidacion.netoAuto,
                totalEfectivo: resumenCierre.viajes.totalEfectivo,
                totalTransferenciaAgencia: resumenCierre.viajes.totalTransferenciaAgencia,
                totalTransferenciaPropia: resumenCierre.viajes.totalTransferenciaPropia,
                totalCuentaCorriente: resumenCierre.viajes.totalCuentaCorriente,
                gastosDetalle: resumenCierre.gastos.items,
              })
            )
            .catch((mailErr) => console.warn('Aviso envío email cierre turno propietario:', mailErr));
        } else {
          console.info(
            `[CierreTurno] Chofer no propietario ${choferInfo.nombre} cerró turno con ${vehiculoTurno?.patente || 'sin vehículo'}; el vehículo aún no tiene propietarioEmail configurado.`
          );
        }
      }

      res.json({
        success: true,
        message: 'Turno finalizado correctamente',
        data: {
          resumenCierre,
        },
      });
    } catch (error) {
      console.error('Error al finalizar turno:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Actualizar kilometraje acumulado en tiempo real en el turno activo
  async actualizarKmTurno(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || req.body?.choferId;
      const { kmConPasajeroDelta, kmSinPasajeroDelta } = req.body;

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          omit: { fotoUrl: true },
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(401).json({
          success: false,
          message: 'No se pudo identificar al chofer',
        });
      }

      let turnoActivo = await prisma.turnoChofer.findFirst({
        where: { choferId, activo: true },
        orderBy: { fechaInicio: 'desc' },
      });

      if (!turnoActivo) {
        // Si no tiene turno activo pero está sumando km, creamos uno
        const chofer = await prisma.chofer.findUnique({ omit: { fotoUrl: true }, where: { id: choferId } });
        turnoActivo = await prisma.turnoChofer.create({
          data: {
            choferId,
            vehiculoId: chofer?.vehiculoId || null,
            activo: true,
          },
        });
      }

      const deltaCon = kmConPasajeroDelta ? Math.max(0, parseFloat(kmConPasajeroDelta)) : 0;
      const deltaSin = kmSinPasajeroDelta ? Math.max(0, parseFloat(kmSinPasajeroDelta)) : 0;
      const deltaTotal = deltaCon + deltaSin;

      if (deltaTotal > 0) {
        turnoActivo = await prisma.turnoChofer.update({
          where: { id: turnoActivo.id },
          data: {
            kmConPasajero: { increment: deltaCon },
            kmSinPasajero: { increment: deltaSin },
            kmTotalConectado: { increment: deltaTotal },
          },
        });
      }

      res.json({
        success: true,
        data: turnoActivo,
      });
    } catch (error) {
      console.error('Error al actualizar km del turno:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // ==========================================
  // GASTOS DEL CHOFER (COMBUSTIBLE, REPARACIONES, ETC.)
  // ==========================================

  // Listar gastos cargados por el chofer
  async getMisGastos(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const { tipo, subtipoCombustible, fechaDesde, fechaHasta } = req.query;
      let whereClause: any = { choferId };

      if (tipo && typeof tipo === 'string' && tipo !== 'TODOS') {
        if (tipo === 'NAFTA_GASOIL') {
          whereClause.tipo = 'COMBUSTIBLE';
          whereClause.subtipoCombustible = 'NAFTA_GASOIL';
        } else if (tipo === 'GNC') {
          whereClause.tipo = 'COMBUSTIBLE';
          whereClause.subtipoCombustible = 'GNC';
        } else {
          whereClause.tipo = tipo;
        }
      }

      if (subtipoCombustible && typeof subtipoCombustible === 'string') {
        whereClause.subtipoCombustible = subtipoCombustible;
      }

      if (fechaDesde || fechaHasta) {
        whereClause.fecha = {};
        if (fechaDesde) whereClause.fecha.gte = new Date(fechaDesde as string);
        if (fechaHasta) whereClause.fecha.lte = new Date(fechaHasta as string);
      }

      const gastos = await prisma.gastoChofer.findMany({
        where: whereClause,
        include: {
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
        orderBy: { fecha: 'desc' },
      });

      res.json({
        success: true,
        data: gastos,
      });
    } catch (error) {
      console.error('Error al obtener gastos del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Registrar un nuevo gasto
  async crearGasto(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || req.body?.choferId;
      const { tipo, subtipoCombustible, monto, kilometraje, litros, descripcion, comprobanteUrl, fecha } = req.body;

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(401).json({
          success: false,
          message: 'No se pudo identificar al chofer',
        });
      }

      const tiposValidos = ['COMBUSTIBLE', 'REPARACION', 'MANTENIMIENTO', 'PEAJE', 'LAVADO', 'OTRO'];
      if (!tipo || !tiposValidos.includes(tipo)) {
        return res.status(400).json({
          success: false,
          message: 'Tipo de gasto inválido',
        });
      }

      const montoFloat = parseFloat(monto);
      if (isNaN(montoFloat) || montoFloat <= 0) {
        return res.status(400).json({
          success: false,
          message: 'El monto debe ser un número mayor a 0',
        });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        select: { id: true, vehiculoId: true },
      });

      const kmFloat = kilometraje !== undefined && kilometraje !== '' ? parseFloat(kilometraje) : null;
      const litrosFloat = litros !== undefined && litros !== '' ? parseFloat(litros) : null;

      let subTipoVal: 'NAFTA_GASOIL' | 'GNC' | null = null;
      if (tipo === 'COMBUSTIBLE') {
        subTipoVal = subtipoCombustible === 'GNC' ? 'GNC' : 'NAFTA_GASOIL';
      }

      const gasto = await prisma.gastoChofer.create({
        data: {
          choferId,
          vehiculoId: chofer?.vehiculoId || null,
          tipo,
          subtipoCombustible: subTipoVal,
          monto: montoFloat,
          kilometraje: kmFloat !== null && !isNaN(kmFloat) ? kmFloat : null,
          litros: litrosFloat !== null && !isNaN(litrosFloat) ? litrosFloat : null,
          descripcion: descripcion || null,
          comprobanteUrl: comprobanteUrl || null,
          fecha: fecha ? new Date(fecha) : new Date(),
        },
        include: {
          vehiculo: {
            select: {
              patente: true,
              marca: true,
              modelo: true,
            },
          },
        },
      });

      res.status(201).json({
        success: true,
        data: gasto,
        message: 'Gasto registrado correctamente',
      });
    } catch (error) {
      console.error('Error al crear gasto del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Eliminar un gasto
  async eliminarGasto(req: AuthenticatedRequest, res: Response) {
    try {
      const { gastoId } = req.params;
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      const gasto = await prisma.gastoChofer.findUnique({
        where: { id: gastoId },
      });

      if (!gasto) {
        return res.status(404).json({
          success: false,
          message: 'Gasto no encontrado',
        });
      }

      // Validar que pertenezca al chofer si no es DUENIO/ADMIN
      if (req.user?.rol === 'CHOFER' && gasto.choferId !== choferId) {
        return res.status(403).json({
          success: false,
          message: 'No tienes permiso para eliminar este gasto',
        });
      }

      await prisma.gastoChofer.delete({
        where: { id: gastoId },
      });

      res.json({
        success: true,
        message: 'Gasto eliminado exitosamente',
      });
    } catch (error) {
      console.error('Error al eliminar gasto:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // Resumen financiero y de métricas (Recaudación, Gastos, Ganancia Neta y Rendimiento Km)
  async getResumenFinanciero(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId = req.user?.chofer?.id || (req.query.choferId as string | undefined);

      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          omit: { fotoUrl: true },
          where: { estado: 'ACTIVO' },
        });
        choferId = fallbackChofer?.id;
      }

      if (!choferId) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      const chofer = await prisma.chofer.findUnique({
        omit: { fotoUrl: true },
        where: { id: choferId },
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado',
        });
      }

      // Rango de fechas: por defecto mes actual
      const ahora = new Date();
      const inicioMes = new Date(ahora.getFullYear(), ahora.getMonth(), 1);
      const finMes = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0, 23, 59, 59);

      const fechaDesde = req.query.fechaDesde ? new Date(req.query.fechaDesde as string) : inicioMes;
      const fechaHasta = req.query.fechaHasta ? new Date(req.query.fechaHasta as string) : finMes;

      // Viajes completados, gastos y turnos del período: independientes entre sí, van en paralelo
      const [viajes, gastos, turnos] = await Promise.all([
        prisma.viaje.findMany({
          where: {
            choferId,
            estado: 'COMPLETADO',
            fecha: {
              gte: fechaDesde,
              lte: fechaHasta,
            },
          },
        }),
        prisma.gastoChofer.findMany({
          where: {
            choferId,
            fecha: {
              gte: fechaDesde,
              lte: fechaHasta,
            },
          },
        }),
        prisma.turnoChofer.findMany({
          where: {
            choferId,
            fechaInicio: {
              gte: fechaDesde,
              lte: fechaHasta,
            },
          },
        }),
      ]);

      const totalRecaudado = viajes.reduce((sum, v) => sum + Number(v.precio || 0), 0);
      const comisionPorcentaje = chofer.comisionPorcentaje || 30;
      const gananciaChoferEstimada = (totalRecaudado * (100 - comisionPorcentaje)) / 100;


      let totalCombustible = 0;
      let totalNaftaGasoil = 0;
      let totalLitrosNaftaGasoil = 0;
      let totalGNC = 0;
      let totalM3GNC = 0;
      let totalReparaciones = 0;
      let totalMantenimiento = 0;
      let totalOtros = 0;

      for (const g of gastos) {
        if (g.tipo === 'COMBUSTIBLE') {
          totalCombustible += g.monto;
          if (g.subtipoCombustible === 'GNC') {
            totalGNC += g.monto;
            if (g.litros) totalM3GNC += g.litros;
          } else {
            totalNaftaGasoil += g.monto;
            if (g.litros) totalLitrosNaftaGasoil += g.litros;
          }
        } else if (g.tipo === 'REPARACION') {
          totalReparaciones += g.monto;
        } else if (g.tipo === 'MANTENIMIENTO') {
          totalMantenimiento += g.monto;
        } else {
          totalOtros += g.monto;
        }
      }

      const totalGastos = totalCombustible + totalReparaciones + totalMantenimiento + totalOtros;
      const gananciaNetaReal = gananciaChoferEstimada - totalGastos;


      const kmTotalConectado = turnos.reduce((sum, t) => sum + (t.kmTotalConectado || 0), 0);
      const kmConPasajero = turnos.reduce((sum, t) => sum + (t.kmConPasajero || 0), 0);
      const kmSinPasajero = turnos.reduce((sum, t) => sum + (t.kmSinPasajero || 0), 0);

      // Costo por kilómetro
      const costoPorKm = kmTotalConectado > 0 ? totalGastos / kmTotalConectado : 0;
      const totalVolumenCombustible = totalLitrosNaftaGasoil + totalM3GNC;
      const rendimientoCombustibleKmPorUnidad =
        totalVolumenCombustible > 0 && kmTotalConectado > 0
          ? kmTotalConectado / totalVolumenCombustible
          : null;

      res.json({
        success: true,
        data: {
          periodo: {
            desde: fechaDesde,
            hasta: fechaHasta,
          },
          ingresos: {
            totalViajes: viajes.length,
            totalRecaudado,
            gananciaChoferEstimada,
            comisionPorcentaje,
          },
          gastos: {
            totalGastos,
            totalCombustible,
            totalNaftaGasoil,
            totalLitrosNaftaGasoil,
            totalGNC,
            totalM3GNC,
            totalReparaciones,
            totalMantenimiento,
            totalOtros,
            cantidadRegistros: gastos.length,
          },
          balance: {
            gananciaNetaReal,
          },
          kilometraje: {
            kmTotalConectado: Number(kmTotalConectado.toFixed(1)),
            kmConPasajero: Number(kmConPasajero.toFixed(1)),
            kmSinPasajero: Number(kmSinPasajero.toFixed(1)),
            porcentajeOcupado:
              kmTotalConectado > 0
                ? Number(((kmConPasajero / kmTotalConectado) * 100).toFixed(1))
                : 0,
            costoPorKm: Number(costoPorKm.toFixed(2)),
            rendimientoKmPorLitro: rendimientoCombustibleKmPorUnidad
              ? Number(rendimientoCombustibleKmPorUnidad.toFixed(2))
              : null,
          },
        },
      });
    } catch (error) {
      console.error('Error al obtener resumen financiero del chofer:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  // ==========================================
  // AUTO-REGISTRO Y APROBACIÓN DE CHOFERES
  // ==========================================

  // Registro público para que un chofer cree su propia cuenta (queda PENDIENTE_APROBACION)

  // Helper interno para cálculo de Arqueo y Cierre de Turno
  async calcularArqueoInterno(choferId: string, turnoId?: string) {
    // El chofer y el turno se buscan en paralelo (son independientes)
    const [chofer, turno] = await Promise.all([
      prisma.chofer.findUnique({
        where: { id: choferId },
        omit: { fotoUrl: true },
        include: { remiseria: true, vehiculo: true },
      }),
      (async () => {
        let t = null;
        if (turnoId) {
          t = await prisma.turnoChofer.findUnique({
            where: { id: turnoId },
            include: { vehiculo: true },
          });
        }
        if (!t) {
          t = await prisma.turnoChofer.findFirst({
            where: { choferId, activo: true },
            orderBy: { fechaInicio: 'desc' },
            include: { vehiculo: true },
          });
        }
        if (!t) {
          t = await prisma.turnoChofer.findFirst({
            where: { choferId },
            orderBy: { fechaInicio: 'desc' },
            include: { vehiculo: true },
          });
        }
        return t;
      })(),
    ]);
    if (!chofer) return null;

    const inicioTurno = turno?.fechaInicio || new Date(new Date().setHours(0, 0, 0, 0));
    const finTurno = turno?.fechaFin || new Date();

    // Viajes y gastos del turno en paralelo.
    // Los viajes de ART son programados (su `fecha` es el horario de salida pactado, que puede
    // quedar fuera de [inicioTurno, finTurno] si el chofer se conectó después o finalizó antes),
    // por lo que también incluimos ART completados en este turno aún sin liquidar.
    const [viajes, gastos] = await Promise.all([
      prisma.viaje.findMany({
        where: {
          choferId,
          estado: 'COMPLETADO',
          OR: [
            { fecha: { gte: inicioTurno, lte: finTurno } },
            {
              artEmpresaId: { not: null },
              liquidacionId: null,
              updatedAt: { gte: inicioTurno, lte: finTurno },
            },
          ],
        },
        include: {
          cliente: {
            select: {
              pagaChoferTipo: true,
              choferPrecioTramo: true,
              choferValorKm: true,
              choferValorHoraEspera: true,
            },
          },
        },
        orderBy: { fecha: 'asc' },
      }),
      prisma.gastoChofer.findMany({
        where: {
          choferId,
          fecha: { gte: inicioTurno, lte: finTurno },
        },
        orderBy: { fecha: 'desc' },
      }),
    ]);

    let totalEfectivo = 0;
    let totalTransferencia = 0;
    let totalTransferenciaAgencia = 0;
    let totalTransferenciaPropia = 0;
    let totalCuentaCorriente = 0;
    let totalOtros = 0;

    let totalCortaDistancia = 0;
    let totalLargaDistancia = 0;
    let comisionAgencia20 = 0;
    let comisionAgencia15 = 0;

    const round2 = (n: number) => Math.round(n * 100) / 100;

    const comisionLargaPct = Number(chofer.remiseria?.comisionLargaDistancia ?? 15);
    const comisionCortaPct = Number(chofer.remiseria?.comisionDuenioAuto ?? 20);
    const comisionChoferNoPropPct = Number(chofer.comisionPorcentaje ?? chofer.remiseria?.comisionPorcentaje ?? 30);

    for (const v of viajes) {
      const monto = calcularBaseLiquidacionViaje(v);
      const km = Number(v.distanciaKmConPasajero || 0);
      if (km >= UMBRAL_LARGA_DISTANCIA_KM) {
        totalLargaDistancia += monto;
        comisionAgencia15 += (monto * comisionLargaPct) / 100;
      } else {
        totalCortaDistancia += monto;
        comisionAgencia20 += (monto * comisionCortaPct) / 100;
      }

      if (v.artEmpresaId || v.metodoPago === 'CUENTA_CORRIENTE') {
        totalCuentaCorriente += monto;
      } else if (v.metodoPago === 'EFECTIVO') {
        totalEfectivo += monto;
      } else if (v.metodoPago === 'TRANSFERENCIA') {
        totalTransferencia += monto;
        if (v.destinoTransferencia === 'CUENTA_PROPIA') {
          totalTransferenciaPropia += monto;
        } else {
          totalTransferenciaAgencia += monto;
        }
      } else {
        totalOtros += monto;
      }
    }

    const totalBruto = round2(totalEfectivo + totalTransferencia + totalCuentaCorriente + totalOtros);
    comisionAgencia20 = round2(comisionAgencia20);
    comisionAgencia15 = round2(comisionAgencia15);
    const comisionRemiseria = round2(comisionAgencia20 + comisionAgencia15);


    const totalCombustible = round2(
      gastos.filter((g) => g.tipo === 'COMBUSTIBLE').reduce((sum, g) => sum + Number(g.monto || 0), 0)
    );
    const totalOtrosGastos = round2(
      gastos.filter((g) => g.tipo !== 'COMBUSTIBLE').reduce((sum, g) => sum + Number(g.monto || 0), 0)
    );
    const totalGastos = round2(totalCombustible + totalOtrosGastos);

    const comisionChoferPct = chofer.esPropietario ? 0 : comisionChoferNoPropPct;
    const comisionChofer = chofer.esPropietario
      ? round2(totalBruto - comisionRemiseria)
      : round2((totalBruto * comisionChoferNoPropPct) / 100);

    const netoAuto = chofer.esPropietario
      ? round2(totalBruto - comisionRemiseria - totalCombustible - totalOtrosGastos)
      : round2(totalBruto - comisionChofer - comisionAgencia20 - comisionAgencia15 - totalCombustible - totalOtrosGastos);

    const gananciaNetaChofer = chofer.esPropietario
      ? netoAuto
      : comisionChofer;
    const saldoEfectivoEnMano = round2(totalEfectivo + totalTransferenciaPropia - totalGastos);
    const aRendirCentral = comisionRemiseria;
    const vehiculoRef = turno?.vehiculo || chofer.vehiculo || null;

    return {
      chofer: {
        id: chofer.id,
        nombre: chofer.nombre,
        apellido: chofer.apellido,
        numeroChofer: chofer.numeroChofer,
        esPropietario: chofer.esPropietario,
        esFranquero: chofer.esFranquero,
      },
      vehiculo: vehiculoRef
        ? {
            id: vehiculoRef.id,
            patente: vehiculoRef.patente,
            marca: vehiculoRef.marca,
            modelo: vehiculoRef.modelo,
            propietario: vehiculoRef.propietario,
            propietarioEmail: vehiculoRef.propietarioEmail,
          }
        : null,
      turno: {
        id: turno?.id || 'sin-turno',
        activo: turno?.activo ?? false,
        fechaInicio: inicioTurno,
        fechaFin: turno?.fechaFin || null,
        kmTotalConectado: Number((turno?.kmTotalConectado || 0).toFixed(1)),
        kmConPasajero: Number((turno?.kmConPasajero || 0).toFixed(1)),
        kmSinPasajero: Number((turno?.kmSinPasajero || 0).toFixed(1)),
        odometroInicio: turno?.odometroInicio || null,
        odometroFin: turno?.odometroFin || null,
      },
      viajes: {
        total: viajes.length,
        totalEfectivo: round2(totalEfectivo),
        totalTransferencia: round2(totalTransferencia),
        totalTransferenciaAgencia: round2(totalTransferenciaAgencia),
        totalTransferenciaPropia: round2(totalTransferenciaPropia),
        totalCuentaCorriente: round2(totalCuentaCorriente),
        totalOtros: round2(totalOtros),
        totalCortaDistancia: round2(totalCortaDistancia),
        totalLargaDistancia: round2(totalLargaDistancia),
        totalBruto,
        lista: viajes.map((v) => ({
          id: v.id,
          origen: v.origen,
          destino: v.destino,
          precio: Number(v.precio),
          metodoPago: v.metodoPago,
          destinoTransferencia: v.destinoTransferencia,
          distanciaKmConPasajero: v.distanciaKmConPasajero,
          fecha: v.fecha,
          esViajeCalle: v.esViajeCalle,
          esArt: Boolean(v.artEmpresaId),
        })),
      },
      gastos: {
        total: totalGastos,
        totalCombustible,
        totalOtrosGastos,
        items: gastos.map((g) => ({
          id: g.id,
          tipo: g.tipo,
          subtipoCombustible: g.subtipoCombustible,
          monto: Number(g.monto),
          descripcion: g.descripcion,
          fecha: g.fecha,
        })),
      },
      liquidacion: {
        esPropietario: chofer.esPropietario,
        comisionPorcentaje: comisionChoferPct,
        comisionChofer,
        comisionAgencia20,
        comisionAgencia15,
        comisionRemiseria,
        netoAuto,
        gananciaNetaChofer,
        saldoEfectivoEnMano,
        aRendirCentral,
      },
    };
  },

  // Obtener Resumen de Arqueo y Cierre de Turno del Chofer
  async getResumenCierreTurno(req: AuthenticatedRequest, res: Response) {
    try {
      let choferId: string | undefined = req.user?.chofer?.id || (req.query?.choferId as string | undefined);
      if (!choferId) {
        const fallbackChofer = await prisma.chofer.findFirst({
          omit: { fotoUrl: true },
          where: { userId: req.user?.id },
        });
        choferId = fallbackChofer?.id;
      }
      if (!choferId) {
        return res.status(401).json({ success: false, message: 'No se pudo identificar al chofer' });
      }

      const turnoId = req.query?.turnoId as string | undefined;
      const resumen = await choferTurnosFinanzasController.calcularArqueoInterno(choferId, turnoId);

      if (!resumen) {
        return res.status(404).json({ success: false, message: 'No se encontraron datos para el arqueo' });
      }

      return res.json({ success: true, data: resumen });
    } catch (error) {
      console.error('Error al obtener resumen de cierre de turno:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

};
