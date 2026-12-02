-- Nuevo estado de viaje: IMPAGO (el pasajero no abonó el viaje)
ALTER TYPE "ViajeEstado" ADD VALUE IF NOT EXISTS 'IMPAGO';

-- Datos del reporte y de la resolución del dueño
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "impagoMotivo" TEXT;
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "impagoObservaciones" TEXT;
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "impagoMonto" DOUBLE PRECISION;
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "impagoReportadoEn" TIMESTAMP(3);
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "impagoResolucion" TEXT;
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "impagoResueltoEn" TIMESTAMP(3);
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "impagoResueltoPor" TEXT;
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "impagoNotaResolucion" TEXT;

CREATE INDEX IF NOT EXISTS "viajes_remiseriaId_impagoResolucion_idx" ON "viajes"("remiseriaId", "impagoResolucion");
