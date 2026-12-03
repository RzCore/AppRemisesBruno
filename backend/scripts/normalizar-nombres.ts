/**
 * Corrige los nombres de personas ya cargados para que queden en "Nombre Propio".
 * Por defecto solo muestra lo que cambiaría. Para aplicar:
 *   npx ts-node scripts/normalizar-nombres.ts --aplicar
 *
 * Igual que la extensión de Prisma, salvo que acá el nombre del pasajero en viajes/reservas se
 * normaliza completo (también MAYÚSCULAS), porque se puede excluir a los clientes empresa por nombre.
 */
import { prisma } from '../src/lib/prisma';
import { APELLIDOS_EMPRESA, CAMPOS_NOMBRE_PERSONA, nombrePropio } from '../src/lib/nombrePropio';

const aplicar = process.argv.includes('--aplicar');

async function main() {
  const empresas = await prisma.cliente.findMany({
    where: { apellido: { in: [...APELLIDOS_EMPRESA] } },
    select: { nombre: true },
  });
  const nombresEmpresa = new Set(empresas.map((e) => e.nombre.trim()));

  let total = 0;

  for (const [modelo, campos] of Object.entries(CAMPOS_NOMBRE_PERSONA)) {
    const delegate = (prisma as any)[modelo];
    const nombresCampos = Object.keys(campos);
    const select = Object.fromEntries([['id', true], ...nombresCampos.map((c) => [c, true])]);
    let filas: any[] = await delegate.findMany({ select });
    if (modelo === 'cliente') filas = filas.filter((f) => !APELLIDOS_EMPRESA.has(String(f.apellido).trim()));

    for (const campo of nombresCampos) {
      // Agrupar por valor original: un update por valor distinto (menos viajes a la BD).
      const cambios = new Map<string, { nuevo: string; ids: string[] }>();
      for (const fila of filas) {
        const v = fila[campo];
        if (typeof v !== 'string' || nombresEmpresa.has(v.trim())) continue;
        const nuevo = nombrePropio(v);
        if (nuevo === v) continue;
        const c = cambios.get(v) ?? { nuevo, ids: [] };
        c.ids.push(fila.id);
        cambios.set(v, c);
      }
      if (!cambios.size) continue;

      console.log(`\n${modelo}.${campo}: ${cambios.size} valores distintos a corregir`);
      for (const [viejo, { nuevo, ids }] of cambios) {
        total += ids.length;
        console.log(`  "${viejo}" → "${nuevo}"${ids.length > 1 ? ` (${ids.length} filas)` : ''}`);
        if (aplicar) {
          await delegate.updateMany({ where: { id: { in: ids } }, data: { [campo]: nuevo } });
        }
      }
    }
  }

  console.log(`\n${total} filas ${aplicar ? 'corregidas' : 'a corregir (correr con --aplicar para guardar)'}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
