-- ============================================================================
-- LIMPIEZA DE BASE DE DATOS (AppRemises - PostgreSQL / Supabase)
-- ============================================================================
-- Conserva:
--   - Dueños (users con rol DUENIO/ADMIN, duenios, remiserias, remiseria_duenio)
--   - Coordinadores (users con rol COORDINADOR, coordinadores)
--   - Choferes y Vehículos (users con rol CHOFER, choferes, vehiculos)
--   - Configuración ART (art_empresas) y mapa (direcciones_confirmadas)
--
-- Elimina:
--   - Todos los viajes, reservas, calificaciones, deudas y cotizaciones
--   - Todos los clientes, sus usuarios (rol CLIENTE), credenciales WebAuthn,
--     pagos de cuenta corriente y bloqueos
--   - Turnos, gastos, liquidaciones, cierres ART y logs de uso de prueba
-- ============================================================================

BEGIN;

-- 1. Tablas dependientes de Viajes / Clientes
DELETE FROM "calificaciones_viajes";
DELETE FROM "deudas_cancelacion";
DELETE FROM "cotizaciones_larga_distancia";
DELETE FROM "bloqueos_cliente_chofer";
DELETE FROM "pagos_cuenta_corriente";

-- 2. Viajes y Reservas
DELETE FROM "viajes";
DELETE FROM "reservas";

-- 3. Movimientos operativos, caja, liquidaciones y logs de prueba
DELETE FROM "gastos_chofer";
DELETE FROM "gastos_remiseria";
DELETE FROM "liquidaciones";
DELETE FROM "turnos_chofer";
DELETE FROM "cierres_facturacion_art";
DELETE FROM "app_usage";

-- 4. Credenciales biométricas y tokens push de clientes
DELETE FROM "webauthn_credenciales";
DELETE FROM "push_subscriptions" WHERE "userId" IN (SELECT "id" FROM "users" WHERE "rol" = 'CLIENTE');
DELETE FROM "fcm_tokens" WHERE "userId" IN (SELECT "id" FROM "users" WHERE "rol" = 'CLIENTE');

-- 5. Clientes y sus usuarios
DELETE FROM "clientes";
DELETE FROM "users" WHERE "rol" = 'CLIENTE';

-- 6. Dejar a los choferes limpios (desconectados y sin parada/rechazos acumulados)
UPDATE "choferes"
SET
  "isOnline" = false,
  "enParadaVirtual" = false,
  "paradaVirtualIngreso" = NULL,
  "rechazosConsecutivos" = 0;

COMMIT;

-- ============================================================================
-- Verificación rápida (opcional, ejecutar después del COMMIT)
-- ============================================================================
-- SELECT "rol", COUNT(*) FROM "users" GROUP BY "rol";
-- SELECT COUNT(*) AS total_choferes FROM "choferes";
-- SELECT COUNT(*) AS total_coordinadores FROM "coordinadores";
-- SELECT COUNT(*) AS total_clientes FROM "clientes";
-- SELECT COUNT(*) AS total_viajes FROM "viajes";
