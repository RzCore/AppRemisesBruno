import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';
import { checkAgenciaEstado } from '../services/agencyScheduleService';
import { getCoordinadorByUserId, invalidateRemiseriaCache } from '../lib/coordinadorLookupCache';
import { resolveRemiseriaScope } from '../lib/remiseriaScope';

export const coordinatorConfigController = {
  // Configuración de tarifas especiales (Lluvia, Nocturna, Feriado)
  async getConfiguracionTarifas(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const coordinador = await prisma.coordinador.findFirst({
        where: { userId: coordinadorId },
        include: { remiseria: true },
      });

      if (!coordinador) {
        return res.status(404).json({ success: false, message: 'Coordinador no encontrado' });
      }

      const rem = coordinador.remiseria;
      res.json({
        success: true,
        data: {
          tarifaEspecialActiva: rem.tarifaEspecialActiva || 'NORMAL',
          porcentajeRecargoTarifa: rem.porcentajeRecargoTarifa || 0,
          bajadaBandera: rem.bajadaBandera || 3500,
          valorKm: rem.valorKm || 1300,
          valorHoraEspera: rem.valorHoraEspera || 12000,
        },
      });
    } catch (error) {
      console.error('Error al obtener configuración de tarifas:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async updateConfiguracionTarifas(req: AuthenticatedRequest, res: Response) {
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

      const { tarifaEspecialActiva, porcentajeRecargoTarifa, bajadaBandera, valorKm, valorHoraEspera } = req.body;

      const dataToUpdate: any = {};
      if (tarifaEspecialActiva !== undefined) dataToUpdate.tarifaEspecialActiva = tarifaEspecialActiva;
      if (porcentajeRecargoTarifa !== undefined) dataToUpdate.porcentajeRecargoTarifa = parseFloat(porcentajeRecargoTarifa);
      if (bajadaBandera !== undefined) dataToUpdate.bajadaBandera = parseFloat(bajadaBandera);
      if (valorKm !== undefined) dataToUpdate.valorKm = parseFloat(valorKm);
      if (valorHoraEspera !== undefined) dataToUpdate.valorHoraEspera = parseFloat(valorHoraEspera);

      const updatedRemiseria = await prisma.remiseria.update({
        where: { id: remiseriaIdScope },
        data: dataToUpdate,
      });

      invalidateRemiseriaCache(updatedRemiseria.id);

      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io) {
          io.to(remiseriaIdScope).emit('tarifa_configuracion_actualizada', {
            tarifaEspecialActiva: updatedRemiseria.tarifaEspecialActiva,
            porcentajeRecargoTarifa: updatedRemiseria.porcentajeRecargoTarifa,
            bajadaBandera: updatedRemiseria.bajadaBandera,
            valorKm: updatedRemiseria.valorKm,
          });
        }
      } catch (socketErr) {
        console.warn('Aviso socket tarifas:', socketErr);
      }

      res.json({
        success: true,
        data: updatedRemiseria,
        message: 'Configuración de tarifas actualizada exitosamente',
      });
    } catch (error) {
      console.error('Error actualizando tarifas:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Estado de Atención de la Central (Abierta / En Pausa por Tormenta, Emergencia o Fiestas)
  async getEstadoAtencionCentral(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const coordinador = await prisma.coordinador.findFirst({
        where: { userId },
        include: { remiseria: true },
      });

      let rem = coordinador?.remiseria || null;
      if (!rem) {
        rem = (await prisma.remiseria.findFirst({ where: { estado: true } })) || (await prisma.remiseria.findFirst());
      }

      if (!rem) {
        return res.status(404).json({ success: false, message: 'Remisería no encontrada' });
      }

      return res.json({
        success: true,
        data: {
          remiseriaId: rem.id,
          nombreFantasia: rem.nombreFantasia,
          agenciaAbierta: rem.agenciaAbierta !== false,
          mensajeCierre: rem.mensajeCierre || '',
          cierreAutomaticoFiestas: rem.cierreAutomaticoFiestas !== false,
          estadoOperativo: checkAgenciaEstado(rem),
        },
      });
    } catch (error) {
      console.error('Error obteniendo estado de atención de la central:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async updateEstadoAtencionCentral(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      const rol = req.user?.rol;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      if (rol !== 'COORDINADOR' && rol !== 'DUENIO' && rol !== 'ADMIN') {
        return res.status(403).json({ success: false, message: 'No autorizado' });
      }

      const coordinador = await prisma.coordinador.findFirst({
        where: { userId },
      });

      let targetRemiseriaId = coordinador?.remiseriaId || null;
      if (!targetRemiseriaId && rol === 'DUENIO') {
        const duenio = await prisma.duenio.findUnique({
          where: { userId },
          include: { remiserias: true },
        });
        targetRemiseriaId = duenio?.remiserias?.[0]?.remiseriaId || null;
      }
      if (!targetRemiseriaId) {
        const remDefault =
          (await prisma.remiseria.findFirst({ where: { estado: true } })) || (await prisma.remiseria.findFirst());
        targetRemiseriaId = remDefault?.id || null;
      }

      if (!targetRemiseriaId) {
        return res.status(404).json({ success: false, message: 'Remisería no encontrada' });
      }

      const { agenciaAbierta, mensajeCierre, cierreAutomaticoFiestas } = req.body;
      const dataToUpdate: any = {};

      if (agenciaAbierta !== undefined) dataToUpdate.agenciaAbierta = Boolean(agenciaAbierta);
      if (mensajeCierre !== undefined) dataToUpdate.mensajeCierre = String(mensajeCierre);
      if (cierreAutomaticoFiestas !== undefined) dataToUpdate.cierreAutomaticoFiestas = Boolean(cierreAutomaticoFiestas);

      const updatedRemiseria = await prisma.remiseria.update({
        where: { id: targetRemiseriaId },
        data: dataToUpdate,
      });

      invalidateRemiseriaCache(updatedRemiseria.id);

      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io) {
          io.emit('agencia_estado_actualizado', {
            remiseriaId: updatedRemiseria.id,
            agenciaAbierta: updatedRemiseria.agenciaAbierta,
            mensajeCierre: updatedRemiseria.mensajeCierre,
            cierreAutomaticoFiestas: updatedRemiseria.cierreAutomaticoFiestas,
            estadoOperativo: checkAgenciaEstado(updatedRemiseria),
          });
        }
      } catch (socketErr) {
        console.warn('Aviso socket agencia_estado_actualizado:', socketErr);
      }

      return res.json({
        success: true,
        data: {
          remiseriaId: updatedRemiseria.id,
          agenciaAbierta: updatedRemiseria.agenciaAbierta,
          mensajeCierre: updatedRemiseria.mensajeCierre,
          cierreAutomaticoFiestas: updatedRemiseria.cierreAutomaticoFiestas,
          estadoOperativo: checkAgenciaEstado(updatedRemiseria),
        },
        message: updatedRemiseria.agenciaAbierta
          ? 'Central habilitada y recibiendo viajes'
          : 'Central puesta en pausa / cerrada temporalmente',
      });
    } catch (error) {
      console.error('Error actualizando estado de atención de la central:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Cotizaciones de Larga Distancia (>= 20 KM) para el Coordinador
  async getCotizacionesLargaDistanciaPendientes(req: AuthenticatedRequest, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'No se encontró una remisería asociada' });
      }

      const pendientes = await prisma.cotizacionLargaDistancia.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          estado: 'PENDIENTE_PRECIO',
        },
        orderBy: { createdAt: 'asc' },
      });

      return res.json({
        success: true,
        data: pendientes,
      });
    } catch (error) {
      console.error('Error obteniendo cotizaciones de larga distancia pendientes:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async responderCotizacionLargaDistancia(req: AuthenticatedRequest, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'No se encontró una remisería asociada' });
      }

      const { id } = req.params;
      const { precio, notasCoordinador, mandadoPagoCompra } = req.body || {};
      const precioNum = Number(precio);

      if (!Number.isFinite(precioNum) || precioNum <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Ingresá un importe válido mayor a 0 para cotizar el viaje.',
        });
      }

      const cotizacion = await prisma.cotizacionLargaDistancia.findUnique({
        where: { id },
      });

      if (!cotizacion || cotizacion.remiseriaId !== scope.remiseriaId) {
        return res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      }

      if (cotizacion.estado === 'ACEPTADA' || cotizacion.estado === 'CANCELADA') {
        return res.status(400).json({
          success: false,
          message: `La cotización ya fue ${cotizacion.estado === 'ACEPTADA' ? 'aceptada' : 'cancelada'}.`,
        });
      }

      const mandadoPagoAcordado =
        cotizacion.tipoServicio === 'MANDADO'
          ? cotizacion.mandadoPagoCompra === 'PAGO_EN_COMERCIO'
            ? 'PAGO_EN_COMERCIO'
            : mandadoPagoCompra === 'TRANSFERENCIA_CHOFER' || mandadoPagoCompra === 'RETIRAR_EFECTIVO'
            ? mandadoPagoCompra
            : mandadoPagoCompra === 'PAGO_EN_COMERCIO'
            ? 'PAGO_EN_COMERCIO'
            : cotizacion.mandadoPagoCompra || 'COORDINAR_CON_CLIENTE'
          : null;

      const precioRedondeado = Math.round(precioNum);
      const updated = await prisma.cotizacionLargaDistancia.update({
        where: { id },
        data: {
          estado: 'COTIZADA',
          precioAsignado: precioRedondeado,
          notasCoordinador: notasCoordinador ? String(notasCoordinador).trim() : null,
          ...(mandadoPagoAcordado !== null ? { mandadoPagoCompra: mandadoPagoAcordado } : {}),
          coordinadorId: req.user?.id || null,
          cotizadaEn: new Date(),
        },
      });

      try {
        const { getIO } = await import('../lib/socket');
        getIO().to(scope.remiseriaId).emit('cotizacion_larga_distancia_respondida', {
          cotizacionId: updated.id,
          remiseriaId: updated.remiseriaId,
          clienteId: updated.clienteId,
          canal: updated.canal,
          estado: updated.estado,
          precioAsignado: updated.precioAsignado,
          notasCoordinador: updated.notasCoordinador,
          origen: updated.origen,
          destino: updated.destino,
          distanciaKm: updated.distanciaKm,
          tipoServicio: updated.tipoServicio,
          mandadoPagoCompra: updated.mandadoPagoCompra,
        });
      } catch (sockErr) {
        console.warn('Socket aviso responderCotizacionLargaDistancia:', sockErr);
      }

      if (updated.canal === 'WHATSAPP' && updated.clienteTelefono) {
        try {
          const { whatsappBotService } = await import('../services/whatsappBotService');
          await whatsappBotService.notificarPrecioCotizacionLargaDistancia(updated);
        } catch (waErr) {
          console.warn('Error notificando cotización larga distancia por WhatsApp:', waErr);
        }
      } else if (updated.canal === 'APP' && updated.clienteId) {
        try {
          const { pushNotificationService } = await import('../services/pushNotificationService');
          const pushTitle =
            updated.tipoServicio === 'ENVIO'
              ? '📦 ¡Tu envío fue cotizado!'
              : updated.tipoServicio === 'MANDADO'
              ? '🛍️ ¡Tu mandado fue cotizado!'
              : '🛣️ ¡Tu viaje de larga distancia fue cotizado!';
          pushNotificationService
            .enviarACliente(updated.clienteId, {
              title: pushTitle,
              body: `${updated.origen} ➔ ${updated.destino}: $${precioRedondeado.toLocaleString('es-AR')}. Confirmalo en la app.`,
              url: updated.esReserva
                ? `/cliente/reserva?cotizacionId=${updated.id}`
                : `/cliente/app?cotizacionId=${updated.id}`,
              tag: `cotizacion-${updated.id}`,
              data: {
                cotizacionId: updated.id,
                precioAsignado: precioRedondeado,
                tipoServicio: updated.tipoServicio,
              },
            })
            .catch(() => {});
        } catch {}
      }

      return res.json({
        success: true,
        data: updated,
        message: 'Cotización guardada y notificada al cliente.',
      });
    } catch (error) {
      console.error('Error respondiendo cotización de larga distancia:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async cancelarCotizacionLargaDistancia(req: AuthenticatedRequest, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'No se encontró una remisería asociada' });
      }

      const { id } = req.params;
      const { motivo } = req.body || {};

      const cotizacion = await prisma.cotizacionLargaDistancia.findUnique({
        where: { id },
      });

      if (!cotizacion || cotizacion.remiseriaId !== scope.remiseriaId) {
        return res.status(404).json({ success: false, message: 'Cotización no encontrada' });
      }

      const motivoFinal =
        motivo && String(motivo).trim() ? String(motivo).trim() : 'Cotización cancelada por el coordinador';

      const updated = await prisma.cotizacionLargaDistancia.update({
        where: { id },
        data: {
          estado: 'CANCELADA',
          notasCoordinador: motivoFinal,
          coordinadorId: req.user?.id || null,
        },
      });

      try {
        const { getIO } = await import('../lib/socket');
        getIO().to(scope.remiseriaId).emit('cotizacion_larga_distancia_respondida', {
          cotizacionId: updated.id,
          remiseriaId: updated.remiseriaId,
          clienteId: updated.clienteId,
          canal: updated.canal,
          estado: 'CANCELADA',
          precioAsignado: null,
          notasCoordinador: motivoFinal,
          origen: updated.origen,
          destino: updated.destino,
          distanciaKm: updated.distanciaKm,
          tipoServicio: updated.tipoServicio,
          mandadoPagoCompra: updated.mandadoPagoCompra,
        });
      } catch {}

      if (updated.canal === 'WHATSAPP' && updated.clienteTelefono) {
        try {
          const { whatsappService } = await import('../services/whatsappService');
          await whatsappService.enviarTexto(
            updated.clienteTelefono,
            `❌ *Solicitud de viaje cancelada*\n\nLa central no pudo confirmar el viaje (${updated.origen} ➔ ${updated.destino}).\nMotivo: ${motivoFinal}\n\nPodés comunicarte con nuestros teléfonos fijos (2346-427637 / 2346-433000) o escribirnos *MENU* para otro pedido.`
          );
        } catch {}
      } else if (updated.canal === 'APP' && updated.clienteId) {
        try {
          const { pushNotificationService } = await import('../services/pushNotificationService');
          pushNotificationService
            .enviarACliente(updated.clienteId, {
              title: 'Cotización cancelada por la central',
              body: `${updated.origen} ➔ ${updated.destino}: ${motivoFinal}`,
              url: '/cliente/app',
              tag: `cotizacion-cancel-${updated.id}`,
            })
            .catch(() => {});
        } catch {}
      }

      return res.json({
        success: true,
        data: updated,
        message: 'Cotización cancelada.',
      });
    } catch (error) {
      console.error('Error cancelando cotización de larga distancia:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },
};
