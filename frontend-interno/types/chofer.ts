import { Chofer, ResumenDocumentacion, Viaje } from '@/types';

export type AsignadoPorRol = 'DUENIO' | 'COORDINADOR' | 'ADMIN' | 'SISTEMA';

export interface PasajeroBloqueadoChofer {
  id: string;
  remiseriaId?: string;
  choferId?: string;
  clienteId?: string | null;
  clienteTelefono?: string | null;
  bloqueadoPor?: string;
  viajeOrigenId?: string | null;
  motivo?: string | null;
  activo?: boolean;
  createdAt: string;
  cliente?: {
    id?: string;
    nombre: string;
    apellido?: string | null;
    telefono?: string | null;
  } | null;
}

export interface ReservaPropiaItem {
  id: string;
  origen: string;
  destino: string;
  origenDetallado?: string | null;
  destinoDetallado?: string | null;
  fechaInicio: string;
  horaInicio: string;
  clienteNombre?: string | null;
  clienteTelefono?: string | null;
  observaciones?: string | null;
  precioEstimado?: number | null;
  estado: string;
  choferId?: string | null;
  vehiculoId?: string | null;
  createdAt?: string;
}

export interface ViajeDisponibleChofer {
  id: string;
  estado: string;
  prioridad?: string;
  fecha?: string;
  createdAt?: string;
  esArt?: boolean;
  conMascota?: boolean;
  conSillaRuedas?: boolean;
  conBaul?: boolean;
  cantidadPasajeros?: number;
  cantidadVehiculos?: number;
  vehiculoNumero?: number;
  grupoViajeId?: string | null;
  motivoOferta?: 'CERCANIA' | 'TABLA' | 'ENCADENADO' | 'ASIGNADO_DIRECTO' | string;
  asignadoPorRol?: AsignadoPorRol | string | null;
  puestoTabla?: number;
  distanciaOfertaMetros?: number | null;
  etaTotalEncadenadoMin?: number | null;
  esEncadenado?: boolean;
  segundosParaAceptar?: number;
  // Asignación directa de la central (en cola hasta que el chofer acepte o rechace)
  esAsignacionDirecta?: boolean;
  esProgramado?: boolean;
  fechaTexto?: string;
  origen?: string;
  destino?: string;
  observaciones?: string | null;
  clienteNombre?: string | null;
}

/** Viaje asignado por la central: esperando respuesta (PENDIENTE) o programado ya aceptado (ACEPTADO). */
export interface ViajeAsignadoChofer {
  id: string;
  estado: 'PENDIENTE' | 'ACEPTADO' | string;
  fecha: string;
  fechaTexto?: string;
  esProgramado?: boolean;
  origen: string;
  destino: string;
  observaciones?: string | null;
  clienteNombre?: string | null;
  clienteTelefono?: string | null;
  precio?: number | string | null;
  metodoPago?: string | null;
  cantidadPasajeros?: number | null;
  conMascota?: boolean;
  conSillaRuedas?: boolean;
  conBaul?: boolean;
  asignadoPorRol?: string | null;
}

export interface ViajeActualChofer extends Partial<Viaje> {
  id: string;
  origen: string;
  destino: string;
  precio: number;
  precioEstimado?: number | null;
  clienteFoto?: string | null;
  estado: 'PENDIENTE' | 'ACEPTADO' | 'EN_CAMINO' | 'EN_CURSO' | 'COMPLETADO' | 'CANCELADO';
  origenDetallado?: string | null;
  destinoDetallado?: string | null;
  distanciaKm?: number | null;
  distancia?: number | null;
  paradas?: string | any[];
  pagaCon?: number | null;
  enEspera?: boolean;
  inicioEsperaActual?: string | null;
  tiempoEsperaSegundos?: number;
  costoEspera?: number;
  enCaminoAt?: string | null;
  esViajeCalle?: boolean;
  esArt?: boolean;
  conMascota?: boolean;
  conSillaRuedas?: boolean;
  conBaul?: boolean;
  cantidadPasajeros?: number;
  cantidadVehiculos?: number;
  vehiculoNumero?: number;
  asignadoPorRol?: AsignadoPorRol | string | null;
  avisoLlegandoEnviado?: boolean;
  deudasPendientesPasajero?: any[];
  cliente?: {
    id?: string;
    nombre: string;
    apellido?: string;
    telefono?: string;
    fotoUrl?: string | null;
  } | null;
}

export interface ChoferMiEstadoResponse {
  chofer: Chofer & {
    enPausa?: boolean;
    motivoPausa?: string | null;
    pausaInicio?: string | null;
    puestoEnTabla?: number | null;
    totalEnTabla?: number;
    enParadaVirtual?: boolean;
    aceptaMascotas?: boolean;
    aceptaSillaRuedas?: boolean;
    aceptaBaul?: boolean;
  };
  documentacion?: ResumenDocumentacion;
  viajeActual: ViajeActualChofer | null;
  viajeEnColaEncadenado?: any | null;
  viajesDisponibles: ViajeDisponibleChofer[];
  viajesAsignados?: ViajeAsignadoChofer[];
  viajeEnColaTabla?: {
    viajeId: string;
    puestoOfertado: number;
    choferOfertadoNombre: string;
    segundosRestantes: number;
  } | null;
  viajesProgramados?: any[];
  reservasPropias?: ReservaPropiaItem[];
  turnoActivo?: any | null;
  enPausa?: boolean;
  motivoPausa?: string | null;
  pausaInicio?: string | null;
  puestoEnTabla?: number | null;
  totalEnTabla?: number;
}

export interface ChoferSosPayload {
  viajeId?: string;
  lat?: number;
  lon?: number;
  mensaje?: string;
  /** Alerta disparada sin que el chofer vea nada (botón de pánico oculto). */
  silenciosa?: boolean;
}

export interface ChoferCalcularPrecioPayload {
  origen: string;
  destino: string;
  latitudOrigen?: number;
  longitudOrigen?: number;
  latitudDestino?: number;
  longitudDestino?: number;
  conRetorno?: boolean;
}

export interface ChoferCalcularPrecioResponse {
  precioEstimado: number;
  distancia: number;
  distanciaViaje?: number;
  tiempoEstimado: number;
}

export interface PedidoPropioPayload {
  origen: string;
  destino?: string;
  origenDetallado?: string;
  destinoDetallado?: string;
  clienteNombre?: string;
  clienteTelefono?: string;
  metodoPago?: 'EFECTIVO' | 'TRANSFERENCIA';
  precio?: number;
  observaciones?: string;
  yaAbordo?: boolean;
  /** Viaje que la central le pasó por teléfono (ej. corte de luz): es de la remisería, no propio. */
  deLaCentral?: boolean;
  conRetorno?: boolean;
}

export interface ReservaPropiaPayload {
  deLaCentral?: boolean;
  origen: string;
  destino: string;
  fechaInicio: string;
  horaInicio: string;
  clienteNombre?: string;
  clienteTelefono?: string;
  observaciones?: string;
  origenDetallado?: string;
  destinoDetallado?: string;
  precioEstimado?: number | null;
  conRetorno?: boolean;
}
