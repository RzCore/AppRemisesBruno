import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';
import { getDuenioRemiseriasInfo } from '../lib/duenioLookupCache';

async function getDuenioRemiseriaId(userId?: string): Promise<string | null> {
  if (!userId) return null;
  const info = await getDuenioRemiseriasInfo(userId);
  if (info && info.remiseriaIds.length > 0) {
    return info.remiseriaIds[0];
  }
  const first = await prisma.remiseria.findFirst({ select: { id: true } });
  return first?.id || null;
}

const limpiarSoloDigitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');

async function resolverOCrearClienteAdminPorDni(params: {
  dni: string;
  nombre?: string;
  apellido?: string;
  telefono?: string;
  pin?: string;
  remiseriaId: string | null;
}) {
  const cleanDni = limpiarSoloDigitos(params.dni);
  const existente = await prisma.cliente.findUnique({ where: { dni: cleanDni } });
  if (existente) return existente;

  const bcrypt = await import('bcryptjs');
  const pinFinal = limpiarSoloDigitos(params.pin || '123456') || '123456';
  const passwordHash = await bcrypt.hash(pinFinal, 10);
  const emailGenerado = `${cleanDni}@cliente.brunoremises.com.ar`;

  const user = await prisma.user.create({
    data: {
      email: emailGenerado,
      passwordHash,
      rol: 'CLIENTE',
      activo: true
    }
  });

  return prisma.cliente.create({
    data: {
      nombre: params.nombre?.trim() || 'Admin',
      apellido: params.apellido?.trim() || 'Empresa',
      dni: cleanDni,
      telefono: limpiarSoloDigitos(params.telefono) || '00000000',
      email: emailGenerado,
      direccion: 'Chivilcoy, Buenos Aires',
      fechaNacimiento: new Date('1990-01-01T12:00:00.000Z'),
      activo: true,
      userId: user.id,
      remiseriaId: params.remiseriaId
    }
  });
}

