-- AlterTable
ALTER TABLE "choferes" ADD COLUMN IF NOT EXISTS "aceptaBaul" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "conBaul" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "reservas" ADD COLUMN IF NOT EXISTS "conBaul" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "cotizaciones_larga_distancia" ADD COLUMN IF NOT EXISTS "conBaul" BOOLEAN NOT NULL DEFAULT false;
