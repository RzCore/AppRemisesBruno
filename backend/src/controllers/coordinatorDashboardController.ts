import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';
import bcrypt from 'bcryptjs';
import { batchDispatchService } from '../services/batchDispatchService';
import { checkAgenciaEstado } from '../services/agencyScheduleService';
import { buscarLugaresChivilcoy } from '../lib/lugaresChivilcoy';
import { calcularAjusteOrigenRemoto, calcularDistanciaRutaKm, calcularMinimoPorAnillo, calcularPrecioTarifaNormal, detectarPeajesEnRecorrido, DEFAULT_BASE_LAT, DEFAULT_BASE_LON, redondearKmArt, redondearPrecioMultiplo100, UMBRAL_LARGA_DISTANCIA_KM } from '../lib/pricingUtils';
import { calcularVehiculosPorPasajeros } from '../lib/passengerUtils';
import { calcularRutaAsfaltada } from '../lib/routingUtils';
import { hasGoogleMapsKey, searchGooglePlaces } from '../lib/googleMapsUtils';
import { verificarBloqueoMutuoDb } from '../lib/blockingUtils';
import { enviarAvisoViajeAsignadoOffline } from '../services/driverAssignmentNotificationService';
import { getLiveGpsSnapshot } from '../lib/socket';
import { getDuenioRemiseriasInfo } from '../lib/duenioLookupCache';
import { getStartOfTodayArgentina } from './liquidacionController';
import { getCoordinadorByUserId, getRemiseriaCached, invalidateRemiseriaCache } from '../lib/coordinadorLookupCache';
import { esViajeProgramado, limiteViajeVigente } from '../lib/viajesAsignados';
import { SELECT_TARIFA_EMPRESA, aplicaTarifaEmpresa, precioEmpresaParaDistancia, tarifasChofer } from '../lib/tarifaEmpresa';
import { calcularPrecioEmpresaViaje } from '../services/precioEmpresaService';

const SOLO_LETRAS_REGEX = /^[a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]+$/;

import { buscarDireccionesOsm, esResultadoOsmExacto, GEOCODE_CACHE_TTL_MS, geocodeAddressInternal, haversineDistanceKm, interpolarAlturaEnCalleChivilcoy, normalizarTextoBusqueda, searchNominatimCached } from '../services/geocodingService';
export { buscarDireccionesOsm, esResultadoOsmExacto, interpolarAlturaEnCalleChivilcoy, searchNominatimCached };

const osrmDistanceCache = new Map<string, { distanceKm: number; expiresAt: number }>();


import { resolveRemiseriaScope } from '../lib/remiseriaScope';
import { coordinatorConfigController } from './coordinatorConfigController';
import { coordinatorReportesController } from './coordinatorReportesController';
export { resolveRemiseriaScope };

