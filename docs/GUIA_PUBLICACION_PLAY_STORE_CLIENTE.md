# Guía Paso a Paso: Publicar "Remises Bruno" (App Clientes) en Google Play Store

Esta guía explica cómo publicar por primera vez la app de clientes (`mobile-cliente`) en **Google Play Console** y cómo subir futuras actualizaciones.

---

## Antes de empezar: qué archivos tenés listos

En tu repositorio (`AppRemises/mobile-cliente`) ya está todo compilado y firmado:

- **Archivo para subir a Play Store (`.aab`)**:
  `mobile-cliente/android/app/build/outputs/bundle/release/app-release.aab`
  *(Google Play exige `.aab`, no `.apk`).*
- **APK para probar directo en tu celular**:
  `mobile-cliente/android/app/build/outputs/apk/release/cliente-1-0-0.apk`
- **Identificador único (`applicationId`)**: `com.brunoremises.cliente`
- **Versión inicial**: `versionName = "1.0.0"`, `versionCode = 1`
- **URL de Política de Privacidad**: `https://www.brunoremises.com.ar/privacidad`

> [!IMPORTANT]
> **Hacé una copia de seguridad YA MISMO** de estos dos archivos (en Google Drive, pendrive o lugar seguro fuera de la PC):
> - `mobile-cliente/release.keystore`
> - `mobile-cliente/keystore.properties`
>
> No se suben a Git por seguridad. Si los perdés, Google Play no te dejará publicar actualizaciones de esta app.

---

## Parte 1: Primera publicación en Google Play Console

