import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';
import { resolveRemiseriaScope } from '../lib/remiseriaScope';
import { verificarBloqueoMutuoDb } from '../lib/blockingUtils';
import { calcularVehiculosPorPasajeros } from '../lib/passengerUtils';
import { aplicarEtiquetaRetorno } from '../lib/pricingUtils';

export const coordinatorReservasController = {
  async getViajesReservados(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado',
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para el usuario',
        });
      }

      // Reservados muestra únicamente reservas de clientes particulares (excluye viajes/reservas de ART)
      const [reservas, remiseriaBase] = await Promise.all([
        prisma.reserva.findMany({
          where: {
            remiseriaId: scope.remiseriaId,
            estado: 'ACTIVA',
            artEmpresaId: null,
          },
          include: {
            chofer: {
              select: {
                id: true,
                numeroChofer: true,
                nombre: true,
                apellido: true,
                telefono: true,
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
          orderBy: {
            fechaInicio: 'asc',
          },
        }),
        prisma.remiseria.findUnique({
          where: { id: scope.remiseriaId },
          select: { latitud: true, longitud: true },
        }),
      ]);

      const cotizaciones = reservas.length
        ? await prisma.cotizacionLargaDistancia.findMany({
            where: {
              reservaId: { in: reservas.map((r) => r.id) },
              estado: 'ACEPTADA',
            },
            select: { reservaId: true, origenDetallado: true },
          })
        : [];
      const origenDetMap = new Map<string, string>();
      for (const c of cotizaciones) {
        if (c.reservaId && c.origenDetallado) origenDetMap.set(c.reservaId, c.origenDetallado);
      }

      const { calcularAnticipacionReserva } = await import('../services/reservaSchedulerService');
      const reservasConDisparo = reservas.map((r) => ({
        ...r,
        ...calcularAnticipacionReserva({
          origen: r.origen,
          horaInicio: r.horaInicio,
          remiseriaLat: remiseriaBase?.latitud,
          remiseriaLng: remiseriaBase?.longitud,
          origenDetallado: origenDetMap.get(r.id) || null,
        }),
      }));

      res.json({
        success: true,
        data: reservasConDisparo,
      });
    } catch (error) {
      console.error('Error getting reservas:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  async createReserva(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const {
        clienteNombre,
        clienteTelefono,
        clienteEmail,
        clienteId,
        choferId,
        vehiculoId,
        origen,
        destino,
        fechaInicio,
        fechaFin,
        horaInicio,
        horaFin,
        diasSemana,
        tipo,
        observaciones,
        preferenciaSexoChofer,
        conMascota,
        conSillaRuedas,
        conBaul,
        cantidadPasajeros: rawCantidadPasajeros,
        forzarBloqueo,
        conRetorno,
      } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado',
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Usuario sin remisería asociada',
        });
      }

      const choferIdLimpio =
        choferId !== undefined && choferId !== null && String(choferId).trim() !== ''
          ? String(choferId).trim()
          : null;
      let vehiculoIdFinal =
        vehiculoId !== undefined && vehiculoId !== null && String(vehiculoId).trim() !== ''
          ? String(vehiculoId).trim()
          : null;
      const clienteIdFinal =
        clienteId !== undefined && clienteId !== null && String(clienteId).trim() !== ''
          ? String(clienteId).trim()
          : null;

      if (choferIdLimpio) {
        if (!vehiculoIdFinal) {
          const chofer = await prisma.chofer.findUnique({
            where: { id: choferIdLimpio },
            select: { id: true, vehiculoId: true },
          });
          vehiculoIdFinal = chofer?.vehiculoId || null;
        }

        if (!forzarBloqueo) {
          const bloqueo = await verificarBloqueoMutuoDb({
            remiseriaId: scope.remiseriaId,
            choferId: choferIdLimpio,
            clienteId: clienteIdFinal,
            clienteTelefono: clienteTelefono || null,
          });
          if (bloqueo) {
            return res.status(409).json({
              success: false,
              code: 'BLOQUEO_MUTUO_EXISTENTE',
              message:
                'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
            });
          }
        }
      }

      const { cantidadPasajeros: cantPasReserva, cantidadVehiculos: cantVehReserva } =
        calcularVehiculosPorPasajeros(rawCantidadPasajeros);

      const reserva = await prisma.reserva.create({
        data: {
          clienteNombre,
          clienteTelefono,
          clienteEmail,
          clienteId: clienteIdFinal,
          choferId: choferIdLimpio,
          vehiculoId: vehiculoIdFinal,
          origen,
          destino,
          fechaInicio: new Date(fechaInicio),
          fechaFin: fechaFin ? new Date(fechaFin) : null,
          horaInicio,
          horaFin,
          diasSemana: diasSemana ? JSON.stringify(diasSemana) : null,
          tipo: tipo || 'UNICA',
          preferenciaSexoChofer:
            preferenciaSexoChofer === 'FEMENINO' || preferenciaSexoChofer === 'MASCULINO'
              ? preferenciaSexoChofer
              : 'INDISTINTO',
          conMascota: Boolean(conMascota),
          conSillaRuedas: Boolean(conSillaRuedas),
          conBaul: Boolean(conBaul),
          cantidadPasajeros: cantPasReserva,
          cantidadVehiculos: cantVehReserva,
          observaciones: aplicarEtiquetaRetorno(observaciones, Boolean(conRetorno)),
          remiseriaId: scope.remiseriaId,
          estado: 'ACTIVA',
        },
      });

      await prisma.appUsage.create({
        data: {
          userId: coordinadorId,
          userEmail: scope.userEmail,
          action: 'CREATE_RESERVA',
          details: JSON.stringify({ reservaId: reserva.id }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null,
        },
      });

      res.status(201).json({
        success: true,
        data: reserva,
        message: 'Reserva creada exitosamente',
      });
    } catch (error) {
      console.error('Error creating reserva:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor',
      });
    }
  },

  async updateReserva(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { id } = req.params;
      const {
        clienteNombre,
        clienteTelefono,
        clienteEmail,
        clienteId,
        choferId,
        vehiculoId,
        origen,
        destino,
        fechaInicio,
        fechaFin,
        horaInicio,
        horaFin,
        diasSemana,
        tipo,
        observaciones,
        preferenciaSexoChofer,
        conMascota,
        conSillaRuedas,
        conBaul,
        cantidadPasajeros: rawCantidadPasajeros,
        forzarBloqueo,
        conRetorno,
      } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const existente = await prisma.reserva.findFirst({
        where: { id, remiseriaId: scope.remiseriaId },
      });

      if (!existente) {
        return res.status(404).json({ success: false, message: 'Reserva no encontrada' });
      }

      const targetChoferId =
        choferId !== undefined
          ? choferId && String(choferId).trim() !== ''
            ? String(choferId).trim()
            : null
          : existente.choferId;
      const targetClienteId =
        clienteId !== undefined
          ? clienteId && String(clienteId).trim() !== ''
            ? String(clienteId).trim()
            : null
          : existente.clienteId;
      const targetClienteTelefono = clienteTelefono !== undefined ? clienteTelefono : existente.clienteTelefono;

      let resolvedVehiculoId: string | null | undefined = undefined;
      if (vehiculoId !== undefined) {
        resolvedVehiculoId = vehiculoId && String(vehiculoId).trim() !== '' ? String(vehiculoId).trim() : null;
      } else if (choferId !== undefined) {
        if (targetChoferId) {
          const chofer = await prisma.chofer.findUnique({
            where: { id: targetChoferId },
            select: { id: true, vehiculoId: true },
          });
          resolvedVehiculoId = chofer?.vehiculoId || null;
        } else {
          resolvedVehiculoId = null;
        }
      }

      if (targetChoferId && !forzarBloqueo) {
        const bloqueo = await verificarBloqueoMutuoDb({
          remiseriaId: scope.remiseriaId,
          choferId: targetChoferId,
          clienteId: targetClienteId || null,
          clienteTelefono: targetClienteTelefono || null,
        });
        if (bloqueo) {
          return res.status(409).json({
            success: false,
            code: 'BLOQUEO_MUTUO_EXISTENTE',
            message:
              'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
          });
        }
      }

      const pasajerosUpdate =
        rawCantidadPasajeros !== undefined ? calcularVehiculosPorPasajeros(rawCantidadPasajeros) : null;

      const reservaActualizada = await prisma.reserva.update({
        where: { id },
        data: {
          ...(clienteNombre !== undefined ? { clienteNombre } : {}),
          ...(clienteTelefono !== undefined ? { clienteTelefono } : {}),
          ...(clienteEmail !== undefined ? { clienteEmail } : {}),
          ...(clienteId !== undefined ? { clienteId: targetClienteId } : {}),
          ...(choferId !== undefined ? { choferId: targetChoferId } : {}),
          ...(resolvedVehiculoId !== undefined ? { vehiculoId: resolvedVehiculoId } : {}),
          ...(origen !== undefined ? { origen } : {}),
          ...(destino !== undefined ? { destino } : {}),
          ...(fechaInicio ? { fechaInicio: new Date(fechaInicio) } : {}),
          ...(fechaFin !== undefined ? { fechaFin: fechaFin ? new Date(fechaFin) : null } : {}),
          ...(horaInicio !== undefined ? { horaInicio } : {}),
          ...(horaFin !== undefined ? { horaFin: horaFin || null } : {}),
          ...(diasSemana !== undefined ? { diasSemana: diasSemana ? JSON.stringify(diasSemana) : null } : {}),
          ...(tipo !== undefined ? { tipo } : {}),
          ...(preferenciaSexoChofer !== undefined
            ? {
                preferenciaSexoChofer:
                  preferenciaSexoChofer === 'FEMENINO' || preferenciaSexoChofer === 'MASCULINO'
                    ? preferenciaSexoChofer
                    : 'INDISTINTO',
              }
            : {}),
          ...(conMascota !== undefined ? { conMascota: Boolean(conMascota) } : {}),
          ...(conSillaRuedas !== undefined ? { conSillaRuedas: Boolean(conSillaRuedas) } : {}),
          ...(conBaul !== undefined ? { conBaul: Boolean(conBaul) } : {}),
          ...(pasajerosUpdate && !pasajerosUpdate.error
            ? {
                cantidadPasajeros: pasajerosUpdate.cantidadPasajeros,
                cantidadVehiculos: pasajerosUpdate.cantidadVehiculos,
              }
            : {}),
          ...(observaciones !== undefined ? { observaciones: observaciones ?? null } : {}),
        },
      });

      res.json({
        success: true,
        data: reservaActualizada,
        message: 'Reserva actualizada exitosamente',
      });
    } catch (error) {
      console.error('Error updating reserva:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  async deleteReserva(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { id } = req.params;

      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const existente = await prisma.reserva.findFirst({
        where: { id, remiseriaId: scope.remiseriaId },
      });

      if (!existente) {
        return res.status(404).json({ success: false, message: 'Reserva no encontrada' });
      }

      await prisma.reserva.update({
        where: { id },
        data: { estado: 'CANCELADA' },
      });

      res.json({
        success: true,
        message: 'Reserva eliminada exitosamente',
      });
    } catch (error) {
      console.error('Error deleting reserva:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },
};
