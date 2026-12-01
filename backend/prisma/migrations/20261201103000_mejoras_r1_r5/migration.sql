-- AlterTable
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "asignadoPorRol" TEXT;

-- AlterTable
ALTER TABLE "reservas" ADD COLUMN IF NOT EXISTS "precioEstimado" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE IF NOT EXISTS "bloqueos_cliente_chofer" (
    "id" TEXT NOT NULL,
    "remiseriaId" TEXT NOT NULL,
    "choferId" TEXT NOT NULL,
    "clienteId" TEXT,
    "clienteTelefono" TEXT,
    "bloqueadoPor" TEXT NOT NULL,
    "viajeOrigenId" TEXT,
    "motivo" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bloqueos_cliente_chofer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "cotizaciones_larga_distancia" (
    "id" TEXT NOT NULL,
    "remiseriaId" TEXT NOT NULL,
    "canal" TEXT NOT NULL,
    "clienteId" TEXT,
    "clienteNombre" TEXT NOT NULL,
    "clienteTelefono" TEXT,
    "origen" TEXT NOT NULL,
    "destino" TEXT NOT NULL,
    "origenDetallado" TEXT,
    "destinoDetallado" TEXT,
    "paradas" TEXT,
    "distanciaKm" DOUBLE PRECISION NOT NULL,
    "tiempoEstimado" INTEGER,
    "metodoPago" TEXT NOT NULL DEFAULT 'EFECTIVO',
    "preferenciaSexoChofer" TEXT NOT NULL DEFAULT 'INDISTINTO',
    "conMascota" BOOLEAN NOT NULL DEFAULT false,
    "conSillaRuedas" BOOLEAN NOT NULL DEFAULT false,
    "cantidadPasajeros" INTEGER NOT NULL DEFAULT 1,
    "observaciones" TEXT,
    "esReserva" BOOLEAN NOT NULL DEFAULT false,
    "tipoReserva" TEXT,
    "fechaInicioReserva" TIMESTAMP(3),
    "horaInicioReserva" TEXT,
    "fechaReservaTexto" TEXT,
    "diasSemanaReserva" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE_PRECIO',
    "precioAsignado" DOUBLE PRECISION,
    "notasCoordinador" TEXT,
    "coordinadorId" TEXT,
    "cotizadaEn" TIMESTAMP(3),
    "viajeId" TEXT,
    "reservaId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cotizaciones_larga_distancia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "bloqueos_cliente_chofer_remiseriaId_choferId_activo_idx" ON "bloqueos_cliente_chofer"("remiseriaId", "choferId", "activo");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "bloqueos_cliente_chofer_remiseriaId_clienteId_activo_idx" ON "bloqueos_cliente_chofer"("remiseriaId", "clienteId", "activo");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "bloqueos_cliente_chofer_remiseriaId_clienteTelefono_activo_idx" ON "bloqueos_cliente_chofer"("remiseriaId", "clienteTelefono", "activo");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "cotizaciones_larga_distancia_remiseriaId_estado_createdAt_idx" ON "cotizaciones_larga_distancia"("remiseriaId", "estado", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "cotizaciones_larga_distancia_clienteId_estado_idx" ON "cotizaciones_larga_distancia"("clienteId", "estado");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "cotizaciones_larga_distancia_clienteTelefono_estado_idx" ON "cotizaciones_larga_distancia"("clienteTelefono", "estado");

-- AddForeignKey
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bloqueos_cliente_chofer_remiseriaId_fkey') THEN
        ALTER TABLE "bloqueos_cliente_chofer" ADD CONSTRAINT "bloqueos_cliente_chofer_remiseriaId_fkey" FOREIGN KEY ("remiseriaId") REFERENCES "remiserias"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bloqueos_cliente_chofer_choferId_fkey') THEN
        ALTER TABLE "bloqueos_cliente_chofer" ADD CONSTRAINT "bloqueos_cliente_chofer_choferId_fkey" FOREIGN KEY ("choferId") REFERENCES "choferes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bloqueos_cliente_chofer_clienteId_fkey') THEN
        ALTER TABLE "bloqueos_cliente_chofer" ADD CONSTRAINT "bloqueos_cliente_chofer_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cotizaciones_larga_distancia_remiseriaId_fkey') THEN
        ALTER TABLE "cotizaciones_larga_distancia" ADD CONSTRAINT "cotizaciones_larga_distancia_remiseriaId_fkey" FOREIGN KEY ("remiseriaId") REFERENCES "remiserias"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cotizaciones_larga_distancia_clienteId_fkey') THEN
        ALTER TABLE "cotizaciones_larga_distancia" ADD CONSTRAINT "cotizaciones_larga_distancia_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

-- Row Level Security (Supabase Security Advisor)
ALTER TABLE "public"."bloqueos_cliente_chofer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."cotizaciones_larga_distancia" ENABLE ROW LEVEL SECURITY;
