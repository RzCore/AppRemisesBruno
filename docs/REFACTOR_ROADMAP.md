# Roadmap de Modularización y Calidad Técnica

Estado guardado para retomar en la próxima sesión.

## 1. Lo que ya se hizo y está pusheado en `main`

### Frontend (`frontend-interno`)
- **Coordinador — Modales y Helpers** (`5e36cd7`, `38a4ce2`, `0d07813`):
  - `components/coordinador/dashboardHelpers.ts` (`formatCleanAddress`, `soloNumeros`, `soloLetras`)
  - `components/coordinador/EstadoCentralModal.tsx`
  - `components/coordinador/ReasignarMovilModal.tsx`
  - `components/coordinador/AsignarMovilModal.tsx`
  - `components/coordinador/DespachoLotesModal.tsx`
  - `components/coordinador/HistorialViajeDetalleModal.tsx`
  - `components/coordinador/NuevoViajeReservaModal.tsx`
- **Coordinador — Pestañas operativas** (`c20da0f`, `1f8b38b`):
  - `components/coordinador/HistorialTab.tsx`
  - `components/coordinador/EnCursoTab.tsx`
  - `components/coordinador/SinAsignarTab.tsx`
  - `components/coordinador/SinAsignarArtTab.tsx`
  - `components/coordinador/ReservadosTab.tsx`
  - `components/coordinador/ConectadosTab.tsx`
  - `app/coordinador/dashboard/page.tsx` bajó de **7.559 a ~3.650 líneas**.
- **Lugares en Rutas compartido**:
  - `components/LugaresReferenciaView.tsx` (usado por `/coordinador/lugares` y `/duenio/lugares`).
- **TypeScript config** (`81de0c2`):
  - Actualizado `"target": "ES2020"` en `frontend-interno/tsconfig.json` y `frontend-clientes/tsconfig.json`.

### Backend (`backend`)
- **Coordinador** (`ef09b00`, `11d2e5f`, `003ed13`):
  - `src/services/geocodingService.ts` (OSM, Photon, Nominatim, intersecciones, alturas)
  - `src/lib/remiseriaScope.ts` (`resolveRemiseriaScope`)
  - `src/controllers/coordinatorConfigController.ts` (tarifas, estado de atención, larga distancia)
  - `src/controllers/coordinatorReportesController.ts` (auditoría cancelaciones, métricas, app choferes)
  - `src/controllers/coordinatorReservasController.ts` (`getViajesReservados`, `createReserva`, `updateReserva`, `deleteReserva`)
  - `src/controllers/coordinatorDashboardController.ts` bajó de **4.918 a ~2.750 líneas**.
- **Chofer** (`7363066`):
  - `src/lib/choferHeartbeat.ts` (`choferHeartbeatMap`)
  - `src/controllers/choferTurnosFinanzasController.ts` (turnos, gastos, resumen financiero, arqueo de cierre)
  - `src/controllers/choferController.ts` bajó de **7.522 a ~6.380 líneas**.

---

## 2. Próximos pasos (Punto 1 — Modularización)

1. **`backend/src/controllers/choferController.ts`** (~6.380 líneas restantes):
   - Extraer `choferAdminController.ts` (CRUD de choferes, `registroPublico`, `aprobarChofer`, `rechazarChofer`, `asignarVehiculo`, `desconectarPorCentral`).
   - Extraer `choferOperacionPropiaController.ts` (parada virtual, bloqueos de pasajeros, SOS, `crearViajeCalle`, `crearPedidoPropio`, reservas propias).
   - Dejar en `choferController.ts` solo el core de viajes en vivo (`getMiEstado`, `aceptarViaje`, `rechazarViaje`, `actualizarEstadoViaje`, `actualizarUbicacion`, esperas/paradas).
2. **`backend/src/controllers/coordinatorDashboardController.ts`** (~2.750 líneas restantes):
   - Extraer `coordinatorViajesController.ts` (`getViajesEnCurso`, `getViajesHistorial`, `getViajesSinAsignar`, `asignarViaje`, `actualizarEstadoViaje`, `reasignarViaje`, `getDespachoOptimo`, `aplicarDespachoOptimo`).
   - Extraer `coordinatorPrecioService.ts` (`calcularPrecio`).
3. **Otros archivos grandes a revisar luego**:
   - `frontend-clientes/app/cliente/app/page.tsx` (~5.000 líneas)
   - `frontend-interno/app/duenio/art/page.tsx` (~3.980 líneas)
   - `backend/src/controllers/clienteController.ts` (~4.150 líneas)

---

## 3. Pendientes posteriores (Puntos 2 y 3)
- Corregir errores preexistentes de TypeScript en `frontend-interno` (`app/chofer/app/page.tsx`, `app/duenio/clientes/page.tsx`, `components/chofer/ChoferIncomingTripModal.tsx`).
- Reducir uso de `any` en props de componentes extraídos e interfaces compartidas.
- Agregar `next/dynamic` en modales pesados y un workflow de CI (GitHub Actions) que corra `tsc --noEmit` y tests unitarios en cada push.
