# Mejoras pendientes

> **Estado:** Todas las mejoras listadas han sido implementadas y verificadas en el código fuente.

## App Cliente
- [x] Agregar botón de reserva en la pantalla principal.
- [x] Teléfono: no mostrar la alerta, solo mostrar los teléfonos de contacto.
- [x] Perfil: la opción "Editar datos" debe estar donde dice "solo lectura".
- [x] Mis viajes: se muestra el botón "Pedir mi primer auto" aunque el pasajero ya realizó viajes anteriormente.
- [x] Historial de viajes: el pasajero puede seleccionar que no se le vuelva a mandar ese chofer.
- [x] Quitar el chat interno entre pasajero y chofer.

## App Choferes
- [x] Agregar el botón "Salir" en el perfil.
- [x] Hacer más llamativo el botón de desconectarse.
- [x] La pantalla activa debe pasar al perfil.
- [x] Desde su historial de viajes, el chofer puede marcar a un pasajero para no ir a buscarlo más.
- [x] En el perfil del chofer agregar si lleva silla de ruedas y mascota.
- [x] Quitar "Seguridad" y "Contraseña" (no se usan).
- [x] Si el chofer está en una pantalla distinta a la de viaje, el viaje debe llegarle igual.
- [x] "Avisar que estoy llegando": envío automático al detectar el auto a ~400 metros.
- [x] "Avisar que llegué": envío automático al detectar el auto a ~100 metros.
- [x] El botón de espera debe ser más grande y estar mejor ubicado.
- [x] Arqueo y cierre: GNC debe estar siempre seleccionado por defecto (lo usa el 99% de los choferes).
- [x] Agregar botón y función SOS: se mantiene presionado unos segundos y dispara la alerta a la pantalla del coordinador.

## Panel del Dueño
- [x] Nuevo viaje: el teléfono no debe ser obligatorio.
- [x] Al asignar un viaje a un chofer, aunque esté desconectado de la app, debe llegarle una notificación, mail o WhatsApp avisando del viaje asignado por el dueño.
- [x] Cuando al chofer le llega un viaje asignado por el dueño, el mensaje dice "asignado por la coordinación"; debe decir "asignado por el dueño".
- [x] Rendición por coordinadores: permitir al dueño presionar sobre un coordinador para ver sus cierres.
- [x] Liquidaciones: mostrar cuántos cierres tiene cada coordinador pendientes de rendir al dueño, e indicar si hay choferes con cierres anteriores que aún no arreglaron con el coordinador (los choferes cierran a diario con el coordinador, salvo casos con cierres anteriores sin cerrar).
- [x] Agregar una etiqueta con el dinero recaudado en comisiones pendiente de cobrar.

## Panel del Coordinador
- [x] El mapa no muestra a los choferes en tiempo real (parece mostrar solo la posición de cuando se conectaron); debe actualizarse en vivo.
- [x] Recibir en pantalla la alerta SOS disparada por un chofer.
