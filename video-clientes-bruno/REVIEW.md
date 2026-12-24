# Revisión Visual — video-clientes-bruno

- **Resolución y duración:** 1080×1920 (9:16), 30 fps, 32.5 s.
- **Privacidad:** Verificado en todas las capturas (`screen-home.png`, `screen-reserva.png`, `screen-viajes.png`) y en los snapshots: **cero DNI, cero nombre personal**.
- **Fotogramas revisados (`0s, 7.5s, 13.5s, 20s, 25.5s, 30s`):**
  - `0s`: Hook en `#0F172A` con titular legible y burbuja de audio sin responder (`"¿Hay algún móvil libre cerca?"`).
  - `7.5s`: Transición limpia a fondo claro `#F8FAFC` con la app real de Remises Bruno.
  - `13.5s`: Se reubicó `#pedir-chip` (`"Viaje · Envío · Mandado"`) a `top: 1244px` centrado para no tapar los tabs dentro de la pantalla del teléfono.
  - `20s`: Pantalla real de Nueva Reserva (`/cliente/reserva`) + transición al mapa.
  - `25.5s`: Pantalla real de Mis Viajes y Reservas (`/cliente/viajes`).
  - `30s`: Placa final verde `#059669` con `Logo-Bruno.svg`, claim `"Pedí tu remís, sin vueltas"` y `clientes.brunoremises.com.ar`.
- **Pendiente para render local:** Instalar `FFmpeg` / `FFprobe` en el sistema (`winget install --id Gyan.FFmpeg -e`) o renderizar en la nube cuando apruebes la vista previa.