### Paso 1: Crear la aplicación
1. Entrá a [Google Play Console](https://play.google.com/console) con tu cuenta de desarrollador.
2. Tocá **Crear aplicación**.
3. Completá:
   - **Nombre de la app**: `Remises Bruno`
   - **Idioma predeterminado**: `Español (Latinoamérica)`
   - **Aplicación o juego**: `Aplicación`
   - **Gratuita o de pago**: `Gratuita`
4. Aceptá las declaraciones de políticas y tocá **Crear aplicación**.

---

### Paso 2: Completar "Contenido de la aplicación" (obligatorio para evitar rechazos)
En el menú izquierdo, entrá a **Política → Contenido de la aplicación** y completá cada sección:

1. **Política de privacidad**:
   - Pegá la URL: `https://www.brunoremises.com.ar/privacidad`
http://clientes.brunoremises.com.ar/2. **Acceso a la aplicación**:
   - Elegí **"Todo o parte de mi aplicación está restringido"** (porque requiere iniciar sesión para pedir viajes).
   - Tocá **Añadir instrucciones** y creá un acceso de prueba para el revisor de Google (por ejemplo: un cliente de prueba creado en tu sistema con teléfono/email + PIN de 4 dígitos, explicando paso a paso cómo ingresar).
   - *Asegurate de que esa cuenta de prueba funcione en producción durante toda la revisión.*
3. **Anuncios**:
   - Seleccioná **No, mi aplicación no contiene anuncios**.
4. **Clasificación de contenido (IARC)**:
   - Completá el cuestionario indicando correo de contacto, categoría **Viajes y transporte / Utilidades**, y respondé "No" a violencia, contenido sexual, apuestas, etc.
5. **Público objetivo y contenido**:
   - Seleccioná **18 años o más** (o **13–15 / 16–17 / 18+**, pero **NO** marques niños menores de 13 para evitar requisitos adicionales de familias).
6. **Seguridad de los datos (Data Safety)**:
   - ¿Recopila o comparte datos? **Sí, recopila datos**.
   - ¿Todos los datos se cifran en tránsito? **Sí** (HTTPS).
   - ¿Ofrece una forma de que los usuarios soliciten la eliminación de sus datos? **Sí**.
     - URL de eliminación de cuenta: `https://www.brunoremises.com.ar/privacidad` (y dentro de la app existe **Mi Perfil → Dar de baja mi cuenta**).
   - Tipos de datos que podés marcar como recopilados (para **Funcionalidad de la app**, sin compartir con terceros):
     - **Información personal**: Nombre, Dirección de correo electrónico, Número de teléfono.
     - **Ubicación**: Ubicación aproximada y Ubicación precisa *(solo mientras se usa la app; NO en segundo plano)*.
     - **Actividad en la app**: Historial de viajes / interacciones en la app.
7. **Aplicaciones gubernamentales**: **No**.
8. **Funciones financieras**: **No** (no es billetera ni banco).
9. **Salud**: **No**.

---

### Paso 3: Ficha de Play Store (imágenes y textos visibles)
En el menú izquierdo, entrá a **Crecer → Presencia en Store → Ficha de Play Store principal**:

1. **Textos**:
   - **Descripción breve** (máx. 80 caracteres):
     `Pedí tu remís en segundos y seguí tu viaje en tiempo real con Remises Bruno.`
   - **Descripción completa**: explicá brevemente qué hace la app (solicitar viajes inmediatos o reservas, ver el móvil en el mapa en tiempo real, consultar tarifas, historial de viajes y soporte).
2. **Gráficos obligatorios** (podés prepararlos en Canva / Figma):
   - **Ícono de la app**: `512 x 512 px` (PNG, sin transparencia rara, con el logo de Remises Bruno).
   - **Gráfico de funciones**: `1024 x 500 px` (banner horizontal con logo + texto corto "Remises Bruno - Pedí tu remís").
   - **Capturas de pantalla de teléfono**: mínimo **2 capturas** (recomendado 4–6) en formato vertical `1080 x 1920` o similar, sacadas directo del celular mostrando: pantalla de pedido, mapa en tiempo real, historial de viajes y perfil.

---

### Paso 4: Subir el `.aab` y enviar a revisión
1. En el menú izquierdo, andá a **Probar y publicar → Producción** (o **Pruebas cerradas** si tu cuenta es personal nueva — ver nota abajo).
2. Tocá **Crear nueva versión**.
3. En **Integridad de la app / Play App Signing**, aceptá que Google administre la clave de firma de Play (recomendado; tu `release.keystore` pasa a ser la clave de subida).
4. En **Paquetes de aplicaciones**, subí el archivo:
   `mobile-cliente/android/app/build/outputs/bundle/release/app-release.aab`
5. En **Nombre de la versión**: dejá `1 (1.0.0)`.
6. En **Notas de la versión**:
   ```
   Lanzamiento inicial de Remises Bruno para clientes: solicitud de viajes, seguimiento en tiempo real en mapa, reservas e historial.
   ```
7. En **Países o regiones**, seleccioná **Argentina** (o los países donde opere tu servicio).
8. Tocá **Siguiente → Guardar → Ir a descripción general de publicación → Enviar cambios para revisión**.

> [!NOTE]
> **Si tu cuenta de Play Console es Personal y nueva (creada después de noviembre de 2023):**
> Google exige primero hacer una **Prueba cerrada con al menos 12 testers durante 14 días seguidos** antes de habilitar el pase a **Producción**. Si es cuenta de **Organización (empresa)**, podés publicar directo a Producción sin ese requisito.

---

## Parte 2: Cómo subir una actualización el día de mañana

### ¿Cuándo hace falta subir una nueva versión a Play Store?
Como la app Android carga `https://www.brunoremises.com.ar`:
- **Cambios visuales o de funciones en `frontend-clientes` (Next.js)**: cuando hacés `git push` y se despliega en Vercel, **todos los usuarios ven el cambio automáticamente sin subir nada a Play Store**.
- **Solo necesitás compilar y subir un nuevo `.aab` a Play Store cuando**:
  - Agregues o cambies permisos nativos en `AndroidManifest.xml`.
  - Cambies íconos, splash screen, plugins de Capacitor o configuración nativa de Android.
  - Quieras actualizar el número de versión visible en Play Store (`1.0.0` → `1.0.1`, etc.).

---

### Pasos para compilar y publicar una nueva versión

#### 1. Incrementar `versionCode` y `versionName`
Abrí `mobile-cliente/android/app/build.gradle` y modificá estas dos líneas:

```groovy
defaultConfig {
    applicationId "com.brunoremises.cliente"
    minSdkVersion rootProject.ext.minSdkVersion
    targetSdkVersion rootProject.ext.targetSdkVersion
    versionCode 2          // <-- SIEMPRE debe subir en +1 entero (1 -> 2 -> 3...)
    versionName "1.0.1"    // <-- Versión legible para el usuario
```

> [!WARNING]
> **Nunca repitas un `versionCode`**. Google Play rechaza cualquier `.aab` que tenga un `versionCode` menor o igual al ya subido.

#### 2. Sincronizar y compilar el nuevo `.aab`
En la terminal, parado en la carpeta `mobile-cliente`:

```powershell
npm run cap:sync
npm run android:bundle
```

*(Si querés también generar el `.apk` para probarlo antes en un celular: `npm run android:release`).*

Verificá que `mobile-cliente/release.keystore` y `mobile-cliente/keystore.properties` estén presentes (el build usará automáticamente la misma firma).

El nuevo paquete se generará en:
`mobile-cliente/android/app/build/outputs/bundle/release/app-release.aab`

#### 3. Subir la actualización en Google Play Console
1. Entrá a [Google Play Console](https://play.google.com/console) → tu app **Remises Bruno**.
2. Andá a **Probar y publicar → Producción** → **Crear nueva versión**.
3. Subí el nuevo `app-release.aab`.
4. Verificá que muestre el nuevo código, por ejemplo `2 (1.0.1)`.
5. Escribí las **Notas de la versión** (qué cambió o mejoró).
6. Tocá **Siguiente → Guardar → Enviar cambios para revisión**.
7. Una vez aprobada por Google, los usuarios recibirán la actualización desde Play Store.
