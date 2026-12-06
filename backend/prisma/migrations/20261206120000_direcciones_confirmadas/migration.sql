-- Direcciones confirmadas por el GPS del auto al subir el pasajero o al terminar el viaje.
CREATE TABLE IF NOT EXISTS "direcciones_confirmadas" (
    "id" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "direccion" TEXT NOT NULL,
    "latitud" DOUBLE PRECISION NOT NULL,
    "longitud" DOUBLE PRECISION NOT NULL,
    "confirmaciones" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "direcciones_confirmadas_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "direcciones_confirmadas_clave_key" ON "direcciones_confirmadas"("clave");
CREATE INDEX IF NOT EXISTS "direcciones_confirmadas_latitud_longitud_idx" ON "direcciones_confirmadas"("latitud", "longitud");

-- Igual que el resto de las tablas: sin acceso directo público (el backend usa un rol con BYPASSRLS)
ALTER TABLE "direcciones_confirmadas" ENABLE ROW LEVEL SECURITY;
