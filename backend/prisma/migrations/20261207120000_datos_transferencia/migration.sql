-- Datos para que el pasajero transfiera al terminar el viaje:
-- la cuenta de la agencia (remiserias) y, opcional, la cuenta propia del chofer (choferes).
ALTER TABLE "remiserias" ADD COLUMN IF NOT EXISTS "transferenciaAlias" TEXT;
ALTER TABLE "remiserias" ADD COLUMN IF NOT EXISTS "transferenciaCbu" TEXT;
ALTER TABLE "remiserias" ADD COLUMN IF NOT EXISTS "transferenciaTitular" TEXT;
ALTER TABLE "remiserias" ADD COLUMN IF NOT EXISTS "transferenciaBanco" TEXT;

ALTER TABLE "choferes" ADD COLUMN IF NOT EXISTS "transferenciaAlias" TEXT;
ALTER TABLE "choferes" ADD COLUMN IF NOT EXISTS "transferenciaCbu" TEXT;
ALTER TABLE "choferes" ADD COLUMN IF NOT EXISTS "transferenciaTitular" TEXT;
ALTER TABLE "choferes" ADD COLUMN IF NOT EXISTS "transferenciaBanco" TEXT;
