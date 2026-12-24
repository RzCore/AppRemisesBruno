# Pendientes de Producción y Mejoras

## 1. Infraestructura y Servicios Pagos
- [ ] **Vercel:** Pasar a plan pago para evitar límites de tráfico, ancho de banda y concurrencia en horas pico.
- [ ] **Supabase:** Pasar a plan pago (base de datos y conexiones estables sin pausas ni límites de free tier).
- [ ] **Google Maps:** Activar facturación para mapas, geocodificación y cálculo de rutas sin cortes por cuota.

## 2. App Móvil de Clientes (`mobile-cliente`)
- [ ] **Notificaciones Push Nativas (FCM):** Agregar `google-services.json` y configurar `@capacitor/push-notifications` para recibir avisos del chofer incluso con la app cerrada (similar a `mobile-chofer`).
- [ ] **Publicación en Google Play Store:** Generar el bundle firmado (`.aab`) y publicar la app en Play Store para evitar instalación manual de `.apk` y advertencias de orígenes desconocidos, además de automatizar actualizaciones.
- [ ] **Evaluar publicación en App Store (iOS):** Cuando corresponda, compilar y publicar versión para iPhone.

## 3. Calidad y Estabilidad antes de Deploy
- [ ] **Validación estricta de tipos y lint:** Revisar configuración de `next build` en `frontend-clientes` y `frontend-interno` para detectar errores de TypeScript/lint antes de desplegar.
- [ ] **Pruebas automáticas de flujos críticos:** Cubrir login (PIN/huella), pedido de viaje/envío/mandado, asignación de chofer, cierre de sesión y cierre de caja.
