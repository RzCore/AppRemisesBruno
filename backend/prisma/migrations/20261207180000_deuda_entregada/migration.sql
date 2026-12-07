-- Deuda por cancelación cobrada por otro chofer: el chofer X confirma que se la entregaron.
ALTER TABLE "deudas_cancelacion" ADD COLUMN IF NOT EXISTS "entregadaEn" TIMESTAMP(3);
-- El pasajero también puede pagarla en la agencia
ALTER TABLE "deudas_cancelacion" ADD COLUMN IF NOT EXISTS "cobradaEnAgencia" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "deudas_cancelacion" ADD COLUMN IF NOT EXISTS "cobradaPorUserId" TEXT;
-- Solo el dueño anula un cargo pendiente
ALTER TABLE "deudas_cancelacion" ADD COLUMN IF NOT EXISTS "anuladaEn" TIMESTAMP(3);
ALTER TABLE "deudas_cancelacion" ADD COLUMN IF NOT EXISTS "anuladaPorUserId" TEXT;
ALTER TABLE "deudas_cancelacion" ADD COLUMN IF NOT EXISTS "motivoAnulacion" TEXT;
CREATE INDEX IF NOT EXISTS "deudas_cancelacion_choferAcreedorId_estado_idx" ON "deudas_cancelacion"("choferAcreedorId", "estado");
CREATE INDEX IF NOT EXISTS "deudas_cancelacion_choferCobradorId_estado_idx" ON "deudas_cancelacion"("choferCobradorId", "estado");

-- Las ya cobradas por el mismo chofer al que le correspondían no tienen nada que entregar.
UPDATE "deudas_cancelacion"
SET "estado" = 'ENTREGADA', "entregadaEn" = COALESCE("fechaCobro", "updatedAt")
WHERE "estado" = 'COBRADA' AND "choferCobradorId" = "choferAcreedorId";
