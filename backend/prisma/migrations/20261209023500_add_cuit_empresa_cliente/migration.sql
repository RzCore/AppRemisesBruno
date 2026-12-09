-- AlterTable: agregar cuit a clientes (empresas / instituciones)
ALTER TABLE "clientes" ADD COLUMN IF NOT EXISTS "cuit" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "clientes_cuit_key" ON "clientes"("cuit");