export const coordinatorDashboardController = {
  // Obtener viajes en curso (incluye asignados/en camino/en curso)
  async getViajesEnCurso(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para el usuario'
        });
      }

      const viajes = await prisma.viaje.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          estado: {
            in: ['ACEPTADO', 'EN_CAMINO', 'EN_CURSO']
          }
        },
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true
                }
              }
            }
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true
            }
          },
          artEmpresa: { omit: { portalExternoPasswordEnc: true } }
        },
        orderBy: {
          fecha: 'desc'
        }
      });

      res.json({
        success: true,
        data: viajes
      });
    } catch (error) {
      console.error('Error getting viajes en curso:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener viajes finalizados y anulados (historial)
  async getViajesHistorial(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      let remiseriaId: string | null = null;
      const coordinador = await getCoordinadorByUserId(coordinadorId);
      if (coordinador) {
        remiseriaId = coordinador.remiseriaId;
      } else if ((req.user as any)?.remiseriaId) {
        remiseriaId = (req.user as any).remiseriaId;
      }

      if (!remiseriaId) {
        return res.status(404).json({
          success: false,
          message: 'Coordinador o remisería no encontrada'
        });
      }

      const { estado, fechaDesde, fechaHasta, limit, choferId, vehiculoId } = req.query;

      const whereClause: any = {
        remiseriaId,
        estado: {
          in: ['COMPLETADO', 'CANCELADO', 'IMPAGO']
        }
      };

      if (estado && typeof estado === 'string' && ['COMPLETADO', 'CANCELADO', 'IMPAGO'].includes(estado.toUpperCase())) {
        whereClause.estado = estado.toUpperCase();
      }

      if (choferId && typeof choferId === 'string' && choferId.trim() !== '') {
        whereClause.choferId = choferId.trim();
      }

      if (vehiculoId && typeof vehiculoId === 'string' && vehiculoId.trim() !== '') {
        whereClause.OR = [
          { vehiculoId: vehiculoId.trim() },
          { chofer: { vehiculo: { id: vehiculoId.trim() } } }
        ];
      }

      if (fechaDesde || fechaHasta) {
        whereClause.fecha = {};
        if (fechaDesde && typeof fechaDesde === 'string') {
          whereClause.fecha.gte = new Date(fechaDesde);
        }
        if (fechaHasta && typeof fechaHasta === 'string') {
          const hasta = new Date(fechaHasta);
          if (fechaHasta.length === 10) {
            hasta.setHours(23, 59, 59, 999);
          }
          whereClause.fecha.lte = hasta;
        }
      }

      const take = limit ? Math.min(Number(limit), 1000) : 300;

      const viajes = await prisma.viaje.findMany({
        where: whereClause,
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              numeroChofer: true,
              telefono: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true
                }
              }
            }
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true
            }
          },
          artEmpresa: { omit: { portalExternoPasswordEnc: true } }
        },
        orderBy: {
          fecha: 'desc'
        },
        take
      });

      res.json({
        success: true,
        data: viajes
      });
    } catch (error) {
      console.error('Error getting viajes historial:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener viajes sin asignar
  async getViajesSinAsignar(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para el usuario'
        });
      }

      const viajes = await prisma.viaje.findMany({
        where: {
          estado: 'PENDIENTE',
          OR: [
            { remiseriaId: scope.remiseriaId },
            { clienteId: { not: null } }
          ],
          // Los viajes de ART pendientes de días anteriores ya no le sirven al coordinador:
          // solo se muestran los de hoy (día de Argentina) en adelante.
          AND: [
            { OR: [{ artEmpresaId: null }, { fecha: { gte: getStartOfTodayArgentina() } }] }
          ]
        },
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              vehiculo: true
            }
          },
          vehiculo: true,
          artEmpresa: {
            select: {
              id: true,
              nombre: true
            }
          }
        },
        orderBy: {
          fecha: 'asc'
        }
      });

      res.json({
        success: true,
        data: viajes
      });
    } catch (error) {
      console.error('Error getting viajes sin asignar:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Asignar chofer y vehículo a un viaje pendiente
  async asignarViaje(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { id } = req.params;
      const { choferId, vehiculoId, forzarBloqueo } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      if (!choferId) {
        return res.status(400).json({
          success: false,
          message: 'Debe seleccionar un chofer para asignar el viaje'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'No se encontró una remisería asociada al usuario'
        });
      }

      const viaje = await prisma.viaje.findUnique({
        where: { id },
        include: { cliente: true }
      });

      if (!viaje) {
        return res.status(404).json({
          success: false,
          message: 'Viaje no encontrado'
        });
      }

      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        include: { vehiculo: true }
      });

      if (!chofer) {
        return res.status(404).json({
          success: false,
          message: 'Chofer no encontrado'
        });
      }

      if (!forzarBloqueo) {
        const bloqueo = await verificarBloqueoMutuoDb({
          remiseriaId: scope.remiseriaId,
          choferId: chofer.id,
          clienteId: viaje.clienteId,
          clienteTelefono: viaje.clienteTelefono || viaje.cliente?.telefono || null,
        });
        if (bloqueo) {
          return res.status(409).json({
            success: false,
            code: 'BLOQUEO_MUTUO_EXISTENTE',
            message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
          });
        }
      }

      const rolAsignador = req.user?.rol || 'COORDINADOR';
      const finalVehiculoId = vehiculoId || chofer.vehiculoId || null;
      // Tanto viajes normales como de ART se ofrecen al chofer: queda PENDIENTE hasta que
      // lo acepte o rechace (recordatorios y aviso al dueño en ofertasDirectasService).
      const updatedViaje = await prisma.viaje.update({
        where: { id },
        data: {
          choferId: chofer.id,
          vehiculoId: finalVehiculoId,
          remiseriaId: scope.remiseriaId,
          estado: 'PENDIENTE',
          asignadoPorRol: rolAsignador,
          ofertaDirectaEn: new Date(),
          ofertaRecordatorioEn: null,
          ofertaAvisoDuenioEn: null,
          clienteNombre: viaje.clienteNombre || (viaje.cliente ? `${viaje.cliente.nombre} ${viaje.cliente.apellido}` : undefined),
          clienteTelefono: viaje.clienteTelefono || viaje.cliente?.telefono || undefined,
          clienteEmail: viaje.clienteEmail || viaje.cliente?.email || undefined
        },
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true,
              isOnline: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true,
                  color: true
                }
              }
            }
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
              color: true
            }
          }
        }
      });

      await prisma.appUsage.create({
        data: {
          userId: coordinadorId,
          userEmail: scope.userEmail,
          action: rolAsignador === 'DUENIO' ? 'DUENIO_ASSIGN_VIAJE' : 'ASSIGN_VIAJE',
          details: JSON.stringify({
            viajeId: updatedViaje.id,
            choferId: chofer.id,
            vehiculoId: finalVehiculoId,
            asignadoPorRol: rolAsignador
          }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null
        }
      });

      // No se lo saca de la Tabla de espera: sale recién cuando acepta el viaje (aceptarViaje)

      const vehAsignado = updatedViaje.vehiculo || updatedViaje.chofer?.vehiculo;
      const nombreChoferAsignado = `${chofer.nombre} ${chofer.apellido}`.trim();
      const marcaAsignada = vehAsignado?.marca || 'Vehículo';
      const modeloAsignado = vehAsignado?.modelo || '';
      const colorAsignado = vehAsignado?.color || 'Color a confirmar';
      const patenteAsignada = vehAsignado?.patente || 'En trámite';
      const autoDescAsignado = `${marcaAsignada} ${modeloAsignado} - Color ${colorAsignado} (Patente ${patenteAsignada})`.trim();

      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io) {
          io.to(scope.remiseriaId).emit('viaje_asignado_directo', {
            choferId: chofer.id,
            asignadoPorRol: rolAsignador,
            viaje: updatedViaje
          });
          io.to(scope.remiseriaId).emit('viaje_estado_actualizado', {
            viajeId: updatedViaje.id,
            estado: 'PENDIENTE',
            choferId: chofer.id,
            asignadoPorRol: rolAsignador,
            esProgramadoArt: Boolean(updatedViaje.artEmpresaId),
            mensaje: 'Viaje ofrecido al chofer, pendiente de aceptación',
            viaje: updatedViaje
          });
        }
      } catch (sErr) {
        console.warn('Socket asignarViaje warning:', sErr);
      }

      // Al pasajero se le avisa recién cuando el chofer acepta en aceptarViaje.
      void nombreChoferAsignado;
      void autoDescAsignado;

      // Notificación al chofer (Push + WhatsApp/Email si desconectado o asignado por el dueño)
      const notificacionChofer = await enviarAvisoViajeAsignadoOffline({
        chofer,
        viaje: updatedViaje,
        asignadoPorRol: rolAsignador,
      });

      res.json({
        success: true,
        data: updatedViaje,
        notificacionChofer,
        message: 'Viaje enviado al chofer (pendiente de aceptación)'
      });
    } catch (error) {
      console.error('Error asignando viaje:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor al asignar el viaje'
      });
    }
  },

  // Actualizar estado de un viaje (EN_CAMINO, EN_CURSO, COMPLETADO, CANCELADO)
  async actualizarEstadoViaje(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { id } = req.params;
      const { estado } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const estadosValidos = ['PENDIENTE', 'ACEPTADO', 'EN_CAMINO', 'EN_CURSO', 'COMPLETADO', 'CANCELADO'];
      if (!estado || !estadosValidos.includes(estado)) {
        return res.status(400).json({
          success: false,
          message: 'Estado de viaje inválido'
        });
      }

      const updatedViaje = await prisma.viaje.update({
        where: { id },
        data: { estado },
        include: {
          cliente: true,
          chofer: { omit: { fotoUrl: true } },
          vehiculo: true
        }
      });

      // Notificación automática por WhatsApp al pasajero según cambio de estado
      try {
        const { whatsappBotService } = await import('../services/whatsappBotService');
        whatsappBotService.notificarCambioEstadoPasajero(updatedViaje, estado).catch(() => {});
      } catch {}

      res.json({
        success: true,
        data: updatedViaje,
        message: `Estado del viaje actualizado a ${estado}`
      });
    } catch (error) {
      console.error('Error actualizando estado de viaje:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener viajes reservados
  async getViajesReservados(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para el usuario'
        });
      }

      // Reservados muestra únicamente reservas de clientes particulares (excluye viajes/reservas de ART)
      const [reservas, remiseriaBase] = await Promise.all([
        prisma.reserva.findMany({
          where: {
            remiseriaId: scope.remiseriaId,
            estado: 'ACTIVA',
            artEmpresaId: null
          },
          include: {
            chofer: {
              select: {
                id: true,
                nombre: true,
                apellido: true,
                telefono: true
              }
            },
            vehiculo: {
              select: {
                id: true,
                patente: true,
                marca: true,
                modelo: true
              }
            }
          },
          orderBy: {
            fechaInicio: 'asc'
          }
        }),
        prisma.remiseria.findUnique({
          where: { id: scope.remiseriaId },
          select: { latitud: true, longitud: true }
        })
      ]);

      const cotizaciones = reservas.length
        ? await prisma.cotizacionLargaDistancia.findMany({
            where: {
              reservaId: { in: reservas.map((r) => r.id) },
              estado: 'ACEPTADA'
            },
            select: { reservaId: true, origenDetallado: true }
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
          origenDetallado: origenDetMap.get(r.id) || null
        })
      }));

      res.json({
        success: true,
        data: reservasConDisparo
      });
    } catch (error) {
      console.error('Error getting reservas:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Crear nuevo viaje
  async createViaje(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const {
        origen,
        destino,
        precio,
        fecha,
        clienteNombre,
        clienteTelefono,
        clienteEmail,
        clienteId,
        prioridad,
        origenDetallado,
        destinoDetallado,
        observaciones,
        choferId,
        vehiculoId,
        artEmpresaId,
        numeroSiniestro,
        metodoPago,
        preferenciaSexoChofer,
        conMascota,
        conSillaRuedas,
        conBaul,
        cantidadPasajeros: rawCantidadPasajeros,
        forzarBloqueo,
        distanciaKm: rawDistanciaKm,
        distanciaKmConPasajero: rawDistanciaKmConPasajero
      } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      let remiseriaIdFinal: string | null = coordinador?.remiseriaId || null;
      const userEmailAudit: string = coordinador?.email || req.user?.email || 'sistema@remisesbruno.com';

      // El Dueño (o Admin) también puede crear viajes desde su módulo sin depender del coordinador
      if (!remiseriaIdFinal && (req.user?.rol === 'DUENIO' || req.user?.rol === 'ADMIN')) {
        const requestedRemiseriaId = req.body?.remiseriaId ? String(req.body.remiseriaId).trim() : null;
        if (req.user.rol === 'DUENIO') {
          const duenio = await prisma.duenio.findUnique({
            where: { userId: coordinadorId },
            include: { remiserias: { select: { remiseriaId: true } } }
          });
          if (duenio) {
            const idsDuenio = duenio.remiserias.map((r) => r.remiseriaId);
            remiseriaIdFinal =
              requestedRemiseriaId && idsDuenio.includes(requestedRemiseriaId)
                ? requestedRemiseriaId
                : idsDuenio[0] || null;
          }
        } else if (requestedRemiseriaId) {
          remiseriaIdFinal = requestedRemiseriaId;
        } else {
          const primeraRem = await prisma.remiseria.findFirst({ select: { id: true } });
          remiseriaIdFinal = primeraRem?.id || null;
        }
      }

      if (!remiseriaIdFinal) {
        return res.status(404).json({
          success: false,
          message: 'No se encontró una remisería asociada al usuario'
        });
      }

      // Validar que el chofer elegido (si lo hay) pertenezca a la misma remisería
      if (choferId && String(choferId).trim() !== '') {
        const choferValido = await prisma.chofer.findFirst({
          where: { id: String(choferId).trim(), remiseriaId: remiseriaIdFinal },
          select: { id: true }
        });
        if (!choferValido) {
          return res.status(400).json({
            success: false,
            message: 'El chofer seleccionado no pertenece a esta remisería'
          });
        }
      }

      let metodoPagoFinal: 'EFECTIVO' | 'TRANSFERENCIA' | 'CUENTA_CORRIENTE' = 'EFECTIVO';
      if (metodoPago === 'CUENTA_CORRIENTE' || metodoPago === 'TRANSFERENCIA' || metodoPago === 'EFECTIVO') {
        metodoPagoFinal = metodoPago;
      } else if (clienteId) {
        const cl = await prisma.cliente.findUnique({
          where: { id: clienteId },
          select: { cuentaCorrienteHabilitada: true }
        });
        if (cl?.cuentaCorrienteHabilitada) {
          metodoPagoFinal = 'CUENTA_CORRIENTE';
        }
      }

      if (metodoPagoFinal === 'CUENTA_CORRIENTE' && !artEmpresaId) {
        if (!clienteId) {
          return res.status(400).json({
            success: false,
            message: 'Para usar Cuenta Corriente debés seleccionar o dar de alta un cliente registrado con cuenta corriente habilitada.'
          });
        }
        const clCta = await prisma.cliente.findUnique({
          where: { id: clienteId },
          select: { id: true, cuentaCorrienteHabilitada: true }
        });
        if (!clCta || !clCta.cuentaCorrienteHabilitada) {
          return res.status(400).json({
            success: false,
            message: 'El cliente seleccionado no tiene habilitada la Cuenta Corriente.'
          });
        }
      }

      let preferenciaSexoFinal = 'INDISTINTO';
      if (preferenciaSexoChofer === 'FEMENINO' || preferenciaSexoChofer === 'MASCULINO' || preferenciaSexoChofer === 'INDISTINTO') {
        preferenciaSexoFinal = preferenciaSexoChofer;
      } else if (clienteId) {
        const clPref = await prisma.cliente.findUnique({
          where: { id: clienteId },
          select: { preferenciaSexoChofer: true }
        });
        if (clPref?.preferenciaSexoChofer) {
          preferenciaSexoFinal = clPref.preferenciaSexoChofer;
        }
      }

      const { cantidadPasajeros, cantidadVehiculos } = calcularVehiculosPorPasajeros(rawCantidadPasajeros);

      // Si el coordinador seleccionó un chofer específico y no envió vehiculoId, resolver el vehículo asignado al chofer
      const choferIdLimpio = choferId && String(choferId).trim() !== '' ? String(choferId).trim() : null;
      let vehiculoIdFinal = vehiculoId && String(vehiculoId).trim() !== '' ? String(vehiculoId).trim() : null;
      let choferAsignadoObj: any = null;
      if (choferIdLimpio) {
        choferAsignadoObj = await prisma.chofer.findUnique({
          where: { id: choferIdLimpio },
          select: {
            id: true,
            nombre: true,
            apellido: true,
            telefono: true,
            email: true,
            isOnline: true,
            vehiculoId: true,
          }
        });
        if (!vehiculoIdFinal && choferAsignadoObj?.vehiculoId) {
          vehiculoIdFinal = choferAsignadoObj.vehiculoId;
        }

        if (!forzarBloqueo) {
          const bloqueo = await verificarBloqueoMutuoDb({
            remiseriaId: remiseriaIdFinal,
            choferId: choferIdLimpio,
            clienteId: clienteId || null,
            clienteTelefono: clienteTelefono || null,
          });
          if (bloqueo) {
            return res.status(409).json({
              success: false,
              code: 'BLOQUEO_MUTUO_EXISTENTE',
              message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
            });
          }
        }
      }

      const rolCreador = req.user?.rol || 'COORDINADOR';

      // Para viajes de ART con chofer asignado se mantiene ACEPTADO (programado).
      // Para viajes normales, queda en PENDIENTE:
      // - con choferId => se oferta directamente a ese chofer en su app (ASIGNADO_DIRECTO)
      // - sin choferId => entra al despacho automático del sistema (Tabla / Cercanía / Encadenado / Lotes)
      const estadoInicial = artEmpresaId && choferIdLimpio ? 'ACEPTADO' : 'PENDIENTE';
      const telefonoLimpio =
        clienteTelefono !== undefined && clienteTelefono !== null && String(clienteTelefono).trim() !== ''
          ? String(clienteTelefono).trim()
          : null;

      // Cliente empresa con tarifa pactada (cuenta corriente): precio aparte para la empresa,
      // viaje.precio queda como lo que gana el chofer
      const precioEmpresa = artEmpresaId
        ? null
        : await calcularPrecioEmpresaViaje({
            clienteId: clienteId || null,
            metodoPago: metodoPagoFinal,
            remiseriaId: remiseriaIdFinal,
            origen,
            destino,
            origenDetallado,
            destinoDetallado,
          });

      const distanciaBody = Number(rawDistanciaKmConPasajero ?? rawDistanciaKm);
      let distanciaKmConPasajeroFinal =
        Number.isFinite(distanciaBody) && distanciaBody > 0 ? Math.round(distanciaBody * 100) / 100 : 0;

      if (distanciaKmConPasajeroFinal <= 0 && origenDetallado && destinoDetallado) {
        const parseCoords = (raw: string) => {
          const parts = String(raw).split(',').map((s) => Number(s.trim()));
          return parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])
            ? { lat: parts[0], lon: parts[1] }
            : null;
        };
        const coordsO = parseCoords(origenDetallado);
        const coordsD = parseCoords(destinoDetallado);
        if (coordsO && coordsD) {
          try {
            const rutaKm = await calcularDistanciaRutaKm(coordsO.lat, coordsO.lon, coordsD.lat, coordsD.lon);
            if (Number.isFinite(rutaKm) && rutaKm > 0) {
              distanciaKmConPasajeroFinal = Math.round(rutaKm * 100) / 100;
            }
          } catch {}
        }
      }

      let precioViajeFinal = parseFloat(precio) || 0;
      if (!artEmpresaId && precioViajeFinal <= 0) {
        const remTarifa = await prisma.remiseria.findUnique({
          where: { id: remiseriaIdFinal },
          select: { bajadaBandera: true, valorKm: true, valorKmRuta: true }
        });
        const bajada = Number(remTarifa?.bajadaBandera) || 3500;
        const vKm = Number(remTarifa?.valorKm) || 1300;
        const vKmRuta = remTarifa?.valorKmRuta ?? Math.round(vKm * 0.75);
        const distCalc = distanciaKmConPasajeroFinal > 0 ? distanciaKmConPasajeroFinal : 1;
        const calcFallback = calcularPrecioTarifaNormal({
          distanciaFacturableKm: distCalc,
          bajadaBandera: bajada,
          valorKm: vKm,
          valorKmRuta: vKmRuta,
        });
        precioViajeFinal = Math.max(bajada, calcFallback.precio);
      }

      const viaje = await prisma.viaje.create({
        data: {
          origen,
          destino,
          precio: precioViajeFinal,
          ...(precioEmpresa !== null ? { precioEmpresa } : {}),
          fecha: new Date(fecha),
          clienteNombre,
          clienteTelefono: telefonoLimpio,
          clienteEmail,
          clienteId: clienteId || null,
          prioridad: prioridad || 'NORMAL',
          preferenciaSexoChofer: preferenciaSexoFinal,
          conMascota: Boolean(conMascota),
          conSillaRuedas: Boolean(conSillaRuedas),
          conBaul: Boolean(conBaul),
          cantidadPasajeros,
          cantidadVehiculos,
          metodoPago: metodoPagoFinal,
          origenDetallado,
          destinoDetallado,
          distanciaKmConPasajero: distanciaKmConPasajeroFinal,
          observaciones,
          choferId: choferIdLimpio,
          vehiculoId: vehiculoIdFinal,
          artEmpresaId: artEmpresaId || null,
          numeroSiniestro: numeroSiniestro ? String(numeroSiniestro).trim() : null,
          remiseriaId: remiseriaIdFinal,
          estado: estadoInicial,
          ...(estadoInicial === 'ACEPTADO' ? { aceptadoEn: new Date() } : {}),
          asignadoPorRol: choferIdLimpio ? rolCreador : null,
          // Asignado por la central a un chofer: queda en cola esperando que acepte o rechace
          ...(choferIdLimpio && !artEmpresaId ? { ofertaDirectaEn: new Date() } : {})
        },
        include: {
          cliente: true,
          artEmpresa: { omit: { portalExternoPasswordEnc: true } },
          chofer: { omit: { fotoUrl: true } },
          vehiculo: true
        }
      });

      // Emitir socket en tiempo real para que los choferes (o el chofer específico elegido) reciban el viaje al instante
      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io && !artEmpresaId) {
          io.to(remiseriaIdFinal).emit('nuevo_viaje_recibido', viaje);
          if (choferIdLimpio) {
            io.to(remiseriaIdFinal).emit('viaje_asignado', {
              choferId: choferIdLimpio,
              asignadoPorRol: rolCreador,
              viaje
            });
            io.to(remiseriaIdFinal).emit('viaje_estado_actualizado', {
              viajeId: viaje.id,
              estado: viaje.estado,
              choferId: choferIdLimpio,
              asignadoPorRol: rolCreador,
              viaje
            });
          }
        }
      } catch {}

      let notificacionChofer = null;
      if (choferIdLimpio && choferAsignadoObj) {
        notificacionChofer = await enviarAvisoViajeAsignadoOffline({
          chofer: choferAsignadoObj,
          viaje,
          asignadoPorRol: rolCreador,
        });
      }

      // Track the action
      await prisma.appUsage.create({
        data: {
          userId: coordinadorId,
          userEmail: userEmailAudit,
          action: req.user?.rol === 'DUENIO' ? 'DUENIO_CREATE_VIAJE' : 'CREATE_VIAJE',
          details: JSON.stringify({ viajeId: viaje.id, choferId: choferIdLimpio, asignadoPorRol: choferIdLimpio ? rolCreador : null }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null
        }
      });

      res.status(201).json({
        success: true,
        data: viaje,
        notificacionChofer,
        message: 'Viaje creado exitosamente'
      });
    } catch (error) {
      console.error('Error creating viaje:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Registrar cliente rápido (al vuelo)
  async createCliente(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const {
        nombre,
        apellido,
        dni,
        telefono,
        email,
        direccion,
        cuentaCorrienteHabilitada,
        remiseriaId: rawRemiseriaId
      } = req.body;

      if (!nombre || !apellido || !dni || !telefono) {
        return res.status(400).json({
          success: false,
          message: 'Campos requeridos faltantes (nombre, apellido, dni, telefono)'
        });
      }

      const direccionFinal = String(direccion || '').trim() || 'Sin especificar';

      const cleanDni = String(dni).replace(/\D/g, '');
      const cleanTel = String(telefono).replace(/\D/g, '');
      const cleanNombre = String(nombre).trim();
      const cleanApellido = String(apellido).trim();

      if (!/^\d{7,8}$/.test(cleanDni)) {
        return res.status(400).json({
          success: false,
          message: 'El DNI debe contener únicamente números (7 u 8 dígitos)'
        });
      }

      if (cleanNombre.length < 2 || !SOLO_LETRAS_REGEX.test(cleanNombre)) {
        return res.status(400).json({
          success: false,
          message: 'El nombre solo puede contener letras'
        });
      }

      if (cleanApellido.length < 2 || !SOLO_LETRAS_REGEX.test(cleanApellido)) {
        return res.status(400).json({
          success: false,
          message: 'El apellido solo puede contener letras'
        });
      }

      if (!/^\d{8,15}$/.test(cleanTel)) {
        return res.status(400).json({
          success: false,
          message: 'El teléfono debe contener únicamente números (al menos 8 dígitos)'
        });
      }

      // Verificar si ya existe un cliente con ese DNI
      const existingCliente = await prisma.cliente.findUnique({
        where: { dni: cleanDni }
      });

      if (existingCliente) {
        return res.status(400).json({
          success: false,
          message: 'El DNI ya está registrado en el sistema'
        });
      }

      // Generar email único si no se provee o verificar el existente
      let finalEmail = email;
      if (!finalEmail) {
        finalEmail = `${cleanDni}@appremises.com`;
      }

      const existingUser = await prisma.user.findUnique({
        where: { email: finalEmail }
      });

      if (existingUser) {
        finalEmail = `${cleanDni}-${Date.now()}@appremises.com`;
      }

      // Password por defecto
      const passwordHash = await bcrypt.hash('RemisDefault123!', 10);

      // Crear el registro de User
      const user = await prisma.user.create({
        data: {
          email: finalEmail,
          passwordHash,
          rol: 'CLIENTE',
          activo: true
        }
      });

      let remiseriaIdCliente: string | null = rawRemiseriaId ? String(rawRemiseriaId).trim() : null;
      if (!remiseriaIdCliente) {
        const coord = await getCoordinadorByUserId(coordinadorId);
        remiseriaIdCliente = coord?.remiseriaId || null;
      }
      if (!remiseriaIdCliente && req.user?.rol === 'DUENIO') {
        const duenio = await prisma.duenio.findUnique({
          where: { userId: coordinadorId },
          include: { remiserias: { select: { remiseriaId: true } } }
        });
        remiseriaIdCliente = duenio?.remiserias?.[0]?.remiseriaId || null;
      }

      const puedeHabilitarCtaCte = req.user?.rol === 'DUENIO' || req.user?.rol === 'ADMIN';

      // Crear el registro de Cliente
      const cliente = await prisma.cliente.create({
        data: {
          nombre: cleanNombre,
          apellido: cleanApellido,
          dni: cleanDni,
          telefono: cleanTel,
          email: finalEmail,
          direccion: direccionFinal,
          fechaNacimiento: new Date('1990-01-01'), // Fecha por defecto
          activo: true,
          userId: user.id,
          ...(remiseriaIdCliente ? { remiseriaId: remiseriaIdCliente } : {}),
          ...(puedeHabilitarCtaCte && cuentaCorrienteHabilitada !== undefined
            ? { cuentaCorrienteHabilitada: Boolean(cuentaCorrienteHabilitada) }
            : {})
        }
      });

      res.status(201).json({
        success: true,
        data: cliente,
        message: 'Cliente registrado exitosamente'
      });
    } catch (error) {
      console.error('Error creating cliente:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Calcular precio estimado basado en origen, destino y tarifas de la remisería
  async calcularPrecio(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { origen, destino, latOrigen, lonOrigen, latDestino, lonDestino, artEmpresaId, clienteId, esViajeLocal, cobrarDesdeBase } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      if (!origen || !destino) {
        return res.status(400).json({
          success: false,
          message: 'Origen y destino son requeridos'
        });
      }

      const coordinador = await prisma.coordinador.findFirst({
        where: { userId: coordinadorId },
        include: { remiseria: true }
      });

      let remiseriaActual = coordinador?.remiseria || null;
      const esDuenioSolicitante = req.user?.rol === 'DUENIO';

      if (!remiseriaActual && (esDuenioSolicitante || req.user?.rol === 'ADMIN')) {
        const requestedRemiseriaId = req.body?.remiseriaId ? String(req.body.remiseriaId).trim() : null;
        if (esDuenioSolicitante) {
          const duenio = await prisma.duenio.findUnique({
            where: { userId: coordinadorId },
            include: { remiserias: { include: { remiseria: true } } }
          });
          const match = requestedRemiseriaId
            ? duenio?.remiserias?.find((r) => r.remiseriaId === requestedRemiseriaId)?.remiseria
            : null;
          remiseriaActual = match || duenio?.remiserias?.[0]?.remiseria || null;
        } else if (requestedRemiseriaId) {
          remiseriaActual = await prisma.remiseria.findUnique({ where: { id: requestedRemiseriaId } });
        } else {
          remiseriaActual = await prisma.remiseria.findFirst();
        }
      }

      if (!remiseriaActual) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para el usuario'
        });
      }

      const rawValorKm = remiseriaActual?.valorKm;
      const rawBajadaBandera = remiseriaActual?.bajadaBandera;
      let valorKm = rawValorKm && rawValorKm > 0 ? rawValorKm : 1300;
      let bajadaBandera = rawBajadaBandera && rawBajadaBandera > 0 ? rawBajadaBandera : 3500;
      let artEmpresaAplicada: any = null;

      // Si se especificó una ART / Empresa:
      // CONFIDENCIALIDAD TOTAL: Al chofer y coordinador solo se les liquida:
      // O la tarifa especial acordada con el chofer, o la lista normal de precios.
      // El precio acordado entre el dueño y la ART nunca se divulga.
      let artObj: any = null;
      if (artEmpresaId) {
        const art = await prisma.artEmpresa.findUnique({
          where: { id: artEmpresaId }
        });
        if (art && art.activo) {
          artObj = art;
          artEmpresaAplicada = {
            id: art.id,
            nombre: art.nombre
          };
          if (art.pagaChoferTipo === 'PERSONALIZADO' && art.choferPrecioTramo && art.choferPrecioTramo > 0) {
            bajadaBandera = art.choferPrecioTramo;
            if (art.choferValorKm && art.choferValorKm > 0) {
              valorKm = art.choferValorKm;
            }
          }
          // Si pagaChoferTipo es 'LISTA_NORMAL', se mantiene la tarifa normal de la remisería
        }
      }

      // Cliente empresa con tarifa pactada por el dueño (igual que las ART): el precio del viaje es
      // lo que gana el chofer (tarifa especial del chofer o lista normal). El precio de la empresa
      // solo se le devuelve al dueño (precioEmpresaEstimado) y se guarda aparte al crear el viaje.
      let clienteTarifaAplicada: any = null;
      let clienteEmpresaObj: any = null;
      const bajadaBanderaRemiseria = bajadaBandera;
      const valorKmRemiseria = valorKm;
      if (!artEmpresaId && clienteId) {
        const clienteObj = await prisma.cliente.findUnique({
          where: { id: clienteId },
          select: { id: true, ...SELECT_TARIFA_EMPRESA }
        });
        if (clienteObj && aplicaTarifaEmpresa(clienteObj)) {
          clienteEmpresaObj = clienteObj;
          const tarifaChofer = tarifasChofer(clienteObj);
          if (tarifaChofer) {
            clienteTarifaAplicada = { id: clienteObj.id, tipoTarifa: 'PERSONALIZADA' };
            if (tarifaChofer.bajadaBandera) bajadaBandera = tarifaChofer.bajadaBandera;
            if (tarifaChofer.valorKm) valorKm = tarifaChofer.valorKm;
          }
        }
      }

      let distanciaKm = 0;
      let calculatedViaRoute = false;

      let finalLatOrigen = latOrigen ? parseFloat(latOrigen.toString()) : undefined;
      let finalLonOrigen = lonOrigen ? parseFloat(lonOrigen.toString()) : undefined;
      let finalLatDestino = latDestino ? parseFloat(latDestino.toString()) : undefined;
      let finalLonDestino = lonDestino ? parseFloat(lonDestino.toString()) : undefined;

      // Si faltan coordenadas pero tenemos los textos de las direcciones, geocodificamos automáticamente
      if ((!finalLatOrigen || !finalLonOrigen) && origen) {
        const geoO = await geocodeAddressInternal(origen);
        if (geoO) {
          finalLatOrigen = geoO.lat;
          finalLonOrigen = geoO.lon;
        }
      }

      if ((!finalLatDestino || !finalLonDestino) && destino && destino.toLowerCase() !== 'a convenir') {
        const geoD = await geocodeAddressInternal(destino);
        if (geoD) {
          finalLatDestino = geoD.lat;
          finalLonDestino = geoD.lon;
        }
      }

      // Si tenemos las coordenadas de origen y destino, calculamos por OSRM (con caché en memoria) o Haversine
      if (finalLatOrigen && finalLonOrigen && finalLatDestino && finalLonDestino) {
        const routeKey = `${finalLatOrigen.toFixed(4)},${finalLonOrigen.toFixed(4)}->${finalLatDestino.toFixed(4)},${finalLonDestino.toFixed(4)}`;
        const cachedRoute = osrmDistanceCache.get(routeKey);
        if (cachedRoute && cachedRoute.expiresAt > Date.now()) {
          distanciaKm = cachedRoute.distanceKm;
          calculatedViaRoute = true;
        } else {
          const rutaAsf = await calcularRutaAsfaltada(
            [
              { lat: finalLatOrigen, lon: finalLonOrigen },
              { lat: finalLatDestino, lon: finalLonDestino },
            ],
            { includeGeometry: false, timeoutMs: 2500 }
          );
          if (rutaAsf && rutaAsf.distanciaKm >= 0) {
            distanciaKm = rutaAsf.distanciaKm;
            calculatedViaRoute = true;
            if (osrmDistanceCache.size >= 1500) {
              const oldestKey = osrmDistanceCache.keys().next().value;
              if (oldestKey) osrmDistanceCache.delete(oldestKey);
            }
            osrmDistanceCache.set(routeKey, {
              distanceKm: distanciaKm,
              expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS,
            });
          }
        }

        if (!calculatedViaRoute) {
          const distLineal = haversineDistanceKm(finalLatOrigen, finalLonOrigen, finalLatDestino, finalLonDestino);
          distanciaKm = Math.round(distLineal * 1.3 * 10) / 10;
          calculatedViaRoute = true;
        }
      }

      // Si el destino es "a convenir" o no se pudo geolocalizar, estimamos viaje urbano base
      if (!calculatedViaRoute) {
        if (!destino || destino.toLowerCase() === 'a convenir') {
          distanciaKm = 1.0;
        } else {
          distanciaKm = 2.5; // Distancia urbana estándar promedio
        }
      }

      const esLocalArt = Boolean(artObj && esViajeLocal === true);
      const usarDesdeBase = Boolean(cobrarDesdeBase === true);

      let distanciaFacturable = distanciaKm;
      let distBaseAOrigenKm = 0;
      let ajusteRemoto: any = { esOrigenRemoto: false, kmAproximacion: 0, distanciaFacturableKm: distanciaKm };

      if (!esLocalArt && usarDesdeBase && finalLatOrigen && finalLonOrigen) {
        // Cobrar desde la base hasta el destino (Base -> Origen + Origen -> Destino)
        const baseLat = typeof remiseriaActual?.latitud === 'number' ? remiseriaActual.latitud : DEFAULT_BASE_LAT;
        const baseLon = typeof remiseriaActual?.longitud === 'number' ? remiseriaActual.longitud : DEFAULT_BASE_LON;
        distBaseAOrigenKm = await calcularDistanciaRutaKm(baseLat, baseLon, finalLatOrigen, finalLonOrigen);
        distanciaFacturable = Math.round((distBaseAOrigenKm + distanciaKm) * 10) / 10;
        ajusteRemoto = {
          esOrigenRemoto: true,
          kmAproximacion: distBaseAOrigenKm,
          distanciaFacturableKm: distanciaFacturable
        };
      } else if (!esLocalArt) {
        // Ajuste automático por origen fuera del radio urbano de la base (ej. pasajero en Alberti pidiendo móvil desde Chivilcoy)
        ajusteRemoto = await calcularAjusteOrigenRemoto({
          distanciaViajeKm: distanciaKm,
          latOrigen: finalLatOrigen,
          lonOrigen: finalLonOrigen,
          latDestino: finalLatDestino,
          lonDestino: finalLonDestino,
          baseLat: remiseriaActual?.latitud,
          baseLon: remiseriaActual?.longitud,
        });
        distanciaFacturable = ajusteRemoto.distanciaFacturableKm;
      }

      if (artObj && !esLocalArt) {
        distanciaFacturable = redondearKmArt(distanciaFacturable);
      }

      let precioEstimado = bajadaBandera;
      if (artObj && esViajeLocal !== undefined) {
        if (esLocalArt) {
          // Viaje Local ART: tarifa fija independientemente de la distancia
          if (artObj.pagaChoferTipo === 'PERSONALIZADO' && artObj.choferPrecioTramo && artObj.choferPrecioTramo > 0) {
            precioEstimado = artObj.choferPrecioTramo;
          } else {
            precioEstimado = bajadaBandera;
          }
        } else {
          // Viaje NO Local ART: se cobra por km recorrido redondeado (>0.5 arriba, <=0.5 abajo)
          if (artObj.pagaChoferTipo === 'PERSONALIZADO' && artObj.choferValorKm && artObj.choferValorKm > 0) {
            precioEstimado = Math.round(distanciaFacturable * artObj.choferValorKm);
          } else {
            precioEstimado = Math.round(distanciaFacturable * valorKm);
          }
        }
      } else {
        // Fórmula estándar de remisería:
        // - < 20 km (o tarifa personalizada de cliente): bajada de bandera + (km - 1) * valorKm
        // - >= 20 km (tarifa normal): km * valorKmRuta (sin bajada de bandera)
        const esTarifaPersonalizadaCliente = Boolean(
          clienteTarifaAplicada && clienteTarifaAplicada.tipoTarifa === 'PERSONALIZADA'
        );
        const { precio: precioNormal } = calcularPrecioTarifaNormal({
          distanciaFacturableKm: distanciaFacturable,
          bajadaBandera,
          valorKm,
          valorKmRuta: remiseriaActual?.valorKmRuta,
          esTarifaPersonalizada: esTarifaPersonalizadaCliente,
        });
        const minimoAnillo = calcularMinimoPorAnillo({
          latOrigen: finalLatOrigen,
          lonOrigen: finalLonOrigen,
          baseLat: remiseriaActual?.latitud,
          baseLon: remiseriaActual?.longitud,
          bajadaBandera,
          anillo2RadioKm: remiseriaActual?.anillo2RadioKm,
          anillo2RecargoPorcentaje: remiseriaActual?.anillo2RecargoPorcentaje,
          anillo3RadioKm: remiseriaActual?.anillo3RadioKm,
          anillo3RecargoPorcentaje: remiseriaActual?.anillo3RecargoPorcentaje,
          esTarifaPersonalizada: esTarifaPersonalizadaCliente,
        });
        precioEstimado = Math.max(precioNormal, minimoAnillo.precioMinimo);
      }

      const tienePeajes = detectarPeajesEnRecorrido({
        latOrigen: finalLatOrigen,
        lonOrigen: finalLonOrigen,
        latDestino: finalLatDestino,
        lonDestino: finalLonDestino,
        distanciaKm: distanciaFacturable,
      });

      // Precio confidencial ART (solo se devuelve al DUENIO)
      let precioArtEstimado: number | undefined = undefined;
      if (esDuenioSolicitante && artObj) {
        precioArtEstimado = esLocalArt
          ? (artObj.precioTramo || 0)
          : Math.round(distanciaFacturable * (artObj.valorKm || 0));
      }

      // Precio confidencial del cliente empresa (solo se devuelve al DUENIO)
      let precioEmpresaEstimado: number | undefined = undefined;
      if (esDuenioSolicitante && clienteEmpresaObj) {
        precioEmpresaEstimado = precioEmpresaParaDistancia(clienteEmpresaObj, distanciaFacturable, {
          bajadaBanderaDefault: bajadaBanderaRemiseria,
          valorKmDefault: valorKmRemiseria,
        });
      }

      const esLargaDistancia =
        distanciaFacturable >= UMBRAL_LARGA_DISTANCIA_KM ||
        distanciaKm >= UMBRAL_LARGA_DISTANCIA_KM;

      res.json({
        success: true,
        data: {
          origen,
          destino,
          distanciaKm: distanciaFacturable,
          distanciaViajeKm: distanciaKm,
          esLargaDistancia,
          distBaseAOrigenKm,
          esViajeLocal: esLocalArt,
          cobrarDesdeBase: usarDesdeBase,
          esOrigenRemoto: ajusteRemoto.esOrigenRemoto,
          kmAproximacion: ajusteRemoto.kmAproximacion,
          precio: precioEstimado,
          precioEstimado,
          precioSugerido: precioEstimado,
          ...(precioArtEstimado !== undefined ? { precioArtEstimado } : {}),
          ...(precioEmpresaEstimado !== undefined ? { precioEmpresaEstimado } : {}),
          bajadaBandera,
          valorKm,
          valorKmRuta: remiseriaActual?.valorKmRuta || 900,
          tienePeajes,
          calculatedViaRoute,
          artEmpresa: artEmpresaAplicada,
          esTarifaArt: !!artEmpresaAplicada,
          coords: {
            origen: finalLatOrigen && finalLonOrigen ? { lat: finalLatOrigen, lon: finalLonOrigen } : null,
            destino: finalLatDestino && finalLonDestino ? { lat: finalLatDestino, lon: finalLonDestino } : null
          }
        }
      });
    } catch (error) {
      console.error('Error al calcular precio estimado:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Geocodificación de direcciones (direcciones confirmadas + lugares conocidos + OSM + Google)
  async geocode(req: Request, res: Response) {
    try {
      const q = String(req.query.q || '').trim();
      if (!q) {
        return res.status(400).json({
          success: false,
          message: 'Query es requerido'
        });
      }

      const [confirmadas, principal] = await Promise.all([
        import('../services/direccionesConfirmadasService')
          .then(({ buscarDireccionesConfirmadas }) => buscarDireccionesConfirmadas(q, 2))
          .catch(() => []),
        searchNominatimCached(q, 5),
      ]);
      const vistas = new Set(confirmadas.map((c: any) => normalizarTextoBusqueda(c.display_name)));
      const data = [
        ...confirmadas,
        ...(principal || []).filter((r: any) => !vistas.has(normalizarTextoBusqueda(r?.display_name || ''))),
      ].slice(0, 5);

      res.json({
        success: true,
        data
      });
    } catch (error) {
      console.error('Error en geocodificación:', error);
      res.status(500).json({
        success: false,
        message: 'Error al buscar direcciones en el mapa'
      });
    }
  },

  // Crear nueva reserva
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
        distanciaKm: rawDistanciaKm,
        distanciaKmConPasajero: rawDistanciaKmConPasajero
      } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Usuario sin remisería asociada'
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
            select: { id: true, vehiculoId: true }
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
              message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
            });
          }
        }
      }

      const { cantidadPasajeros: cantPasReserva, cantidadVehiculos: cantVehReserva } = calcularVehiculosPorPasajeros(rawCantidadPasajeros);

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
          observaciones,
          remiseriaId: scope.remiseriaId,
          estado: 'ACTIVA'
        }
      });

      // Track the action
      await prisma.appUsage.create({
        data: {
          userId: coordinadorId,
          userEmail: scope.userEmail,
          action: 'CREATE_RESERVA',
          details: JSON.stringify({ reservaId: reserva.id }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null
        }
      });

      res.status(201).json({
        success: true,
        data: reserva,
        message: 'Reserva creada exitosamente'
      });
    } catch (error) {
      console.error('Error creating reserva:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Actualizar reserva existente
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
        distanciaKm: rawDistanciaKm,
        distanciaKmConPasajero: rawDistanciaKmConPasajero
      } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const existente = await prisma.reserva.findFirst({
        where: { id, remiseriaId: scope.remiseriaId }
      });

      if (!existente) {
        return res.status(404).json({ success: false, message: 'Reserva no encontrada' });
      }

      const targetChoferId =
        choferId !== undefined
          ? (choferId && String(choferId).trim() !== '' ? String(choferId).trim() : null)
          : existente.choferId;
      const targetClienteId =
        clienteId !== undefined
          ? (clienteId && String(clienteId).trim() !== '' ? String(clienteId).trim() : null)
          : existente.clienteId;
      const targetClienteTelefono =
        clienteTelefono !== undefined ? clienteTelefono : existente.clienteTelefono;

      let resolvedVehiculoId: string | null | undefined = undefined;
      if (vehiculoId !== undefined) {
        resolvedVehiculoId =
          vehiculoId && String(vehiculoId).trim() !== '' ? String(vehiculoId).trim() : null;
      } else if (choferId !== undefined) {
        if (targetChoferId) {
          const chofer = await prisma.chofer.findUnique({
            where: { id: targetChoferId },
            select: { id: true, vehiculoId: true }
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
            message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
          });
        }
      }

      const pasajerosUpdate =
        rawCantidadPasajeros !== undefined
          ? calcularVehiculosPorPasajeros(rawCantidadPasajeros)
          : null;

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
                    : 'INDISTINTO'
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
        }
      });

      res.json({
        success: true,
        data: reservaActualizada,
        message: 'Reserva actualizada exitosamente'
      });
    } catch (error) {
      console.error('Error updating reserva:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Eliminar / cancelar reserva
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
        where: { id, remiseriaId: scope.remiseriaId }
      });

      if (!existente) {
        return res.status(404).json({ success: false, message: 'Reserva no encontrada' });
      }

      await prisma.reserva.update({
        where: { id },
        data: { estado: 'CANCELADA' }
      });

      res.json({
        success: true,
        message: 'Reserva eliminada exitosamente'
      });
    } catch (error) {
      console.error('Error deleting reserva:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Obtener vehículos en tiempo real
  async getVehiculosTiempoReal(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);

      if (!scope) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para el usuario'
        });
      }

      const gpsSnapshot = getLiveGpsSnapshot();

      const parseEnPausa = (obs?: string | null): boolean => {
        if (!obs || !obs.startsWith('{')) return false;
        try {
          const parsed = JSON.parse(obs);
          return Boolean(parsed?.enPausa);
        } catch {
          return false;
        }
      };

      const vehiculos = await prisma.vehiculo.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          estado: 'ACTIVO'
        },
        include: {
          choferes: {
            where: { estado: 'ACTIVO' },
            select: {
              id: true,
              numeroChofer: true,
              nombre: true,
              apellido: true,
              telefono: true,
              isOnline: true,
              esFranquero: true,
              observaciones: true,
              turnos: {
                where: { activo: true },
                select: { id: true }
              }
            }
          }
        }
      });

      // También traer choferes activos con turno activo/pausado y sin vehículo asignado
      const choferesSinVehiculo = await prisma.chofer.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          estado: 'ACTIVO',
          vehiculoId: null,
          OR: [
            { isOnline: true },
            { turnos: { some: { activo: true } } }
          ]
        },
        include: {
          turnos: {
            where: { activo: true },
            select: { id: true }
          }
        }
      });

      const viajesActivosFlota = await prisma.viaje.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          OR: [
            { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
            { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }
          ]
        },
        select: { choferId: true, vehiculoId: true }
      });
      const choferesEnViajeSet = new Set(viajesActivosFlota.map(v => v.choferId).filter(Boolean));
      const vehiculosEnViajeSet = new Set(viajesActivosFlota.map(v => v.vehiculoId).filter(Boolean));

      // Solo incluir vehículos que tengan al menos un chofer con turno activo o pausado (o en viaje)
      const vehiculosConEstado = vehiculos
        .map(v => {
          const choferesActivosEnTurno = (v.choferes || []).filter(
            c => c.isOnline || (c.turnos && c.turnos.length > 0) || choferesEnViajeSet.has(c.id)
          );
          if (choferesActivosEnTurno.length === 0 && !vehiculosEnViajeSet.has(v.id)) {
            return null;
          }

          // Priorizar el chofer que actualmente está operando este vehículo compartido:
          // 1) En viaje activo, 2) Online ahora (no pausado), 3) Online en pausa / turno activo, 4) Titular
          const choferesOrdenados = [...choferesActivosEnTurno].sort((a, b) => {
            const score = (c: typeof a) =>
              (choferesEnViajeSet.has(c.id) ? 8 : 0) +
              (c.isOnline && !parseEnPausa(c.observaciones) ? 4 : 0) +
              (c.isOnline || (c.turnos && c.turnos.length > 0) ? 2 : 0) +
              (!c.esFranquero ? 1 : 0);
            return score(b) - score(a);
          });
          const choferAsig = choferesOrdenados[0];
          const estaEnViaje =
            vehiculosEnViajeSet.has(v.id) ||
            choferesOrdenados.some(c => choferesEnViajeSet.has(c.id));
          const estaEnPausa = choferAsig ? parseEnPausa(choferAsig.observaciones) : false;

          const liveGps =
            gpsSnapshot.byVehiculo[v.id] ||
            (choferAsig ? gpsSnapshot.byChofer[choferAsig.id] : undefined);

          return {
            ...v,
            latitud: liveGps ? liveGps.lat : v.latitud,
            longitud: liveGps ? liveGps.lng : v.longitud,
            velocidadKmh: liveGps?.velocidadKmh ?? null,
            ultimaUbicacion: liveGps ? liveGps.ultimaActualizacion : v.ultimaUbicacion,
            choferes: choferesOrdenados,
            choferActivo: choferAsig || null,
            enViaje: Boolean(estaEnViaje),
            enPausa: Boolean(!estaEnViaje && estaEnPausa),
            estadoOperativo: estaEnViaje ? 'en_viaje' : (estaEnPausa ? 'en_pausa' : 'disponible')
          };
        })
        .filter((v): v is NonNullable<typeof v> => v !== null);

      const choferesMapeados = choferesSinVehiculo.map(c => {
        const estaEnViaje = choferesEnViajeSet.has(c.id);
        const estaEnPausa = !estaEnViaje && parseEnPausa(c.observaciones);
        const liveGps = gpsSnapshot.byChofer[c.id];
        return {
          id: c.id,
          patente: 'Auto Propio',
          marca: 'Chofer',
          modelo: 'Móvil',
          anio: 2024,
          color: 'Azul',
          tipo: 'Auto',
          capacidad: 4,
          estado: 'ACTIVO' as const,
          enViaje: Boolean(estaEnViaje),
          enPausa: Boolean(estaEnPausa),
          estadoOperativo: estaEnViaje ? 'en_viaje' : (estaEnPausa ? 'en_pausa' : 'disponible'),
          propietario: `${c.nombre} ${c.apellido}`,
          latitud: liveGps ? liveGps.lat : null,
          longitud: liveGps ? liveGps.lng : null,
          velocidadKmh: liveGps?.velocidadKmh ?? null,
          ultimaUbicacion: liveGps ? liveGps.ultimaActualizacion : null,
          remiseriaId: scope.remiseriaId,
          observaciones: estaEnViaje ? 'En viaje activo' : (estaEnPausa ? 'Turno en pausa' : 'Chofer conectado'),
          choferes: [{
            id: c.id,
            nombre: c.nombre,
            apellido: c.apellido,
            numeroChofer: c.numeroChofer,
            telefono: c.telefono,
            isOnline: c.isOnline
          }]
        };
      });

      res.json({
        success: true,
        data: [...vehiculosConEstado, ...choferesMapeados],
        remiseria: scope.remiseria ? {
          id: scope.remiseria.id,
          nombreFantasia: scope.remiseria.nombreFantasia,
          razonSocial: scope.remiseria.razonSocial,
          cuit: scope.remiseria.cuit,
          direccion: scope.remiseria.direccion,
          telefono: scope.remiseria.telefono,
          latitud: scope.remiseria.latitud,
          longitud: scope.remiseria.longitud,
        } : null
      });
    } catch (error) {
      console.error('Error getting vehiculos tiempo real:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener los datos y ubicación de la remisería del coordinador
  async getMiRemiseria(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope || !scope.remiseria) {
        return res.status(404).json({
          success: false,
          message: 'Remisería no encontrada para este usuario'
        });
      }

      res.json({
        success: true,
        data: scope.remiseria
      });
    } catch (error) {
      console.error('Error getting mi remiseria:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener choferes en tiempo real
  async getChoferesTiempoReal(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      if (!coordinador) {
        return res.status(404).json({
          success: false,
          message: 'Coordinador no encontrado'
        });
      }

      const hoyInicio = new Date();
      hoyInicio.setHours(0, 0, 0, 0);
      const hoyFin = new Date();
      hoyFin.setHours(23, 59, 59, 999);

      const [choferes, viajesEnCurso, viajesArtHoy, turnosActivos] = await Promise.all([
        prisma.chofer.findMany({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'ACTIVO',
            isOnline: true
          },
          // Sin la foto base64 (~190 KB por chofer): este endpoint se consulta cada 10 s
          omit: { fotoUrl: true },
          include: {
            vehiculo: {
              select: {
                id: true,
                patente: true,
                marca: true,
                modelo: true
              }
            }
          },
          orderBy: [
            { paradaVirtualIngreso: 'asc' },
            { updatedAt: 'asc' }
          ]
        }),
        prisma.viaje.findMany({
          where: {
            remiseriaId: coordinador.remiseriaId,
            choferId: { not: null },
            OR: [
              { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
              { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }
            ]
          },
          select: { choferId: true }
        }),
        prisma.viaje.findMany({
          where: {
            remiseriaId: coordinador.remiseriaId,
            artEmpresaId: { not: null },
            choferId: { not: null },
            estado: { in: ['ACEPTADO', 'EN_CAMINO', 'EN_CURSO', 'PENDIENTE'] },
            fecha: { gte: hoyInicio, lte: hoyFin }
          },
          include: {
            artEmpresa: { select: { nombre: true } }
          }
        }),
        prisma.turnoChofer.findMany({
          where: {
            activo: true,
            chofer: { remiseriaId: coordinador.remiseriaId, estado: 'ACTIVO', isOnline: true }
          },
          select: { choferId: true, fechaInicio: true }
        })
      ]);

      // Hora de ingreso: inicio del turno activo de cada chofer conectado
      const conectadoDesdeMap = new Map<string, Date>();
      for (const t of turnosActivos) {
        const previo = conectadoDesdeMap.get(t.choferId);
        if (!previo || t.fechaInicio < previo) conectadoDesdeMap.set(t.choferId, t.fechaInicio);
      }

      const viajesArtPorChoferMap = new Map<string, any>();
      for (const va of viajesArtHoy) {
        if (va.choferId && !viajesArtPorChoferMap.has(va.choferId)) {
          viajesArtPorChoferMap.set(va.choferId, va);
        }
      }

      const choferesOcupadosSet = new Set(viajesEnCurso.map(v => v.choferId));
      const choferesEnriquecidos = choferes.map(c => {
        const tieneViaje = choferesOcupadosSet.has(c.id);
        const viajeArt = viajesArtPorChoferMap.get(c.id);
        let enPausa = false;
        try {
          if (c.observaciones && c.observaciones.startsWith('{')) {
            enPausa = Boolean(JSON.parse(c.observaciones).enPausa);
          }
        } catch {}
        return {
          ...c,
          estado: tieneViaje ? 'en_viaje' : (enPausa ? 'en_pausa' : 'disponible'),
          enParadaVirtual: tieneViaje ? false : c.enParadaVirtual,
          conectadoDesde: conectadoDesdeMap.get(c.id) || null,
          comprometidoArt: Boolean(viajeArt),
          proximoViajeArt: viajeArt ? {
            id: viajeArt.id,
            artNombre: viajeArt.artEmpresa?.nombre || 'ART / Empresa',
            horaSalidaChofer: viajeArt.horaSalidaChofer || '08:00',
            horaTurno: viajeArt.horaTurno || '10:00',
            origen: viajeArt.origen,
            destino: viajeArt.destino,
            clienteNombre: viajeArt.clienteNombre,
            numeroSiniestro: viajeArt.numeroSiniestro
          } : null
        };
      });

      res.json({
        success: true,
        data: choferesEnriquecidos
      });
    } catch (error) {
      console.error('Error getting choferes tiempo real:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener estadísticas del dashboard
  async getDashboardStats(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      if (!coordinador) {
        return res.status(404).json({
          success: false,
          message: 'Coordinador no encontrado'
        });
      }

      const [
        viajesEnCurso,
        viajesSinAsignar,
        reservasActivas,
        totalVehiculos,
        totalChoferes,
        viajesFinalizados,
        viajesCancelados
      ] = await Promise.all([
        prisma.viaje.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            OR: [
              { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
              { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }
            ]
          }
        }),
        prisma.viaje.count({
          where: {
            estado: 'PENDIENTE',
            artEmpresaId: null,
            OR: [
              { remiseriaId: coordinador.remiseriaId },
              { clienteId: { not: null } }
            ]
          }
        }),
        prisma.reserva.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'ACTIVA',
            artEmpresaId: null
          }
        }),
        prisma.vehiculo.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'ACTIVO'
          }
        }),
        prisma.chofer.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'ACTIVO'
          }
        }),
        prisma.viaje.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'COMPLETADO'
          }
        }),
        prisma.viaje.count({
          where: {
            remiseriaId: coordinador.remiseriaId,
            estado: 'CANCELADO'
          }
        })
      ]);

      res.json({
        success: true,
        data: {
          viajesEnCurso,
          viajesSinAsignar,
          reservasActivas,
          totalVehiculos,
          totalChoferes,
          viajesFinalizados,
          viajesCancelados,
          viajesHistorial: viajesFinalizados + viajesCancelados
        }
      });
    } catch (error) {
      console.error('Error getting dashboard stats:', error);
      res.status(500).json({
        success: false,
        message: 'Error interno del servidor'
      });
    }
  },

  // Obtener propuesta de despacho óptimo (Batch Matching)
  async getDespachoOptimo(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      if (!coordinador) {
        return res.status(404).json({
          success: false,
          message: 'Coordinador no encontrado'
        });
      }

      const optimizacion = await batchDispatchService.calcularLoteOptimo(coordinador.remiseriaId);
      res.json(optimizacion);
    } catch (error) {
      console.error('Error al calcular lote óptimo:', error);
      res.status(500).json({
        success: false,
        message: 'Error al calcular lote de despacho óptimo'
      });
    }
  },

  // Aplicar las asignaciones de un lote óptimo
  async aplicarDespachoOptimo(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({
          success: false,
          message: 'Usuario no autenticado'
        });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      if (!coordinador) {
        return res.status(404).json({
          success: false,
          message: 'Coordinador no encontrado'
        });
      }

      const { matches } = req.body;
      if (!matches || !Array.isArray(matches) || matches.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Debe enviar un arreglo de asignaciones (matches) a aplicar'
        });
      }

      const resultado = await batchDispatchService.aplicarLote(
        coordinador.remiseriaId,
        matches,
        coordinadorId
      );

      res.json(resultado);
    } catch (error: any) {
      console.error('Error al aplicar lote óptimo:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Error al aplicar asignaciones en lote'
      });
    }
  },

  // 1. Búsqueda predictiva de pasajeros habituales por teléfono o nombre
  async searchClientesPredictivo(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { q } = req.query;

      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      if (!q || typeof q !== 'string' || q.trim().length < 2) {
        return res.json({ success: true, data: [] });
      }

      const coordinador = await getCoordinadorByUserId(coordinadorId);

      let remiseriaIdScope: string | null = coordinador?.remiseriaId || null;
      if (!remiseriaIdScope && req.user?.rol === 'DUENIO') {
        const duenio = await prisma.duenio.findUnique({
          where: { userId: coordinadorId },
          include: { remiserias: { select: { remiseriaId: true } } }
        });
        remiseriaIdScope = duenio?.remiserias?.[0]?.remiseriaId || null;
      }

      if (!remiseriaIdScope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const searchTerm = q.trim();

      const clientes = await prisma.cliente.findMany({
        where: {
          OR: [
            { telefono: { contains: searchTerm, mode: 'insensitive' } },
            { nombre: { contains: searchTerm, mode: 'insensitive' } },
            { apellido: { contains: searchTerm, mode: 'insensitive' } },
            { dni: { contains: searchTerm } }
          ]
        },
        select: {
          id: true,
          nombre: true,
          apellido: true,
          telefono: true,
          email: true,
          direccion: true,
          observaciones: true,
          direccionesFrecuentes: true
        },
        take: 6
      });

      const clientesConHistorial = await Promise.all(
        clientes.map(async (c) => {
          const ultimosViajes = await prisma.viaje.findMany({
            where: {
              OR: [
                { clienteId: c.id },
                { clienteTelefono: c.telefono }
              ]
            },
            orderBy: { fecha: 'desc' },
            take: 3,
            select: {
              origen: true,
              destino: true,
              precio: true,
              fecha: true
            }
          });

          let lugaresFrecuentes: Array<{ alias: string; direccion: string; lat?: number; lon?: number }> = [];
          if (c.direccionesFrecuentes) {
            try {
              const parsed =
                typeof c.direccionesFrecuentes === 'string'
                  ? JSON.parse(c.direccionesFrecuentes)
                  : c.direccionesFrecuentes;
              if (Array.isArray(parsed)) {
                lugaresFrecuentes = parsed
                  .filter((d: any) => d && typeof d.direccion === 'string' && d.direccion.trim())
                  .map((d: any) => ({
                    alias: String(d.alias || 'Favorito').trim(),
                    direccion: String(d.direccion).trim(),
                    lat: d.lat !== undefined && !isNaN(Number(d.lat)) ? Number(d.lat) : undefined,
                    lon: d.lon !== undefined && !isNaN(Number(d.lon)) ? Number(d.lon) : undefined,
                  }));
              }
            } catch {}
          }

          const origenesHabituales = Array.from(new Set([
            ...lugaresFrecuentes.map((l) => l.direccion),
            ...(c.direccion ? [c.direccion] : []),
            ...ultimosViajes.map((v) => v.origen).filter(Boolean)
          ]));
          const destinosHabituales = Array.from(new Set([
            ...lugaresFrecuentes.map((l) => l.direccion),
            ...ultimosViajes.map((v) => v.destino).filter(Boolean)
          ]));

          return {
            ...c,
            nombreCompleto: `${c.nombre} ${c.apellido}`.trim(),
            lugaresFrecuentes,
            origenesHabituales,
            destinosHabituales,
            ultimoViaje: ultimosViajes[0] || null
          };
        })
      );

      res.json({
        success: true,
        data: clientesConHistorial
      });
    } catch (error) {
      console.error('Error buscando clientes predictivo:', error);
      res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // 2. Carga ultrarrápida de viaje express telefónico (< 5s)
  async crearViajeExpress(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'Usuario sin remisería asociada' });
      }

      const {
        telefono,
        nombre,
        apellido,
        origen,
        destino,
        precio,
        choferId,
        vehiculoId,
        observaciones,
        prioridad,
        recargoTipo,
        recargoMonto,
        artEmpresaId,
        numeroSiniestro,
        preferenciaSexoChofer,
        conMascota,
        conSillaRuedas,
        conBaul,
        cantidadPasajeros: rawCantidadPasajeros,
        forzarBloqueo,
        distanciaKm: rawDistanciaKm,
        distanciaKmConPasajero: rawDistanciaKmConPasajero
      } = req.body;

      const rawTelefono = telefono ?? req.body.clienteTelefono;

      if (!rawTelefono || !origen) {
        return res.status(400).json({
          success: false,
          message: 'Teléfono y dirección de origen son obligatorios'
        });
      }

      let clienteId: string | null = null;
      const cleanPhone = String(rawTelefono).replace(/\D/g, '');
      if (cleanPhone.length < 7) {
        return res.status(400).json({
          success: false,
          message: 'Ingrese un teléfono numérico válido'
        });
      }
      const cleanNomExpress = nombre ? String(nombre).replace(/[^a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]/g, '').trim() : '';
      const cleanApeExpress = apellido ? String(apellido).replace(/[^a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]/g, '').trim() : '';

      let cliente = await prisma.cliente.findFirst({
        where: { telefono: cleanPhone }
      });

      const choferIdLimpio =
        choferId !== undefined && choferId !== null && String(choferId).trim() !== ''
          ? String(choferId).trim()
          : null;
      let choferVehiculoId =
        vehiculoId !== undefined && vehiculoId !== null && String(vehiculoId).trim() !== ''
          ? String(vehiculoId).trim()
          : null;
      let choferEncontrado: any = null;

      if (choferIdLimpio) {
        choferEncontrado = await prisma.chofer.findUnique({
          where: { id: choferIdLimpio },
          select: {
            id: true,
            nombre: true,
            apellido: true,
            telefono: true,
            email: true,
            isOnline: true,
            vehiculoId: true,
          }
        });
        if (!choferVehiculoId && choferEncontrado?.vehiculoId) {
          choferVehiculoId = choferEncontrado.vehiculoId;
        }

        if (!forzarBloqueo) {
          const bloqueo = await verificarBloqueoMutuoDb({
            remiseriaId: scope.remiseriaId,
            choferId: choferIdLimpio,
            clienteId: cliente?.id || null,
            clienteTelefono: cleanPhone || null,
          });
          if (bloqueo) {
            return res.status(409).json({
              success: false,
              code: 'BLOQUEO_MUTUO_EXISTENTE',
              message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
            });
          }
        }
      }

      if (!cliente && cleanNomExpress) {
        try {
          const dummyEmail = `cliente_${cleanPhone || Date.now()}@bruno.local`;
          const dummyDni = `TEL_${cleanPhone.slice(-8) || Date.now()}`;
          const bcrypt = await import('bcryptjs');
          const hashedPassword = await bcrypt.default.hash('123456', 10);

          const nuevoUser = await prisma.user.create({
            data: {
              email: dummyEmail,
              passwordHash: hashedPassword,
              rol: 'CLIENTE'
            }
          });

          cliente = await prisma.cliente.create({
            data: {
              userId: nuevoUser.id,
              nombre: cleanNomExpress,
              apellido: cleanApeExpress,
              dni: dummyDni,
              telefono: cleanPhone,
              email: dummyEmail,
              direccion: origen,
              fechaNacimiento: new Date('1990-01-01'),
              remiseriaId: scope.remiseriaId
            }
          });
          clienteId = cliente.id;
        } catch (errCliente) {
          console.warn('Aviso creación cliente rápido:', errCliente);
        }
      } else if (cliente) {
        clienteId = cliente.id;
      }

      let precioFinal = parseFloat(precio) || 0;
      if (precioFinal <= 0 && clienteId && !artEmpresaId) {
        const clienteCC = await prisma.cliente.findUnique({ where: { id: clienteId }, select: SELECT_TARIFA_EMPRESA });
        if (clienteCC && aplicaTarifaEmpresa(clienteCC)) {
          // Lo que gana el chofer (tarifa especial del chofer o lista normal), nunca lo pactado con la empresa
          const tarifaChofer = tarifasChofer(clienteCC);
          const bBandera = tarifaChofer?.bajadaBandera || scope.remiseria.bajadaBandera || 3500;
          const vKm = tarifaChofer?.valorKm || scope.remiseria.valorKm || 1300;
          const kmEst = parseFloat(req.body.distanciaKm) || 1.0;
          let pEst = bBandera;
          if (kmEst > 1) {
            pEst += (kmEst - 1) * vKm;
          }
          precioFinal = Math.round(pEst / 50) * 50;
        }
      }
      if (precioFinal <= 0) {
        precioFinal = scope.remiseria.bajadaBandera || 3500;
      }

      // El viaje siempre se crea como PENDIENTE para que el chofer lo acepte voluntariamente
      const estadoInicial = 'PENDIENTE';
      const rolAsignador = req.user?.rol || 'COORDINADOR';

      // Cálculo del precio confidencial facturado a la ART
      // Regla ART:
      // - Si es viaje local (esViajeLocal === true): tarifa fija precioTramo (indistinta la distancia)
      // - Si NO es local (esViajeLocal === false): distanciaFacturable * valorKm (sin sumar tramo local)
      const esViajeLocalArt = req.body.esViajeLocal === true;
      const kmFacturableExpress = parseFloat(req.body.distanciaKm) || 0;
      let precioArtCalculado: number | null = null;
      if (artEmpresaId) {
        const art = await prisma.artEmpresa.findUnique({ where: { id: artEmpresaId } });
        if (art) {
          if (esViajeLocalArt) {
            precioArtCalculado = art.precioTramo || 0;
          } else {
            const kmEst = kmFacturableExpress > 0 ? kmFacturableExpress : 1.0;
            precioArtCalculado = Math.round(kmEst * (art.valorKm || 0));
          }
        }
      }

      const { cantidadPasajeros: cantPasExpress, cantidadVehiculos: cantVehExpress } = calcularVehiculosPorPasajeros(rawCantidadPasajeros);

      const nuevoViaje = await prisma.viaje.create({
        data: {
          remiseriaId: scope.remiseriaId,
          clienteId,
          clienteNombre: cleanNomExpress ? `${cleanNomExpress} ${cleanApeExpress}`.trim() : (cliente ? `${cliente.nombre} ${cliente.apellido}`.trim() : (req.body.clienteNombre ? String(req.body.clienteNombre).trim() : 'Pasajero Telefónico')),
          clienteTelefono: cleanPhone,
          origen: origen.trim(),
          destino: (destino || 'A convenir').trim(),
          distanciaKmConPasajero: kmFacturableExpress,
          precio: precioFinal,
          precioArt: precioArtCalculado,
          fecha: new Date(),
          estado: estadoInicial,
          observaciones: observaciones || null,
          prioridad: prioridad || 'NORMAL',
          preferenciaSexoChofer:
            preferenciaSexoChofer === 'FEMENINO' || preferenciaSexoChofer === 'MASCULINO' || preferenciaSexoChofer === 'INDISTINTO'
              ? preferenciaSexoChofer
              : (cliente?.preferenciaSexoChofer || 'INDISTINTO'),
          conMascota: Boolean(conMascota),
          conSillaRuedas: Boolean(conSillaRuedas),
          conBaul: Boolean(conBaul),
          cantidadPasajeros: cantPasExpress,
          cantidadVehiculos: cantVehExpress,
          choferId: choferIdLimpio,
          vehiculoId: choferVehiculoId,
          asignadoPorRol: choferIdLimpio ? rolAsignador : null,
          // Asignado por la central a un chofer: queda en cola esperando que acepte o rechace
          ...(choferIdLimpio ? { ofertaDirectaEn: new Date() } : {}),
          recargoTipo: null,
          recargoMonto: 0,
          artEmpresaId: artEmpresaId || null,
          numeroSiniestro: numeroSiniestro ? String(numeroSiniestro).trim() : null
        },
        include: {
          cliente: true,
          artEmpresa: {
            select: {
              id: true,
              nombre: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              vehiculo: true
            }
          },
          vehiculo: true
        }
      });

      await prisma.appUsage.create({
        data: {
          userId: coordinadorId,
          userEmail: scope.userEmail,
          action: 'CREATE_VIAJE_EXPRESS',
          details: JSON.stringify({ viajeId: nuevoViaje.id, choferId: choferIdLimpio, asignadoPorRol: choferIdLimpio ? rolAsignador : null, precio: precioFinal }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null
        }
      });

      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io) {
          io.to(scope.remiseriaId).emit('nuevo_viaje_recibido', nuevoViaje);
          io.to(scope.remiseriaId).emit('viaje_disponible', nuevoViaje);
          if (choferIdLimpio) {
            io.to(scope.remiseriaId).emit('viaje_asignado_directo', {
              choferId: choferIdLimpio,
              asignadoPorRol: rolAsignador,
              viaje: nuevoViaje
            });
            io.to(scope.remiseriaId).emit('viaje_asignado', {
              choferId: choferIdLimpio,
              asignadoPorRol: rolAsignador,
              viaje: nuevoViaje
            });
            io.to(scope.remiseriaId).emit('viaje_estado_actualizado', {
              viajeId: nuevoViaje.id,
              estado: 'PENDIENTE',
              choferId: choferIdLimpio,
              asignadoPorRol: rolAsignador,
              mensaje: 'Viaje ofrecido al chofer, pendiente de aceptación',
              viaje: nuevoViaje
            });
          }
        }
      } catch (socketErr) {
        console.warn('Aviso socket viaje express:', socketErr);
      }

      let notificacionChofer = null;
      if (choferIdLimpio && choferEncontrado) {
        notificacionChofer = await enviarAvisoViajeAsignadoOffline({
          chofer: choferEncontrado,
          viaje: nuevoViaje,
          asignadoPorRol: rolAsignador,
        });
      }

      res.status(201).json({
        success: true,
        data: nuevoViaje,
        notificacionChofer,
        message: choferIdLimpio ? 'Viaje despachado al móvil (pendiente de aceptación por el chofer)' : 'Viaje ingresado a la cola sin asignar'
      });
    } catch (error) {
      console.error('Error creando viaje express:', error);
      res.status(500).json({ success: false, message: 'Error al registrar viaje express' });
    }
  },

  // 3. Reasignación rápida de móvil en caliente (1 clic)
  async reasignarViaje(req: AuthenticatedRequest, res: Response) {
    try {
      const coordinadorId = req.user?.id;
      const { id } = req.params;
      const { nuevoChoferId, nuevoVehiculoId, motivo, forzarBloqueo } = req.body;

      if (!coordinadorId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      if (!nuevoChoferId) {
        return res.status(400).json({ success: false, message: 'Debe seleccionar el nuevo chofer' });
      }

      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(404).json({ success: false, message: 'No se encontró una remisería asociada al usuario' });
      }

      const viaje = await prisma.viaje.findUnique({
        where: { id },
        include: { chofer: { omit: { fotoUrl: true } }, cliente: true }
      });

      if (!viaje) {
        return res.status(404).json({ success: false, message: 'Viaje no encontrado' });
      }

      const choferAnteriorId = viaje.choferId;

      const nuevoChofer = await prisma.chofer.findUnique({
        where: { id: nuevoChoferId },
        omit: { fotoUrl: true },
        include: { vehiculo: true }
      });

      if (!nuevoChofer) {
        return res.status(404).json({ success: false, message: 'Nuevo chofer no encontrado' });
      }

      if (!forzarBloqueo) {
        const bloqueo = await verificarBloqueoMutuoDb({
          remiseriaId: scope.remiseriaId,
          choferId: nuevoChofer.id,
          clienteId: viaje.clienteId,
          clienteTelefono: viaje.clienteTelefono || viaje.cliente?.telefono || null,
        });
        if (bloqueo) {
          return res.status(409).json({
            success: false,
            code: 'BLOQUEO_MUTUO_EXISTENTE',
            message: 'Existe un bloqueo mutuo activo entre este pasajero y el chofer seleccionado. Confirmá si querés forzar la asignación.',
          });
        }
      }

      const rolAsignador = req.user?.rol || 'COORDINADOR';
      const finalVehiculoId = nuevoVehiculoId || nuevoChofer.vehiculoId || null;
      // Tanto viajes normales como de ART esperan aceptación o rechazo del nuevo chofer.
      const viajeActualizado = await prisma.viaje.update({
        where: { id },
        data: {
          choferId: nuevoChofer.id,
          vehiculoId: finalVehiculoId,
          choferAnteriorId: choferAnteriorId || undefined,
          motivoReasignacion: motivo || 'Reasignación operativa por central',
          estado: 'PENDIENTE',
          asignadoPorRol: rolAsignador,
          ofertaDirectaEn: new Date(),
          ofertaRecordatorioEn: null,
          ofertaAvisoDuenioEn: null
        },
        include: {
          cliente: true,
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true,
              isOnline: true,
              vehiculo: true
            }
          },
          vehiculo: true
        }
      });

      await prisma.appUsage.create({
        data: {
          userId: coordinadorId,
          userEmail: scope.userEmail,
          action: rolAsignador === 'DUENIO' ? 'DUENIO_REASSIGN_VIAJE' : 'REASSIGN_VIAJE',
          details: JSON.stringify({
            viajeId: id,
            choferAnteriorId,
            nuevoChoferId,
            motivo,
            asignadoPorRol: rolAsignador
          }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null
        }
      });

      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        if (io) {
          if (choferAnteriorId) {
            io.to(scope.remiseriaId).emit('viaje_retirado_chofer', {
              choferId: choferAnteriorId,
              viajeId: id,
              motivo: motivo || 'Viaje reasignado a otro móvil por la central'
            });
          }

          io.to(scope.remiseriaId).emit('viaje_asignado_directo', {
            choferId: nuevoChofer.id,
            asignadoPorRol: rolAsignador,
            viaje: viajeActualizado
          });

          io.to(scope.remiseriaId).emit('viaje_estado_actualizado', {
            viajeId: id,
            estado: viajeActualizado.estado,
            choferId: nuevoChofer.id,
            asignadoPorRol: rolAsignador,
            esProgramadoArt: Boolean(viajeActualizado.artEmpresaId),
            mensaje: `Viaje ofrecido a ${nuevoChofer.nombre} ${nuevoChofer.apellido}, pendiente de aceptación`,
            viaje: viajeActualizado
          });

          // Al pasajero se le informa el nuevo chofer recién cuando acepta (aceptarViaje)
        }
      } catch (socketErr) {
        console.warn('Aviso socket reasignar viaje:', socketErr);
      }

      const notificacionChofer = await enviarAvisoViajeAsignadoOffline({
        chofer: nuevoChofer,
        viaje: viajeActualizado,
        asignadoPorRol: rolAsignador,
      });

      res.json({
        success: true,
        data: viajeActualizado,
        notificacionChofer,
        message: `Viaje enviado a ${nuevoChofer.nombre} ${nuevoChofer.apellido} (pendiente de aceptación)`
      });
    } catch (error) {
      console.error('Error al reasignar viaje:', error);
      res.status(500).json({ success: false, message: 'Error interno al reasignar el viaje' });
    }
  },

  // 4. Auditoría de cancelaciones
  // Listado de Empresas / Clientes con Cuenta Corriente habilitada (acceso 1 clic en Nuevo Viaje)
  async getClientesCuentaCorriente(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Usuario no autenticado' });
      }

      const coordinador = await prisma.coordinador.findFirst({ where: { userId } });
      const remiseriaId = coordinador?.remiseriaId || null;

      const clientes = await prisma.cliente.findMany({
        where: {
          activo: true,
          cuentaCorrienteHabilitada: true,
          AND: [
            ...(remiseriaId ? [{ OR: [{ remiseriaId }, { remiseriaId: null }] }] : []),
            {
              OR: [
                { apellido: { in: ['(Empresa)', '(Institución)'] } },
                { email: { endsWith: '@empresa.brunoremises.com.ar' } }
              ]
            }
          ]
        },
        select: {
          id: true,
          nombre: true,
          apellido: true,
          dni: true,
          telefono: true,
          email: true,
          direccion: true,
          cuentaCorrienteHabilitada: true,
          direccionesFrecuentes: true
        },
        orderBy: { nombre: 'asc' },
        take: 40
      });

      const data = clientes.map((c) => {
        let lugaresFrecuentes: Array<{ alias: string; direccion: string; lat?: number; lon?: number }> = [];
        if (c.direccionesFrecuentes) {
          try {
            const parsed =
              typeof c.direccionesFrecuentes === 'string'
                ? JSON.parse(c.direccionesFrecuentes)
                : c.direccionesFrecuentes;
            if (Array.isArray(parsed)) {
              lugaresFrecuentes = parsed
                .filter((d: any) => d && typeof d.direccion === 'string' && d.direccion.trim())
                .map((d: any) => ({
                  alias: String(d.alias || 'Favorito').trim(),
                  direccion: String(d.direccion).trim(),
                  lat: d.lat !== undefined && !isNaN(Number(d.lat)) ? Number(d.lat) : undefined,
                  lon: d.lon !== undefined && !isNaN(Number(d.lon)) ? Number(d.lon) : undefined,
                }));
            }
          } catch {}
        }
        return {
          ...c,
          nombreMostrar:
            c.apellido === '(Empresa)' ? c.nombre : `${c.nombre} ${c.apellido}`.trim(),
          lugaresFrecuentes
        };
      });

      return res.json({ success: true, data });
    } catch (error) {
      console.error('Error listando cuentas corrientes para coordinador:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  /**
   * Envía un mensaje directo desde la central (coordinador / dueño) a uno, varios o todos los choferes activos.
   * Emite por WebSocket en tiempo real y dispara notificación push para quienes tengan la app en segundo plano.
   */
  async enviarMensajeChoferes(req: Request, res: Response) {
    try {
      const scope = await resolveRemiseriaScope(req);
      if (!scope) {
        return res.status(403).json({ success: false, message: 'No autorizado' });
      }

      const rawMensaje = typeof req.body?.mensaje === 'string' ? req.body.mensaje.trim() : '';
      if (!rawMensaje) {
        return res.status(400).json({ success: false, message: 'El mensaje no puede estar vacío' });
      }
      if (rawMensaje.length > 500) {
        return res.status(400).json({ success: false, message: 'El mensaje no puede superar los 500 caracteres' });
      }

      const todos = Boolean(req.body?.todos);
      const choferIdsInput: string[] = Array.isArray(req.body?.choferIds)
        ? req.body.choferIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)
        : [];

      if (!todos && choferIdsInput.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Seleccioná al menos un chofer o elegí enviar a todos',
        });
      }

      const destinatarios = await prisma.chofer.findMany({
        where: {
          remiseriaId: scope.remiseriaId,
          estado: 'ACTIVO',
          ...(todos ? {} : { id: { in: choferIdsInput } }),
        },
        select: {
          id: true,
          userId: true,
          nombre: true,
          apellido: true,
          numeroChofer: true,
        },
      });

      if (destinatarios.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'No se encontraron choferes activos destinatarios',
        });
      }

      const usuario = (req as any).user;
      const remitenteNombre =
        usuario?.coordinador?.nombre ||
        usuario?.duenio?.nombre ||
        (usuario?.rol === 'DUENIO' ? 'Dueño' : 'Coordinador');
      const remitenteRol = usuario?.rol || 'COORDINADOR';

      const payload = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        remiseriaId: scope.remiseriaId,
        mensaje: rawMensaje,
        remitenteNombre,
        remitenteRol,
        todos,
        choferIds: destinatarios.map((c) => c.id),
        fecha: new Date().toISOString(),
      };

      const { getIO } = await import('../lib/socket');
      const io = getIO();
      if (io) {
        io.to(scope.remiseriaId).emit('mensaje_central_chofer', payload);
      }

      const { pushNotificationService } = await import('../services/pushNotificationService');
      await Promise.allSettled(
        destinatarios
          .filter((c) => Boolean(c.userId))
          .map((c) =>
            pushNotificationService.enviarAUsuario(c.userId!, {
              title: `📢 Mensaje de ${remitenteNombre}`,
              body: rawMensaje,
              tag: `mensaje-central-${payload.id}`,
              url: '/chofer/app',
              requireInteraction: true,
              data: { tipo: 'MENSAJE_CENTRAL', ...payload },
            })
          )
      );

      return res.json({
        success: true,
        totalDestinatarios: destinatarios.length,
        message: todos
          ? `Mensaje enviado a todos los choferes (${destinatarios.length})`
          : `Mensaje enviado a ${destinatarios.length} chofer(es)`,
      });
    } catch (error) {
      console.error('Error enviando mensaje a choferes:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },
  ...coordinatorConfigController,
  ...coordinatorReportesController,
};
