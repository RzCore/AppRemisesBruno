# Plan de calidad técnica

> Diagnóstico del 3 de diciembre de 2026, después de optimizar los cuatro módulos (dueño, coordinador, chofer y pasajero).
> Es una lista para ir haciendo de a poco, en el orden en que está. Marcá cada punto con `[x]` cuando quede hecho.

## Dónde estamos

**Producto:** muy completo y adaptado a cómo trabaja una remisería. Tiene tiempo real con sockets y refresco de respaldo, app nativa del chofer con GPS en segundo plano, ART, liquidaciones, cierres de caja, reservas y SOS.

**Ingeniería:** funciona bien para una sola remisería (Remises Bruno). Para sumar otras remiserías o crecer mucho, faltan los puntos 1 a 4.

### Optimizaciones ya hechas (diciembre 2026)

| Pantalla | Antes | Después |
|---|---|---|
| Consultas a la base (pooler en session mode) | 225 ms c/u | 43 ms c/u |
| Lista de choferes | 5 MB | 24 KB |
| Tiempo real del coordinador | 5 MB / 634 ms | 7 KB / 80 ms |
| Estado del chofer (`mi-estado`) | 453 ms | 225 ms |
| Historial del chofer | todo el historial (326 KB) | paginado de a 50 |
| Viajes del pasajero (`/cliente/viajes`) | 11 MB / 561 ms | 58 KB / 55 ms |

Además, se agregaron cachés cortas en memoria para las búsquedas de dueño, coordinador y remisería, y las consultas independientes ahora van en paralelo.

---

## 1. Respaldos de la base de datos (urgente, barato)

En el plan gratis de Supabase los respaldos son limitados. Si se pierde la base, se pierde el negocio.

- [ ] Revisar qué respaldos ofrece hoy el plan de Supabase y desde qué fecha se pueden recuperar.
- [ ] Armar un respaldo propio y automático: un `pg_dump` diario guardado fuera de Supabase (por ejemplo, Google Drive o un bucket), con al menos 7 días de historia.
- [ ] **Probar una restauración** en una base de prueba. Un respaldo que nunca se restauró no está comprobado.
- [ ] Más adelante: evaluar Supabase Pro, que tiene respaldos diarios y recuperación a un momento puntual (PITR) como agregado.

## 2. Contraseña de la base de datos (urgente)

La contraseña quedó escrita en una conversación.

- [ ] Cambiarla en Supabase (Project Settings → Database).
- [ ] Actualizar `DATABASE_URL` y `DIRECT_URL` en Render y en el `.env` local.
- [ ] En el `.env` local, si se usa la base de producción, poner `connection_limit=2`. El pooler admite 15 conexiones en total y producción usa 10.

## 3. Separación de datos entre usuarios y remiserías

Hoy cada endpoint verifica a mano a quién pertenecen los datos, y varios lo hacían mal. Ya se corrigió que `/cliente/viajes` devolviera viajes de otro pasajero.

Casos conocidos pendientes (no afectan mientras haya una sola remisería):

- [ ] `backend/src/controllers/duenioClientesController.ts` → `getViajesCliente`: no verifica que el cliente pertenezca a una remisería del dueño.
- [ ] `backend/src/controllers/coordinatorDashboardController.ts` → viajes sin asignar (cerca de la línea 754): muestra viajes de clientes de otras remiserías.

Solución de fondo:

- [ ] Crear un helper central (por ejemplo, `lib/alcance.ts`) que, a partir de `req.user`, devuelva las remiserías a las que tiene acceso el usuario. Que todos los endpoints filtren con eso, en vez de repetir la lógica.
- [ ] Revisar todos los endpoints que reciben un id por URL o por query (`:id`, `clienteId`, `choferId`, `remiseriaId`) y confirmar que verifican la pertenencia.
- [ ] Agregar tests que intenten leer datos de otra remisería y esperen un 403 o un 404.

## 4. Fotos fuera de la base de datos

Las fotos de choferes y clientes se guardan en base64 dentro de la base, unos 0,5 MB cada una. Fueron la causa principal de la lentitud. Por ahora se evitan con `omit: { fotoUrl: true }` en cada consulta, pero cualquier consulta nueva que se olvide del `omit` vuelve a traer megas.

