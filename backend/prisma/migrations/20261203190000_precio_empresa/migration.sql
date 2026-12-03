-- Precio pactado con clientes empresa en cuenta corriente (privado del dueño).
-- viaje.precio pasa a ser siempre lo que gana el chofer.
ALTER TABLE "viajes" ADD COLUMN IF NOT EXISTS "precioEmpresa" DECIMAL(10,2);