export const duenioClientesController = {
  // Listar clientes para el módulo del dueño con métricas de Cuenta Corriente
  async getClientes(req: AuthenticatedRequest, res: Response) {
    try {
      const remiseriaId = await getDuenioRemiseriaId(req.user?.id);
      const { q, filtroCC } = req.query;

      const whereClause: any = {};
      if (remiseriaId) {
        whereClause.OR = [
          { remiseriaId },
          { remiseriaId: null }
        ];
      }

      if (q && typeof q === 'string' && q.trim()) {
        const term = q.trim();
        whereClause.AND = [
          {
            OR: [
              { nombre: { contains: term, mode: 'insensitive' } },
              { apellido: { contains: term, mode: 'insensitive' } },
              { telefono: { contains: term } },
              { dni: { contains: term } },
              { email: { contains: term, mode: 'insensitive' } },
              { direccion: { contains: term, mode: 'insensitive' } }
            ]
          }
        ];
      }

      if (filtroCC === 'habilitadas') {
        whereClause.cuentaCorrienteHabilitada = true;
      }

      const clientes = await prisma.cliente.findMany({
        where: whereClause,
        include: {
          _count: {
            select: {
              viajes: true,
              pagosCuentaCorriente: true,
              adminsDeEmpresa: { where: { activo: true } },
              autorizadosEmpresa: { where: { activo: true } }
            }
          },
          adminsDeEmpresa: {
            where: { activo: true },
            include: {
              adminCliente: {
                select: { id: true, nombre: true, apellido: true, dni: true, telefono: true }
              }
            }
          },
          pagosCuentaCorriente: {
            take: 5,
            orderBy: { fecha: 'desc' }
          },
          viajes: {
            take: 1,
            orderBy: { fecha: 'desc' },
            select: {
              id: true,
              fecha: true,
              origen: true,
              destino: true,
              precio: true,
              precioEmpresa: true,
              estado: true,
              metodoPago: true
            }
          }
        },
        orderBy: { nombre: 'asc' }
      });

      const clienteIds = clientes.map((c) => c.id);

      // Agregaciones exactas en PostgreSQL sobre TODO el historial (sin límite de 50 ni 1000 filas)
      // Lo cargado a cuenta corriente: precio pactado con la empresa (precioEmpresa) cuando existe;
      // si no, el precio del viaje
      const [completadosPorCliente, ccPorCliente, ccEmpresaPorCliente] = clienteIds.length > 0
        ? await Promise.all([
            prisma.viaje.groupBy({
              by: ['clienteId'],
              where: {
                clienteId: { in: clienteIds },
                estado: 'COMPLETADO'
              },
              _count: { _all: true }
            }),
            prisma.viaje.groupBy({
              by: ['clienteId'],
              where: {
                clienteId: { in: clienteIds },
                estado: 'COMPLETADO',
                metodoPago: 'CUENTA_CORRIENTE'
              },
              _count: { _all: true },
              _sum: { precio: true }
            }),
            prisma.viaje.groupBy({
              by: ['clienteId'],
              where: {
                clienteId: { in: clienteIds },
                estado: 'COMPLETADO',
                metodoPago: 'CUENTA_CORRIENTE',
                precioEmpresa: { not: null }
              },
              _sum: { precio: true, precioEmpresa: true }
            })
          ])
        : [[], [], []];
      const mapAjusteEmpresa = new Map<string, number>();
      for (const row of ccEmpresaPorCliente) {
        if (row.clienteId) {
          mapAjusteEmpresa.set(row.clienteId, Number(row._sum.precioEmpresa || 0) - Number(row._sum.precio || 0));
        }
      }

      const mapCompletados = new Map<string, number>();
      for (const row of completadosPorCliente) {
        if (row.clienteId) mapCompletados.set(row.clienteId, row._count._all);
      }

      const mapCC = new Map<string, { count: number; sum: number }>();
      for (const row of ccPorCliente) {
        if (row.clienteId) {
          mapCC.set(row.clienteId, {
            count: row._count._all,
            sum: Number(row._sum.precio || 0) + (mapAjusteEmpresa.get(row.clienteId) || 0)
          });
        }
      }

      const listado = clientes.map(c => {
        const viajesCompletadosCount = mapCompletados.get(c.id) || 0;
        const ccStats = mapCC.get(c.id) || { count: 0, sum: 0 };
        const totalGastadoCC = ccStats.sum;

        // El saldo actual es el saldo registrado en el perfil del cliente
        // Si nunca hizo pagos y saldoCuentaCorriente es 0 pero tiene viajes en CC, sincronizamos con totalGastadoCC
        let saldoPendiente = Math.max(0, Number(c.saldoCuentaCorriente || 0));
        if (saldoPendiente === 0 && (c.pagosCuentaCorriente?.length || 0) === 0 && totalGastadoCC > 0) {
          saldoPendiente = totalGastadoCC;
        }

        const ultimoViaje = c.viajes[0] || null;

        const { viajes, _count, ...clienteData } = c;

        return {
          ...clienteData,
          totalViajes: _count.viajes,
          viajesCompletados: viajesCompletadosCount,
          viajesCuentaCorriente: ccStats.count,
          totalGastadoCC,
          saldoPendiente,
          ultimoViaje: ultimoViaje ? {
            fecha: ultimoViaje.fecha,
            origen: ultimoViaje.origen,
            destino: ultimoViaje.destino,
            precio: ultimoViaje.metodoPago === 'CUENTA_CORRIENTE' && ultimoViaje.precioEmpresa !== null
              ? ultimoViaje.precioEmpresa
              : ultimoViaje.precio,
            metodoPago: ultimoViaje.metodoPago
          } : null
        };
      });

      // Si el filtro es "con_deuda", filtrar en memoria por saldo > 0
      const resultadoFinal = filtroCC === 'con_deuda' 
        ? listado.filter(c => c.saldoPendiente > 0)
        : listado;

      return res.json({
        success: true,
        data: resultadoFinal,
        message: 'Clientes obtenidos exitosamente'
      });
    } catch (error) {
      console.error('Error al obtener clientes para el dueño:', error);
      return res.status(500).json({
        success: false,
        message: 'Error interno del servidor al obtener clientes'
      });
    }
  },

  // Activar, desactivar o configurar cuenta corriente y tarifas de un cliente (exclusivo del Dueño)
  async toggleCuentaCorriente(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const {
        habilitada,
        limite,
        tipoTarifa,
        tarifaValorKm,
        tarifaPrecioTramo,
        tarifaValorHoraEspera,
        pagaChoferTipo,
        choferValorKm,
        choferPrecioTramo,
        choferValorHoraEspera
      } = req.body;

      const cliente = await prisma.cliente.findUnique({
        where: { id }
      });

      if (!cliente) {
        return res.status(404).json({
          success: false,
          message: 'Cliente no encontrado'
        });
      }

      const nuevoEstado = habilitada !== undefined ? Boolean(habilitada) : !cliente.cuentaCorrienteHabilitada;
      const nuevoLimite = limite !== undefined ? parseFloat(limite) || 0 : cliente.limiteCuentaCorriente;

      const dataToUpdate: any = {
        cuentaCorrienteHabilitada: nuevoEstado,
        limiteCuentaCorriente: nuevoLimite
      };

      if (tipoTarifa !== undefined) {
        dataToUpdate.tipoTarifa = tipoTarifa === 'PERSONALIZADA' ? 'PERSONALIZADA' : 'LISTA_NORMAL';
      }
      if (tarifaValorKm !== undefined) dataToUpdate.tarifaValorKm = parseFloat(tarifaValorKm) || 0;
      if (tarifaPrecioTramo !== undefined) dataToUpdate.tarifaPrecioTramo = parseFloat(tarifaPrecioTramo) || 0;
      if (tarifaValorHoraEspera !== undefined) dataToUpdate.tarifaValorHoraEspera = parseFloat(tarifaValorHoraEspera) || 0;

      if (pagaChoferTipo !== undefined) {
        dataToUpdate.pagaChoferTipo = pagaChoferTipo === 'PERSONALIZADO' ? 'PERSONALIZADO' : 'LISTA_NORMAL';
      }
      if (choferValorKm !== undefined) dataToUpdate.choferValorKm = parseFloat(choferValorKm) || 0;
      if (choferPrecioTramo !== undefined) dataToUpdate.choferPrecioTramo = parseFloat(choferPrecioTramo) || 0;
      if (choferValorHoraEspera !== undefined) dataToUpdate.choferValorHoraEspera = parseFloat(choferValorHoraEspera) || 0;

      const actualizado = await prisma.cliente.update({
        where: { id },
        data: dataToUpdate
      });

      // Notificar en tiempo real a la app del cliente para que aparezca/actualice Cuenta Corriente sin reloguear
      try {
        const { getIO } = await import('../lib/socket');
        const io = getIO();
        const remId = actualizado.remiseriaId || (await getDuenioRemiseriaId(req.user?.id));
        if (io && remId) {
          io.to(remId).emit('cliente_cuenta_corriente_actualizada', {
            clienteId: actualizado.id,
            cuentaCorrienteHabilitada: actualizado.cuentaCorrienteHabilitada,
            limiteCuentaCorriente: actualizado.limiteCuentaCorriente,
            saldoCuentaCorriente: actualizado.saldoCuentaCorriente,
            tipoTarifa: actualizado.tipoTarifa,
            tarifaValorKm: actualizado.tarifaValorKm,
            tarifaPrecioTramo: actualizado.tarifaPrecioTramo,
            tarifaValorHoraEspera: actualizado.tarifaValorHoraEspera
          });
        }
      } catch (wsErr) {
        console.warn('Aviso socket toggleCuentaCorriente:', wsErr);
      }

      return res.json({
        success: true,
        data: actualizado,
        message: nuevoEstado
          ? `Cuenta corriente y tarifas configuradas para ${cliente.nombre} ${cliente.apellido}`
          : `Cuenta corriente DESHABILITADA para ${cliente.nombre} ${cliente.apellido}`
      });
    } catch (error) {
      console.error('Error al actualizar cuenta corriente:', error);
      return res.status(500).json({
        success: false,
        message: 'Error al actualizar cuenta corriente del cliente'
      });
    }
  },

  // Obtener viajes del cliente (historial para conciliar cuenta corriente)
  async getViajesCliente(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;

      // Las tres consultas son independientes: en paralelo para no sumar viajes a la base
      const [cliente, viajes, pagos] = await Promise.all([
        prisma.cliente.findUnique({
          where: { id },
          select: {
            id: true,
            nombre: true,
            apellido: true,
            telefono: true,
            dni: true,
            cuentaCorrienteHabilitada: true,
            limiteCuentaCorriente: true,
            saldoCuentaCorriente: true,
            tipoTarifa: true,
            tarifaValorKm: true,
            tarifaPrecioTramo: true,
            tarifaValorHoraEspera: true,
            pagaChoferTipo: true,
            choferValorKm: true,
            choferPrecioTramo: true,
            choferValorHoraEspera: true
          }
        }),
        prisma.viaje.findMany({
          where: { clienteId: id },
          orderBy: { fecha: 'desc' },
          // El dueño ve lo pactado con la empresa (privado: omitido por defecto)
          omit: { precioEmpresa: false },
          include: {
            chofer: {
              select: { nombre: true, apellido: true, numeroChofer: true }
            },
            vehiculo: {
              select: { patente: true, modelo: true }
            }
          }
        }),
        prisma.pagoCuentaCorriente.findMany({
          where: { clienteId: id },
          orderBy: { fecha: 'desc' }
        })
      ]);

      if (!cliente) {
        return res.status(404).json({ success: false, message: 'Cliente no encontrado' });
      }

      // precioCobrado = lo que se le cobra al cliente (precio de la empresa si tiene tarifa pactada);
      // precio = lo que gana el chofer
      const viajesConCobro = viajes.map((v) => ({
        ...v,
        precioCobrado:
          v.metodoPago === 'CUENTA_CORRIENTE' && v.precioEmpresa !== null && v.precioEmpresa !== undefined
            ? Number(v.precioEmpresa)
            : Number(v.precio || 0),
      }));
      const totalGastadoCC = viajesConCobro
        .filter(v => v.estado === 'COMPLETADO' && v.metodoPago === 'CUENTA_CORRIENTE')
        .reduce((sum, v) => sum + v.precioCobrado, 0);

      const totalAbonado = pagos.reduce((sum, p) => sum + Number(p.monto || 0), 0);

      let saldoActual = Math.max(0, Number(cliente.saldoCuentaCorriente || 0));
      if (saldoActual === 0 && pagos.length === 0 && totalGastadoCC > 0) {
        saldoActual = totalGastadoCC;
      }

      return res.json({
        success: true,
        data: {
          cliente: {
            ...cliente,
            saldoPendiente: saldoActual,
            saldoCalculadoCC: saldoActual,
            totalGastadoCC,
            totalAbonado
          },
          viajes: viajesConCobro,
          pagos
        }
      });
    } catch (error) {
      console.error('Error al obtener viajes del cliente:', error);
      return res.status(500).json({ success: false, message: 'Error interno del servidor' });
    }
  },

  // Registrar abono o pago a cuenta corriente (soporta pago parcial o total)
  async registrarPago(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { monto, metodoPago, observaciones } = req.body;

      const pagoMonto = parseFloat(monto);
      if (isNaN(pagoMonto) || pagoMonto <= 0) {
        return res.status(400).json({ success: false, message: 'El importe del pago debe ser mayor a 0' });
      }

      // Transacción atómica + protección contra doble clic (mismo monto en los últimos 10 s)
      const resultadoTx = await prisma.$transaction(async (tx) => {
        const cliente = await tx.cliente.findUnique({
          where: { id },
          include: {
            viajes: {
              where: {
                estado: 'COMPLETADO',
                metodoPago: 'CUENTA_CORRIENTE'
              },
              select: { precio: true, precioEmpresa: true }
            },
            pagosCuentaCorriente: {
              take: 1,
              orderBy: { fecha: 'desc' }
            }
          }
        });

        if (!cliente) {
          return { errorStatus: 404, errorMessage: 'Cliente no encontrado' } as const;
        }

        const ultimoPago = cliente.pagosCuentaCorriente[0];
        if (
          ultimoPago &&
          Math.abs(Number(ultimoPago.monto) - pagoMonto) < 0.01 &&
          Date.now() - new Date(ultimoPago.fecha).getTime() < 10_000
        ) {
          return {
            errorStatus: 409,
            errorMessage: 'Ya se registró este mismo pago hace unos segundos (posible doble clic).'
          } as const;
        }

        let saldoAnterior = Math.max(0, Number(cliente.saldoCuentaCorriente || 0));
        // Auto-recuperación si nunca se inicializó saldoCuentaCorriente pero tiene viajes
        if (saldoAnterior === 0 && cliente.pagosCuentaCorriente.length === 0) {
          const totalCC = cliente.viajes.reduce((sum, v) => sum + Number(v.precioEmpresa ?? v.precio ?? 0), 0);
          if (totalCC > 0) {
            saldoAnterior = totalCC;
          }
        }

        if (saldoAnterior <= 0) {
          return {
            errorStatus: 400,
            errorMessage: 'El cliente no tiene saldo adeudado en cuenta corriente'
          } as const;
        }

        const nuevoSaldo = Math.max(0, saldoAnterior - pagoMonto);
        const esPagoTotal = nuevoSaldo === 0;
        const esPagoParcial = !esPagoTotal;

        const pagoRegistrado = await tx.pagoCuentaCorriente.create({
          data: {
            clienteId: id,
            monto: pagoMonto,
            saldoAnterior,
            saldoRestante: nuevoSaldo,
            metodoPago: (metodoPago || 'EFECTIVO').toUpperCase(),
            observaciones:
              observaciones?.trim() ||
              (esPagoTotal ? 'Cancelación total de cuenta corriente' : 'Abono parcial de cuenta corriente')
          }
        });

        const clienteActualizado = await tx.cliente.update({
          where: { id },
          data: {
            saldoCuentaCorriente: nuevoSaldo
          }
        });

        return {
          errorStatus: null,
          pagoRegistrado,
          clienteActualizado,
          nuevoSaldo,
          esPagoTotal,
          esPagoParcial
        } as const;
      });

      if (resultadoTx.errorStatus) {
        return res.status(resultadoTx.errorStatus).json({
          success: false,
          message: resultadoTx.errorMessage
        });
      }

      const { pagoRegistrado, clienteActualizado, nuevoSaldo, esPagoTotal, esPagoParcial } = resultadoTx;

      const mensaje = esPagoTotal
        ? `Pago total de $${pagoMonto.toLocaleString('es-AR')} registrado con éxito. La cuenta corriente quedó saldada.`
        : `Abono parcial de $${pagoMonto.toLocaleString('es-AR')} registrado con éxito. Nuevo saldo restante: $${nuevoSaldo.toLocaleString('es-AR')}.`;

      return res.json({
        success: true,
        data: {
          cliente: {
            ...clienteActualizado,
            saldoPendiente: nuevoSaldo
          },
          pago: pagoRegistrado,
          esPagoParcial
        },
        message: mensaje
      });
    } catch (error) {
      console.error('Error al registrar pago de cuenta corriente:', error);
      return res.status(500).json({ success: false, message: 'Error interno al registrar pago' });
    }
  },

  /**
   * POST /api/duenios/clientes/empresa
   * Crea una cuenta institucional / empresa con código único (ej: AMCOR, HOGAR) y Cuenta Corriente habilitada.
   */
  async crearClienteEmpresa(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      const rol = req.user?.rol;

      if (!userId || (rol !== 'DUENIO' && rol !== 'ADMIN')) {
        return res.status(403).json({ success: false, message: 'Acceso denegado. Solo Dueños.' });
      }

      const remiseriaId = await getDuenioRemiseriaId(userId);
      if (!remiseriaId) {
        return res.status(404).json({ success: false, message: 'Remisería no encontrada' });
      }

      const {
        nombre,
        cuit,
        codigoUnico,
        telefono,
        direccion,
        observaciones,
        pin,
        tipoTarifa,
        tarifaPrecioTramo,
        tarifaValorKm,
        tarifaValorHoraEspera,
        pagaChoferTipo,
        choferPrecioTramo,
        choferValorKm,
        choferValorHoraEspera,
        adminDni,
        adminNombre,
        adminApellido,
        adminTelefono
      } = req.body;
      const cleanNombre = String(nombre || '').trim();
      const cleanCuit = limpiarSoloDigitos(cuit);
      const cleanCodigo = String(codigoUnico || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');

      if (!cleanNombre || cleanNombre.length < 2) {
        return res.status(400).json({ success: false, message: 'Ingresá el nombre de la empresa o institución' });
      }
      if (cleanCuit.length !== 11) {
        return res.status(400).json({
          success: false,
          message: 'El CUIT de la empresa debe tener 11 dígitos (ej: 30712345679)'
        });
      }
      if (!cleanCodigo || cleanCodigo.length < 3 || cleanCodigo.length > 20) {
        return res.status(400).json({
          success: false,
          message: 'El código único debe tener entre 3 y 20 letras/números (ej: AMCOR, HOGAR)'
        });
      }

      const cleanAdminDni = limpiarSoloDigitos(adminDni);
      if (cleanAdminDni.length < 7 || cleanAdminDni.length > 8) {
        return res.status(400).json({
          success: false,
          message: 'Debés designar un administrador con DNI válido (7 u 8 dígitos)'
        });
      }

      const [existenteCodigo, existenteCuit] = await Promise.all([
        prisma.cliente.findFirst({ where: { dni: { equals: cleanCodigo, mode: 'insensitive' } } }),
        prisma.cliente.findFirst({ where: { cuit: cleanCuit } })
      ]);
      if (existenteCodigo) {
        return res.status(400).json({
          success: false,
          message: `Ya existe una cuenta registrada con el código "${cleanCodigo}"`
        });
      }
      if (existenteCuit) {
        return res.status(400).json({
          success: false,
          message: `Ya existe una empresa registrada con el CUIT ${cleanCuit}`
        });
      }

      const bcrypt = await import('bcryptjs');
      const pinFinal = String(pin || '123456').replace(/\D/g, '') || '123456';
      const passwordHash = await bcrypt.hash(pinFinal, 10);
      const emailGenerado = `${cleanCodigo.toLowerCase()}@empresa.brunoremises.com.ar`;
      const cleanTel = String(telefono || '').replace(/\D/g, '') || '00000000';
      const cleanDir = String(direccion || '').trim() || 'Chivilcoy, Buenos Aires';

      const direccionesFrecuentes =
        cleanDir && cleanDir.toLowerCase() !== 'chivilcoy, buenos aires'
          ? JSON.stringify([{ id: `sede-${Date.now()}`, alias: 'Sede', direccion: cleanDir, icono: 'trabajo' }])
          : null;

      const userCreado = await prisma.user.create({
        data: {
          email: emailGenerado,
          passwordHash,
          rol: 'CLIENTE',
          activo: true
        }
      });

      const tipoTarifaFinal = tipoTarifa === 'PERSONALIZADA' ? 'PERSONALIZADA' : 'LISTA_NORMAL';
      const pagaChoferTipoFinal = pagaChoferTipo === 'PERSONALIZADO' ? 'PERSONALIZADO' : 'LISTA_NORMAL';

      const clienteEmpresa = await prisma.cliente.create({
        data: {
          nombre: cleanNombre,
          apellido: '(Empresa)',
          dni: cleanCodigo,
          cuit: cleanCuit,
          telefono: cleanTel,
          email: emailGenerado,
          direccion: cleanDir,
          fechaNacimiento: new Date('1990-01-01T12:00:00.000Z'),
          direccionesFrecuentes,
          observaciones: observaciones ? String(observaciones).trim() : `Cuenta Empresa / Institución (Código: ${cleanCodigo})`,
          activo: true,
          cuentaCorrienteHabilitada: true,
          tipoTarifa: tipoTarifaFinal,
          tarifaPrecioTramo: tipoTarifaFinal === 'PERSONALIZADA' && tarifaPrecioTramo !== undefined ? Number(tarifaPrecioTramo) : null,
          tarifaValorKm: tipoTarifaFinal === 'PERSONALIZADA' && tarifaValorKm !== undefined ? Number(tarifaValorKm) : null,
          tarifaValorHoraEspera: tipoTarifaFinal === 'PERSONALIZADA' && tarifaValorHoraEspera !== undefined ? Number(tarifaValorHoraEspera) : null,
          pagaChoferTipo: pagaChoferTipoFinal,
          choferPrecioTramo: pagaChoferTipoFinal === 'PERSONALIZADO' && choferPrecioTramo !== undefined ? Number(choferPrecioTramo) : null,
          choferValorKm: pagaChoferTipoFinal === 'PERSONALIZADO' && choferValorKm !== undefined ? Number(choferValorKm) : null,
          choferValorHoraEspera: pagaChoferTipoFinal === 'PERSONALIZADO' && choferValorHoraEspera !== undefined ? Number(choferValorHoraEspera) : null,
          userId: userCreado.id,
          remiseriaId
        }
      });

      let adminAsignado = null;
      if (cleanAdminDni) {
        const adminCliente = await resolverOCrearClienteAdminPorDni({
          dni: cleanAdminDni,
          nombre: adminNombre,
          apellido: adminApellido || cleanNombre,
          telefono: adminTelefono || cleanTel,
          remiseriaId
        });
        adminAsignado = await prisma.empresaAdmin.upsert({
          where: {
            empresaId_adminClienteId: {
              empresaId: clienteEmpresa.id,
              adminClienteId: adminCliente.id
            }
          },
          update: { activo: true, asignadoPorUserId: userId },
          create: {
            empresaId: clienteEmpresa.id,
            adminClienteId: adminCliente.id,
            activo: true,
            asignadoPorUserId: userId
          },
          include: {
            adminCliente: { select: { id: true, nombre: true, apellido: true, dni: true, telefono: true } }
          }
        });
      }

      return res.status(201).json({
        success: true,
        data: { ...clienteEmpresa, adminAsignado },
        message: cleanAdminDni
          ? `Empresa "${cleanNombre}" creada (${cleanCodigo}) y admin DNI ${cleanAdminDni} asignado.`
          : `Empresa "${cleanNombre}" creada con código único ${cleanCodigo} y Cuenta Corriente activa.`
      });
    } catch (error) {
      console.error('Error al crear cuenta empresa:', error);
      return res.status(500).json({ success: false, message: 'Error interno al crear empresa' });
    }
  },

  /**
   * GET /api/duenios/clientes/:id/empresa-gestion
   * Lista admins asignados y DNIs autorizados de una empresa/institución (solo Dueño / Admin).
   */
  async getEmpresaGestion(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const empresa = await prisma.cliente.findUnique({
        where: { id },
        select: {
          id: true,
          nombre: true,
          apellido: true,
          dni: true,
          cuit: true,
          cuentaCorrienteHabilitada: true,
          adminsDeEmpresa: {
            where: { activo: true },
            orderBy: { createdAt: 'desc' },
            include: {
              adminCliente: {
                select: { id: true, nombre: true, apellido: true, dni: true, telefono: true }
              }
            }
          },
          autorizadosEmpresa: {
            where: { activo: true },
            orderBy: { createdAt: 'desc' }
          }
        }
      });

      if (!empresa) {
        return res.status(404).json({ success: false, message: 'Empresa no encontrada' });
      }

      return res.json({
        success: true,
        data: {
          empresa: {
            id: empresa.id,
            nombre: empresa.nombre,
            codigoUnico: empresa.dni,
            cuit: empresa.cuit,
            cuentaCorrienteHabilitada: empresa.cuentaCorrienteHabilitada
          },
          admins: empresa.adminsDeEmpresa.map((a) => ({
            id: a.id,
            adminClienteId: a.adminClienteId,
            dni: a.adminCliente.dni,
            nombre: a.adminCliente.nombre,
            apellido: a.adminCliente.apellido,
            telefono: a.adminCliente.telefono,
            createdAt: a.createdAt
          })),
          autorizados: empresa.autorizadosEmpresa
        }
      });
    } catch (error) {
      console.error('Error obteniendo gestión de empresa:', error);
      return res.status(500).json({ success: false, message: 'Error interno al obtener gestión de empresa' });
    }
  },

  /**
   * POST /api/duenios/clientes/:id/empresa-admins
   * Asigna un administrador (por DNI) a una cuenta empresa/institución.
   */
  async asignarAdminEmpresa(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      const { id } = req.params;
      const { dni, nombre, apellido, telefono } = req.body;
      const cleanDni = limpiarSoloDigitos(dni);

      if (cleanDni.length < 7 || cleanDni.length > 8) {
        return res.status(400).json({ success: false, message: 'El DNI del administrador debe tener 7 u 8 dígitos' });
      }

      const empresa = await prisma.cliente.findUnique({
        where: { id },
        select: { id: true, nombre: true, remiseriaId: true }
      });
      if (!empresa) {
        return res.status(404).json({ success: false, message: 'Empresa no encontrada' });
      }

      const remiseriaId = empresa.remiseriaId || (await getDuenioRemiseriaId(userId));
      const adminCliente = await resolverOCrearClienteAdminPorDni({
        dni: cleanDni,
        nombre,
        apellido: apellido || empresa.nombre,
        telefono,
        remiseriaId
      });

      const asignacion = await prisma.empresaAdmin.upsert({
        where: {
          empresaId_adminClienteId: {
            empresaId: id,
            adminClienteId: adminCliente.id
          }
        },
        update: { activo: true, asignadoPorUserId: userId || null },
        create: {
          empresaId: id,
          adminClienteId: adminCliente.id,
          activo: true,
          asignadoPorUserId: userId || null
        },
        include: {
          adminCliente: { select: { id: true, nombre: true, apellido: true, dni: true, telefono: true } }
        }
      });

      return res.status(201).json({
        success: true,
        data: {
          id: asignacion.id,
          adminClienteId: asignacion.adminClienteId,
          dni: asignacion.adminCliente.dni,
          nombre: asignacion.adminCliente.nombre,
          apellido: asignacion.adminCliente.apellido,
          telefono: asignacion.adminCliente.telefono
        },
        message: `Admin DNI ${cleanDni} asignado a ${empresa.nombre}`
      });
    } catch (error) {
      console.error('Error al asignar admin de empresa:', error);
      return res.status(500).json({ success: false, message: 'Error interno al asignar administrador' });
    }
  },

  /**
   * DELETE /api/duenios/clientes/:id/empresa-admins/:adminClienteId
   * Quita un administrador de la empresa.
   */
  async quitarAdminEmpresa(req: AuthenticatedRequest, res: Response) {
    try {
      const { id, adminClienteId } = req.params;
      const existente = await prisma.empresaAdmin.findUnique({
        where: { empresaId_adminClienteId: { empresaId: id, adminClienteId } }
      });
      if (!existente) {
        return res.status(404).json({ success: false, message: 'Administrador no encontrado en esta empresa' });
      }

      await prisma.empresaAdmin.delete({
        where: { empresaId_adminClienteId: { empresaId: id, adminClienteId } }
      });

      return res.json({ success: true, message: 'Administrador desvinculado correctamente' });
    } catch (error) {
      console.error('Error al quitar admin de empresa:', error);
      return res.status(500).json({ success: false, message: 'Error interno al quitar administrador' });
    }
  },

  /**
   * POST /api/duenios/clientes/:id/empresa-autorizados
   * El dueño carga un DNI autorizado a viajar a cargo de una empresa/institución.
   */
  async agregarAutorizadoEmpresa(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { dni, nombre, apellido } = req.body;
      const cleanDni = limpiarSoloDigitos(dni);

      if (cleanDni.length < 7 || cleanDni.length > 8) {
        return res.status(400).json({ success: false, message: 'El DNI autorizado debe tener 7 u 8 dígitos' });
      }

      const empresa = await prisma.cliente.findUnique({ where: { id }, select: { id: true } });
      if (!empresa) {
        return res.status(404).json({ success: false, message: 'Empresa no encontrada' });
      }

      const autorizado = await prisma.empresaAutorizado.upsert({
        where: { empresaId_dni: { empresaId: id, dni: cleanDni } },
        update: {
          activo: true,
          nombre: nombre ? String(nombre).trim() : undefined,
          apellido: apellido ? String(apellido).trim() : undefined,
          creadoPorUserId: req.user?.id || null
        },
        create: {
          empresaId: id,
          dni: cleanDni,
          nombre: nombre ? String(nombre).trim() : null,
          apellido: apellido ? String(apellido).trim() : null,
          activo: true,
          creadoPorUserId: req.user?.id || null
        }
      });

      return res.status(201).json({
        success: true,
        data: autorizado,
        message: `DNI ${cleanDni} autorizado correctamente`
      });
    } catch (error) {
      console.error('Error al agregar autorizado de empresa:', error);
      return res.status(500).json({ success: false, message: 'Error interno al autorizar DNI' });
    }
  },

  /**
   * DELETE /api/duenios/clientes/:id/empresa-autorizados/:autorizadoId
   * El dueño elimina un DNI autorizado de una empresa/institución.
   */
  async eliminarAutorizadoEmpresa(req: AuthenticatedRequest, res: Response) {
    try {
      const { id, autorizadoId } = req.params;
      const existente = await prisma.empresaAutorizado.findFirst({
        where: { id: autorizadoId, empresaId: id }
      });
      if (!existente) {
        return res.status(404).json({ success: false, message: 'Autorizado no encontrado' });
      }

      await prisma.empresaAutorizado.delete({ where: { id: autorizadoId } });
      return res.json({ success: true, message: `DNI ${existente.dni} eliminado de autorizados` });
    } catch (error) {
      console.error('Error al eliminar autorizado de empresa:', error);
      return res.status(500).json({ success: false, message: 'Error interno al eliminar autorizado' });
    }
  },

  /**
   * PATCH /api/duenios/clientes/:id/cuit
   * Permite actualizar el CUIT de una cuenta empresa existente.
   */
  async actualizarCuitEmpresa(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const cleanCuit = limpiarSoloDigitos(req.body?.cuit);
      if (cleanCuit.length !== 11) {
        return res.status(400).json({ success: false, message: 'El CUIT debe tener 11 dígitos' });
      }
      const duplicado = await prisma.cliente.findFirst({
        where: { cuit: cleanCuit, id: { not: id } },
        select: { id: true, nombre: true }
      });
      if (duplicado) {
        return res.status(400).json({
          success: false,
          message: `El CUIT ${cleanCuit} ya pertenece a "${duplicado.nombre}"`
        });
      }
      const actualizado = await prisma.cliente.update({
        where: { id },
        data: { cuit: cleanCuit },
        select: { id: true, cuit: true, nombre: true }
      });
      return res.json({ success: true, data: actualizado, message: `CUIT ${cleanCuit} actualizado` });
    } catch (error) {
      console.error('Error al actualizar CUIT:', error);
      return res.status(500).json({ success: false, message: 'Error interno al actualizar CUIT' });
    }
  },

  async actualizarClienteEmpresa(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      const rol = req.user?.rol;
      if (!userId || (rol !== 'DUENIO' && rol !== 'ADMIN')) {
        return res.status(403).json({ success: false, message: 'Acceso denegado. Solo Dueños.' });
      }

      const { id } = req.params;
      const existing = await prisma.cliente.findUnique({ where: { id } });
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Empresa no encontrada' });
      }
      if (existing.apellido !== '(Empresa)' && existing.apellido !== '(Institución)') {
        return res.status(400).json({ success: false, message: 'Solo se pueden editar cuentas de tipo Empresa o Institución' });
      }
      if (rol === 'DUENIO') {
        const info = await getDuenioRemiseriasInfo(userId);
        if (info && existing.remiseriaId && !info.remiseriaIds.includes(existing.remiseriaId)) {
          return res.status(403).json({ success: false, message: 'No tienes permisos para editar esta empresa' });
        }
      }

      const { nombre, cuit, codigoUnico, telefono, direccion, observaciones, pin } = req.body || {};
      const cleanNombre = String(nombre ?? existing.nombre ?? '').trim();
      const cleanCuit = limpiarSoloDigitos(cuit ?? existing.cuit);
      const cleanCodigo = String(codigoUnico ?? existing.dni ?? '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');

      if (!cleanNombre || cleanNombre.length < 2) {
        return res.status(400).json({ success: false, message: 'Ingresá el nombre de la empresa o institución' });
      }
      if (cleanCuit.length !== 11) {
        return res.status(400).json({ success: false, message: 'El CUIT de la empresa debe tener 11 dígitos' });
      }
      if (!cleanCodigo || cleanCodigo.length < 3 || cleanCodigo.length > 20) {
        return res.status(400).json({
          success: false,
          message: 'El código único debe tener entre 3 y 20 letras/números'
        });
      }

      const [duplicadoCodigo, duplicadoCuit] = await Promise.all([
        prisma.cliente.findFirst({
          where: { dni: { equals: cleanCodigo, mode: 'insensitive' }, id: { not: id } },
          select: { id: true, nombre: true }
        }),
        prisma.cliente.findFirst({
          where: { cuit: cleanCuit, id: { not: id } },
          select: { id: true, nombre: true }
        })
      ]);

      if (duplicadoCodigo) {
        return res.status(400).json({
          success: false,
          message: `Ya existe otra cuenta con el código "${cleanCodigo}"`
        });
      }
      if (duplicadoCuit) {
        return res.status(400).json({
          success: false,
          message: `El CUIT ${cleanCuit} ya pertenece a "${duplicadoCuit.nombre}"`
        });
      }

      const updateData: any = {
        nombre: cleanNombre,
        cuit: cleanCuit,
        dni: cleanCodigo,
      };
      if (telefono !== undefined) {
        updateData.telefono = String(telefono || '').replace(/\D/g, '') || '00000000';
      }
      if (direccion !== undefined) {
        updateData.direccion = String(direccion || '').trim() || 'Chivilcoy, Buenos Aires';
      }
      if (observaciones !== undefined) {
        updateData.observaciones = String(observaciones || '').trim() || null;
      }

      const pinDigits = pin !== undefined ? limpiarSoloDigitos(pin) : '';
      if (pinDigits && existing.userId) {
        const bcrypt = await import('bcryptjs');
        const passwordHash = await bcrypt.hash(pinDigits, 10);
        await prisma.user.update({
          where: { id: existing.userId },
          data: { passwordHash }
        });
      }

      const actualizado = await prisma.cliente.update({
        where: { id },
        data: updateData
      });

      return res.json({
        success: true,
        data: actualizado,
        message: `Empresa "${cleanNombre}" actualizada correctamente`
      });
    } catch (error) {
      console.error('Error al actualizar empresa:', error);
      return res.status(500).json({ success: false, message: 'Error interno al actualizar la empresa' });
    }
  },

  // Radiografía 360° de un cliente para el dueño
  async getRadiografiaCliente(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;

      const [cliente, viajes, pagos] = await Promise.all([
        prisma.cliente.findUnique({
          where: { id },
          select: {
            id: true,
            nombre: true,
            apellido: true,
            dni: true,
            dniVerificado: true,
            cuit: true,
            telefono: true,
            email: true,
            direccion: true,
            observaciones: true,
            activo: true,
            preferenciaSexoChofer: true,
            cuentaCorrienteHabilitada: true,
            limiteCuentaCorriente: true,
            saldoCuentaCorriente: true,
            createdAt: true,
            _count: {
              select: {
                adminsDeEmpresa: { where: { activo: true } },
                autorizadosEmpresa: { where: { activo: true } }
              }
            }
          }
        }),
        prisma.viaje.findMany({
          where: { clienteId: id },
          orderBy: { fecha: 'desc' },
          select: {
            id: true,
            fecha: true,
            origen: true,
            destino: true,
            estado: true,
            precio: true,
            metodoPago: true,
            distanciaKmConPasajero: true,
            canceladoPor: true,
            motivoCancelacion: true,
            choferId: true,
            chofer: {
              select: { id: true, nombre: true, apellido: true, numeroChofer: true }
            },
            vehiculo: {
              select: { patente: true, modelo: true }
            }
          }
        }),
        prisma.pagoCuentaCorriente.findMany({
          where: { clienteId: id },
          orderBy: { fecha: 'desc' },
          take: 5
        })
      ]);

      if (!cliente) {
        return res.status(404).json({ success: false, message: 'Cliente no encontrado' });
      }

      const ahora = Date.now();
      const hace30Dias = ahora - 30 * 24 * 60 * 60 * 1000;
      const hace90Dias = ahora - 90 * 24 * 60 * 60 * 1000;

      let completados = 0;
      let cancelados = 0;
      let canceladosPorCliente = 0;
      let impagos = 0;
      let totalFacturado = 0;
      let kmTotales = 0;
      let viajesUltimos30Dias = 0;
      let viajesUltimos90Dias = 0;
      let facturadoUltimos90Dias = 0;

      const metodosPago: Record<string, number> = {
        EFECTIVO: 0,
        TRANSFERENCIA: 0,
        CUENTA_CORRIENTE: 0
      };
      const origenesMap = new Map<string, number>();
      const destinosMap = new Map<string, number>();
      const choferesMap = new Map<string, { nombre: string; numeroChofer: string | null; cantidad: number }>();

      for (const v of viajes) {
        const fechaMs = new Date(v.fecha).getTime();
        const precioNum = Number(v.precio || 0);

        if (v.estado === 'COMPLETADO') {
          completados += 1;
          totalFacturado += precioNum;
          kmTotales += Number(v.distanciaKmConPasajero || 0);

          if (fechaMs >= hace30Dias) viajesUltimos30Dias += 1;
          if (fechaMs >= hace90Dias) {
            viajesUltimos90Dias += 1;
            facturadoUltimos90Dias += precioNum;
          }

          if (v.metodoPago && metodosPago[v.metodoPago] !== undefined) {
            metodosPago[v.metodoPago] += 1;
          }

          if (v.origen) {
            origenesMap.set(v.origen, (origenesMap.get(v.origen) || 0) + 1);
          }
          if (v.destino) {
            destinosMap.set(v.destino, (destinosMap.get(v.destino) || 0) + 1);
          }
          if (v.chofer) {
            const key = v.chofer.id;
            const actual = choferesMap.get(key);
            if (actual) {
              actual.cantidad += 1;
            } else {
              choferesMap.set(key, {
                nombre: `${v.chofer.nombre} ${v.chofer.apellido || ''}`.trim(),
                numeroChofer: v.chofer.numeroChofer || null,
                cantidad: 1
              });
            }
          }
        } else if (v.estado === 'CANCELADO') {
          cancelados += 1;
          if (v.canceladoPor === 'CLIENTE') {
            canceladosPorCliente += 1;
          }
        } else if (v.estado === 'IMPAGO') {
          impagos += 1;
        }
      }

      const baseCumplimiento = completados + canceladosPorCliente + impagos;
      const tasaCumplimiento =
        baseCumplimiento > 0 ? Math.round((completados / baseCumplimiento) * 100) : 100;

      const topEntries = (m: Map<string, number>) =>
        Array.from(m.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([direccion, cantidad]) => ({ direccion, cantidad }));

      const choferesFrecuentes = Array.from(choferesMap.values())
        .sort((a, b) => b.cantidad - a.cantidad)
        .slice(0, 3);

      return res.json({
        success: true,
        data: {
          cliente,
          resumen: {
            totalViajes: viajes.length,
            completados,
            cancelados,
            canceladosPorCliente,
            impagos,
            tasaCumplimiento,
            totalFacturado,
            ticketPromedio: completados > 0 ? totalFacturado / completados : 0,
            kmTotales,
            viajesUltimos30Dias,
            viajesUltimos90Dias,
            facturadoUltimos90Dias,
            primerViajeFecha: viajes.length > 0 ? viajes[viajes.length - 1].fecha : null,
            ultimoViajeFecha: viajes.length > 0 ? viajes[0].fecha : null,
            metodosPago,
            origenesFrecuentes: topEntries(origenesMap),
            destinosFrecuentes: topEntries(destinosMap),
            choferesFrecuentes
          },
          ultimosViajes: viajes.slice(0, 15).map((v) => ({
            ...v,
            precio: Number(v.precio || 0)
          })),
          pagosRecientes: pagos
        }
      });
    } catch (error) {
      console.error('Error al obtener radiografía del cliente:', error);
      return res.status(500).json({ success: false, message: 'Error interno al obtener la radiografía del cliente' });
    }
  }
};
