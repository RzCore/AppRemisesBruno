-- Envíos y mandados: tipo de servicio y datos del encargo en viajes y cotizaciones

-- AlterTable
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "tipoServicio" TEXT NOT NULL DEFAULT 'VIAJE';
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "detalleEncargo" TEXT;
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "destinatarioNombre" TEXT;
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "destinatarioTelefono" TEXT;
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "montoCompraEstimado" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "cotizaciones_larga_distancia" ADD COLUMN IF NOT EXISTS "tipoServicio" TEXT NOT NULL DEFAULT 'VIAJE';
ALTER TABLE "cotizaciones_larga_distancia" ADD COLUMN IF NOT EXISTS "detalleEncargo" TEXT;
ALTER TABLE "cotizaciones_larga_distancia" ADD COLUMN IF NOT EXISTS "destinatarioNombre" TEXT;
ALTER TABLE "cotizaciones_larga_distancia" ADD COLUMN IF NOT EXISTS "destinatarioTelefono" TEXT;
ALTER TABLE "cotizaciones_larga_distancia" ADD COLUMN IF NOT EXISTS "montoCompraEstimado" DOUBLE PRECISION;
