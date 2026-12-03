-- Cola de viajes asignados por la central (dueño / coordinador) esperando respuesta del chofer
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "ofertaDirectaEn" TIMESTAMP(3);
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "ofertaRecordatorioEn" TIMESTAMP(3);
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "ofertaAvisoDuenioEn" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "viajes_estado_ofertaDirectaEn_idx" ON "viajes"("estado", "ofertaDirectaEn");

-- Viajes que ya estaban asignados por la central y sin respuesta del chofer: entran a la cola
-- (así el dueño recibe el aviso y puede reasignarlos)
UPDATE "viajes"
SET "ofertaDirectaEn" = "createdAt"
WHERE "estado" = 'PENDIENTE'
  AND "choferId" IS NOT NULL
  AND "artEmpresaId" IS NULL
  AND "asignadoPorRol" IN ('DUENIO', 'COORDINADOR')
  AND "ofertaDirectaEn" IS NULL;