- [ ] Crear un bucket en Supabase Storage (por ejemplo, `fotos`).
- [ ] Al subir una foto, comprimirla (unos 400 px y JPEG o WebP) y guardar en `fotoUrl` la URL del archivo, no el base64.
- [ ] Hacer un script que migre las fotos existentes: base64 → archivo → URL.
- [ ] Una vez migradas, se pueden sacar los `omit` de las fotos, porque una URL pesa unos 100 bytes, y el celular guarda las imágenes en caché.
- [ ] Ojo: la app del pasajero mezcla `viaje.chofer` con lo que llega por sockets. Verificar que la foto del chofer siga apareciendo en el viaje activo.

## 5. Tests de los flujos de plata

Hoy hay 48 tests en el backend. Los cálculos de dinero no tienen cobertura propia: si algo se rompe, uno se entera por un chofer o por el dueño.

- [ ] Liquidaciones (`liquidacionController.ts`): comisiones, km, días cerrados.
- [ ] Cierre de caja del chofer (`calcularArqueoInterno` y `getResumenCierreTurno` en `choferController.ts`).
- [ ] Cálculo de precio del viaje: tarifa, espera, paradas, larga distancia.
- [ ] Viajes impagos y cuenta corriente de clientes.
- [ ] Correr los tests antes de cada push. Se puede automatizar con GitHub Actions.

## 6. Servidor y base en la misma región

El servidor está en Render (Ohio) y la base en Supabase (São Paulo). Cada consulta suma unos 130 ms de ida y vuelta, y es el principal límite de velocidad que queda.

- [ ] Cuando el presupuesto lo permita, mover el servicio de Render a una región cercana a São Paulo, o la base a la región del servidor. Lo que importa es que estén juntos.
- [ ] Después de mudar, volver a medir. Las cachés en memoria de 15 a 20 segundos pueden dejar de hacer falta.

## 7. Partir los archivos gigantes

Funcionan, pero cada cambio en ellos es más lento y más riesgoso. La idea no es reescribirlos de una vez: cada vez que se toque una parte, se saca a su propio archivo.

| Archivo | Líneas |
|---|---|
| `frontend-interno/app/coordinador/dashboard/page.tsx` | ~6.900 |
| `backend/src/controllers/choferController.ts` | ~6.800 |
| `backend/src/controllers/coordinatorDashboardController.ts` | ~4.200 |
| `frontend-clientes/app/cliente/app/page.tsx` | ~3.700 |
| `backend/src/controllers/clienteController.ts` | ~3.500 |
| `frontend-interno/contexts/ChoferContext.tsx` | ~2.200 |

- [ ] Backend: separar por tema (viajes, turnos, caja, parada virtual, perfil) en controladores o servicios propios.
- [ ] Frontend: sacar modales, tarjetas y hooks a archivos separados.
- [ ] Ir reemplazando `any` por tipos reales, empezando por los viajes. Así TypeScript ataja errores antes del deploy.

## 8. Código duplicado entre frontends

`frontend-interno` y `frontend-clientes` tienen copias de lo mismo: `lib/api.ts`, `types`, etc. Un arreglo en uno puede no llegar al otro.

- [ ] Llevar lo compartido (tipos y cliente de API) a un paquete común del repo, por ejemplo con npm workspaces.
- [ ] Mientras tanto, cuando se cambie algo compartido, revisar los dos frontends.

## 9. Otros pendientes menores

- [ ] Viajes de ART viejos que quedaron pendientes: hoy solo se ocultan al coordinador. Evaluar cerrarlos o cancelarlos automáticamente después de N días.
- [ ] Perfil del pasajero: se vuelve a pedir cada vez que la app vuelve al frente, unos 98 KB por la foto. Se resuelve con el punto 4.
- [ ] App del chofer: el APK se distribuye a mano. Evaluar publicarla en Google Play (aunque sea como prueba interna) para que se actualice sola.
- [ ] Monitoreo: alertas cuando el backend da errores 500 o se cae (por ejemplo, Sentry o el monitoreo de Render).
