-- Agrega WhatsApp del propietario en vehículos y tabla propietarios_flota
-- para gestionar propietarios independientes y notificarles cada cierre de caja.

ALTER TABLE "vehiculos" ADD COLUMN IF NOT EXISTS "propietarioWhatsapp" TEXT;

CREATE TABLE IF NOT EXISTS "propietarios_flota" (
  "id" TEXT NOT NULL,
  "nombre" TEXT NOT NULL,
  "whatsapp" TEXT,
  "email" TEXT,
  "remiseriaId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "propietarios_flota_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "propietarios_flota_remiseriaId_fkey" FOREIGN KEY ("remiseriaId") REFERENCES "remiserias"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "propietarios_flota_remiseriaId_nombre_key"
  ON "propietarios_flota"("remiseriaId", "nombre");
