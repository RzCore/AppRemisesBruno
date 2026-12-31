'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { useAuth } from '@/contexts/AuthContext';
import { useChofer } from '@/contexts/ChoferContext';
import { toast } from 'react-hot-toast';
import {
  buildGoogleMapsRouteWithStopUrl,
  buildGoogleMapsUrl,
  isSharedLocationText,
  openExternalNavigationUrl,
  resolveNavigationTarget,
} from '@/lib/mapsLinkUtils';
import {
  MapPin,
  Navigation,
  Car,
  AlertTriangle,
  AlertCircle,
  CheckCircle,
  User,
  Phone,
  Clock,
  X,
  Banknote,
  CreditCard,
  Check,
  Coffee,
  Play,
  Plus,
  Compass,
  Star,
  ShieldAlert,
  WifiOff,
  FileText,
  RotateCcw,
  ListOrdered,
  ChevronDown,
  ChevronUp,
  Key,
  Delete,
  Bell,
  Calendar,
  Power,
  Trash2,
  Pause,
  Building2,
  Shield,
  Flame,
  Link2,
  Radio,
  Wrench,
  MessageCircle,
  Crosshair,
  DollarSign,
  Pencil,
} from 'lucide-react';
import { ReservaPropiaItem } from '@/types/chofer';
import { useRadaresChofer } from '@/hooks/useRadaresChofer';
import { choferService, coordinadorDashboardService, artEmpresaService } from '@/lib/api';
import { choferExtraService } from '@/lib/choferApi';
import { subscribeToPushNotifications } from '@/lib/pushNotifications';
import { isNativeApp } from '@/lib/nativePush';
import { anunciarRecorridoViajeAceptado } from '@/lib/choferVoz';
import { buildWhatsAppUrl, verificarSaludDispositivoChofer } from '@/lib/choferPermisos';
import ChoferPedidoPropioModal from '@/components/chofer/ChoferPedidoPropioModal';
import ChoferViajesAsignados from '@/components/chofer/ChoferViajesAsignados';
import ChoferCobrosEntreChoferes from '@/components/chofer/ChoferCobrosEntreChoferes';

const ChoferRouteMap = dynamic(() => import('@/components/ChoferRouteMap'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-36 sm:h-48 bg-slate-100 rounded-xl border border-gray-200 flex flex-col items-center justify-center text-xs text-gray-500 animate-pulse">
      Cargando mapa de navegación en tiempo real...
    </div>
  ),
});

