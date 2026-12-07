import { Response } from 'express';
import { AuthenticatedRequest } from '../types';
import { getDuenioRemiseriasInfo } from '../lib/duenioLookupCache';
import { getCoordinadorByUserId } from '../lib/coordinadorLookupCache';
import { getIO } from '../lib/socket';
import {
  anularDeuda,
  DeudaCancelacionError,
  listarDeudasCentral,
  marcarDeudaCobradaEnAgencia,
} from '../services/deudaCancelacionService';

// Cargos de pasajeros (cancelación con el móvil cerca / pasajero ausente) vistos desde la central.
// Si el pasajero se acerca a pagar a la agencia, el dueño o el coordinador lo marca cobrado:
// así ningún chofer se lo vuelve a cobrar, y al chofer X se le avisa que retire la plata.

async function remiseriasPermitidas(req: AuthenticatedRequest): Promise<string[] | null> {
  const rol = req.user?.rol;
  if (rol === 'ADMIN') return null;
  if (rol === 'DUENIO') return (await getDuenioRemiseriasInfo(req.user?.id))?.remiseriaIds || [];
  if (rol === 'COORDINADOR') {
    const coord = await getCoordinadorByUserId(req.user?.id);
    return coord?.remiseriaId ? [coord.remiseriaId] : [];
  }
  return [];
}

export const deudaCancelacionCentralController = {
  async listar(req: AuthenticatedRequest, res: Response) {
    try {
      const estado = req.query.estado === 'COBRADA' ? 'COBRADA' : 'PENDIENTE';
      const busqueda = typeof req.query.q === 'string' ? req.query.q.slice(0, 60) : '';
      const deudas = await listarDeudasCentral({ remiseriaIds: await remiseriasPermitidas(req), estado, busqueda });
      res.json({ success: true, data: deudas });
    } catch (error) {
      console.error('Error listando cargos de pasajeros:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async cobrarEnAgencia(req: AuthenticatedRequest, res: Response) {
    try {
      const deuda = await marcarDeudaCobradaEnAgencia({
        deudaId: req.params.deudaId,
        userId: req.user!.id,
        remiseriaIds: await remiseriasPermitidas(req),
      });

      const monto = `$${Number(deuda.monto).toLocaleString('es-AR')}`;
      const acreedor = deuda.choferAcreedor;

      try {
        getIO().to(deuda.remiseriaId).emit('deuda_cancelacion_actualizada', {
          deudaId: deuda.id,
          estado: deuda.estado,
          choferAcreedorId: deuda.choferAcreedorId,
          choferCobradorId: null,
          cobradaEnAgencia: true,
        });
      } catch {}

      try {
        const { pushNotificationService } = await import('../services/pushNotificationService');
        pushNotificationService
          .enviarAChofer(deuda.choferAcreedorId, {
            title: `💵 La agencia cobró ${monto} a tu favor`,
            body: 'El pasajero pagó en la agencia la cancelación que te debía. Retiralo en la central y confirmalo en la app cuando lo tengas.',
            url: '/chofer/app',
            tag: `deuda-cobrada-${deuda.id}`,
            data: { deudaId: deuda.id },
          })
          .catch(() => {});
      } catch {}

      res.json({
        success: true,
        data: deuda,
        message: `Cobro de ${monto} registrado en la agencia. Le avisamos al Móvil #${acreedor.numeroChofer} (${acreedor.nombre} ${acreedor.apellido}) que lo retire.`,
      });
    } catch (error) {
      if (error instanceof DeudaCancelacionError) {
        return res.status(error.status).json({ success: false, message: error.message });
      }
      console.error('Error registrando cobro en la agencia:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Solo el dueño (la ruta exige DUENIO o ADMIN): anula un cargo que el pasajero todavía no pagó
  async anular(req: AuthenticatedRequest, res: Response) {
    try {
      const deuda = await anularDeuda({
        deudaId: req.params.deudaId,
        userId: req.user!.id,
        remiseriaIds: await remiseriasPermitidas(req),
        motivo: String(req.body?.motivo || ''),
      });

      const monto = `$${Number(deuda.monto).toLocaleString('es-AR')}`;
      try {
        const { pushNotificationService } = await import('../services/pushNotificationService');
        pushNotificationService
          .enviarAChofer(deuda.choferAcreedorId, {
            title: 'Cargo de cancelación anulado',
            body: `El dueño anuló el cargo de ${monto} que el pasajero te debía. Motivo: ${deuda.motivoAnulacion}`,
            url: '/chofer/app',
            tag: `deuda-anulada-${deuda.id}`,
          })
          .catch(() => {});
      } catch {}

      res.json({
        success: true,
        data: deuda,
        message: `Cargo de ${monto} anulado. Le avisamos al Móvil #${deuda.choferAcreedor.numeroChofer}.`,
      });
    } catch (error) {
      if (error instanceof DeudaCancelacionError) {
        return res.status(error.status).json({ success: false, message: error.message });
      }
      console.error('Error anulando cargo de pasajero:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },
};
