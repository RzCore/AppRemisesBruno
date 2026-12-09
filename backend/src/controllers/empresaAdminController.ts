import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';

const limpiarDni = (v: unknown) => String(v ?? '').replace(/\D/g, '');

async function getClienteIdFromReq(req: AuthenticatedRequest): Promise<string | null> {
  if (req.user?.cliente?.id) return req.user.cliente.id;
  if (!req.user?.id) return null;
  const cl = await prisma.cliente.findUnique({
    where: { userId: req.user.id },
    select: { id: true }
  });
  return cl?.id || null;
}

async function verificarAdminDeEmpresa(clienteId: string, empresaId: string): Promise<boolean> {
  const admin = await prisma.empresaAdmin.findUnique({
    where: {
      empresaId_adminClienteId: {
        empresaId,
        adminClienteId: clienteId
      }
    },
    select: { activo: true }
  });
  return Boolean(admin?.activo);
}

export const empresaAdminController = {
  /**
   * GET /api/cliente/empresa-admin/mis-empresas
   * Lista las empresas que administra el cliente autenticado, junto con sus DNIs autorizados.
   */
  async getMisEmpresas(req: AuthenticatedRequest, res: Response) {
    try {
      const clienteId = await getClienteIdFromReq(req);
      if (!clienteId) {
        return res.status(401).json({ success: false, message: 'Cliente no autenticado' });
      }

      const asignaciones = await prisma.empresaAdmin.findMany({
        where: { adminClienteId: clienteId, activo: true },
        include: {
          empresa: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              dni: true,
              telefono: true,
              direccion: true,
              cuentaCorrienteHabilitada: true,
              saldoCuentaCorriente: true,
              limiteCuentaCorriente: true,
              autorizadosEmpresa: {
                where: { activo: true },
                orderBy: { createdAt: 'desc' },
                select: {
                  id: true,
                  dni: true,
                  nombre: true,
                  apellido: true,
                  activo: true,
                  createdAt: true
                }
              }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      });

      const empresas = asignaciones.map((a) => ({
        id: a.empresa.id,
        nombre: a.empresa.nombre,
        codigoUnico: a.empresa.dni,
        telefono: a.empresa.telefono,
        direccion: a.empresa.direccion,
        cuentaCorrienteHabilitada: a.empresa.cuentaCorrienteHabilitada,
        saldoCuentaCorriente: a.empresa.saldoCuentaCorriente,
        limiteCuentaCorriente: a.empresa.limiteCuentaCorriente,
        autorizados: a.empresa.autorizadosEmpresa
      }));

      return res.json({ success: true, data: empresas });
    } catch (error) {
      console.error('Error al obtener empresas administradas:', error);
      return res.status(500).json({ success: false, message: 'Error al obtener empresas administradas' });
    }
  },

  /**
   * POST /api/cliente/empresa-admin/:empresaId/autorizados
   * Da de alta (o reactiva) un DNI autorizado a viajar a cargo de la empresa.
   * Solo permitido para admins asignados a esa empresa.
   */
  async agregarAutorizado(req: AuthenticatedRequest, res: Response) {
    try {
      const clienteId = await getClienteIdFromReq(req);
      if (!clienteId) {
        return res.status(401).json({ success: false, message: 'Cliente no autenticado' });
      }

      const { empresaId } = req.params;
      const esAdmin = await verificarAdminDeEmpresa(clienteId, empresaId);
      if (!esAdmin) {
        return res.status(403).json({
          success: false,
          message: 'No tenés permisos de administrador sobre esta empresa'
        });
      }

      const cleanDni = limpiarDni(req.body?.dni);
      if (cleanDni.length < 7 || cleanDni.length > 8) {
        return res.status(400).json({
          success: false,
          message: 'Ingresá un DNI válido de 7 u 8 dígitos'
        });
      }

      const nombre = req.body?.nombre ? String(req.body.nombre).trim() : null;
      const apellido = req.body?.apellido ? String(req.body.apellido).trim() : null;

      const autorizado = await prisma.empresaAutorizado.upsert({
        where: {
          empresaId_dni: {
            empresaId,
            dni: cleanDni
          }
        },
        update: {
          activo: true,
          nombre: nombre || undefined,
          apellido: apellido || undefined,
          creadoPorUserId: req.user?.id || null
        },
        create: {
          empresaId,
          dni: cleanDni,
          nombre,
          apellido,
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
      return res.status(500).json({ success: false, message: 'Error al autorizar DNI' });
    }
  },

  /**
   * DELETE /api/cliente/empresa-admin/:empresaId/autorizados/:autorizadoId
   * Quita la autorización de viaje para un DNI en esa empresa.
   */
  async eliminarAutorizado(req: AuthenticatedRequest, res: Response) {
    try {
      const clienteId = await getClienteIdFromReq(req);
      if (!clienteId) {
        return res.status(401).json({ success: false, message: 'Cliente no autenticado' });
      }

      const { empresaId, autorizadoId } = req.params;
      const esAdmin = await verificarAdminDeEmpresa(clienteId, empresaId);
      if (!esAdmin) {
        return res.status(403).json({
          success: false,
          message: 'No tenés permisos de administrador sobre esta empresa'
        });
      }

      const existente = await prisma.empresaAutorizado.findFirst({
        where: { id: autorizadoId, empresaId }
      });
      if (!existente) {
        return res.status(404).json({ success: false, message: 'Autorizado no encontrado' });
      }

      await prisma.empresaAutorizado.delete({ where: { id: autorizadoId } });

      return res.json({
        success: true,
        message: `DNI ${existente.dni} eliminado de la lista de autorizados`
      });
    } catch (error) {
      console.error('Error al eliminar autorizado de empresa:', error);
      return res.status(500).json({ success: false, message: 'Error al eliminar autorizado' });
    }
  }
};
