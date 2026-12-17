-- AlterTable
ALTER TABLE "choferes" ADD COLUMN IF NOT EXISTS "alertaRadaresActiva" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE IF NOT EXISTS "radares" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "ruta" TEXT,
    "provincia" TEXT,
    "latitud" DOUBLE PRECISION NOT NULL,
    "longitud" DOUBLE PRECISION NOT NULL,
    "velocidadMaxima" INTEGER,
    "sentido" TEXT,
    "origen" TEXT NOT NULL DEFAULT 'MANUAL',
    "osmId" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "radares_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "radares_osmId_key" ON "radares"("osmId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "radares_activo_idx" ON "radares"("activo");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "radares_latitud_longitud_idx" ON "radares"("latitud", "longitud");
