# Remises Bruno Wrapped 2027 — Idea para implementación futura

Resumen de fin de año para pasajeros (estilo *Spotify Wrapped* / *Stories* deslizables), pensado para lanzarse en **diciembre de 2027** usando los datos reales que ya guarda el modelo `Viaje` en PostgreSQL (`backend/prisma/schema.prisma`).

---

## 1. Pantallas del Wrapped (7 *Stories* deslizables)

1. **Apertura — Tus viajes del año**
   - Total de viajes completados en 2027 (`estado = 'FINALIZADO'`).
   - Dato comparativo de comunidad (ej: *"Estuviste en el Top 15% de viajeros de Chivilcoy"*).

2. **Kilómetros y tiempo a bordo**
   - Suma de `distanciaKmConPasajero`.
   - Suma de minutos de viaje (`finalizadoEn - enCursoEn`).
   - Comparación local amigable (ej: *"Recorriste 340 km: equivale a ir 2 veces a Capital o dar 420 vueltas a la Plaza 25 de Mayo"*).

3. **Tu chofer estrella**
   - El `choferId` con mayor cantidad de viajes completados con ese pasajero.
   - Nombre, cantidad de viajes juntos y modelo/móvil del vehículo.

4. **Tu destino #1**
   - El `destino` más repetido durante el año y la cantidad de visitas.

5. **Tu perfil horario**
   - Día de la semana más frecuente y franja horaria predominante (ej: *"Team madrugador"* o *"Sos de los viernes a la noche"*).

6. **Tu forma de moverte**
   - Distribución entre `VIAJE`, `ENVIO` y `MANDADO` (`tipoServicio`).
   - Método de pago favorito (`EFECTIVO`, `TRANSFERENCIA`, `CUENTA_CORRIENTE`).
   - Curiosidades (ej: viajes realizados con `conMascota = true`).

7. **Tarjeta resumen compartible**
   - Lámina vertical con los 4 indicadores principales y el logo de **Remises Bruno**.
   - Botón directo para compartir por **Estados de WhatsApp / Instagram Stories** (`navigator.share` / descarga de imagen).

---

## 2. Arquitectura técnica sugerida

### Backend
- **Endpoint:** `GET /api/cliente/wrapped/:anio` (protegido con `authenticateToken` y rol `CLIENTE`).
- **Consultas sobre `Viaje`:** filtrar por `clienteId`, `estado: 'FINALIZADO'` y rango `fecha` del año `01/01/:anio` al `31/12/:anio`.
- **Cacheo:** guardar el resultado calculado por `(clienteId, anio)` o cachearlo en memoria/tabla para evitar recalcular en cada apertura.

### Frontend (`frontend-clientes`)
- **Ruta:** `/cliente/wrapped` (accesible desde un banner temporal en `/cliente/app` o `/cliente/perfil` durante diciembre).
- **Interacción:** visor de *Stories* con barra de progreso superior, toque izquierda/derecha para avanzar o retroceder, y botón **Compartir resumen**.

---

## 3. Puntos a cuidar durante 2027

1. **Integridad de `distanciaKmConPasajero`:** asegurar que todos los flujos (app, bot de WhatsApp y viajes cargados desde la central) guarden la distancia estimada al finalizar el viaje si no hubo tracking GPS completo.
2. **Normalización de destinos:** agrupar direcciones equivalentes (ej. `"Terminal, Chivilcoy"` vs `"Terminal de Ómnibus"`) por texto normalizado sin acentos o por cercanía de coordenadas (~100 m).
3. **Umbral mínimo:** mostrar el Wrapped completo a clientes con **3 o más viajes** en el año; para quienes tengan 1 o 2 viajes, mostrar una tarjeta breve de agradecimiento de fin de año.

---

## 4. Extras opcionales

- **Versión para choferes (`frontend-interno`):** resumen anual propio para cada chofer (km totales, viajes completados, calificación promedio, mejor mes).
- **Incentivo de fin de año:** cupón de descuento o participación automática en un sorteo entre quienes compartan su Wrapped.