export default function ChoferApp() {
  const { user } = useAuth();
  const {
    choferData,
    isActive,
    setIsActiveState,
    estadoInicializado,
    isOffline,
    viajeActual,
    setViajeActualState: setViajeActual,
    alertaViaje,
    setAlertaViaje,
    viajesProgramados,
    setViajesProgramados,
    reservasPropias,
    alertaViajeArtProgramado,
    setAlertaViajeArtProgramado,
    alertaRecordatorioSalidaArt,
    setAlertaRecordatorioSalidaArt,
    documentacionResumen,
    kmConPasajero,
    kmTotalConectado,
    enPausa,
    setEnPausa,
    motivoPausa,
    setMotivoPausa,
    setRechazosConsecutivos,
    paradaVirtualEstado,
    setParadaVirtualEstado,
    viajeEnColaTabla,
    viajeEnColaEncadenado,
    setViajeEnColaEncadenado,
    avisoLlegandoEnviado,
    setAvisoLlegandoEnviado,
    alertaEsperaMovimiento,
    latestCoords,
    actionLoading,
    setActionLoading,
    actionLoadingRef,
    acceptedAtRef,
    previousViajeIdRef,
    choferIdRef,
    lastCoordsRef,
    pendingDeltaRef,
    tripDistanceRef,
    tripDistanceInterruptedRef,
    viajeActualRef,
    recordatoriosSalidaNotificadosRef,
    pushStatus,
    isPushSubscribed,
    subscribingPush,
    handleActivarNotificaciones,
    sincronizarEstado,
    emitirUbicacionGps,
    iniciarViajeArt,
  } = useChofer();

  const {
    habilitado: radaresHabilitados,
    radarCercano,
  } = useRadaresChofer(latestCoords);

  const [viajesArtExpandidos, setViajesArtExpandidos] = useState(false);
  const [modalDetalleArt, setModalDetalleArt] = useState<any | null>(null);

  const aceptarViajeArt = async (viajeArt: any) => {
    const viajeId = viajeArt?.id || viajeArt?.viajeId;
    if (!viajeId || actionLoading) return;
    setActionLoading(true);
    try {
      const res = await choferService.aceptarViaje(viajeId);
      if (res?.success) {
        setViajesProgramados((prev) =>
          prev.map((v) => (v.id === viajeId ? { ...v, estado: 'ACEPTADO' } : v))
        );
        setAlertaViajeArtProgramado(null);
        toast.success('Viaje ART aceptado y guardado en tu cola de espera.');
        void anunciarRecorridoViajeAceptado(res.data || viajeArt, 'art');
        await sincronizarEstado(isActive);
      } else {
        toast.error(res?.message || 'No se pudo aceptar el viaje ART.');
      }
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Error al aceptar el viaje ART.');
    } finally {
      setActionLoading(false);
    }
  };

  const rechazarViajeArt = async (viajeArt: any) => {
    const viajeId = viajeArt?.id || viajeArt?.viajeId;
    if (!viajeId || actionLoading) return;
    setActionLoading(true);
    try {
      const res = await choferService.rechazarViaje(viajeId);
      if (res?.success) {
        setViajesProgramados((prev) => prev.filter((v) => v.id !== viajeId));
        setAlertaViajeArtProgramado(null);
        toast('Viaje ART rechazado. Le avisamos al dueño/central para que lo reasigne.', { icon: 'ℹ️' });
        await sincronizarEstado(isActive);
      } else {
        toast.error(res?.message || 'No se pudo rechazar el viaje ART.');
      }
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Error al rechazar el viaje ART.');
    } finally {
      setActionLoading(false);
    }
  };
  const [viajeExpandido, setViajeExpandido] = useState(false);
  const [navbarSlot, setNavbarSlot] = useState<HTMLElement | null>(null);
  const [alertasDocExpandidas, setAlertasDocExpandidas] = useState(false);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!statusMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [statusMenuOpen]);

  // Modal de Pedidos Propios / Reservas Propias
  const [modalPedidoPropioOpen, setModalPedidoPropioOpen] = useState(false);
  const [pedidoPropioInitialMode, setPedidoPropioInitialMode] = useState<'INMEDIATO' | 'RESERVA'>('INMEDIATO');
  const [editingReservaPropia, setEditingReservaPropia] = useState<ReservaPropiaItem | null>(null);
  const [reservaPropiaActionId, setReservaPropiaActionId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      setNavbarSlot(document.getElementById('chofer-navbar-status'));
    }
  }, []);

  useEffect(() => {
    setViajeExpandido(false);
  }, [viajeActual?.id, viajeActual?.estado]);

  // Pausa temporal de turno (Almuerzo / Baño / Combustible)
  const [isPausaModalOpen, setIsPausaModalOpen] = useState(false);
  const [pausandoTurno, setPausandoTurno] = useState(false);
  const [modalAveriaOpen, setModalAveriaOpen] = useState(false);
  const [averiaMotivo, setAveriaMotivo] = useState('Pinchadura');
  const [enviandoAveria, setEnviandoAveria] = useState(false);

  // Modal y selección de método de pago al finalizar viaje
  const [modalFinalizarViaje, setModalFinalizarViaje] = useState(false);
  const [metodoPagoSeleccionado, setMetodoPagoSeleccionado] = useState<'EFECTIVO' | 'TRANSFERENCIA' | 'CUENTA_CORRIENTE'>('EFECTIVO');
  const [destinoTransferenciaSeleccionado, setDestinoTransferenciaSeleccionado] = useState<'CUENTA_PROPIA' | 'CUENTA_AGENCIA' | null>(null);
  const [montoFinalACobrar, setMontoFinalACobrar] = useState<number | null>(null);
  const [peajesInputChofer, setPeajesInputChofer] = useState('');
  const [observacionesPeajeChofer, setObservacionesPeajeChofer] = useState('');
  const [mostrarPeajesManual, setMostrarPeajesManual] = useState(false);

  // Viaje impago: el pasajero se fue sin pagar (se escapó / se bajó a buscar la plata y no volvió)
  const [modalImpagoOpen, setModalImpagoOpen] = useState(false);
  const [impagoMotivo, setImpagoMotivo] = useState<'SE_ESCAPO' | 'NO_VOLVIO' | 'OTRO' | null>(null);
  const [impagoObservaciones, setImpagoObservaciones] = useState('');

  // Gastos de cierre de turno — GNC seleccionado por defecto
  const [cierreCombustibleMonto, setCierreCombustibleMonto] = useState<string>('');
  const [cierreCombustibleSubtipo, setCierreCombustibleSubtipo] = useState<'NAFTA_GASOIL' | 'GNC'>('GNC');
  const [cierreOtrosGastosMonto, setCierreOtrosGastosMonto] = useState<string>('');
  const [cierreOtrosGastosDesc, setCierreOtrosGastosDesc] = useState<string>('');

  // Modal para agregar parada intermedia solicitada por el cliente
  const [isAddStopModalOpenChofer, setIsAddStopModalOpenChofer] = useState(false);
  const [nuevaParadaDireccionChofer, setNuevaParadaDireccionChofer] = useState('');
  const [isNuevaParadaSelectedChofer, setIsNuevaParadaSelectedChofer] = useState(false);
  const [nuevaParadaSuggestionsChofer, setNuevaParadaSuggestionsChofer] = useState<any[]>([]);
  const [nuevaParadaCoordsChofer, setNuevaParadaCoordsChofer] = useState<{ lat: number; lon: number } | null>(null);
  const [isSearchingParadaChofer, setIsSearchingParadaChofer] = useState(false);
  const [isAddingStopChofer, setIsAddingStopChofer] = useState(false);

  // Modal de validación de código PIN de 4 dígitos (estilo Uber)
  const [isModalPinOpen, setIsModalPinOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [validatingPin, setValidatingPin] = useState(false);
  const [pinError, setPinError] = useState('');
  const [segundosGraciaRestantes, setSegundosGraciaRestantes] = useState<number>(0);
  const autoOpenedPinTripIdRef = useRef<string | null>(null);
  const localEnCaminoAtRef = useRef<{ tripId: string; ts: number } | null>(null);

  // Helpers para fechas y horarios de viajes de ART programados en cola de espera
  const getLocalDateOnly = (dateInput: any): string => {
    if (!dateInput) return '';
    try {
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) return String(dateInput).split('T')[0];
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    } catch {
      return String(dateInput || '').split('T')[0];
    }
  };

  const formatearFechaLegible = (dateInput: any): string => {
    if (!dateInput) return 'Fecha a convenir';
    try {
      let d: Date;
      if (typeof dateInput === 'string' && dateInput.match(/^\d{4}-\d{2}-\d{2}$/)) {
        const [y, m, day] = dateInput.split('-').map(Number);
        d = new Date(y, m - 1, day, 12, 0, 0);
      } else {
        d = new Date(dateInput);
      }
      if (isNaN(d.getTime())) return String(dateInput);
      return d.toLocaleDateString('es-AR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long'
      });
    } catch {
      return String(dateInput);
    }
  };

  const obtenerEtiquetaFechaRelativa = (dateInput: any): { texto: string; color: string; dias: number } => {
    if (!dateInput) return { texto: 'Fecha a convenir', color: 'bg-slate-700 text-slate-200', dias: 0 };
    const dStr = getLocalDateOnly(dateInput);
    const hoyStr = getLocalDateOnly(new Date());

    if (!dStr) return { texto: 'Fecha a convenir', color: 'bg-slate-700 text-slate-200', dias: 0 };

    const [y1, m1, d1] = dStr.split('-').map(Number);
    const [y0, m0, d0] = hoyStr.split('-').map(Number);
    const fecha1 = new Date(y1, m1 - 1, d1).getTime();
    const fecha0 = new Date(y0, m0 - 1, d0).getTime();
    const diffDias = Math.round((fecha1 - fecha0) / (1000 * 60 * 60 * 24));

    if (diffDias === 0) {
      return { texto: 'HOY', color: 'bg-emerald-500 text-slate-950 font-black', dias: 0 };
    } else if (diffDias === 1) {
      return { texto: 'MAÑANA', color: 'bg-blue-500 text-white font-black', dias: 1 };
    } else if (diffDias > 1) {
      return { texto: `En ${diffDias} días`, color: 'bg-purple-600 text-white font-bold', dias: diffDias };
    } else {
      return { texto: `Hace ${Math.abs(diffDias)} días`, color: 'bg-slate-600 text-slate-300 font-semibold', dias: diffDias };
    }
  };

  const esHoraDeSalirViaje = (viaje: any): boolean => {
    if (!viaje) return false;
    const dStr = getLocalDateOnly(viaje.fecha);
    const hoyStr = getLocalDateOnly(new Date());
    if (dStr !== hoyStr) return false;

    const horaSalida = viaje.horaSalidaChofer || '08:00';
    const [h, m] = horaSalida.split(':').map(Number);
    const ahora = new Date();
    const minutosSalida = (h || 0) * 60 + (m || 0);
    const minutosAhora = ahora.getHours() * 60 + ahora.getMinutes();

    // Si ya es la hora o faltan 10 minutos para la salida acordada
    return minutosAhora >= minutosSalida - 10;
  };

  // Disparar alerta visual y sonora cuando llega la hora de salida de un viaje ART
  const dispararAlertaSalidaArt = useCallback((viaje: any) => {
    if (!viaje) return;

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification('⏰ ¡HORA DE SALIR! - Traslado ART', {
          body: `Salida acordada (${viaje.horaSalidaChofer || ''} hs). Pasajero: ${viaje.clienteNombre || 'Paciente'} hacia ${viaje.origen || ''}.`,
          icon: '/favicon.ico',
          tag: `art-salida-${viaje.id}`
        });
      } catch {}
    }

    setAlertaRecordatorioSalidaArt(viaje);

    toast(
      `⏰ ¡HORA DE SALIR! (Traslado ART)\n🚗 Salida: ${viaje.horaSalidaChofer || ''} hs | 🏥 Turno: ${viaje.horaTurno || ''} hs\nPasajero: ${viaje.clienteNombre || ''}`,
      {
        duration: 9000,
        icon: '⏰',
        style: { background: '#78350f', color: '#fef3c7', fontWeight: 'bold', border: '2px solid #f59e0b' }
      }
    );
  }, [setAlertaRecordatorioSalidaArt]);

  // Chequeo periódico cada 15 segundos para alertar al chofer en cuanto llega la hora de salida
  useEffect(() => {
    if (!viajesProgramados || viajesProgramados.length === 0) return;

    const verificarHorariosSalida = () => {
      const ahora = new Date();
      const hoyStr = getLocalDateOnly(ahora);
      const minutosAhora = ahora.getHours() * 60 + ahora.getMinutes();

      for (const v of viajesProgramados) {
        if (v.estado && v.estado !== 'ACEPTADO') continue;

        const dStr = getLocalDateOnly(v.fecha);
        if (dStr !== hoyStr) continue;

        const horaSalida = v.horaSalidaChofer || '08:00';
        const [h, m] = horaSalida.split(':').map(Number);
        if (isNaN(h) || isNaN(m)) continue;

        const minutosSalida = h * 60 + m;

        if (minutosAhora >= minutosSalida && minutosAhora <= minutosSalida + 45) {
          const ultimoAviso = recordatoriosSalidaNotificadosRef.current[v.id] || 0;
          const ahoraMs = Date.now();

          if (ahoraMs >= ultimoAviso) {
            recordatoriosSalidaNotificadosRef.current[v.id] = ahoraMs + 5 * 60 * 1000;
            dispararAlertaSalidaArt(v);
          }
        }
      }
    };

    verificarHorariosSalida();
    const interval = setInterval(verificarHorariosSalida, 15000);
    return () => clearInterval(interval);
  }, [viajesProgramados, dispararAlertaSalidaArt, recordatoriosSalidaNotificadosRef]);

  // 1. Lanzador Directo a GPS Externo (Google Maps / Waze)
  const abrirNavegadorExterno = (app: 'google' | 'waze', tipoObjetivo?: 'origen' | 'destino') => {
    if (!viajeActual) return;
    const yendoABuscar = viajeActual.estado === 'ACEPTADO' || viajeActual.estado === 'EN_CAMINO';
    const esMandadoRetiroDinero =
      viajeActual.tipoServicio === 'MANDADO' &&
      viajeActual.mandadoPagoCompra === 'RETIRAR_EFECTIVO';

    if (app === 'google') {
      if (!tipoObjetivo && yendoABuscar) {
        if (esMandadoRetiroDinero) {
          openExternalNavigationUrl(
            buildGoogleMapsUrl(viajeActual.destino, viajeActual.destinoDetallado, 'dir'),
            isNativeApp()
          );
          return;
        }
        const urlCompleta = buildGoogleMapsRouteWithStopUrl(
          viajeActual.origen,
          viajeActual.origenDetallado,
          viajeActual.destino,
          viajeActual.destinoDetallado
        );
        openExternalNavigationUrl(urlCompleta, isNativeApp());
        return;
      }
      const esOrigen = tipoObjetivo ? tipoObjetivo === 'origen' : esMandadoRetiroDinero ? !yendoABuscar : yendoABuscar;
      const dir = esOrigen ? viajeActual.origen : viajeActual.destino;
      const det = esOrigen ? viajeActual.origenDetallado : viajeActual.destinoDetallado;
      openExternalNavigationUrl(buildGoogleMapsUrl(dir, det, 'dir'), isNativeApp());
      return;
    }

    const esBuscarPasajero = tipoObjetivo ? tipoObjetivo === 'origen' : esMandadoRetiroDinero ? !yendoABuscar : yendoABuscar;
    const direccionObjetivo = esBuscarPasajero ? viajeActual.origen : viajeActual.destino;
    const detalleObjetivo = esBuscarPasajero ? viajeActual.origenDetallado : viajeActual.destinoDetallado;
    const destinoParam = resolveNavigationTarget(direccionObjetivo, detalleObjetivo);
    openExternalNavigationUrl(
      `https://waze.com/ul?q=${encodeURIComponent(destinoParam)}&navigate=yes`,
      isNativeApp()
    );
  };

  // 4. Arqueo y Cierre de Turno del Chofer
  const [modalArqueoCierreOpen, setModalArqueoCierreOpen] = useState(false);
  const [arqueoData, setArqueoData] = useState<any>(null);
  const [cargandoArqueo, setCargandoArqueo] = useState(false);
  const [cierrePaso, setCierrePaso] = useState<1 | 2 | 3>(1);
  const [cierreViajesExpandidos, setCierreViajesExpandidos] = useState(false);

  // 5. Calificación del Pasajero por parte del Chofer
  const [modalCalificarPasajeroOpen, setModalCalificarPasajeroOpen] = useState(false);
  const [viajeParaCalificar, setViajeParaCalificar] = useState<any>(null);
  const [califEstrellas, setCalifEstrellas] = useState(5);
  const [califTags, setCalifTags] = useState<string[]>([]);
  const [califComentario, setCalifComentario] = useState('');
  const [califConflictivo, setCalifConflictivo] = useState(false);
  const [enviandoCalif, setEnviandoCalif] = useState(false);

  const TAGS_CALIFICACION_PASAJERO = [
    'Puntual',
    'Amable y respetuoso',
    'Esperó en la puerta',
    'Dejó propina',
    'Demoró en salir',
    'Pasajero conflictivo',
    'Vehículo sucio / Fumó',
  ];

  const TAGS_CALIFICACION_ENVIO = [
    'Paquete bien embalado',
    'Pago al retirar OK',
    'Recibieron rápido',
    'Buena comunicación',
    'Dejó propina',
    'No atendían en destino',
    'Demoró en entregar',
    'Cliente conflictivo',
  ];

  const TAGS_CALIFICACION_MANDADO = [
    'Indicaciones claras',
    'Dinero / pago OK',
    'Atendió rápido al llegar',
    'Buena comunicación',
    'Dejó propina',
    'Faltaba stock / cambió pedido',
    'Demoró en recibir',
    'Cliente conflictivo',
  ];

  const handleToggleTagCalif = (tag: string) => {
    setCalifTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
    if (tag === 'Pasajero conflictivo' || tag === 'Cliente conflictivo') {
      setCalifConflictivo(!califTags.includes(tag));
    }
  };

  const handleEnviarCalificacionPasajero = async () => {
    if (!viajeParaCalificar?.id) {
      setModalCalificarPasajeroOpen(false);
      return;
    }
    setEnviandoCalif(true);
    try {
      if (!String(viajeParaCalificar.id).startsWith('viaje-test')) {
        await choferService.calificarPasajero(viajeParaCalificar.id, {
          estrellas: califEstrellas,
          tags: califTags,
          comentario: califComentario.trim() || undefined,
          pasajeroConflictivo: califConflictivo,
        });
      }
      toast.success('¡Calificación del pasajero registrada!');
      setModalCalificarPasajeroOpen(false);
      setViajeParaCalificar(null);
      setCalifEstrellas(5);
      setCalifTags([]);
      setCalifComentario('');
      setCalifConflictivo(false);
    } catch {
      toast.error('Error al guardar la calificación');
      setModalCalificarPasajeroOpen(false);
    } finally {
      setEnviandoCalif(false);
    }
  };

  // 7. Viaje Espontáneo de Calle / Encadenado con Taxímetro Digital
  const [ultimoDestinoCompletado, setUltimoDestinoCompletado] = useState<string | null>(null);
  const [modalViajeCalleOpen, setModalViajeCalleOpen] = useState(false);
  const [viajeCalleOrigen, setViajeCalleOrigen] = useState('');
  const [viajeCalleOrigenCoords, setViajeCalleOrigenCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [viajeCalleOrigenSelected, setViajeCalleOrigenSelected] = useState(false);
  const [viajeCalleOrigenSuggestions, setViajeCalleOrigenSuggestions] = useState<any[]>([]);
  const [searchingViajeCalleOrigen, setSearchingViajeCalleOrigen] = useState(false);
  const [capturingGpsViajeCalle, setCapturingGpsViajeCalle] = useState(false);

  const [viajeCalleDestino, setViajeCalleDestino] = useState('');
  const [viajeCalleDestinoCoords, setViajeCalleDestinoCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [viajeCalleDestinoSelected, setViajeCalleDestinoSelected] = useState(false);
  const [viajeCalleDestinoSuggestions, setViajeCalleDestinoSuggestions] = useState<any[]>([]);
  const [searchingViajeCalleDestino, setSearchingViajeCalleDestino] = useState(false);

  const [viajeCallePrecioEstimado, setViajeCallePrecioEstimado] = useState<number | null>(null);
  const [viajeCalleCotizacionInfo, setViajeCalleCotizacionInfo] = useState<{
    distancia?: number;
    tiempoEstimado?: number;
  } | null>(null);
  const [cotizandoViajeCalle, setCotizandoViajeCalle] = useState(false);

  const [viajeCalleClienteNombre, setViajeCalleClienteNombre] = useState('Pasajero de Calle');
  const [viajeCallePinPasajero, setViajeCallePinPasajero] = useState('');
  const [viajeCalleModoApp, setViajeCalleModoApp] = useState(false);
  const [viajeCalleConRetorno, setViajeCalleConRetorno] = useState(false);
  const [creandoViajeCalle, setCreandoViajeCalle] = useState(false);

  const capturarUbicacionViajeCalle = useCallback((mostrarToast = false) => {
    const aplicarCoords = async (lat: number, lon: number) => {
      const placeholderGps = `Ubicación actual del auto (${lat.toFixed(5)}, ${lon.toFixed(5)})`;
      setViajeCalleOrigen(placeholderGps);
      setViajeCalleOrigenCoords({ lat, lon });
      setViajeCalleOrigenSelected(true);
      setViajeCalleOrigenSuggestions([]);
      if (mostrarToast) toast.success('Ubicación actual del auto cargada como origen');

      const direccionLegible = await coordinadorDashboardService.reverseGeocode(lat, lon);
      if (direccionLegible) {
        setViajeCalleOrigen((prev) => (prev === placeholderGps ? direccionLegible : prev));
      }
    };

    if (lastCoordsRef.current) {
      aplicarCoords(lastCoordsRef.current[0], lastCoordsRef.current[1]);
      return;
    }
    if (latestCoords) {
      aplicarCoords(latestCoords.lat, latestCoords.lon);
      return;
    }
    if (typeof window !== 'undefined' && 'geolocation' in navigator) {
      setCapturingGpsViajeCalle(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setCapturingGpsViajeCalle(false);
          aplicarCoords(pos.coords.latitude, pos.coords.longitude);
        },
        () => {
          setCapturingGpsViajeCalle(false);
          if (mostrarToast) toast.error('No se pudo obtener la ubicación GPS actual');
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    } else if (mostrarToast) {
      toast.error('GPS no disponible en este dispositivo');
    }
  }, [lastCoordsRef, latestCoords]);

  // Al abrir el modal de Viaje de Calle, tomar automáticamente la ubicación actual del auto como origen
  useEffect(() => {
    if (modalViajeCalleOpen) {
      capturarUbicacionViajeCalle(false);
    }
  }, [modalViajeCalleOpen, capturarUbicacionViajeCalle]);

  // Autocompletado de Origen en Viaje de Calle
  useEffect(() => {
    if (!modalViajeCalleOpen || viajeCalleOrigenSelected || !viajeCalleOrigen || viajeCalleOrigen.trim().length < 3) {
      setViajeCalleOrigenSuggestions([]);
      setSearchingViajeCalleOrigen(false);
      return;
    }
    setSearchingViajeCalleOrigen(true);
    const timer = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.geocode(viajeCalleOrigen.trim());
        if (res.success && Array.isArray(res.data)) {
          setViajeCalleOrigenSuggestions(res.data);
        } else {
          setViajeCalleOrigenSuggestions([]);
        }
      } catch {
        setViajeCalleOrigenSuggestions([]);
      } finally {
        setSearchingViajeCalleOrigen(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [viajeCalleOrigen, viajeCalleOrigenSelected, modalViajeCalleOpen]);

  // Autocompletado de Destino en Viaje de Calle
  useEffect(() => {
    if (!modalViajeCalleOpen || viajeCalleDestinoSelected || !viajeCalleDestino || viajeCalleDestino.trim().length < 3) {
      setViajeCalleDestinoSuggestions([]);
      setSearchingViajeCalleDestino(false);
      return;
    }
    setSearchingViajeCalleDestino(true);
    const timer = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.geocode(viajeCalleDestino.trim());
        if (res.success && Array.isArray(res.data)) {
          setViajeCalleDestinoSuggestions(res.data);
        } else {
          setViajeCalleDestinoSuggestions([]);
        }
      } catch {
        setViajeCalleDestinoSuggestions([]);
      } finally {
        setSearchingViajeCalleDestino(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [viajeCalleDestino, viajeCalleDestinoSelected, modalViajeCalleOpen]);

  // Auto-cotizar importe estimado cuando hay origen y destino válido en Viaje de Calle
  useEffect(() => {
    if (!modalViajeCalleOpen) return;
    const oTrim = viajeCalleOrigen.trim();
    const dTrim = viajeCalleDestino.trim();
    if (!dTrim || dTrim.length < 3 || !oTrim || oTrim.length < 3) {
      setViajeCallePrecioEstimado(null);
      setViajeCalleCotizacionInfo(null);
      return;
    }
    const tieneCoords = Boolean(viajeCalleOrigenCoords && viajeCalleDestinoCoords);
    if (!tieneCoords && !viajeCalleDestinoSelected && dTrim.length < 5) {
      return;
    }

    const timer = setTimeout(async () => {
      setCotizandoViajeCalle(true);
      try {
        const res = await choferExtraService.calcularPrecioPedidoPropio({
          origen: oTrim,
          destino: dTrim,
          latitudOrigen: viajeCalleOrigenCoords?.lat,
          longitudOrigen: viajeCalleOrigenCoords?.lon,
          latitudDestino: viajeCalleDestinoCoords?.lat,
          longitudDestino: viajeCalleDestinoCoords?.lon,
          conRetorno: viajeCalleConRetorno,
        });
        if (res.success && res.data && Number(res.data.precioEstimado) > 0) {
          setViajeCallePrecioEstimado(Math.round(Number(res.data.precioEstimado) / 100) * 100);
          setViajeCalleCotizacionInfo({
            distancia: res.data.distanciaViaje ?? res.data.distancia,
            tiempoEstimado: res.data.tiempoEstimado,
          });
        }
      } catch {
        // Silencioso: si falla la cotización, el taxímetro igual corre por GPS
      } finally {
        setCotizandoViajeCalle(false);
      }
    }, tieneCoords || viajeCalleDestinoSelected ? 250 : 650);

    return () => clearTimeout(timer);
  }, [
    modalViajeCalleOpen,
    viajeCalleOrigen,
    viajeCalleDestino,
    viajeCalleOrigenSelected,
    viajeCalleDestinoSelected,
    viajeCalleOrigenCoords,
    viajeCalleDestinoCoords,
    viajeCalleConRetorno,
  ]);

  const handleIniciarViajeCalle = async (origenPrefijado?: string) => {
    const origenFinal = origenPrefijado || viajeCalleOrigen.trim() || 'Tomado en la calle / Parada';
    const coordsOrigenActuales = origenPrefijado
      ? lastCoordsRef.current
        ? { lat: lastCoordsRef.current[0], lon: lastCoordsRef.current[1] }
        : latestCoords
      : viajeCalleOrigenCoords;

    setCreandoViajeCalle(true);
    try {
      const res = await choferService.crearViajeCalle({
        origen: origenFinal,
        destino: viajeCalleDestino.trim() || 'Destino a indicar (Taxímetro en vivo)',
        origenDetallado: coordsOrigenActuales
          ? JSON.stringify({ lat: coordsOrigenActuales.lat, lng: coordsOrigenActuales.lon })
          : undefined,
        destinoDetallado:
          !origenPrefijado && viajeCalleDestinoCoords
            ? JSON.stringify({ lat: viajeCalleDestinoCoords.lat, lng: viajeCalleDestinoCoords.lon })
            : undefined,
        clienteNombre: viajeCalleClienteNombre.trim() || 'Pasajero de Calle',
        pinPasajero: viajeCalleModoApp ? viajeCallePinPasajero.trim() : undefined,
        precioInicial:
          !origenPrefijado && viajeCalleDestino.trim() && viajeCallePrecioEstimado
            ? viajeCallePrecioEstimado
            : undefined,
        conRetorno: !origenPrefijado ? viajeCalleConRetorno : false,
      });

      if (res.success && res.data) {
        if (!isActive) {
          setIsActiveState(true);
        }
        acceptedAtRef.current = Date.now();
        previousViajeIdRef.current = res.data.id;
        viajeActualRef.current = res.data;
        tripDistanceRef.current = { con: 0, sin: 0 };
        tripDistanceInterruptedRef.current = false;
        setViajeActual(res.data);
        if (lastCoordsRef.current) {
          emitirUbicacionGps(lastCoordsRef.current[0], lastCoordsRef.current[1], 'en_viaje');
        }
        setModalViajeCalleOpen(false);
        setViajeCalleOrigen('');
        setViajeCalleOrigenCoords(null);
        setViajeCalleOrigenSelected(false);
        setViajeCalleOrigenSuggestions([]);
        setViajeCalleDestino('');
        setViajeCalleDestinoCoords(null);
        setViajeCalleDestinoSelected(false);
        setViajeCalleDestinoSuggestions([]);
        setViajeCallePrecioEstimado(null);
        setViajeCalleCotizacionInfo(null);
        setViajeCalleClienteNombre('Pasajero de Calle');
        setViajeCallePinPasajero('');
        setViajeCalleModoApp(false);
        toast.success('¡Viaje de calle iniciado! Taxímetro digital activo.');
      } else {
        toast.error(res.message || 'Error al iniciar viaje de calle');
      }
    } catch {
      toast.error('Error al comunicarse con el servidor');
    } finally {
      setCreandoViajeCalle(false);
    }
  };

  const handleIniciarReservaPropia = async (reservaId: string) => {
    if (viajeActual) {
      toast.error('Finalizá tu viaje actual antes de iniciar la reserva.');
      return;
    }
    setReservaPropiaActionId(reservaId);
    try {
      const res = await choferExtraService.iniciarReservaPropia(reservaId);
      if (res.success && res.data) {
        if (!isActive) setIsActiveState(true);
        acceptedAtRef.current = Date.now();
        previousViajeIdRef.current = res.data.id;
        viajeActualRef.current = res.data;
        tripDistanceRef.current = { con: 0, sin: 0 };
        setViajeActual(res.data);
        toast.success('¡Reserva propia iniciada!');
        await sincronizarEstado(true);
      } else {
        toast.error(res.message || 'No se pudo iniciar la reserva');
      }
    } finally {
      setReservaPropiaActionId(null);
    }
  };

  const handleCancelarReservaPropia = async (reservaId: string) => {
    if (!window.confirm('¿Querés cancelar esta reserva propia?')) return;
    setReservaPropiaActionId(reservaId);
    try {
      const res = await choferExtraService.cancelarReservaPropia(reservaId);
      if (res.success) {
        toast.success('Reserva propia cancelada');
        await sincronizarEstado();
      } else {
        toast.error(res.message || 'No se pudo cancelar la reserva');
      }
    } finally {
      setReservaPropiaActionId(null);
    }
  };

  // Manejar conexión y desconexión con odómetro
  const confirmarToggleStatus = async (odometro?: number) => {
    const newState = !isActive;
    setActionLoading(true);

    try {
      const odometros = newState
        ? { odometroInicio: odometro }
        : { odometroFin: odometro };

      // Si se desconecta, sincronizar cualquier km remanente antes
      if (!newState && (pendingDeltaRef.current.con > 0 || pendingDeltaRef.current.sin > 0)) {
        await choferService.actualizarKmTurno({
          kmConPasajeroDelta: pendingDeltaRef.current.con,
          kmSinPasajeroDelta: pendingDeltaRef.current.sin,
          choferId: user?.chofer?.id,
        });
        pendingDeltaRef.current = { con: 0, sin: 0 };
      }

      const response = await choferService.updateOnlineStatus(
        newState,
        user?.chofer?.id,
        odometros
      );

      if (!response.success) {
        toast.error(response.message || 'Error al actualizar estado en el servidor');
        return;
      }

      setIsActiveState(newState);

      if (newState) {
        toast.success('Ahora estás Activo. Esperando viajes...');
        await sincronizarEstado(true);

        // Transmitir inmediatamente la coordenada actual por WebSocket
        if (typeof window !== 'undefined' && 'geolocation' in navigator) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const lat = pos.coords.latitude;
              const lon = pos.coords.longitude;
              lastCoordsRef.current = [lat, lon];
              emitirUbicacionGps(lat, lon, 'disponible');
            },
            (err) => console.warn('GPS chofer aviso inicial:', err.message),
            { enableHighAccuracy: false, timeout: 15000 }
          );
        }
      } else {
        setAlertaViaje(null);
        toast.success('Te has desconectado. ¡Buen descanso!');

        // Notificar desconexión al mapa del coordinador
        if (lastCoordsRef.current) {
          emitirUbicacionGps(lastCoordsRef.current[0], lastCoordsRef.current[1], 'fuera_servicio');
        }
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleTogglePausa = async (nuevoEstado: boolean, motivo?: string) => {
    if (viajeActual && nuevoEstado) {
      toast.error('No puedes pausar tu turno mientras tienes un viaje en curso.');
      return;
    }
    setPausandoTurno(true);
    try {
      const res = await choferService.togglePausa(nuevoEstado, motivo, user?.chofer?.id);
      if (res.success && res.data) {
        setEnPausa(Boolean(res.data.enPausa));
        if (res.data.motivoPausa) setMotivoPausa(res.data.motivoPausa);
        setIsPausaModalOpen(false);
        if (nuevoEstado) {
          setAlertaViaje(null);
          toast.success(`Turno en pausa (${motivo || 'Descanso'}). ¡Buen refrigerio!`);
          if (lastCoordsRef.current) {
            emitirUbicacionGps(lastCoordsRef.current[0], lastCoordsRef.current[1], 'en_pausa');
          }
        } else {
          toast.success('¡Turno reanudado! Ya estás disponible para recibir viajes.');
          if (lastCoordsRef.current) {
            emitirUbicacionGps(lastCoordsRef.current[0], lastCoordsRef.current[1], 'disponible');
          }
        }
      } else {
        toast.error(res.message || 'Error al cambiar estado de pausa');
      }
    } catch {
      toast.error('Error de red al cambiar pausa de turno');
    } finally {
      setPausandoTurno(false);
    }
  };

  const handleToggleClick = async () => {
    if (!isActive) {
      // Si el navegador soporta notificaciones y aún no se suscribió, solicitarlo al conectar
      if (
        isNativeApp() ||
        (typeof window !== 'undefined' && 'Notification' in window && Notification.permission !== 'denied')
      ) {
        subscribeToPushNotifications().catch(() => {});
      }
      verificarSaludDispositivoChofer()
        .then((salud) => {
          if (salud.advertencias.length > 0) {
            toast.error(salud.advertencias.join(' · '), { duration: 6000, id: 'salud-dispositivo' });
          }
        })
        .catch(() => {});
      await confirmarToggleStatus(undefined);
    } else {
      if (viajeActual) {
        toast.error('No puedes desconectarte mientras tienes un viaje en curso.');
        return;
      }
      setCierreCombustibleMonto('');
      setCierreCombustibleSubtipo('GNC');
      setCierreOtrosGastosMonto('');
      setCierreOtrosGastosDesc('');
      setCierrePaso(1);
      setCierreViajesExpandidos(false);
      setModalArqueoCierreOpen(true);
      setCargandoArqueo(true);
      try {
        const res = await choferService.getResumenCierreTurno({ choferId: user?.chofer?.id });
        if (res.success && res.data) {
          setArqueoData(res.data);
        }
      } catch (e) {
        console.warn('Error cargando arqueo:', e);
      } finally {
        setCargandoArqueo(false);
      }
    }
  };

  const avisarEstoyLlegando = async () => {
    if (!viajeActual || actionLoading) return;
    if (String(viajeActual.id).startsWith('viaje-test')) {
      setAvisoLlegandoEnviado(true);
      toast.success('Avisamos al cliente que estás llegando a su domicilio');
      return;
    }

    setActionLoading(true);
    try {
      const res = await choferService.avisarLlegando(viajeActual.id);
      if (res.success) {
        setAvisoLlegandoEnviado(true);
        toast.success('Avisamos al cliente que estás llegando a su domicilio');
      } else {
        toast.error(res.message || 'Error al enviar aviso de llegada');
      }
    } catch {
      toast.error('Error al enviar aviso');
    } finally {
      setActionLoading(false);
    }
  };

  const avisarLlegadaEnPuerta = async () => {
    if (!viajeActual || actionLoading) return;
    if (String(viajeActual.id).startsWith('viaje-test')) {
      const nowIso = new Date().toISOString();
      localEnCaminoAtRef.current = { tripId: viajeActual.id, ts: Date.now() };
      setViajeActual({ ...viajeActual, estado: 'EN_CAMINO', enCaminoAt: nowIso });
      toast.success('Avisamos al cliente que estás esperando afuera');
      return;
    }

    setActionLoading(true);
    actionLoadingRef.current = true;
    try {
      const res = await choferService.actualizarEstadoViaje(viajeActual.id, 'EN_CAMINO');
      if (res.success && res.data) {
        acceptedAtRef.current = Date.now();
        previousViajeIdRef.current = res.data.id;
        localEnCaminoAtRef.current = {
          tripId: res.data.id,
          ts: res.data.enCaminoAt ? new Date(res.data.enCaminoAt).getTime() : Date.now(),
        };
        viajeActualRef.current = res.data;
        setViajeActual(res.data);
        toast.success('Avisamos al cliente que estás esperando afuera en la puerta');
      } else {
        toast.error(res.message || 'Error al actualizar el estado del viaje');
      }
    } finally {
      setActionLoading(false);
      actionLoadingRef.current = false;
    }
  };

  const iniciarViaje = async () => {
    if (!viajeActual || actionLoading) return;
    if (String(viajeActual.id).startsWith('viaje-test')) {
      setViajeActual({ ...viajeActual, estado: 'EN_CURSO' });
      toast.success('Pasajero a bordo. Viaje iniciado.');
      return;
    }

    setActionLoading(true);
    actionLoadingRef.current = true;
    try {
      const res = await choferService.actualizarEstadoViaje(viajeActual.id, 'EN_CURSO');
      if (res.success && res.data) {
        acceptedAtRef.current = Date.now();
        previousViajeIdRef.current = res.data.id;
        viajeActualRef.current = res.data;
        setViajeActual(res.data);
        toast.success('Pasajero a bordo. Viaje en curso hacia el destino');
      } else {
        toast.error(res.message || 'Error al iniciar el viaje');
      }
    } finally {
      setActionLoading(false);
      actionLoadingRef.current = false;
    }
  };

  // Manejo de PIN de 4 dígitos (estilo Uber)
  const handlePinDigit = (digit: string) => {
    if (validatingPin) return;
    setPinInput((prev) => {
      if (prev.length >= 4) return prev;
      const nuevoPin = prev + digit;
      setPinError('');
      if (nuevoPin.length === 4) {
        setTimeout(() => {
          confirmarPinViaje(nuevoPin);
        }, 30);
      }
      return nuevoPin;
    });
  };

  const handlePinDelete = () => {
    if (validatingPin) return;
    setPinInput((prev) => prev.slice(0, -1));
    setPinError('');
  };

  const confirmarPinViaje = async (codigoAValidar?: string) => {
    const pin = (codigoAValidar || pinInput).trim();
    if (pin.length !== 4 || !viajeActual || validatingPin) return;

    setValidatingPin(true);
    actionLoadingRef.current = true;
    setPinError('');
    try {
      const res = await choferService.actualizarEstadoViaje(viajeActual.id, 'EN_CURSO', {
        pin: pin
      });

      if (res.success && res.data) {
        acceptedAtRef.current = Date.now();
        previousViajeIdRef.current = res.data.id;
        viajeActualRef.current = res.data;
        setViajeActual(res.data);
        setIsModalPinOpen(false);
        setPinInput('');
        toast.success('¡Código verificado! Pasajero a bordo. Viaje en curso.', { icon: '🚕', duration: 4000 });
      } else {
        setPinError(res.message || 'Código incorrecto. Pedile al pasajero que te dicte los 4 números.');
        toast.error(res.message || 'Código incorrecto', { icon: '❌' });
      }
    } catch (err: any) {
      setPinError('Error de conexión al validar código');
      toast.error('Error al validar código');
    } finally {
      setValidatingPin(false);
      actionLoadingRef.current = false;
    }
  };

  const abrirModalFinalizar = () => {
    if (!viajeActual || actionLoading) return;
    setMetodoPagoSeleccionado('EFECTIVO');

    // Calcular recálculo por distancia real recorrida por GPS (tanto si se cortó antes como si hubo desvío)
    const distGps = tripDistanceRef.current.con;
    const distEstimada = Number(viajeActual.distanciaKm || viajeActual.distancia || viajeActual.distanciaKmConPasajero || 0);
    const valorKm = viajeActual?.remiseria?.valorKm || 1300;
    const valorKmRuta = viajeActual?.remiseria?.valorKmRuta || Math.round(valorKm * 0.75);
    const bajadaBandera = viajeActual?.remiseria?.bajadaBandera || 3500;
    const precioBase = Number(viajeActual.precio || 0) - (Number(viajeActual.costoEspera) || 0);

    const calculoGpsPuro =
      distGps >= 20
        ? distGps * valorKmRuta
        : distGps > 1
        ? bajadaBandera + (distGps - 1) * valorKm
        : bajadaBandera;
    const pasoRedondeoBase = viajeActual.artEmpresaId ? 100 : 500;
    const calculoGpsRedondeado = Math.round(calculoGpsPuro / pasoRedondeoBase) * pasoRedondeoBase;

    let precioSugerido = precioBase + costoEsperaChoferLive;
    const esViajeCortadoAntes =
      !tripDistanceInterruptedRef.current &&
      !viajeActual.artEmpresaId &&
      distGps >= 0.2 &&
      distEstimada > 0 &&
      distGps < distEstimada - 0.3;
    const esMayorRecorrido =
      distGps > 1 &&
      distGps > distEstimada + 0.3 &&
      calculoGpsRedondeado > precioBase;

    if (esViajeCortadoAntes || esMayorRecorrido) {
      precioSugerido = calculoGpsRedondeado + costoEsperaChoferLive;
    }
    if (!viajeActual.artEmpresaId && precioSugerido <= 0) {
      precioSugerido = Math.max(bajadaBandera, calculoGpsRedondeado) + costoEsperaChoferLive;
    }
    setMontoFinalACobrar(precioSugerido);
    setPeajesInputChofer(viajeActual.montoPeajes ? String(viajeActual.montoPeajes) : '');
    setObservacionesPeajeChofer(viajeActual.observacionesPeaje || '');
    setMostrarPeajesManual(false);
    setDestinoTransferenciaSeleccionado(null);
    if (viajeActual.artEmpresaId || viajeActual.metodoPago === 'CUENTA_CORRIENTE') {
      setMetodoPagoSeleccionado('CUENTA_CORRIENTE');
    } else {
      setMetodoPagoSeleccionado(viajeActual.metodoPago === 'TRANSFERENCIA' ? 'TRANSFERENCIA' : 'EFECTIVO');
    }
    setModalFinalizarViaje(true);
  };

  const confirmarFinalizarViaje = async () => {
    if (!viajeActual || actionLoading) return;

    const esViajeArt = Boolean(viajeActual.artEmpresaId);
    const metodoPagoFinal = esViajeArt ? 'CUENTA_CORRIENTE' : metodoPagoSeleccionado;

    if (!esViajeArt && metodoPagoFinal === 'TRANSFERENCIA' && !destinoTransferenciaSeleccionado) {
      toast.error('Debés seleccionar si la transferencia fue a la Cuenta de la Agencia o a tu Cuenta Propia.');
      return;
    }

    if (String(viajeActual.id).startsWith('viaje-test')) {
      const vTest = viajeActual;
      setUltimoDestinoCompletado(vTest?.destino || null);
      setViajeActual(null);
      tripDistanceRef.current = { con: 0, sin: 0 };
      setModalFinalizarViaje(false);
      setPeajesInputChofer('');
      setObservacionesPeajeChofer('');
      setMostrarPeajesManual(false);
      toast.success(`Viaje completado. ${metodoPagoSeleccionado === 'CUENTA_CORRIENTE' ? 'Imputado a Cuenta Corriente 🏛️' : metodoPagoSeleccionado === 'TRANSFERENCIA' ? 'Cobrado por Transferencia 💳' : 'Cobrado en Efectivo 💵'}`);
      setViajeParaCalificar(vTest);
      setModalCalificarPasajeroOpen(true);
      return;
    }

    setActionLoading(true);
    try {
      const distCon = tripDistanceRef.current.con > 0 ? Number(tripDistanceRef.current.con.toFixed(2)) : undefined;
      const distSin = tripDistanceRef.current.sin > 0 ? Number(tripDistanceRef.current.sin.toFixed(2)) : undefined;
      const peajesNum = parseFloat(peajesInputChofer) || 0;

      const res = await choferService.actualizarEstadoViaje(viajeActual.id, 'COMPLETADO', {
        distanciaKmConPasajero: distCon,
        distanciaKmSinPasajero: distSin,
        metodoPago: metodoPagoFinal,
        destinoTransferencia:
          !esViajeArt && metodoPagoFinal === 'TRANSFERENCIA' && destinoTransferenciaSeleccionado
            ? destinoTransferenciaSeleccionado
            : undefined,
        precioFinal: montoFinalACobrar !== null ? montoFinalACobrar : undefined,
        montoPeajes: peajesNum > 0 ? peajesNum : 0,
        observacionesPeaje: peajesNum > 0 && observacionesPeajeChofer ? observacionesPeajeChofer.trim() : undefined,
      });

      if (res.success) {
        const viajeFin = viajeActual;
        const siguienteEnc = (res as any).siguienteViajeEncadenado || null;
        try {
          localStorage.removeItem(`chofer_trip_dist_${viajeFin.id}`);
        } catch {}
        tripDistanceRef.current = { con: 0, sin: 0 };
        tripDistanceInterruptedRef.current = false;
        setUltimoDestinoCompletado(viajeFin?.destino || null);
        if (siguienteEnc) {
          previousViajeIdRef.current = siguienteEnc.id;
          viajeActualRef.current = siguienteEnc;
          setViajeActual(siguienteEnc);
          setViajeEnColaEncadenado(null);
        } else {
          previousViajeIdRef.current = null;
          viajeActualRef.current = null;
          setViajeActual(null);
        }
        setModalFinalizarViaje(false);
        setPeajesInputChofer('');
        setObservacionesPeajeChofer('');
        setMostrarPeajesManual(false);
        toast.success(
          siguienteEnc
            ? '🔗 ¡Viaje completado! Se activó tu próximo viaje en cola.'
            : esViajeArt
            ? '¡Viaje ART completado! Se imputa a la cuenta de la ART 🏢'
            : metodoPagoFinal === 'CUENTA_CORRIENTE'
            ? '¡Viaje completado! Imputado a Cuenta Corriente 🏛️'
            : `¡Viaje completado! Cobro en ${metodoPagoFinal === 'EFECTIVO' ? 'Efectivo 💵' : 'Transferencia 💳'}`
        );
        // Abrir calificación del pasajero
        setViajeParaCalificar(viajeFin);
        setModalCalificarPasajeroOpen(true);
        await sincronizarEstado(isActive);
      } else {
        toast.error(res.message || 'Error al finalizar el viaje');
      }
    } finally {
      setActionLoading(false);
    }
  };

  const abrirModalImpago = () => {
    setImpagoMotivo(null);
    setImpagoObservaciones('');
    setModalFinalizarViaje(false);
    setModalImpagoOpen(true);
  };

  const confirmarViajeImpago = async () => {
    if (!viajeActual || actionLoading) return;
    if (!impagoMotivo) {
      toast.error('Elegí qué pasó con el pago.');
      return;
    }
    if (impagoMotivo === 'OTRO' && !impagoObservaciones.trim()) {
      toast.error('Contá brevemente qué pasó.');
      return;
    }

    const limpiarModal = () => {
      setModalImpagoOpen(false);
      setImpagoMotivo(null);
      setImpagoObservaciones('');
      tripDistanceRef.current = { con: 0, sin: 0 };
      tripDistanceInterruptedRef.current = false;
    };

    if (String(viajeActual.id).startsWith('viaje-test')) {
      const vTest = viajeActual;
      limpiarModal();
      setViajeActual(null);
      toast('Viaje de prueba registrado como impago (no se guardó nada).', { icon: '⚠️' });
      setViajeParaCalificar(vTest);
      setModalCalificarPasajeroOpen(true);
      return;
    }

    setActionLoading(true);
    try {
      const distCon = tripDistanceRef.current.con > 0 ? Number(tripDistanceRef.current.con.toFixed(2)) : undefined;
      const distSin = tripDistanceRef.current.sin > 0 ? Number(tripDistanceRef.current.sin.toFixed(2)) : undefined;
      const res = await choferService.reportarViajeImpago(viajeActual.id, {
        motivo: impagoMotivo,
        observaciones: impagoObservaciones.trim() || undefined,
        distanciaKmConPasajero: distCon,
        distanciaKmSinPasajero: distSin,
        precioFinal: montoFinalACobrar !== null ? montoFinalACobrar : undefined,
      });

      if (res.success) {
        const viajeFin = viajeActual;
        const siguienteEnc = (res as any).siguienteViajeEncadenado || null;
        try {
          localStorage.removeItem(`chofer_trip_dist_${viajeFin.id}`);
        } catch {}
        limpiarModal();
        if (siguienteEnc) {
          previousViajeIdRef.current = siguienteEnc.id;
          viajeActualRef.current = siguienteEnc;
          setViajeActual(siguienteEnc);
          setViajeEnColaEncadenado(null);
        } else {
          previousViajeIdRef.current = null;
          viajeActualRef.current = null;
          setViajeActual(null);
        }
        toast.success(res.message || 'Viaje registrado como impago.', { duration: 6000 });
        // Permitir calificar al pasajero (y marcarlo como conflictivo)
        setViajeParaCalificar(viajeFin);
        setModalCalificarPasajeroOpen(true);
        await sincronizarEstado(isActive);
      } else {
        toast.error(res.message || 'No se pudo registrar el viaje impago');
      }
    } finally {
      setActionLoading(false);
    }
  };

  // Autocompletado de dirección para parada intermedia agregada por el Chofer
  useEffect(() => {
    if (!isAddStopModalOpenChofer || isNuevaParadaSelectedChofer || !nuevaParadaDireccionChofer || nuevaParadaDireccionChofer.length < 3) {
      setNuevaParadaSuggestionsChofer([]);
      setIsSearchingParadaChofer(false);
      return;
    }

    setIsSearchingParadaChofer(true);
    const delayDebounceFn = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.geocode(nuevaParadaDireccionChofer);
        if (res.success && Array.isArray(res.data)) {
          setNuevaParadaSuggestionsChofer(res.data);
        } else {
          setNuevaParadaSuggestionsChofer([]);
        }
      } catch (err) {
        setNuevaParadaSuggestionsChofer([]);
      } finally {
        setIsSearchingParadaChofer(false);
      }
    }, 350);

    return () => clearTimeout(delayDebounceFn);
  }, [nuevaParadaDireccionChofer, isNuevaParadaSelectedChofer, isAddStopModalOpenChofer]);

  const handleAgregarParadaChofer = async () => {
    if (!nuevaParadaDireccionChofer.trim() || !viajeActual) return;
    if (
      !isNuevaParadaSelectedChofer ||
      !nuevaParadaCoordsChofer ||
      !Number.isFinite(nuevaParadaCoordsChofer.lat) ||
      !Number.isFinite(nuevaParadaCoordsChofer.lon)
    ) {
      toast.error('Seleccioná la dirección de la parada desde la lista de sugerencias.');
      return;
    }
    setIsAddingStopChofer(true);
    try {
      const coords = nuevaParadaCoordsChofer;

      const res = await choferService.agregarParada(viajeActual.id, {
        direccion: nuevaParadaDireccionChofer.trim(),
        lat: coords.lat,
        lon: coords.lon,
      });

      if (res.success && res.data) {
        setViajeActual(res.data);
        toast.success(`Parada agregada. Tarifa actualizada: $${Number(res.data.precio).toLocaleString('es-AR')}`);
        setIsAddStopModalOpenChofer(false);
        setNuevaParadaDireccionChofer('');
        setNuevaParadaCoordsChofer(null);
        setIsNuevaParadaSelectedChofer(false);
        setNuevaParadaSuggestionsChofer([]);
      } else {
        toast.error(res.message || 'Error al agregar parada');
      }
    } catch {
      toast.error('Error al agregar parada');
    } finally {
      setIsAddingStopChofer(false);
    }
  };

  const reportarPasajeroAusente = async () => {
    if (!viajeActual || actionLoading) return;
    const montoMin = Number(viajeActual?.remiseria?.bajadaBandera || 3500);
    const confirmacion = window.confirm(
      `¿Confirmás que llegaste al domicilio y el pasajero ya se fue / no salió?\n\nSe cancelará el viaje y se dejará cargado el viaje mínimo ($${montoMin.toLocaleString('es-AR')}) como pago pendiente del pasajero a tu favor para su próximo viaje.`
    );
    if (!confirmacion) return;

    setActionLoading(true);
    try {
      const res = await choferService.reportarPasajeroAusente(viajeActual.id);
      if (res.success) {
        previousViajeIdRef.current = null;
        tripDistanceRef.current = { con: 0, sin: 0 };
        setViajeActual(null);
        toast.success(res.message || 'Viaje mínimo registrado a tu favor.', { duration: 5000 });
        await sincronizarEstado(isActive);
      } else {
        toast.error(res.message || 'Error al reportar pasajero ausente');
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleCobrarDeudaPasajero = async (deudaId: string) => {
    if (!viajeActual || actionLoading) return;
    setActionLoading(true);
    try {
      const res = await choferService.cobrarDeudaCancelacion(deudaId, viajeActual.id);
      if (res.success) {
        toast.success(res.message || 'Pago pendiente marcado como cobrado', { duration: 7000 });
        window.dispatchEvent(new CustomEvent('deudas_cancelacion_actualizadas'));
        setViajeActual((prev: any) => {
          if (!prev) return prev;
          return {
            ...prev,
            deudasPendientesPasajero: (prev.deudasPendientesPasajero || []).filter((d: any) => d.id !== deudaId),
          };
        });
      } else {
        toast.error(res.message || 'Error al marcar deuda cobrada');
      }
    } finally {
      setActionLoading(false);
    }
  };

  const anularViaje = async () => {
    if (!viajeActual || actionLoading) return;
    const confirmacion = window.confirm(
      '¿Estás seguro de que deseas anular este viaje? Esta acción no se puede deshacer.'
    );

    if (!confirmacion) return;

    if (String(viajeActual.id).startsWith('viaje-test')) {
      setViajeActual(null);
      tripDistanceRef.current = { con: 0, sin: 0 };
      toast.error('Viaje anulado.');
      return;
    }

    setActionLoading(true);
    try {
      const res = await choferService.actualizarEstadoViaje(viajeActual.id, 'CANCELADO');
      if (res.success) {
        previousViajeIdRef.current = null;
        tripDistanceRef.current = { con: 0, sin: 0 };
        setViajeActual(null);
        toast.error('Viaje anulado.');
        await sincronizarEstado(isActive);
      } else {
        toast.error(res.message || 'Error al anular el viaje');
      }
    } finally {
      setActionLoading(false);
    }
  };

  const toggleEspera = async () => {
    if (!viajeActual || actionLoading) return;
    const accion = viajeActual.enEspera ? 'PAUSAR' : 'INICIAR';
    if (
      accion === 'INICIAR' &&
      viajeActual.estado === 'EN_CAMINO' &&
      segundosGraciaRestantes > 0 &&
      !(Number(viajeActual.tiempoEsperaSegundos) > 0)
    ) {
      const mins = Math.floor(segundosGraciaRestantes / 60);
      const secs = segundosGraciaRestantes % 60;
      toast(`Esperá los 3 minutos de cortesía (faltan ${mins}:${secs < 10 ? '0' : ''}${secs}).`, {
        icon: '⏳',
      });
      return;
    }
    setActionLoading(true);
    try {
      const res = await choferService.controlarEspera(viajeActual.id, accion);
      if (res.success && res.data) {
        setViajeActual((prev: any) => ({
          ...prev,
          enEspera: res.data.enEspera,
          inicioEsperaActual: res.data.inicioEsperaActual,
          tiempoEsperaSegundos: res.data.tiempoEsperaSegundos,
          costoEspera: res.data.costoEspera,
          precio: res.data.precioTotal || prev?.precio,
        }));
        toast.success(res.message || 'Espera actualizada');
      } else {
        toast.error(res.message || 'Error al modificar espera');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Error al controlar espera');
    } finally {
      setActionLoading(false);
    }
  };

  // Apertura automática de pantalla de código PIN al llegar a la puerta (EN_CAMINO)
  useEffect(() => {
    if (!viajeActual) {
      autoOpenedPinTripIdRef.current = null;
      localEnCaminoAtRef.current = null;
      return;
    }
    if (viajeActual.estado !== 'EN_CAMINO') {
      if (viajeActual.estado !== 'ACEPTADO') {
        setIsModalPinOpen(false);
      }
      return;
    }
    if (viajeActual.codigoPin && autoOpenedPinTripIdRef.current !== viajeActual.id) {
      autoOpenedPinTripIdRef.current = viajeActual.id;
      setPinInput('');
      setPinError('');
      setIsModalPinOpen(true);
    }
  }, [viajeActual?.id, viajeActual?.estado, viajeActual?.codigoPin]);

  // Cuenta regresiva de 3 minutos (180s) de cortesía desde la llegada a puerta
  useEffect(() => {
    if (
      !viajeActual ||
      viajeActual.estado !== 'EN_CAMINO' ||
      viajeActual.enEspera ||
      Number(viajeActual.tiempoEsperaSegundos) > 0
    ) {
      setSegundosGraciaRestantes(0);
      return;
    }

    let llegadaMs: number | null = null;
    if (viajeActual.enCaminoAt) {
      const parsed = new Date(viajeActual.enCaminoAt).getTime();
      if (Number.isFinite(parsed) && parsed > 0) llegadaMs = parsed;
    }
    if (!llegadaMs && localEnCaminoAtRef.current?.tripId === viajeActual.id) {
      llegadaMs = localEnCaminoAtRef.current.ts;
    }
    if (!llegadaMs && viajeActual.updatedAt) {
      const parsedUpd = new Date(viajeActual.updatedAt).getTime();
      if (Number.isFinite(parsedUpd) && parsedUpd > 0) llegadaMs = parsedUpd;
    }
    if (!llegadaMs) {
      llegadaMs = Date.now();
    }
    localEnCaminoAtRef.current = { tripId: viajeActual.id, ts: llegadaMs };

    const updateGracia = () => {
      const transcurridos = Math.max(0, Math.floor((Date.now() - (llegadaMs as number)) / 1000));
      setSegundosGraciaRestantes(Math.max(0, 180 - transcurridos));
    };

    updateGracia();
    const timer = setInterval(updateGracia, 1000);
    return () => clearInterval(timer);
  }, [
    viajeActual?.id,
    viajeActual?.estado,
    viajeActual?.enCaminoAt,
    viajeActual?.updatedAt,
    viajeActual?.enEspera,
    viajeActual?.tiempoEsperaSegundos,
  ]);

  // Cronómetro en vivo de espera del viaje actual (sumando segundo a segundo en tiempo real)
  const [segundosEsperaLive, setSegundosEsperaLive] = useState<number>(0);

  useEffect(() => {
    if (!viajeActual) {
      setSegundosEsperaLive(0);
      return;
    }
    const baseSegundos = Number(viajeActual.tiempoEsperaSegundos) || 0;
    const inicioEspera = viajeActual.inicioEsperaActual;
    if (!viajeActual.enEspera || !inicioEspera) {
      setSegundosEsperaLive(baseSegundos);
      return;
    }
    const updateTicker = () => {
      const inicio = new Date(inicioEspera).getTime();
      const deltaSec = Math.max(0, Math.floor((Date.now() - inicio) / 1000));
      setSegundosEsperaLive(baseSegundos + deltaSec);
    };
    updateTicker();
    const timer = setInterval(updateTicker, 1000);
    return () => clearInterval(timer);
  }, [viajeActual?.enEspera, viajeActual?.inicioEsperaActual, viajeActual?.tiempoEsperaSegundos]);

  const valorHoraEsperaChofer = viajeActual?.remiseria?.valorHoraEspera || 12000;
  const minutosEsperaChofer = Math.floor(segundosEsperaLive / 60);
  const segundosRestantesChofer = segundosEsperaLive % 60;
  const costoEsperaChoferLive = Math.round(((segundosEsperaLive / 3600) * valorHoraEsperaChofer) / 100) * 100;
  const precioBaseSinEspera = Number(viajeActual?.precio ?? viajeActual?.precioEstimado ?? 0) - (Number(viajeActual?.costoEspera) || 0);
  const precioActual = Math.max(0, precioBaseSinEspera + costoEsperaChoferLive);

  // Distancias y recálculo por GPS real (desvíos, calles cortadas o viajes finalizados antes por barro/lluvia)
  const distGpsRealChofer = tripDistanceRef.current.con;
  const distEstimadaChofer = Number(
    viajeActual?.distanciaKm || viajeActual?.distancia || viajeActual?.distanciaKmConPasajero || 0
  );
  const valorKmChofer = viajeActual?.remiseria?.valorKm ?? choferData?.remiseria?.valorKm ?? 1300;
  const valorKmRutaChofer =
    viajeActual?.remiseria?.valorKmRuta ?? choferData?.remiseria?.valorKmRuta ?? Math.round(valorKmChofer * 0.75);
  const bajadaBanderaChofer =
    viajeActual?.remiseria?.bajadaBandera ?? choferData?.remiseria?.bajadaBandera ?? 3500;
  const precioGpsPuro =
    distGpsRealChofer >= 20
      ? distGpsRealChofer * valorKmRutaChofer
      : distGpsRealChofer > 1
      ? bajadaBanderaChofer + (distGpsRealChofer - 1) * valorKmChofer
      : bajadaBanderaChofer;
  const pasoRedondeoBaseChofer = viajeActual?.artEmpresaId ? 100 : 500;
  const precioRecalculadoGps =
    Math.round(precioGpsPuro / pasoRedondeoBaseChofer) * pasoRedondeoBaseChofer + costoEsperaChoferLive;
  const esViajeCortadoAntesChofer =
    !viajeActual?.artEmpresaId &&
    distGpsRealChofer >= 0.2 &&
    distEstimadaChofer > 0 &&
    distGpsRealChofer < distEstimadaChofer - 0.3;
  const clienteFotoActual = viajeActual?.clienteFoto || viajeActual?.cliente?.fotoUrl || null;
  const clienteNombreActual =
    viajeActual?.clienteNombre ||
    (viajeActual?.cliente
      ? `${viajeActual.cliente.nombre} ${viajeActual.cliente.apellido}`
      : 'Pasajero');
  const clienteTelefonoActual =
    viajeActual?.clienteTelefono || viajeActual?.cliente?.telefono || null;

  // Detección inteligente de viaje de larga distancia (solo >= 20 km, peajes previos o destino explícito fuera de Chivilcoy)
  const esViajeLargaDistancia = useMemo(() => {
    if (!viajeActual) return false;

    // Si ya trae peajes registrados previamente
    if (Number(viajeActual.montoPeajes || 0) > 0) {
      return true;
    }

    const distGps = tripDistanceRef.current?.con || 0;
    const distEstimada = Number(viajeActual.distanciaKm || viajeActual.distancia || 0);
    const distConPasajero = Number(viajeActual.distanciaKmConPasajero || 0);
    const maxDist = Math.max(distGps, distEstimada, distConPasajero);

    // Mayor o igual a 20 km se considera larga distancia (interurbano/ruta con peajes)
    if (maxDist >= 20) {
      return true;
    }

    // Si tenemos distancia real/estimada claramente urbana (< 20 km), es viaje local
    if (maxDist > 0 && maxDist < 20) {
      return false;
    }

    // Solo si no hay distancia conocida (0 km), evaluar destinos explícitos fuera de Chivilcoy
    // (sin incluir 'chivilcoy', 'buenos aires', 'provincia', 'san martin' ni 'lujan' por UNLu)
    const texto = `${viajeActual.origen || ''} ${viajeActual.destino || ''} ${viajeActual.observaciones || ''}`
      .toLowerCase()
      .replace(/universidad nacional de luj[aá]n/g, '');
    const keywords = [
      'capital federal', 'caba', 'la plata', 'alberti', 'junin', 'junín',
      '9 de julio', 'nueve de julio', 'mercedes', 'ezeiza', 'aeroparque',
      'retiro', 'moron', 'morón', 'haedo', 'ramos mejia', 'ramos mejía',
      'autopista', 'peaje', 'peajes', 'larga distancia', 'interurbano',
      'olivera', 'suipacha', '25 de mayo', 'saladillo', 'lobos', 'rosario',
      'bragado', 'chacabuco', 'moreno', 'ituzaingo', 'ituzaingó'
    ];

    return keywords.some((kw) => texto.includes(kw));
  }, [viajeActual, tripDistanceRef.current?.con]);

  const debeMostrarPeajes = esViajeLargaDistancia || mostrarPeajesManual || (parseFloat(peajesInputChofer) > 0);

  const [esperaArtMinInput, setEsperaArtMinInput] = useState<string>('');
  const [guardandoEsperaArt, setGuardandoEsperaArt] = useState<boolean>(false);

  const handleGuardarEsperaArt = async () => {
    if (!viajeActual?.id || guardandoEsperaArt) return;
    const minNum = parseFloat(String(esperaArtMinInput).replace(',', '.'));
    if (!Number.isFinite(minNum) || minNum < 0) {
      toast.error('Ingresá minutos válidos (0 o mayor)');
      return;
    }
    setGuardandoEsperaArt(true);
    try {
      const res = await artEmpresaService.actualizarEspera(viajeActual.id, minNum);
      if (res.success && res.data) {
        setViajeActual((prev: any) =>
          prev
            ? {
                ...prev,
                tiempoEsperaSegundos: res.data.tiempoEsperaSegundos,
                costoEspera: res.data.costoEspera,
                precio: res.data.precio,
              }
            : prev
        );
        setEsperaArtMinInput('');
        toast.success(res.message || 'Espera ART guardada');
      } else {
        toast.error(res.message || 'No se pudo guardar la espera');
      }
    } catch {
      toast.error('Error al guardar la espera ART');
    } finally {
      setGuardandoEsperaArt(false);
    }
  };

  const renderEsperaControl = (variant: 'card' | 'modal' = 'card') => {
    if (!viajeActual || !['EN_CAMINO', 'EN_CURSO'].includes(viajeActual.estado)) {
      return null;
    }

    const bloqueadaPorGracia =
      viajeActual.estado === 'EN_CAMINO' &&
      segundosGraciaRestantes > 0 &&
      !viajeActual.enEspera &&
      !(Number(viajeActual.tiempoEsperaSegundos) > 0);

    const minsGracia = Math.floor(segundosGraciaRestantes / 60);
    const secsGracia = segundosGraciaRestantes % 60;
    const timerGraciaStr = `${minsGracia}:${secsGracia < 10 ? '0' : ''}${secsGracia}`;
    const isModal = variant === 'modal';

    if (bloqueadaPorGracia) {
      return (
        <div className="space-y-1">
          <button
            type="button"
            disabled
            className={`w-full ${isModal ? 'py-2.5 px-3 text-xs' : 'py-3.5 px-4 text-sm'} rounded-2xl font-semibold flex items-center justify-center gap-2 border border-amber-300 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300/90 cursor-not-allowed opacity-90`}
          >
            <Clock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>CORTESÍA 3 MIN · ESPERA EN {timerGraciaStr}</span>
          </button>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 text-center">
            Pasajero notificado. Pasados los 3 min podrás activar la espera.
          </p>
        </div>
      );
    }

    return (
      <div className="space-y-1.5">
        <button
          type="button"
          onClick={toggleEspera}
          disabled={actionLoading}
          className={`w-full ${isModal ? 'py-2.5 px-3 text-xs' : 'py-3.5 px-4 text-sm'} rounded-2xl font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer border ${
            viajeActual.enEspera
              ? 'bg-amber-50 dark:bg-amber-500/20 hover:bg-amber-100 dark:hover:bg-amber-500/30 border-amber-300 dark:border-amber-400/50 text-amber-900 dark:text-amber-200'
              : 'bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-800 border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200'
          }`}
        >
          <Clock className={`w-4 h-4 shrink-0 ${viajeActual.enEspera ? 'text-amber-600 dark:text-amber-300 animate-spin' : 'text-amber-600 dark:text-amber-400'}`} />
          <span>
            {viajeActual.enEspera
              ? `ESPERA ACTIVA (${minutosEsperaChofer}:${segundosRestantesChofer < 10 ? '0' : ''}${segundosRestantesChofer}) — TOCAR PARA PAUSAR`
              : 'ACTIVAR ESPERA'}
          </span>
        </button>
        {viajeActual.artEmpresaId && !viajeActual.enEspera && (
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-white/10">
            <span className="text-[11px] text-slate-700 dark:text-slate-300 font-medium shrink-0">Espera ART (min):</span>
            <input
              type="number"
              min="0"
              step="1"
              value={esperaArtMinInput}
              onChange={(e) => setEsperaArtMinInput(e.target.value)}
              placeholder={String(Math.round((Number(viajeActual.tiempoEsperaSegundos) || 0) / 60))}
              className="w-16 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-white/15 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-amber-400"
            />
            <button
              type="button"
              onClick={handleGuardarEsperaArt}
              disabled={guardandoEsperaArt || !esperaArtMinInput.trim()}
              className="ml-auto px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-slate-950 text-[11px] font-bold transition-colors"
            >
              {guardandoEsperaArt ? '...' : 'Cargar'}
            </button>
          </div>
        )}
      </div>
    );
  };

  if (!user) return null;

  return (
    <div className="p-3 sm:p-4 space-y-3 max-w-lg mx-auto pb-16 overflow-x-hidden">
      {/* Selector único de estado EN LÍNEA / PAUSA / DESCONECTARSE en el Navbar superior */}
      {navbarSlot &&
        createPortal(
          !isActive ? (
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-white/10">
              <span className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-500 shrink-0" />
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">Fuera de línea</span>
            </div>
          ) : (
            <div className="relative inline-block" ref={statusMenuRef}>
              <button
                type="button"
                onClick={() => setStatusMenuOpen((prev) => !prev)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
                  enPausa
                    ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-300 dark:border-amber-400/25 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/15'
                    : 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-300 dark:border-emerald-500/25 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/15'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    enPausa ? 'bg-amber-500 dark:bg-amber-400' : 'bg-emerald-500 dark:bg-emerald-400'
                  }`}
                />
                <span className="truncate max-w-[140px]">
                  {enPausa
                    ? `En pausa${motivoPausa ? ` · ${motivoPausa}` : ''}`
                    : viajeActual
                    ? 'En viaje'
                    : 'En línea'}
                </span>
                <ChevronDown className="w-3.5 h-3.5 opacity-80 shrink-0" />
              </button>

              {statusMenuOpen && (
                <div className="absolute left-0 mt-2 w-56 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/15 shadow-2xl p-1.5 z-50">
                  {enPausa ? (
                    <button
                      type="button"
                      disabled={pausandoTurno}
                      onClick={() => {
                        setStatusMenuOpen(false);
                        handleTogglePausa(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
                    >
                      <Play className="w-4 h-4 shrink-0" />
                      <span>Reanudar turno</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(viajeActual)}
                      onClick={() => {
                        setStatusMenuOpen(false);
                        setIsPausaModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <Pause className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                      <span>Pausar turno</span>
                    </button>
                  )}

                  <div className="my-1 border-t border-slate-200 dark:border-white/10" />

                  <button
                    type="button"
                    disabled={Boolean(viajeActual) || actionLoading}
                    onClick={() => {
                      setStatusMenuOpen(false);
                      handleToggleClick();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Power className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span>Cerrar turno (Desconectarse)</span>
                  </button>
                </div>
              )}
            </div>
          ),
          navbarSlot
        )}

      {/* Indicador de Pérdida de Conexión */}
      {isOffline && (
        <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/25 text-amber-900 dark:text-amber-200 px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="truncate">Sin conexión. Guardando recorrido en memoria local.</span>
          </div>
          <span className="text-[10px] text-amber-700 dark:text-amber-300/80 font-mono uppercase shrink-0">Offline</span>
        </div>
      )}

      {/* Alerta de Documentación por Vencer / Vencida (sutil, sin ruido visual) */}
      {documentacionResumen?.tieneAlertas && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-400/25 bg-amber-50 dark:bg-amber-500/10 text-slate-800 dark:text-slate-200 p-3 transition-all">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-400/25 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {documentacionResumen.tieneCriticas
                      ? 'Documentación vencida o crítica'
                      : 'Documentación próxima a vencer'}
                  </h4>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-200/70 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200">
                    {documentacionResumen.cantidadAlertas}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-tight mt-0.5 truncate">
                  Regularizá tus papeles con la agencia.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAlertasDocExpandidas(!alertasDocExpandidas)}
              className="text-xs font-medium text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-200 shrink-0 cursor-pointer"
            >
              {alertasDocExpandidas ? 'Ocultar' : 'Ver detalle'}
            </button>
          </div>

          {alertasDocExpandidas && (
            <div className="mt-2.5 pt-2.5 border-t border-amber-200 dark:border-white/10 space-y-1.5">
              {documentacionResumen.alertas.map((doc, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-slate-900/70 text-xs border border-amber-200 dark:border-white/10"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {doc.tipo === 'LICENCIA' ? (
                      <FileText className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    ) : doc.tipo === 'SEGURO' ? (
                      <Shield className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    ) : doc.tipo === 'VTV' ? (
                      <Car className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    ) : (
                      <Flame className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="font-medium truncate text-slate-900 dark:text-slate-100">{doc.nombre}</p>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400">
                        {doc.fecha ? `Vencimiento: ${doc.fecha}` : 'Sin fecha registrada'}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-400/20 shrink-0">
                    {doc.label ||
                      (doc.diasRestantes === 0
                        ? 'Vence hoy'
                        : doc.diasRestantes === 1
                        ? 'Vence mañana'
                        : (doc.diasRestantes || 0) < 0
                        ? `Vencido hace ${Math.abs(doc.diasRestantes || 0)}d`
                        : `Vence en ${doc.diasRestantes}d`)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Alerta en tiempo real de Radar cercano (solo choferes habilitados) */}
      {radaresHabilitados && radarCercano && (
        <div className="rounded-xl px-3.5 py-2.5 bg-rose-600/95 border border-rose-400 text-white shadow-lg flex items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <Radio className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-black leading-tight truncate">
                Radar a {Math.max(20, Math.round(radarCercano.distanciaM / 10) * 10)} m
              </p>
              <p className="text-xs text-rose-100 leading-tight truncate">
                {radarCercano.radar.nombre}
                {radarCercano.radar.ruta ? ` · ${radarCercano.radar.ruta}` : ''}
              </p>
            </div>
          </div>
          {radarCercano.radar.velocidadMaxima ? (
            <div className="w-11 h-11 rounded-full bg-white text-rose-700 border-2 border-rose-300 flex flex-col items-center justify-center shrink-0 leading-none">
              <span className="text-[9px] font-bold uppercase">Máx</span>
              <span className="text-sm font-black">{radarCercano.radar.velocidadMaxima}</span>
            </div>
          ) : null}
        </div>
      )}

      {/* Banner compacto de Notificaciones Push (desaparece cuando el servidor guardó la suscripción) */}
      {!isPushSubscribed && pushStatus !== 'unsupported' && (
        <div className="rounded-xl px-3 py-2 bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-400/20 text-slate-800 dark:text-slate-200 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-sky-100 dark:bg-sky-500/15 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-tight truncate">
                Alertas con celular bloqueado
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-tight truncate">
                Activá avisos sonoros en segundo plano
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleActivarNotificaciones}
            disabled={subscribingPush}
            className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-sky-500/20 dark:hover:bg-sky-500/30 border border-sky-600 dark:border-sky-400/30 text-white dark:text-sky-200 font-semibold text-xs shrink-0 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {subscribingPush ? 'Activando...' : 'Activar'}
          </button>
        </div>
      )}

      {/* Sin push posible: APK vieja sin Firebase o navegador sin soporte. Antes no se mostraba nada
          y parecía que las alertas estaban activas. */}
      {pushStatus === 'unsupported' && (
        <div className="rounded-xl px-3 py-2 bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/25 text-slate-800 dark:text-slate-200 flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-amber-900 dark:text-amber-100 leading-tight">
              {isNativeApp() ? 'Actualizá la app de choferes' : 'Este navegador no recibe alertas'}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-tight">
              {isNativeApp()
                ? 'Esta versión no avisa los viajes con el celular bloqueado. Pedile la nueva a la central.'
                : 'Con el celular bloqueado no te van a llegar los viajes. Usá la app de choferes o Chrome.'}
            </p>
          </div>
        </div>
      )}

      {/* Estado / Toggle Activo */}
      {/* Viajes asignados por la central (en cola esperando respuesta + programados confirmados) */}
      {estadoInicializado && <ChoferViajesAsignados />}

      {/* Cancelaciones cobradas entre choferes: a recibir (confirmar entrega) y a entregar */}
      {estadoInicializado && <ChoferCobrosEntreChoferes />}

      {!estadoInicializado ? (
        <div className="bg-white dark:bg-slate-900/90 rounded-2xl p-6 border border-slate-200 dark:border-white/10 shadow-sm flex flex-col items-center justify-center min-h-[40vh]">
          <div className="animate-spin rounded-full h-9 w-9 border-2 border-slate-200 dark:border-slate-700 border-t-emerald-500 dark:border-t-emerald-400 mb-3" />
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Sincronizando tu estado...</p>
        </div>
      ) : !isActive ? (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900/90 rounded-2xl p-6 border border-slate-200 dark:border-white/10 shadow-sm flex flex-col items-center justify-center min-h-[42vh]">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-6">Comenzar Jornada</h2>
            <button
              onClick={handleToggleClick}
              disabled={actionLoading}
              className="relative w-40 h-40 rounded-full flex flex-col items-center justify-center transition-all duration-200 bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/20 border-2 border-emerald-700 dark:border-emerald-500/40 text-white dark:text-emerald-300 shadow-lg shadow-emerald-900/15 dark:shadow-black/30 active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              <Car className="w-11 h-11 mb-2 text-white dark:text-emerald-400" />
              <span className="font-bold text-base tracking-wide text-white">CONECTARSE</span>
            </button>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-6 text-center max-w-xs">
              Pulsá para iniciar turno, registrar kilómetros y recibir viajes.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setPedidoPropioInitialMode('RESERVA');
              setModalPedidoPropioOpen(true);
            }}
            className="w-full py-3.5 px-4 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/90 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 shadow-xs font-semibold rounded-2xl flex items-center justify-center gap-2 text-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span>Pedido Propio / Reserva</span>
          </button>

          {reservasPropias.length > 0 && (
            <div className="bg-white dark:bg-slate-900/90 rounded-2xl p-4 border border-slate-200 dark:border-white/10 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>Mis Reservas Propias ({reservasPropias.length})</span>
                </h3>
              </div>
              <div className="space-y-2">
                {reservasPropias.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-white/10 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span>{formatearFechaLegible(r.fechaInicio)} · {r.horaInicio} hs</span>
                      </span>
                      {r.precioEstimado ? (
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          ${Number(r.precioEstimado).toLocaleString('es-AR')}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
                      {r.clienteNombre && (
                        <p className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                          <strong className="text-slate-900 dark:text-slate-100">{r.clienteNombre}</strong>
                          {r.clienteTelefono ? ` (${r.clienteTelefono})` : ''}
                        </p>
                      )}
                      <p className="truncate flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate">{r.origen}</span>
                      </p>
                      <p className="truncate flex items-center gap-1.5">
                        <Navigation className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                        <span className="truncate">{r.destino}</span>
                      </p>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={reservaPropiaActionId === r.id}
                        onClick={() => handleIniciarReservaPropia(r.id)}
                        className="flex-1 py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-300 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 font-semibold text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Iniciar ahora</span>
                      </button>
                      <button
                        type="button"
                        disabled={reservaPropiaActionId === r.id}
                        onClick={() => {
                          setEditingReservaPropia(r);
                          setPedidoPropioInitialMode('RESERVA');
                          setModalPedidoPropioOpen(true);
                        }}
                        className="py-2 px-3 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 text-sky-800 dark:text-sky-300 border border-sky-300 dark:border-sky-500/30 font-medium text-[11px] flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        disabled={reservaPropiaActionId === r.id}
                        onClick={() => handleCancelarReservaPropia(r.id)}
                        className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/10 font-medium text-[11px] flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        <span>Cancelar</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : !viajeActual ? (
        <div className="space-y-3">
          {/* COLA DE ESPERA: TRASLADOS PROGRAMADOS DE ART */}
          {viajesProgramados.length > 0 && (() => {
            const proximoViaje = viajesProgramados[0];
            const hayViajeHoraSalida = viajesProgramados.some((v) => esHoraDeSalirViaje(v));
            const primerViajeSalida = viajesProgramados.find((v) => esHoraDeSalirViaje(v)) || proximoViaje;
            const badgeProximo = obtenerEtiquetaFechaRelativa(primerViajeSalida.fecha);

            return (
              <div
                className={`text-slate-900 dark:text-white rounded-2xl transition-all border shadow-sm ${
                  hayViajeHoraSalida
                    ? 'bg-white dark:bg-slate-900 border-amber-400 dark:border-amber-400/50'
                    : 'bg-white dark:bg-slate-900/90 border-slate-200 dark:border-white/10'
                }`}
              >
                <div className="p-3 flex items-center justify-between gap-2.5">
                  <div
                    className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1"
                    onClick={() => setViajesArtExpandidos(!viajesArtExpandidos)}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                        hayViajeHoraSalida
                          ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-300 dark:border-amber-400/30 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {hayViajeHoraSalida ? <Clock className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          ART ({viajesProgramados.length})
                        </span>
                        {hayViajeHoraSalida ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-400/30 text-amber-900 dark:text-amber-200">
                            Hora de salir · {primerViajeSalida.horaSalidaChofer} hs
                          </span>
                        ) : (
                          <span className={`px-1.5 py-0.5 rounded-full text-[10px] uppercase font-semibold ${badgeProximo.color}`}>
                            {badgeProximo.texto} {primerViajeSalida.horaSalidaChofer || '08:00'} hs
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                        {primerViajeSalida.clienteNombre} · {primerViajeSalida.artEmpresa?.nombre || 'Empresa'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {hayViajeHoraSalida && (
                      <button
                        type="button"
                        onClick={() => iniciarViajeArt(primerViajeSalida)}
                        disabled={actionLoading}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500/20 dark:hover:bg-emerald-500/30 border border-emerald-700 dark:border-emerald-500/35 text-white dark:text-emerald-200 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Car className="w-3.5 h-3.5" />
                        <span>Salir</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setViajesArtExpandidos(!viajesArtExpandidos)}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
                      title={viajesArtExpandidos ? 'Ocultar viajes' : 'Ver viajes en cola'}
                    >
                      <span className="hidden sm:inline text-[11px]">
                        {viajesArtExpandidos ? 'Ocultar' : 'Ver'}
                      </span>
                      {viajesArtExpandidos ? (
                        <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      )}
                    </button>
                  </div>
                </div>

                {viajesArtExpandidos && (
                  <div className="px-3 pb-3 pt-1 border-t border-slate-200 dark:border-white/10 space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 pt-1">
                      <span>Servicios asignados con fecha y horario programado</span>
                      <button
                        type="button"
                        onClick={() => setViajesArtExpandidos(false)}
                        className="text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium cursor-pointer"
                      >
                        Ocultar
                      </button>
                    </div>

                    {viajesProgramados.map((progViaje: any) => {
                      const badgeFecha = obtenerEtiquetaFechaRelativa(progViaje.fecha);
                      const fechaTexto = formatearFechaLegible(progViaje.fecha);
                      const esHoraSalir = esHoraDeSalirViaje(progViaje);

                      return (
                        <div
                          key={progViaje.id}
                          className={`bg-slate-50 dark:bg-slate-950/60 rounded-xl p-3 border transition-all space-y-2 ${
                            esHoraSalir
                              ? 'border-amber-400 dark:border-amber-400/40'
                              : 'border-slate-200 dark:border-white/10'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5">
                              <Building2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {progViaje.artEmpresa?.nombre || 'ART / Empresa'}
                              </span>
                              {progViaje.numeroSiniestro && (
                                <span className="text-[10px] bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-1.5 py-0.5 rounded border border-slate-300 dark:border-white/10">
                                  Sin: {progViaje.numeroSiniestro}
                                </span>
                              )}
                            </div>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full uppercase tracking-wider ${badgeFecha.color}`}>
                              {badgeFecha.texto}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-xs bg-white dark:bg-slate-900/90 p-2 rounded-lg border border-slate-200 dark:border-white/5 flex-wrap gap-2">
                            <div className="text-[11px] text-slate-700 dark:text-slate-300 font-medium flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                              <strong className="text-slate-900 dark:text-slate-100 capitalize">{fechaTexto}</strong>
                            </div>
                            <div className="flex items-center gap-3 text-[11px]">
                              <span className="text-slate-800 dark:text-slate-200 font-semibold flex items-center gap-1">
                                <Car className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                Salida: {progViaje.horaSalidaChofer || '08:00'} hs
                              </span>
                              <span className="text-slate-800 dark:text-slate-200 font-semibold flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                Turno: {progViaje.horaTurno || '10:00'} hs
                              </span>
                            </div>
                          </div>

                          {esHoraSalir && (
                            <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/30 text-amber-900 dark:text-amber-200 p-2 rounded-lg text-xs font-medium flex items-center gap-2">
                              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                              <span>Es el horario de salida acordado. Iniciá el viaje para llegar a tiempo.</span>
                            </div>
                          )}

                          <div className="text-xs space-y-1 text-slate-700 dark:text-slate-300">
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-1.5">
                                <User className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                                <span>Pasajero: <strong className="text-slate-900 dark:text-slate-100">{progViaje.clienteNombre}</strong></span>
                              </span>
                              {progViaje.clienteTelefono && (
                                <a
                                  href={`tel:${progViaje.clienteTelefono}`}
                                  className="text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1 font-medium text-[11px]"
                                >
                                  <Phone className="w-3 h-3" />
                                  <span>{progViaje.clienteTelefono}</span>
                                </a>
                              )}
                            </div>
                            <div className="truncate flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="truncate"><strong>Origen:</strong> {progViaje.origen}</span>
                            </div>
                            <div className="truncate flex items-center gap-1.5">
                              <Navigation className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                              <span className="truncate"><strong>Destino:</strong> {progViaje.destino}</span>
                            </div>
                            {progViaje.precio && (
                              <div className="pt-0.5 text-slate-600 dark:text-slate-400 flex items-center justify-between">
                                <span>Paga Chofer:</span>
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold text-xs">
                                  ${Number(progViaje.precio).toLocaleString('es-AR')}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2 pt-1">
                            {progViaje.estado === 'PENDIENTE' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => aceptarViajeArt(progViaje)}
                                  disabled={actionLoading}
                                  className="flex-1 py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/20 dark:hover:bg-emerald-500/30 border border-emerald-300 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Aceptar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => rechazarViajeArt(progViaje)}
                                  disabled={actionLoading}
                                  className="flex-1 py-2 px-3 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-500/15 dark:hover:bg-red-500/25 border border-red-300 dark:border-red-500/30 text-red-700 dark:text-red-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  <span>Rechazar</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => iniciarViajeArt(progViaje)}
                                disabled={actionLoading}
                                className="flex-1 py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-300 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <Car className="w-3.5 h-3.5" />
                                <span>Iniciar Salida</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setModalDetalleArt(progViaje)}
                              className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 font-medium text-xs cursor-pointer"
                              title="Ver ficha completa"
                            >
                              Ficha
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => setViajesArtExpandidos(false)}
                      className="w-full py-1.5 text-center text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors cursor-pointer"
                    >
                      Minimizar lista de viajes ART
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      ) : null}

      {/* Estado de espera cuando está conectado y sin viaje ni alerta */}
      {isActive && !alertaViaje && !viajeActual && (
        <div className="space-y-3">
          {/* PROTAGONISTA ARRIBA: Tarjeta de Estado y Puesto en Tabla */}
          <div className="bg-white dark:bg-slate-900/95 rounded-2xl p-6 border border-slate-200 dark:border-white/10 shadow-sm text-center space-y-3.5">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto border ${
                enPausa
                  ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-400/25 text-amber-600 dark:text-amber-400'
                  : 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {enPausa ? <Pause className="w-6 h-6" /> : <Car className="w-6 h-6" />}
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base">
                {enPausa ? `Turno en pausa${motivoPausa ? ` (${motivoPausa})` : ''}` : 'Esperando solicitudes'}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                {enPausa
                  ? 'No recibirás viajes mientras estés en pausa. Tocá Reanudar turno cuando vuelvas.'
                  : 'Se respeta el orden de la Tabla en base o cercanía automática al pedido.'}
              </p>
            </div>

            {paradaVirtualEstado.puesto && (
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 text-xs font-semibold">
                <ListOrdered className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  Puesto #{paradaVirtualEstado.puesto} en la Tabla
                  {paradaVirtualEstado.totalEnCola > 0 ? ` de ${paradaVirtualEstado.totalEnCola}` : ''}
                </span>
                {paradaVirtualEstado.puesto === 1 && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-500/15 border border-emerald-300 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-[10px] font-semibold">
                    Próximo
                  </span>
                )}
              </div>
            )}

            {viajeEnColaTabla && (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/20 text-amber-900 dark:text-amber-200 text-xs font-medium flex items-center justify-center gap-2">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  En rotación: Puesto #{viajeEnColaTabla.puestoOfertado} ({viajeEnColaTabla.choferOfertadoNombre}) • {viajeEnColaTabla.segundosRestantes}s
                </span>
              </div>
            )}
          </div>

          {/* DEBAJO EN 2 COLUMNAS: Botones de acción neutros y sutiles */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setPedidoPropioInitialMode('INMEDIATO');
                setModalPedidoPropioOpen(true);
              }}
              className="bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/90 border border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 shadow-xs rounded-2xl p-4 flex flex-col items-center justify-center gap-2.5 text-center transition-colors active:scale-[0.98] cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-400/20 flex items-center justify-center">
                <Plus className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              </div>
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                Pedido Propio / Reserva
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setViajeCalleOrigen('');
                setViajeCalleOrigenCoords(null);
                setViajeCalleOrigenSelected(false);
                setViajeCalleOrigenSuggestions([]);
                setViajeCalleDestino('');
                setViajeCalleDestinoCoords(null);
                setViajeCalleDestinoSelected(false);
                setViajeCalleDestinoSuggestions([]);
                setViajeCallePrecioEstimado(null);
                setViajeCalleCotizacionInfo(null);
                setViajeCalleConRetorno(false);
                setModalViajeCalleOpen(true);
              }}
              className="bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/90 border border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 shadow-xs rounded-2xl p-4 flex flex-col items-center justify-center gap-2.5 text-center transition-colors active:scale-[0.98] cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 flex items-center justify-center">
                <Car className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                Viaje de Calle (Taxímetro)
              </span>
            </button>
          </div>

          {/* Controles visibles de turno: Pausar/Reanudar y Fin de turno */}
          <div className="grid grid-cols-2 gap-3">
            {enPausa ? (
              <button
                type="button"
                disabled={pausandoTurno}
                onClick={() => handleTogglePausa(false)}
                className="py-3 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-300 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200 font-semibold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors active:scale-[0.98] disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-4 h-4 shrink-0" />
                <span>Reanudar turno</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={pausandoTurno}
                onClick={() => setIsPausaModalOpen(true)}
                className="py-3 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 border border-amber-300 dark:border-amber-400/30 text-amber-900 dark:text-amber-200 font-semibold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors active:scale-[0.98] disabled:opacity-50 cursor-pointer"
              >
                <Pause className="w-4 h-4 shrink-0" />
                <span>Pausar turno</span>
              </button>
            )}

            <button
              type="button"
              disabled={actionLoading}
              onClick={handleToggleClick}
              className="py-3 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 border border-rose-300 dark:border-rose-500/30 text-rose-800 dark:text-rose-200 font-semibold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            >
              <Power className="w-4 h-4 shrink-0" />
              <span>Fin de turno</span>
            </button>
          </div>

          {ultimoDestinoCompletado && (
            <button
              type="button"
              onClick={() => handleIniciarViajeCalle(ultimoDestinoCompletado)}
              disabled={creandoViajeCalle}
              className="w-full py-3 px-4 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/90 border border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 shadow-xs text-slate-800 dark:text-slate-200 font-medium rounded-xl flex items-center justify-center gap-2 text-xs transition-colors active:scale-[0.99] cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="truncate">Pasajero Aquí ({ultimoDestinoCompletado.split(',')[0]})</span>
            </button>
          )}

          {/* Próximas Reservas Propias del Chofer */}
          {reservasPropias.length > 0 && (
            <div className="bg-white dark:bg-slate-900/90 rounded-2xl p-4 border border-slate-200 dark:border-white/10 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>Mis Reservas Propias ({reservasPropias.length})</span>
                </h3>
              </div>
              <div className="space-y-2">
                {reservasPropias.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-white/10 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span>{formatearFechaLegible(r.fechaInicio)} · {r.horaInicio} hs</span>
                      </span>
                      {r.precioEstimado ? (
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          ${Number(r.precioEstimado).toLocaleString('es-AR')}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
                      {r.clienteNombre && (
                        <p className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                          <strong className="text-slate-900 dark:text-slate-100">{r.clienteNombre}</strong>
                          {r.clienteTelefono ? ` (${r.clienteTelefono})` : ''}
                        </p>
                      )}
                      <p className="truncate flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate">{r.origen}</span>
                      </p>
                      <p className="truncate flex items-center gap-1.5">
                        <Navigation className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                        <span className="truncate">{r.destino}</span>
                      </p>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={reservaPropiaActionId === r.id}
                        onClick={() => handleIniciarReservaPropia(r.id)}
                        className="flex-1 py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-300 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 font-semibold text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Iniciar ahora</span>
                      </button>
                      <button
                        type="button"
                        disabled={reservaPropiaActionId === r.id}
                        onClick={() => {
                          setEditingReservaPropia(r);
                          setPedidoPropioInitialMode('RESERVA');
                          setModalPedidoPropioOpen(true);
                        }}
                        className="py-2 px-3 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 text-sky-800 dark:text-sky-300 border border-sky-300 dark:border-sky-500/30 font-medium text-[11px] flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        disabled={reservaPropiaActionId === r.id}
                        onClick={() => handleCancelarReservaPropia(r.id)}
                        className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/10 font-medium text-[11px] flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        <span>Cancelar</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tarjeta compacta de Próximo Viaje Encadenado en Cola */}
      {viajeActual && viajeEnColaEncadenado && (
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-white/10 shadow-sm rounded-2xl p-3.5">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300">
              <Link2 className="w-3.5 h-3.5" />
              <span>Próximo viaje en cola</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-500/15 border border-sky-200 dark:border-sky-400/25 text-sky-800 dark:text-sky-200 text-[10px] font-medium">
              Se activa al finalizar
            </span>
          </div>
          <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
            <p className="truncate">
              <span className="font-semibold text-slate-900 dark:text-slate-200">Origen:</span> {viajeEnColaEncadenado.origen}
            </p>
            <p className="truncate">
              <span className="font-semibold text-slate-900 dark:text-slate-200">Destino:</span> {viajeEnColaEncadenado.destino}
            </p>
            <div className="flex items-center justify-between pt-1 text-[11px] text-slate-600 dark:text-slate-400 font-medium">
              <span className="flex items-center gap-1">
                <User className="w-3 h-3" />
                {viajeEnColaEncadenado.clienteNombre || (viajeEnColaEncadenado.cliente ? `${viajeEnColaEncadenado.cliente.nombre} ${viajeEnColaEncadenado.cliente.apellido || ''}`.trim() : 'Pasajero')}
              </span>
              {viajeEnColaEncadenado.precio ? (
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">${Number(viajeEnColaEncadenado.precio).toLocaleString('es-AR')}</span>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Viaje Actual (Reducido automáticamente con flecha desplegable para evitar scroll en celular) */}
      {viajeActual && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 overflow-hidden transition-colors">
          {/* Header compacto con botón de flecha para desplegar/reducir */}
          <div className="bg-slate-900 text-white px-3.5 py-2.5 flex items-center justify-between border-b border-white/10">
            <div className="flex items-center gap-2 min-w-0">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-sm leading-tight">Viaje en curso</h3>
                  <span className="inline-flex px-2 py-0.5 bg-white/20 text-[10px] font-bold rounded-md">
                    {(() => {
                      const esRetiroDinero =
                        viajeActual.tipoServicio === 'MANDADO' &&
                        viajeActual.mandadoPagoCompra === 'RETIRAR_EFECTIVO';
                      if (viajeActual.estado === 'ACEPTADO') {
                        if (esRetiroDinero) return 'YENDO A BUSCAR DINERO';
                        if (viajeActual.tipoServicio === 'ENVIO') return 'YENDO A RETIRAR PAQUETE';
                        if (viajeActual.tipoServicio === 'MANDADO') return 'YENDO AL COMERCIO';
                        return 'YENDO AL ORIGEN';
                      }
                      if (viajeActual.estado === 'EN_CAMINO') {
                        if (esRetiroDinero) return 'EN DOMICILIO (DINERO)';
                        if (viajeActual.tipoServicio === 'ENVIO') return 'RETIRANDO PAQUETE';
                        if (viajeActual.tipoServicio === 'MANDADO') return 'EN EL COMERCIO';
                        return 'ESPERANDO CLIENTE';
                      }
                      if (viajeActual.estado === 'EN_CURSO') {
                        if (viajeActual.tipoServicio === 'ENVIO') return 'ENTREGANDO ENVÍO';
                        if (viajeActual.tipoServicio === 'MANDADO') return 'REALIZANDO MANDADO';
                        return 'AL DESTINO';
                      }
                      return viajeActual.estado;
                    })()}
                  </span>
                  {viajeActual.asignadoPorRol === 'DUENIO' && (
                    <span className="inline-flex px-2 py-0.5 bg-amber-500/15 text-amber-200 border border-amber-400/30 text-[10px] font-semibold rounded-md">
                      Asignado por el Dueño
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div className="text-right">
                <p className="text-[10px] text-slate-400 leading-none">Tarifa</p>
                <p className="text-base font-extrabold text-emerald-400 leading-tight">
                  ${Number(precioActual).toLocaleString('es-AR')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViajeExpandido((prev) => !prev)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold transition-all cursor-pointer border border-white/15"
                title={viajeExpandido ? 'Reducir detalles del viaje' : 'Desplegar todos los detalles del viaje'}
              >
                <span>{viajeExpandido ? 'Reducir' : 'Detalles'}</span>
                {viajeExpandido ? (
                  <ChevronUp className="w-4 h-4 text-emerald-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-emerald-400" />
                )}
              </button>
            </div>
          </div>

          <div className="p-3 space-y-2.5">
            {/* Resumen ultra-compacto siempre visible: Pasajero + Llamar + Origen/Destino en 1 vistazo */}
            <div className="bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded-xl border border-slate-100 dark:border-slate-700 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {clienteFotoActual ? (
                    <img
                      src={clienteFotoActual}
                      alt="Foto Pasajero"
                      className="w-8 h-8 rounded-full object-cover border border-primary-500 shrink-0"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-slate-700 text-primary-700 dark:text-primary-300 flex items-center justify-center font-bold shrink-0">
                      <User className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-gray-900 dark:text-white truncate">{clienteNombreActual}</p>
                    <p className="text-[10px] text-emerald-400 font-semibold truncate">
                      {viajeActual.metodoPago === 'CUENTA_CORRIENTE' ? 'Cuenta Corriente (No cobrar)' : viajeActual.metodoPago === 'TRANSFERENCIA' ? 'Transferencia' : 'Efectivo'}
                      {viajeActual.pagaCon ? ` (Paga c/ $${Number(viajeActual.pagaCon).toLocaleString('es-AR')})` : ''}
                    </p>
                    {((viajeActual.tipoServicio && viajeActual.tipoServicio !== 'VIAJE') || (viajeActual.cantidadPasajeros && viajeActual.cantidadPasajeros > 1) || viajeActual.conMascota || viajeActual.conSillaRuedas || viajeActual.conBaul) && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {viajeActual.tipoServicio === 'ENVIO' && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 border border-orange-300 dark:border-orange-800">
                            📦 Envío de paquete
                          </span>
                        )}
                        {viajeActual.tipoServicio === 'MANDADO' && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-fuchsia-100 dark:bg-fuchsia-950/60 text-fuchsia-800 dark:text-fuchsia-300 border border-fuchsia-300 dark:border-fuchsia-800">
                            🛍️ Mandado / compra
                          </span>
                        )}
                        {viajeActual.cantidadPasajeros && viajeActual.cantidadPasajeros > 1 && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-800">
                            👥 {viajeActual.cantidadPasajeros} pas.
                            {(viajeActual.cantidadVehiculos || 1) > 1
                              ? ` • Auto ${viajeActual.vehiculoNumero || 1}/${viajeActual.cantidadVehiculos}`
                              : ''}
                          </span>
                        )}
                        {viajeActual.conMascota && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                            🐾 Viaja con mascota
                          </span>
                        )}
                        {viajeActual.conSillaRuedas && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800">
                            ♿ Silla de ruedas
                          </span>
                        )}
                        {viajeActual.conBaul && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border border-sky-300 dark:border-sky-800">
                            🧳 Con baúl
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {clienteTelefonoActual && (
                    <>
                      <a
                        href={`tel:${clienteTelefonoActual}`}
                        className="px-2.5 py-1.5 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 rounded-lg text-xs font-bold flex items-center gap-1 hover:bg-emerald-200 transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>Llamar</span>
                      </a>
                      {buildWhatsAppUrl(
                        clienteTelefonoActual,
                        'Hola, soy tu chofer de Remises Bruno.'
                      ) && (
                        <a
                          href={
                            buildWhatsAppUrl(
                              clienteTelefonoActual,
                              'Hola, soy tu chofer de Remises Bruno.'
                            )!
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 bg-green-600 hover:bg-green-500 text-white rounded-lg text-xs font-bold flex items-center gap-1 transition-colors"
                          title="Enviar WhatsApp al pasajero"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WA</span>
                        </a>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Detalle de Envío o Mandado siempre visible para el chofer */}
              {viajeActual.tipoServicio && viajeActual.tipoServicio !== 'VIAJE' && (
                <div
                  className={`rounded-xl p-2.5 border text-xs space-y-1 ${
                    viajeActual.tipoServicio === 'ENVIO'
                      ? 'bg-orange-50/90 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800/60 text-orange-950 dark:text-orange-100'
                      : 'bg-fuchsia-50/90 dark:bg-fuchsia-950/30 border-fuchsia-200 dark:border-fuchsia-800/60 text-fuchsia-950 dark:text-fuchsia-100'
                  }`}
                >
                  <p className="font-black text-[11px] uppercase tracking-wide">
                    {viajeActual.tipoServicio === 'ENVIO' ? '📦 Qué hay que llevar:' : '🛍️ Qué hay que comprar / retirar:'}
                  </p>
                  {viajeActual.detalleEncargo && (
                    <p className="font-semibold text-gray-900 dark:text-white leading-snug">
                      {viajeActual.detalleEncargo}
                    </p>
                  )}
                  {(viajeActual.destinatarioNombre || viajeActual.destinatarioTelefono) && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] pt-0.5">
                      <span>
                        <strong>Recibe:</strong> {viajeActual.destinatarioNombre || 'Destinatario'}
                      </span>
                      {viajeActual.destinatarioTelefono && (
                        <a
                          href={`tel:${viajeActual.destinatarioTelefono}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold"
                        >
                          <Phone className="w-3 h-3" />
                          {viajeActual.destinatarioTelefono}
                        </a>
                      )}
                    </div>
                  )}
                  {typeof viajeActual.montoCompraEstimado === 'number' && viajeActual.montoCompraEstimado > 0 && (
                    <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      💵 Compra aprox.: ${Number(viajeActual.montoCompraEstimado).toLocaleString('es-AR')}
                    </p>
                  )}
                  {viajeActual.tipoServicio === 'ENVIO' && (
                    <p className="text-[11px] font-bold text-amber-900 dark:text-amber-200 bg-amber-100/80 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-lg px-2 py-1 mt-1">
                      💵 Cobrar el envío al retirar el paquete en origen. Si no atiende nadie en destino, avisar a la central para coordinar devolución.
                    </p>
                  )}
                  {viajeActual.tipoServicio === 'MANDADO' && viajeActual.mandadoPagoCompra === 'PAGO_EN_COMERCIO' && (
                    <p className="text-[11px] font-bold text-emerald-900 dark:text-emerald-200 bg-emerald-100/90 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 rounded-lg px-2 py-1 mt-1">
                      ✅ Compra ya paga en el negocio: solo retirar el pedido y entregar.
                    </p>
                  )}
                  {viajeActual.tipoServicio === 'MANDADO' && viajeActual.mandadoPagoCompra === 'TRANSFERENCIA_CHOFER' && (
                    <p className="text-[11px] font-bold text-indigo-900 dark:text-indigo-200 bg-indigo-100/90 dark:bg-indigo-950/50 border border-indigo-300 dark:border-indigo-700 rounded-lg px-2 py-1 mt-1">
                      💳 Compra por transferencia: el cliente te transfiere el importe al confirmar en el comercio.
                    </p>
                  )}
                  {viajeActual.tipoServicio === 'MANDADO' && viajeActual.mandadoPagoCompra === 'RETIRAR_EFECTIVO' && (
                    <p className="text-[11px] font-black text-rose-900 dark:text-rose-200 bg-rose-100/90 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 rounded-lg px-2 py-1 mt-1">
                      ⚠️ Pasar PRIMERO por la casa del cliente (destino) a buscar el efectivo antes de ir al comercio.
                    </p>
                  )}
                </div>
              )}

              {/* Direcciones compactas en 1 línea cada una (cuando está reducido) */}
              {!viajeExpandido && (
                <div className="grid grid-cols-1 gap-1 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70 text-xs">
                  <button
                    type="button"
                    onClick={() => abrirNavegadorExterno('google', 'origen')}
                    className="flex items-center gap-1.5 min-w-0 text-left hover:underline group"
                    title="Abrir origen en Google Maps"
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                    <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase shrink-0">Orig:</span>
                    <span className="font-semibold text-gray-900 dark:text-white truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 chofer-texto-clave">
                      {viajeActual.origen}
                    </span>
                    {isSharedLocationText(viajeActual.origen, viajeActual.origenDetallado) && (
                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 text-[9px] font-bold">
                        📍 Maps
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => abrirNavegadorExterno('google', 'destino')}
                    className="flex items-center gap-1.5 min-w-0 text-left hover:underline group"
                    title="Abrir destino en Google Maps"
                  >
                    <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0"></span>
                    <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase shrink-0">Dest:</span>
                    <span className="font-semibold text-gray-900 dark:text-white truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 chofer-texto-clave">
                      {viajeActual.destino}
                    </span>
                    {isSharedLocationText(viajeActual.destino, viajeActual.destinoDetallado) && (
                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 text-[9px] font-bold">
                        📍 Maps
                      </span>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* MODO TAXÍMETRO DIGITAL EN VIVO (Compacto si está reducido) */}
            {viajeActual.esViajeCalle && (
              <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-black rounded-xl px-3.5 py-2 text-white border border-emerald-500/50 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-emerald-400 rounded-full animate-ping"></span>
                  <div>
                    <span className="text-[10px] font-black tracking-wider text-emerald-400 uppercase block">
                      Taxímetro en Vivo
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {distGpsRealChofer.toFixed(2)} km {costoEsperaChoferLive > 0 ? `+ espera` : ''}
                    </span>
                  </div>
                </div>
                <div className="text-xl font-black text-emerald-400 font-mono">
                  ${Math.max(bajadaBanderaChofer, precioRecalculadoGps).toLocaleString('es-AR')}
                </div>
              </div>
            )}

            {/* ALERTA DE PAGO PENDIENTE DEL PASAJERO (Viaje mínimo adeudado a otro chofer o al mismo) */}
            {Array.isArray(viajeActual.deudasPendientesPasajero) && viajeActual.deudasPendientesPasajero.length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-950/50 border-2 border-amber-400 dark:border-amber-600 rounded-xl p-3 space-y-2 shadow-xs">
                <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="text-xs font-black uppercase tracking-wide">
                    Pago pendiente del pasajero (Viaje mínimo)
                  </span>
                </div>
                {viajeActual.deudasPendientesPasajero.map((deuda: any) => {
                  const acreedor = deuda.choferAcreedor;
                  const acreedorLabel = acreedor
                    ? `Móvil #${acreedor.numeroChofer} (${acreedor.nombre} ${acreedor.apellido})`
                    : 'Chofer anterior';
                  const motivoLabel =
                    deuda.motivo === 'PASAJERO_AUSENTE'
                      ? 'Pasajero ausente / se retiró'
                      : 'Cancelación a menos de 10 cuadras';
                  return (
                    <div
                      key={deuda.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white/80 dark:bg-slate-900/80 p-2.5 rounded-lg border border-amber-200 dark:border-amber-800/70"
                    >
                      <div className="text-xs space-y-0.5">
                        <p className="font-black text-amber-950 dark:text-amber-100">
                          Cobrar adicional: ${Number(deuda.monto || 0).toLocaleString('es-AR')}
                        </p>
                        <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                          Corresponde a: {acreedorLabel}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          Motivo: {motivoLabel}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => handleCobrarDeudaPasajero(deuda.id)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold shrink-0 shadow-xs active:scale-95 transition-all"
                      >
                        ✓ Marcar cobrado
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Alerta urgente si el auto está circulando con la espera activa */}
            {viajeActual.enEspera && alertaEsperaMovimiento && (
              <div className="p-3 bg-red-600 text-white rounded-xl shadow-md border-2 border-red-300 animate-pulse space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold uppercase tracking-wide">
                      ⚠️ ¡Espera activa en movimiento!
                    </p>
                    <p className="text-[11px] text-red-100 leading-snug">
                      El auto avanzó ~{alertaEsperaMovimiento.distanciaMetros} m
                      {alertaEsperaMovimiento.velocidadKmh ? ` (${alertaEsperaMovimiento.velocidadKmh} km/h)` : ''}.
                      Apagá la espera para no cobrar de más (se pausará sola a los 200 m).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={toggleEspera}
                  disabled={actionLoading}
                  className="w-full py-2 px-3 bg-white hover:bg-red-50 text-red-700 font-extrabold text-xs rounded-lg shadow-xs active:scale-95 transition-all cursor-pointer"
                >
                  ⏸️ PAUSAR ESPERA AHORA
                </button>
              </div>
            )}

            {/* Barra de Accesos Rápidos: Google Maps y Waze */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => abrirNavegadorExterno('google')}
                className="py-2.5 px-3 bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-800 rounded-xl text-blue-700 dark:text-blue-300 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 shadow-xs active:scale-95 transition-all cursor-pointer"
              >
                <Compass className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="truncate">Google Maps</span>
              </button>
              <button
                type="button"
                onClick={() => abrirNavegadorExterno('waze')}
                className="py-2.5 px-3 bg-white dark:bg-slate-900 border border-cyan-300 dark:border-cyan-800 rounded-xl text-cyan-700 dark:text-cyan-300 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-cyan-50 dark:hover:bg-cyan-950/40 shadow-xs active:scale-95 transition-all cursor-pointer"
              >
                <Navigation className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                <span className="truncate">Waze</span>
              </button>
            </div>

            {/* SECCIÓN DESPLEGABLE (Solo se muestra al tocar la flechita "Detalles") */}
            {viajeExpandido && (
              <div className="space-y-2.5 pt-2 border-t border-gray-100 dark:border-slate-800 animate-in fade-in">
                <div className="flex gap-3 items-start bg-slate-50/60 dark:bg-slate-800/40 p-2.5 rounded-xl">
                  <div className="mt-1 w-5 flex flex-col items-center">
                    <div className="w-2.5 h-2.5 bg-emerald-500 rounded-full"></div>
                    <div className="w-0.5 h-8 bg-gray-200 dark:bg-slate-700"></div>
                    <div className="w-2.5 h-2.5 bg-rose-500 rounded-full"></div>
                  </div>
                  <div className="flex-1 space-y-2">
                    <div>
                      <p className="text-[10px] text-gray-600 dark:text-slate-400 font-bold">ORIGEN COMPLETO</p>
                      <a
                        href={buildGoogleMapsUrl(viajeActual.origen, viajeActual.origenDetallado, 'dir')}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          e.preventDefault();
                          openExternalNavigationUrl(
                            buildGoogleMapsUrl(viajeActual.origen, viajeActual.origenDetallado, 'dir'),
                            isNativeApp()
                          );
                        }}
                        className="text-xs font-semibold text-blue-700 dark:text-blue-300 hover:underline inline-flex items-center gap-1.5"
                      >
                        <span>{viajeActual.origen}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/60 font-bold shrink-0">
                          📍 Abrir en Maps
                        </span>
                      </a>
                    </div>

                    {/* Paradas intermedias */}
                    {viajeActual.paradas && (() => {
                      let paradasList = [];
                      try {
                        paradasList = typeof viajeActual.paradas === 'string' ? JSON.parse(viajeActual.paradas) : viajeActual.paradas;
                      } catch {}
                      if (!Array.isArray(paradasList) || paradasList.length === 0) return null;
                      return (
                        <div className="space-y-1 py-0.5">
                          {paradasList.map((p: any, idx: number) => (
                            <div key={idx} className="flex items-center gap-2 text-xs bg-amber-50 dark:bg-amber-950/40 p-1.5 rounded-lg border border-amber-200/60 dark:border-amber-900/40">
                              <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                              <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 uppercase">
                                Parada #{idx + 1}:
                              </span>
                              <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{p.direccion}</span>
                            </div>
                          ))}
                        </div>
                      );
                    })()}

                    <div>
                      <p className="text-[10px] text-gray-600 dark:text-slate-400 font-bold">DESTINO COMPLETO</p>
                      <p className="text-xs font-semibold text-gray-900 dark:text-white">{viajeActual.destino}</p>
                    </div>
                  </div>
                </div>

                {/* DETALLES DE PAGO Y CAMBIO */}
                <div className="p-2.5 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-gray-200 dark:border-slate-700 space-y-1">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <Banknote className="w-4 h-4 text-emerald-500" />
                      Método de pago:
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                      {viajeActual.metodoPago === 'CUENTA_CORRIENTE' ? '🏛️ Cuenta Corriente (No cobrar al pasajero)' : viajeActual.metodoPago === 'TRANSFERENCIA' ? 'Transferencia Bancaria 💳' : 'Efectivo 💵'}
                    </span>
                  </div>
                  {viajeActual.metodoPago !== 'TRANSFERENCIA' && (
                    <div className="text-xs text-slate-600 dark:text-slate-300 pt-0.5">
                      {viajeActual.pagaCon ? (
                        <div className="flex items-center justify-between">
                          <span>Abona con: <strong>${Number(viajeActual.pagaCon).toLocaleString('es-AR')}</strong></span>
                          {Number(viajeActual.pagaCon) > Number(precioActual) && (
                            <span className="font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                              Vuelto: ${Number(viajeActual.pagaCon - precioActual).toLocaleString('es-AR')}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500">Abona con importe exacto / en mano</span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {/* Botón para agregar parada intermedia */}
                  {['EN_CAMINO', 'EN_CURSO'].includes(viajeActual.estado) && (
                    <button
                      type="button"
                      onClick={() => setIsAddStopModalOpenChofer(true)}
                      className="flex-1 py-2 px-3 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 border border-amber-300 dark:border-amber-800/60 rounded-xl text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 text-amber-600" />
                      <span>Agregar Parada</span>
                    </button>
                  )}

                  {/* Botón Pasajero ausente / ya se fue (cuando el móvil ya llegó) */}
                  {viajeActual.estado === 'EN_CAMINO' && (
                    <button
                      type="button"
                      onClick={reportarPasajeroAusente}
                      disabled={actionLoading}
                      className="flex-1 py-2 px-3 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 border border-orange-300 dark:border-orange-800/60 rounded-xl text-orange-800 dark:text-orange-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                      <span>Pasajero se fue (Mínimo)</span>
                    </button>
                  )}

                  {/* Botón para anular el viaje */}
                  <button
                    onClick={anularViaje}
                    disabled={actionLoading}
                    className="flex-1 py-2 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-xl border border-slate-200 dark:border-white/10 transition-colors cursor-pointer"
                  >
                    Anular Viaje
                  </button>
                </div>
              </div>
            )}

            {/* Mapa interactivo en tiempo real con el camino trazado */}
            <ChoferRouteMap
              origen={viajeActual.origen}
              destino={viajeActual.destino}
              estado={viajeActual.estado}
            />

            {/* Botón de Espera + Botón de Acción Principal siempre visible al pie */}
            <div className="pt-1 flex flex-col gap-2.5">
              {renderEsperaControl('card')}

              {viajeActual.estado === 'ACEPTADO' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {/* Botón secundario: Avisar que está a pocas cuadras */}
                  <button
                    onClick={avisarEstoyLlegando}
                    disabled={actionLoading || avisoLlegandoEnviado}
                    className={`w-full py-2.5 px-3 rounded-xl border flex items-center justify-center gap-1.5 font-semibold text-xs transition-all ${
                      avisoLlegandoEnviado
                        ? 'bg-sky-50 dark:bg-sky-500/10 border-sky-300 dark:border-sky-400/30 text-sky-700 dark:text-sky-300 cursor-default'
                        : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 border-slate-200 dark:border-white/15 text-slate-800 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer'
                    }`}
                  >
                    <Navigation className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                    <span className="truncate">
                      {avisoLlegandoEnviado ? 'Aviso "Llegando" enviado' : 'Avisar "Estoy Llegando"'}
                    </span>
                  </button>

                  {/* Botón principal: Ya llegó a la puerta / esperando afuera */}
                  <button
                    onClick={avisarLlegadaEnPuerta}
                    disabled={actionLoading}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl flex items-center justify-center gap-2 disabled:opacity-50 text-sm transition-colors cursor-pointer"
                  >
                    <CheckCircle className="w-4 h-4 shrink-0" />
                    <span>
                      {viajeActual.tipoServicio === 'MANDADO' &&
                      viajeActual.mandadoPagoCompra === 'RETIRAR_EFECTIVO'
                        ? 'LLEGUÉ AL DOMICILIO (BUSCAR DINERO)'
                        : viajeActual.tipoServicio === 'ENVIO'
                        ? 'LLEGUÉ A RETIRAR EL PAQUETE'
                        : viajeActual.tipoServicio === 'MANDADO'
                        ? 'LLEGUÉ AL COMERCIO'
                        : 'YA LLEGUÉ A LA PUERTA'}
                    </span>
                  </button>
                </div>
              )}

              {viajeActual.estado === 'EN_CAMINO' && (
                viajeActual.codigoPin ? (
                  <button
                    onClick={() => {
                      setPinInput('');
                      setPinError('');
                      setIsModalPinOpen(true);
                    }}
                    disabled={actionLoading}
                    className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl flex items-center justify-center gap-2 text-sm transition-colors cursor-pointer"
                  >
                    <Key className="w-4 h-4 shrink-0" />
                    <span>INGRESAR PIN DEL PASAJERO Y COMENZAR</span>
                  </button>
                ) : (
                  <button
                    onClick={iniciarViaje}
                    disabled={actionLoading}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl disabled:opacity-50 text-sm transition-colors cursor-pointer"
                  >
                    {viajeActual.tipoServicio === 'MANDADO' &&
                    viajeActual.mandadoPagoCompra === 'RETIRAR_EFECTIVO'
                      ? 'INICIAR MANDADO (YA TENGO EL DINERO)'
                      : viajeActual.tipoServicio === 'ENVIO'
                      ? 'PAQUETE RETIRADO — INICIAR ENVÍO'
                      : viajeActual.tipoServicio === 'MANDADO'
                      ? 'COMPRA REALIZADA — IR A ENTREGAR'
                      : 'INICIAR VIAJE (PASAJERO A BORDO)'}
                  </button>
                )
              )}

              {viajeActual.estado === 'EN_CURSO' && (
                <button
                  onClick={abrirModalFinalizar}
                  disabled={actionLoading}
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl disabled:opacity-50 text-sm transition-colors cursor-pointer chofer-monto-clave"
                >
                  {viajeActual.tipoServicio === 'ENVIO'
                    ? 'FINALIZAR ENVÍO'
                    : viajeActual.tipoServicio === 'MANDADO'
                    ? 'FINALIZAR MANDADO'
                    : 'FINALIZAR VIAJE'}{' '}
                  (${Number(precioActual).toLocaleString('es-AR')})
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setAveriaMotivo('Pinchadura');
                  setModalAveriaOpen(true);
                }}
                disabled={actionLoading}
                className="w-full py-2 px-3 rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5 shrink-0" />
                <span>Problema mecánico / Pedir reasignación</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Avería / Problema Mecánico en Viaje */}
      {modalAveriaOpen && viajeActual && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl p-5 shadow-2xl border border-amber-200 dark:border-amber-800/60 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Wrench className="w-5 h-5 text-amber-500" />
                <h3 className="font-bold text-gray-900 dark:text-white text-sm">
                  Problema mecánico / Reasignar
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalAveriaOpen(false)}
                disabled={enviandoAveria}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1 rounded-full"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-gray-600 dark:text-slate-300 leading-relaxed">
              Se enviará un aviso urgente a coordinación con tu ubicación para que reasignen este viaje a otro móvil y se pausará tu turno.
            </p>

            <div className="grid grid-cols-2 gap-2">
              {['Pinchadura', 'Falla mecánica', 'Sin batería / combustible', 'Otro inconveniente'].map(
                (motivo) => (
                  <button
                    key={motivo}
                    type="button"
                    onClick={() => setAveriaMotivo(motivo)}
                    className={`p-2.5 rounded-xl border text-xs font-bold text-left transition-colors ${
                      averiaMotivo === motivo
                        ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-500 text-amber-900 dark:text-amber-200'
                        : 'bg-gray-50 dark:bg-slate-800/60 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-300'
                    }`}
                  >
                    {motivo}
                  </button>
                )
              )}
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={enviandoAveria}
                onClick={() => setModalAveriaOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-200 font-bold text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={enviandoAveria}
                onClick={async () => {
                  setEnviandoAveria(true);
                  try {
                    const res = await choferService.enviarAlertaSos({
                      viajeId: viajeActual.id,
                      lat: latestCoords?.lat,
                      lon: latestCoords?.lon,
                      mensaje: `⚠️ AVERÍA EN VIAJE (${averiaMotivo}): El chofer solicita reasignación urgente del móvil.`,
                      silenciosa: false,
                      tipoAlerta: 'AVERIA',
                    });
                    if (!res?.success) {
                      toast.error(res?.message || 'No se pudo enviar el aviso. Llamá a la central.');
                      return;
                    }
                    choferService
                      .togglePausa(true, `Avería: ${averiaMotivo}`, user?.chofer?.id)
                      .catch(() => {});
                    setModalAveriaOpen(false);
                    toast.success('Aviso enviado a coordinación para reasignar el viaje.', {
                      duration: 6000,
                    });
                  } catch {
                    toast.error('No se pudo enviar el aviso. Llamá a la central.');
                  } finally {
                    setEnviandoAveria(false);
                  }
                }}
                className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold text-xs transition-colors"
              >
                {enviandoAveria ? 'Enviando...' : 'Avisar y pedir móvil'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal para Pausar Turno (Almuerzo / Baño / Combustible) */}
      {isPausaModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl p-5 shadow-2xl border border-transparent dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Coffee className="w-5 h-5 text-amber-500" />
                <h3 className="font-bold text-gray-800 dark:text-white text-sm">Pausar Turno Temporalmente</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsPausaModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1 rounded-full"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-gray-600 dark:text-slate-300">
              Seleccioná el motivo de tu descanso. Tu turno y odómetro seguirán activos, pero no te asignaremos viajes hasta que reanudes:
            </p>

            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Almorzar / Comer', icon: '🍔', motivo: 'Almuerzo' },
                { label: 'Baño / Refrigerio', icon: '🚻', motivo: 'Baño' },
                { label: 'Cargar GNC / Nafta', icon: '⛽', motivo: 'Combustible' },
                { label: 'Pausa por lluvia', icon: '🌧️', motivo: 'Lluvia' },
              ].map((item) => (
                <button
                  key={item.motivo}
                  type="button"
                  disabled={pausandoTurno}
                  onClick={() => handleTogglePausa(true, item.motivo)}
                  className="p-3 rounded-xl border border-gray-200 dark:border-slate-800 bg-gray-50 dark:bg-slate-800/60 hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-left transition-all flex flex-col gap-1 cursor-pointer"
                >
                  <span className="text-2xl">{item.icon}</span>
                  <span className="text-xs font-bold text-gray-800 dark:text-slate-200 leading-tight">
                    {item.label}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setIsPausaModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-500 hover:text-gray-700 dark:hover:text-slate-300 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal para Finalizar Viaje y Elegir Método de Pago */}
      {modalFinalizarViaje && viajeActual && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-md shadow-2xl border border-gray-100 dark:border-slate-800 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <CheckCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-gray-900 dark:text-white">Finalizar Viaje</h3>
                  <p className="text-xs text-gray-500 dark:text-slate-400">Seleccioná cómo abonó el pasajero</p>
                </div>
              </div>
              <button
                onClick={() => setModalFinalizarViaje(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Resumen del viaje con Comparativa de Kilómetros y Recálculo por GPS */}
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-4 border border-slate-100 dark:border-slate-800 space-y-3">
              {/* Kilómetros: Estimados vs GPS Real */}
              <div className="grid grid-cols-2 gap-2 pb-2.5 border-b border-slate-200/60 dark:border-slate-700/60 text-xs">
                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-gray-150 dark:border-slate-800">
                  <span className="text-gray-400 dark:text-slate-500 block text-[10px] uppercase font-bold">Km Estimados</span>
                  <p className="font-extrabold text-sm text-slate-800 dark:text-slate-200 mt-0.5">
                    {distEstimadaChofer > 0 ? `${distEstimadaChofer.toFixed(1)} km` : '—'}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-gray-150 dark:border-slate-800">
                  <span className="text-gray-400 dark:text-slate-500 block text-[10px] uppercase font-bold">Km Reales (GPS)</span>
                  <p className={`font-extrabold text-sm mt-0.5 ${
                    distGpsRealChofer > (distEstimadaChofer + 0.3)
                      ? 'text-amber-600 dark:text-amber-400 font-black'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}>
                    {distGpsRealChofer.toFixed(1)} km
                  </p>
                </div>
              </div>

              {/* Aviso si el viaje se cortó antes del destino (ej. barro, lluvia o descenso anticipado) */}
              {esViajeCortadoAntesChofer && (
                <div className="p-2.5 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 rounded-xl text-xs text-sky-900 dark:text-sky-200 space-y-1">
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-sky-600" />
                    <span>Viaje finalizado antes del destino (-{(distEstimadaChofer - distGpsRealChofer).toFixed(1)} km)</span>
                  </p>
                  <p className="text-[10px] text-sky-800 dark:text-sky-300 leading-tight">
                    Tarifa recalculada automáticamente según los {distGpsRealChofer.toFixed(1)} km reales recorridos con el pasajero.
                  </p>
                </div>
              )}

              {/* Aviso si se detectó desvío o mayor recorrido */}
              {distGpsRealChofer > (distEstimadaChofer + 0.3) && (
                <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl text-xs text-amber-800 dark:text-amber-300 space-y-1">
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                    <span>Mayor recorrido detectado (+{(distGpsRealChofer - distEstimadaChofer).toFixed(1)} km)</span>
                  </p>
                  <p className="text-[10px] text-amber-700 dark:text-amber-400 leading-tight">
                    Por desvío, calles cortadas o paradas no programadas, podés optar por cobrar la tarifa calculada con el GPS real.
                  </p>
                </div>
              )}

              {/* Selector de tarifa final a cobrar */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-gray-700 dark:text-slate-300 block">
                  Tarifa a cobrar al pasajero:
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMontoFinalACobrar(Number(viajeActual.precio || 0))}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      (montoFinalACobrar === Number(viajeActual.precio || 0) || montoFinalACobrar === null)
                        ? 'border-emerald-500 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 ring-2 ring-emerald-500/20'
                        : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="block text-[10px] text-gray-500 dark:text-slate-400 font-medium">Pactada inicial</span>
                    <span className="text-sm font-black">${Number(viajeActual.precio || 0).toLocaleString('es-AR')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMontoFinalACobrar(precioRecalculadoGps)}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      montoFinalACobrar === precioRecalculadoGps
                        ? 'border-amber-500 bg-amber-50/80 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 ring-2 ring-amber-500/20'
                        : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="block text-[10px] text-amber-600 dark:text-amber-400 font-bold">Por GPS real</span>
                    <span className="text-sm font-black">${precioRecalculadoGps.toLocaleString('es-AR')}</span>
                  </button>
                </div>
              </div>

              <div className="flex justify-between items-center pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                <span className="text-xs font-bold text-gray-700 dark:text-slate-300">Total a cobrar:</span>
                <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                  ${(montoFinalACobrar ?? Number(viajeActual.precio || 0)).toLocaleString('es-AR')}
                </span>
              </div>
            </div>

            {/* Opciones de Método de Pago (en viajes ART no se cobra al pasajero ni se elige método) */}
            {viajeActual.artEmpresaId ? (
              <div className="p-3.5 rounded-2xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 flex items-center gap-3">
                <span className="text-xl shrink-0">🏢</span>
                <div>
                  <p className="font-bold text-sm text-amber-900 dark:text-amber-200">
                    Traslado ART — No cobrar al pasajero
                  </p>
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Se liquida directamente con {viajeActual.artEmpresa?.nombre || 'la ART'}.
                  </p>
                </div>
              </div>
            ) : (
            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-700 dark:text-slate-300 block">
                Método de Pago:
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMetodoPagoSeleccionado('EFECTIVO')}
                  className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-all ${
                    metodoPagoSeleccionado === 'EFECTIVO'
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 ring-2 ring-emerald-500/20'
                      : 'border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-300 hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-2">
                    <div className="p-2 rounded-xl bg-emerald-100/80 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                      <Banknote className="w-5 h-5" />
                    </div>
                    {metodoPagoSeleccionado === 'EFECTIVO' && (
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    )}
                  </div>
                  <div>
                    <p className="font-bold text-sm">Efectivo</p>
                    <p className="text-[11px] text-gray-500 dark:text-slate-400">Dinero en mano</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMetodoPagoSeleccionado('TRANSFERENCIA')}
                  className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-all ${
                    metodoPagoSeleccionado === 'TRANSFERENCIA'
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200 ring-2 ring-blue-500/20'
                      : 'border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-300 hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-2">
                    <div className="p-2 rounded-xl bg-blue-100/80 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                      <CreditCard className="w-5 h-5" />
                    </div>
                    {metodoPagoSeleccionado === 'TRANSFERENCIA' && (
                      <Check className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    )}
                  </div>
                  <div>
                    <p className="font-bold text-sm">Transferencia</p>
                    <p className="text-[11px] text-gray-500 dark:text-slate-400">MP / Banco</p>
                  </div>
                </button>

                {viajeActual.metodoPago === 'CUENTA_CORRIENTE' && (
                  <button
                    type="button"
                    onClick={() => setMetodoPagoSeleccionado('CUENTA_CORRIENTE')}
                    className={`col-span-2 p-3.5 rounded-2xl border text-left flex items-center justify-between transition-all ${
                      metodoPagoSeleccionado === 'CUENTA_CORRIENTE'
                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 ring-2 ring-amber-500/20'
                        : 'border-gray-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-xl">🏛️</span>
                      <div>
                        <p className="font-bold text-sm">Cuenta Corriente (No cobrar al pasajero)</p>
                        <p className="text-[11px] text-amber-700 dark:text-amber-300">Se imputa a la cuenta mensual del cliente</p>
                      </div>
                    </div>
                    {metodoPagoSeleccionado === 'CUENTA_CORRIENTE' && (
                      <Check className="w-5 h-5 text-amber-600" />
                    )}
                  </button>
                )}
              </div>

              {/* Si el pago es por Transferencia, exigir indicar a qué cuenta fue */}
              {metodoPagoSeleccionado === 'TRANSFERENCIA' && (
                <div className="p-3 bg-blue-50/80 dark:bg-blue-950/40 rounded-2xl border border-blue-200 dark:border-blue-800/60 space-y-2 animate-in fade-in">
                  <label className="text-[11px] font-bold text-blue-900 dark:text-blue-200 block">
                    ¿A qué cuenta se acreditó la transferencia? *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDestinoTransferenciaSeleccionado('CUENTA_AGENCIA')}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        destinoTransferenciaSeleccionado === 'CUENTA_AGENCIA'
                          ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                          : 'border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-900 dark:text-blue-200 hover:border-blue-400'
                      }`}
                    >
                      <p className="text-xs font-extrabold">🏦 Cuenta Agencia</p>
                      <p className={`text-[10px] mt-0.5 ${destinoTransferenciaSeleccionado === 'CUENTA_AGENCIA' ? 'text-blue-100' : 'text-blue-600 dark:text-blue-400'}`}>
                        Ingresó a la agencia
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDestinoTransferenciaSeleccionado('CUENTA_PROPIA')}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        destinoTransferenciaSeleccionado === 'CUENTA_PROPIA'
                          ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                          : 'border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-900 dark:text-blue-200 hover:border-indigo-400'
                      }`}
                    >
                      <p className="text-xs font-extrabold">📱 Cuenta Propia</p>
                      <p className={`text-[10px] mt-0.5 ${destinoTransferenciaSeleccionado === 'CUENTA_PROPIA' ? 'text-indigo-100' : 'text-indigo-600 dark:text-indigo-400'}`}>
                        Ingresó a mi cuenta
                      </p>
                    </button>
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Registro inteligente de Peajes: solo visible en viajes de larga distancia o con peajes */}
            {debeMostrarPeajes && (
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2 animate-in fade-in">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="text-base">🛣️</span>
                    <span className="text-xs font-bold text-gray-800 dark:text-slate-200">
                      Peajes abonados {esViajeLargaDistancia ? '(Larga distancia)' : '(Opcional)'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {esViajeLargaDistancia && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300">
                        Auto detectado
                      </span>
                    )}
                    {viajeActual.esArt && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300">
                        Reembolsable ART
                      </span>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-medium text-gray-500 dark:text-slate-400 block mb-1">
                      Total Peajes ($)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">$</span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={peajesInputChofer}
                        onChange={(e) => setPeajesInputChofer(e.target.value)}
                        placeholder="0.00"
                        className="w-full pl-7 pr-3 py-2 text-xs font-bold rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-medium text-gray-500 dark:text-slate-400 block mb-1">
                      Detalle / Cabinas
                    </label>
                    <input
                      type="text"
                      value={observacionesPeajeChofer}
                      onChange={(e) => setObservacionesPeajeChofer(e.target.value)}
                      placeholder="Ej: Riccheri, Olivera, Luján..."
                      className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
                {parseFloat(peajesInputChofer) > 0 && (
                  <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                    ✓ Se sumarán ${(parseFloat(peajesInputChofer) || 0).toLocaleString('es-AR')} a tu reintegro para este viaje.
                  </p>
                )}
              </div>
            )}

            {/* Botones de acción */}
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalFinalizarViaje(false)}
                className="flex-1 py-3 text-xs font-semibold text-gray-600 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={confirmarFinalizarViaje}
                disabled={actionLoading}
                className="flex-2 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md shadow-emerald-600/20 disabled:opacity-50 transition-all flex items-center justify-center gap-1.5"
              >
                {actionLoading ? 'Finalizando...' : 'Confirmar y Finalizar'}
              </button>
            </div>

            {/* El pasajero no pagó: queda registrado como IMPAGO para que lo resuelva el dueño */}
            {!viajeActual.artEmpresaId && viajeActual.metodoPago !== 'CUENTA_CORRIENTE' && (
              <button
                type="button"
                onClick={abrirModalImpago}
                disabled={actionLoading}
                className="w-full py-2.5 text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-xl transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>El pasajero no pagó</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Modal Viaje Impago */}
      {modalImpagoOpen && viajeActual && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-md shadow-2xl border border-gray-100 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-gray-900 dark:text-white">Viaje impago</h3>
                  <p className="text-xs text-gray-500 dark:text-slate-400">
                    ${Number(montoFinalACobrar ?? viajeActual.precio ?? 0).toLocaleString('es-AR')} sin cobrar
                  </p>
                </div>
              </div>
              <button
                onClick={() => setModalImpagoOpen(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-gray-700 dark:text-slate-300">¿Qué pasó?</p>
              {[
                { value: 'SE_ESCAPO' as const, label: 'Se bajó y salió corriendo' },
                { value: 'NO_VOLVIO' as const, label: 'Se bajó a buscar la plata y no volvió' },
                { value: 'OTRO' as const, label: 'Otro motivo' },
              ].map((op) => (
                <button
                  key={op.value}
                  type="button"
                  onClick={() => setImpagoMotivo(op.value)}
                  className={`w-full p-3 rounded-xl border text-left text-sm font-semibold transition-all ${
                    impagoMotivo === op.value
                      ? 'border-red-600 bg-red-600 text-white'
                      : 'border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/60 text-gray-800 dark:text-slate-200 hover:border-red-300'
                  }`}
                >
                  {op.label}
                </button>
              ))}
            </div>

            <textarea
              value={impagoObservaciones}
              onChange={(e) => setImpagoObservaciones(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder={impagoMotivo === 'OTRO' ? 'Contá qué pasó (obligatorio)' : 'Detalles para el dueño (opcional)'}
              className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-red-500"
            />

            <p className="text-[11px] text-gray-500 dark:text-slate-400 leading-snug">
              Queda registrado para que lo revise el dueño. Mientras tanto este viaje no se liquida: no pagás comisión
              ni se te cuenta como ganancia. Volvés a la Tabla en el puesto #1 para salir primero.
            </p>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setModalImpagoOpen(false);
                  setModalFinalizarViaje(true);
                }}
                className="flex-1 py-3 text-xs font-semibold text-gray-600 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={confirmarViajeImpago}
                disabled={actionLoading || !impagoMotivo}
                className="flex-2 py-3 px-4 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl disabled:opacity-50 transition-all"
              >
                {actionLoading ? 'Registrando...' : 'Registrar como impago'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal para Agregar Parada Intermedia desde App del Chofer */}
      {isAddStopModalOpenChofer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 border border-gray-200 dark:border-slate-800 shadow-2xl space-y-4 animate-scale-up">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2 text-amber-600">
                <Plus className="w-5 h-5" />
                <h3 className="font-bold text-base text-slate-900 dark:text-white">Agregar Parada Intermedia</h3>
              </div>
              <button
                onClick={() => setIsAddStopModalOpenChofer(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Ingresá la dirección de la parada solicitada por el pasajero o desvío. La tarifa del viaje se recalculará automáticamente y se sincronizará con la app del cliente.
            </p>

            <div className="relative">
              <div className="relative">
                <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-500">
                  <MapPin className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  value={nuevaParadaDireccionChofer}
                  onChange={(e) => {
                    setNuevaParadaDireccionChofer(e.target.value);
                    setIsNuevaParadaSelectedChofer(false);
                    setNuevaParadaCoordsChofer(null);
                  }}
                  placeholder="Dirección de la parada (Ej: Av. Mitre 250)"
                  className="w-full pl-10 pr-9 p-3 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 font-medium placeholder-gray-400"
                  autoFocus
                />
                {isSearchingParadaChofer && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-amber-600"></div>
                  </div>
                )}
              </div>

              {/* Lista flotante de sugerencias encontradas desde Maps */}
              {nuevaParadaSuggestionsChofer.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-2xl z-50 max-h-52 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-800">
                  {nuevaParadaSuggestionsChofer.map((sug, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setNuevaParadaDireccionChofer(sug.display_name);
                        setNuevaParadaCoordsChofer({ lat: parseFloat(sug.lat), lon: parseFloat(sug.lon) });
                        setIsNuevaParadaSelectedChofer(true);
                        setNuevaParadaSuggestionsChofer([]);
                      }}
                      className="w-full text-left p-3 text-xs hover:bg-amber-50/50 dark:hover:bg-slate-800 flex items-start gap-2.5 transition-colors group"
                    >
                      <MapPin className="w-3.5 h-3.5 text-amber-500 mt-0.5 shrink-0 group-hover:scale-110 transition-transform" />
                      <div className="flex-1 min-w-0">
                        <span className="font-semibold text-slate-800 dark:text-slate-100 block truncate">
                          {sug.display_name.split(',')[0]}
                        </span>
                        <span className="text-[10px] text-slate-400 dark:text-slate-400 block truncate">
                          {sug.display_name.split(',').slice(1).join(',').trim()}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {nuevaParadaCoordsChofer && (
                <div className="mt-2 flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/60">
                  <Check className="w-3.5 h-3.5" />
                  <span>Dirección validada en Maps</span>
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsAddStopModalOpenChofer(false)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleAgregarParadaChofer}
                disabled={isAddingStopChofer || !nuevaParadaDireccionChofer.trim()}
                className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md"
              >
                {isAddingStopChofer ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                ) : (
                  <span>Confirmar Parada</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Calificación del Pasajero / Cliente por parte del Chofer */}
      {modalCalificarPasajeroOpen && viajeParaCalificar && (() => {
        const tipoCalifChofer = viajeParaCalificar.tipoServicio || 'VIAJE';
        const tagsCalifChofer =
          tipoCalifChofer === 'ENVIO'
            ? TAGS_CALIFICACION_ENVIO
            : tipoCalifChofer === 'MANDADO'
            ? TAGS_CALIFICACION_MANDADO
            : TAGS_CALIFICACION_PASAJERO;
        const tituloCalifChofer =
          tipoCalifChofer === 'ENVIO'
            ? `¿Cómo fue el envío para ${viajeParaCalificar.clienteNombre || 'el cliente'}?`
            : tipoCalifChofer === 'MANDADO'
            ? `¿Cómo fue el mandado para ${viajeParaCalificar.clienteNombre || 'el cliente'}?`
            : `¿Cómo fue el viaje con ${viajeParaCalificar.clienteNombre || 'el pasajero'}?`;
        const subtituloCalifChofer =
          tipoCalifChofer === 'ENVIO'
            ? 'Tu calificación ayuda a mejorar la coordinación de envíos.'
            : tipoCalifChofer === 'MANDADO'
            ? 'Tu calificación ayuda a mejorar la coordinación de mandados.'
            : 'Tu calificación ayuda a mantener la seguridad de toda la flota.';
        return (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-sm w-full p-6 border border-gray-100 dark:border-slate-800 shadow-2xl space-y-4">
            <div className="text-center space-y-1">
              <div className="w-12 h-12 mx-auto rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-500 flex items-center justify-center">
                <Star className="w-6 h-6 fill-amber-400 text-amber-400" />
              </div>
              <h3 className="font-extrabold text-base text-gray-900 dark:text-white">
                {tituloCalifChofer}
              </h3>
              <p className="text-xs text-gray-400 dark:text-slate-400">
                {subtituloCalifChofer}
              </p>
            </div>

            {/* Selector de Estrellas 1 a 5 */}
            <div className="flex items-center justify-center gap-2 py-2">
              {[1, 2, 3, 4, 5].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setCalifEstrellas(num)}
                  className="p-1 hover:scale-110 active:scale-95 transition-transform"
                >
                  <Star
                    className={`w-7 h-7 ${
                      num <= califEstrellas
                        ? 'text-amber-400 fill-amber-400'
                        : 'text-gray-300 dark:text-slate-700'
                    }`}
                  />
                </button>
              ))}
            </div>

            {/* Tags de calificación rápida */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-gray-400 dark:text-slate-500 uppercase tracking-wider block">
                Aspectos destacados:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {tagsCalifChofer.map((tag) => {
                  const isSelected = califTags.includes(tag);
                  const isConflict = tag === 'Pasajero conflictivo' || tag === 'Cliente conflictivo';
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleToggleTagCalif(tag)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition-all ${
                        isSelected
                          ? isConflict
                            ? 'bg-rose-500 text-white'
                            : 'bg-primary-600 text-white'
                          : 'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 hover:bg-gray-200'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Comentario opcional */}
            <div>
              <textarea
                value={califComentario}
                onChange={(e) => setCalifComentario(e.target.value)}
                placeholder="Comentario sobre el pasajero (opcional)..."
                rows={2}
                className="w-full p-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white resize-none"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setModalCalificarPasajeroOpen(false)}
                className="flex-1 py-2.5 bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300 font-bold rounded-xl text-xs cursor-pointer"
              >
                Omitir
              </button>
              <button
                type="button"
                onClick={handleEnviarCalificacionPasajero}
                disabled={enviandoCalif}
                className="flex-2 py-2.5 bg-primary-600 hover:bg-primary-700 text-white font-bold rounded-xl text-xs shadow-md cursor-pointer"
              >
                {enviandoCalif ? 'Guardando...' : 'Guardar Calificación'}
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Modal de Arqueo y Cierre de Turno del Chofer (por pasos) */}
      {modalArqueoCierreOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-5 sm:p-6 border border-gray-100 dark:border-slate-800 shadow-2xl space-y-4 my-8 max-h-[90vh] overflow-y-auto">
            {/* Header + indicador de pasos */}
            <div className="space-y-3 pb-3 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-base text-gray-900 dark:text-white">Fin de Turno</h3>
                    <p className="text-[11px] text-gray-500 dark:text-slate-400">
                      Paso {cierrePaso} de 3 ·{' '}
                      {cierrePaso === 1
                        ? 'Gastos y jornada'
                        : cierrePaso === 2
                        ? 'Balance y viajes'
                        : 'Confirmación final'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setModalArqueoCierreOpen(false)}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 p-1 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Barra de pasos */}
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { num: 1 as const, label: '1. Gastos' },
                  { num: 2 as const, label: '2. Balance' },
                  { num: 3 as const, label: '3. Confirmar' },
                ].map((step) => (
                  <button
                    key={step.num}
                    type="button"
                    disabled={cargandoArqueo}
                    onClick={() => setCierrePaso(step.num)}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      cierrePaso === step.num
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : cierrePaso > step.num
                        ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                        : 'bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-slate-400'
                    }`}
                  >
                    {step.label}
                  </button>
                ))}
              </div>
            </div>

            {cargandoArqueo ? (
              <div className="py-12 flex flex-col items-center justify-center space-y-2 text-xs text-gray-500">
                <div className="w-6 h-6 border-2 border-primary-600 border-t-transparent rounded-full animate-spin"></div>
                <span>Calculando balance financiero del turno...</span>
              </div>
            ) : (() => {
              const esProp = Boolean(arqueoData?.liquidacion?.esPropietario ?? arqueoData?.chofer?.esPropietario);
              const extraCombustible = Math.max(0, parseFloat(cierreCombustibleMonto) || 0);
              const extraOtros = Math.max(0, parseFloat(cierreOtrosGastosMonto) || 0);
              const brutoTurno = Number(arqueoData?.viajes?.totalBruto || 0);
              const chofer30 = esProp ? 0 : Number(arqueoData?.liquidacion?.comisionChofer || 0);
              const agencia20 = Number(arqueoData?.liquidacion?.comisionAgencia20 || 0);
              const agencia15 = Number(arqueoData?.liquidacion?.comisionAgencia15 || 0);
              const combTotal = Number(arqueoData?.gastos?.totalCombustible || 0) + extraCombustible;
              const otrosTotal = Number(arqueoData?.gastos?.totalOtrosGastos || 0) + extraOtros;
              const netoAutoLive = Math.round((brutoTurno - chofer30 - agencia20 - agencia15 - combTotal - otrosTotal) * 100) / 100;
              const efectivoEnManoLive = Math.round(
                (Number(arqueoData?.viajes?.totalEfectivo || 0) +
                  Number(arqueoData?.viajes?.totalTransferenciaPropia || 0) -
                  (Number(arqueoData?.gastos?.total || 0) + extraCombustible + extraOtros)) *
                  100
              ) / 100;
              const aRendirLive = Number(arqueoData?.liquidacion?.aRendirCentral ?? (agencia20 + agencia15));
              const gastosPrevios = Array.isArray(arqueoData?.gastos?.items) ? arqueoData.gastos.items : [];
              const viajesLista = Array.isArray(arqueoData?.viajes?.lista) ? arqueoData.viajes.lista : [];
              const inicioTurnoStr = arqueoData?.turno?.fechaInicio
                ? new Date(arqueoData.turno.fechaInicio).toLocaleTimeString('es-AR', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  })
                : null;
              const fmtArs = (n: number) =>
                `$${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

              const ejecutarCierreTurno = async () => {
                setActionLoading(true);
                try {
                  if (pendingDeltaRef.current.con > 0 || pendingDeltaRef.current.sin > 0) {
                    await choferService.actualizarKmTurno({
                      kmConPasajeroDelta: pendingDeltaRef.current.con,
                      kmSinPasajeroDelta: pendingDeltaRef.current.sin,
                      choferId: user?.chofer?.id,
                    });
                    pendingDeltaRef.current = { con: 0, sin: 0 };
                  }
                  const combNum = parseFloat(cierreCombustibleMonto) || 0;
                  const otrosNum = parseFloat(cierreOtrosGastosMonto) || 0;
                  const res = await choferService.finalizarTurno({
                    choferId: user?.chofer?.id || choferIdRef.current,
                    gastoCombustible:
                      combNum > 0 ? { monto: combNum, subtipoCombustible: cierreCombustibleSubtipo } : undefined,
                    otroGasto:
                      otrosNum > 0
                        ? { monto: otrosNum, tipo: 'OTRO', descripcion: cierreOtrosGastosDesc.trim() || undefined }
                        : undefined,
                  });
                  if (!res.success) {
                    toast.error(res.message || 'Error al cerrar turno');
                    return;
                  }
                  setModalArqueoCierreOpen(false);
                  setIsActiveState(false);
                  setAlertaViaje(null);
                  setRechazosConsecutivos(0);
                  if (lastCoordsRef.current) {
                    emitirUbicacionGps(lastCoordsRef.current[0], lastCoordsRef.current[1], 'fuera_servicio');
                  }
                  toast.success('Turno cerrado correctamente. ¡Buen descanso!');
                } finally {
                  setActionLoading(false);
                }
              };

              return (
                <>
                  {/* PASO 1: Gastos del turno + resumen rápido de jornada */}
                  {cierrePaso === 1 && (
                    <div className="space-y-4">
                      {/* Resumen rápido de unidad y kilometraje */}
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div className="p-2.5 bg-gray-50 dark:bg-slate-800 rounded-xl border border-gray-200/70 dark:border-slate-700/70">
                          <span className="text-[10px] text-gray-500 dark:text-slate-400 block uppercase font-bold">
                            Inicio
                          </span>
                          <p className="font-extrabold text-sm text-slate-900 dark:text-white">
                            {inicioTurnoStr ? `${inicioTurnoStr} hs` : 'Hoy'}
                          </p>
                        </div>
                        <div className="p-2.5 bg-gray-50 dark:bg-slate-800 rounded-xl border border-gray-200/70 dark:border-slate-700/70">
                          <span className="text-[10px] text-gray-500 dark:text-slate-400 block uppercase font-bold">
                            Viajes
                          </span>
                          <p className="font-extrabold text-sm text-emerald-600 dark:text-emerald-400">
                            {arqueoData?.viajes?.total || 0}
                          </p>
                        </div>
                        <div className="p-2.5 bg-gray-50 dark:bg-slate-800 rounded-xl border border-gray-200/70 dark:border-slate-700/70">
                          <span className="text-[10px] text-gray-500 dark:text-slate-400 block uppercase font-bold">
                            Km totales
                          </span>
                          <p className="font-extrabold text-sm text-slate-900 dark:text-white">
                            {Number(arqueoData?.turno?.kmTotalConectado ?? kmTotalConectado ?? 0).toFixed(1)}
                          </p>
                        </div>
                      </div>

                      {/* Gastos ya cargados durante el turno */}
                      {gastosPrevios.length > 0 && (
                        <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-3 border border-slate-200 dark:border-slate-700 space-y-1.5">
                          <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            Gastos ya registrados en el turno ({gastosPrevios.length}):
                          </p>
                          <div className="space-y-1 max-h-24 overflow-y-auto text-[11px]">
                            {gastosPrevios.map((g: any) => (
                              <div key={g.id} className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                                <span className="truncate">
                                  {g.tipo === 'COMBUSTIBLE'
                                    ? `⛽ ${g.subtipoCombustible || 'Combustible'}`
                                    : `🧾 ${g.descripcion || g.tipo}`}
                                </span>
                                <span className="font-bold text-slate-900 dark:text-white shrink-0 ml-2">
                                  {fmtArs(g.monto)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Carga de combustible u otros gastos olvidados */}
                      <div className="bg-amber-50/80 dark:bg-amber-950/30 rounded-2xl p-3.5 border border-amber-200 dark:border-amber-800/60 space-y-3">
                        <div>
                          <p className="text-xs font-extrabold text-amber-900 dark:text-amber-200">
                            ⛽ ¿Cargaste combustible/GNC u otro gasto que olvidaste anotar?
                          </p>
                          <p className="text-[11px] text-amber-700 dark:text-amber-400">
                            Si ya los cargaste antes, dejá estos campos vacíos y tocá Siguiente.
                          </p>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300">
                              Combustible / GNC ($)
                            </label>
                            <div className="flex gap-1 bg-white dark:bg-slate-800 p-0.5 rounded-lg border border-amber-200 dark:border-slate-700">
                              <button
                                type="button"
                                onClick={() => setCierreCombustibleSubtipo('NAFTA_GASOIL')}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer ${
                                  cierreCombustibleSubtipo === 'NAFTA_GASOIL'
                                    ? 'bg-amber-500 text-white'
                                    : 'text-gray-600 dark:text-slate-300'
                                }`}
                              >
                                Nafta/Gasoil
                              </button>
                              <button
                                type="button"
                                onClick={() => setCierreCombustibleSubtipo('GNC')}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer ${
                                  cierreCombustibleSubtipo === 'GNC'
                                    ? 'bg-amber-500 text-white'
                                    : 'text-gray-600 dark:text-slate-300'
                                }`}
                              >
                                GNC
                              </button>
                            </div>
                          </div>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={cierreCombustibleMonto}
                            onChange={(e) => setCierreCombustibleMonto(e.target.value)}
                            placeholder="0 (ej. 15000)"
                            className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-amber-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-900 dark:text-white"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 block mb-1">
                              Otros gastos ($)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={cierreOtrosGastosMonto}
                              onChange={(e) => setCierreOtrosGastosMonto(e.target.value)}
                              placeholder="0"
                              className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-amber-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 block mb-1">
                              Detalle (opcional)
                            </label>
                            <input
                              type="text"
                              value={cierreOtrosGastosDesc}
                              onChange={(e) => setCierreOtrosGastosDesc(e.target.value)}
                              placeholder="Ej: Lavado, peaje..."
                              className="w-full px-3 py-2 text-xs rounded-xl border border-amber-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-900 dark:text-white"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setModalArqueoCierreOpen(false)}
                          className="flex-1 py-3 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 font-bold rounded-xl text-xs cursor-pointer"
                        >
                          Seguir en turno
                        </button>
                        <button
                          type="button"
                          onClick={() => setCierrePaso(2)}
                          className="flex-2 py-3 bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold rounded-xl text-xs shadow-md cursor-pointer"
                        >
                          Siguiente: Ver Balance →
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASO 2: Balance financiero, medios de pago y viajes del turno */}
                  {cierrePaso === 2 && (
                    <div className="space-y-3.5">
                      {/* Ticket de Cierre de Turno */}
                      <div className="bg-slate-900 text-slate-100 rounded-2xl p-4 font-mono text-xs space-y-2 shadow-lg border border-slate-800">
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-slate-300">Bruto ({arqueoData?.viajes?.total || 0} viajes)</span>
                          <span className="font-black text-white">= {fmtArs(brutoTurno)}</span>
                        </div>
                        {!esProp && (
                          <div className="flex items-center justify-between">
                            <span className="text-emerald-300">30 % chofer</span>
                            <span className="font-bold text-emerald-300">= {fmtArs(chofer30)}</span>
                          </div>
                        )}
                        <div className="flex items-center justify-between">
                          <span className="text-amber-300">20 % agencia</span>
                          <span className="font-bold text-amber-300">= {fmtArs(agencia20)}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-amber-300">15 % agencia</span>
                          <span className="font-bold text-amber-300">= {fmtArs(agencia15)}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-rose-300">Combustible</span>
                          <span className="font-bold text-rose-300">= {fmtArs(combTotal)}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-rose-300">Otros gastos</span>
                          <span className="font-bold text-rose-300">= {fmtArs(otrosTotal)}</span>
                        </div>
                        <div className="border-t border-dashed border-slate-600 pt-2.5 mt-1 flex items-center justify-between text-base">
                          <span className="font-black text-white">Auto</span>
                          <span className="font-black text-emerald-400">= {fmtArs(netoAutoLive)}</span>
                        </div>
                      </div>

                      {/* Desglose por medio de pago */}
                      <div className="bg-gray-50 dark:bg-slate-800/60 rounded-2xl p-3.5 border border-gray-100 dark:border-slate-800 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-gray-600 dark:text-slate-300">💵 Efectivo</span>
                          <span className="font-bold text-gray-900 dark:text-white">
                            {fmtArs(arqueoData?.viajes?.totalEfectivo || 0)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-gray-600 dark:text-slate-300">🏦 Transferencia Agencia</span>
                          <span className="font-bold text-blue-700 dark:text-blue-400">
                            {fmtArs(arqueoData?.viajes?.totalTransferenciaAgencia || 0)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-gray-600 dark:text-slate-300">📱 Transferencia Propia</span>
                          <span className="font-bold text-indigo-700 dark:text-indigo-400">
                            {fmtArs(arqueoData?.viajes?.totalTransferenciaPropia || 0)}
                          </span>
                        </div>
                        {(arqueoData?.viajes?.totalCuentaCorriente || 0) > 0 && (
                          <div className="flex items-center justify-between">
                            <span className="text-gray-600 dark:text-slate-300">🏛️ Cuenta Corriente</span>
                            <span className="font-bold text-amber-700 dark:text-amber-400">
                              {fmtArs(arqueoData?.viajes?.totalCuentaCorriente || 0)}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Kilometraje del Turno */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 bg-gray-50 dark:bg-slate-800 rounded-xl border border-gray-150 dark:border-slate-800">
                          <span className="text-[10px] text-gray-400 block uppercase font-bold">Km c/ Pasajeros</span>
                          <p className="font-extrabold text-sm text-emerald-600 dark:text-emerald-400">
                            {Number(arqueoData?.turno?.kmConPasajero ?? kmConPasajero ?? 0).toFixed(1)} km
                          </p>
                        </div>
                        <div className="p-2.5 bg-gray-50 dark:bg-slate-800 rounded-xl border border-gray-150 dark:border-slate-800">
                          <span className="text-[10px] text-gray-400 block uppercase font-bold">Km Totales Turno</span>
                          <p className="font-extrabold text-sm text-slate-800 dark:text-slate-100">
                            {Number(arqueoData?.turno?.kmTotalConectado ?? kmTotalConectado ?? 0).toFixed(1)} km
                          </p>
                        </div>
                      </div>

                      {/* Lista desplegable de viajes del turno */}
                      {viajesLista.length > 0 && (
                        <div className="border border-gray-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setCierreViajesExpandidos((v) => !v)}
                            className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800/80 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            <span>Ver viajes del turno ({viajesLista.length})</span>
                            <ChevronDown
                              className={`w-4 h-4 transition-transform ${
                                cierreViajesExpandidos ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                          {cierreViajesExpandidos && (
                            <div className="max-h-40 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-800 text-[11px] bg-white dark:bg-slate-900">
                              {viajesLista.map((v: any) => (
                                <div key={v.id} className="px-3.5 py-2 flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      {v.origen} → {v.destino}
                                    </p>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                      {v.metodoPago || 'EFECTIVO'}
                                      {v.distanciaKmConPasajero ? ` · ${Number(v.distanciaKmConPasajero).toFixed(1)} km` : ''}
                                    </p>
                                  </div>
                                  <span className="font-extrabold text-emerald-600 dark:text-emerald-400 shrink-0">
                                    {fmtArs(v.precio)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setCierrePaso(1)}
                          className="flex-1 py-3 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 font-bold rounded-xl text-xs cursor-pointer"
                        >
                          ← Atrás
                        </button>
                        <button
                          type="button"
                          onClick={() => setCierrePaso(3)}
                          className="flex-2 py-3 bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold rounded-xl text-xs shadow-md cursor-pointer"
                        >
                          Siguiente: Confirmar →
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASO 3: Confirmación final de cierre */}
                  {cierrePaso === 3 && (
                    <div className="space-y-4">
                      <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500 dark:text-slate-400">Vehículo</span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {arqueoData?.vehiculo
                              ? `${arqueoData.vehiculo.patente}${arqueoData.vehiculo.modelo ? ` · ${arqueoData.vehiculo.modelo}` : ''}`
                              : 'Unidad asignada'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500 dark:text-slate-400">Total bruto ({arqueoData?.viajes?.total || 0} viajes)</span>
                          <span className="font-extrabold text-slate-900 dark:text-white">{fmtArs(brutoTurno)}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500 dark:text-slate-400">A rendir central (20% + 15%)</span>
                          <span className="font-bold text-amber-600 dark:text-amber-400">{fmtArs(aRendirLive)}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500 dark:text-slate-400">Efectivo neto en mano</span>
                          <span className="font-bold text-slate-900 dark:text-white">{fmtArs(efectivoEnManoLive)}</span>
                        </div>
                        {(extraCombustible > 0 || extraOtros > 0) && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1 text-[11px]">
                            <span className="font-bold text-amber-700 dark:text-amber-300 block">
                              Gastos nuevos a registrar al cerrar:
                            </span>
                            {extraCombustible > 0 && (
                              <div className="flex justify-between text-slate-700 dark:text-slate-300">
                                <span>⛽ {cierreCombustibleSubtipo === 'GNC' ? 'GNC' : 'Nafta/Gasoil'}</span>
                                <span className="font-bold">{fmtArs(extraCombustible)}</span>
                              </div>
                            )}
                            {extraOtros > 0 && (
                              <div className="flex justify-between text-slate-700 dark:text-slate-300">
                                <span>🧾 {cierreOtrosGastosDesc.trim() || 'Otros gastos'}</span>
                                <span className="font-bold">{fmtArs(extraOtros)}</span>
                              </div>
                            )}
                          </div>
                        )}
                        <div className="pt-2 border-t border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-between text-sm">
                          <span className="font-extrabold text-slate-900 dark:text-white">Neto Auto</span>
                          <span className="font-black text-emerald-600 dark:text-emerald-400">{fmtArs(netoAutoLive)}</span>
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 text-[11px] text-rose-800 dark:text-rose-200 leading-relaxed">
                        Al confirmar, pasarás a <strong>Fuera de línea</strong>, se guardarán los gastos ingresados y se cerrará tu turno actual.
                      </div>

                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={() => setCierrePaso(2)}
                          className="flex-1 py-3 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 font-bold rounded-xl text-xs cursor-pointer disabled:opacity-50"
                        >
                          ← Atrás
                        </button>
                        <button
                          type="button"
                          onClick={ejecutarCierreTurno}
                          disabled={actionLoading}
                          className="flex-2 py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs shadow-md shadow-rose-600/30 cursor-pointer disabled:opacity-50"
                        >
                          {actionLoading ? 'Finalizando...' : 'Confirmar Cierre de Turno'}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Modal para Iniciar Viaje Espontáneo de Calle / Taxímetro */}
      {modalViajeCalleOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 border border-gray-100 dark:border-slate-800 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Car className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-gray-900 dark:text-white">Viaje Espontáneo de Calle</h3>
                  <p className="text-xs text-gray-400 dark:text-slate-400">Modo Taxímetro Digital Inmediato</p>
                </div>
              </div>
              <button
                onClick={() => setModalViajeCalleOpen(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Selector con app o sin app */}
            <div className="grid grid-cols-2 gap-2 bg-gray-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setViajeCalleModoApp(false)}
                className={`py-2 rounded-lg transition-all cursor-pointer ${
                  !viajeCalleModoApp
                    ? 'bg-white dark:bg-slate-900 text-gray-900 dark:text-white shadow-xs'
                    : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                Pasajero Sin App
              </button>
              <button
                type="button"
                onClick={() => setViajeCalleModoApp(true)}
                className={`py-2 rounded-lg transition-all cursor-pointer ${
                  viajeCalleModoApp
                    ? 'bg-white dark:bg-slate-900 text-primary-600 dark:text-primary-400 shadow-xs'
                    : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                Pasajero Con App (PIN)
              </button>
            </div>

            <div className="space-y-3">
              {/* Origen (se completa automáticamente con la ubicación del auto) */}
              <div className="relative">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                    Lugar de Origen (donde está el auto):
                  </label>
                  <button
                    type="button"
                    onClick={() => capturarUbicacionViajeCalle(true)}
                    disabled={capturingGpsViajeCalle}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    <Crosshair className="w-3 h-3" />
                    {capturingGpsViajeCalle ? 'Ubicando...' : 'Mi ubicación actual'}
                  </button>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    value={viajeCalleOrigen}
                    onChange={(e) => {
                      setViajeCalleOrigen(e.target.value);
                      setViajeCalleOrigenSelected(false);
                      setViajeCalleOrigenCoords(null);
                    }}
                    placeholder={capturingGpsViajeCalle ? 'Obteniendo ubicación del auto...' : 'Ej: Av. Ceballos 120'}
                    className="w-full p-2.5 pr-8 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
                  />
                  {searchingViajeCalleOrigen && (
                    <div className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                  )}
                  {viajeCalleOrigenCoords && !searchingViajeCalleOrigen && (
                    <Check className="w-4 h-4 text-emerald-500 absolute right-2.5 top-1/2 -translate-y-1/2" />
                  )}
                </div>
                {viajeCalleOrigenSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-2xl z-30 max-h-40 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-800">
                    {viajeCalleOrigenSuggestions.map((sug, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setViajeCalleOrigen(sug.display_name);
                          setViajeCalleOrigenCoords({ lat: parseFloat(sug.lat), lon: parseFloat(sug.lon) });
                          setViajeCalleOrigenSelected(true);
                          setViajeCalleOrigenSuggestions([]);
                        }}
                        className="w-full text-left p-2.5 text-xs hover:bg-emerald-50/50 dark:hover:bg-slate-800 truncate cursor-pointer"
                      >
                        {sug.display_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Destino con Autocompletado de Direcciones */}
              <div className="relative">
                <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1 mb-1">
                  <Navigation className="w-3.5 h-3.5 text-rose-500" />
                  Destino (Opcional - Si no sabe, corre taxímetro):
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={viajeCalleDestino}
                    onChange={(e) => {
                      setViajeCalleDestino(e.target.value);
                      setViajeCalleDestinoSelected(false);
                      setViajeCalleDestinoCoords(null);
                      setViajeCallePrecioEstimado(null);
                      setViajeCalleCotizacionInfo(null);
                    }}
                    placeholder="Ej: Estación de tren (o en blanco)"
                    className="w-full p-2.5 pr-8 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
                  />
                  {searchingViajeCalleDestino && (
                    <div className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
                  )}
                  {viajeCalleDestinoCoords && !searchingViajeCalleDestino && (
                    <Check className="w-4 h-4 text-emerald-500 absolute right-2.5 top-1/2 -translate-y-1/2" />
                  )}
                </div>
                {viajeCalleDestinoSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-2xl z-30 max-h-40 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-800">
                    {viajeCalleDestinoSuggestions.map((sug, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setViajeCalleDestino(sug.display_name);
                          setViajeCalleDestinoCoords({ lat: parseFloat(sug.lat), lon: parseFloat(sug.lon) });
                          setViajeCalleDestinoSelected(true);
                          setViajeCalleDestinoSuggestions([]);
                        }}
                        className="w-full text-left p-2.5 text-xs hover:bg-rose-50/50 dark:hover:bg-slate-800 truncate cursor-pointer"
                      >
                        {sug.display_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {viajeCalleModoApp ? (
                <div>
                  <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 block mb-1">
                    PIN de 4 dígitos o Teléfono del Pasajero:
                  </label>
                  <input
                    type="text"
                    value={viajeCallePinPasajero}
                    onChange={(e) => setViajeCallePinPasajero(e.target.value)}
                    placeholder="Ej: 4821 o 2346554433"
                    className="w-full p-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white font-mono"
                    autoFocus
                  />
                </div>
              ) : (
                <div>
                  <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 block mb-1">
                    Identificación / Nombre del Pasajero (Opcional):
                  </label>
                  <input
                    type="text"
                    value={viajeCalleClienteNombre}
                    onChange={(e) => setViajeCalleClienteNombre(e.target.value)}
                    placeholder="Ej: Pasajero de Calle"
                    className="w-full p-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
                  />
                </div>
              )}

              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/50 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={viajeCalleConRetorno}
                  onChange={(e) => setViajeCalleConRetorno(e.target.checked)}
                  className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500"
                />
                <div>
                  <p className="font-bold text-sky-900 dark:text-sky-200">Con retorno (Ida y vuelta)</p>
                  <p className="text-[10px] text-sky-700 dark:text-sky-400">
                    Si ingresaste destino, cotiza ida y vuelta al origen.
                  </p>
                </div>
              </label>

              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl border border-emerald-200 dark:border-emerald-800/40 text-xs text-emerald-800 dark:text-emerald-300 space-y-1">
                {viajeCalleDestino.trim() && (cotizandoViajeCalle || viajeCallePrecioEstimado !== null) ? (
                  <>
                    <span className="font-bold flex items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1.5">
                        <DollarSign className="w-3.5 h-3.5" />
                        {cotizandoViajeCalle ? 'Calculando tarifa estimada...' : 'Tarifa Estimada del Viaje:'}
                      </span>
                      {!cotizandoViajeCalle && viajeCallePrecioEstimado !== null && (
                        <span className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                          ${viajeCallePrecioEstimado.toLocaleString('es-AR')}
                        </span>
                      )}
                    </span>
                    {viajeCalleCotizacionInfo?.distancia !== undefined && (
                      <p className="text-[10px] text-emerald-700 dark:text-emerald-400">
                        Distancia estimada: ~{Number(viajeCalleCotizacionInfo.distancia).toFixed(1)} km
                        {viajeCalleCotizacionInfo.tiempoEstimado
                          ? ` • ~${viajeCalleCotizacionInfo.tiempoEstimado} min`
                          : ''}
                        {' '}• También corre el taxímetro GPS por si hay desvío.
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <span className="font-bold flex items-center gap-1.5">
                      <Car className="w-3.5 h-3.5" />
                      Bajada de Bandera: ${bajadaBanderaChofer.toLocaleString('es-AR')}
                    </span>
                    <p className="text-[10px] text-emerald-700 dark:text-emerald-400">
                      El taxímetro comenzará a tarifar los kilómetros recorridos en vivo a ${valorKmChofer}/km y la central registrará el viaje automáticamente.
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalViajeCalleOpen(false)}
                className="flex-1 py-3 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 font-bold rounded-xl text-xs cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => handleIniciarViajeCalle()}
                disabled={creandoViajeCalle}
                className="flex-2 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-md shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer"
              >
                {creandoViajeCalle ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : (
                  <span>Iniciar Taxímetro</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL / BANNER DE VIAJE ART ASIGNADO POR EL DUEÑO */}
      {/* Modal de Validación de PIN de Abordaje (Estilo Uber) */}
      {isModalPinOpen && viajeActual && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-sm w-full max-h-[92vh] overflow-y-auto p-5 shadow-2xl text-center space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Key className="w-5 h-5" />
                </div>
                <div className="text-left">
                  <h3 className="text-base font-black text-slate-900 dark:text-white leading-tight">
                    Código de Abordaje
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Seguridad y validación de pasajero
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsModalPinOpen(false);
                  setPinInput('');
                  setPinError('');
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300">
              Pedile a <strong>{viajeActual.clienteNombre || 'el pasajero'}</strong> los <strong>4 números</strong> que figuran en su pantalla:
            </p>

            {/* Display de 4 casillas */}
            <div className="flex items-center justify-center gap-2.5 py-1">
              {[0, 1, 2, 3].map((index) => {
                const char = pinInput[index] || '';
                const isCurrent = pinInput.length === index;
                return (
                  <div
                    key={index}
                    className={`w-12 h-14 sm:w-14 sm:h-16 rounded-2xl flex items-center justify-center font-mono text-2xl sm:text-3xl font-black border-2 transition-all ${
                      char
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-300 shadow-sm'
                        : isCurrent
                        ? 'border-emerald-500/80 ring-2 ring-emerald-500/20 bg-slate-50 dark:bg-slate-800'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 text-slate-400'
                    }`}
                  >
                    {char ? char : <span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />}
                  </div>
                );
              })}
            </div>

            {pinError && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-700 dark:text-red-300 font-semibold animate-in shake">
                ⚠️ {pinError}
              </div>
            )}

            {/* Teclado numérico táctil integrado */}
            <div className="grid grid-cols-3 gap-2 pt-1 max-w-[260px] mx-auto">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={validatingPin}
                  onClick={() => handlePinDigit(num)}
                  className="h-12 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-mono text-xl font-bold transition-all active:scale-90 shadow-2xs"
                >
                  {num}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setPinInput('');
                  setPinError('');
                }}
                disabled={validatingPin || pinInput.length === 0}
                className="h-12 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 text-xs font-bold transition-all active:scale-90 disabled:opacity-30"
              >
                Limpiar
              </button>
              <button
                type="button"
                disabled={validatingPin}
                onClick={() => handlePinDigit('0')}
                className="h-12 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-mono text-xl font-bold transition-all active:scale-90 shadow-2xs"
              >
                0
              </button>
              <button
                type="button"
                disabled={validatingPin || pinInput.length === 0}
                onClick={handlePinDelete}
                className="h-12 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 flex items-center justify-center transition-all active:scale-90 disabled:opacity-30"
              >
                <Delete className="w-5 h-5" />
              </button>
            </div>

            {/* Botón de confirmación si completó los 4 */}
            <div className="pt-2">
              <button
                type="button"
                disabled={pinInput.length !== 4 || validatingPin}
                onClick={() => confirmarPinViaje()}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider shadow-md shadow-emerald-600/20 transition-all active:scale-95 disabled:opacity-40"
              >
                {validatingPin ? 'Validando código...' : 'Validar e Iniciar Viaje'}
              </button>
            </div>

            {/* Control de Espera debajo del PIN (con regla de 3 minutos de cortesía) */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-left">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Tiempo de espera en puerta
                </span>
                {(viajeActual.enEspera || Number(viajeActual.tiempoEsperaSegundos) > 0) && (
                  <span className="text-xs font-bold text-amber-500 dark:text-amber-400">
                    +${costoEsperaChoferLive.toLocaleString('es-AR')}
                  </span>
                )}
              </div>
              {renderEsperaControl('modal')}
            </div>
          </div>
        </div>
      )}

      {alertaViajeArtProgramado && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="bg-slate-900 border-2 border-emerald-500 text-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center gap-3 border-b border-white/10 pb-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-2xl font-black">
                🏢
              </div>
              <div>
                <span className="text-xs uppercase font-bold text-emerald-400 tracking-wider">
                  Asignación del Dueño
                </span>
                <h3 className="text-lg font-black text-white">
                  Viaje de ART / Empresa
                </h3>
              </div>
            </div>

            <div className="bg-black/50 p-4 rounded-2xl border border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs text-slate-300">
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Empresa / ART</span>
                  <span className="text-base font-bold text-white">
                    {alertaViajeArtProgramado.artNombre || 'ART Asignada'}
                  </span>
                  {alertaViajeArtProgramado.numeroSiniestro && (
                    <span className="text-xs text-emerald-400 block mt-0.5">
                      Siniestro: {alertaViajeArtProgramado.numeroSiniestro}
                    </span>
                  )}
                </div>

                {/* BADGE DE FECHA */}
                {alertaViajeArtProgramado && (
                  <span className={`text-[10px] px-2.5 py-1 rounded-full uppercase tracking-wider font-bold ${
                    obtenerEtiquetaFechaRelativa(alertaViajeArtProgramado.fecha || alertaViajeArtProgramado.fechaStr).color
                  }`}>
                    {obtenerEtiquetaFechaRelativa(alertaViajeArtProgramado.fecha || alertaViajeArtProgramado.fechaStr).texto}
                  </span>
                )}
              </div>

              {/* BLOQUE FECHA DEL TRASLADO */}
              <div className="bg-emerald-950/40 border border-emerald-500/30 p-2.5 rounded-xl text-center">
                <span className="text-[10px] uppercase font-bold text-emerald-400 block tracking-wider">
                  📅 FECHA PROGRAMADA DEL VIAJE
                </span>
                <span className="text-sm font-black text-white capitalize">
                  {formatearFechaLegible(alertaViajeArtProgramado.fecha || alertaViajeArtProgramado.fechaStr)}
                </span>
              </div>

              {/* HORARIOS */}
              <div className="grid grid-cols-2 gap-2 bg-white/5 p-3 rounded-xl border border-white/10 text-center">
                <div className="border-r border-white/10 pr-2">
                  <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wide block">
                    🚗 HORA DE SALIDA
                  </span>
                  <span className="text-2xl font-black text-amber-300">
                    {alertaViajeArtProgramado.horaSalidaChofer || '08:00'} hs
                  </span>
                  <span className="text-[9px] text-slate-400 block">
                    Debes salir a esta hora
                  </span>
                </div>

                <div className="pl-2">
                  <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wide block">
                    🏥 HORA TURNO
                  </span>
                  <span className="text-2xl font-black text-emerald-300">
                    {alertaViajeArtProgramado.horaTurno || '10:00'} hs
                  </span>
                  <span className="text-[9px] text-slate-400 block">
                    Turno en origen
                  </span>
                </div>
              </div>

              <div className="text-xs space-y-1 text-slate-300">
                <div>👤 <strong>Pasajero:</strong> {alertaViajeArtProgramado.clienteNombre}</div>
                <div>📍 <strong>Origen:</strong> {alertaViajeArtProgramado.origen}</div>
                <div>🏁 <strong>Destino:</strong> {alertaViajeArtProgramado.destino}</div>
                {alertaViajeArtProgramado.precioChofer && (
                  <div className="pt-1 flex items-center justify-between text-slate-400">
                    <span>Paga Chofer:</span>
                    <span className="text-emerald-400 font-black text-base">
                      ${Number(alertaViajeArtProgramado.precioChofer).toLocaleString('es-AR')}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => {
                    const v = alertaViajeArtProgramado.viaje || alertaViajeArtProgramado;
                    aceptarViajeArt(v);
                  }}
                  className="flex-1 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-950 transition-all active:scale-95 disabled:opacity-50"
                >
                  ✅ Aceptar Viaje
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => {
                    const v = alertaViajeArtProgramado.viaje || alertaViajeArtProgramado;
                    rechazarViajeArt(v);
                  }}
                  className="py-3 px-4 rounded-xl bg-red-600/80 hover:bg-red-600 text-white font-black text-xs uppercase tracking-wider shadow-lg transition-all active:scale-95 disabled:opacity-50"
                >
                  ❌ Rechazar
                </button>
              </div>

              {/* Botón directo si el viaje es para hoy o ya es la hora */}
              {obtenerEtiquetaFechaRelativa(alertaViajeArtProgramado.fecha || alertaViajeArtProgramado.fechaStr).dias === 0 && (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={async () => {
                    const v = alertaViajeArtProgramado.viaje || alertaViajeArtProgramado;
                    if (v?.estado === 'PENDIENTE') {
                      await aceptarViajeArt(v);
                    } else {
                      setAlertaViajeArtProgramado(null);
                    }
                    iniciarViajeArt(v);
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-md transition-all active:scale-95 flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Car className="w-4 h-4" />
                  <span>🚗 Aceptar e Iniciar Salida Ahora</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE ALERTA: HORA DE SALIDA DE VIAJE ART ALCANZADA (NOTIFICACIÓN RECORDATORIA) */}
      {alertaRecordatorioSalidaArt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in">
          <div className="bg-slate-900 border-2 border-amber-400 text-white rounded-3xl max-w-md w-full p-6 shadow-2xl shadow-amber-950/80 space-y-4 animate-in zoom-in-95">
            {/* ENCABEZADO CON CAMPANA / RELOJ PULSANTE */}
            <div className="flex items-center gap-3 border-b border-white/10 pb-3">
              <div className="relative shrink-0">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center text-2xl font-black animate-bounce">
                  ⏰
                </div>
                <div className="w-3 h-3 rounded-full bg-amber-400 absolute -top-1 -right-1 animate-ping"></div>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] uppercase font-black text-amber-400 tracking-wider block">
                  ¡RECORDATORIO DE SALIDA!
                </span>
                <h3 className="text-lg font-black text-white">
                  Llegó el horario de salir
                </h3>
              </div>
            </div>

            {/* CONTENIDO DEL VIAJE */}
            <div className="bg-black/50 p-4 rounded-2xl border border-amber-400/30 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Empresa / ART</span>
                  <span className="text-base font-bold text-emerald-400">
                    🏢 {alertaRecordatorioSalidaArt.artEmpresa?.nombre || alertaRecordatorioSalidaArt.artNombre || 'ART Asignada'}
                  </span>
                </div>
                {alertaRecordatorioSalidaArt.numeroSiniestro && (
                  <span className="text-xs bg-white/10 text-slate-300 px-2 py-0.5 rounded-md font-medium">
                    Sin: {alertaRecordatorioSalidaArt.numeroSiniestro}
                  </span>
                )}
              </div>

              {/* HORARIO DESTACADO */}
              <div className="grid grid-cols-2 gap-2 bg-amber-950/30 p-2.5 rounded-xl border border-amber-500/30 text-center">
                <div className="border-r border-amber-500/20 pr-2">
                  <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wide block">
                    🚗 SALIDA ACORDADA
                  </span>
                  <span className="text-2xl font-black text-amber-300">
                    {alertaRecordatorioSalidaArt.horaSalidaChofer || '08:00'} hs
                  </span>
                </div>
                <div className="pl-2">
                  <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wide block">
                    🏥 HORA TURNO
                  </span>
                  <span className="text-2xl font-black text-emerald-300">
                    {alertaRecordatorioSalidaArt.horaTurno || '10:00'} hs
                  </span>
                </div>
              </div>

              {/* DETALLES PASAJERO Y DIRECCIÓN */}
              <div className="text-xs space-y-1.5 text-slate-300">
                <div className="flex items-center justify-between">
                  <span>👤 Pasajero: <strong className="text-white">{alertaRecordatorioSalidaArt.clienteNombre}</strong></span>
                  {alertaRecordatorioSalidaArt.clienteTelefono && (
                    <a
                      href={`tel:${alertaRecordatorioSalidaArt.clienteTelefono}`}
                      className="text-emerald-400 hover:underline font-bold text-[11px] flex items-center gap-1"
                    >
                      📞 {alertaRecordatorioSalidaArt.clienteTelefono}
                    </a>
                  )}
                </div>
                <div>📍 <strong>Origen:</strong> {alertaRecordatorioSalidaArt.origen}</div>
                <div>🏁 <strong>Destino:</strong> {alertaRecordatorioSalidaArt.destino}</div>
                {alertaRecordatorioSalidaArt.observaciones && (
                  <div className="text-[11px] text-amber-200/90 italic bg-white/5 p-2 rounded-lg">
                    ⚠️ {alertaRecordatorioSalidaArt.observaciones}
                  </div>
                )}
              </div>
            </div>

            {/* BOTONES DE ACCIÓN */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const viaje = alertaRecordatorioSalidaArt.viaje || alertaRecordatorioSalidaArt;
                  setAlertaRecordatorioSalidaArt(null);
                  iniciarViajeArt(viaje);
                }}
                disabled={actionLoading}
                className="w-full py-3.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm uppercase tracking-wider shadow-lg shadow-amber-950/50 transition-all active:scale-95 flex items-center justify-center gap-2"
              >
                <Car className="w-5 h-5" />
                <span>🚗 Iniciar Viaje / Estoy saliendo ahora</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const id = alertaRecordatorioSalidaArt.id || alertaRecordatorioSalidaArt.viajeId;
                    if (id) {
                      recordatoriosSalidaNotificadosRef.current[id] = Date.now() + 5 * 60 * 1000;
                    }
                    setAlertaRecordatorioSalidaArt(null);
                    toast('⏱️ Te volveremos a avisar en 5 minutos');
                  }}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs uppercase tracking-wider border border-white/10 transition-colors"
                >
                  ⏱️ En 5 min
                </button>
                <button
                  type="button"
                  onClick={() => setAlertaRecordatorioSalidaArt(null)}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 font-bold text-xs uppercase tracking-wider border border-white/10 transition-colors"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DETALLES COMPLETOS DEL TRASLADO ART */}
      {modalDetalleArt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in">
          <div className="bg-slate-900 border border-emerald-500/50 text-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold">
                  🏢
                </div>
                <div>
                  <h3 className="text-base font-black text-white">
                    {modalDetalleArt.artEmpresa?.nombre || 'Traslado ART'}
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Fecha: {formatearFechaLegible(modalDetalleArt.fecha)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalDetalleArt(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-slate-300 flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 bg-black/40 p-4 rounded-2xl border border-white/5 text-xs text-slate-300">
              {modalDetalleArt.numeroSiniestro && (
                <div>
                  <span className="text-slate-400 font-bold block text-[10px] uppercase">Número de Siniestro</span>
                  <span className="text-sm font-bold text-white">{modalDetalleArt.numeroSiniestro}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 bg-white/5 p-2.5 rounded-xl text-center">
                <div>
                  <span className="text-[10px] font-bold text-amber-400 uppercase block">Hora Salida</span>
                  <span className="text-lg font-black text-amber-300">{modalDetalleArt.horaSalidaChofer || '08:00'} hs</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-emerald-400 uppercase block">Hora Turno</span>
                  <span className="text-lg font-black text-emerald-300">{modalDetalleArt.horaTurno || '10:00'} hs</span>
                </div>
              </div>

              <div>
                <span className="text-slate-400 font-bold block text-[10px] uppercase">Pasajero</span>
                <span className="text-sm font-bold text-white block">{modalDetalleArt.clienteNombre}</span>
                {modalDetalleArt.clienteTelefono && (
                  <a
                    href={`tel:${modalDetalleArt.clienteTelefono}`}
                    className="inline-flex items-center gap-1.5 text-emerald-400 hover:underline font-semibold mt-1"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Llamar: {modalDetalleArt.clienteTelefono}</span>
                  </a>
                )}
              </div>

              <div>
                <span className="text-slate-400 font-bold block text-[10px] uppercase">Origen (Retiro)</span>
                <span className="text-white block mt-0.5">{modalDetalleArt.origen}</span>
              </div>

              <div>
                <span className="text-slate-400 font-bold block text-[10px] uppercase">Destino (Clínica / Centro)</span>
                <span className="text-white block mt-0.5">{modalDetalleArt.destino}</span>
              </div>

              {modalDetalleArt.precio && (
                <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                  <span className="text-slate-400">Paga Chofer por viaje:</span>
                  <span className="text-emerald-400 font-black text-base">
                    ${Number(modalDetalleArt.precio).toLocaleString('es-AR')}
                  </span>
                </div>
              )}

              {modalDetalleArt.observaciones && (
                <div className="bg-amber-500/10 border border-amber-500/20 text-amber-200 p-2.5 rounded-xl">
                  <strong className="block text-[10px] uppercase text-amber-400">Observaciones del Dueño:</strong>
                  <span>{modalDetalleArt.observaciones}</span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  const v = modalDetalleArt;
                  setModalDetalleArt(null);
                  iniciarViajeArt(v);
                }}
                disabled={actionLoading}
                className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all"
              >
                <Car className="w-4 h-4" />
                <span>🚗 Marcar que estoy saliendo</span>
              </button>
              <button
                type="button"
                onClick={() => setModalDetalleArt(null)}
                className="w-full py-2 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 font-bold text-xs uppercase tracking-wider"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal para Cargar Pedido Propio / Reserva Propia */}
      <ChoferPedidoPropioModal
        isOpen={modalPedidoPropioOpen}
        onClose={() => {
          setModalPedidoPropioOpen(false);
          setEditingReservaPropia(null);
        }}
        initialMode={pedidoPropioInitialMode}
        editingReserva={editingReservaPropia}
      />
    </div>
  );
}
