# Pendientes

1. [Actualización de la APK del chofer desde la app](#1-actualización-de-la-apk-del-chofer-desde-la-app)
2. [Test de funcionamiento real: simulación de un turno](#2-test-de-funcionamiento-real-simulación-de-un-turno)
3. [Suscripción Pro por auto (radares y multas)](#3-suscripción-pro-por-auto)
4. [Mandados y envíos](#4-mandados-y-envíos)
5. [Viajes a cuenta de empresas](#5-viajes-a-cuenta-de-empresas)
6. [Manuales de usuario completos por módulo](#6-manuales-de-usuario-completos-por-módulo)
7. [Otras cosas a revisar](#otras-cosas-a-revisar)

---

## 1. Actualización de la APK del chofer desde la app

**Estado:** pendiente, en revisión
**Contexto:** la APK de choferes no va a estar en Play Store. Hoy cada versión nueva hay que pasarla a mano a cada chofer.
**Objetivo:** que la app avise sola cuando hay una versión nueva y abra el instalador de Android con un toque.

### Lo que ya tenemos a favor

En `mobile-chofer/capacitor.config.json` la app carga la interfaz desde `https://choferes.brunoremises.com.ar` (`server.url`). Por eso:

- **Los cambios web** (pantallas, lógica, estilos) les llegan solos con cada deploy, **sin APK nueva**.
- **Solo hace falta una APK nueva cuando cambia algo nativo:**
  - `RastreoService` / `RastreoChoferPlugin`
  - Permisos del `AndroidManifest.xml`
  - Plugins de Capacitor
  - FCM / `google-services.json`
  - Ícono y splash

Versión actual: `versionCode 5` / `versionName "1.0.4"` (`mobile-chofer/android/app/build.gradle`).

### Cómo funcionaría

1. **Guardar la APK en un lugar con link fijo:** el backend en Render, GitHub Releases o Cloudflare R2.
   Ejemplo: `https://.../apk/RemisesBrunoChoferes-1.0.5.apk`
2. **Una ruta en el backend que diga cuál es la última versión**, por ejemplo `GET /api/app-chofer/version`:
   ```json
   {
     "versionCode": 6,
     "versionName": "1.0.5",
     "minVersionCode": 5,
     "url": "https://.../RemisesBrunoChoferes-1.0.5.apk",
     "notas": "Mejora del GPS"
   }
   ```
3. **La app compara números al abrir** (y al volver a primer plano): su `versionCode` instalado contra el del servidor.
   - Si hay una versión más nueva, muestra el aviso "Hay una actualización" con el botón **Actualizar** y la opción **Más tarde**.
   - Si la versión instalada es menor que `minVersionCode`, la actualización es **obligatoria** y la app no deja seguir sin actualizar.
4. **Al tocar Actualizar**, el código nativo descarga la APK y abre el instalador de Android.

### Límites de Android (no se pueden evitar)

- **El chofer siempre tiene que tocar "Instalar".** Android no permite instalar en silencio salvo en celulares de empresa administrados con MDM.
- **La primera vez**, Android pide habilitar "Permitir instalar apps de esta fuente" para la app de choferes. Es un solo paso, una vez.
- **Toda versión tiene que firmarse con la misma clave** (`mobile-chofer/release.keystore`). Si se pierde, los celulares rechazan la actualización y cada chofer tiene que desinstalar y reinstalar.
  - [ ] Hacer copia de `release.keystore` y `keystore.properties` fuera de la PC. Están en el `.gitignore`, así que **no hay copia en git**: si se rompe la PC, se pierden.
- **La versión que trae este sistema (la 1.0.5) hay que repartirla a mano una última vez.** De ahí en adelante se actualiza desde la app.

### Tareas

#### Backend
- [ ] Ruta `GET /api/app-chofer/version` (pública o con el token del chofer).
- [ ] Servir el archivo APK (estático, R2 o GitHub Releases).
- [ ] Decidir dónde guardar los datos de la versión: variable de entorno, tabla o archivo JSON.

#### App del chofer (`mobile-chofer`)
- [ ] Agregar `@capacitor/app` para leer el `versionCode` instalado (`App.getInfo()`).
- [ ] Aviso de actualización, normal u obligatoria, en el frontend web del chofer.
- [ ] Método nativo en `RastreoChoferPlugin`: descargar la APK (DownloadManager) y abrir el instalador (`ACTION_VIEW` + `FileProvider`).
- [ ] Permiso `REQUEST_INSTALL_PACKAGES` en el `AndroidManifest.xml`.
- [ ] Si la app no tiene permiso para instalar, llevar al chofer a la pantalla de ajustes que lo habilita.
- [ ] Subir `versionCode` y `versionName` en `build.gradle` con cada release.

#### Panel interno (opcional)
- [ ] Pantalla para subir la APK nueva, cargar las notas y marcar si es obligatoria.
- [ ] Ver qué versión tiene instalada cada chofer (la app la puede mandar en el login o con el GPS).

---

## 2. Test de funcionamiento real: simulación de un turno

**Estado:** pendiente, en revisión
**Objetivo:** recrear cómo se trabaja de verdad en la remisería (15 a 20 choferes, clientes pidiendo autos, dueño y coordinador cargando y pasando viajes) para ver si el sistema reparte los viajes como esperamos.
**Hoy:** los tests de `backend/tests/` solo prueban cálculos sueltos (precios, liquidaciones). Nada prueba el despacho con choferes y viajes.

### Cómo asigna hoy el sistema

Código: `backend/src/services/batchDispatchService.ts` (`calcularLoteOptimo` y `ejecutarCicloDespachoInteligente`).

- Cada **15 segundos**, si hay viajes pendientes, arma un "costo" por cada par chofer–viaje y elige la combinación de menor costo total (algoritmo húngaro). Si el chofer no acepta en **25 segundos**, se libera y se ofrece a otro.
- **No asigna al primero de la tabla, pero tampoco solo al más cercano.**
  **Costo = minutos que tarda en llegar − bonus.** Los bonus son:
  - **Parada en la base:** de 4 a 12 minutos de descuento, según cuánto hace que está ahí.
  - **Tiempo sin viaje en el turno:** hasta 1,5 minutos.
  - **Haber recaudado menos en el turno:** hasta 1,5 minutos.
- Cada kilómetro suma unos **2,8 minutos** (28 km/h con un factor de desvío de 1,3).
- Quedan afuera los choferes que están en pausa, ocupados, "fantasma" (sin conexión ni GPS en los últimos 15 minutos) o que no cumplen lo que pide el viaje (preferencia de sexo, mascota, silla de ruedas, chofer bloqueado por el cliente).
- Si no hay choferes libres, prueba con **despacho encadenado**: un chofer en viaje cuyo destino quede cerca del nuevo pedido.

### Cosas a confirmar con el test

- [ ] **La base contra la cercanía.** Un chofer que lleva unos 40 minutos en la base puede ganarle a otro que está **hasta unos 5 km más cerca** del pasajero. En Chivilcoy eso es casi toda la ciudad: si hay alguien esperando hace rato en la base, casi siempre gana la base.
  👉 **Decidir:** ¿así trabaja la remisería (turnero) o tiene que pesar más la cercanía?
- [ ] **Chofer sin GPS.** Si un chofer todavía no mandó ubicación, el sistema lo ubica en el **centro de Chivilcoy** (`fallbackLat/fallbackLng`). Un chofer que "sale de su casa" sin GPS aparece cerca de todo lo céntrico y puede llevarse viajes que no le corresponden.
- [ ] **Reparto entre choferes.** Que no le toque todo a los mismos y que los bonus de recaudación y espera equilibren el turno.
- [ ] **Rechazos y demoras.** Que un viaje rechazado o sin respuesta pase rápido al siguiente y no quede trabado.
- [ ] **Viajes que carga el coordinador o el dueño a mano** al mismo tiempo que el despacho automático: que no haya choques ni dobles asignaciones.

### Parte 1: test de escenarios del despacho (rápido y exacto)

Casos armados a mano con resultado esperado, sin servidor ni teléfonos. Responde la pregunta de la cercanía y queda como red de seguridad para cambios futuros.

- [ ] Chofer A en la base hace 30 minutos y chofer B a 300 m del pasajero: ¿a quién se lo da?
- [ ] Chofer sin GPS contra chofer con GPS a 1 km.
- [ ] Pasajero con mascota y el chofer más cercano que no acepta mascotas.
- [ ] Dos viajes y dos choferes cruzados: ¿los reparte bien o le da los dos al mismo?
- [ ] Chofer en pausa o "fantasma": que nunca reciba la oferta.
- [ ] Sin choferes libres: que funcione el despacho encadenado.
- [ ] Agregarlo a `npm test` del backend.

### Parte 2: simulación de un turno completo

Un script que corre contra una **base de prueba** y hace todo lo siguiente:

- [ ] **Choferes (15 a 20 robots):** inician sesión, algunos aparecen en la base y otros salen desde su casa mandando GPS (`POST /api/choferes/ubicacion`) mientras se mueven por calles reales de Chivilcoy. Aceptan, rechazan o tardan en contestar con cierta probabilidad, hacen el viaje y se liberan. Algunos entran en pausa o se desconectan.
- [ ] **Clientes:** piden autos desde distintos puntos a distintos ritmos, con horas pico (`POST /api/cliente/viajes/solicitar` y reservas).
- [ ] **Coordinador:** carga viajes por teléfono (`POST /api/coordinator-dashboard/viajes`, viajes express), asigna a mano, reasigna y reordena la tabla.
- [ ] **Dueño:** asigna algún viaje directo.
- [ ] Turno de 1 hora en tiempo real, para poder mirarlo en vivo en el panel del coordinador.
- [ ] **Informe al final:**
  - Por cada viaje: a quién se lo dio, a quién le correspondía por cercanía y cuántos metros hubo de diferencia.
  - Cuánto esperó cada pasajero hasta tener chofer y hasta que llegó el auto.
  - Cantidad de rechazos y de ofertas vencidas.
  - Viajes y recaudación de cada chofer en el turno.

### Cuidados

- **Nunca contra la base de producción.** Les llegarían avisos push y correos a choferes y clientes reales, y quedarían viajes falsos en reportes y liquidaciones. Usar una base de prueba aparte o, como mínimo, una remisería de prueba aislada con push, FCM y correos apagados.
- **Google Maps:** si el cálculo de precio o de ruta llama a Google, una hora de simulación puede generar cientos de consultas pagas. Simular esa parte o limitarla.
- **Lo que los robots no prueban:** que el GPS siga andando con la app cerrada o con el celular bloqueado, y que lleguen los avisos al teléfono. Para eso sigue haciendo falta una prueba en la calle con 2 o 3 celulares reales.

**Orden sugerido:** primero la Parte 1 (corta, ya dice si la cercanía y la base funcionan como esperamos), después la Parte 2.

---

## 3. Suscripción Pro por auto

**Estado:** idea, todavía no se hace
**Modelo de negocio:**
- El **dueño de la remisería** paga una cuota por el sistema.
- El **dueño de cada auto** puede contratar el **Pro para ese auto** (la suscripción es **por auto, no por chofer**), por ejemplo **$10.000 por mes por auto**, con:
  - Aviso de radares y controles para **cualquier chofer que maneje ese auto**.
  - Revisión mensual de multas en **CABA y PBA** para la patente; el aviso le llega **al dueño del auto**.
- Se cobra por **transferencia** y RzCore emite la factura (sin Mercado Pago).
- Conviene que el precio se pueda ajustar desde el panel de RzCore (inflación) y avisar los aumentos con anticipación.

Más adelante el Pro se podría vender también a choferes de otras remiserías que no usan el sistema, como puerta de entrada para venderle el sistema a sus dueños.

### 3.1 Suscripción y cobro

**Cobro por transferencia, sin Mercado Pago** (igual que la cuota del dueño de la remisería): el dueño de cada auto transfiere y RzCore le emite la factura. No hay comisión de Mercado Pago ni de Play Store (la APK no está en la tienda).

Como no hay débito automático, el sistema tiene que ayudar a **no perder de vista quién pagó y quién no**, para que controlar 30 transferencias por mes sea rápido.

#### Lanzamiento: primer mes de radar gratis

Plan: hablar primero con los choferes. Si les gusta la idea:

1. **Primer mes gratis del radar** para todos los autos, así ven cómo funciona.
2. Al terminar, el que quiera seguir **avisa**, se le cobra y se le activa el Pro desde el panel.
3. El resto vuelve a la versión común sola, sin que haya que tocar nada.

Ventaja extra: durante el mes gratis todos los choferes reciben avisos y marcan radares y controles, así la lista de radares se llena rápido antes de empezar a cobrar.

- [ ] Estado **"prueba gratis"** con fecha de fin (ej. 30 días), que se pueda dar a todos los autos de una vez desde el panel.
- [ ] Unos días antes del fin, aviso al chofer en la app: "Tu prueba del radar termina el 15/02. Si querés seguir usándolo, avisale a la central".
- [ ] En el panel: lista de autos con la prueba por terminar, para saber a quién llamar.
- [ ] Al terminar la prueba, el radar se apaga solo (salvo los que ya pagaron).
- [ ] Marcar radares sigue disponible para todos aunque no tengan el Pro.

#### Cómo funcionaría

- Cada auto con Pro tiene un **"pagado hasta"** (ej.: 31/01). Mientras la fecha no pase, el Pro está activo.
- Unos días antes de vencer, el sistema le avisa al dueño del auto: monto, **alias/CBU** para transferir y patente a poner en el concepto.
- Cuando llega la transferencia, en el panel de RzCore se marca **"Pago recibido"**: el "pagado hasta" avanza un mes (o los meses que haya pagado).
- Si no paga: **días de gracia** (ej. 5) y después el Pro se pausa solo. Al registrar el pago se reactiva.

#### Tareas
- [ ] Tabla de suscripciones **por vehículo**: estado (activa, en gracia, pausada, baja), pagado hasta, precio, dueño del auto. Migración manual (`prisma db execute`).
- [ ] Tabla de pagos: vehículo, fecha, monto, meses que cubre, número de factura, comprobante (opcional), quién lo registró.
- [ ] Panel de RzCore, vista **"Cobros del Pro"**: lista de autos con estado (al día, vence pronto, en gracia, pausado), monto adeudado y botón "Pago recibido". Filtro "pendientes de este mes".
- [ ] Registrar un pago de **varios autos de un mismo dueño** de una sola vez (un dueño con 3 autos hace una sola transferencia).
- [ ] Avisos al dueño del auto: "el Pro de AB123CD vence el 31/01, transferí $10.000 a <alias>" y "el Pro de AB123CD quedó pausado".
- [ ] **El servidor controla el acceso** a las funciones Pro según "pagado hasta", no solo la app (si no, se puede saltar).
- [ ] Resumen mensual para facturar: qué pagos entraron y a quién hay que hacerle factura.
- [ ] Precio editable desde el panel (inflación), con aviso de aumento anticipado.
- [ ] Definir: días de gracia, y qué pasa con los datos (multas, historial) al dar de baja.

### 3.2 Aviso de radares

**Objetivo:** que la app del chofer avise con sonido y voz cuando se acerca a un radar o a un control, por ejemplo: "Radar a 300 metros, máxima 80".

#### Por qué no se puede sacar de Waze o Google Maps

Waze y Google Maps muestran radares en su propia navegación, pero no los entregan a otras apps. Hay que tener la lista propia.

#### Cómo sabe la app dónde hay un radar

La app no sabe "Ruta 5 km 168": de cada radar guarda un **punto en el mapa** (latitud y longitud) y lo compara con el GPS del auto.

Formas de cargar el punto, de mejor a peor:

1. **Un chofer lo marca al pasar.** Toca "Radar acá" y se guarda la posición GPS del auto y hacia dónde iba. Es lo más preciso y no hace falta saber el kilómetro.
2. **El dueño o el coordinador lo marcan en el mapa del panel**, moviendo un pin como el de la app del pasajero.
3. **Importarlo de OpenStreetMap** (radares fijos cargados por la comunidad, gratis). En la zona la cobertura seguramente es incompleta.
4. **Escribir "Ruta 5 km 168".** Para pasar el kilómetro a un punto hacen falta los mojones de la ruta, que OpenStreetMap no tiene completos. Sirve para una carga aproximada que después se ajusta en el mapa.

Opción paga (probablemente no se justifica): HERE, TomTom o bases como SCDB venden datos de radares por suscripción.

#### Datos de cada radar

| Dato | Ejemplo |
|---|---|
| Punto | -34.87, -59.62 |
| Sentido | Hacia Buenos Aires, o ambos |
| Velocidad máxima | 80 |
| Tipo | Fijo, o móvil/control (vence a las pocas horas) |
| Quién lo cargó y cuándo | Chofer, panel u OpenStreetMap |

#### Cuándo avisa

Cada pocos segundos la app compara su GPS con la lista y avisa solo si se cumplen tres condiciones:

- El radar está a menos de unos 500 metros.
- El auto se está acercando, no alejando.
- El auto va en el sentido del radar, así no avisa a quien va por la mano contraria o por una calle paralela.

#### Tareas

##### Backend
- [ ] Tabla de radares (punto, sentido, velocidad máxima, tipo, vencimiento, origen) con migración manual (`prisma db execute`).
- [ ] Ruta para que la app del chofer descargue la lista de la zona.
- [ ] Ruta para que un chofer marque un radar o un control.
- [ ] Los avisos móviles vencen solos, por ejemplo a las 3 horas, salvo que otro chofer los confirme.

##### App del chofer (`mobile-chofer`)
- [ ] Botón "Radar acá" / "Control acá".
- [ ] Guardar la lista en el celular y avisar desde ahí, sin esperar al servidor (si depende del servidor el aviso puede llegar tarde).
- [ ] Aviso con sonido y voz, también con la app en segundo plano. Probablemente requiere cambios nativos en `RastreoService`, o sea **APK nueva** (ver punto 1).

##### Panel
- [ ] Mapa para cargar, mover y borrar radares.
- [ ] Importar los radares de OpenStreetMap de la zona (rutas 5, 30, 51 y la ciudad).

#### Cuidados

- Presentarlo como **aviso de seguridad** ("zona de control, máxima 80") y no como forma de evitar multas.
- Que el aviso no distraiga: voz corta, sin tener que tocar la pantalla.
- Revisar que avisar de radares sea legal en la provincia (no lo verificamos).

**Recomendación:** empezar con la lista propia (cargada desde el panel) más los avisos de los choferes. Cubre radares fijos y móviles sin costo.

**Quién marca y quién recibe:** **todos** los choferes pueden marcar radares y controles (si solo marcan los autos Pro hay pocos datos y el servicio pierde valor). Reciben el aviso por voz los choferes que estén manejando **un auto con Pro activo** (se sabe por el auto de su turno). Idea: el auto cuyos choferes más aportan gana un mes de Pro gratis.

### 3.3 Aviso mensual de multas (CABA y PBA)

**Objetivo:** una vez por mes revisar la patente de cada auto con Pro y avisarle **al dueño del auto** si apareció una multa nueva.

#### Dónde están las multas

No hay un lugar único ni una API pública oficial:

| Dónde se cometió | Dónde se consulta |
|---|---|
| Provincia de Buenos Aires | InfraccionesBA (por patente) |
| CABA | Sistema propio de la Ciudad |
| Rutas y provincias adheridas | SINAI (nacional). PBA y CABA **no** están adheridas |
| Municipios con juzgado de faltas propio (¿Chivilcoy?) | Portal propio de cada municipio |

Los portales oficiales son páginas web para personas, en general con captcha. **No vamos a hacer que un programa las consulte saltando el captcha:** va contra las reglas de esos sitios y se rompe cada vez que cambian.

#### Cómo hacerlo

**Primera etapa: revisión manual desde el panel de admin de RzCore.** Con 30 a 40 autos son unas 70 consultas (InfraccionesBA y CABA), una tarde por mes. Sirve para validar que lo paguen antes de gastar en una API.

- [ ] Vista "Revisión de multas del mes": patentes con Pro activo y avance ("18 de 35 revisadas").
- [ ] Por patente: botón que copia la patente y abre InfraccionesBA, otro igual para CABA.
- [ ] Botones **"Sin multas"** (un toque) y **"Cargar multa"** (fecha, hora, lugar, monto, vencimiento del pago con descuento, foto del acta).
- [ ] Recordatorio el día 1 de cada mes: "Tenés N autos para revisar".

**Segunda etapa (pasando ~100-150 autos): proveedor comercial con API.**
- [ ] Averiguar proveedores: cobertura (CABA y PBA como mínimo), precio por consulta, contrato para uso comercial, qué tan actualizados están los datos.

#### Qué hace el sistema con una multa

- [ ] **Avisar al dueño del auto**: patente, lugar, fecha y hora, monto y **vencimiento del pago voluntario con descuento**.
- [ ] **Decirle quién manejaba** a esa hora, usando los turnos y viajes que el sistema ya registra (y qué viaje estaba haciendo). Así el dueño puede reclamarle al chofer.
- [ ] Historial de multas por auto (y por chofer).
- [ ] Opcional: descontarla de la liquidación del chofer, según cómo trabaje cada dueño.

#### Cómo le llega el aviso al dueño del auto

Hoy el sistema guarda del dueño solo el **nombre** (`propietario`) y un **correo opcional** (`propietarioEmail`) en el vehículo. No es un usuario con app.

- [ ] **Correo** (ya existe el dato, gratis): primera opción. Hacer obligatorio el correo del dueño en los autos con Pro.
- [ ] Si el dueño es también chofer o es el dueño de la remisería: además, **notificación en su app**.
- [ ] Más adelante: un acceso simple para el dueño del auto (ver sus autos, multas y pagos del Pro).
- WhatsApp hoy está apagado por costo (ver memoria del bot), así que no se usa para esto.

#### Lo que se promete

Decir "**revisión mensual en Provincia de Buenos Aires y CABA**", no "te avisamos de todas tus multas": las municipales quedan afuera y las multas pueden tardar semanas en aparecer. Ponerlo en las condiciones del Pro.

### 3.4 Aviso de vencimientos (VTV, seguro y matafuego)

**Objetivo:** que el dueño del auto con Pro reciba un aviso **antes** de que venza la VTV, el seguro o el matafuego, para no quedarse con el auto parado ni manejar con papeles vencidos.

#### Lo que ya existe

- El vehículo ya guarda las fechas: `vtoVtv`, `vtoSeguro`, `vtoMatafuego`.
- `backend/src/services/documentacionService.ts` ya calcula el estado de cada una (vencido, vence hoy, próximo a vencer, al día, no registrado) y avisa en el panel y en la app del chofer.
- Falta: avisarle **al dueño del auto**, con anticipación, aunque no entre al sistema.

#### Cómo funcionaría

- Una tarea diaria revisa los autos con Pro activo y manda el aviso al dueño del auto cuando falten **30, 15, 7 y 1 día**, y el día que vence.
- Cada aviso se manda **una sola vez** por fecha y documento (guardar qué avisos ya se mandaron).
- Cuando se carga la fecha nueva (VTV hecha, seguro renovado), los avisos de ese documento se cortan solos.
- Mismo canal que las multas: correo del dueño del auto y, si es usuario del sistema, notificación en su app.

#### Tareas

- [ ] Tarea programada diaria (revisar si el backend ya tiene alguna; si no, crear una).
- [ ] Tabla de avisos enviados: vehículo, documento, fecha de vencimiento, anticipación (30/15/7/1/0), fecha de envío. Migración manual (`prisma db execute`).
- [ ] Reutilizar `evaluarFechaVencimiento` de `documentacionService.ts` para el cálculo.
- [ ] Plantilla de correo: patente, documento, fecha de vencimiento, días que faltan.
- [ ] En el panel del dueño del auto (cuando exista): estado de los documentos de cada auto.
- [ ] Recordatorio al dueño si un auto con Pro **no tiene cargada** alguna de las fechas (sin fecha no se puede avisar).

#### Para más adelante

- Licencia de conducir de cada chofer (el sistema ya la evalúa): avisarle al chofer y al dueño del auto que maneja.
- Cuota del seguro, patente (impuesto automotor) y habilitación municipal del remís, si se cargan las fechas.

---

## 4. Mandados y envíos

**Estado:** idea, **falta hablarlo con la remisería** (dueño y choferes) antes de programar.
**Contexto:** ya pasa por teléfono: un pasajero llama y pide que le compren un medicamento o algo del kiosco, o que lleven un paquete. Casi todos los choferes los hacen. La idea es que también se pueda pedir desde la app.

### Cómo se trabaja hoy

Un mandado es **un viaje común con una compra en el medio**: se cobra igual (bajada + kilómetros + espera) más lo que salió la compra.

| Caso | Cómo se hace hoy | Recorrido |
|---|---|---|
| **A. Compra barata** (farmacia, kiosco) | El chofer pone la plata y después cobra **compra + viaje + bajada + espera** | Local → casa del pasajero |
| **B. Compra cara** | El chofer pasa primero por la casa a buscar el dinero (y la receta si hace falta) | Casa → local → casa |
| **C. Envío de A a B** | Lo ideal: lo paga quien pidió el servicio | A → B |

### Lo que ya existe en el sistema

- Tarifa por bajada, kilómetros y espera.
- Reloj de espera del viaje (`enEspera`, `tiempoEsperaSegundos`): sirve para el tiempo que el chofer está comprando.
- Paradas intermedias (`paradas`): sirven para el caso B (casa → local → casa).
- Pago por transferencia a la cuenta del chofer (`metodoPago = TRANSFERENCIA`, `destinoTransferencia = CUENTA_PROPIA`).

### Propuesta

- **Elegir entre A y B:** tope configurable por la agencia (ej. $15.000). El pasajero indica cuánto sale más o menos la compra: debajo del tope → caso A; arriba → caso B, con el aviso "el chofer pasa primero a buscar el dinero". El chofer igual puede pasarlo a B si no quiere poner la plata.
- **Alias del chofer:** cada chofer carga (opcional) su **alias y el nombre del titular**. El pasajero lo ve **solo durante el viaje/mandado activo**, con el total y un botón "Copiar", y deja de verse al terminar. Sirve mucho para el caso C (quien pidió transfiere desde donde esté).
- **Foto del ticket:** el chofer la saca y carga el monto; el pasajero ve el monto exacto en la app antes de recibir. Evita discusiones.
- **Medicamentos con receta:** la app pregunta "¿Necesita receta?" y, si es así, arma el caso B (pasar primero por la casa).

### Tareas

#### Backend
- [ ] Tipo de servicio en el viaje: viaje, mandado (compra) o envío. Migración manual (`prisma db execute`).
- [ ] Datos del mandado: qué comprar (texto), local (opcional), monto estimado, monto real de la compra, foto del ticket, quién pone la plata.
- [ ] Total al cerrar = viaje (bajada + km + espera) + compra.
- [ ] Alias y titular en el perfil del chofer; mostrarlos al pasajero solo con el viaje activo.
- [ ] Tope de compra configurable por remisería.
- [ ] Fotos de tickets en un **almacenamiento de archivos aparte**, no en la base como base64 (ver notas de rendimiento: las fotos en la base la hacen pesada).

#### Central (coordinador / dueño)
- [ ] Cargar mandados por teléfono igual que un viaje (al principio la mayoría va a seguir llamando).

#### App del chofer
- [ ] Ver qué hay que comprar y dónde.
- [ ] Cargar el monto de la compra y sacar la foto del ticket.
- [ ] Usar el reloj de espera mientras compra.
- [ ] Cargar su alias y titular en el perfil.

#### App del pasajero
- [ ] Opción "Mandado / Envío" al pedir: qué necesita, dónde (opcional), a dónde se lo llevan, monto aproximado.
- [ ] Estados en vivo: buscando chofer → en camino al local → comprando → te lo está llevando → entregado.
- [ ] Ver la foto del ticket, el total y el alias del chofer para transferir.

### Orden sugerido
1. Central y chofer primero (sirve desde el día uno con los mandados telefónicos).
2. Después, pedirlo desde la app del pasajero.

### A confirmar con la remisería
- [ ] ¿Sirve un tope (ej. $15.000) para decidir si el chofer pone la plata, o lo decide siempre el chofer?
- [ ] ¿El alias del chofer se muestra también en los viajes comunes pagados por transferencia, o solo en mandados?
- [ ] ¿La espera del mandado se cobra igual que la de un viaje común?
- [ ] ¿Algún chofer no quiere hacer mandados? (marcar por chofer quién los acepta)
- [ ] Qué no se lleva (nada ilegal o peligroso; alcohol y cigarrillos solo a mayores, con DNI al entregar). El chofer siempre puede rechazar un mandado.

---

## 5. Viajes a cuenta de empresas

**Estado:** idea, todavía no se hace
**Objetivo:** que los empleados de una empresa con cuenta corriente pidan viajes desde la app y que la remisería le facture a la empresa a fin de mes, con el detalle de cada viaje y de cada empleado (hoy esa facturación se arma a mano).

### Cómo se entra

- El empleado entra con el **CUIT de la empresa + su DNI + su PIN**. Esa sesión es **solo para viajes de empresa**.
- Para viajes personales usa su cuenta normal de pasajero (DNI + PIN + correo).
- Entrar como empresa es una decisión a propósito: nadie pide un viaje a cuenta de la empresa "sin querer".
- El CUIT y el DNI solos **no alcanzan** para entrar (el CUIT es público y el DNI casi): el PIN por empleado es obligatorio.

### Admin de la empresa

- La remisería elige a mano quién es el admin de cada empresa.
- El admin **da de alta** empleados por DNI y los **da de baja** al instante (lo más importante: que alguien que se fue no pueda seguir viajando a cuenta de la empresa).
- Ve los viajes de su gente y descarga el resumen del mes.

### Contra el mal uso (viajes personales cargados a la empresa)

Un empleado habilitado puede usar la cuenta para un viaje personal y decir que se equivocó. La idea es que esa excusa no sirva y que el abuso se vea:

- **Confirmación clara** antes de pedir: "Este viaje lo paga Empresa X".
- **Motivo obligatorio** ("Visita a cliente", "Traslado a planta"…). Inventar un motivo ya no es un error.
- **Aviso al admin** por cada viaje, o un resumen semanal.
- **Reglas opcionales** que pone el admin: solo días hábiles, ciertos horarios, solo desde o hasta la sede, tope mensual por empleado.
- **Aprobación previa** para la empresa que quiera control total: el viaje queda pendiente hasta que el admin lo autoriza.

Así el que abusa queda expuesto con nombre, fecha y motivo, y la empresa decide qué hace con ese empleado.

### Lo que controla la remisería

- Qué empresas tienen cuenta corriente: ninguna se habilita sola.
- Límite de crédito por empresa (opcional).
- El chofer ve que el viaje es **"a cuenta"** y no cobra en efectivo.

### Primera versión (lo mínimo)

- [ ] Tabla de empresas (CUIT, razón social, estado, límite de crédito) y de empleados habilitados (DNI, PIN, alta/baja, admin sí/no). Migración manual (`prisma db execute`).
- [ ] Empresas cargadas por la remisería desde el panel, con el admin elegido a mano.
- [ ] Login CUIT + DNI + PIN en la app del pasajero, con la sesión marcada como "empresa".
- [ ] Pantalla del admin: alta y baja de empleados por DNI.
- [ ] Viaje marcado "a cuenta de Empresa X", con motivo obligatorio y confirmación.
- [ ] El chofer ve "a cuenta, no cobrar".
- [ ] Resumen mensual por empresa para facturar (viaje, fecha, empleado, origen, destino, motivo, importe).

### Para más adelante (si alguna empresa lo pide)

- [ ] Aviso al admin por cada viaje o resumen semanal.
- [ ] Reglas por empresa: días, horarios, lugares permitidos, tope mensual.
- [ ] Aprobación previa de viajes.
- [ ] Centro de costo por viaje.
- [ ] Que el coordinador también pueda cargar por teléfono un viaje a cuenta de una empresa.

### A confirmar

- [ ] ¿Cuántas empresas trabajan hoy con cuenta corriente y cómo se les factura?
- [ ] ¿Las empresas quieren aprobar los viajes o les alcanza con verlos después?
- [ ] ¿Quién crea el PIN del empleado: el empleado al activar la cuenta o el admin?

---

## 6. Manuales de usuario completos por módulo

**Estado:** pendiente
**Objetivo:** redactar un manual de usuario completo para cada uno de los 4 módulos del sistema (con placeholders listos para insertar capturas de pantalla y luego exportar a PDF/web):

- [ ] `docs/manuales/01-manual-cliente.md` — App del Cliente (registro con DNI/PIN/biometría, pedido con altura obligatoria, mapa, paradas, envíos/mandados, seguimiento, reservas, deudas, perfil y cuentas empresa).
- [ ] `docs/manuales/02-manual-chofer.md` — App del Chofer (aprobación/documentación, turno/pausa/arqueo, parada virtual, flujo de viajes, envíos/mandados/ART, cobros/deudas, gastos, historial y SOS silencioso).
- [ ] `docs/manuales/03-manual-coordinador.md` — Panel del Coordinador (tablero, carga de viajes F2/express/reservas, cotizaciones larga distancia/envíos/mandados, despacho inteligente y encadenado, mapa en vivo, mensajes a choferes y respuestas, atención cliente por DNI/WhatsApp, cierre de caja).
- [ ] `docs/manuales/04-manual-duenio.md` — Panel del Dueño (dashboard/informes, configuración y tarifario/anillos/feriados, choferes/vehículos/coordinadores, clientes y cuentas corrientes/empresas, ART, gastos y liquidaciones).
- [ ] Capturas de pantalla con usuario/datos de prueba (celular para Cliente/Chofer, escritorio para Coordinador/Dueño).

---

## Otras cosas a revisar

_(ir sumando acá lo que falte)_

-
