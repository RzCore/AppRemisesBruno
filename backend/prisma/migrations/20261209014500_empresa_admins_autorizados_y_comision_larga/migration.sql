-- AlterTable: agregar comisionLargaDistancia a remiserias
ALTER TABLE "remiserias" ADD COLUMN IF NOT EXISTS "comisionLargaDistancia" DOUBLE PRECISION NOT NULL DEFAULT 15.0;

-- CreateTable: empresa_admins
CREATE TABLE IF NOT EXISTS "empresa_admins" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "adminClienteId" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "asignadoPorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "empresa_admins_pkey" PRIMARY KEY ("id")
);

-- CreateTable: empresa_autorizados
CREATE TABLE IF NOT EXISTS "empresa_autorizados" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "dni" TEXT NOT NULL,
    "nombre" TEXT,
    "apellido" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoPorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "empresa_autorizados_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "empresa_admins_empresaId_adminClienteId_key" ON "empresa_admins"("empresaId", "adminClienteId");
CREATE INDEX IF NOT EXISTS "empresa_admins_adminClienteId_activo_idx" ON "empresa_admins"("adminClienteId", "activo");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "empresa_autorizados_empresaId_dni_key" ON "empresa_autorizados"("empresaId", "dni");
CREATE INDEX IF NOT EXISTS "empresa_autorizados_dni_activo_idx" ON "empresa_autorizados"("dni", "activo");

-- AddForeignKey (idempotentes)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'empresa_admins_empresaId_fkey') THEN
        ALTER TABLE "empresa_admins" ADD CONSTRAINT "empresa_admins_empresaId_fkey"
            FOREIGN KEY ("empresaId") REFERENCES "clientes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'empresa_admins_adminClienteId_fkey') THEN
        ALTER TABLE "empresa_admins" ADD CONSTRAINT "empresa_admins_adminClienteId_fkey"
            FOREIGN KEY ("adminClienteId") REFERENCES "clientes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'empresa_autorizados_empresaId_fkey') THEN
        ALTER TABLE "empresa_autorizados" ADD CONSTRAINT "empresa_autorizados_empresaId_fkey"
            FOREIGN KEY ("empresaId") REFERENCES "clientes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
