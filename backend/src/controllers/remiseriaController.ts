import { Request, Response } from 'express';
import { normalizarDatosTransferencia } from '../lib/datosTransferencia';
import { prisma } from '../lib/prisma';
import { CreateRemiseriaRequest, UpdateRemiseriaRequest, AuthenticatedRequest, ApiResponse } from '../types';
import { checkAgenciaEstado } from '../services/agencyScheduleService';
import { getDuenioRemiseriasInfo, invalidateDuenioLookupCache } from '../lib/duenioLookupCache';
import { invalidateRemiseriaCache } from '../lib/coordinadorLookupCache';

export const getRemiseriaActiva = async (req: Request, res: Response) => {
  try {
    const remiseria = await prisma.remiseria.findFirst({
      where: { estado: true },
      select: {
        id: true,
        nombreFantasia: true,
        razonSocial: true,
        cuit: true,
        direccion: true,
        telefono: true,
        latitud: true,
        longitud: true,
        estado: true,
        valorKm: true,
        valorKmRuta: true,
        bajadaBandera: true,
        anillo2RadioKm: true,
        anillo2RecargoPorcentaje: true,
        anillo3RadioKm: true,
        anillo3RecargoPorcentaje: true,
        valorHoraEspera: true,
        comisionPorcentaje: true,
        comisionDuenioAuto: true,
        comisionLargaDistancia: true,
        agenciaAbierta: true,
        mensajeCierre: true,
        cierreAutomaticoFiestas: true,
      }
    });

    if (!remiseria) {
      return res.status(404).json({
        success: false,
        error: 'No hay ninguna remisería activa registrada'
      });
    }

    const estadoOperativo = checkAgenciaEstado(remiseria);

    res.json({
      success: true,
      data: {
        ...remiseria,
        estadoOperativo
      }
    });
  } catch (error) {
    console.error('Error al obtener remisería activa:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
};

export const getAllRemiserias = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { rol, id: userId } = req.user!;
    const isLite = req.query.lite === 'true';

    let remiserias;

    if (isLite) {
      if (rol === 'ADMIN') {
        remiserias = await prisma.remiseria.findMany({
          include: {
            duenios: {
              select: {
                duenioId: true
              }
            },
            _count: {
              select: {
                coordinadores: true,
                choferes: true,
                vehiculos: true
              }
            }
          },
          orderBy: {
            createdAt: 'desc'
          }
        });
      } else {
        const duenioInfo = await getDuenioRemiseriasInfo(userId);
        const ids = duenioInfo?.remiseriaIds || [];
        remiserias = ids.length > 0
          ? await prisma.remiseria.findMany({
              where: { id: { in: ids } },
              include: {
                duenios: {
                  select: {
                    duenioId: true
                  }
                },
                _count: {
                  select: {
                    coordinadores: true,
                    choferes: true,
                    vehiculos: true
                  }
                }
              },
              orderBy: {
                createdAt: 'desc'
              }
            })
          : [];
      }

      return res.json({
        success: true,
        data: remiserias
      });
    }

    if (rol === 'ADMIN') {
      // Admin ve todas las remiserías
      remiserias = await prisma.remiseria.findMany({
        include: {
          duenios: {
            include: {
              duenio: {
                include: {
                  user: {
                    select: {
                      id: true,
                      email: true,
                      activo: true
                    }
                  }
                }
              }
            }
          },
          coordinadores: {
            select: {
              id: true,
              nombre: true,
              email: true,
              activo: true
            }
          },
          choferes: {
            select: {
              id: true,
              numeroChofer: true,
              nombre: true,
              apellido: true,
              estado: true
            }
          },
          vehiculos: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
              estado: true
            }
          }
        },
        orderBy: {
          createdAt: 'desc'
        }
      });
    } else {
      // Dueño ve solo sus remiserías
      const duenio = await prisma.duenio.findUnique({
        where: { userId },
        include: {
          remiserias: {
            include: {
              remiseria: {
                include: {
                  duenios: {
                    include: {
                      duenio: {
                        include: {
                          user: {
                            select: {
                              id: true,
                              email: true,
                              activo: true
                            }
                          }
                        }
                      }
                    }
                  },
                  coordinadores: {
                    select: {
                      id: true,
                      nombre: true,
                      email: true,
                      activo: true
                    }
                  },
                  choferes: {
                    select: {
                      id: true,
                      numeroChofer: true,
                      nombre: true,
                      apellido: true,
                      estado: true
                    }
                  },
                  vehiculos: {
                    select: {
                      id: true,
                      patente: true,
                      marca: true,
                      modelo: true,
                      estado: true
                    }
                  }
                }
              }
            }
          }
        }
      });

      remiserias = duenio?.remiserias.map(rd => rd.remiseria) || [];
    }

    const response: ApiResponse = {
      success: true,
      data: remiserias
    };

    res.json(response);
  } catch (error) {
    console.error('Error al obtener remiserías:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
};

export const getRemiseriaById = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { rol, id: userId } = req.user!;

    let remiseria;

    if (rol === 'ADMIN') {
      remiseria = await prisma.remiseria.findUnique({
        where: { id },
        include: {
          duenios: {
            include: {
              duenio: {
                include: {
                  user: {
                    select: {
                      id: true,
                      email: true,
                      activo: true
                    }
                  }
                }
              }
            }
          }
        }
      });
    } else {
      // Verificar que el dueño tiene acceso a esta remisería
      const duenio = await prisma.duenio.findUnique({
        where: { userId },
        include: {
          remiserias: {
            where: {
              remiseriaId: id
            },
            include: {
              remiseria: {
                include: {
                  duenios: {
                    include: {
                      duenio: {
                        include: {
                          user: {
                            select: {
                              id: true,
                              email: true,
                              activo: true
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      });

      remiseria = duenio?.remiserias[0]?.remiseria;
    }

    if (!remiseria) {
      return res.status(404).json({
        success: false,
        error: 'Remisería no encontrada'
      });
    }

    const response: ApiResponse = {
      success: true,
      data: remiseria
    };

    res.json(response);
  } catch (error) {
    console.error('Error al obtener remisería:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
};

export const createRemiseria = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { nombreFantasia, razonSocial, cuit, direccion, telefono, duenioIds }: CreateRemiseriaRequest = req.body;

    // Verificar si alguno de los dueños ya tiene una remisería asociada (máximo 1 por cuenta)
    if (duenioIds && duenioIds.length > 0) {
      const existingAssignment = await prisma.remiseriaDuenio.findFirst({
        where: { duenioId: { in: duenioIds } }
      });
      if (existingAssignment) {
        return res.status(400).json({
          success: false,
          error: 'Un dueño solo puede tener una remisería por cuenta. Uno o más dueños seleccionados ya poseen una remisería.'
        });
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      // Crear la remisería
      const remiseria = await tx.remiseria.create({
        data: {
          nombreFantasia,
          razonSocial,
          cuit,
          direccion,
          telefono
        }
      });

      // Asociar dueños si se proporcionan
      if (duenioIds && duenioIds.length > 0) {
        await tx.remiseriaDuenio.createMany({
          data: duenioIds.map(duenioId => ({
            remiseriaId: remiseria.id,
            duenioId
          }))
        });
      }

      return remiseria;
    });

    // Track creation if user is authenticated
    if (req.user) {
      await prisma.appUsage.create({
        data: {
          userId: req.user.id,
          userEmail: req.user.email,
          action: 'CREATE_REMISERIA',
          details: JSON.stringify({ remiseriaId: result.id, nombreFantasia }),
          ipAddress: req.ip,
          userAgent: req.get('User-Agent') || null
        }
      });
    }

    invalidateDuenioLookupCache();

    const response: ApiResponse = {
      success: true,
      data: result,
      message: 'Remisería creada exitosamente'
    };

    res.status(201).json(response);
  } catch (error) {
    console.error('Error al crear remisería:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
};

export const updateRemiseria = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { rol, id: userId } = req.user!;
    const { 
      nombreFantasia, 
      razonSocial, 
      cuit, 
      direccion, 
      telefono, 
      estado, 
      duenioIds, 
      valorKm, 
      valorKmRuta,
      bajadaBandera, 
      anillo2RadioKm,
      anillo2RecargoPorcentaje,
      anillo3RadioKm,
      anillo3RecargoPorcentaje,
      valorHoraEspera, 
      comisionDuenioAuto, 
      comisionPorcentaje, 
      comisionLargaDistancia,
      latitud, 
      longitud,
      agenciaAbierta,
      mensajeCierre,
      cierreAutomaticoFiestas
    }: UpdateRemiseriaRequest = req.body;

    // Verificar acceso
    if (rol === 'DUENIO') {
      const duenio = await prisma.duenio.findUnique({
        where: { userId },
        include: {
          remiserias: {
            where: {
              remiseriaId: id
            }
          }
        }
      });

      if (!duenio || duenio.remiserias.length === 0) {
        return res.status(403).json({
          success: false,
          error: 'No tienes permisos para modificar esta remisería'
        });
      }

      // Dueños no pueden modificar estado ni reasignar dueños
      if (estado !== undefined || duenioIds !== undefined) {
        return res.status(403).json({
          success: false,
          error: 'No tienes permisos para modificar estado o reasignar dueños'
        });
      }
    }

    // Construir datos de actualización según permisos
    const updateData: any = {};
    
    // Tanto Dueño como Admin pueden modificar nombre, razón social, CUIT, dirección, teléfono y tarifas
    if (nombreFantasia !== undefined) updateData.nombreFantasia = nombreFantasia;
    if (razonSocial !== undefined) updateData.razonSocial = razonSocial;
    if (cuit !== undefined) updateData.cuit = cuit;

    // Solo admin puede modificar estado
    if (rol === 'ADMIN' && estado !== undefined) {
      updateData.estado = estado;
    }
    
    // Ambos pueden modificar dirección, teléfono y tarifas
    if (direccion !== undefined) updateData.direccion = direccion;
    if (telefono !== undefined) updateData.telefono = telefono;
    if (latitud !== undefined) updateData.latitud = latitud;
    if (longitud !== undefined) updateData.longitud = longitud;

    // Si se actualizó la dirección y no se pasaron coordenadas explícitas, geocodificar automáticamente
    if (direccion && (latitud === undefined || longitud === undefined)) {
      try {
        const query = /chivilcoy|buenos\s+aires/i.test(direccion) ? direccion : `${direccion}, Chivilcoy`;
        const geoRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&countrycodes=ar&limit=1`, {
          headers: { 'User-Agent': 'AppRemises/1.0 (remiseria@app.com)' }
        });
        const geoData = await geoRes.json() as any[];
        if (geoData && geoData.length > 0) {
          updateData.latitud = parseFloat(geoData[0].lat);
          updateData.longitud = parseFloat(geoData[0].lon);
        }
      } catch (err) {
        console.warn('Geocodificación automática de remisería fallida:', err);
      }
    }
    if (valorKm !== undefined) updateData.valorKm = valorKm;
    if (valorKmRuta !== undefined) updateData.valorKmRuta = valorKmRuta;
    if (bajadaBandera !== undefined) updateData.bajadaBandera = bajadaBandera;
    if (anillo2RadioKm !== undefined) updateData.anillo2RadioKm = Number(anillo2RadioKm);
    if (anillo2RecargoPorcentaje !== undefined) updateData.anillo2RecargoPorcentaje = Number(anillo2RecargoPorcentaje);
    if (anillo3RadioKm !== undefined) updateData.anillo3RadioKm = Number(anillo3RadioKm);
    if (anillo3RecargoPorcentaje !== undefined) updateData.anillo3RecargoPorcentaje = Number(anillo3RecargoPorcentaje);
    if (valorHoraEspera !== undefined) updateData.valorHoraEspera = valorHoraEspera;
    if (comisionDuenioAuto !== undefined) updateData.comisionDuenioAuto = comisionDuenioAuto;
    if (comisionPorcentaje !== undefined) updateData.comisionPorcentaje = comisionPorcentaje;
    if (comisionLargaDistancia !== undefined) updateData.comisionLargaDistancia = Number(comisionLargaDistancia);
    if (agenciaAbierta !== undefined) updateData.agenciaAbierta = Boolean(agenciaAbierta);
    if (mensajeCierre !== undefined) updateData.mensajeCierre = mensajeCierre;
    if (cierreAutomaticoFiestas !== undefined) updateData.cierreAutomaticoFiestas = Boolean(cierreAutomaticoFiestas);

    // Cuenta de la agencia para que el pasajero transfiera
    const transferencia = normalizarDatosTransferencia(req.body);
    if (transferencia && 'error' in transferencia) {
      return res.status(400).json({ success: false, error: transferencia.error, message: transferencia.error });
    }
    if (transferencia) Object.assign(updateData, transferencia.data);

    const remiseria = await prisma.remiseria.update({
      where: { id },
      data: updateData
    });
    invalidateRemiseriaCache(id);

    // Notificar en tiempo real a clientes, coordinadores y choferes el cambio de estado de la agencia
    try {
      const { getIO } = await import('../lib/socket');
      const io = getIO();
      if (io) {
        io.emit('agencia_estado_actualizado', {
          remiseriaId: remiseria.id,
          agenciaAbierta: remiseria.agenciaAbierta,
          mensajeCierre: remiseria.mensajeCierre,
          cierreAutomaticoFiestas: remiseria.cierreAutomaticoFiestas,
          estadoOperativo: checkAgenciaEstado(remiseria)
        });
      }
    } catch (sErr) {
      console.warn('Socket aviso estado agencia:', sErr);
    }

    // Solo admin puede modificar dueños asociados
    if (duenioIds !== undefined && rol === 'ADMIN') {
      // Eliminar asociaciones actuales
      await prisma.remiseriaDuenio.deleteMany({
        where: { remiseriaId: id }
      });

      // Crear nuevas asociaciones
      if (duenioIds.length > 0) {
        await prisma.remiseriaDuenio.createMany({
          data: duenioIds.map(duenioId => ({
            remiseriaId: id,
            duenioId
          }))
        });
      }
    }

    // Track update
    await prisma.appUsage.create({
      data: {
        userId,
        userEmail: req.user!.email,
        action: 'UPDATE_REMISERIA',
        details: JSON.stringify({ remiseriaId: id, changes: updateData }),
        ipAddress: req.ip,
        userAgent: req.get('User-Agent') || null
      }
    });

    invalidateDuenioLookupCache();

    const response: ApiResponse = {
      success: true,
      data: remiseria,
      message: 'Remisería actualizada exitosamente'
    };

    res.json(response);
  } catch (error) {
    console.error('Error al actualizar remisería:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
};

export const deleteRemiseria = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { id: userId, email } = req.user!;

    await prisma.remiseria.delete({
      where: { id }
    });
    invalidateRemiseriaCache(id);

    // Track deletion
    await prisma.appUsage.create({
      data: {
        userId,
        userEmail: email,
        action: 'DELETE_REMISERIA',
        details: JSON.stringify({ remiseriaId: id }),
        ipAddress: req.ip,
        userAgent: req.get('User-Agent') || null
      }
    });

    invalidateDuenioLookupCache();

    const response: ApiResponse = {
      success: true,
      message: 'Remisería eliminada exitosamente'
    };

    res.json(response);
  } catch (error) {
    console.error('Error al eliminar remisería:', error);
    res.status(500).json({
      success: false,
      error: 'Error interno del servidor'
    });
  }
}; 