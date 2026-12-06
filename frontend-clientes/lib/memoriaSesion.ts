/**
 * Datos que se recuerdan mientras la app está abierta (se pierden al recargar).
 * Sirven para que al cambiar de pantalla se muestre lo último conocido al instante
 * y se actualice por detrás, en vez de mostrar el círculo de carga cada vez.
 */
export const memoriaSesion: {
  /** null = todavía no se consultó; false = se confirmó que no hay viaje en curso */
  hayViajeActivo: boolean | null;
  misViajes: { viajes: any[]; reservas: any[]; bloqueados: any[] } | null;
} = {
  hayViajeActivo: null,
  misViajes: null,
};

/** Al cerrar sesión no debe quedar nada del pasajero anterior */
export function limpiarMemoriaSesion() {
  memoriaSesion.hayViajeActivo = null;
  memoriaSesion.misViajes = null;
}
