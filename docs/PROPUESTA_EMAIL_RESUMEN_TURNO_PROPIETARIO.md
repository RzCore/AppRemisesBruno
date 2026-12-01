# Propuesta: Email automático al propietario del vehículo al finalizar cada turno

**Estado:** Implementado (disparador automático al finalizar turno)  
**Fecha:** 28/11/2026 (Implementado y verificado)

## Objetivo
Enviar automáticamente un correo electrónico a los propietarios que ponen vehículos a trabajar en la remisería cada vez que uno de sus choferes finaliza un turno, para que puedan llevar un control claro y transparente de cuánto dinero generó el auto, los gastos registrados y el kilometraje recorrido.

---

## Contexto actual en el sistema
El sistema ya cuenta con gran parte de la infraestructura necesaria:
- **Correo del propietario:** El modelo `Vehiculo` ya dispone de los campos `propietario` y `propietarioEmail`.
- **Servicio de emails:** `backend/src/lib/mailer.ts` ya está integrado con **Resend** y con la plantilla visual de Remises Bruno.
- **Turnos y gastos:** Existen los modelos `TurnoChofer` (fechas de inicio/fin, `kmTotalConectado`, `kmConPasajero`, `kmSinPasajero`, `odometroInicio`, `odometroFin`), `Viaje` (recaudación y medios de pago), `GastoChofer` (combustible, mantenimiento, peajes, etc.) y `Liquidacion` (`gananciaPropietario`, `comisionAgencia`, `comisionChofer`).

---

## Alcance funcional a definir / implementar

### 1. Disparador del envío
- Evaluar si el email se envía:
  - **Al finalizar el turno (`TurnoChofer`):** apenas el chofer cierra su jornada (con resumen de viajes y gastos dentro de la ventana `fechaInicio` – `fechaFin`).
  - **Y/o al cerrar la liquidación (`Liquidacion`):** cuando el coordinador confirma la rendición y quedan definitivos los montos de comisión de agencia, comisión de chofer, combustible y `gananciaPropietario`.
  - *(A confirmar si conviene dispararlo en el cierre de turno del chofer, en el cierre de liquidación, o enviar un resumen al finalizar el turno con los valores estimados según porcentajes configurados).*

### 2. Condiciones de envío
- Solo enviar si el vehículo tiene `propietarioEmail` cargado y válido.
- Evaluar opción de activar/desactivar el envío por vehículo (ej. flag `notificarPropietarioPorEmail Boolean @default(true)`) para propietarios que no quieran recibir mails automáticos (o si el chofer es el mismo propietario).
- Envío asíncrono / no bloqueante (un fallo de Resend nunca debe impedir que el chofer cierre el turno).

### 3. Contenido del email (Resumen del turno)
- **Identificación:** Vehículo (patente, marca/modelo), nombre del propietario y nombre/número del chofer.
- **Horario del turno:** Fecha y hora de inicio y fin (duración total).
- **Resumen económico:**
  - Cantidad de viajes completados en el turno.
  - **Total recaudado bruto** (desglosado por Efectivo, Transferencia y Cuenta Corriente / ART si aplica).
  - **Gastos cargados en el turno** (combustible, lavado, mantenimiento, etc.).
  - **Desglose estimado / liquidado:** Comisión agencia, comisión chofer y **ganancia neta para el propietario del vehículo**.
- **Kilometraje:** Km totales conectados, km con pasajero, km sin pasajero (y odómetro inicio/fin si fue cargado).
- **Detalle opcional:** Listado breve de viajes o gastos relevantes del turno.

### 4. UI / Configuración
- Verificar en el formulario de Alta/Edición de Vehículos que el campo **Email del Propietario** (`propietarioEmail`) sea visible, editable y valide formato de email.
- (Opcional) Botón de "Enviar email de prueba" o historial de último envío para control del Dueño.

---

## Estado de implementación y mejoras opcionales futuras
- **Implementado:** El envío automático del resumen al cierre de `TurnoChofer` ya se encuentra activo mediante `sendCierreTurnoPropietarioEmail` en `backend/src/lib/mailer.ts` (línea `188`) conectado a `choferController.finalizarTurno` en `backend/src/controllers/choferController.ts` (líneas `4017-4055`). Cuando un chofer no propietario (`!choferInfo.esPropietario`) finaliza su turno y el vehículo tiene `propietarioEmail` configurado, se envía de forma asíncrona/no bloqueante el detalle completo de horarios, viajes, kilometraje, recaudación por medio de pago, gastos, comisiones y neto del vehículo.
- **Mejora opcional futura:** Agregar un toggle por vehículo (`notificarPropietarioPorEmail`) en la UI/modelo en caso de que algún propietario prefiera desactivar las notificaciones por correo electrónico.
