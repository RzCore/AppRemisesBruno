# Ficha y textos para Google Play Store — Remises Bruno (Cliente)

Información lista para copiar y pegar en **Google Play Console** cuando se apruebe la verificación de la cuenta.

---

## 1. Datos técnicos del paquete

- **Nombre del paquete (`applicationId`):** `com.brunoremises.cliente`
- **Versión actual:** `1.0.5` (`versionCode: 6`)
- **Archivo a subir:** `mobile-cliente/android/app/build/outputs/bundle/release/app-release.aab`
- **URL web de la app:** `https://clientes.brunoremises.com.ar`
- **Desarrollador / Estudio:** `rzcore.dev`

---

## 2. Textos de la ficha de Play Store

### Nombre de la app *(máx. 30 caracteres)*
```text
Remises Bruno
```

### Descripción breve *(máx. 80 caracteres)*
```text
Pedí tu remis rápido y seguí el estado de tu viaje desde el celular.
```
*(69 caracteres)*

### Descripción completa *(máx. 4000 caracteres)*
```text
Remises Bruno te permite solicitar un remis de forma simple, rápida y segura desde tu teléfono.

¿Qué podés hacer con la app?
• Solicitar un viaje indicando tu punto de origen y destino en el mapa o por dirección.
• Ver el estado de tu pedido en tiempo real desde que se asigna el móvil hasta que llega a buscarte.
• Consultar los datos del viaje y recibir avisos sobre el estado de tu solicitud.
• Acceder a tu historial y gestionar tus pedidos de manera ágil, sin necesidad de llamar por teléfono.

Permisos que utiliza la aplicación:
• Ubicación (solo mientras usás la app): para detectar tu punto de partida y facilitar la carga de direcciones en el mapa. No recopilamos ni rastreamos tu ubicación en segundo plano.
• Notificaciones: para avisarte novedades sobre el estado de tu viaje.

Desarrollado por rzcore.dev para Remises Bruno.
```

### Categoría y datos de contacto sugeridos
- **Categoría:** `Mapas y navegación` (alternativa: `Viajes y guías locales`)
- **Correo de contacto:** *(tu correo de soporte de rzcore.dev o del servicio)*
- **Sitio web:** `https://clientes.brunoremises.com.ar` (o `https://rzcore.dev`)

---

## 3. Borrador de Política de Privacidad

> **Importante:** Google Play exige una **URL pública** (por ejemplo `https://clientes.brunoremises.com.ar/privacidad` o una página en `https://rzcore.dev`). Podés publicar este texto en esa URL antes de enviar la app a revisión.

```markdown
# Política de Privacidad — Remises Bruno

Última actualización: Diciembre de 2026

La aplicación móvil **Remises Bruno** (`com.brunoremises.cliente`), desarrollada por **rzcore.dev**, respeta la privacidad de sus usuarios y protege los datos personales tratados para brindar el servicio de solicitud de viajes.

## 1. Datos que recopilamos
Para poder gestionar tus solicitudes de viaje, la aplicación puede solicitar y procesar:
- **Datos de cuenta y contacto:** nombre, número de teléfono y/o correo electrónico necesarios para identificarte y coordinar el servicio.
- **Datos de ubicación:** ubicación aproximada o precisa del dispositivo **únicamente mientras la aplicación está en uso** (en primer plano), con el fin de completar tu punto de origen y mostrar direcciones en el mapa. No accedemos a tu ubicación en segundo plano.
- **Datos del viaje:** direcciones de origen y destino, horarios y estado de la solicitud.

## 2. Uso de la información
Utilizamos los datos exclusivamente para:
- Procesar, asignar y gestionar tus pedidos de remis.
- Mostrar el estado del viaje y enviar notificaciones relacionadas con el servicio.
- Brindar soporte técnico y mejorar la estabilidad de la aplicación.

No vendemos, alquilamos ni compartimos tus datos personales con terceros con fines publicitarios.

## 3. Seguridad y almacenamiento
Las comunicaciones entre la aplicación y nuestros servidores se realizan de forma cifrada mediante **HTTPS**. Conservamos los datos únicamente durante el tiempo necesario para prestar el servicio y cumplir con obligaciones operativas o legales.

## 4. Permisos del dispositivo
- **Ubicación (`ACCESS_COARSE_LOCATION` / `ACCESS_FINE_LOCATION`):** opcional para detectar tu dirección de partida automáticamente. Podés revocarlo en cualquier momento desde los ajustes de Android.
- **Notificaciones (`POST_NOTIFICATIONS`):** para informarte sobre el estado de tus viajes.

## 5. Derechos del usuario y contacto
Podés solicitar la actualización o eliminación de tus datos personales escribiendo a:
- **Correo de contacto:** [COMPLETAR CON TU EMAIL DE SOPORTE]
- **Sitio web:** https://clientes.brunoremises.com.ar
```

---

## 4. Guía rápida para "Seguridad de los datos" (Data Safety) en Play Console

Al completar el formulario de **Seguridad de los datos**, tené en cuenta la configuración actual de `AndroidManifest.xml`:
- **¿Tu app recopila o comparte alguno de los tipos de datos de usuario obligatorios?** → **Sí** (si el usuario ingresa teléfono/nombre/cuenta y usa ubicación).
- **¿Todos los datos de usuario que recopila la app se cifran en tránsito?** → **Sí** (`cleartext: false`, todo va por HTTPS).
- **Ubicación (aproximada / precisa):**
  - Se recopila: **Sí** (para funcionalidad de la app).
  - Se comparte con terceros: **No**.
  - Es opcional o obligatoria: podés marcarla como **Opcional** si el usuario puede escribir la dirección manualmente sin dar permiso de GPS.
- **Ubicación en segundo plano:** **No** (no está declarada en el manifest).

---

## 5. Checklist de imágenes antes de subir

- [ ] **Ícono de la app:** `512 x 512 px` (PNG, máx. 1 MB, sin transparencias raras ni bordes cortados).
- [ ] **Gráfico de funciones (banner):** `1024 x 500 px` (PNG o JPG).
- [ ] **Capturas de pantalla de teléfono:** mínimo **2** capturas (recomendado 4 a 6, en formato vertical 9:16).
- [ ] **URL de Política de Privacidad** publicada y accesible sin login.
