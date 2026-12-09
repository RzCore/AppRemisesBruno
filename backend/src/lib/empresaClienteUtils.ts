import { prisma } from './prisma';

export async function obtenerContextoEmpresasCliente(clienteId: string, dni?: string | null) {
  const [adminsDe, autorizacionesDe] = await Promise.all([
    prisma.empresaAdmin.findMany({
      where: { adminClienteId: clienteId, activo: true },
      include: {
        empresa: {
          select: {
            id: true,
            nombre: true,
            dni: true,
            cuentaCorrienteHabilitada: true,
          },
        },
      },
    }),
    dni
      ? prisma.empresaAutorizado.findMany({
          where: { dni, activo: true },
          include: {
            empresa: {
              select: {
                id: true,
                nombre: true,
                dni: true,
                cuentaCorrienteHabilitada: true,
              },
            },
          },
        })
      : Promise.resolve([]),
  ]);

  const empresasAdministradas = adminsDe.map((a) => ({
    id: a.empresa.id,
    nombre: a.empresa.nombre,
    codigoUnico: a.empresa.dni,
    cuentaCorrienteHabilitada: a.empresa.cuentaCorrienteHabilitada,
  }));

  const empresasAutorizadas = autorizacionesDe
    .filter((au) => au.empresa.cuentaCorrienteHabilitada)
    .map((au) => ({
      id: au.empresa.id,
      nombre: au.empresa.nombre,
      codigoUnico: au.empresa.dni,
    }));

  return { empresasAdministradas, empresasAutorizadas };
}
