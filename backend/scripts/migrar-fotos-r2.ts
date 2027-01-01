import 'dotenv/config';
import { prisma } from '../src/lib/prisma';
import { isR2Configured, procesarFotoPerfil, procesarVoucherArt } from '../src/services/r2Storage';

const isDryRun = process.argv.includes('--dry-run');

async function migrarTabla(
  label: 'clientes' | 'choferes',
  findIds: () => Promise<Array<{ id: string }>>,
  findOne: (id: string) => Promise<{ id: string; fotoUrl: string | null } | null>,
  updateOne: (id: string, fotoUrl: string) => Promise<void>
) {
  const registros = await findIds();
  console.log(`\n[${label}] Encontrados ${registros.length} registros con foto base64.`);

  if (isDryRun || registros.length === 0) {
    return { total: registros.length, migrados: 0, errores: 0 };
  }

  let migrados = 0;
  let errores = 0;

  for (let i = 0; i < registros.length; i++) {
    const { id } = registros[i];
    try {
      const actual = await findOne(id);
      if (!actual?.fotoUrl || !actual.fotoUrl.startsWith('data:image/')) {
        continue;
      }

      const nuevaUrl = await procesarFotoPerfil(actual.fotoUrl, {
        folder: label,
        entityId: id,
        previousUrl: null,
      });

      if (nuevaUrl && nuevaUrl.startsWith('http')) {
        await updateOne(id, nuevaUrl);
        migrados++;
        console.log(`[${label}] (${i + 1}/${registros.length}) ${id} -> ${nuevaUrl}`);
      } else {
        errores++;
        console.warn(`[${label}] (${i + 1}/${registros.length}) ${id} no devolvió URL pública.`);
      }
    } catch (err) {
      errores++;
      console.error(`[${label}] (${i + 1}/${registros.length}) Error migrando ${id}:`, err);
    }
  }

  return { total: registros.length, migrados, errores };
}

async function main() {
  console.log(`=== Migración de fotos Base64 -> Cloudflare R2 ${isDryRun ? '(DRY RUN)' : ''} ===`);

  if (!isDryRun && !isR2Configured()) {
    console.error('Error: Faltan variables R2_* en backend/.env. Abortando.');
    process.exit(1);
  }

  const resClientes = await migrarTabla(
    'clientes',
    () =>
      prisma.cliente.findMany({
        where: { fotoUrl: { startsWith: 'data:image/' } },
        select: { id: true },
      }),
    (id) =>
      prisma.cliente.findUnique({
        where: { id },
        select: { id: true, fotoUrl: true },
      }),
    async (id, fotoUrl) => {
      await prisma.cliente.update({ where: { id }, data: { fotoUrl } });
    }
  );

  const resChoferes = await migrarTabla(
    'choferes',
    () =>
      prisma.chofer.findMany({
        where: { fotoUrl: { startsWith: 'data:image/' } },
        select: { id: true },
      }),
    (id) =>
      prisma.chofer.findUnique({
        where: { id },
        select: { id: true, fotoUrl: true },
      }),
    async (id, fotoUrl) => {
      await prisma.chofer.update({ where: { id }, data: { fotoUrl } });
    }
  );

  console.log('\n=== Resumen ===');
  console.log('Clientes:', resClientes);
  console.log('Choferes:', resChoferes);

  // Vouchers ART (Viaje.voucherArtUrl)
  const vouchers = await prisma.viaje.findMany({
    where: { voucherArtUrl: { startsWith: 'data:image/' } },
    select: { id: true, voucherArtNombre: true },
  });
  console.log(`\n[vouchers-art] Encontrados ${vouchers.length} registros con voucher base64.`);

  let vouchersMigrados = 0;
  let vouchersErrores = 0;
  if (!isDryRun && vouchers.length > 0) {
    for (let i = 0; i < vouchers.length; i++) {
      const { id, voucherArtNombre } = vouchers[i];
      try {
        const actual = await prisma.viaje.findUnique({
          where: { id },
          select: { id: true, voucherArtUrl: true },
        });
        if (!actual?.voucherArtUrl || !actual.voucherArtUrl.startsWith('data:image/')) continue;

        const { url, isWebp } = await procesarVoucherArt(actual.voucherArtUrl, {
          viajeId: id,
          previousUrl: null,
        });

        if (url && url.startsWith('http')) {
          const nuevoNombre =
            isWebp && voucherArtNombre
              ? voucherArtNombre.replace(/\.(png|jpe?g)$/i, '.webp')
              : voucherArtNombre;
          await prisma.viaje.update({
            where: { id },
            data: { voucherArtUrl: url, voucherArtNombre: nuevoNombre },
          });
          vouchersMigrados++;
          console.log(`[vouchers-art] (${i + 1}/${vouchers.length}) ${id} -> ${url}`);
        } else {
          vouchersErrores++;
        }
      } catch (err) {
        vouchersErrores++;
        console.error(`[vouchers-art] (${i + 1}/${vouchers.length}) Error migrando ${id}:`, err);
      }
    }
  }
  console.log('Vouchers ART:', {
    total: vouchers.length,
    migrados: vouchersMigrados,
    errores: vouchersErrores,
  });
}

main()
  .catch((err) => {
    console.error('Error fatal en migración:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
