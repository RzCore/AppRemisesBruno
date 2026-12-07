-- Viaje generado a nombre del chofer X cuando recibe la plata de un cargo por cancelación,
-- para que entre en su liquidación y pague la comisión.
ALTER TABLE "deudas_cancelacion" ADD COLUMN IF NOT EXISTS "viajeComisionId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "deudas_cancelacion_viajeComisionId_key" ON "deudas_cancelacion"("viajeComisionId");
