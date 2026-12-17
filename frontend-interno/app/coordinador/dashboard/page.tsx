'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { io, Socket } from 'socket.io-client';
import { coordinadorDashboardService, clienteAuthService, choferService, vehiculoService, artEmpresaService, getSocketUrl } from '@/lib/api';
import { getArtColorClasses } from '@/lib/artColorUtils';
import { buildGoogleMapsUrl, isSharedLocationText } from '@/lib/mapsLinkUtils';
import { ArtEmpresa, CotizacionLargaDistancia } from '@/types';
import { useAppTracking } from '@/hooks/useAppTracking';
import LogoBruno from '@/components/LogoBruno';
import HelpGuideButton from '@/components/HelpGuideButton';
import CoordinadorLargaDistanciaModal from '@/components/coordinador/CoordinadorLargaDistanciaModal';
import AccesoClienteModal from '@/components/coordinador/AccesoClienteModal';
import CargosPasajerosModal from '@/components/CargosPasajerosModal';
import OrdenTablaChoferesModal from '@/components/coordinador/OrdenTablaChoferesModal';
import ChoferViajesModal from '@/components/coordinador/ChoferViajesModal';
import EnviarMensajeChoferesModal, { type RespuestaChoferItem } from '@/components/coordinador/EnviarMensajeChoferesModal';
import {
  compararPorNumeroChofer,
  estadoOperativoChofer,
  infoEstadoChofer,
  prefijoMovil,
  LEYENDA_ESTADOS_CHOFER,
} from '@/lib/choferEstadoUtils';
import { 
  Car, 
  Shield,
  Clock, 
  Calendar, 
  MapPin, 
  Plus, 
  Users, 
  AlertCircle,
  Search,
  Filter,
  Bell,
  TrendingUp,
  DollarSign,
  Phone,
  Mail,
  MapPin as LocationIcon,
  AlertTriangle,
  LogOut,
  User,
  Loader2,
  CheckCircle2,
  X,
  PanelRight,
  Zap,
  Sparkles,
  ArrowRight,
  MessageSquare,
  Send,
  Download,
  Eye,
  RotateCcw,
  FileText,
  XCircle,
  History,
  Volume2,
  VolumeX,
  ArrowLeftRight,
  Printer,
  CloudRain,
  Moon,
  Sun,
  ShieldAlert,
  HelpCircle,
  Check,
  Power,
  Pencil,
  Trash2,
  Route,
  Building2
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';

/**
 * Formatea una sugerencia de dirección de Nominatim de forma limpia y concisa.
 * Preserva la altura/número que el usuario haya escrito si la base cartográfica solo tiene la calle.
 */
function formatCleanAddress(sug: any, userInput?: string): { mainText: string; secondaryText: string; fullAddress: string } {
  if (!sug) return { mainText: '', secondaryText: '', fullAddress: '' };

  if ((sug.place_id || sug.provider === 'google' || sug.confirmada || sug.lugar || sug.address?.amenity || !sug.address) && sug.display_name) {
    const partes = String(sug.display_name)
      .split(',')
      .map((p: string) => p.trim())
      .filter(Boolean);
    const mainText = partes[0] || String(sug.display_name);
    const secondaryText = partes.slice(1).join(', ');
    return {
      mainText,
      secondaryText,
      fullAddress: String(sug.display_name),
    };
  }

  const addr = sug.address || {};

  // 1. Nombre de la calle principal
  let street = addr.road || addr.pedestrian || addr.street || sug.name || '';
  if (!street && sug.display_name) {
    street = sug.display_name.split(',')[0].trim();
  }

  // 2. Extraer número de puerta: primero de Nominatim, si no del texto que escribió el usuario
  // (no extraer número si se trata de una intersección o de una calle numerada sin altura como "Calle 21")
  let number = addr.house_number || '';
  const userTrim = (userInput || '').trim();
  const isIntersection =
    Boolean(sug.isIntersection) ||
    /\s+(?:y|e|esq\.?|esquina)\s+|\s*[\/&]\s*/i.test(street) ||
    /\s+(?:y|e|esq\.?|esquina)\s+|\s*[\/&]\s*/i.test(userTrim);
  const isNumberedStreetOnly = /^(?:calle|c\.?|av\.?|avenida|ruta|rn|rp)\s+\d{1,4}(?:\s*,.*)?$/i.test(userTrim);
  if (!number && userTrim && !isIntersection && !isNumberedStreetOnly) {
    const numMatch = userTrim.match(/\s+(?:al\s+)?(\d{1,5})(?:\s*,.*)?$/i);
    if (numMatch) {
      number = numMatch[1];
    }
  }

  // Verificar si la calle ya incluye el número para no duplicar
  const streetHasNumber = /\b\d{1,5}\b/.test(street);
  const streetWithNumber = streetHasNumber || !number ? street : `${street} ${number}`;

  // 3. Barrio y Ciudad
  const barrio = addr.neighbourhood || addr.suburb || addr.quarter || addr.residential || '';
  const city = addr.city || addr.town || addr.village || addr.municipality || 'Chivilcoy';

  const secondaryParts: string[] = [];
  if (barrio && barrio.toLowerCase() !== city.toLowerCase()) {
    secondaryParts.push(barrio);
  }
  if (city) {
    secondaryParts.push(city);
  }
  const secondaryText = secondaryParts.join(', ');

  // Dirección concisa y amigable para el input
  const fullAddress = city
    ? `${streetWithNumber}, ${city}`
    : streetWithNumber;

  return {
    mainText: streetWithNumber,
    secondaryText,
    fullAddress
  };
}

const soloNumeros = (val: string) => val.replace(/\D/g, '');
const soloLetras = (val: string) =>
  val.replace(/[^a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]/g, '');

export default function CoordinadorDashboard() {
  const { user, logout } = useAuth();
  const router = useRouter();
  useAppTracking('COORDINADOR_DASHBOARD_ACCESS');
  
  const ITEMS_PER_PAGE = 50;
  const [activeTab, setActiveTab] = useState('en-curso');
  const [searchTerm, setSearchTerm] = useState('');
  const [filtroFecha, setFiltroFecha] = useState('');
  const [filtroMovil, setFiltroMovil] = useState('');
  const filtroFechaRef = useRef('');
  const filtroMovilRef = useRef('');
  const [currentPage, setCurrentPage] = useState(1);
  const [choferesConectados, setChoferesConectados] = useState<any[]>([]);
  const [todosLosChoferes, setTodosLosChoferes] = useState<any[]>([]);
  const [choferViajesModal, setChoferViajesModal] = useState<any | null>(null);
  const [todosLosVehiculos, setTodosLosVehiculos] = useState<any[]>([]);

  // 1. Alarma Acústica y Visual en Central para Nuevos Pedidos
  const [sonidoAlarmaHabilitado, setSonidoAlarmaHabilitado] = useState(true);
  const sonidoAlarmaRef = useRef(true);
  const [alertaNuevoViajeBanner, setAlertaNuevoViajeBanner] = useState<any>(null);
  const viajesSinAsignarIdsRef = useRef<Set<string>>(new Set());
  const primeraCargaSinAsignarRef = useRef(true);

  // Estado de Atención de la Central (Abierta / Pausada por tormenta, calles intransitables, etc.)
  const [agenciaAbierta, setAgenciaAbierta] = useState<boolean>(true);
  const [mensajeCierre, setMensajeCierre] = useState<string>(
    '⛈️ Por tormenta fuerte y calles temporalmente intransitables, el servicio se encuentra momentáneamente pausado por seguridad. Retomaremos a la brevedad.'
  );
  const [cierreAutomaticoFiestas, setCierreAutomaticoFiestas] = useState<boolean>(true);
  const [isEstadoCentralModalOpen, setIsEstadoCentralModalOpen] = useState<boolean>(false);
  const [isGuardandoEstadoCentral, setIsGuardandoEstadoCentral] = useState<boolean>(false);

  // Solicitudes activas de atención humana en WhatsApp (con cronómetro de 10 min)
  const [solicitudesAtencion, setSolicitudesAtencion] = useState<Array<{
    telefono: string;
    nombre: string;
    mensaje?: string;
    expiraAt: number;
  }>>([]);
  const socketRef = useRef<Socket | null>(null);

  // Cotizaciones de Larga Distancia (>= 20 km) pendientes de precio
  const [cotizacionesLargaDistancia, setCotizacionesLargaDistancia] = useState<CotizacionLargaDistancia[]>([]);
  const [isLargaDistanciaModalOpen, setIsLargaDistanciaModalOpen] = useState(false);
  const [isMensajeChoferesOpen, setIsMensajeChoferesOpen] = useState(false);
  const [respuestasChoferes, setRespuestasChoferes] = useState<RespuestaChoferItem[]>([]);
  const [respuestasSinLeer, setRespuestasSinLeer] = useState(0);

  // 2. Carga Ultrarrápida Express (< 5s - Atajo F2)
  const [isExpressModalOpen, setIsExpressModalOpen] = useState(false);
  const [expressData, setExpressData] = useState({
    telefono: '',
    nombre: '',
    apellido: '',
    origen: '',
    destino: '',
    precio: '',
    choferId: '',
    observaciones: '',
    prioridad: 'NORMAL' as 'BAJA' | 'NORMAL' | 'ALTA' | 'URGENTE',
    artEmpresaId: '',
    numeroSiniestro: '',
    esViajeLocal: true,
    cobrarDesdeBase: false
  });
  const [artList, setArtList] = useState<ArtEmpresa[]>([]);
  const [predictiveSuggestions, setPredictiveSuggestions] = useState<any[]>([]);
  const [selectedPredictiveClient, setSelectedPredictiveClient] = useState<any>(null);
  const [creandoViajeExpress, setCreandoViajeExpress] = useState(false);
  const [expressOrigenSuggestions, setExpressOrigenSuggestions] = useState<any[]>([]);
  const [expressDestinoSuggestions, setExpressDestinoSuggestions] = useState<any[]>([]);
  const [isExpressOrigenSelected, setIsExpressOrigenSelected] = useState(false);
  const [isExpressDestinoSelected, setIsExpressDestinoSelected] = useState(false);
  const [expressOrigenCoords, setExpressOrigenCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [expressDestinoCoords, setExpressDestinoCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [buscandoExpressOrigen, setBuscandoExpressOrigen] = useState(false);
  const [buscandoExpressDestino, setBuscandoExpressDestino] = useState(false);
  const [distanciaExpressEstimada, setDistanciaExpressEstimada] = useState<number | null>(null);
  const [calculandoPrecioExpress, setCalculandoPrecioExpress] = useState(false);

  // 4. Reasignación Rápida de Móvil en Caliente (1 clic)
  const [isReassignModalOpen, setIsReassignModalOpen] = useState(false);
  const [viajeAReasignar, setViajeAReasignar] = useState<any>(null);
  const [nuevoChoferIdReasignar, setNuevoChoferIdReasignar] = useState('');
  const [motivoReasignar, setMotivoReasignar] = useState('Desperfecto mecánico / Pinchadura');
  const [otroMotivoReasignar, setOtroMotivoReasignar] = useState('');
  const [reasignandoEnCaliente, setReasignandoEnCaliente] = useState(false);

  // 5. Historial y Auditoría de Cancelaciones
  const [viajesHistorial, setViajesHistorial] = useState<any[]>([]);
  const [subTabHistorial, setSubTabHistorial] = useState<'lista' | 'auditoria'>('lista');
  const [historialFiltroEstado, setHistorialFiltroEstado] = useState<'TODOS' | 'COMPLETADO' | 'CANCELADO'>('TODOS');
  const [historialFiltroFecha, setHistorialFiltroFecha] = useState<'hoy' | 'semana' | 'mes' | 'todos'>('hoy');
  const [selectedHistorialViaje, setSelectedHistorialViaje] = useState<any>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [ahoraMs, setAhoraMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (activeTab !== 'en-curso' && !isDetailModalOpen) return;
    setAhoraMs(Date.now());
    const id = setInterval(() => setAhoraMs(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [activeTab, isDetailModalOpen]);

  const formatearDuracionMs = (ms: number) => {
    const safeMs = Math.max(0, ms);
    const totalSeg = Math.floor(safeMs / 1000);
    if (totalSeg < 60) return `${totalSeg}s`;
    const totalMin = Math.floor(totalSeg / 60);
    const horas = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    if (horas > 0) return `${horas}h ${String(mins).padStart(2, '0')}m`;
    return `${mins}m`;
  };
  const [auditoriaData, setAuditoriaData] = useState<any>(null);
  const [auditoriaAppChoferes, setAuditoriaAppChoferes] = useState<any[]>([]);
  const [loadingAuditoria, setLoadingAuditoria] = useState(false);
  const [filtroCanceladoPor, setFiltroCanceladoPor] = useState<'TODOS' | 'CLIENTE' | 'CHOFER' | 'COORDINADOR'>('TODOS');

  // Modal de Asignación de Auto/Chofer
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [selectedViajeId, setSelectedViajeId] = useState('');
  const [selectedChoferId, setSelectedChoferId] = useState('');
  const [selectedVehiculoId, setSelectedVehiculoId] = useState('');
  const [asignandoViaje, setAsignandoViaje] = useState(false);

  // Despacho Óptimo por Lotes (Batch Matching tipo Uber)
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [batchResult, setBatchResult] = useState<any>(null);
  const [isLoadingBatch, setIsLoadingBatch] = useState(false);
  const [isApplyingBatch, setIsApplyingBatch] = useState(false);

  const abrirModalLoteOptimo = async () => {
    setIsLoadingBatch(true);
    setIsBatchModalOpen(true);
    try {
      const res = await coordinadorDashboardService.getDespachoOptimo();
      if (res && res.success) {
        setBatchResult(res);
      } else {
        toast.error(res?.message || 'Error al calcular lote de despacho');
      }
    } catch (error) {
      console.error('Error calculando lote:', error);
      toast.error('Error al conectar con el optimizador de despacho');
    } finally {
      setIsLoadingBatch(false);
    }
  };

  const aplicarLoteOptimo = async () => {
    if (!batchResult || !batchResult.matches || batchResult.matches.length === 0) return;
    setIsApplyingBatch(true);
    try {
      const matchesPayload = batchResult.matches.map((m: any) => ({
        viajeId: m.viajeId,
        choferId: m.choferId,
        vehiculoId: m.vehiculoId
      }));

      const res = await coordinadorDashboardService.aplicarDespachoOptimo(matchesPayload);
      if (res && res.success) {
        toast.success(res.message || '¡Lote de viajes despachado con éxito!');
        setIsBatchModalOpen(false);
        setBatchResult(null);
        fetchData();
      } else {
        toast.error(res?.message || 'Error al aplicar las asignaciones');
      }
    } catch (error) {
      console.error('Error aplicando lote:', error);
      toast.error('Error de red al aplicar el lote');
    } finally {
      setIsApplyingBatch(false);
    }
  };

  // Real data state
  const [stats, setStats] = useState({
    viajesEnCurso: 0,
    viajesSinAsignar: 0,
    viajesReservados: 0,
    viajesHistorial: 0,
    choferesDisponibles: 0,
    vehiculosDisponibles: 0,
    tiempoPromedio: '12 min'
  });
  const [viajesEnCurso, setViajesEnCurso] = useState<any[]>([]);
  const [viajesSinAsignar, setViajesSinAsignar] = useState<any[]>([]);
  const [reservas, setReservas] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'viaje' | 'reserva'>('viaje');
  const [editingReservaId, setEditingReservaId] = useState<string | null>(null);
  const [modalStep, setModalStep] = useState(1); // 1 = DNI, 2 = Complete details, 3 = Trip/Reserva details
  const [dniSearch, setDniSearch] = useState('');
  const [buscandoDni, setBuscandoDni] = useState(false);
  const [reservaData, setReservaData] = useState({
    tipo: 'UNICA' as 'UNICA' | 'PERIODICA',
    fechaInicio: new Date().toISOString().split('T')[0],
    horaInicio: '08:00',
    fechaFin: '',
    horaFin: '',
    diasSemana: [] as string[],
  });

  const [clientFrequentPlaces, setClientFrequentPlaces] = useState<
    Array<{ alias: string; direccion: string; lat?: number; lon?: number }>
  >([]);
  const [cuentasCorrientesList, setCuentasCorrientesList] = useState<any[]>([]);
  const [pasajeroAutorizado, setPasajeroAutorizado] = useState('');

  const openStepModal = (mode: 'viaje' | 'reserva') => {
    setEditingReservaId(null);
    setModalMode(mode);
    setModalStep(1);
    setClientFrequentPlaces([]);
    setFrequentAddresses({ origenes: [], destinos: [] });
    setPasajeroAutorizado('');
    setIsOrigenSelected(false);
    setIsDestinoSelected(false);
    setOrigenSuggestions([]);
    setDestinoSuggestions([]);
    setFocusedAddressField(null);
    setIsModalOpen(true);
    coordinadorDashboardService.getClientesCuentaCorriente().then((res) => {
      if (res.success && Array.isArray(res.data)) {
        setCuentasCorrientesList(res.data);
      }
    }).catch(() => {});
  };
  
  const [clientData, setClientData] = useState({
    id: '',
    nombre: '',
    apellido: '',
    telefono: '',
    email: '',
    direccion: '',
    cuentaCorrienteHabilitada: false
  });

  const [tripData, setTripData] = useState({
    origen: '',
    destino: '',
    precio: '',
    fecha: new Date().toISOString().split('T')[0],
    hora: new Date().toTimeString().slice(0, 5),
    tipoViaje: 'inmediato' as 'inmediato' | 'programado',
    observaciones: '',
    prioridad: 'NORMAL' as 'BAJA' | 'NORMAL' | 'ALTA' | 'URGENTE',
    choferId: '',
    artEmpresaId: '',
    numeroSiniestro: ''
  });

  const [creandoViaje, setCreandoViaje] = useState(false);
  const [creandoCliente, setCreandoCliente] = useState(false);
  const [calculandoPrecioNuevoViaje, setCalculandoPrecioNuevoViaje] = useState(false);
  const [distanciaEstimada, setDistanciaEstimada] = useState<number | null>(null);
  const [origenSuggestions, setOrigenSuggestions] = useState<any[]>([]);
  const [destinoSuggestions, setDestinoSuggestions] = useState<any[]>([]);
  const [direccionSuggestions, setDireccionSuggestions] = useState<any[]>([]);
  const [focusedAddressField, setFocusedAddressField] = useState<'nv-origen' | 'nv-destino' | 'ex-origen' | 'ex-destino' | null>(null);
  const [highlightedSuggestionIdx, setHighlightedSuggestionIdx] = useState<number>(-1);

  const handleAddressKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    suggestions: any[],
    onSelect: (sug: any) => void,
    onClose: () => void
  ) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedSuggestionIdx((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedSuggestionIdx((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && highlightedSuggestionIdx >= 0 && highlightedSuggestionIdx < suggestions.length) {
      e.preventDefault();
      onSelect(suggestions[highlightedSuggestionIdx]);
      setHighlightedSuggestionIdx(-1);
    }
  };

  const seleccionarSugerenciaDireccion = async (
    sug: any,
    campo: 'nv-origen' | 'nv-destino' | 'ex-origen' | 'ex-destino',
    userInput: string,
    setTexto: (dir: string) => void,
    setCoords: (coords: { lat: number; lon: number } | null) => void,
    setSelected: (v: boolean) => void,
    setSuggestions: (s: any[]) => void
  ) => {
    const clean = formatCleanAddress(sug, userInput);
    setTexto(clean.fullAddress);
    setSelected(true);
    setSuggestions([]);
    setFocusedAddressField(null);
    if (sug?.lat && sug?.lon) {
      setCoords({ lat: parseFloat(sug.lat), lon: parseFloat(sug.lon) });
      return;
    }
    const completa = await coordinadorDashboardService.completarSugerencia(sug, campo);
    if (completa?.lat && completa?.lon) {
      setCoords({ lat: parseFloat(completa.lat), lon: parseFloat(completa.lon) });
    }
  };
  const [isOrigenSelected, setIsOrigenSelected] = useState(false);
  const [isDestinoSelected, setIsDestinoSelected] = useState(false);
  const [isDireccionSelected, setIsDireccionSelected] = useState(false);
  const [origenCoords, setOrigenCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [destinoCoords, setDestinoCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [frequentAddresses, setFrequentAddresses] = useState<{ origenes: string[]; destinos: string[] }>({
    origenes: [],
    destinos: []
  });

  // Coordinación de recargas: el dashboard se refresca cada 10 s y además con cada evento de socket.
  // - Nunca hay dos tandas en paralelo: si llega un pedido mientras otra está en vuelo, se hace una
  //   sola recarga más al terminar (los eventos en ráfaga se agrupan).
  // - Los catálogos (todos los choferes, vehículos y ART) cambian poco: se piden como mucho cada 60 s.
  // - El historial, en el refresco automático de 10 s, se pide como mucho cada 30 s; con eventos de
  //   socket o cambios de filtro se pide siempre.
  const fetchInFlightRef = useRef(false);
  const fetchPendingRef = useRef<{ fromInterval: boolean } | null>(null);
  const catalogosActualizadosRef = useRef(0);
  const historialActualizadoRef = useRef(0);

  const fetchData = async (opts?: { fromInterval?: boolean }) => {
    const fromInterval = Boolean(opts?.fromInterval);
    if (fetchInFlightRef.current) {
      // Un pedido explícito (no del intervalo) tiene prioridad sobre uno automático
      fetchPendingRef.current = { fromInterval: (fetchPendingRef.current?.fromInterval ?? true) && fromInterval };
      return;
    }
    fetchInFlightRef.current = true;
    try {
      await fetchDataNow(fromInterval);
    } finally {
      fetchInFlightRef.current = false;
      const pending = fetchPendingRef.current;
      fetchPendingRef.current = null;
      if (pending) void fetchData(pending);
    }
  };

  const fetchDataNow = async (fromInterval: boolean) => {
    try {
      const historialParams: {
        fechaDesde?: string;
        fechaHasta?: string;
        choferId?: string;
        vehiculoId?: string;
        limit?: number;
      } = {};

      if (filtroFechaRef.current) {
        const [y, m, d] = filtroFechaRef.current.split('-').map(Number);
        if (y && m && d) {
          historialParams.fechaDesde = new Date(y, m - 1, d, 0, 0, 0, 0).toISOString();
          historialParams.fechaHasta = new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();
          historialParams.limit = 1000;
        }
      }
      if (filtroMovilRef.current) {
        if (filtroMovilRef.current.startsWith('chofer:')) {
          historialParams.choferId = filtroMovilRef.current.replace('chofer:', '');
          historialParams.limit = 1000;
        } else if (filtroMovilRef.current.startsWith('veh:')) {
          historialParams.vehiculoId = filtroMovilRef.current.replace('veh:', '');
          historialParams.limit = 1000;
        }
      }

      const ahora = Date.now();
      const pedirCatalogos = ahora - catalogosActualizadosRef.current > 60_000;
      const pedirHistorial = !fromInterval || ahora - historialActualizadoRef.current > 30_000;

      // Ejecutar todas las consultas en paralelo y de forma resiliente (allSettled)
      // para que un fallo/timeout aislado (ej. historial) nunca impida ver viajes sin asignar
      const [
        statsSettled,
        enCursoSettled,
        sinAsignarSettled,
        reservasSettled,
        historialSettled,
        choferesSettled,
        allChoferesSettled,
        allVehiculosSettled,
        allArtsSettled,
        cotizacionesLdSettled,
      ] = await Promise.allSettled([
        coordinadorDashboardService.getDashboardStats(),
        coordinadorDashboardService.getViajesEnCurso(),
        coordinadorDashboardService.getViajesSinAsignar(),
        coordinadorDashboardService.getViajesReservados(),
        pedirHistorial
          ? coordinadorDashboardService.getViajesHistorial(Object.keys(historialParams).length > 0 ? historialParams : undefined)
          : Promise.resolve(null),
        coordinadorDashboardService.getChoferesTiempoReal(),
        pedirCatalogos ? choferService.getAll() : Promise.resolve(null),
        pedirCatalogos ? vehiculoService.getAll() : Promise.resolve(null),
        pedirCatalogos ? artEmpresaService.getAll({ activas: true }) : Promise.resolve(null),
        coordinadorDashboardService.getCotizacionesLargaDistanciaPendientes(),
      ]);

      const statsRes = statsSettled.status === 'fulfilled' ? statsSettled.value : null;
      const enCursoRes = enCursoSettled.status === 'fulfilled' ? enCursoSettled.value : null;
      const sinAsignarRes = sinAsignarSettled.status === 'fulfilled' ? sinAsignarSettled.value : null;
      const reservasRes = reservasSettled.status === 'fulfilled' ? reservasSettled.value : null;
      const historialRes = historialSettled.status === 'fulfilled' ? historialSettled.value : null;
      const choferesRes = choferesSettled.status === 'fulfilled' ? choferesSettled.value : null;
      const allChoferesRes = allChoferesSettled.status === 'fulfilled' ? allChoferesSettled.value : null;
      const allVehiculosRes = allVehiculosSettled.status === 'fulfilled' ? allVehiculosSettled.value : null;
      const allArtsRes = allArtsSettled.status === 'fulfilled' ? allArtsSettled.value : null;
      const cotizacionesLdRes = cotizacionesLdSettled.status === 'fulfilled' ? cotizacionesLdSettled.value : null;

      if (cotizacionesLdRes?.success && Array.isArray(cotizacionesLdRes.data)) {
        setCotizacionesLargaDistancia(cotizacionesLdRes.data);
      }

      if (allArtsRes?.success && allArtsRes.data) {
        setArtList(allArtsRes.data);
      }

      if (pedirCatalogos && allChoferesRes?.success && allVehiculosRes?.success) {
        catalogosActualizadosRef.current = ahora;
      }
      if (pedirHistorial && historialRes?.success) {
        historialActualizadoRef.current = ahora;
      }

      if (allChoferesRes?.success && allChoferesRes.data) {
        setTodosLosChoferes(allChoferesRes.data.filter((c: any) => c.estado === 'ACTIVO'));
      }
      if (allVehiculosRes?.success && allVehiculosRes.data) {
        setTodosLosVehiculos(allVehiculosRes.data.filter((v: any) => v.estado === 'ACTIVO'));
      }

      if (statsRes?.success && statsRes.data) {
        setStats({
          viajesEnCurso: statsRes.data.viajesEnCurso || 0,
          viajesSinAsignar: statsRes.data.viajesSinAsignar || 0,
          viajesReservados: statsRes.data.reservasActivas || 0,
          viajesHistorial: (statsRes.data.viajesFinalizados || 0) + (statsRes.data.viajesCancelados || 0) || (historialRes?.data?.length || 0),
          choferesDisponibles: statsRes.data.totalChoferes || 0,
          vehiculosDisponibles: statsRes.data.totalVehiculos || 0,
          tiempoPromedio: '12 min'
        });
      }

      const mapViaje = (v: any) => {
        const clienteName = v.clienteNombre || (v.cliente ? `${v.cliente.nombre} ${v.cliente.apellido}` : 'S/N');
        const clienteTel = v.clienteTelefono || (v.cliente ? v.cliente.telefono : 'S/N');
        const choferName = v.chofer ? `${v.chofer.nombre} ${v.chofer.apellido}` : 'Sin Asignar';
        const vehObj = v.vehiculo || v.chofer?.vehiculo;
        const vehiculoName = vehObj ? `${vehObj.patente} (${vehObj.marca} ${vehObj.modelo})` : 'Sin Asignar';
        const formattedTime = new Date(v.fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const formattedDate = new Date(v.fecha).toLocaleDateString();

        const estadoLabel =
          v.estado === 'ACEPTADO'
            ? 'Auto Asignado'
            : v.estado === 'EN_CAMINO'
            ? 'Chofer en Camino'
            : v.estado === 'EN_CURSO'
            ? 'En Viaje'
            : v.estado === 'COMPLETADO'
            ? 'Finalizado'
            : v.estado === 'CANCELADO'
            ? 'Anulado'
            : v.estado === 'IMPAGO'
            ? 'Impago'
            : v.estado;

        return {
          id: v.id,
          cliente: clienteName,
          telefono: clienteTel,
          origen: v.origen,
          destino: v.destino,
          precio: v.precio,
          observaciones: v.observaciones,
          chofer: choferName,
          choferId: v.choferId || v.chofer?.id || '',
          numeroChofer: v.chofer?.numeroChofer || '',
          vehiculo: vehiculoName,
          vehiculoId: v.vehiculoId || vehObj?.id || '',
          estado: estadoLabel,
          estadoRaw: v.estado,
          tiempo: formattedTime,
          prioridad: v.prioridad || 'NORMAL',
          preferenciaSexoChofer: v.preferenciaSexoChofer || 'INDISTINTO',
          conMascota: Boolean(v.conMascota),
          conSillaRuedas: Boolean(v.conSillaRuedas),
          conBaul: Boolean(v.conBaul),
          tipoServicio: v.tipoServicio || 'VIAJE',
          detalleEncargo: v.detalleEncargo ?? null,
          destinatarioNombre: v.destinatarioNombre ?? null,
          destinatarioTelefono: v.destinatarioTelefono ?? null,
          montoCompraEstimado: v.montoCompraEstimado ?? null,
          cantidadPasajeros: v.cantidadPasajeros ?? 1,
          cantidadVehiculos: v.cantidadVehiculos ?? 1,
          vehiculoNumero: v.vehiculoNumero ?? 1,
          grupoViajeId: v.grupoViajeId ?? null,
          fecha: formattedDate,
          hora: formattedTime,
          tipo: 'Única',
          motivoCancelacion: v.motivoCancelacion,
          canceladoPor: v.canceladoPor,
          costoCancelacion: v.costoCancelacion,
          metodoPago: v.metodoPago,
          pagaCon: v.pagaCon,
          vueltoEstimado: v.vueltoEstimado,
          distanciaKmConPasajero: v.distanciaKmConPasajero,
          distanciaKmSinPasajero: v.distanciaKmSinPasajero,
          artEmpresa: v.artEmpresa,
          artEmpresaId: v.artEmpresaId,
          numeroSiniestro: v.numeroSiniestro,
          codigoPin: v.codigoPin,
          rawFecha: v.fecha,
          createdAt: v.createdAt || v.fecha,
          aceptadoEn: v.aceptadoEn || null,
          enCaminoEn: v.enCaminoEn || null,
          enCursoEn: v.enCursoEn || null,
          finalizadoEn: v.finalizadoEn || null,
          canceladoEn: v.canceladoEn || null,
          historialOfertas: v.historialOfertas || null,
          rawViaje: v
        };
      };

      if (enCursoRes?.success && enCursoRes.data) {
        setViajesEnCurso(enCursoRes.data.map(mapViaje));
      }
      if (sinAsignarRes?.success && sinAsignarRes.data) {
        const mappedSinAsignar = sinAsignarRes.data.map(mapViaje);
        setViajesSinAsignar(mappedSinAsignar);

        // Respaldo de alerta visual y sonora por polling si el WebSocket tuvo microcorte
        const idsPrevios = viajesSinAsignarIdsRef.current;
        const idsActuales = new Set<string>(sinAsignarRes.data.map((v: any) => v.id));
        const nuevosPendientes = sinAsignarRes.data.filter((v: any) => !idsPrevios.has(v.id));
        viajesSinAsignarIdsRef.current = idsActuales;

        // Si el viaje del banner naranja ya fue aceptado/asignado/cancelado, ocultar el banner automáticamente
        setAlertaNuevoViajeBanner((prev: any) => (prev && !idsActuales.has(prev.id) ? null : prev));

        if (!primeraCargaSinAsignarRef.current && nuevosPendientes.length > 0) {
          reproducirAlarmaNuevoViaje();
          setAlertaNuevoViajeBanner(nuevosPendientes[nuevosPendientes.length - 1]);
        }
        primeraCargaSinAsignarRef.current = false;
      }
      if (historialRes?.success && historialRes.data) {
        setViajesHistorial(historialRes.data.map(mapViaje));
      }
      if (reservasRes?.success && reservasRes.data) {
        const soloClientes = reservasRes.data.filter(
          (r: any) => !r.isViajeArt && r.tipo !== 'ART_PROGRAMADO' && !r.artEmpresaId
        );
        setReservas(soloClientes.map((r: any) => {
          const formattedDate = new Date(r.fechaInicio).toLocaleDateString();
          const isArt = false;
          return {
            id: r.id,
            cliente: r.clienteNombre,
            telefono: r.clienteTelefono,
            origen: r.origen,
            destino: r.destino,
            fecha: formattedDate,
            rawFecha: r.fechaInicio,
            rawFechaFin: r.fechaFin || null,
            hora: r.horaInicio,
            horaFin: r.horaFin || '',
            diasSemana: r.diasSemana || null,
            observaciones: r.observaciones || '',
            horaSalidaChofer: r.horaSalidaChofer,
            horaTurno: r.horaTurno,
            isViajeArt: isArt,
            artNombre: r.artEmpresa?.nombre,
            numeroSiniestro: r.numeroSiniestro,
            chofer: r.chofer,
            choferId: r.chofer?.id || '',
            vehiculoId: r.chofer?.vehiculo?.id || '',
            tipoRaw: r.tipo || 'UNICA',
            tipo: isArt ? 'ART Programado' : (r.tipo === 'PERIODICA' ? 'Periódica' : 'Única'),
            anticipacionMinutos: r.anticipacionMinutos ?? 15,
            distanciaBaseKm: r.distanciaBaseKm ?? 0,
            horaDisparoAutomatico: r.horaDisparoAutomatico ?? null,
            disparoDiaAnterior: Boolean(r.disparoDiaAnterior),
          };
        }));
      }
      if (choferesRes?.success && choferesRes.data) {
        setChoferesConectados(choferesRes.data);
      }
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    } finally {
      setIsLoading(false);
    }
  };

  // Reproducción acústica agradable de timbre central para nuevos pedidos
  // Aviso al coordinador cuando el chofer acepta, llega al origen o finaliza un viaje.
  // El backend puede emitir el mismo cambio más de una vez: se avisa una sola vez por viaje y estado.
  const avisosEstadoViajeRef = useRef<Set<string>>(new Set());
  const notificarCambioEstadoViaje = (data: any) => {
    const viajeId = data?.viajeId || data?.viaje?.id;
    const estado = data?.estado;
    if (!viajeId || !['ACEPTADO', 'EN_CAMINO', 'COMPLETADO'].includes(estado)) return;
    const clave = `${viajeId}:${estado}`;
    if (avisosEstadoViajeRef.current.has(clave)) return;
    avisosEstadoViajeRef.current.add(clave);

    const v = data?.viaje || {};
    const chofer = v.chofer ? `${v.chofer.nombre || ''} ${v.chofer.apellido || ''}`.trim() : 'El chofer';
    const pasajero = v.clienteNombre ? ` · ${v.clienteNombre}` : '';
    const precio = Number(v.precio) > 0 ? ` · $${Number(v.precio).toLocaleString('es-AR')}` : '';

    const avisos: Record<string, { texto: string; fondo: string; tono: number[] }> = {
      ACEPTADO: {
        texto: `✅ ${chofer} aceptó el viaje${pasajero}
📍 ${v.origen || ''}`,
        fondo: '#1d4ed8',
        tono: [660],
      },
      EN_CAMINO: {
        texto: `🚕 ${chofer} llegó al origen${pasajero}
📍 ${v.origen || ''}`,
        fondo: '#b45309',
        tono: [660, 880],
      },
      COMPLETADO: {
        texto: `🏁 ${chofer} finalizó el viaje${pasajero}${precio}
${v.origen || ''} → ${v.destino || ''}`,
        fondo: '#047857',
        tono: [880, 660, 990],
      },
    };
    const aviso = avisos[estado];

    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        const ctx = new AudioContextClass();
        const now = ctx.currentTime;
        aviso.tono.forEach((frecuencia, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(frecuencia, now + i * 0.18);
          gain.gain.setValueAtTime(0.35, now + i * 0.18);
          gain.gain.exponentialRampToValueAtTime(0.01, now + i * 0.18 + 0.16);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.18);
          osc.stop(now + i * 0.18 + 0.17);
        });
      }
    } catch {}

    toast(aviso.texto, {
      id: `estado-${clave}`,
      duration: estado === 'ACEPTADO' ? 6000 : 10000,
      style: { background: aviso.fondo, color: '#fff', fontWeight: 'bold', whiteSpace: 'pre-line' },
    });
  };

  const reproducirAlarmaNuevoViaje = () => {
    if (!sonidoAlarmaRef.current) return;
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        const ctx = new AudioContextClass();
        const now = ctx.currentTime;
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();
        osc1.type = 'sine';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(587.33, now); // D5
        osc1.frequency.setValueAtTime(880, now + 0.12); // A5
        osc2.frequency.setValueAtTime(880, now);
        osc2.frequency.setValueAtTime(1174.66, now + 0.12); // D6
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.65);
        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(ctx.destination);
        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.65);
        osc2.stop(now + 0.65);
      }
    } catch {}
  };

  // Cargar estado de sonido guardado
  useEffect(() => {
    try {
      const soundSaved = localStorage.getItem('coordinador_alarma_sonido');
      if (soundSaved !== null) {
        const enabled = soundSaved === 'true';
        setSonidoAlarmaHabilitado(enabled);
        sonidoAlarmaRef.current = enabled;
      }
    } catch {}
  }, []);

  const toggleSonidoAlarma = () => {
    const nextVal = !sonidoAlarmaHabilitado;
    setSonidoAlarmaHabilitado(nextVal);
    sonidoAlarmaRef.current = nextVal;
    try {
      localStorage.setItem('coordinador_alarma_sonido', String(nextVal));
    } catch {}
    if (nextVal) {
      toast.success('🔊 Alarma acústica activada para nuevos pedidos');
      reproducirAlarmaNuevoViaje();
    } else {
      toast('🔇 Alarma acústica silenciada', { icon: '🔕' });
    }
  };

  // Conexión WebSocket para notificaciones sonoras inmediatas (Cancelaciones de clientes y Alertas SOS)
  useEffect(() => {
    const remId = user?.coordinador?.remiseriaId || (user as any)?.remiseriaId;
    if (!remId) return;

    const socketUrl = getSocketUrl();
    const socket: Socket = io(socketUrl, {
      transports: ['websocket', 'polling'],
      withCredentials: true,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('join_room', { remiseriaId: remId });
    });
    if (socket.connected) {
      socket.emit('join_room', { remiseriaId: remId });
    }

    // Alerta sonora inmediata de cancelación de viaje por cliente
    socket.on('viaje_cancelado', (data: any) => {
      try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextClass) {
          const ctx = new AudioContextClass();
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(450, now);
          osc.frequency.setValueAtTime(280, now + 0.15);
          gain.gain.setValueAtTime(0.35, now);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.45);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.45);
        }
      } catch {}

      toast(
        `🚨 ¡Viaje cancelado por cliente!\nMotivo: ${data.motivo || 'No especificado'}\n${
          data.debeAbonarMinimo ? `⚠️ Auto a menos de 10 cuadras: Corresponde viaje mínimo ($${data.costoCancelacion})` : ''
        }`,
        {
          duration: 9000,
          style: { background: '#991b1b', color: '#fff', fontWeight: 'bold' }
        }
      );
      fetchData();
    });

    // Alerta SOS de emergencia en vivo: la UI persistente y sirena las maneja CoordinadorSosOverlay
    socket.on('alerta_sos_recibida', () => {
      fetchData();
    });

    // Cotizaciones de Larga Distancia (>= 20 km) desde App o WhatsApp
    socket.on('cotizacion_larga_distancia_solicitada', (cotizacion: CotizacionLargaDistancia) => {
      if (!cotizacion?.id) return;
      setCotizacionesLargaDistancia((prev) => {
        const filtered = prev.filter((item) => item.id !== cotizacion.id);
        return [cotizacion, ...filtered];
      });
      reproducirAlarmaNuevoViaje();
      const tituloCot =
        cotizacion.tipoServicio === 'ENVIO'
          ? `📦 ¡Consulta de Envío (~${Number(cotizacion.distanciaKm || 0).toFixed(1)} km)!`
          : cotizacion.tipoServicio === 'MANDADO'
          ? `🛍️ ¡Consulta de Mandado (~${Number(cotizacion.distanciaKm || 0).toFixed(1)} km)!`
          : `🛣️ ¡Consulta Larga Distancia (~${Number(cotizacion.distanciaKm || 0).toFixed(1)} km)!`;
      toast(
        `${tituloCot}\n${
          cotizacion.canal === 'WHATSAPP' ? '💬 WhatsApp' : '📱 App'
        } • ${cotizacion.clienteNombre}: ${cotizacion.origen} ➔ ${cotizacion.destino}`,
        {
          duration: 10000,
          style: { background: '#312e81', color: '#fff', fontWeight: 'bold' },
        }
      );
    });

    socket.on('cotizacion_larga_distancia_respondida', (data: any) => {
      if (!data?.cotizacionId) return;
      if (data.estado === 'COTIZADA' || data.estado === 'CANCELADA') {
        setCotizacionesLargaDistancia((prev) => prev.filter((c) => c.id !== data.cotizacionId));
      }
    });

    socket.on('chofer_app_cerrada_alerta', (data: any) => {
      const movil = data?.numeroChofer ? `Móvil #${data.numeroChofer}` : 'Chofer';
      const nombre = data?.choferNombre ? ` (${data.choferNombre})` : '';
      const estadoTxt = data?.enViaje ? 'EN VIAJE ACTIVO' : 'con turno abierto';
      toast(
        `⚠️ ${movil}${nombre} cerró/desconectó la app ${estadoTxt}.`,
        {
          duration: 9000,
          style: { background: '#7f1d1d', color: '#fff', fontWeight: 'bold' },
        }
      );
      if (activeTab === 'historial' && subTabHistorial === 'auditoria') {
        cargarAuditoriaCancelaciones();
      }
    });

    // Viajes asignados por la central que el chofer no respondió o rechazó: hay que reasignarlos
    const avisarOfertaDirecta = (data: any, titulo: string, fondo: string) => {
      reproducirAlarmaNuevoViaje();
      toast(
        (t) => (
          <span onClick={() => toast.dismiss(t.id)} className="cursor-pointer">
            <strong>{titulo}</strong>
            <br />
            {data?.mensaje || 'Reasigná el viaje a otro chofer.'}
            <br />
            <span style={{ fontSize: 11, opacity: 0.8 }}>Tocá para cerrar</span>
          </span>
        ),
        {
          id: `oferta-directa-${data?.viajeId}`,
          duration: 60000,
          style: { background: fondo, color: '#fff', fontWeight: 'bold', whiteSpace: 'pre-line' },
        }
      );
      fetchData();
    };
    socket.on('oferta_directa_sin_respuesta', (data: any) => {
      avisarOfertaDirecta(data, '⏰ Chofer sin responder', '#92400e');
    });
    socket.on('oferta_directa_rechazada', (data: any) => {
      avisarOfertaDirecta(data, data?.esArt ? '❌ Viaje ART rechazado por el chofer' : '❌ Viaje rechazado por el chofer', '#991b1b');
    });
    socket.on('oferta_directa_aceptada', (data: any) => {
      avisarOfertaDirecta(data, data?.esArt ? '✅ Viaje ART aceptado por el chofer' : '✅ Viaje aceptado por el chofer', '#065f46');
    });

    socket.on('nuevo_viaje_recibido', (viaje: any) => {
      if (viaje?.id) {
        viajesSinAsignarIdsRef.current.add(viaje.id);
      }
      reproducirAlarmaNuevoViaje();
      if (viaje) {
        setAlertaNuevoViajeBanner(viaje);
      }
      fetchData();
    });

    // Alerta prioritaria al coordinador si se dispara una reserva programada y no hay móviles libres
    socket.on('reserva_sin_moviles_disponibles', (data: any) => {
      try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextClass) {
          const ctx = new AudioContextClass();
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(784, now);
          osc.frequency.setValueAtTime(587.33, now + 0.16);
          osc.frequency.setValueAtTime(784, now + 0.32);
          osc.frequency.setValueAtTime(987.77, now + 0.48);
          gain.gain.setValueAtTime(0.45, now);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.7);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.7);
        }
      } catch {}

      toast(
        `⚠️ RESERVA SIN MÓVILES LIBRES (${data?.horaInicio || ''} hs)\nPasajero: ${data?.clienteNombre || 'Cliente'}\n📍 ${data?.origen || ''} → ${data?.destino || ''}\nQuedó con prioridad ALTA en "Sin Asignar".`,
        {
          duration: 15000,
          style: {
            background: '#9a3412',
            color: '#fff',
            fontWeight: 'bold',
            border: '2px solid #fb923c',
          },
        }
      );
      fetchData();
    });

    socket.on('viaje_estado_actualizado', (data: any) => {
      if (data?.estado && data.estado !== 'PENDIENTE') {
        setAlertaNuevoViajeBanner((prev: any) =>
          prev && (!data.viajeId || prev.id === data.viajeId) ? null : prev
        );
        if (data.viajeId) {
          setViajesSinAsignar((prev) => prev.filter((v) => v.id !== data.viajeId));
        }
      }
      if (data?.viajeId && (data?.estado === 'COMPLETADO' || data?.estado === 'CANCELADO')) {
        setViajesEnCurso((prev) => prev.filter((v) => v.id !== data.viajeId));
      }
      notificarCambioEstadoViaje(data);
      fetchData();
    });

    socket.on('parada_virtual_actualizada', () => {
      fetchData();
    });

    socket.on('agencia_estado_actualizado', (data: any) => {
      if (data?.agenciaAbierta !== undefined) {
        setAgenciaAbierta(Boolean(data.agenciaAbierta));
      }
      if (typeof data?.mensajeCierre === 'string') {
        setMensajeCierre(data.mensajeCierre);
      }
      if (data?.cierreAutomaticoFiestas !== undefined) {
        setCierreAutomaticoFiestas(Boolean(data.cierreAutomaticoFiestas));
      }
    });

    // Notificación en vivo de Viaje ART asignado por el Dueño
    socket.on('movil_no_disponible_programado', (data: any) => {
      try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextClass) {
          const ctx = new AudioContextClass();
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(440, now);
          osc.frequency.setValueAtTime(554.37, now + 0.15);
          gain.gain.setValueAtTime(0.3, now);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.5);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.5);
        }
      } catch {}

      toast(
        `🏢 ¡VIAJE DE ART ASIGNADO POR EL DUEÑO!\n🚕 Chofer: ${data.choferNombre || 'Chofer'} (Móvil #${data.numeroChofer || ''} - ${data.patente || ''})\n🚗 Salida Chofer: ${data.horaSalidaChofer || '08:00'} hs | 🏥 Turno: ${data.horaTurno || '10:00'} hs\n⚠️ ESTE MÓVIL NO ESTARÁ DISPONIBLE EN ESA FRANJA.`,
        {
          duration: 9000,
          icon: '🏢',
          style: { background: '#0f172a', color: '#38bdf8', fontWeight: 'bold' }
        }
      );
      fetchData();
    });

    socket.on('viaje_programado_art_asignado', () => {
      fetchData();
    });

    socket.on('respuesta_mensaje_chofer', (data: RespuestaChoferItem) => {
      if (!data?.respuesta) return;
      setRespuestasChoferes((prev) => [data, ...prev].slice(0, 20));
      setRespuestasSinLeer((n) => n + 1);
      const etiqueta = `${data.numeroChofer ? `Móvil #${data.numeroChofer} · ` : ''}${data.choferNombre}`;
      toast(
        () => (
          <div className="flex items-start gap-2.5">
            <span className="text-lg shrink-0">💬</span>
            <div className="min-w-0">
              <p className="font-bold text-xs text-sky-300">{etiqueta}</p>
              <p className="text-xs text-white break-words">{data.respuesta}</p>
            </div>
          </div>
        ),
        { duration: 9000, style: { background: '#0f172a', color: '#fff', border: '1px solid #0284c7' } }
      );
    });

    socket.on('solicitud_atencion_humana', (data: { telefono: string; nombre: string; mensaje?: string; expiraEnMinutos?: number }) => {
      const expiraMin = data.expiraEnMinutos || 10;
      const expiraAt = Date.now() + expiraMin * 60 * 1000;

      setSolicitudesAtencion((prev) => [
        ...prev.filter((s) => s.telefono !== data.telefono),
        {
          telefono: data.telefono,
          nombre: data.nombre,
          mensaje: data.mensaje,
          expiraAt,
        },
      ]);

      try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextClass) {
          const ctx = new AudioContextClass();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.type = 'sine';
          osc.frequency.setValueAtTime(587.33, ctx.currentTime);
          osc.frequency.setValueAtTime(880, ctx.currentTime + 0.15);
          gain.gain.setValueAtTime(0.2, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
          osc.start();
          osc.stop(ctx.currentTime + 0.45);
        }
      } catch {}

      toast((t) => (
        <div className="flex flex-col gap-1.5 py-1">
          <div className="flex items-center gap-2">
            <span className="text-xl">💬</span>
            <div>
              <p className="font-bold text-sm text-gray-900 dark:text-white">
                ¡Solicitud de atención humana en WhatsApp!
              </p>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                <span className="font-semibold">{data.nombre || 'Pasajero'}</span> ({data.telefono})
              </p>
            </div>
          </div>
          {data.mensaje && (
            <p className="text-[11px] text-gray-500 dark:text-gray-400 italic bg-gray-50 dark:bg-gray-800 p-1.5 rounded">
              &ldquo;{data.mensaje}&rdquo;
            </p>
          )}
          <div className="flex gap-2 pt-1">
            <a
              href={`https://wa.me/${data.telefono.replace(/\D/g, '')}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => toast.dismiss(t.id)}
              className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg text-center"
            >
              Abrir WhatsApp Web
            </a>
            <button
              onClick={() => {
                socketRef.current?.emit('reanudar_bot_whatsapp', { telefono: data.telefono });
                setSolicitudesAtencion((prev) => prev.filter((s) => s.telefono !== data.telefono));
                toast.dismiss(t.id);
                toast.success('Bot reactivado para este cliente');
              }}
              className="px-2.5 py-1 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 text-xs rounded-lg font-semibold"
            >
              Reconectar Bot
            </button>
            <button
              onClick={() => toast.dismiss(t.id)}
              className="px-2.5 py-1 bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 text-gray-700 dark:text-gray-200 text-xs rounded-lg"
            >
              Cerrar
            </button>
          </div>
        </div>
      ), {
        duration: 25000,
        id: `atencion-${data.telefono}`,
      });
    });

    return () => {
      socketRef.current = null;
      socket.disconnect();
    };
  }, [user?.coordinador?.remiseriaId, (user as any)?.remiseriaId]);

  // Actualizador por segundo del cronómetro de 10 minutos para solicitudes de WhatsApp
  // Solo corre cuando hay solicitudes activas (evita 60 re-renders/minuto innecesarios del dashboard)
  const [, setTickCronometro] = useState(0);
  useEffect(() => {
    if (solicitudesAtencion.length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTickCronometro((t) => t + 1);
      setSolicitudesAtencion((prev) =>
        prev.some((s) => s.expiraAt <= now) ? prev.filter((s) => s.expiraAt > now) : prev
      );
    }, 1000);
    return () => clearInterval(timer);
  }, [solicitudesAtencion.length]);

  const cargarEstadoCentral = async () => {
    try {
      const res = await coordinadorDashboardService.getEstadoAtencionCentral();
      if (res.success && res.data) {
        setAgenciaAbierta(res.data.agenciaAbierta !== false);
        if (res.data.mensajeCierre) {
          setMensajeCierre(res.data.mensajeCierre);
        }
        setCierreAutomaticoFiestas(res.data.cierreAutomaticoFiestas !== false);
      }
    } catch (err) {
      console.warn('Error consultando estado de atención de la central:', err);
    }
  };

  const handleCambiarEstadoCentral = async (nuevoEstado: boolean, mensajeOverride?: string) => {
    setIsGuardandoEstadoCentral(true);
    try {
      const msgFinal = (mensajeOverride !== undefined ? mensajeOverride : mensajeCierre).trim();
      const res = await coordinadorDashboardService.updateEstadoAtencionCentral({
        agenciaAbierta: nuevoEstado,
        mensajeCierre: msgFinal || undefined,
        cierreAutomaticoFiestas,
      });

      if (res.success) {
        setAgenciaAbierta(nuevoEstado);
        if (mensajeOverride !== undefined) {
          setMensajeCierre(mensajeOverride);
        }
        toast.success(
          nuevoEstado
            ? '✅ ¡Central ABIERTA! Se habilitaron nuevamente los pedidos en la App y el Bot de WhatsApp.'
            : '⛔ Central en PAUSA / CERRADA. El Bot de WhatsApp y la App informarán el aviso a los pasajeros.',
          { duration: 5000 }
        );
      } else {
        toast.error(res.message || 'No se pudo actualizar el estado de la central');
      }
    } catch {
      toast.error('Error de conexión al actualizar estado de la central');
    } finally {
      setIsGuardandoEstadoCentral(false);
    }
  };

  const handleGuardarConfigCentral = async () => {
    setIsGuardandoEstadoCentral(true);
    try {
      const res = await coordinadorDashboardService.updateEstadoAtencionCentral({
        agenciaAbierta,
        mensajeCierre: mensajeCierre.trim(),
        cierreAutomaticoFiestas,
      });
      if (res.success) {
        toast.success('💾 Estado y mensaje sincronizados con la App de Clientes y el Bot de WhatsApp.');
        setIsEstadoCentralModalOpen(false);
      } else {
        toast.error(res.message || 'Error al guardar configuración de la central');
      }
    } catch {
      toast.error('Error al guardar configuración de la central');
    } finally {
      setIsGuardandoEstadoCentral(false);
    }
  };

  useEffect(() => {
    fetchData();
    cargarEstadoCentral();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchData({ fromInterval: true });
    }, 10000);
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        fetchData();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Sincronizar filtros de fecha y móvil y recargar historial filtrado (solo cuando cambian)
  const isFirstFilterRenderRef = useRef(true);
  useEffect(() => {
    filtroFechaRef.current = filtroFecha;
    filtroMovilRef.current = filtroMovil;
    if (isFirstFilterRenderRef.current) {
      isFirstFilterRenderRef.current = false;
      return;
    }
    fetchData();
  }, [filtroFecha, filtroMovil]);

  // Volver a página 1 al cambiar de pestaña o filtros
  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, subTabHistorial, searchTerm, filtroFecha, filtroMovil, historialFiltroEstado, historialFiltroFecha, filtroCanceladoPor]);

  // Efecto para buscar autocompletado de origen
  useEffect(() => {
    if (isOrigenSelected || !tripData.origen || tripData.origen.trim().length < 3) {
      setOrigenSuggestions([]);
      return;
    }
    let cancelado = false;
    const delayDebounceFn = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.buscarSugerencias(tripData.origen.trim(), 'nv-origen');
        if (!cancelado && res.success && Array.isArray(res.data)) {
          setOrigenSuggestions(res.data);
        }
      } catch (err) {
        console.error('Error fetching geocoding for origen:', err);
      }
    }, 300);

    return () => {
      cancelado = true;
      clearTimeout(delayDebounceFn);
    };
  }, [tripData.origen, isOrigenSelected]);

  // Efecto para buscar autocompletado de destino
  useEffect(() => {
    if (isDestinoSelected || !tripData.destino || tripData.destino.trim().length < 3) {
      setDestinoSuggestions([]);
      return;
    }
    let cancelado = false;
    const delayDebounceFn = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.buscarSugerencias(tripData.destino.trim(), 'nv-destino');
        if (!cancelado && res.success && Array.isArray(res.data)) {
          setDestinoSuggestions(res.data);
        }
      } catch (err) {
        console.error('Error fetching geocoding for destino:', err);
      }
    }, 300);

    return () => {
      cancelado = true;
      clearTimeout(delayDebounceFn);
    };
  }, [tripData.destino, isDestinoSelected]);

  // Efecto para buscar autocompletado de dirección particular del cliente
  useEffect(() => {
    if (isDireccionSelected || !clientData.direccion || clientData.direccion.length < 3) {
      setDireccionSuggestions([]);
      return;
    }
    const delayDebounceFn = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.buscarSugerencias(clientData.direccion, 'nv-cliente-dir');
        if (res.success && res.data) {
          setDireccionSuggestions(res.data);
        }
      } catch (err) {
        console.error('Error fetching geocoding for direccion:', err);
      }
    }, 300);

    return () => clearTimeout(delayDebounceFn);
  }, [clientData.direccion, isDireccionSelected]);

  // Manejador de cálculo de precio automático cuando cambian origen o destino en Nuevo Viaje
  useEffect(() => {
    if (!isModalOpen) return;
    const origenTrim = tripData.origen?.trim() || '';
    const destinoTrim = tripData.destino?.trim() || '';
    if (origenTrim.length < 3 || destinoTrim.length < 3) {
      setDistanciaEstimada(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setCalculandoPrecioNuevoViaje(true);
      try {
        const res = await coordinadorDashboardService.calcularPrecio(origenTrim, destinoTrim, {
          latOrigen: origenCoords?.lat,
          lonOrigen: origenCoords?.lon,
          latDestino: destinoCoords?.lat,
          lonDestino: destinoCoords?.lon,
          clienteId: clientData.id || undefined,
        });
        if (!cancelled && res.success && res.data) {
          const nuevoPrecio = res.data.precio ?? res.data.precioEstimado ?? res.data.precioSugerido;
          if (nuevoPrecio !== undefined && nuevoPrecio !== null) {
            setTripData((prev) => ({ ...prev, precio: nuevoPrecio.toString() }));
          }
          if (res.data.distanciaKm !== undefined) {
            setDistanciaEstimada(res.data.distanciaKm);
          }
        }
      } catch (err) {
        console.error('Error calculando precio automático:', err);
      } finally {
        if (!cancelled) setCalculandoPrecioNuevoViaje(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isModalOpen, tripData.origen, tripData.destino, origenCoords, destinoCoords, clientData.id]);

  const handleLogout = async () => {
    try {
      await logout();
      router.push('/login');
    } catch (error) {
      console.error('Error al cerrar sesión:', error);
    }
  };

  // Viaje de prueba: sin datos del pasajero, marcado para que el chofer sepa que no se cobra
  const abrirViajePrueba = () => {
    openStepModal('viaje');
    setClientData({
      id: '',
      nombre: '🧪 PRUEBA',
      apellido: '(no se cobra)',
      telefono: '',
      email: '',
      direccion: '',
      cuentaCorrienteHabilitada: false,
    });
    setTripData((prev) => ({
      ...prev,
      origen: '',
      destino: '',
      precio: '0',
      choferId: '',
      tipoViaje: 'inmediato',
      observaciones: '🧪 VIAJE DE PRUEBA — no se cobra',
    }));
    setOrigenCoords(null);
    setDestinoCoords(null);
    setIsOrigenSelected(false);
    setOrigenSuggestions([]);
    setModalStep(3);
  };

  const handleBuscarDni = async () => {
    const cleanCodigo = dniSearch.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanCodigo || cleanCodigo.length < 3 || cleanCodigo.length > 20) {
      toast.error('Ingresá un DNI (7 u 8 dígitos) o un código único de empresa (ej: AMCOR, HOGAR)');
      return;
    }
    setBuscandoDni(true);
    try {
      const res = await clienteAuthService.buscarClientePorDni(cleanCodigo);
      if (res.success && res.data) {
        const c = res.data;
        setClientData({
          id: c.id,
          nombre: c.nombre,
          apellido: c.apellido,
          telefono: c.telefono,
          email: c.email || '',
          direccion: c.direccion || '',
          cuentaCorrienteHabilitada: Boolean(c.cuentaCorrienteHabilitada)
        });
        setPasajeroAutorizado('');

        const lugares: Array<{ alias: string; direccion: string; lat?: number; lon?: number }> = Array.isArray(c.lugaresFrecuentes)
          ? c.lugaresFrecuentes
          : [];
        setClientFrequentPlaces(lugares);

        let origenes: string[] = [];
        let destinos: string[] = [];
        if (c.direccionesFrecuentes && !Array.isArray(c.direccionesFrecuentes)) {
          origenes = Array.isArray(c.direccionesFrecuentes.origenes)
            ? c.direccionesFrecuentes.origenes.slice(0, 4)
            : [];
          destinos = Array.isArray(c.direccionesFrecuentes.destinos)
            ? c.direccionesFrecuentes.destinos.slice(0, 4)
            : [];
        } else if (c.viajes && Array.isArray(c.viajes)) {
          origenes = Array.from<string>(new Set(c.viajes.map((v: any) => v.origen as string))).slice(0, 4);
          destinos = Array.from<string>(new Set(c.viajes.map((v: any) => v.destino as string))).slice(0, 4);
        }
        if (c.direccion && !origenes.includes(c.direccion)) {
          origenes = [c.direccion, ...origenes].slice(0, 4);
        }
        setFrequentAddresses({ origenes, destinos });

        toast.success('Cliente encontrado');
        setModalStep(3);
      } else {
        toast('Cliente no registrado. Ingrese los datos para crearlo.', { icon: 'ℹ️' });
        setClientData({
          id: '',
          nombre: '',
          apellido: '',
          telefono: '',
          email: '',
          direccion: '',
          cuentaCorrienteHabilitada: false
        });
        setModalStep(2);
      }
    } catch (err) {
      toast.error('Error al buscar cliente');
    } finally {
      setBuscandoDni(false);
    }
  };

  const handleCrearCliente = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNom = soloLetras(clientData.nombre).trim();
    const cleanApe = soloLetras(clientData.apellido).trim();
    const cleanTel = soloNumeros(clientData.telefono);
    const cleanDni = soloNumeros(dniSearch);

    if (cleanNom.length < 2 || cleanApe.length < 2) {
      toast.error('Ingrese nombre y apellido válidos (solo letras)');
      return;
    }
    if (cleanTel.length < 8) {
      toast.error('Ingrese un teléfono válido (al menos 8 dígitos numéricos)');
      return;
    }
    if (cleanDni.length < 7 || cleanDni.length > 8) {
      toast.error('El DNI debe tener 7 u 8 dígitos numéricos');
      return;
    }
    setCreandoCliente(true);
    try {
      const res = await coordinadorDashboardService.createCliente({
        ...clientData,
        nombre: cleanNom,
        apellido: cleanApe,
        telefono: cleanTel,
        dni: cleanDni
      });
      if (res.success && res.data) {
        toast.success('Cliente registrado exitosamente');
        setClientData((prev) => ({ ...prev, id: res.data.id }));
        setModalStep(3);
      } else {
        toast.error(res.message || 'Error al registrar cliente');
      }
    } catch (err) {
      toast.error('Error al registrar cliente');
    } finally {
      setCreandoCliente(false);
    }
  };

  const handleCrearViaje = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tripData.origen || !tripData.destino) {
      toast.error('Complete origen y destino');
      return;
    }
    const precioNum = Number(tripData.precio);
    if (!Number.isFinite(precioNum) || precioNum <= 0) {
      toast.error('Calculá o ingresá un importe mayor a $0 antes de crear el viaje');
      return;
    }
    setCreandoViaje(true);
    try {
      const isClienteEmpresa =
        clientData.apellido === '(Empresa)' ||
        clientData.apellido === '(Institución)' ||
        (clientData.email || '').toLowerCase().endsWith('@empresa.brunoremises.com.ar');
      const baseClienteNombre =
        clientData.apellido === '(Empresa)'
          ? clientData.nombre
          : `${clientData.nombre} ${clientData.apellido}`.trim();
      const clienteNombreFinal =
        isClienteEmpresa && pasajeroAutorizado.trim()
          ? `${baseClienteNombre} · ${pasajeroAutorizado.trim()}`
          : baseClienteNombre;

      // Si la dirección se escribió sin elegir una sugerencia, buscamos sus coordenadas:
      // la app del chofer las necesita para detectar sola la llegada al origen.
      const resolverCoords = async (direccion: string, actuales: { lat: number; lon: number } | null) => {
        if (actuales) return actuales;
        try {
          const r = await coordinadorDashboardService.geocode(direccion);
          const primera = Array.isArray(r.data) ? r.data[0] : null;
          const lat = Number(primera?.lat);
          const lon = Number(primera?.lon);
          return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
        } catch {
          return null;
        }
      };
      const [coordsOrigenFinal, coordsDestinoFinal] = await Promise.all([
        resolverCoords(tripData.origen, origenCoords),
        resolverCoords(tripData.destino, destinoCoords),
      ]);

      const payload = {
        origen: tripData.origen,
        destino: tripData.destino,
        precio: tripData.precio || '0',
        fecha: tripData.tipoViaje === 'inmediato' 
          ? new Date().toISOString() 
          : new Date(`${tripData.fecha}T${tripData.hora}:00`).toISOString(),
        clienteNombre: clienteNombreFinal,
        clienteTelefono: clientData.telefono,
        clienteEmail: clientData.email || '',
        clienteId: clientData.id || null,
        metodoPago: clientData.cuentaCorrienteHabilitada ? 'CUENTA_CORRIENTE' : undefined,
        prioridad: tripData.prioridad || 'NORMAL',
        choferId: tripData.choferId || undefined,
        origenDetallado: coordsOrigenFinal ? `${coordsOrigenFinal.lat},${coordsOrigenFinal.lon}` : undefined,
        destinoDetallado: coordsDestinoFinal ? `${coordsDestinoFinal.lat},${coordsDestinoFinal.lon}` : undefined,
        distanciaKm: distanciaEstimada ?? undefined,
        observaciones: tripData.observaciones
      };

      let res = await coordinadorDashboardService.createViaje(payload);
      if (!res.success && res.code === 'BLOQUEO_MUTUO_EXISTENTE') {
        const confirmar = window.confirm(
          `${res.message || 'Existe un bloqueo mutuo entre este chofer y el pasajero.'}\n\n¿Querés forzar la asignación de todas formas?`
        );
        if (confirmar) {
          res = await coordinadorDashboardService.createViaje({ ...payload, forzarBloqueo: true });
        }
      }
      if (res.success) {
        toast.success(
          tripData.choferId
            ? 'Viaje creado y despachado al chofer seleccionado'
            : 'Viaje creado — asignación automática del sistema en curso'
        );
        setIsModalOpen(false);
        setModalStep(1);
        setDniSearch('');
        setPasajeroAutorizado('');
        setClientData({ id: '', nombre: '', apellido: '', telefono: '', email: '', direccion: '', cuentaCorrienteHabilitada: false });
        setTripData({
          origen: '',
          destino: '',
          precio: '',
          fecha: new Date().toISOString().split('T')[0],
          hora: new Date().toTimeString().slice(0, 5),
          tipoViaje: 'inmediato',
          observaciones: '',
          prioridad: 'NORMAL',
          choferId: '',
          artEmpresaId: '',
          numeroSiniestro: ''
        });
        setOrigenCoords(null);
        setDestinoCoords(null);
        setDistanciaEstimada(null);
        fetchData();
      } else {
        toast.error(res.message || 'Error al crear viaje');
      }
    } catch (err) {
      toast.error('Error al crear viaje');
    } finally {
      setCreandoViaje(false);
    }
  };

  const handleCrearReserva = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tripData.origen || !tripData.destino) {
      toast.error('Complete origen y destino');
      return;
    }
    const precioNum = Number(tripData.precio);
    if (!Number.isFinite(precioNum) || precioNum <= 0) {
      toast.error('Calculá o ingresá un importe mayor a $0 antes de crear el viaje');
      return;
    }
    if (!reservaData.fechaInicio || !reservaData.horaInicio) {
      toast.error('Seleccione fecha y hora de la reserva');
      return;
    }
    setCreandoViaje(true);
    try {
      const fechaInicioIso = new Date(`${reservaData.fechaInicio}T${reservaData.horaInicio}:00`).toISOString();
      const fechaFinIso =
        reservaData.tipo === 'PERIODICA' && reservaData.fechaFin
          ? new Date(`${reservaData.fechaFin}T${reservaData.horaFin || '23:59'}:00`).toISOString()
          : undefined;

      const isClienteEmpresaReserva =
        clientData.apellido === '(Empresa)' ||
        clientData.apellido === '(Institución)' ||
        (clientData.email || '').toLowerCase().endsWith('@empresa.brunoremises.com.ar');
      const nombreBaseReserva =
        clientData.apellido === '(Empresa)' || clientData.apellido === '(Institución)'
          ? clientData.nombre.trim()
          : `${clientData.nombre} ${clientData.apellido}`.trim();
      const clienteNombreReserva =
        isClienteEmpresaReserva && pasajeroAutorizado.trim()
          ? `${nombreBaseReserva} · ${pasajeroAutorizado.trim()}`
          : nombreBaseReserva;

      const payloadReserva = {
        clienteNombre: clienteNombreReserva,
        clienteTelefono: clientData.telefono,
        clienteEmail: clientData.email || undefined,
        origen: tripData.origen,
        destino: tripData.destino,
        fechaInicio: fechaInicioIso,
        fechaFin: fechaFinIso,
        horaInicio: reservaData.horaInicio,
        horaFin: reservaData.tipo === 'PERIODICA' ? reservaData.horaFin || undefined : undefined,
        diasSemana: reservaData.tipo === 'PERIODICA' ? reservaData.diasSemana : undefined,
        tipo: reservaData.tipo,
        observaciones: tripData.observaciones || undefined,
      };

      let res = editingReservaId
        ? await coordinadorDashboardService.updateReserva(editingReservaId, payloadReserva)
        : await coordinadorDashboardService.createReserva(payloadReserva);

      if (res && !res.success && res.code === 'BLOQUEO_MUTUO_EXISTENTE') {
        const confirmar = window.confirm(
          `${res.message || 'Existe un bloqueo mutuo entre este chofer y el pasajero.'}\n\n¿Querés forzar la asignación de todas formas?`
        );
        if (confirmar) {
          const payloadForzado = { ...payloadReserva, forzarBloqueo: true };
          res = editingReservaId
            ? await coordinadorDashboardService.updateReserva(editingReservaId, payloadForzado)
            : await coordinadorDashboardService.createReserva(payloadForzado);
        }
      }

      if (res.success) {
        toast.success(editingReservaId ? 'Reserva actualizada exitosamente' : 'Reserva creada exitosamente');
        setIsModalOpen(false);
        setEditingReservaId(null);
        setModalStep(1);
        setDniSearch('');
        setPasajeroAutorizado('');
        setClientData({ id: '', nombre: '', apellido: '', telefono: '', email: '', direccion: '', cuentaCorrienteHabilitada: false });
        setTripData({
          origen: '',
          destino: '',
          precio: '',
          fecha: new Date().toISOString().split('T')[0],
          hora: new Date().toTimeString().slice(0, 5),
          tipoViaje: 'inmediato',
          observaciones: '',
          prioridad: 'NORMAL',
          choferId: '',
          artEmpresaId: '',
          numeroSiniestro: ''
        });
        setReservaData({
          tipo: 'UNICA',
          fechaInicio: new Date().toISOString().split('T')[0],
          horaInicio: '08:00',
          fechaFin: '',
          horaFin: '',
          diasSemana: [],
        });
        setOrigenCoords(null);
        setDestinoCoords(null);
        setDistanciaEstimada(null);
        setActiveTab('reservados');
        fetchData();
      } else {
        toast.error(res.message || 'Error al guardar la reserva');
      }
    } catch (err) {
      toast.error('Error al guardar la reserva');
    } finally {
      setCreandoViaje(false);
    }
  };

  const abrirEditarReserva = (reserva: any) => {
    const partesNombre = String(reserva.cliente || '').trim().split(' ');
    const nombre = partesNombre[0] || '';
    const apellido = partesNombre.slice(1).join(' ');
    let diasParsed: string[] = [];
    if (reserva.diasSemana) {
      const mapaDias: Record<string, string> = {
        '0': '0', DOMINGO: '0',
        '1': '1', LUNES: '1',
        '2': '2', MARTES: '2',
        '3': '3', MIERCOLES: '3', MIÉRCOLES: '3',
        '4': '4', JUEVES: '4',
        '5': '5', VIERNES: '5',
        '6': '6', SABADO: '6', SÁBADO: '6',
      };
      let rawList: string[] = [];
      try {
        const parsed = typeof reserva.diasSemana === 'string' ? JSON.parse(reserva.diasSemana) : reserva.diasSemana;
        if (Array.isArray(parsed)) rawList = parsed.map((x) => String(x).trim());
      } catch {
        rawList = String(reserva.diasSemana).split(',').map((s) => s.trim()).filter(Boolean);
      }
      diasParsed = rawList.map((d) => mapaDias[d.toUpperCase()]).filter(Boolean);
    }

    setEditingReservaId(reserva.id);
    setModalMode('reserva');
    setPasajeroAutorizado('');
    setClientData({
      id: '',
      nombre,
      apellido,
      telefono: reserva.telefono || '',
      email: '',
      direccion: '',
      cuentaCorrienteHabilitada: false,
    });
    setTripData((prev) => ({
      ...prev,
      origen: reserva.origen || '',
      destino: reserva.destino || '',
      observaciones: reserva.observaciones || '',
    }));
    setIsOrigenSelected(true);
    setIsDestinoSelected(true);
    setReservaData({
      tipo: reserva.tipoRaw === 'PERIODICA' ? 'PERIODICA' : 'UNICA',
      fechaInicio: formatLocalYMD(reserva.rawFecha) || new Date().toISOString().split('T')[0],
      horaInicio: reserva.hora || '08:00',
      fechaFin: reserva.rawFechaFin ? formatLocalYMD(reserva.rawFechaFin) : '',
      horaFin: reserva.horaFin || '',
      diasSemana: diasParsed,
    });
    setModalStep(3);
    setIsModalOpen(true);
  };

  const handleEliminarReserva = async (reserva: any) => {
    if (!confirm(`¿Seguro que deseas eliminar la reserva de ${reserva.cliente} (${reserva.fecha} ${reserva.hora})?`)) {
      return;
    }
    try {
      const res = await coordinadorDashboardService.deleteReserva(reserva.id);
      if (res.success) {
        toast.success('Reserva eliminada');
        fetchData();
      } else {
        toast.error(res.message || 'No se pudo eliminar la reserva');
      }
    } catch {
      toast.error('Error al eliminar la reserva');
    }
  };

  // Ordenados por número de móvil; cada uno con su estado operativo para colorear los desplegables.
  const choferesParaAsignar = [
    ...choferesConectados.map((c: any) => ({ ...c, isOnline: true })),
    ...todosLosChoferes.filter(
      (c: any) => !choferesConectados.some((conn: any) => conn.id === c.id)
    )
  ]
    .map((c: any) => ({ ...c, estadoOperativo: estadoOperativoChofer(c.id, choferesConectados) }))
    .sort(compararPorNumeroChofer);

  // Texto y color de cada chofer en los desplegables
  const opcionChofer = (c: any) => {
    const info = infoEstadoChofer(c.estadoOperativo || estadoOperativoChofer(c.id, choferesConectados));
    return {
      style: info.style,
      prefijo: `${info.icono} ${prefijoMovil(c)}`,
      estadoTexto: info.texto,
    };
  };

  const renderLeyendaEstadosChofer = () => (
    <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-[10px] font-semibold">
      {LEYENDA_ESTADOS_CHOFER.map((e) => (
        <span key={e.estado} style={{ color: e.style.color }}>
          {e.icono} {e.texto}
        </span>
      ))}
    </div>
  );

  const openAssignModalForViaje = (viaje: any) => {
    setSelectedViajeId(viaje.id);
    // Por defecto, el primero disponible en la fila (orden de llegada); si no hay, el primero conectado.
    const defaultChofer =
      choferesConectados.find((c: any) => c.estado === 'disponible' && !c.proximoViajeArt) ||
      choferesConectados[0] ||
      choferesParaAsignar[0];
    if (defaultChofer) {
      setSelectedChoferId(defaultChofer.id);
      setSelectedVehiculoId(defaultChofer.vehiculo?.id || defaultChofer.vehiculoId || '');
    }
    setIsAssignModalOpen(true);
  };

  const openAssignModalForChofer = (chofer: any) => {
    if (viajesSinAsignar.length === 0) {
      toast.error('No hay viajes pendientes sin asignar en este momento');
      return;
    }
    setSelectedChoferId(chofer.id);
    setSelectedVehiculoId(chofer.vehiculo?.id || chofer.vehiculoId || '');
    setSelectedViajeId(viajesSinAsignar[0].id);
    setIsAssignModalOpen(true);
  };

  const handleChoferSelectChange = (choferId: string) => {
    setSelectedChoferId(choferId);
    const found = choferesParaAsignar.find((c: any) => c.id === choferId);
    if (found && (found.vehiculo?.id || found.vehiculoId)) {
      setSelectedVehiculoId(found.vehiculo?.id || found.vehiculoId);
    }
  };

  const handleAsignarViaje = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedViajeId) {
      toast.error('Seleccione el viaje a asignar');
      return;
    }
    if (!selectedChoferId) {
      toast.error('Seleccione un chofer para el viaje');
      return;
    }

    setAsignandoViaje(true);
    try {
      let res = await coordinadorDashboardService.asignarViaje(selectedViajeId, {
        choferId: selectedChoferId,
        vehiculoId: selectedVehiculoId || undefined
      });

      if (!res.success && res.code === 'BLOQUEO_MUTUO_EXISTENTE') {
        const confirmar = window.confirm(
          `${res.message || 'Existe un bloqueo mutuo entre este chofer y el pasajero.'}\n\n¿Querés forzar la asignación de todas formas?`
        );
        if (confirmar) {
          res = await coordinadorDashboardService.asignarViaje(selectedViajeId, {
            choferId: selectedChoferId,
            vehiculoId: selectedVehiculoId || undefined,
            forzarBloqueo: true
          });
        }
      }

      if (res.success) {
        toast.success('¡Auto y chofer asignados exitosamente!');
        setIsAssignModalOpen(false);
        setSelectedViajeId('');
        setSelectedChoferId('');
        setSelectedVehiculoId('');
        fetchData();
      } else {
        toast.error(res.message || 'Error al asignar el auto');
      }
    } catch (error) {
      toast.error('Error al asignar el viaje');
    } finally {
      setAsignandoViaje(false);
    }
  };

  const handleCancelarViaje = async (viajeId: string) => {
    if (!window.confirm('¿Confirmas que deseas cancelar este viaje?')) return;
    try {
      const res = await coordinadorDashboardService.actualizarEstadoViaje(viajeId, 'CANCELADO');
      if (res.success) {
        toast.success('Viaje cancelado correctamente');
        fetchData();
      } else {
        toast.error(res.message || 'Error al cancelar el viaje');
      }
    } catch (error) {
      toast.error('Error al cancelar el viaje');
    }
  };

  const handleRepetirViaje = (viaje: any) => {
    setTripData((prev) => ({
      ...prev,
      origen: viaje.origen || '',
      destino: viaje.destino || '',
      precio: viaje.precio ? viaje.precio.toString() : '',
      fecha: new Date().toISOString().split('T')[0],
      hora: new Date().toTimeString().slice(0, 5),
      tipoViaje: 'inmediato',
      observaciones: viaje.observaciones ? `Re-despacho: ${viaje.observaciones}` : 'Re-despacho de viaje previo'
    }));
    const nombreParts = (viaje.cliente || '').split(' ');
    setClientData((prev) => ({
      ...prev,
      nombre: nombreParts[0] || viaje.cliente || '',
      apellido: nombreParts.slice(1).join(' ') || '',
      telefono: viaje.telefono !== 'S/N' ? viaje.telefono : ''
    }));
    setModalStep(3);
    setIsModalOpen(true);
    toast.success('Datos del viaje precargados. Puedes editar y confirmar el nuevo pedido.');
  };

  const abrirDetalleViaje = (viaje: any) => {
    setSelectedHistorialViaje(viaje);
    setIsDetailModalOpen(true);
  };

  const exportarHistorialCSV = () => {
    if (filteredHistorial.length === 0) {
      toast.error('No hay viajes en la lista para exportar');
      return;
    }

    const headers = [
      'ID',
      'Fecha',
      'Hora',
      'Cliente',
      'Telefono',
      'Origen',
      'Destino',
      'Chofer',
      'Vehiculo',
      'Importe',
      'Estado',
      'Medio de Pago',
      'Motivo Cancelacion',
      'Cancelado Por',
      'Costo Cancelacion'
    ];

    const rows = filteredHistorial.map((v) => [
      v.id,
      v.fecha,
      v.hora,
      `"${(v.cliente || '').replace(/"/g, '""')}"`,
      `"${v.telefono || ''}"`,
      `"${(v.origen || '').replace(/"/g, '""')}"`,
      `"${(v.destino || '').replace(/"/g, '""')}"`,
      `"${(v.chofer || '').replace(/"/g, '""')}"`,
      `"${(v.vehiculo || '').replace(/"/g, '""')}"`,
      v.precio || 0,
      v.estadoRaw,
      v.metodoPago || 'EFECTIVO',
      `"${(v.motivoCancelacion || '').replace(/"/g, '""')}"`,
      v.canceladoPor || '',
      v.costoCancelacion || 0
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `viajes_planilla_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success('Planilla CSV descargada con éxito');
  };

  // 1. Carga ultrarrápida express (< 5s - Atajo F2)
  const abrirModalExpress = () => {
    setExpressData({
      telefono: '',
      nombre: '',
      apellido: '',
      origen: '',
      destino: '',
      precio: '',
      choferId: '',
      observaciones: '',
      prioridad: 'NORMAL',
      artEmpresaId: '',
      numeroSiniestro: '',
      esViajeLocal: true,
      cobrarDesdeBase: false
    });
    setPredictiveSuggestions([]);
    setSelectedPredictiveClient(null);
    setExpressOrigenSuggestions([]);
    setExpressDestinoSuggestions([]);
    setIsExpressOrigenSelected(false);
    setIsExpressDestinoSelected(false);
    setExpressOrigenCoords(null);
    setExpressDestinoCoords(null);
    setDistanciaExpressEstimada(null);
    setCalculandoPrecioExpress(false);
    setIsExpressModalOpen(true);
  };

  // Atajo global de teclado para Nuevo Viaje: F2 o Alt+N
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        openStepModal('viaje');
      } else if (e.altKey && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        openStepModal('viaje');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Búsqueda predictiva mientras el despachador tipea en el modal Express
  useEffect(() => {
    const term =
      expressData.telefono.trim().length >= 3
        ? expressData.telefono.trim()
        : expressData.apellido.trim().length >= 2
        ? expressData.apellido.trim()
        : expressData.nombre.trim();
    if (!term || term.length < 2) {
      setPredictiveSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.searchClientesPredictivo(term);
        if (res && res.success && res.data) {
          setPredictiveSuggestions(res.data);
        }
      } catch (err) {
        console.error('Error predictive search:', err);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [expressData.telefono, expressData.nombre, expressData.apellido]);

  // Autocompletado de dirección de origen para Despacho Express
  useEffect(() => {
    if (!isExpressModalOpen || isExpressOrigenSelected || !expressData.origen || expressData.origen.trim().length < 3) {
      setExpressOrigenSuggestions([]);
      return;
    }
    setBuscandoExpressOrigen(true);
    const delayDebounceFn = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.buscarSugerencias(expressData.origen.trim(), 'ex-origen');
        if (res && res.success && res.data) {
          setExpressOrigenSuggestions(res.data);
        }
      } catch (err) {
        console.error('Error fetching geocoding for express origen:', err);
      } finally {
        setBuscandoExpressOrigen(false);
      }
    }, 300);

    return () => {
      clearTimeout(delayDebounceFn);
      setBuscandoExpressOrigen(false);
    };
  }, [expressData.origen, isExpressOrigenSelected, isExpressModalOpen]);

  // Autocompletado de dirección de destino para Despacho Express
  useEffect(() => {
    if (!isExpressModalOpen || isExpressDestinoSelected || !expressData.destino || expressData.destino.trim().length < 3) {
      setExpressDestinoSuggestions([]);
      return;
    }
    setBuscandoExpressDestino(true);
    const delayDebounceFn = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.buscarSugerencias(expressData.destino.trim(), 'ex-destino');
        if (res && res.success && res.data) {
          setExpressDestinoSuggestions(res.data);
        }
      } catch (err) {
        console.error('Error fetching geocoding for express destino:', err);
      } finally {
        setBuscandoExpressDestino(false);
      }
    }, 300);

    return () => {
      clearTimeout(delayDebounceFn);
      setBuscandoExpressDestino(false);
    };
  }, [expressData.destino, isExpressDestinoSelected, isExpressModalOpen]);

  // Función para calcular o recalcular la tarifa en Despacho Express
  const ejecutarCalculoPrecioExpress = async () => {
    const origenTrim = expressData.origen?.trim();
    const destinoTrim = expressData.destino?.trim();

    if (!origenTrim || origenTrim.length < 3) return;
    if (!destinoTrim || destinoTrim.length < 3) return;

    setCalculandoPrecioExpress(true);
    try {
      const res = await coordinadorDashboardService.calcularPrecio(
        origenTrim,
        destinoTrim,
        {
          latOrigen: expressOrigenCoords?.lat,
          lonOrigen: expressOrigenCoords?.lon,
          latDestino: expressDestinoCoords?.lat,
          lonDestino: expressDestinoCoords?.lon,
          artEmpresaId: expressData.artEmpresaId || undefined,
          esViajeLocal: expressData.artEmpresaId ? expressData.esViajeLocal : undefined,
          cobrarDesdeBase: expressData.artEmpresaId && !expressData.esViajeLocal ? expressData.cobrarDesdeBase : undefined
        }
      );

      if (res && res.success && res.data) {
        const nuevoPrecio = res.data.precio ?? res.data.precioEstimado ?? res.data.precioSugerido;
        if (nuevoPrecio !== undefined && nuevoPrecio !== null) {
          setExpressData((prev) => ({ ...prev, precio: nuevoPrecio.toString() }));
        }
        if (res.data.distanciaKm !== undefined) {
          setDistanciaExpressEstimada(res.data.distanciaKm);
        }
        // Si el backend geocodificó y devolvió coordenadas, las preservamos
        if (res.data.coords?.origen && !expressOrigenCoords) {
          setExpressOrigenCoords(res.data.coords.origen);
        }
        if (res.data.coords?.destino && !expressDestinoCoords) {
          setExpressDestinoCoords(res.data.coords.destino);
        }
      }
    } catch (err) {
      console.error('Error calculando tarifa sugerida express:', err);
    } finally {
      setCalculandoPrecioExpress(false);
    }
  };

  // Cálculo automático de tarifa para Despacho Express
  useEffect(() => {
    if (!isExpressModalOpen) return;
    const origenTrim = expressData.origen?.trim();
    const destinoTrim = expressData.destino?.trim();

    if (!origenTrim || origenTrim.length < 3 || !destinoTrim || destinoTrim.length < 3 || destinoTrim.toLowerCase() === 'a convenir') {
      if (!destinoTrim || destinoTrim.toLowerCase() === 'a convenir') {
        setDistanciaExpressEstimada(null);
      }
      return;
    }

    const timer = setTimeout(() => {
      ejecutarCalculoPrecioExpress();
    }, 450);

    return () => clearTimeout(timer);
  }, [expressData.origen, expressData.destino, expressData.artEmpresaId, expressData.esViajeLocal, expressData.cobrarDesdeBase, expressOrigenCoords, expressDestinoCoords, isExpressModalOpen]);

  const seleccionarClientePredictivo = (c: any) => {
    setSelectedPredictiveClient(c);
    setExpressData((prev) => ({
      ...prev,
      telefono: c.telefono || prev.telefono,
      nombre: c.nombre || prev.nombre,
      apellido: c.apellido || prev.apellido,
      origen: c.origenesHabituales?.[0] || c.direccion || prev.origen,
      destino: c.destinosHabituales?.[0] || prev.destino
    }));
    setIsExpressOrigenSelected(true);
    setIsExpressDestinoSelected(true);
    setExpressOrigenSuggestions([]);
    setExpressDestinoSuggestions([]);
    setPredictiveSuggestions([]);
  };

  const handleSubmitExpress = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!expressData.telefono.trim() || !expressData.origen.trim()) {
      toast.error('Teléfono y origen son obligatorios');
      return;
    }

    setCreandoViajeExpress(true);
    try {
      const payload = {
        telefono: expressData.telefono,
        nombre: expressData.nombre,
        apellido: expressData.apellido,
        origen: expressData.origen,
        destino: expressData.destino || 'A convenir',
        precio: expressData.precio,
        choferId: expressData.choferId || undefined,
        observaciones: expressData.observaciones,
        prioridad: expressData.prioridad,
        artEmpresaId: expressData.artEmpresaId || undefined,
        numeroSiniestro: expressData.numeroSiniestro || undefined,
        esViajeLocal: expressData.artEmpresaId ? expressData.esViajeLocal : undefined,
        cobrarDesdeBase: expressData.artEmpresaId && !expressData.esViajeLocal ? expressData.cobrarDesdeBase : undefined,
        distanciaKm: distanciaExpressEstimada ?? undefined
      };

      let res = await coordinadorDashboardService.crearViajeExpress(payload);

      if (res && !res.success && res.code === 'BLOQUEO_MUTUO_EXISTENTE') {
        const confirmar = window.confirm(
          `${res.message || 'Existe un bloqueo mutuo entre este chofer y el pasajero.'}\n\n¿Querés forzar la asignación de todas formas?`
        );
        if (confirmar) {
          res = await coordinadorDashboardService.crearViajeExpress({
            ...payload,
            forzarBloqueo: true
          });
        }
      }

      if (res && res.success) {
        toast.success(res.message || '¡Viaje express despachado con éxito!');
        setIsExpressModalOpen(false);
        fetchData();
      } else {
        toast.error(res?.message || 'Error al despachar viaje express');
      }
    } catch (err) {
      console.error('Error despachando express:', err);
      toast.error('Error de red al despachar viaje express');
    } finally {
      setCreandoViajeExpress(false);
    }
  };

  // 3. Reasignación rápida en caliente de móvil (1 clic)
  const abrirModalReasignar = (viaje: any) => {
    setViajeAReasignar(viaje);
    setNuevoChoferIdReasignar('');
    setMotivoReasignar('Desperfecto mecánico / Pinchadura');
    setOtroMotivoReasignar('');
    setIsReassignModalOpen(true);
  };

  const handleConfirmarReasignar = async () => {
    if (!viajeAReasignar || !nuevoChoferIdReasignar) {
      toast.error('Debe seleccionar el nuevo chofer de reemplazo');
      return;
    }

    const motivoFinal = motivoReasignar === 'Otro' ? otroMotivoReasignar || 'Reasignación operativa' : motivoReasignar;

    setReasignandoEnCaliente(true);
    try {
      let res = await coordinadorDashboardService.reasignarViaje(viajeAReasignar.id, {
        nuevoChoferId: nuevoChoferIdReasignar,
        motivo: motivoFinal
      });

      if (res && !res.success && res.code === 'BLOQUEO_MUTUO_EXISTENTE') {
        const confirmar = window.confirm(
          `${res.message || 'Existe un bloqueo mutuo entre este chofer y el pasajero.'}\n\n¿Querés forzar la reasignación de todas formas?`
        );
        if (confirmar) {
          res = await coordinadorDashboardService.reasignarViaje(viajeAReasignar.id, {
            nuevoChoferId: nuevoChoferIdReasignar,
            motivo: motivoFinal,
            forzarBloqueo: true
          });
        }
      }

      if (res && res.success) {
        toast.success(res.message || '¡Viaje transferido exitosamente al nuevo móvil!');
        setIsReassignModalOpen(false);
        setViajeAReasignar(null);
        fetchData();
      } else {
        toast.error(res?.message || 'No se pudo reasignar el viaje');
      }
    } catch (err) {
      console.error('Error reasignando viaje:', err);
      toast.error('Error al reasignar el viaje en caliente');
    } finally {
      setReasignandoEnCaliente(false);
    }
  };

  // 4. Auditoría de cancelaciones y cierres de app de choferes
  const cargarAuditoriaCancelaciones = async () => {
    setLoadingAuditoria(true);
    try {
      const [res, resApp] = await Promise.all([
        coordinadorDashboardService.getAuditoriaCancelaciones({
          canceladoPor: filtroCanceladoPor !== 'TODOS' ? filtroCanceladoPor : undefined
        }),
        coordinadorDashboardService.getAuditoriaAppChoferes(7),
      ]);
      if (res && res.success && res.data) {
        setAuditoriaData(res.data);
      }
      if (resApp && resApp.success && Array.isArray(resApp.data)) {
        setAuditoriaAppChoferes(resApp.data);
      }
    } catch (err) {
      console.error('Error cargando auditoría:', err);
    } finally {
      setLoadingAuditoria(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'historial' && subTabHistorial === 'auditoria') {
      cargarAuditoriaCancelaciones();
    }
  }, [activeTab, subTabHistorial, filtroCanceladoPor]);

  const imprimirPlanillaTurno = () => {
    window.print();
  };

  const selectedViajeObj = viajesSinAsignar.find((v) => v.id === selectedViajeId);

  const formatLocalYMD = (dateVal: any) => {
    if (!dateVal) return '';
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const matchesFechaFiltro = (rawDate: any) => {
    if (!filtroFecha) return true;
    if (!rawDate) return false;
    return formatLocalYMD(rawDate) === filtroFecha;
  };

  const matchesMovilFiltro = (item: any) => {
    if (!filtroMovil) return true;
    if (filtroMovil.startsWith('chofer:')) {
      const targetChoferId = filtroMovil.replace('chofer:', '');
      const itemChoferId = item.choferId || item.chofer?.id || item.rawViaje?.choferId || item.rawViaje?.chofer?.id || (item.estado && !item.origen ? item.id : '');
      return itemChoferId === targetChoferId;
    }
    if (filtroMovil.startsWith('veh:')) {
      const targetVehId = filtroMovil.replace('veh:', '');
      const itemVehId = item.vehiculoId || item.vehiculo?.id || item.rawViaje?.vehiculoId || item.rawViaje?.vehiculo?.id || item.rawViaje?.chofer?.vehiculo?.id || '';
      return itemVehId === targetVehId;
    }
    return true;
  };

  const filterList = (items: any[], options?: { applyDate?: boolean; applyMovil?: boolean }) => {
    const applyDate = options?.applyDate ?? true;
    const applyMovil = options?.applyMovil ?? true;
    let filtered = items;

    if (applyDate && filtroFecha) {
      filtered = filtered.filter((item: any) => matchesFechaFiltro(item.rawFecha || item.fechaInicio || item.fecha));
    }

    if (applyMovil && filtroMovil) {
      filtered = filtered.filter((item: any) => matchesMovilFiltro(item));
    }

    if (!searchTerm.trim()) return filtered;
    const term = searchTerm.toLowerCase();
    return filtered.filter((item: any) => {
      const cliente = (item.cliente || '').toLowerCase();
      const telefono = (item.telefono || '').toLowerCase();
      const origen = (item.origen || '').toLowerCase();
      const destino = (item.destino || '').toLowerCase();
      const chofer = (typeof item.chofer === 'string' ? item.chofer : `${item.chofer?.nombre || item.nombre || ''} ${item.chofer?.apellido || item.apellido || ''}`).toLowerCase();
      const vehiculo = (typeof item.vehiculo === 'string' ? item.vehiculo : (item.vehiculo?.patente ? `${item.vehiculo.patente} ${item.vehiculo.marca} ${item.vehiculo.modelo}` : '')).toLowerCase();
      return (
        cliente.includes(term) ||
        telefono.includes(term) ||
        origen.includes(term) ||
        destino.includes(term) ||
        chofer.includes(term) ||
        vehiculo.includes(term)
      );
    });
  };

  const filterHistorial = (items: any[]) => {
    let filtered = items;

    if (historialFiltroEstado !== 'TODOS') {
      filtered = filtered.filter((v) => v.estadoRaw === historialFiltroEstado);
    }

    if (filtroFecha) {
      filtered = filtered.filter((v) => matchesFechaFiltro(v.rawFecha));
    } else if (historialFiltroFecha !== 'todos') {
      const now = new Date();
      filtered = filtered.filter((v) => {
        if (!v.rawFecha) return true;
        const tripDate = new Date(v.rawFecha);
        if (historialFiltroFecha === 'hoy') {
          return tripDate.toDateString() === now.toDateString();
        } else if (historialFiltroFecha === 'semana') {
          const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          return tripDate >= sevenDaysAgo;
        } else if (historialFiltroFecha === 'mes') {
          const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          return tripDate >= thirtyDaysAgo;
        }
        return true;
      });
    }

    if (filtroMovil) {
      filtered = filtered.filter((v) => matchesMovilFiltro(v));
    }

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter((item: any) => {
        const cliente = (item.cliente || '').toLowerCase();
        const telefono = (item.telefono || '').toLowerCase();
        const origen = (item.origen || '').toLowerCase();
        const destino = (item.destino || '').toLowerCase();
        const chofer = (item.chofer || '').toLowerCase();
        const vehiculo = (item.vehiculo || '').toLowerCase();
        const motivo = (item.motivoCancelacion || '').toLowerCase();
        const canceladoPor = (item.canceladoPor || '').toLowerCase();
        const id = (item.id || '').toLowerCase();
        return (
          cliente.includes(term) ||
          telefono.includes(term) ||
          origen.includes(term) ||
          destino.includes(term) ||
          chofer.includes(term) ||
          vehiculo.includes(term) ||
          motivo.includes(term) ||
          canceladoPor.includes(term) ||
          id.includes(term)
        );
      });
    }

    return filtered;
  };

  const viajesSinAsignarNormales = viajesSinAsignar.filter((v) => !v.artEmpresaId && !v.artEmpresa);
  const viajesSinAsignarArt = [...viajesSinAsignar.filter((v) => Boolean(v.artEmpresaId || v.artEmpresa))].sort(
    (a, b) => new Date(a.rawFecha || 0).getTime() - new Date(b.rawFecha || 0).getTime()
  );

  const filteredEnCurso = filterList(viajesEnCurso, { applyDate: true, applyMovil: true });
  const filteredSinAsignar = filterList(viajesSinAsignarNormales, { applyDate: true, applyMovil: false });
  const filteredSinAsignarArt = filterList(viajesSinAsignarArt, { applyDate: true, applyMovil: false });
  const filteredReservas = filterList(reservas, { applyDate: true, applyMovil: true });
  const filteredChoferes = filterList(choferesConectados, { applyDate: false, applyMovil: true });
  const filteredHistorial = filterHistorial(viajesHistorial);
  const filteredAuditoriaViajes = (auditoriaData?.viajes || []).filter((v: any) => {
    if (filtroFecha && !matchesFechaFiltro(v.fecha)) return false;
    if (filtroMovil && !matchesMovilFiltro(v)) return false;
    return true;
  });

  const paginateItems = <T,>(items: T[]) => {
    const totalPages = Math.max(1, Math.ceil(items.length / ITEMS_PER_PAGE));
    const safePage = Math.min(currentPage, totalPages);
    const startIdx = (safePage - 1) * ITEMS_PER_PAGE;
    return items.slice(startIdx, startIdx + ITEMS_PER_PAGE);
  };

  const paginatedEnCurso = paginateItems(filteredEnCurso);
  const paginatedSinAsignar = paginateItems(filteredSinAsignar);
  const paginatedSinAsignarArt = paginateItems(filteredSinAsignarArt);
  const paginatedReservas = paginateItems(filteredReservas);
  const paginatedHistorial = paginateItems(filteredHistorial);
  const paginatedAuditoriaViajes = paginateItems(filteredAuditoriaViajes);

  const movilOptions = (() => {
    const usedVehIds = new Set<string>();
    const choferOpts = [...todosLosChoferes]
      .sort((a, b) => {
        const numA = Number(a.numeroChofer) || 999999;
        const numB = Number(b.numeroChofer) || 999999;
        if (numA !== numB) return numA - numB;
        return `${a.nombre} ${a.apellido}`.localeCompare(`${b.nombre} ${b.apellido}`);
      })
      .map((c: any) => {
        if (c.vehiculo?.id) usedVehIds.add(c.vehiculo.id);
        const numLabel = c.numeroChofer ? `Móvil #${c.numeroChofer}${c.esFranquero ? ' (Franquero)' : ''} - ` : '';
        const vehLabel = c.vehiculo?.patente ? ` (${c.vehiculo.patente})` : '';
        const info = infoEstadoChofer(estadoOperativoChofer(c.id, choferesConectados));
        return {
          value: `chofer:${c.id}`,
          label: `${info.icono} ${numLabel}${c.nombre} ${c.apellido}${vehLabel}`,
          style: info.style as React.CSSProperties | undefined,
        };
      });

    const extraVehOpts = todosLosVehiculos
      .filter((v: any) => !usedVehIds.has(v.id))
      .map((v: any) => ({
        value: `veh:${v.id}`,
        label: `Vehículo ${v.patente} (${v.marca} ${v.modelo})`,
        style: undefined as React.CSSProperties | undefined,
      }));

    return [...choferOpts, ...extraVehOpts];
  })();

  const renderPagination = (totalItems: number) => {
    if (totalItems === 0) return null;
    const totalPages = Math.max(1, Math.ceil(totalItems / ITEMS_PER_PAGE));
    const safePage = Math.min(currentPage, totalPages);
    const startItem = (safePage - 1) * ITEMS_PER_PAGE + 1;
    const endItem = Math.min(safePage * ITEMS_PER_PAGE, totalItems);

    const getVisiblePages = () => {
      if (totalPages <= 7) {
        return Array.from({ length: totalPages }, (_, i) => i + 1);
      }
      const pages: (number | string)[] = [1];
      if (safePage > 3) pages.push('...');
      const start = Math.max(2, safePage - 1);
      const end = Math.min(totalPages - 1, safePage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (safePage < totalPages - 2) pages.push('...');
      pages.push(totalPages);
      return pages;
    };

    return (
      <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-gray-600">
        <div>
          Mostrando <span className="font-semibold text-gray-900">{startItem}</span>–<span className="font-semibold text-gray-900">{endItem}</span> de{' '}
          <span className="font-semibold text-gray-900">{totalItems}</span> viajes
          <span className="text-gray-400 ml-1">(máx. {ITEMS_PER_PAGE} por hoja)</span>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              className="px-2.5 py-1 rounded-md border border-gray-300 bg-white text-gray-700 font-medium hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Anterior
            </button>

            {getVisiblePages().map((page, idx) =>
              typeof page === 'number' ? (
                <button
                  key={page}
                  type="button"
                  onClick={() => setCurrentPage(page)}
                  className={`min-w-[28px] px-2 py-1 rounded-md font-semibold transition-colors ${
                    page === safePage
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  {page}
                </button>
              ) : (
                <span key={`ellipsis-${idx}`} className="px-1 text-gray-400">
                  ...
                </span>
              )
            )}

            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className="px-2.5 py-1 rounded-md border border-gray-300 bg-white text-gray-700 font-medium hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Siguiente
            </button>
          </div>
        )}
      </div>
    );
  };

  const historialTotalCount = filteredHistorial.length;
  const historialCompletadosCount = filteredHistorial.filter((v) => v.estadoRaw === 'COMPLETADO').length;
  const historialCanceladosCount = filteredHistorial.filter((v) => v.estadoRaw === 'CANCELADO').length;
  const historialTotalRecaudado = filteredHistorial
    .filter((v) => v.estadoRaw === 'COMPLETADO')
    .reduce((acc, v) => acc + (Number(v.precio) || 0), 0);
  const historialEfectividad =
    historialTotalCount > 0 ? Math.round((historialCompletadosCount / historialTotalCount) * 100) : 100;

  const tabs = [
    { id: 'en-curso', label: 'Viajes en Curso', icon: Car, count: stats.viajesEnCurso },
    { id: 'sin-asignar', label: 'Sin Asignar', icon: Clock, count: viajesSinAsignarNormales.length, alert: viajesSinAsignarNormales.length > 0 },
    { id: 'sin-asignar-art', label: 'ART Sin Asignar', icon: Shield, count: viajesSinAsignarArt.length, isArt: true },
    { id: 'reservados', label: 'Reservados', icon: Calendar, count: stats.viajesReservados },
    { id: 'conectados', label: 'Conectados', icon: Users, count: choferesConectados.length },
    { id: 'historial', label: 'Finalizados / Anulados', icon: CheckCircle2, count: filteredHistorial.length }
  ];

  const hasAlerts = viajesSinAsignarNormales.length > 0;

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col overflow-x-clip w-full">
      {/* Header */}
      <div className="sticky top-0 z-30 bg-white shadow-sm border-b shrink-0">
        <div className="w-full px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center py-3 sm:py-4 gap-3">
            <div className="flex items-center gap-3">
              <LogoBruno size={42} />
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Dashboard Coordinador</h1>
                <p className="text-xs sm:text-sm text-gray-600">Bienvenido, {user?.coordinador?.nombre || user?.email}</p>
              </div>
            </div>
            
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {/* Estado de Atención de la Central (Abierta / Pausada por tormenta o emergencia) */}
              <button
                type="button"
                onClick={() => setIsEstadoCentralModalOpen(true)}
                className={`px-3 py-1.5 sm:py-2 rounded-lg flex items-center space-x-1.5 text-xs sm:text-sm font-extrabold border shadow-sm transition-all cursor-pointer ${
                  agenciaAbierta
                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                    : 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700 animate-pulse'
                }`}
                title="Configurar Estado de Atención de la Central (Pausa por tormenta, calles intransitables, etc.)"
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    agenciaAbierta ? 'bg-emerald-500 animate-pulse' : 'bg-white'
                  }`}
                />
                <span>{agenciaAbierta ? 'Central Abierta' : '⛔ Central en Pausa'}</span>
              </button>

              {/* Botón Silenciar/Activar Alarma de Despacho */}
              <button
                type="button"
                onClick={toggleSonidoAlarma}
                className={`p-2 rounded-lg transition-colors border ${
                  sonidoAlarmaHabilitado
                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                    : 'text-gray-400 bg-gray-100 border-gray-200 hover:bg-gray-200'
                }`}
                title={sonidoAlarmaHabilitado ? '🔊 Alarma acústica activada (clic para silenciar)' : '🔇 Alarma acústica silenciada (clic para activar sonido)'}
              >
                {sonidoAlarmaHabilitado ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>

              {/* Botón de Cotizaciones Larga Distancia >= 20 km */}
              {cotizacionesLargaDistancia.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsLargaDistanciaModalOpen(true)}
                  className="bg-indigo-700 hover:bg-indigo-800 text-white px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg flex items-center space-x-1.5 text-xs sm:text-sm font-extrabold shadow-md animate-pulse cursor-pointer"
                  title="Consultas de larga distancia, envíos o mandados pendientes de cotización"
                >
                  <Route className="h-4 w-4 text-amber-300" />
                  <span>Cotizar ({cotizacionesLargaDistancia.length})</span>
                </button>
              )}

              {/* Enviar mensaje a uno, varios o todos los choferes */}
              <button
                type="button"
                onClick={() => {
                  setIsMensajeChoferesOpen(true);
                  setRespuestasSinLeer(0);
                }}
                className="relative bg-sky-600 text-white px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg flex items-center space-x-1.5 hover:bg-sky-700 transition-colors text-xs sm:text-sm font-semibold shadow-sm"
                title="Enviar mensaje a uno, varios o todos los choferes"
              >
                <MessageSquare className="h-4 w-4" />
                <span className="hidden md:inline">Mensaje a Choferes</span>
                <span className="md:hidden">Msj</span>
                {respuestasSinLeer > 0 && (
                  <span className="ml-1 px-1.5 py-0.5 text-[10px] font-extrabold rounded-full bg-amber-400 text-slate-950">
                    {respuestasSinLeer}
                  </span>
                )}
              </button>

              {/* Viajes de prueba: solo origen y destino, despacho automático */}
              <button
                type="button"
                onClick={abrirViajePrueba}
                className="bg-amber-500 text-white px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg flex items-center space-x-1.5 hover:bg-amber-600 transition-colors text-xs sm:text-sm font-semibold shadow-sm"
                title="Crear un viaje de prueba sin datos del pasajero"
              >
                <span>🧪</span>
                <span>Viajes de prueba</span>
              </button>

              {/* Botón Nuevo Viaje Rápido (F2) */}
              <button 
                type="button"
                onClick={() => openStepModal('viaje')}
                className="bg-green-600 text-white px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg flex items-center space-x-1.5 hover:bg-green-700 transition-colors text-xs sm:text-sm font-semibold shadow-sm"
                title="Crear Nuevo Viaje (Atajo: Tecla F2)"
              >
                <Plus className="h-4 w-4" />
                <span>Nuevo Viaje (F2)</span>
              </button>

              {/* Cierre de Caja */}
              <Link 
                href="/coordinador/cierre"
                className="bg-emerald-600 text-white px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg flex items-center space-x-1.5 hover:bg-emerald-700 transition-colors text-xs sm:text-sm font-medium"
              >
                <DollarSign className="h-4 w-4" />
                <span className="hidden md:inline">Cierre de Caja Chofer</span>
                <span className="md:hidden">Caja</span>
              </Link>

              {/* Mapa en tiempo real */}
              <Link 
                href="/coordinador/mapa"
                className="bg-blue-600 text-white px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg flex items-center space-x-1.5 hover:bg-blue-700 transition-colors text-xs sm:text-sm font-medium"
              >
                <MapPin className="h-4 w-4" />
                <span className="hidden md:inline">Ver Mapa</span>
                <span className="md:hidden">Mapa</span>
              </Link>

              {/* Botón de Ayuda */}
              <HelpGuideButton role="COORDINADOR" variant="header-light" />

              {/* Cerrar sesión */}
              <button 
                type="button"
                onClick={handleLogout}
                className="bg-red-600 text-white px-3 py-1.5 sm:py-2 rounded-lg flex items-center space-x-1 hover:bg-red-700 transition-colors text-xs sm:text-sm font-medium"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Salir</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Banner fijo cuando la Central está en Pausa / Cerrada (ej. tormenta o calles intransitables) */}
      {!agenciaAbierta && (
        <div className="bg-gradient-to-r from-rose-700 via-red-700 to-rose-800 text-white px-4 py-3 shadow-lg shrink-0 border-b-2 border-rose-950">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-start sm:items-center gap-3">
              <span className="p-2 bg-white/15 rounded-xl shrink-0">
                <CloudRain className="h-5 w-5 text-rose-100" />
              </span>
              <div>
                <p className="font-black text-xs sm:text-sm uppercase tracking-wide flex items-center gap-2">
                  <span>⛔ CENTRAL EN PAUSA / CERRADA TEMPORALMENTE</span>
                </p>
                <p className="text-xs text-rose-100 mt-0.5">
                  <strong>Aviso activo en Bot de WhatsApp y App:</strong> &ldquo;{mensajeCierre || 'La agencia se encuentra momentáneamente cerrada.'}&rdquo;
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
              <button
                type="button"
                disabled={isGuardandoEstadoCentral}
                onClick={() => handleCambiarEstadoCentral(true)}
                className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-3.5 py-1.5 rounded-lg text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Reabrir Central Ahora</span>
              </button>
              <button
                type="button"
                onClick={() => setIsEstadoCentralModalOpen(true)}
                className="bg-white/15 hover:bg-white/25 text-white border border-white/30 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                Editar aviso
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Banner de Solicitud de Atención Humana en WhatsApp con Cronómetro de 10 minutos */}
      {solicitudesAtencion.length > 0 && solicitudesAtencion.map((sol) => {
        const segsRestantes = Math.max(0, Math.floor((sol.expiraAt - Date.now()) / 1000));
        const minutos = Math.floor(segsRestantes / 60);
        const segundos = segsRestantes % 60;
        const tiempoStr = `${String(minutos).padStart(2, '0')}:${String(segundos).padStart(2, '0')}`;

        return (
          <div
            key={sol.telefono}
            className="bg-gradient-to-r from-emerald-700 via-teal-700 to-emerald-800 text-white p-3 sm:p-4 shadow-lg shrink-0 border-b-2 border-emerald-950 animate-in slide-in-from-top-3 duration-300"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center space-x-3">
                <span className="p-2 bg-white/20 rounded-full shrink-0 animate-pulse">
                  <MessageSquare className="h-5 w-5 text-white" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-black text-sm">
                      💬 ATENCIÓN HUMANA EN WHATSAPP
                    </p>
                    <span className="font-mono bg-black/35 text-emerald-200 px-2.5 py-0.5 rounded-full text-xs font-black border border-emerald-300/40 tracking-wider">
                      ⏱️ {tiempoStr} restantes para reconectar bot
                    </span>
                  </div>
                  <p className="text-xs text-emerald-100 mt-0.5">
                    <strong>Pasajero:</strong> {sol.nombre} ({sol.telefono})
                    {sol.mensaje && ` • "${sol.mensaje}"`}
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-2 shrink-0 self-end sm:self-auto">
                <a
                  href={`https://wa.me/${sol.telefono.replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bg-white text-emerald-950 hover:bg-emerald-50 px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-md transition-all hover:scale-105 cursor-pointer flex items-center space-x-1"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Abrir WhatsApp Web</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    socketRef.current?.emit('reanudar_bot_whatsapp', { telefono: sol.telefono });
                    setSolicitudesAtencion((prev) => prev.filter((s) => s.telefono !== sol.telefono));
                    toast.success(`Bot reconectado para ${sol.nombre}`);
                  }}
                  className="bg-emerald-900/80 hover:bg-emerald-950 text-emerald-200 border border-emerald-400/40 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors"
                  title="Reconectar bot inmediatamente"
                >
                  Reconectar Bot
                </button>
                <button
                  type="button"
                  onClick={() => setSolicitudesAtencion((prev) => prev.filter((s) => s.telefono !== sol.telefono))}
                  className="p-1.5 text-white/80 hover:text-white rounded-lg hover:bg-white/10"
                  title="Ocultar aviso"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        );
      })}

      {/* Banner de Consultas de Larga Distancia >= 20 km esperando precio */}
      {cotizacionesLargaDistancia.length > 0 && (
        <div className="bg-gradient-to-r from-indigo-900 via-indigo-800 to-purple-900 text-white p-3 sm:p-4 shadow-lg shrink-0 border-b-2 border-indigo-950 animate-in slide-in-from-top-3 duration-300">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center space-x-3">
              <span className="p-2 bg-amber-400/20 rounded-full shrink-0 animate-bounce">
                <Route className="h-5 w-5 text-amber-300" />
              </span>
              <div>
                <p className="font-black text-sm sm:text-base flex flex-wrap items-center gap-2">
                  <span>
                    {cotizacionesLargaDistancia[0].tipoServicio === 'ENVIO'
                      ? '📦'
                      : cotizacionesLargaDistancia[0].tipoServicio === 'MANDADO'
                      ? '🛍️'
                      : '🛣️'}{' '}
                    {cotizacionesLargaDistancia.length}{' '}
                    {cotizacionesLargaDistancia.length === 1
                      ? cotizacionesLargaDistancia[0].tipoServicio === 'ENVIO'
                        ? 'ENVÍO SIN COTIZAR'
                        : cotizacionesLargaDistancia[0].tipoServicio === 'MANDADO'
                        ? 'MANDADO SIN COTIZAR'
                        : 'CONSULTA LARGA DISTANCIA (≥ 20 KM) SIN COTIZAR'
                      : 'CONSULTAS PENDIENTES DE COTIZAR'}
                  </span>
                </p>
                <p className="text-xs text-indigo-100 mt-0.5">
                  <strong>{cotizacionesLargaDistancia[0].canal === 'WHATSAPP' ? '💬 WhatsApp' : '📱 App'}:</strong>{' '}
                  {cotizacionesLargaDistancia[0].clienteNombre} (~{Number(cotizacionesLargaDistancia[0].distanciaKm || 0).toFixed(1)} km) •{' '}
                  {cotizacionesLargaDistancia[0].origen} ➔ {cotizacionesLargaDistancia[0].destino}
                  {cotizacionesLargaDistancia[0].detalleEncargo ? ` • "${cotizacionesLargaDistancia[0].detalleEncargo}"` : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-2 shrink-0 self-end sm:self-auto">
              <button
                type="button"
                onClick={() => setIsLargaDistanciaModalOpen(true)}
                className="bg-amber-400 hover:bg-amber-300 text-slate-950 px-4 py-2 rounded-xl text-xs font-black shadow-md transition-all hover:scale-105 cursor-pointer flex items-center space-x-1.5"
              >
                <DollarSign className="h-4 w-4" />
                <span>Ingresar Precio y Notificar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Banner de Notificación y Alerta Visual de Nuevo Pedido Entrante */}
      {alertaNuevoViajeBanner && (
        <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 text-white p-3 sm:p-4 shadow-lg shrink-0 border-b-2 border-orange-700 animate-in slide-in-from-top-3 duration-300">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center space-x-3">
              <span className="p-2 bg-white/20 rounded-full animate-bounce shrink-0">
                <Bell className="h-5 w-5 text-white" />
              </span>
              <div>
                <p className="font-extrabold text-sm sm:text-base flex items-center space-x-2">
                  <span>🚨 ¡NUEVO PEDIDO ENTRANTE!</span>
                  <span className="bg-black/25 text-xs px-2 py-0.5 rounded font-mono">
                    #{alertaNuevoViajeBanner.id ? alertaNuevoViajeBanner.id.slice(-6) : 'NUEVO'}
                  </span>
                </p>
                <p className="text-xs text-amber-100 mt-0.5">
                  <strong>Pasajero:</strong> {alertaNuevoViajeBanner.clienteNombre || alertaNuevoViajeBanner.cliente || 'Pasajero'} ({alertaNuevoViajeBanner.clienteTelefono || alertaNuevoViajeBanner.telefono || 'Sin Tel'}) • <strong>Origen:</strong> {alertaNuevoViajeBanner.origen} ➔ <strong>Destino:</strong> {alertaNuevoViajeBanner.destino}
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-2 shrink-0 self-end sm:self-auto">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('sin-asignar');
                  openAssignModalForViaje(alertaNuevoViajeBanner);
                  setAlertaNuevoViajeBanner(null);
                }}
                className="bg-white text-orange-800 hover:bg-amber-50 px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-md transition-all hover:scale-105 cursor-pointer flex items-center space-x-1"
              >
                <Car className="h-3.5 w-3.5" />
                <span>Asignar Móvil Inmediato</span>
              </button>
              <button
                type="button"
                onClick={() => setAlertaNuevoViajeBanner(null)}
                className="p-1.5 text-white/80 hover:text-white rounded-lg hover:bg-white/10"
                title="Cerrar aviso"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Alerta de viajes sin asignar */}
      {hasAlerts && (
        <div className="bg-red-50 border-l-4 border-red-500 p-3 sm:p-4 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center">
              <AlertTriangle className="h-5 w-5 text-red-500 mr-2.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-red-900">
                  ¡Atención! Tienes {stats.viajesSinAsignar} viaje{stats.viajesSinAsignar > 1 ? 's' : ''} sin asignar
                </p>
                <p className="text-xs text-red-700">
                  Asigna choferes y vehículos lo antes posible para evitar retrasos
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-2 self-start sm:self-auto shrink-0">
              <button 
                type="button"
                onClick={abrirModalLoteOptimo}
                className="bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1.5 shadow transition-all hover:scale-105 cursor-pointer"
              >
                <Zap className="h-3.5 w-3.5 fill-current" />
                <span>Despacho Óptimo (Lote)</span>
              </button>
              <button 
                type="button"
                onClick={() => setActiveTab('sin-asignar')}
                className="bg-red-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-red-700 transition-colors"
              >
                Ver Viajes
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col lg:flex-row-reverse min-w-0 w-full">
        {/* Panel principal - Tablas */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Estadísticas rápidas */}
          <div className="bg-white shadow-sm border-b p-3 sm:p-4 shrink-0">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4">
              <div className="text-center p-2 rounded-lg bg-blue-50/40 border border-blue-100/50">
                <div className="text-xl sm:text-2xl font-bold text-blue-600">{stats.viajesEnCurso}</div>
                <div className="text-xs sm:text-sm text-gray-600">En Curso</div>
              </div>
              <div className={`text-center p-2 rounded-lg border ${hasAlerts ? 'bg-red-50 border-red-200' : 'bg-amber-50/40 border-amber-100/50'}`}>
                <div className={`text-xl sm:text-2xl font-bold flex items-center justify-center gap-1 ${hasAlerts ? 'text-red-600' : 'text-yellow-600'}`}>
                  <span>{stats.viajesSinAsignar}</span>
                  {hasAlerts && (
                    <span className="inline-block animate-pulse">
                      <AlertTriangle className="h-4 w-4 text-red-500" />
                    </span>
                  )}
                </div>
                <div className="text-xs sm:text-sm text-gray-600">Sin Asignar</div>
              </div>
              <div className="text-center p-2 rounded-lg bg-green-50/40 border border-green-100/50">
                <div className="text-xl sm:text-2xl font-bold text-green-600">{stats.choferesDisponibles}</div>
                <div className="text-xs sm:text-sm text-gray-600">Choferes</div>
              </div>
              <div className="text-center p-2 rounded-lg bg-purple-50/40 border border-purple-100/50">
                <div className="text-xl sm:text-2xl font-bold text-purple-600">{stats.vehiculosDisponibles}</div>
                <div className="text-xs sm:text-sm text-gray-600">Vehículos</div>
              </div>
            </div>
          </div>

          {/* Barra de búsqueda */}
          <div className="bg-white shadow-sm border-b p-3 sm:p-4 shrink-0">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
                  <input
                    type="text"
                    placeholder="Buscar por cliente, teléfono, chofer, dirección..."
                    className="w-full pl-9 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                  {searchTerm && (
                    <button 
                      type="button"
                      onClick={() => setSearchTerm('')}
                      className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                {/* Selector de Fecha */}
                <div className="relative flex items-center">
                  <Calendar className="absolute left-2.5 text-gray-400 h-4 w-4 pointer-events-none" />
                  <input
                    type="date"
                    value={filtroFecha}
                    onChange={(e) => setFiltroFecha(e.target.value)}
                    title="Consultar viajes de una fecha específica"
                    className="pl-8 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 bg-white text-gray-700"
                  />
                </div>

                {/* Selector de Móvil / Chofer */}
                <div className="relative flex items-center min-w-[180px] sm:min-w-[210px]">
                  <Car className="absolute left-2.5 text-gray-400 h-4 w-4 pointer-events-none" />
                  <select
                    value={filtroMovil}
                    onChange={(e) => setFiltroMovil(e.target.value)}
                    title="Filtrar viajes por móvil / chofer"
                    className="w-full pl-8 pr-7 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 bg-white text-gray-700"
                  >
                    <option value="">Todos los móviles</option>
                    {movilOptions.map((opt) => (
                      <option key={opt.value} value={opt.value} style={opt.style}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Limpiar filtros */}
                {(filtroFecha || filtroMovil || searchTerm) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFiltroFecha('');
                      setFiltroMovil('');
                      setSearchTerm('');
                    }}
                    className="px-3 py-2 text-xs font-semibold text-gray-600 hover:text-red-700 bg-gray-100 hover:bg-red-50 border border-gray-200 hover:border-red-200 rounded-lg transition-colors flex items-center gap-1 shrink-0"
                    title="Limpiar filtros de búsqueda, fecha y móvil"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Limpiar</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Tabs de navegación */}
          <div className="bg-white shadow-sm border-b shrink-0">
            <nav className="flex space-x-2 sm:space-x-6 px-3 sm:px-6 overflow-x-auto">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-3 px-2 border-b-2 font-medium text-xs sm:text-sm flex items-center space-x-1.5 shrink-0 transition-colors relative ${
                    activeTab === tab.id
                      ? 'border-blue-500 text-blue-600 font-bold'
                      : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                  } ${tab.alert ? 'bg-red-50/50' : ''}`}
                >
                  <tab.icon className="h-4 w-4" />
                  <span>{tab.label}</span>
                  <span className={`py-0.5 px-2 rounded-full text-xs font-semibold ${
                    tab.alert 
                      ? 'bg-red-100 text-red-900 animate-pulse' 
                      : (tab as any).isArt && tab.count > 0
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-gray-100 text-gray-800'
                  }`}>
                    {tab.count}
                  </span>
                </button>
              ))}
            </nav>
          </div>

          {/* Contenido de las tablas */}
          <div className="flex-1 p-3 sm:p-5 lg:p-6 w-full min-w-0">
            {activeTab === 'en-curso' && (
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-semibold text-gray-900">Viajes en Curso ({filteredEnCurso.length})</h3>
                </div>
                <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                  <div className="overflow-auto max-h-[68vh]">
                    <table className="w-full text-left text-sm divide-y divide-gray-200 table-auto lg:table-fixed">
                      <thead className="bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wider sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(229,231,235,1)]">
                        <tr>
                          <th className="px-3 sm:px-4 py-3 w-36 lg:w-[15%]">Cliente</th>
                          <th className="px-3 sm:px-4 py-3 min-w-[130px] lg:w-[22%]">Origen</th>
                          <th className="px-3 sm:px-4 py-3 min-w-[130px] lg:w-[22%]">Destino</th>
                          <th className="px-3 sm:px-4 py-3 w-32 lg:w-[13%]">Chofer</th>
                          <th className="px-3 sm:px-4 py-3 w-32 lg:w-[12%]">Vehículo</th>
                          <th className="px-3 sm:px-4 py-3 w-28 lg:w-[8%]">Estado</th>
                          <th className="px-3 sm:px-4 py-3 w-20 lg:w-[6%]">Hora</th>
                          <th className="px-3 sm:px-4 py-3 w-36 lg:w-[12%] text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-gray-200">
                        {filteredEnCurso.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-4 py-12 text-center text-gray-500">
                              <Car className="h-8 w-8 mx-auto mb-2 text-gray-400" />
                              <p className="font-semibold text-gray-700">No hay viajes en curso en este momento</p>
                              <p className="text-xs text-gray-400 mt-1">Los viajes aceptados por los choferes aparecerán aquí.</p>
                            </td>
                          </tr>
                        ) : (
                          paginatedEnCurso.map((viaje) => {
                            const pedidoMs = new Date(viaje.createdAt || viaje.rawFecha || Date.now()).getTime();
                            const duracionLive = formatearDuracionMs(ahoraMs - pedidoMs);
                            return (
                            <tr
                              key={viaje.id}
                              onClick={() => {
                                setSelectedHistorialViaje(viaje);
                                setIsDetailModalOpen(true);
                              }}
                              className="hover:bg-gray-50 cursor-pointer transition-colors"
                              title="Clic para ver detalle y tiempos del viaje"
                            >
                              <td className="px-3 sm:px-4 py-3">
                                <div className="font-medium text-gray-900 text-xs sm:text-sm truncate flex items-center gap-1.5" title={viaje.cliente}>
                                  <span>{viaje.cliente}</span>
                                  {viaje.tipoServicio === 'ENVIO' ? (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 text-orange-900 border border-orange-300 shrink-0" title={viaje.detalleEncargo || 'Envío de paquete'}>
                                      📦 Envío
                                    </span>
                                  ) : viaje.tipoServicio === 'MANDADO' ? (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-fuchsia-100 text-fuchsia-900 border border-fuchsia-300 shrink-0" title={viaje.detalleEncargo || 'Mandado / compra'}>
                                      🛍️ Mandado
                                    </span>
                                  ) : (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                                      🚕 Viaje
                                    </span>
                                  )}
                                  {viaje.artEmpresa && (
                                    <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                                      ART - {viaje.artEmpresa.nombre}
                                    </span>
                                  )}
                                  {viaje.codigoPin && (
                                    <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-black bg-emerald-100 text-emerald-800 border border-emerald-300 shrink-0" title="Código PIN dictado al chofer para abordar">
                                      PIN: {viaje.codigoPin}
                                    </span>
                                  )}
                                </div>
                                {(viaje.rawViaje?.horaTurno || viaje.artEmpresa) && viaje.rawFecha && (
                                  <div className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                                    <span>
                                      Turno: {new Date(viaje.rawFecha).toLocaleDateString('es-AR')}
                                      {viaje.rawViaje?.horaTurno ? ` • ${viaje.rawViaje.horaTurno} hs` : ''}
                                    </span>
                                    {viaje.rawViaje?.horaSalidaChofer && (
                                      <span className="text-indigo-600 font-semibold">
                                        (Sal: {viaje.rawViaje.horaSalidaChofer})
                                      </span>
                                    )}
                                  </div>
                                )}
                                <div className="text-xs text-gray-500 flex items-center space-x-1.5 mt-0.5">
                                  <span className="truncate">{viaje.telefono}</span>
                                  {viaje.telefono && viaje.telefono !== 'S/N' && (
                                    <a
                                      href={`https://wa.me/${viaje.telefono.replace(/\D/g, '')}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-emerald-600 hover:text-emerald-800 text-[10px] font-bold"
                                      title="Enviar WhatsApp"
                                    >
                                      WA
                                    </a>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                <div className="text-xs sm:text-sm text-gray-900 line-clamp-2 leading-snug" title={viaje.origen}>
                                  <LocationIcon className="h-3.5 w-3.5 mr-1 inline text-blue-500 shrink-0" />
                                  {isSharedLocationText(viaje.origen, (viaje as any).origenDetallado) ? (
                                    <a
                                      href={buildGoogleMapsUrl(viaje.origen, (viaje as any).origenDetallado, 'search')}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-blue-700 hover:underline font-medium"
                                      title="Abrir ubicación compartida en Google Maps"
                                    >
                                      {viaje.origen} <span className="text-[10px] font-bold text-blue-600">(Maps ↗)</span>
                                    </a>
                                  ) : (
                                    <span>{viaje.origen}</span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                <div className="text-xs sm:text-sm text-gray-900 line-clamp-2 leading-snug" title={viaje.destino}>
                                  <LocationIcon className="h-3.5 w-3.5 mr-1 inline text-emerald-500 shrink-0" />
                                  <span>{viaje.destino}</span>
                                </div>
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                <div className="text-xs sm:text-sm font-medium text-gray-900 truncate" title={viaje.chofer}>
                                  {viaje.chofer}
                                </div>
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                <div className="text-xs font-semibold text-gray-900 truncate" title={viaje.vehiculo}>
                                  {viaje.vehiculo}
                                </div>
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                <span className="inline-flex px-2 py-0.5 text-xs font-semibold rounded-full bg-green-100 text-green-800 whitespace-nowrap">
                                  {viaje.estado}
                                </span>
                              </td>
                              <td className="px-3 sm:px-4 py-3 text-xs font-mono text-gray-600 whitespace-nowrap">
                                <div>{viaje.tiempo}</div>
                                <div className="mt-0.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                                  <Clock className="h-2.5 w-2.5" />
                                  {duracionLive}
                                </div>
                              </td>
                              <td
                                onClick={(e) => e.stopPropagation()}
                                className="px-3 sm:px-4 py-3 text-right cursor-default"
                              >
                                <div className="flex flex-wrap gap-1.5 justify-end items-center">
                                  {/* Ver en Mapa */}
                                  <Link
                                    href="/coordinador/mapa"
                                    className="px-2 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded text-xs font-semibold border border-blue-200 transition-colors inline-flex items-center space-x-1"
                                    title="Rastrear chofer en el mapa en tiempo real"
                                  >
                                    <MapPin className="h-3 w-3" />
                                    <span>Mapa</span>
                                  </Link>

                                  {/* Reasignar Móvil en Caliente */}
                                  <button
                                    type="button"
                                    onClick={() => abrirModalReasignar(viaje)}
                                    className="px-2 py-1 bg-amber-50 text-amber-700 hover:bg-amber-100 rounded text-xs font-semibold border border-amber-200 transition-colors inline-flex items-center space-x-1"
                                    title="Reasignar en caliente a otro móvil por desperfecto mecánico, pinchadura o demora"
                                  >
                                    <ArrowLeftRight className="h-3 w-3" />
                                    <span>Reasignar</span>
                                  </button>

                                  {/* Llamar Cliente */}
                                  {viaje.telefono && viaje.telefono !== 'S/N' && (
                                    <a
                                      href={`tel:${viaje.telefono}`}
                                      className="p-1 text-gray-500 hover:text-green-600 rounded hover:bg-green-50 transition-colors border border-gray-200 hover:border-green-300"
                                      title={`Llamar cliente (${viaje.telefono})`}
                                    >
                                      <Phone className="h-3.5 w-3.5" />
                                    </a>
                                  )}

                                  {/* Cancelar Viaje */}
                                  <button
                                    type="button"
                                    onClick={() => handleCancelarViaje(viaje.id)}
                                    className="px-2 py-1 bg-red-50 text-red-700 hover:bg-red-100 rounded text-xs font-semibold border border-red-200 transition-colors inline-flex items-center space-x-1"
                                    title="Cancelar viaje (por solicitud del cliente o fuerza mayor)"
                                  >
                                    <X className="h-3 w-3" />
                                    <span>Cancelar</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  {renderPagination(filteredEnCurso.length)}
                </div>
              </div>
            )}

            {activeTab === 'sin-asignar' && (
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                  <div className="flex items-center space-x-3">
                    <h3 className="text-lg font-semibold text-gray-900">Viajes Sin Asignar ({filteredSinAsignar.length})</h3>
                    {hasAlerts && (
                      <div className="flex items-center space-x-1.5 bg-red-100 text-red-800 px-3 py-1 rounded-full text-xs font-medium">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>Requiere atención</span>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={abrirModalLoteOptimo}
                    className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-600 hover:to-orange-700 text-white px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center space-x-2 shadow-md transition-all hover:scale-[1.02] cursor-pointer"
                  >
                    <Zap className="h-4 w-4 fill-current" />
                    <span>Despacho Óptimo por Lotes (AI / Uber)</span>
                  </button>
                </div>
                <div className="bg-white rounded-xl shadow-sm border-2 border-red-200 overflow-hidden">
                  <div className="overflow-auto max-h-[68vh]">
                    <table className="w-full text-left text-sm divide-y divide-gray-200 table-auto lg:table-fixed">
                      <thead className="bg-red-50 text-xs font-semibold text-red-700 uppercase tracking-wider sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(254,202,202,1)]">
                        <tr>
                          <th className="px-3 sm:px-4 py-3 w-40 lg:w-[18%]">Cliente</th>
                          <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[25%]">Origen</th>
                          <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[25%]">Destino</th>
                          <th className="px-3 sm:px-4 py-3 w-24 lg:w-[12%]">Prioridad</th>
                          <th className="px-3 sm:px-4 py-3 w-20 lg:w-[8%]">Tiempo</th>
                          <th className="px-3 sm:px-4 py-3 w-32 lg:w-[12%] text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-gray-200">
                        {filteredSinAsignar.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-12 text-center text-gray-500">
                              <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-green-500" />
                              <p className="font-semibold text-gray-700">¡Todo al día! No hay viajes pendientes de asignación</p>
                              <p className="text-xs text-gray-400 mt-1">Todos los pedidos tienen móvil asignado o han concluido.</p>
                            </td>
                          </tr>
                        ) : (
                          paginatedSinAsignar.map((viaje) => {
                            const pedidoMs = new Date(viaje.createdAt || viaje.rawFecha || Date.now()).getTime();
                            const duracionLive = formatearDuracionMs(ahoraMs - pedidoMs);
                            return (
                            <tr key={viaje.id} className="hover:bg-red-50/30 transition-colors">
                              <td className="px-3 sm:px-4 py-3">
                                <div className="font-medium text-gray-900 text-xs sm:text-sm truncate flex items-center gap-1.5" title={viaje.cliente}>
                                  <span>{viaje.cliente}</span>
                                  {viaje.tipoServicio === 'ENVIO' ? (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 text-orange-900 border border-orange-300 shrink-0" title={viaje.detalleEncargo || 'Envío de paquete'}>
                                      📦 Envío
                                    </span>
                                  ) : viaje.tipoServicio === 'MANDADO' ? (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-fuchsia-100 text-fuchsia-900 border border-fuchsia-300 shrink-0" title={viaje.detalleEncargo || 'Mandado / compra'}>
                                      🛍️ Mandado
                                    </span>
                                  ) : (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                                      🚕 Viaje
                                    </span>
                                  )}
                                  {viaje.artEmpresa && (
                                    <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                                      ART - {viaje.artEmpresa.nombre}
                                    </span>
                                  )}
                                  {viaje.codigoPin && (
                                    <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-black bg-emerald-100 text-emerald-800 border border-emerald-300 shrink-0" title="Código PIN dictado al chofer para abordar">
                                      PIN: {viaje.codigoPin}
                                    </span>
                                  )}
                                </div>
                                {(viaje.rawViaje?.horaTurno || viaje.artEmpresa) && viaje.rawFecha && (
                                  <div className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                                    <span>
                                      Turno: {new Date(viaje.rawFecha).toLocaleDateString('es-AR')}
                                      {viaje.rawViaje?.horaTurno ? ` • ${viaje.rawViaje.horaTurno} hs` : ''}
                                    </span>
                                    {viaje.rawViaje?.horaSalidaChofer && (
                                      <span className="text-indigo-600 font-semibold">
                                        (Sal: {viaje.rawViaje.horaSalidaChofer})
                                      </span>
                                    )}
                                  </div>
                                )}
                                <div className="text-xs text-gray-500 truncate mt-0.5">{viaje.telefono}</div>
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                <div className="text-xs sm:text-sm text-gray-900 line-clamp-2 leading-snug" title={viaje.origen}>
                                  <LocationIcon className="h-3.5 w-3.5 mr-1 inline text-blue-500 shrink-0" />
                                  {isSharedLocationText(viaje.origen, (viaje as any).origenDetallado) ? (
                                    <a
                                      href={buildGoogleMapsUrl(viaje.origen, (viaje as any).origenDetallado, 'search')}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-blue-700 hover:underline font-medium"
                                      title="Abrir ubicación compartida en Google Maps"
                                    >
                                      {viaje.origen} <span className="text-[10px] font-bold text-blue-600">(Maps ↗)</span>
                                    </a>
                                  ) : (
                                    <span>{viaje.origen}</span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                <div className="text-xs sm:text-sm text-gray-900 line-clamp-2 leading-snug" title={viaje.destino}>
                                  <LocationIcon className="h-3.5 w-3.5 mr-1 inline text-emerald-500 shrink-0" />
                                  <span>{viaje.destino}</span>
                                </div>
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                <span className={`inline-flex px-2 py-0.5 text-xs font-semibold rounded-full ${
                                  viaje.prioridad === 'URGENTE' 
                                    ? 'bg-red-100 text-red-800 animate-pulse'
                                    : viaje.prioridad === 'ALTA'
                                    ? 'bg-orange-100 text-orange-800'
                                    : 'bg-gray-100 text-gray-800'
                                }`}>
                                  {viaje.prioridad}
                                </span>
                              </td>
                              <td className="px-3 sm:px-4 py-3 text-xs font-mono text-gray-600 whitespace-nowrap">
                                <div>{viaje.tiempo}</div>
                                <div className="mt-0.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                                  <Clock className="h-2.5 w-2.5" />
                                  {duracionLive}
                                </div>
                              </td>
                              <td
                                onClick={(e) => e.stopPropagation()}
                                className="px-3 sm:px-4 py-3 text-right cursor-default"
                              >
                                {viaje.choferId ? (
                                  <div className="flex flex-col items-end gap-1">
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800 animate-pulse">
                                      <Clock className="w-3 h-3 mr-1" />
                                      {viaje.chofer} (Esperando aceptación)
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => openAssignModalForViaje(viaje)}
                                      className="text-[11px] text-gray-500 hover:text-gray-800 underline cursor-pointer"
                                    >
                                      Reasignar otro móvil
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openAssignModalForViaje(viaje)}
                                    className="bg-red-600 hover:bg-red-700 text-white px-2.5 sm:px-3 py-1.5 rounded-lg font-semibold text-xs shadow-sm transition-colors inline-flex items-center space-x-1"
                                  >
                                    <Car className="h-3.5 w-3.5" />
                                    <span>Asignar Auto</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  {renderPagination(filteredSinAsignar.length)}
                </div>
              </div>
            )}

            {activeTab === 'sin-asignar-art' && (
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                  <div className="flex items-center space-x-3">
                    <h3 className="text-lg font-semibold text-gray-900">
                      Viajes ART Sin Asignar ({filteredSinAsignarArt.length})
                    </h3>
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                      Ordenados por fecha de turno
                    </span>
                  </div>
                </div>
                <div className="bg-white rounded-xl shadow-sm border-2 border-amber-200 overflow-hidden">
                  <div className="overflow-auto max-h-[68vh]">
                    <table className="w-full text-left text-sm divide-y divide-gray-200 table-auto lg:table-fixed">
                      <thead className="bg-amber-50 text-xs font-semibold text-amber-900 uppercase tracking-wider sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(253,230,138,1)]">
                        <tr>
                          <th className="px-3 sm:px-4 py-3 w-36 lg:w-[16%]">Fecha / Turno</th>
                          <th className="px-3 sm:px-4 py-3 w-44 lg:w-[20%]">Pasajero / ART</th>
                          <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[24%]">Origen</th>
                          <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[24%]">Destino</th>
                          <th className="px-3 sm:px-4 py-3 w-32 lg:w-[16%] text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-gray-200">
                        {filteredSinAsignarArt.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-12 text-center text-gray-500">
                              <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-emerald-500" />
                              <p className="font-semibold text-gray-700">No hay viajes ART sin asignar</p>
                              <p className="text-xs text-gray-400 mt-1">Todos los traslados ART tienen móvil asignado.</p>
                            </td>
                          </tr>
                        ) : (
                          paginatedSinAsignarArt.map((viaje) => (
                            <tr key={viaje.id} className="hover:bg-amber-50/40 transition-colors">
                              <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
                                <div className="font-bold text-gray-900 text-xs sm:text-sm">
                                  {viaje.rawFecha ? new Date(viaje.rawFecha).toLocaleDateString('es-AR') : '-'}
                                </div>
                                <div className="text-[11px] font-bold text-indigo-700">
                                  Turno: {viaje.rawViaje?.horaTurno || (viaje.rawFecha ? new Date(viaje.rawFecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '-')} hs
                                </div>
                                {viaje.rawViaje?.horaSalidaChofer && (
                                  <div className="text-[10px] font-semibold text-amber-800">
                                    Salida: {viaje.rawViaje.horaSalidaChofer} hs
                                  </div>
                                )}
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                <div className="font-semibold text-gray-900 text-xs sm:text-sm truncate" title={viaje.cliente}>
                                  {viaje.cliente}
                                </div>
                                <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                  {(() => {
                                    const artColors = getArtColorClasses(viaje.artEmpresa?.nombre, viaje.artEmpresa?.id);
                                    return (
                                      <>
                                        {viaje.artEmpresa && (
                                          <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${artColors.badge}`}>
                                            <span className={`w-1.5 h-1.5 rounded-full ${artColors.dot}`} />
                                            ART - {viaje.artEmpresa.nombre}
                                          </span>
                                        )}
                                        {viaje.numeroSiniestro && (
                                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${artColors.siniestro}`}>
                                            Sin: {viaje.numeroSiniestro}
                                          </span>
                                        )}
                                      </>
                                    );
                                  })()}
                                </div>
                                <div className="text-xs text-gray-500 truncate mt-0.5">{viaje.telefono}</div>
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                <div className="text-xs sm:text-sm text-gray-900 line-clamp-2 leading-snug" title={viaje.origen}>
                                  <LocationIcon className="h-3.5 w-3.5 mr-1 inline text-blue-500 shrink-0" />
                                  {isSharedLocationText(viaje.origen, (viaje as any).origenDetallado) ? (
                                    <a
                                      href={buildGoogleMapsUrl(viaje.origen, (viaje as any).origenDetallado, 'search')}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-blue-700 hover:underline font-medium"
                                      title="Abrir ubicación compartida en Google Maps"
                                    >
                                      {viaje.origen} <span className="text-[10px] font-bold text-blue-600">(Maps ↗)</span>
                                    </a>
                                  ) : (
                                    <span>{viaje.origen}</span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                <div className="text-xs sm:text-sm text-gray-900 line-clamp-2 leading-snug" title={viaje.destino}>
                                  <LocationIcon className="h-3.5 w-3.5 mr-1 inline text-emerald-500 shrink-0" />
                                  <span>{viaje.destino}</span>
                                </div>
                              </td>
                              <td className="px-3 sm:px-4 py-3 text-right">
                                {viaje.choferId ? (
                                  <div className="flex flex-col items-end gap-1">
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800 animate-pulse">
                                      <Clock className="w-3 h-3 mr-1" />
                                      {viaje.chofer} (Esperando)
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => openAssignModalForViaje(viaje)}
                                      className="text-[11px] text-gray-500 hover:text-gray-800 underline cursor-pointer"
                                    >
                                      Reasignar otro móvil
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openAssignModalForViaje(viaje)}
                                    className="bg-amber-600 hover:bg-amber-700 text-white px-2.5 sm:px-3 py-1.5 rounded-lg font-semibold text-xs shadow-sm transition-colors inline-flex items-center space-x-1"
                                  >
                                    <Car className="h-3.5 w-3.5" />
                                    <span>Asignar Auto</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  {renderPagination(filteredSinAsignarArt.length)}
                </div>
              </div>
            )}

            {activeTab === 'reservados' && (
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-semibold text-gray-900">Viajes Reservados ({filteredReservas.length})</h3>
                </div>
                <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                  <div className="overflow-auto max-h-[68vh]">
                    <table className="w-full text-left text-sm divide-y divide-gray-200 table-auto lg:table-fixed">
                      <thead className="bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wider sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(229,231,235,1)]">
                        <tr>
                          <th className="px-3 sm:px-4 py-3 w-40 lg:w-[18%]">Cliente</th>
                          <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[22%]">Origen</th>
                          <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[22%]">Destino</th>
                          <th className="px-3 sm:px-4 py-3 w-28 lg:w-[12%]">Fecha</th>
                          <th className="px-3 sm:px-4 py-3 w-20 lg:w-[8%]">Hora</th>
                          <th className="px-3 sm:px-4 py-3 w-24 lg:w-[8%]">Tipo</th>
                          <th className="px-3 sm:px-4 py-3 w-28 lg:w-[10%] text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-gray-200">
                        {filteredReservas.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-12 text-center text-gray-500">
                              <Calendar className="h-8 w-8 mx-auto mb-2 text-gray-400" />
                              <p className="font-semibold text-gray-700">No hay reservas programadas</p>
                              <p className="text-xs text-gray-400 mt-1">Los viajes agendados con anticipación aparecerán aquí.</p>
                            </td>
                          </tr>
                        ) : (
                          paginatedReservas.map((reserva) => (
                            <tr key={reserva.id} className={`hover:bg-gray-50 transition-colors ${reserva.isViajeArt ? 'bg-amber-50/40 border-l-4 border-l-amber-500' : ''}`}>
                              <td className="px-3 sm:px-4 py-3 font-medium text-gray-900 text-xs sm:text-sm">
                                <div>{reserva.cliente}</div>
                                {reserva.telefono && <div className="text-xs text-gray-500">{reserva.telefono}</div>}
                                {reserva.isViajeArt && (() => {
                                  const artColors = getArtColorClasses(reserva.artNombre);
                                  return (
                                    <div className="flex flex-wrap items-center gap-1 mt-1">
                                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${artColors.badge}`}>
                                        <span className={`w-1.5 h-1.5 rounded-full ${artColors.dot}`} />
                                        {reserva.artNombre || 'ART'}
                                      </span>
                                      {reserva.numeroSiniestro && (
                                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${artColors.siniestro}`}>
                                          Sin: {reserva.numeroSiniestro}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className="px-3 sm:px-4 py-3 text-xs sm:text-sm text-gray-900">{reserva.origen}</td>
                              <td className="px-3 sm:px-4 py-3 text-xs sm:text-sm text-gray-900">{reserva.destino}</td>
                              <td className="px-3 sm:px-4 py-3 text-xs text-gray-600">{reserva.fecha}</td>
                              <td className="px-3 sm:px-4 py-3 text-xs font-mono">
                                {reserva.isViajeArt ? (
                                  <div className="flex flex-col gap-1">
                                    <span className="font-black text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300 inline-block w-fit">
                                      🚗 Salida: {reserva.horaSalidaChofer || reserva.hora} hs
                                    </span>
                                    {reserva.horaTurno && (
                                      <span className="font-bold text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded border border-emerald-300 inline-block w-fit">
                                        🏥 Turno: {reserva.horaTurno} hs
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex flex-col gap-1">
                                    <span className="text-gray-800 font-semibold">{reserva.hora}</span>
                                    {reserva.horaDisparoAutomatico && (
                                      <span
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border w-fit ${
                                          (reserva.anticipacionMinutos || 15) > 15
                                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                                            : 'bg-slate-50 text-slate-600 border-slate-200'
                                        }`}
                                        title={`El sistema disparará el viaje automáticamente a las ${reserva.horaDisparoAutomatico} hs (${reserva.anticipacionMinutos || 15} min antes)`}
                                      >
                                        ⚡ Auto: {reserva.horaDisparoAutomatico} hs
                                        {reserva.disparoDiaAnterior ? ' (día ant.)' : ''}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 sm:px-4 py-3">
                                {reserva.isViajeArt ? (
                                  <div className="flex flex-col gap-1">
                                    <span className="inline-flex px-2 py-0.5 text-[11px] font-black rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 w-fit">
                                      🏢 ART Asignado
                                    </span>
                                    {reserva.chofer && (
                                      <span className="text-[11px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200 w-fit">
                                        Móvil #{reserva.chofer.numeroChofer || ''} {reserva.chofer.nombre}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="inline-flex px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-800">
                                    {reserva.tipo}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 sm:px-4 py-3 text-right whitespace-nowrap">
                                {reserva.isViajeArt ? (
                                  <span className="text-[11px] text-gray-400 italic">Gestión Dueño</span>
                                ) : (
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => abrirEditarReserva(reserva)}
                                      className="p-1.5 text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200 transition-colors"
                                      title="Editar reserva"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleEliminarReserva(reserva)}
                                      className="p-1.5 text-red-600 hover:text-red-800 bg-red-50 hover:bg-red-100 rounded-lg border border-red-200 transition-colors"
                                      title="Eliminar reserva"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  {renderPagination(filteredReservas.length)}
                </div>
              </div>
            )}

            {activeTab === 'conectados' && (
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-semibold text-gray-900">Choferes Conectados ({filteredChoferes.length})</h3>
                </div>
                {filteredChoferes.length === 0 ? (
                  <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-12 text-center text-gray-500">
                    <Users className="h-8 w-8 mx-auto mb-2 text-gray-400" />
                    <p className="font-semibold text-gray-700">No hay choferes conectados en este momento</p>
                    <p className="text-xs text-gray-400 mt-1">Cuando los choferes inicien sesión en su app, aparecerán listados aquí.</p>
                  </div>
                ) : (
                  <div className="overflow-y-auto max-h-[68vh] pr-1">
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {filteredChoferes.map((chofer) => (
                      <div
                        key={chofer.id}
                        role="button"
                        tabIndex={0}
                        title="Ver los viajes de este chofer"
                        onClick={() => setChoferViajesModal(chofer)}
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            setChoferViajesModal(chofer);
                          }
                        }}
                        className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm hover:shadow-md hover:border-blue-300 transition-shadow cursor-pointer"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <div className="font-bold text-gray-900 text-sm">
                            {chofer.numeroChofer ? <span className="text-blue-700">#{chofer.numeroChofer} </span> : null}
                            {chofer.nombre} {chofer.apellido}
                          </div>
                          <span className={`inline-flex px-2 py-0.5 text-[10px] font-bold rounded-full uppercase ${
                            chofer.estado === 'disponible' 
                              ? 'bg-green-100 text-green-800' 
                              : chofer.estado === 'en_viaje'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {chofer.estado === 'en_viaje'
                              ? 'En Viaje'
                              : chofer.estado === 'disponible'
                              ? 'Disponible'
                              : chofer.estado === 'en_pausa'
                              ? 'En Pausa'
                              : chofer.estado || 'Conectado'}
                          </span>
                        </div>
                        <div className="text-xs text-gray-500 space-y-1 mb-3">
                          <div className="flex items-center space-x-1">
                            <Car className="h-3.5 w-3.5 text-gray-400" />
                            <span>{chofer.vehiculo ? `${chofer.vehiculo.marca} ${chofer.vehiculo.modelo} (${chofer.vehiculo.patente})` : 'Auto Propio'}</span>
                          </div>
                          <div className="flex items-center space-x-1">
                            <Phone className="h-3.5 w-3.5 text-gray-400" />
                            <span>{chofer.telefono}</span>
                          </div>
                          <div className="flex items-center space-x-1">
                            <Clock className="h-3.5 w-3.5 text-gray-400" />
                            <span>
                              Ingresó:{' '}
                              <strong className="text-gray-700">
                                {chofer.conectadoDesde
                                  ? `${new Date(chofer.conectadoDesde).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs${
                                      new Date(chofer.conectadoDesde).toDateString() !== new Date().toDateString()
                                        ? ` (${new Date(chofer.conectadoDesde).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })})`
                                        : ''
                                    }`
                                  : 'sin registro'}
                              </strong>
                            </span>
                          </div>
                          {chofer.estado === 'en_viaje' ? (
                            <div className="inline-flex items-center text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded mt-1">
                              🚕 En viaje con pasajero / yendo al origen
                            </div>
                          ) : chofer.enParadaVirtual ? (
                            <div className="inline-flex items-center text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded mt-1">
                              📍 Esperando en Parada Base (FIFO)
                            </div>
                          ) : null}

                          {chofer.proximoViajeArt && (
                            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 mt-2 space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-black text-amber-900">
                                <span className="flex items-center gap-1">
                                  <span>⚠️</span> COMPROMETIDO ART
                                </span>
                                <span className="bg-amber-200/80 px-1.5 py-0.5 rounded text-amber-950 font-black">
                                  Salida: {chofer.proximoViajeArt.horaSalidaChofer} hs
                                </span>
                              </div>
                              <div className="text-[10px] text-amber-800">
                                🏢 {chofer.proximoViajeArt.artNombre} • Turno: {chofer.proximoViajeArt.horaTurno} hs
                              </div>
                              <div className="text-[10px] font-bold text-red-600">
                                🚫 MÓVIL NO DISPONIBLE
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => openAssignModalForChofer(chofer)}
                            disabled={viajesSinAsignar.length === 0 || chofer.estado === 'en_viaje'}
                            className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold py-2 rounded-lg transition-colors flex items-center justify-center space-x-1.5"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>{chofer.estado === 'en_viaje' ? 'Ocupado en Viaje' : 'Asignar Viaje'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={chofer.estado === 'en_viaje'}
                            onClick={async () => {
                              const motivo = window.prompt(
                                `¿Desconectar a ${chofer.nombre} ${chofer.apellido}?\nMotivo (opcional):`,
                                'Fuera de turno'
                              );
                              if (motivo === null) return;
                              const res = await choferService.desconectarChofer(chofer.id, motivo);
                              if (res.success) {
                                toast.success(res.message || 'Chofer desconectado');
                                fetchData();
                              } else {
                                toast.error(res.message || 'No se pudo desconectar al chofer');
                              }
                            }}
                            title={chofer.estado === 'en_viaje' ? 'No se puede desconectar durante un viaje activo' : 'Desconectar chofer'}
                            className="px-3 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-bold py-2 rounded-lg transition-colors shrink-0"
                          >
                            Desconectar
                          </button>
                        </div>
                      </div>
                    ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'historial' && (
              <div>
                {/* Header de la pestaña con filtros y botones */}
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-4">
                  <div>
                    <h3 className="text-lg font-bold text-gray-900 flex items-center space-x-2">
                      <span>Viajes Finalizados y Anulados</span>
                      <span className="text-sm font-semibold text-gray-500 bg-gray-100 px-2.5 py-0.5 rounded-full">
                        {historialTotalCount} {historialTotalCount === 1 ? 'viaje' : 'viajes'}
                      </span>
                    </h3>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Auditoría operativa de viajes completados y cancelaciones de la agencia.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Switcher de Sub-pestaña */}
                    <div className="flex items-center space-x-1 bg-gray-100 p-1 rounded-lg border border-gray-200">
                      <button
                        type="button"
                        onClick={() => setSubTabHistorial('lista')}
                        className={`px-3 py-1 rounded text-xs font-bold transition-all ${
                          subTabHistorial === 'lista'
                            ? 'bg-white text-gray-900 shadow-sm border border-gray-200'
                            : 'text-gray-500 hover:text-gray-900'
                        }`}
                      >
                        📋 Planilla de Viajes
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubTabHistorial('auditoria')}
                        className={`px-3 py-1 rounded text-xs font-bold transition-all flex items-center space-x-1 ${
                          subTabHistorial === 'auditoria'
                            ? 'bg-rose-600 text-white shadow-sm'
                            : 'text-rose-700 hover:bg-rose-50'
                        }`}
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        <span>Auditoría Cancelaciones</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        fetchData();
                        toast.success('Historial actualizado');
                      }}
                      className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold rounded-lg flex items-center space-x-1.5 transition-colors border border-gray-200"
                      title="Refrescar datos del historial"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Actualizar</span>
                    </button>

                    <button
                      type="button"
                      onClick={imprimirPlanillaTurno}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center space-x-1.5 transition-colors shadow-sm"
                      title="Imprimir planilla física del turno para archivo de la remisería"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Imprimir Planilla</span>
                    </button>

                    <button
                      type="button"
                      onClick={exportarHistorialCSV}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center space-x-1.5 transition-colors shadow-sm"
                      title="Descargar listado en planilla CSV/Excel"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Exportar CSV</span>
                    </button>
                  </div>
                </div>

                {subTabHistorial === 'lista' ? (
                  <>
                    {/* Tarjetas resumen KPI */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5 shrink-0">
                      <div className="bg-white p-3.5 rounded-xl border border-emerald-200 shadow-sm bg-gradient-to-br from-white to-emerald-50/40">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-emerald-800">Finalizados</span>
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        </div>
                        <div className="text-2xl font-bold text-emerald-700 mt-1">
                          {historialCompletadosCount}
                        </div>
                        <p className="text-[11px] font-medium text-emerald-600 mt-0.5">
                          ${historialTotalRecaudado.toLocaleString()} facturado
                        </p>
                      </div>

                      <div className="bg-white p-3.5 rounded-xl border border-rose-200 shadow-sm bg-gradient-to-br from-white to-rose-50/40">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-rose-800">Anulados</span>
                          <XCircle className="h-4 w-4 text-rose-600" />
                        </div>
                        <div className="text-2xl font-bold text-rose-700 mt-1">
                          {historialCanceladosCount}
                        </div>
                        <p className="text-[11px] font-medium text-rose-600 mt-0.5">
                          {historialTotalCount > 0 ? Math.round((historialCanceladosCount / historialTotalCount) * 100) : 0}% cancelaciones
                        </p>
                      </div>

                      <div className="bg-white p-3.5 rounded-xl border border-blue-200 shadow-sm bg-gradient-to-br from-white to-blue-50/40">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-blue-800">Efectividad</span>
                          <TrendingUp className="h-4 w-4 text-blue-600" />
                        </div>
                        <div className="text-2xl font-bold text-blue-700 mt-1">
                          {historialEfectividad}%
                        </div>
                        <p className="text-[11px] font-medium text-blue-600 mt-0.5">
                          Viajes concretados
                        </p>
                      </div>

                      <div className="bg-white p-3.5 rounded-xl border border-gray-200 shadow-sm bg-gradient-to-br from-white to-gray-50">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-gray-700">Total Período</span>
                          <History className="h-4 w-4 text-gray-500" />
                        </div>
                        <div className="text-2xl font-bold text-gray-900 mt-1">
                          {historialTotalCount}
                        </div>
                        <p className="text-[11px] font-medium text-gray-500 mt-0.5">
                          Procesados en la vista
                        </p>
                      </div>
                    </div>

                    {/* Subfiltros de Estado y Rango de Fecha */}
                    <div className="bg-white p-3 rounded-xl border border-gray-200 shadow-sm mb-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3 shrink-0">
                      {/* Filtro por Estado */}
                      <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 md:pb-0">
                        <span className="text-xs font-semibold text-gray-500 mr-1 shrink-0">Estado:</span>
                        <button
                          type="button"
                          onClick={() => setHistorialFiltroEstado('TODOS')}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                            historialFiltroEstado === 'TODOS'
                              ? 'bg-gray-900 text-white shadow-sm'
                              : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                          }`}
                        >
                          Todos ({viajesHistorial.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistorialFiltroEstado('COMPLETADO')}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center space-x-1 shrink-0 ${
                            historialFiltroEstado === 'COMPLETADO'
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Finalizados ({viajesHistorial.filter((v) => v.estadoRaw === 'COMPLETADO').length})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistorialFiltroEstado('CANCELADO')}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center space-x-1 shrink-0 ${
                            historialFiltroEstado === 'CANCELADO'
                              ? 'bg-rose-600 text-white shadow-sm'
                              : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                          }`}
                        >
                          <XCircle className="h-3 w-3" />
                          <span>Anulados ({viajesHistorial.filter((v) => v.estadoRaw === 'CANCELADO').length})</span>
                        </button>
                      </div>

                      {/* Filtro por Período de Fecha */}
                      <div className="flex items-center space-x-1 overflow-x-auto">
                        <span className="text-xs font-semibold text-gray-500 mr-1 shrink-0">Fecha:</span>
                        {filtroFecha && (
                          <span className="px-2.5 py-1 rounded-md text-xs font-bold bg-indigo-100 text-indigo-800 border border-indigo-200 shrink-0">
                            {filtroFecha.split('-').reverse().join('/')}
                          </span>
                        )}
                        {(
                          [
                            { id: 'hoy', label: 'Hoy' },
                            { id: 'semana', label: '7 días' },
                            { id: 'mes', label: 'Este mes' },
                            { id: 'todos', label: 'Histórico' }
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              setFiltroFecha('');
                              setHistorialFiltroFecha(f.id);
                            }}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors shrink-0 ${
                              !filtroFecha && historialFiltroFecha === f.id
                                ? 'bg-blue-600 text-white font-bold'
                                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Tabla de Viajes Finalizados y Anulados */}
                    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                      <div className="overflow-auto max-h-[68vh]">
                        <table className="w-full text-left text-sm divide-y divide-gray-200 table-auto">
                          <thead className="bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wider sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(229,231,235,1)]">
                            <tr>
                              <th className="px-3 sm:px-4 py-3 min-w-[95px] w-24">Fecha / Hora</th>
                              <th className="px-3 sm:px-4 py-3 min-w-[130px] w-36">Cliente</th>
                              <th className="px-3 sm:px-4 py-3 min-w-[150px]">Origen</th>
                              <th className="px-3 sm:px-4 py-3 min-w-[150px]">Destino</th>
                              <th className="px-3 sm:px-4 py-3 min-w-[140px] w-40">Chofer / Móvil</th>
                              <th className="px-3 sm:px-4 py-3 min-w-[90px] w-28">Tarifa / Pago</th>
                              <th className="px-3 sm:px-4 py-3 min-w-[95px] w-28 text-center">Estado</th>
                              <th className="px-3 sm:px-4 py-3 min-w-[140px]">Detalle / Motivo</th>
                              <th className="px-3 sm:px-4 py-3 min-w-[110px] w-28 text-right">Acciones</th>
                            </tr>
                          </thead>
                          <tbody className="bg-white divide-y divide-gray-200">
                            {filteredHistorial.length === 0 ? (
                              <tr>
                                <td colSpan={9} className="px-4 py-12 text-center text-gray-500">
                                  <FileText className="h-9 w-9 mx-auto mb-2 text-gray-300" />
                                  <p className="font-semibold text-gray-700">No hay viajes en el historial para los filtros seleccionados.</p>
                                  <p className="text-xs text-gray-400 mt-1">Prueba cambiando el rango de fecha o el estado seleccionado.</p>
                                </td>
                              </tr>
                            ) : (
                              paginatedHistorial.map((viaje) => {
                                const isCompletado = viaje.estadoRaw === 'COMPLETADO';
                                const isCancelado = viaje.estadoRaw === 'CANCELADO';

                                return (
                                  <tr
                                    key={viaje.id}
                                    onClick={() => {
                                      setSelectedHistorialViaje(viaje);
                                      setIsDetailModalOpen(true);
                                    }}
                                    className={`transition-colors hover:bg-gray-50/80 cursor-pointer ${
                                      isCancelado ? 'bg-rose-50/20' : ''
                                    }`}
                                    title="Clic para ver detalle y tiempos del viaje"
                                  >
                                    <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
                                      <div className="font-semibold text-gray-900 text-xs">{viaje.fecha}</div>
                                      <div className="text-[11px] font-mono text-gray-500 flex items-center mt-0.5">
                                        <Clock className="h-3 w-3 mr-1 text-gray-400" />
                                        <span>{viaje.hora}</span>
                                      </div>
                                    </td>

                                    <td className="px-3 sm:px-4 py-3">
                                      <div className="font-medium text-gray-900 text-xs sm:text-sm truncate max-w-[180px] flex items-center gap-1" title={viaje.cliente}>
                                        <span className="truncate">{viaje.cliente}</span>
                                        {viaje.tipoServicio === 'ENVIO' ? (
                                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-orange-100 text-orange-900 border border-orange-300 shrink-0" title={viaje.detalleEncargo || 'Envío de paquete'}>
                                            📦 Envío
                                          </span>
                                        ) : viaje.tipoServicio === 'MANDADO' ? (
                                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-fuchsia-100 text-fuchsia-900 border border-fuchsia-300 shrink-0" title={viaje.detalleEncargo || 'Mandado / compra'}>
                                            🛍️ Mandado
                                          </span>
                                        ) : (
                                          <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                                            🚕 Viaje
                                          </span>
                                        )}
                                        {viaje.artEmpresa && (
                                          <span className="ml-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                                            ART - {viaje.artEmpresa.nombre}
                                          </span>
                                        )}
                                      </div>
                                      {(viaje.rawViaje?.horaTurno || viaje.artEmpresa) && viaje.rawFecha && (
                                        <div className="mt-0.5 text-[10px] font-bold text-indigo-700">
                                          Turno: {new Date(viaje.rawFecha).toLocaleDateString('es-AR')}
                                          {viaje.rawViaje?.horaTurno ? ` • ${viaje.rawViaje.horaTurno} hs` : ''}
                                        </div>
                                      )}
                                      <div className="text-xs text-gray-500 flex items-center space-x-1.5 mt-0.5">
                                        <span className="truncate max-w-[90px]">{viaje.telefono}</span>
                                        {viaje.telefono && viaje.telefono !== 'S/N' && (
                                          <a
                                            href={`https://wa.me/${viaje.telefono.replace(/\D/g, '')}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-emerald-600 hover:text-emerald-800 text-[10px] font-bold"
                                            title="Enviar WhatsApp"
                                          >
                                            WA
                                          </a>
                                        )}
                                      </div>
                                    </td>

                                    <td className="px-3 sm:px-4 py-3">
                                      <div className="text-xs sm:text-sm text-gray-900 line-clamp-2 leading-snug" title={viaje.origen}>
                                        <LocationIcon className="h-3.5 w-3.5 mr-1 inline text-blue-500 shrink-0" />
                                        {isSharedLocationText(viaje.origen, (viaje as any).origenDetallado) ? (
                                          <a
                                            href={buildGoogleMapsUrl(viaje.origen, (viaje as any).origenDetallado, 'search')}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-blue-700 hover:underline font-medium"
                                            title="Abrir ubicación compartida en Google Maps"
                                          >
                                            {viaje.origen} <span className="text-[10px] font-bold text-blue-600">(Maps ↗)</span>
                                          </a>
                                        ) : (
                                          <span>{viaje.origen}</span>
                                        )}
                                      </div>
                                    </td>

                                    <td className="px-3 sm:px-4 py-3">
                                      <div className="text-xs sm:text-sm text-gray-900 line-clamp-2 leading-snug" title={viaje.destino}>
                                        <LocationIcon className="h-3.5 w-3.5 mr-1 inline text-emerald-500 shrink-0" />
                                        <span>{viaje.destino}</span>
                                      </div>
                                    </td>

                                    <td className="px-3 sm:px-4 py-3">
                                      <div className="text-xs sm:text-sm font-semibold text-gray-900 truncate" title={viaje.chofer}>
                                        {viaje.chofer}
                                      </div>
                                      <div className="text-[11px] text-gray-500 truncate" title={viaje.vehiculo}>
                                        {viaje.vehiculo}
                                      </div>
                                    </td>

                                    <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
                                      <div className="text-sm font-bold text-gray-900">
                                        ${Number(viaje.precio || 0).toLocaleString()}
                                      </div>
                                      <span className={`inline-block text-[10px] px-1.5 py-0.2 rounded font-semibold uppercase ${
                                        viaje.metodoPago === 'TRANSFERENCIA'
                                          ? 'bg-purple-100 text-purple-800'
                                          : 'bg-gray-100 text-gray-700'
                                      }`}>
                                        {viaje.metodoPago || 'EFECTIVO'}
                                      </span>
                                    </td>

                                    <td className="px-3 sm:px-4 py-3 text-center whitespace-nowrap">
                                      {isCompletado ? (
                                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                          <CheckCircle2 className="h-3 w-3 mr-1 text-emerald-600" />
                                          Finalizado
                                        </span>
                                      ) : isCancelado ? (
                                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-bold rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                                          <XCircle className="h-3 w-3 mr-1 text-rose-600" />
                                          Anulado
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full bg-gray-100 text-gray-800">
                                          {viaje.estado}
                                        </span>
                                      )}
                                    </td>

                                    <td className="px-3 sm:px-4 py-3">
                                      {isCancelado ? (
                                        <div className="text-xs">
                                          <div className="flex items-center space-x-1">
                                            <span className="text-[10px] font-bold uppercase px-1.5 py-0.2 rounded bg-rose-200 text-rose-900">
                                              {viaje.canceladoPor || 'S/D'}
                                            </span>
                                            <span className="text-rose-900 font-medium line-clamp-1" title={viaje.motivoCancelacion || 'Sin motivo'}>
                                              {viaje.motivoCancelacion || 'Sin motivo especificado'}
                                            </span>
                                          </div>
                                          {viaje.costoCancelacion > 0 && (
                                            <div className="text-[10px] text-rose-700 font-bold mt-0.5">
                                              Cobro mín: ${viaje.costoCancelacion}
                                            </div>
                                          )}
                                        </div>
                                      ) : isCompletado ? (
                                        <div className="text-xs text-gray-600">
                                          {viaje.distanciaKmConPasajero ? (
                                            <span className="font-semibold text-gray-700">
                                              {Number(viaje.distanciaKmConPasajero).toFixed(1)} km recorridos
                                            </span>
                                          ) : (
                                            <span className="text-emerald-700 font-medium">Viaje completado OK</span>
                                          )}
                                          {viaje.observaciones && (
                                            <p className="text-[11px] text-gray-500 line-clamp-1 italic mt-0.5" title={viaje.observaciones}>
                                              {viaje.observaciones}
                                            </p>
                                          )}
                                        </div>
                                      ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                      )}
                                    </td>

                                    <td className="px-3 sm:px-4 py-3 text-right whitespace-nowrap">
                                      <div className="flex items-center justify-end space-x-1.5">
                                        <button
                                          type="button"
                                          onClick={() => abrirDetalleViaje(viaje)}
                                          className="p-1.5 text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors border border-blue-200"
                                          title="Ver desglose completo del viaje"
                                        >
                                          <Eye className="h-3.5 w-3.5" />
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() => handleRepetirViaje(viaje)}
                                          className="p-1.5 text-gray-700 hover:text-emerald-700 bg-gray-100 hover:bg-emerald-50 rounded-lg transition-colors border border-gray-200 hover:border-emerald-300"
                                          title="Re-solicitar / Despachar nuevo viaje con estos datos"
                                        >
                                          <RotateCcw className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                      {renderPagination(filteredHistorial.length)}
                    </div>
                  </>
                ) : (
                  /* Vista Analítica de Auditoría de Cancelaciones */
                  <div className="space-y-4">
                    {/* KPI Cards de Cancelaciones */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                      <div className="bg-white p-3.5 rounded-xl border border-rose-200 shadow-sm bg-gradient-to-br from-white to-rose-50/40">
                        <span className="text-[11px] font-bold text-rose-800 uppercase">Total Cancelados</span>
                        <div className="text-2xl font-black text-rose-700 mt-1">
                          {auditoriaData?.metricas?.totalCancelados ?? filteredHistorial.filter(v => v.estadoRaw === 'CANCELADO').length}
                        </div>
                        <p className="text-[10px] text-rose-600 mt-0.5">Viajes anulados</p>
                      </div>

                      <div className="bg-white p-3.5 rounded-xl border border-amber-200 shadow-sm bg-gradient-to-br from-white to-amber-50/40">
                        <span className="text-[11px] font-bold text-amber-800 uppercase">Por Cliente</span>
                        <div className="text-2xl font-black text-amber-700 mt-1">
                          {auditoriaData?.metricas?.canceladosCliente ?? filteredHistorial.filter(v => v.canceladoPor === 'CLIENTE').length}
                        </div>
                        <p className="text-[10px] text-amber-600 mt-0.5">Desistieron del viaje</p>
                      </div>

                      <div className="bg-white p-3.5 rounded-xl border border-orange-200 shadow-sm bg-gradient-to-br from-white to-orange-50/40">
                        <span className="text-[11px] font-bold text-orange-800 uppercase">Por Chofer</span>
                        <div className="text-2xl font-black text-orange-700 mt-1">
                          {auditoriaData?.metricas?.canceladosChofer ?? filteredHistorial.filter(v => v.canceladoPor === 'CHOFER').length}
                        </div>
                        <p className="text-[10px] text-orange-600 mt-0.5">Rechazo en ruta / Falla</p>
                      </div>

                      <div className="bg-white p-3.5 rounded-xl border border-blue-200 shadow-sm bg-gradient-to-br from-white to-blue-50/40">
                        <span className="text-[11px] font-bold text-blue-800 uppercase">Por Central</span>
                        <div className="text-2xl font-black text-blue-700 mt-1">
                          {auditoriaData?.metricas?.canceladosCoordinador ?? filteredHistorial.filter(v => v.canceladoPor === 'COORDINADOR' || (!v.canceladoPor && v.estadoRaw === 'CANCELADO')).length}
                        </div>
                        <p className="text-[10px] text-blue-600 mt-0.5">Operador / Sin flota</p>
                      </div>

                      <div className="bg-white p-3.5 rounded-xl border border-purple-200 shadow-sm bg-gradient-to-br from-white to-purple-50/40">
                        <span className="text-[11px] font-bold text-purple-800 uppercase">Con Cobro Mínimo</span>
                        <div className="text-2xl font-black text-purple-700 mt-1">
                          {auditoriaData?.metricas?.conCostoMinimo ?? filteredHistorial.filter(v => v.costoCancelacion > 0).length}
                        </div>
                        <p className="text-[10px] text-purple-600 mt-0.5">Auto &lt; 10 cuadras</p>
                      </div>

                      <div className="bg-white p-3.5 rounded-xl border border-emerald-200 shadow-sm bg-gradient-to-br from-white to-emerald-50/40">
                        <span className="text-[11px] font-bold text-emerald-800 uppercase">Penalizaciones</span>
                        <div className="text-2xl font-black text-emerald-700 mt-1">
                          ${(auditoriaData?.metricas?.totalRecaudadoCancelaciones ?? filteredHistorial.reduce((acc: number, v: any) => acc + (v.costoCancelacion || 0), 0)).toLocaleString()}
                        </div>
                        <p className="text-[10px] text-emerald-600 mt-0.5">Recaudación mínima</p>
                      </div>
                    </div>

                    {/* Ranking de Motivos más frecuentes y Filtros */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                      {/* Top Motivos */}
                      <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-3 flex items-center space-x-1.5">
                          <AlertCircle className="h-4 w-4 text-rose-500" />
                          <span>Cuellos de Botella (Ranking de Motivos)</span>
                        </h4>
                        <div className="space-y-2.5">
                          {(auditoriaData?.metricas?.rankingMotivos || []).length === 0 ? (
                            <p className="text-xs text-gray-400">No hay cancelaciones registradas en el período.</p>
                          ) : (
                            (auditoriaData?.metricas?.rankingMotivos || []).slice(0, 5).map((item: any, idx: number) => {
                              const total = auditoriaData?.metricas?.totalCancelados || 1;
                              const pct = Math.round((item.cantidad / total) * 100);
                              return (
                                <div key={idx} className="space-y-1">
                                  <div className="flex justify-between text-xs">
                                    <span className="font-medium text-gray-800 truncate">{item.motivo}</span>
                                    <span className="font-bold text-gray-600 ml-2">{item.cantidad} ({pct}%)</span>
                                  </div>
                                  <div className="w-full bg-gray-100 rounded-full h-1.5 overflow-hidden">
                                    <div
                                      className={`h-1.5 rounded-full ${
                                        idx === 0 ? 'bg-rose-500' : idx === 1 ? 'bg-orange-500' : 'bg-amber-400'
                                      }`}
                                      style={{ width: `${Math.max(pct, 5)}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>

                      {/* Tabla detallada de cancelaciones con filtro rápido */}
                      <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col">
                        <div className="p-3 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-gray-700">Filtrar por Responsable:</span>
                          <div className="flex items-center space-x-1">
                            {(['TODOS', 'CLIENTE', 'CHOFER', 'COORDINADOR'] as const).map((resp) => (
                              <button
                                key={resp}
                                type="button"
                                onClick={() => setFiltroCanceladoPor(resp)}
                                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                                  filtroCanceladoPor === resp
                                    ? 'bg-rose-600 text-white shadow-sm'
                                    : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
                                }`}
                              >
                                {resp === 'TODOS' ? 'Todos' : resp === 'CLIENTE' ? 'Cliente' : resp === 'CHOFER' ? 'Chofer' : 'Central'}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="overflow-auto max-h-[60vh]">
                          <table className="w-full text-left text-xs divide-y divide-gray-200">
                            <thead className="bg-gray-50 text-gray-500 uppercase font-semibold sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(229,231,235,1)]">
                              <tr>
                                <th className="px-3 py-2">Fecha/Hora</th>
                                <th className="px-3 py-2">Pasajero</th>
                                <th className="px-3 py-2">Chofer Asignado</th>
                                <th className="px-3 py-2">Cancelado Por</th>
                                <th className="px-3 py-2">Motivo</th>
                                <th className="px-3 py-2 text-right">Costo</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                              {loadingAuditoria ? (
                                <tr>
                                  <td colSpan={6} className="py-8 text-center text-gray-400">
                                    <Loader2 className="h-5 w-5 animate-spin mx-auto mb-1" />
                                    <span>Cargando auditoría...</span>
                                  </td>
                                </tr>
                              ) : filteredAuditoriaViajes.length === 0 ? (
                                <tr>
                                  <td colSpan={6} className="py-8 text-center text-gray-400">
                                    No hay cancelaciones para el filtro seleccionado.
                                  </td>
                                </tr>
                              ) : (
                                paginatedAuditoriaViajes.map((v: any) => {
                                  let ofertasPrevias: any[] = [];
                                  try {
                                    if (v.historialOfertas) {
                                      const parsed = typeof v.historialOfertas === 'string' ? JSON.parse(v.historialOfertas) : v.historialOfertas;
                                      if (Array.isArray(parsed)) ofertasPrevias = parsed;
                                    }
                                  } catch {}
                                  const noAceptadas = ofertasPrevias.filter((o) => o.resultado === 'RECHAZADO' || o.resultado === 'EXPIRADO').length;

                                  return (
                                  <tr
                                    key={v.id}
                                    onClick={() => {
                                      setSelectedHistorialViaje({
                                        id: v.id,
                                        cliente: v.clienteNombre || (v.cliente ? `${v.cliente.nombre} ${v.cliente.apellido}` : 'S/N'),
                                        telefono: v.clienteTelefono || v.cliente?.telefono || 'S/N',
                                        origen: v.origen,
                                        destino: v.destino,
                                        precio: v.precio,
                                        chofer: v.chofer ? `${v.chofer.nombre} ${v.chofer.apellido}` : 'Sin móvil',
                                        vehiculo: v.vehiculo ? `${v.vehiculo.patente} (${v.vehiculo.marca} ${v.vehiculo.modelo})` : 'Sin asignar',
                                        estado: v.estado,
                                        estadoRaw: v.estado,
                                        fecha: new Date(v.fecha).toLocaleDateString(),
                                        hora: new Date(v.fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                                        motivoCancelacion: v.motivoCancelacion,
                                        canceladoPor: v.canceladoPor,
                                        costoCancelacion: v.costoCancelacion,
                                        metodoPago: v.metodoPago,
                                        historialOfertas: v.historialOfertas,
                                        rawFecha: v.fecha,
                                        rawViaje: v,
                                      });
                                      setIsDetailModalOpen(true);
                                    }}
                                    className="hover:bg-rose-50/30 cursor-pointer transition-colors"
                                    title="Clic para ver auditoría completa de ofertas y tiempos"
                                  >
                                    <td className="px-3 py-2 whitespace-nowrap font-mono text-gray-600">
                                      {new Date(v.fecha).toLocaleDateString()} {new Date(v.fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </td>
                                    <td className="px-3 py-2 font-medium text-gray-900">
                                      {v.clienteNombre || (v.cliente ? `${v.cliente.nombre} ${v.cliente.apellido}` : 'S/N')}
                                      <div className="text-[10px] text-gray-400 font-mono">{v.clienteTelefono || v.cliente?.telefono}</div>
                                    </td>
                                    <td className="px-3 py-2 text-gray-700">
                                      <div>{v.chofer ? `${v.chofer.nombre} ${v.chofer.apellido}` : <span className="text-gray-400 italic">Sin móvil</span>}</div>
                                      {noAceptadas > 0 && (
                                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                          {noAceptadas} {noAceptadas === 1 ? 'chofer no aceptó' : 'choferes no aceptaron'}
                                        </span>
                                      )}
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                        v.canceladoPor === 'CLIENTE' ? 'bg-amber-100 text-amber-800' :
                                        v.canceladoPor === 'CHOFER' ? 'bg-orange-100 text-orange-800' :
                                        'bg-blue-100 text-blue-800'
                                      }`}>
                                        {v.canceladoPor || 'COORDINADOR'}
                                      </span>
                                    </td>
                                    <td className="px-3 py-2 text-gray-800 max-w-xs truncate" title={v.motivoCancelacion || 'Sin motivo'}>
                                      {v.motivoCancelacion || 'Sin motivo especificado'}
                                    </td>
                                    <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">
                                      {v.costoCancelacion > 0 ? (
                                        <span className="text-rose-600 font-bold">${v.costoCancelacion}</span>
                                      ) : (
                                        <span className="text-gray-400">$0</span>
                                      )}
                                    </td>
                                  </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        </div>
                        {renderPagination(filteredAuditoriaViajes.length)}
                      </div>
                    </div>

                    {/* Auditoría Antifraude: Cierres y Segundo Plano de App Choferes */}
                    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                      <div className="p-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-800 flex items-center gap-1.5">
                            <ShieldAlert className="h-4 w-4 text-rose-600" />
                            <span>Registro de Cierres y Segundo Plano — App Choferes (Últimos 7 días)</span>
                          </h4>
                          <p className="text-[11px] text-gray-500 mt-0.5">
                            Se registra automáticamente cuando un chofer cierra o minimiza la app teniendo turno abierto o un viaje activo.
                          </p>
                        </div>
                        <span className="text-xs font-bold text-gray-600 bg-white px-2.5 py-1 rounded-lg border border-gray-200">
                          {auditoriaAppChoferes.length} eventos
                        </span>
                      </div>
                      <div className="overflow-auto max-h-72">
                        <table className="w-full text-left text-xs divide-y divide-gray-200">
                          <thead className="bg-gray-50 text-gray-500 uppercase font-semibold sticky top-0 z-10">
                            <tr>
                              <th className="px-3 py-2">Fecha/Hora</th>
                              <th className="px-3 py-2">Chofer / Móvil</th>
                              <th className="px-3 py-2">Evento</th>
                              <th className="px-3 py-2">Contexto</th>
                              <th className="px-3 py-2 text-right">Detalle</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {auditoriaAppChoferes.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="py-6 text-center text-gray-400">
                                  No se registraron cierres de app durante turnos activos en los últimos 7 días.
                                </td>
                              </tr>
                            ) : (
                              auditoriaAppChoferes.map((ev: any) => (
                                <tr key={ev.id} className="hover:bg-gray-50">
                                  <td className="px-3 py-2 whitespace-nowrap text-gray-600">
                                    {new Date(ev.createdAt).toLocaleString('es-AR', {
                                      day: '2-digit',
                                      month: '2-digit',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      second: '2-digit',
                                    })}
                                  </td>
                                  <td className="px-3 py-2 font-semibold text-gray-900">
                                    {ev.numeroChofer ? `#${ev.numeroChofer} ` : ''}
                                    {ev.choferNombre}
                                    {ev.patente ? <span className="text-gray-400 font-normal ml-1">({ev.patente})</span> : null}
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                        ev.action === 'CHOFER_APP_CERRADA_EN_TURNO'
                                          ? 'bg-rose-100 text-rose-800'
                                          : ev.action === 'CHOFER_APP_SEGUNDO_PLANO_EN_TURNO'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-emerald-100 text-emerald-800'
                                      }`}
                                    >
                                      {ev.action === 'CHOFER_APP_CERRADA_EN_TURNO'
                                        ? 'Cerró la App'
                                        : ev.action === 'CHOFER_APP_SEGUNDO_PLANO_EN_TURNO'
                                        ? 'Minimizó (>15s)'
                                        : 'Volvió a abrir'}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    {ev.enViaje ? (
                                      <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold">
                                        En Viaje ({ev.viajeEstado || 'ACTIVO'})
                                      </span>
                                    ) : (
                                      <span className="text-gray-500">En turno (libre)</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right text-gray-600">
                                    {ev.duracionSegundos !== null && ev.duracionSegundos !== undefined
                                      ? `${ev.duracionSegundos}s fuera`
                                      : ev.reason || 'Sin desconexión previa'}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Panel lateral izquierdo siempre minimizado con iconos visibles */}
        <aside
          aria-label="Acciones Rápidas"
          className="w-full lg:w-16 bg-white shadow-md border-t lg:border-t-0 lg:border-r border-gray-200 shrink-0"
        >
          <div className="p-2.5 flex flex-row lg:flex-col items-center justify-center lg:justify-start gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => openStepModal('viaje')}
              title="Nuevo Viaje (F2)"
              aria-label="Nuevo Viaje (F2)"
              className="w-11 h-11 bg-green-600 text-white rounded-xl flex items-center justify-center hover:bg-green-700 transition-colors shadow-md"
            >
              <Plus className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('historial')}
              title="Historial y Auditoría"
              aria-label="Historial y Auditoría"
              className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors shadow-sm ${
                activeTab === 'historial'
                  ? 'bg-emerald-700 text-white ring-2 ring-emerald-400'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              <CheckCircle2 className="h-5 w-5" />
            </button>

            {viajesSinAsignarNormales.length > 0 ? (
              <button
                type="button"
                onClick={abrirModalLoteOptimo}
                title={`Despacho Óptimo (${viajesSinAsignarNormales.length})`}
                aria-label={`Despacho Óptimo (${viajesSinAsignarNormales.length})`}
                className="relative w-11 h-11 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white rounded-xl flex items-center justify-center transition-all shadow"
              >
                <Zap className="h-5 w-5 fill-current animate-pulse" />
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-slate-900 text-white text-[10px] font-extrabold flex items-center justify-center">
                  {viajesSinAsignarNormales.length}
                </span>
              </button>
            ) : (
              <div
                className="w-11 h-11 bg-amber-50 text-amber-600 border border-amber-200 rounded-xl flex items-center justify-center"
                title="Despacho Inteligente Activo"
                aria-label="Despacho Inteligente Activo"
              >
                <Zap className="h-5 w-5" />
              </div>
            )}

            <button
              type="button"
              onClick={() => openStepModal('reserva')}
              title="Nueva Reserva"
              aria-label="Nueva Reserva"
              className="w-11 h-11 bg-blue-600 text-white rounded-xl flex items-center justify-center hover:bg-blue-700 transition-colors shadow-sm"
            >
              <Calendar className="h-5 w-5" />
            </button>

            <Link
              href="/coordinador/choferes"
              title="Gestionar Choferes"
              aria-label="Gestionar Choferes"
              className="w-11 h-11 bg-purple-600 text-white rounded-xl flex items-center justify-center hover:bg-purple-700 transition-colors shadow-sm"
            >
              <Users className="h-5 w-5" />
            </Link>

            <OrdenTablaChoferesModal compact />

            <AccesoClienteModal compact />

            <CargosPasajerosModal compact />

            <Link
              href="/coordinador/cierre"
              title="Cierre de Caja Chofer"
              aria-label="Cierre de Caja Chofer"
              className="w-11 h-11 bg-emerald-600 text-white rounded-xl flex items-center justify-center hover:bg-emerald-700 transition-colors shadow-sm"
            >
              <DollarSign className="h-5 w-5" />
            </Link>

            <Link
              href="/coordinador/mapa"
              title="Ver Mapa en Vivo"
              aria-label="Ver Mapa en Vivo"
              className="w-11 h-11 bg-indigo-600 text-white rounded-xl flex items-center justify-center hover:bg-indigo-700 transition-colors shadow-sm"
            >
              <MapPin className="h-5 w-5" />
            </Link>

            <Link
              href="/coordinador/lugares"
              title="Empresas y Lugares en Rutas"
              aria-label="Empresas y Lugares en Rutas"
              className="w-11 h-11 bg-teal-600 text-white rounded-xl flex items-center justify-center hover:bg-teal-700 transition-colors shadow-sm"
            >
              <Building2 className="h-5 w-5" />
            </Link>

            <Link
              href="/coordinador/reportes"
              title="Reportes y Métricas"
              aria-label="Reportes y Métricas"
              className="w-11 h-11 bg-gray-800 text-white rounded-xl flex items-center justify-center hover:bg-gray-900 transition-colors shadow-sm"
            >
              <TrendingUp className="h-5 w-5" />
            </Link>

            {/* Control rápido de Estado de Atención de la Central (uso especial, al final) */}
            <button
              type="button"
              onClick={() => setIsEstadoCentralModalOpen(true)}
              title={agenciaAbierta ? 'Central Abierta (clic para pausar)' : 'Central en Pausa (clic para reabrir)'}
              aria-label={agenciaAbierta ? 'Central Abierta' : 'Central en Pausa'}
              className={`w-11 h-11 rounded-xl flex items-center justify-center transition-all shadow-sm border cursor-pointer ${
                agenciaAbierta
                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-300'
                  : 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700 animate-pulse'
              }`}
            >
              <Power className="h-5 w-5" />
            </button>
          </div>
        </aside>
      </div>

      {/* Modal Paso a Paso - Nuevo Viaje / Nueva Reserva */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-gray-100 transform transition-all my-auto">
            <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-6 rounded-t-2xl text-white flex justify-between items-center">
              <div>
                <h3 className="text-xl font-bold">
                  {modalMode === 'reserva'
                    ? editingReservaId
                      ? 'Editar Reserva'
                      : 'Nueva Reserva'
                    : 'Nuevo Viaje'}
                </h3>
                <p className="text-xs text-blue-100">
                  {modalMode === 'reserva'
                    ? editingReservaId
                      ? 'Modificar datos de la reserva'
                      : `Programar reserva manual - Paso ${modalStep} de 4`
                    : `Crear viaje manual - Paso ${modalStep} de 4`}
                </p>
              </div>
              <button 
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-full hover:bg-white hover:bg-opacity-20 transition-colors text-white"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="p-6">
              {modalStep === 1 && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">DNI del Cliente o Código de Empresa</label>
                    <div className="flex space-x-2">
                      <input 
                        type="text"
                        maxLength={20}
                        value={dniSearch}
                        onChange={(e) => setDniSearch(e.target.value.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 20))}
                        placeholder="Ej: 38450123 o AMCOR / HOGAR"
                        className="flex-1 px-4 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm font-mono uppercase"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleBuscarDni();
                          }
                        }}
                      />
                      <button 
                        type="button"
                        onClick={handleBuscarDni}
                        disabled={buscandoDni}
                        className="bg-blue-600 text-white px-5 py-2 rounded-xl text-sm font-medium hover:bg-blue-700 transition-colors flex items-center justify-center min-w-[90px]"
                      >
                        {buscandoDni ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Buscar'}
                      </button>
                    </div>
                    <p className="text-xs text-gray-500 mt-1.5">
                      Ingresá el DNI del pasajero o el código único de una empresa/institución.
                    </p>
                  </div>

                  {/* Acceso rápido 1 clic: Empresas / Instituciones */}
                  {cuentasCorrientesList.length > 0 && (
                    <div className="pt-2 border-t border-gray-100">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                        🏢 Empresas / Instituciones (1 clic)
                      </p>
                      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                        {cuentasCorrientesList.map((cc) => (
                          <button
                            key={cc.id}
                            type="button"
                            onClick={() => {
                              setClientData({
                                id: cc.id,
                                nombre: cc.nombre,
                                apellido: cc.apellido || '',
                                telefono: cc.telefono || '',
                                email: cc.email || '',
                                direccion: cc.direccion || '',
                                cuentaCorrienteHabilitada: true,
                              });
                              setClientFrequentPlaces(Array.isArray(cc.lugaresFrecuentes) ? cc.lugaresFrecuentes : []);
                              setFrequentAddresses({
                                origenes: cc.direccion ? [cc.direccion] : [],
                                destinos: [],
                              });
                              setPasajeroAutorizado('');
                              setModalStep(3);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold transition-colors"
                          >
                            <span>🏢 {cc.nombreMostrar || cc.nombre}</span>
                            <span className="text-[10px] font-mono bg-amber-200/70 px-1.5 py-0.5 rounded text-amber-950">
                              {cc.dni}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {modalMode === 'viaje' && (
                    <div className="pt-2 border-t border-gray-100">
                      <button
                        type="button"
                        onClick={() => {
                          // Viaje telefónico sin datos del pasajero: solo origen y destino.
                          // Sin chofer elegido, entra al despacho automático del sistema.
                          setClientData({
                            id: '',
                            nombre: 'Pasajero',
                            apellido: 'Telefónico',
                            telefono: '',
                            email: '',
                            direccion: '',
                            cuentaCorrienteHabilitada: false,
                          });
                          setClientFrequentPlaces([]);
                          setFrequentAddresses({ origenes: [], destinos: [] });
                          setPasajeroAutorizado('');
                          setTripData((prev) => ({ ...prev, origen: '', destino: '', choferId: '' }));
                          setOrigenCoords(null);
                          setDestinoCoords(null);
                          setIsOrigenSelected(false);
                          setIsDestinoSelected(false);
                          setOrigenSuggestions([]);
                          setDestinoSuggestions([]);
                          setModalStep(3);
                        }}
                        className="w-full py-3 px-3 rounded-xl bg-green-600 hover:bg-green-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                      >
                        <span>📞 Viaje rápido — sin datos del pasajero</span>
                      </button>
                      <p className="text-[11px] text-gray-500 mt-1 text-center">
                        Cargás solo origen y destino. El sistema se lo manda al chofer que corresponde.
                      </p>
                    </div>
                  )}

                  <div className="pt-2 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => {
                        setClientData({
                          id: '',
                          nombre: 'Pasajero',
                          apellido: 'en Agencia',
                          telefono: '',
                          email: '',
                          direccion: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                          cuentaCorrienteHabilitada: false,
                        });
                        setClientFrequentPlaces([]);
                        setFrequentAddresses({ origenes: [], destinos: [] });
                        setPasajeroAutorizado('');
                        setTripData((prev) => ({
                          ...prev,
                          origen: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                        }));
                        setOrigenCoords({ lat: -34.9011383, lon: -60.0137782 });
                        setIsOrigenSelected(true);
                        setOrigenSuggestions([]);
                        setModalStep(3);
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                    >
                      <span>🏢 Pasajero en Agencia (Av. Sarmiento 271) — Sin DNI</span>
                    </button>
                  </div>
                </div>
              )}

              {modalStep === 2 && (
                <form onSubmit={handleCrearCliente} className="space-y-3">
                  <p className="text-xs text-amber-700 bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                    El cliente no existe en la base de datos. Complete los siguientes datos básicos:
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-0.5">Nombre *</label>
                      <input 
                        type="text"
                        required
                        maxLength={50}
                        value={clientData.nombre}
                        onChange={(e) => setClientData({ ...clientData, nombre: soloLetras(e.target.value) })}
                        placeholder="Ej: Juan"
                        className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-0.5">Apellido *</label>
                      <input 
                        type="text"
                        required
                        maxLength={50}
                        value={clientData.apellido}
                        onChange={(e) => setClientData({ ...clientData, apellido: soloLetras(e.target.value) })}
                        placeholder="Ej: Pérez"
                        className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-0.5">Teléfono *</label>
                    <input 
                      type="tel"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={15}
                      required
                      value={clientData.telefono}
                      onChange={(e) => setClientData({ ...clientData, telefono: soloNumeros(e.target.value).slice(0, 15) })}
                      placeholder="Ej: 2346551234"
                      className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                    />
                  </div>
                  <div className="relative">
                    <label className="block text-xs font-medium text-gray-700 mb-0.5">Dirección Particular</label>
                    <input 
                      type="text"
                      value={clientData.direccion}
                      onChange={(e) => {
                        setClientData({ ...clientData, direccion: e.target.value });
                        setIsDireccionSelected(false);
                      }}
                      className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                      placeholder="Calle y número..."
                    />
                    {direccionSuggestions.length > 0 && !isDireccionSelected && (
                      <div className="absolute z-10 w-full bg-white mt-1 border border-gray-200 rounded-lg shadow-lg max-h-40 overflow-y-auto divide-y divide-gray-100">
                        {direccionSuggestions.map((sug, idx) => {
                          const clean = formatCleanAddress(sug, clientData.direccion);
                          return (
                            <div
                              key={idx}
                              onClick={() => {
                                setClientData({ ...clientData, direccion: clean.fullAddress });
                                setIsDireccionSelected(true);
                                setDireccionSuggestions([]);
                              }}
                              className="p-2 hover:bg-gray-50 cursor-pointer text-xs"
                            >
                              <div className="font-semibold text-gray-800">{clean.mainText}</div>
                              {clean.secondaryText && (
                                <div className="text-[11px] text-gray-500 truncate">{clean.secondaryText}</div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex justify-between pt-3">
                    <button 
                      type="button" 
                      onClick={() => setModalStep(1)}
                      className="text-gray-500 text-xs hover:underline"
                    >
                      ← Volver a buscar
                    </button>
                    <button 
                      type="submit" 
                      disabled={creandoCliente}
                      className="bg-blue-600 text-white px-4 py-2 rounded-xl text-xs font-medium hover:bg-blue-700 transition-colors flex items-center space-x-1"
                    >
                      {creandoCliente ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span>Guardar y Continuar →</span>}
                    </button>
                  </div>
                </form>
              )}

              {modalStep === 3 && (
                <div className="space-y-3">
                  <div className="bg-gray-50 p-2.5 rounded-lg border border-gray-200 flex justify-between items-center text-xs">
                    <div>
                      <span className="font-semibold text-gray-800">
                        {clientData.apellido === '(Empresa)' ? clientData.nombre : `${clientData.nombre} ${clientData.apellido}`.trim()}
                      </span>
                      {clientData.cuentaCorrienteHabilitada && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">
                          🏛️ Cta. Cte.
                        </span>
                      )}
                      {clientData.telefono && <span className="text-gray-500 ml-2">({clientData.telefono})</span>}
                    </div>
                    <button 
                      type="button" 
                      onClick={() => setModalStep(1)}
                      className="text-blue-600 hover:underline font-medium"
                    >
                      Cambiar
                    </button>
                  </div>

                  {(clientData.apellido === '(Empresa)' ||
                    clientData.apellido === '(Institución)' ||
                    (clientData.email || '').toLowerCase().endsWith('@empresa.brunoremises.com.ar')) && (
                    <div>
                      <label className="block text-xs font-medium text-amber-900 mb-0.5">
                        👤 ¿Quién viaja? (Opcional — empleado / autorizado)
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={pasajeroAutorizado}
                        onChange={(e) => setPasajeroAutorizado(e.target.value)}
                        placeholder="Ej: María López / Turno noche (queda registrado en el resumen de Cta. Cte.)"
                        className="w-full px-3 py-1.5 border border-amber-300 bg-amber-50/40 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-400 focus:outline-none"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-0.5">Punto de Origen *</label>
                    <div className="relative">
                      <input 
                        type="text"
                        required
                        value={tripData.origen}
                        onFocus={() => {
                          setFocusedAddressField('nv-origen');
                          setHighlightedSuggestionIdx(-1);
                        }}
                        onBlur={() =>
                          setTimeout(() => setFocusedAddressField((prev) => (prev === 'nv-origen' ? null : prev)), 150)
                        }
                        onKeyDown={(e) =>
                          handleAddressKeyDown(
                            e,
                            focusedAddressField === 'nv-origen' && !isOrigenSelected ? origenSuggestions : [],
                            (sug) =>
                              seleccionarSugerenciaDireccion(
                                sug,
                                'nv-origen',
                                tripData.origen,
                                (dir) => setTripData((prev) => ({ ...prev, origen: dir })),
                                setOrigenCoords,
                                setIsOrigenSelected,
                                setOrigenSuggestions
                              ),
                            () => {
                              setOrigenSuggestions([]);
                              setFocusedAddressField(null);
                            }
                          )
                        }
                        onChange={(e) => {
                          setTripData({ ...tripData, origen: e.target.value });
                          setOrigenCoords(null);
                          setIsOrigenSelected(false);
                          setFocusedAddressField('nv-origen');
                          setHighlightedSuggestionIdx(-1);
                        }}
                        className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                        placeholder="Ej: Sarmiento 340, 10 y 21, Calle 21..."
                      />
                      {focusedAddressField === 'nv-origen' && origenSuggestions.length > 0 && !isOrigenSelected && (
                        <div className="absolute z-30 left-0 right-0 bg-white mt-1 border border-gray-200 rounded-lg shadow-xl max-h-44 overflow-y-auto divide-y divide-gray-100">
                          <div className="px-2.5 py-1 bg-slate-50 flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase">
                            <span>Sugerencias (↑↓ Enter • Esc)</span>
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setOrigenSuggestions([]);
                                setFocusedAddressField(null);
                              }}
                              className="text-slate-400 hover:text-slate-700 px-1"
                              title="Cerrar sugerencias"
                            >
                              ✕
                            </button>
                          </div>
                          {origenSuggestions.slice(0, 4).map((sug, idx) => {
                            const clean = formatCleanAddress(sug, tripData.origen);
                            return (
                              <div
                                key={idx}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  seleccionarSugerenciaDireccion(
                                    sug,
                                    'nv-origen',
                                    tripData.origen,
                                    (dir) => setTripData((prev) => ({ ...prev, origen: dir })),
                                    setOrigenCoords,
                                    setIsOrigenSelected,
                                    setOrigenSuggestions
                                  );
                                }}
                                className={`p-2 cursor-pointer text-xs transition-colors ${
                                  highlightedSuggestionIdx === idx ? 'bg-blue-50 text-blue-900' : 'hover:bg-gray-50'
                                }`}
                              >
                                <div className="font-semibold text-gray-800">{clean.mainText}</div>
                                {clean.secondaryText && (
                                  <div className="text-[11px] text-gray-500 truncate">{clean.secondaryText}</div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    {/* Accesos rápidos de Origen en 1 sola fila compacta */}
                    <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setTripData((prev) => ({
                            ...prev,
                            origen: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                          }));
                          setOrigenCoords({ lat: -34.9011383, lon: -60.0137782 });
                          setIsOrigenSelected(true);
                          setOrigenSuggestions([]);
                        }}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-colors"
                        title="Avenida Sarmiento 271, Chivilcoy"
                      >
                        🏢 Agencia
                      </button>
                      {clientFrequentPlaces.map((lug, idx) => (
                        <button
                          key={`nv-orig-freq-${idx}`}
                          type="button"
                          onClick={() => {
                            setTripData((prev) => ({ ...prev, origen: lug.direccion }));
                            if (lug.lat && lug.lon) {
                              setOrigenCoords({ lat: Number(lug.lat), lon: Number(lug.lon) });
                            } else {
                              setOrigenCoords(null);
                            }
                            setIsOrigenSelected(true);
                            setOrigenSuggestions([]);
                          }}
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition-colors max-w-[200px] truncate"
                          title={lug.direccion}
                        >
                          ⭐ {lug.alias}
                        </button>
                      ))}
                      {frequentAddresses.origenes
                        .filter((dir) => !clientFrequentPlaces.some((l) => l.direccion === dir))
                        .slice(0, 3)
                        .map((dir, idx) => (
                          <button
                            key={`nv-orig-hab-${idx}`}
                            type="button"
                            onClick={() => {
                              setTripData((prev) => ({ ...prev, origen: dir }));
                              setOrigenCoords(null);
                              setIsOrigenSelected(true);
                              setOrigenSuggestions([]);
                            }}
                            className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 text-gray-800 border border-gray-200 transition-colors max-w-[180px] truncate"
                            title={dir}
                          >
                            📍 {dir}
                          </button>
                        ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-0.5">Punto de Destino *</label>
                    <div className="relative">
                      <input 
                        type="text"
                        required
                        value={tripData.destino}
                        onFocus={() => {
                          setFocusedAddressField('nv-destino');
                          setHighlightedSuggestionIdx(-1);
                        }}
                        onBlur={() =>
                          setTimeout(() => setFocusedAddressField((prev) => (prev === 'nv-destino' ? null : prev)), 150)
                        }
                        onKeyDown={(e) =>
                          handleAddressKeyDown(
                            e,
                            focusedAddressField === 'nv-destino' && !isDestinoSelected ? destinoSuggestions : [],
                            (sug) =>
                              seleccionarSugerenciaDireccion(
                                sug,
                                'nv-destino',
                                tripData.destino,
                                (dir) => setTripData((prev) => ({ ...prev, destino: dir })),
                                setDestinoCoords,
                                setIsDestinoSelected,
                                setDestinoSuggestions
                              ),
                            () => {
                              setDestinoSuggestions([]);
                              setFocusedAddressField(null);
                            }
                          )
                        }
                        onChange={(e) => {
                          setTripData({ ...tripData, destino: e.target.value });
                          setDestinoCoords(null);
                          setIsDestinoSelected(false);
                          setFocusedAddressField('nv-destino');
                          setHighlightedSuggestionIdx(-1);
                        }}
                        className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                        placeholder="Ej: Rivadavia 250, 10 y 21, Sarmiento y 21..."
                      />
                      {focusedAddressField === 'nv-destino' && destinoSuggestions.length > 0 && !isDestinoSelected && (
                        <div className="absolute z-30 left-0 right-0 bg-white mt-1 border border-gray-200 rounded-lg shadow-xl max-h-44 overflow-y-auto divide-y divide-gray-100">
                          <div className="px-2.5 py-1 bg-slate-50 flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase">
                            <span>Sugerencias (↑↓ Enter • Esc)</span>
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setDestinoSuggestions([]);
                                setFocusedAddressField(null);
                              }}
                              className="text-slate-400 hover:text-slate-700 px-1"
                              title="Cerrar sugerencias"
                            >
                              ✕
                            </button>
                          </div>
                          {destinoSuggestions.slice(0, 4).map((sug, idx) => {
                            const clean = formatCleanAddress(sug, tripData.destino);
                            return (
                              <div
                                key={idx}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  seleccionarSugerenciaDireccion(
                                    sug,
                                    'nv-destino',
                                    tripData.destino,
                                    (dir) => setTripData((prev) => ({ ...prev, destino: dir })),
                                    setDestinoCoords,
                                    setIsDestinoSelected,
                                    setDestinoSuggestions
                                  );
                                }}
                                className={`p-2 cursor-pointer text-xs transition-colors ${
                                  highlightedSuggestionIdx === idx ? 'bg-emerald-50 text-emerald-900' : 'hover:bg-gray-50'
                                }`}
                              >
                                <div className="font-semibold text-gray-800">{clean.mainText}</div>
                                {clean.secondaryText && (
                                  <div className="text-[11px] text-gray-500 truncate">{clean.secondaryText}</div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    {/* Accesos rápidos de Destino en 1 sola fila compacta */}
                    <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setTripData((prev) => ({
                            ...prev,
                            destino: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                          }));
                          setDestinoCoords({ lat: -34.9011383, lon: -60.0137782 });
                          setIsDestinoSelected(true);
                          setDestinoSuggestions([]);
                        }}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-colors"
                        title="Avenida Sarmiento 271, Chivilcoy"
                      >
                        🏢 Agencia
                      </button>
                      {clientFrequentPlaces.map((lug, idx) => (
                        <button
                          key={`nv-dest-freq-${idx}`}
                          type="button"
                          onClick={() => {
                            setTripData((prev) => ({ ...prev, destino: lug.direccion }));
                            if (lug.lat && lug.lon) {
                              setDestinoCoords({ lat: Number(lug.lat), lon: Number(lug.lon) });
                            } else {
                              setDestinoCoords(null);
                            }
                            setIsDestinoSelected(true);
                            setDestinoSuggestions([]);
                          }}
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors max-w-[200px] truncate"
                          title={lug.direccion}
                        >
                          ⭐ {lug.alias}
                        </button>
                      ))}
                      {frequentAddresses.destinos
                        .filter((dir) => !clientFrequentPlaces.some((l) => l.direccion === dir))
                        .slice(0, 3)
                        .map((dir, idx) => (
                          <button
                            key={`nv-dest-hab-${idx}`}
                            type="button"
                            onClick={() => {
                              setTripData((prev) => ({ ...prev, destino: dir }));
                              setDestinoCoords(null);
                              setIsDestinoSelected(true);
                              setDestinoSuggestions([]);
                            }}
                            className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 text-gray-800 border border-gray-200 transition-colors max-w-[180px] truncate"
                            title={dir}
                          >
                            🏁 {dir}
                          </button>
                        ))}
                    </div>
                  </div>

                  <div className="flex justify-between items-center pt-2 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => setModalStep(1)}
                      className="text-gray-500 text-xs hover:underline"
                    >
                      ← Cambiar pasajero
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!tripData.origen.trim() || !tripData.destino.trim()) {
                          toast.error('Completá origen y destino para continuar');
                          return;
                        }
                        setModalStep(4);
                      }}
                      className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-xl text-xs font-bold transition-colors"
                    >
                      Siguiente →
                    </button>
                  </div>
                </div>
              )}

              {modalStep === 4 && (
                <form onSubmit={modalMode === 'reserva' ? handleCrearReserva : handleCrearViaje} className="space-y-3">
                  {/* Resumen compacto del recorrido */}
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-slate-800">
                        {clientData.nombre} {clientData.apellido}
                        {clientData.telefono ? ` (${clientData.telefono})` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => setModalStep(3)}
                        className="text-blue-600 hover:underline font-medium"
                      >
                        Editar ruta
                      </button>
                    </div>
                    <p className="text-slate-600 truncate">📍 <strong>Origen:</strong> {tripData.origen}</p>
                    <p className="text-slate-600 truncate">🏁 <strong>Destino:</strong> {tripData.destino}</p>
                  </div>

                  {modalMode === 'viaje' ? (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-0.5 flex items-center justify-between">
                          <span>Precio Estimado ($)</span>
                          {calculandoPrecioNuevoViaje && (
                            <span className="inline-flex items-center text-[11px] text-blue-600 font-semibold">
                              <Loader2 className="w-3 h-3 animate-spin mr-1" /> Calculando...
                            </span>
                          )}
                        </label>
                        <input 
                          type="number"
                          min="0"
                          value={tripData.precio}
                          onChange={(e) => setTripData({ ...tripData, precio: e.target.value })}
                          placeholder="Se calcula automáticamente..."
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-base font-bold text-emerald-700"
                        />
                        {distanciaEstimada !== null && (
                          <p className="text-[11px] text-emerald-700 font-medium mt-1">
                            🛣️ Distancia estimada: {distanciaEstimada} km
                          </p>
                        )}
                        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1.5">
                          ℹ️ Valor estimativo: el importe final puede variar por desvíos, paradas adicionales o tiempo de espera.
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-gray-700 mb-1">
                          🚖 Asignar Chofer (Opcional)
                        </label>
                        <select
                          value={tripData.choferId}
                          onChange={(e) => setTripData({ ...tripData, choferId: e.target.value })}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                        >
                          <option value="">Asignación automática del sistema</option>
                          {choferesParaAsignar.map((c) => {
                            const op = opcionChofer(c);
                            return (
                              <option key={c.id} value={c.id} style={op.style}>
                                {op.prefijo}{c.nombre} {c.apellido} — {c.vehiculo?.patente || 'Auto'} ({op.estadoTexto})
                                {c.enParadaVirtual ? ' [En Base]' : ''}
                              </option>
                            );
                          })}
                        </select>
                        {renderLeyendaEstadosChofer()}
                        <p className="text-[11px] text-gray-500 mt-1">
                          Si no elegís ningún chofer, el sistema lo asignará automáticamente al móvil óptimo.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 pt-1">
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1">Tipo de Reserva</label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setReservaData((prev) => ({ ...prev, tipo: 'UNICA' }))}
                            className={`py-1.5 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                              reservaData.tipo === 'UNICA'
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                            }`}
                          >
                            Reserva Única
                          </button>
                          <button
                            type="button"
                            onClick={() => setReservaData((prev) => ({ ...prev, tipo: 'PERIODICA' }))}
                            className={`py-1.5 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                              reservaData.tipo === 'PERIODICA'
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                            }`}
                          >
                            Reserva Periódica
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-0.5">Fecha de Inicio *</label>
                          <input
                            type="date"
                            required
                            value={reservaData.fechaInicio}
                            onChange={(e) => setReservaData((prev) => ({ ...prev, fechaInicio: e.target.value }))}
                            className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-0.5">Hora de Inicio *</label>
                          <input
                            type="time"
                            required
                            value={reservaData.horaInicio}
                            onChange={(e) => setReservaData((prev) => ({ ...prev, horaInicio: e.target.value }))}
                            className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                          />
                        </div>
                      </div>

                      {reservaData.tipo === 'PERIODICA' && (
                        <div className="p-3 bg-blue-50/70 rounded-xl border border-blue-100 space-y-2.5">
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-xs font-medium text-gray-700 mb-0.5">Fecha de Fin</label>
                              <input
                                type="date"
                                value={reservaData.fechaFin}
                                onChange={(e) => setReservaData((prev) => ({ ...prev, fechaFin: e.target.value }))}
                                className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-gray-700 mb-0.5">Hora Fin (opc.)</label>
                              <input
                                type="time"
                                value={reservaData.horaFin}
                                onChange={(e) => setReservaData((prev) => ({ ...prev, horaFin: e.target.value }))}
                                className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs bg-white"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-gray-700 mb-1">Días de la Semana</label>
                            <div className="flex flex-wrap gap-1.5">
                              {[
                                { value: '1', label: 'Lun' },
                                { value: '2', label: 'Mar' },
                                { value: '3', label: 'Mié' },
                                { value: '4', label: 'Jue' },
                                { value: '5', label: 'Vie' },
                                { value: '6', label: 'Sáb' },
                                { value: '0', label: 'Dom' },
                              ].map((d) => {
                                const selected = reservaData.diasSemana.includes(d.value);
                                return (
                                  <button
                                    key={d.value}
                                    type="button"
                                    onClick={() =>
                                      setReservaData((prev) => ({
                                        ...prev,
                                        diasSemana: selected
                                          ? prev.diasSemana.filter((x) => x !== d.value)
                                          : [...prev.diasSemana, d.value],
                                      }))
                                    }
                                    className={`px-2 py-1 rounded text-[11px] font-semibold border transition-colors ${
                                      selected
                                        ? 'bg-blue-600 text-white border-blue-600'
                                        : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'
                                    }`}
                                  >
                                    {d.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-0.5">Observaciones</label>
                    <textarea 
                      value={tripData.observaciones}
                      onChange={(e) => setTripData({ ...tripData, observaciones: e.target.value })}
                      placeholder="Ej: Tocar timbre 2B, tiene equipaje..."
                      rows={2}
                      className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                    />
                  </div>

                  <div className="flex justify-between items-center space-x-2 pt-2">
                    <button 
                      type="button" 
                      onClick={() => setModalStep(3)}
                      className="px-4 py-2 border border-gray-300 rounded-xl text-gray-700 text-xs font-medium hover:bg-gray-50"
                    >
                      ← Atrás
                    </button>
                    <button 
                      type="submit" 
                      disabled={creandoViaje}
                      className={`${modalMode === 'reserva' ? 'bg-blue-600 hover:bg-blue-700' : 'bg-green-600 hover:bg-green-700'} text-white px-5 py-2 rounded-xl text-xs font-bold transition-colors flex items-center space-x-1`}
                    >
                      {creandoViaje ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span>{modalMode === 'reserva' ? (editingReservaId ? 'Guardar Cambios' : 'Guardar Reserva') : 'Confirmar y Despachar'}</span>}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: ⚡ Carga Ultrarrápida Express Telefónica (< 5s) */}
      {isExpressModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-orange-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Header del Modal Express */}
            <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 p-5 text-white flex justify-between items-center">
              <div>
                <h3 className="text-lg font-black flex items-center space-x-2">
                  <Zap className="h-5 w-5 fill-current text-yellow-200" />
                  <span>Despacho Telefónico Express</span>
                </h3>
                <p className="text-xs text-amber-100 mt-0.5">
                  Carga en &lt; 5s · Búsqueda predictiva por teléfono o apellido
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsExpressModalOpen(false)}
                className="p-1 rounded-full hover:bg-white/20 text-white transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitExpress} className="p-5 space-y-3.5">
              {/* Teléfono y Búsqueda Predictiva */}
              <div className="relative">
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  📞 Teléfono del Pasajero *
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={15}
                  autoFocus
                  required
                  value={expressData.telefono}
                  onChange={(e) => setExpressData({ ...expressData, telefono: soloNumeros(e.target.value).slice(0, 15) })}
                  placeholder="Ej: 2364123456"
                  className="w-full px-3.5 py-2.5 border-2 border-orange-300 rounded-xl text-base font-semibold focus:ring-2 focus:ring-orange-500 focus:border-transparent outline-none"
                />

                {/* Dropdown Predictivo si hay coincidencias */}
                {predictiveSuggestions.length > 0 && (
                  <div className="absolute z-30 w-full bg-white mt-1 border border-orange-200 rounded-xl shadow-xl max-h-52 overflow-y-auto divide-y divide-gray-100">
                    <div className="p-2 bg-orange-50 text-[11px] font-bold text-orange-800 uppercase">
                      Clientes habituales encontrados:
                    </div>
                    {predictiveSuggestions.map((c: any) => (
                      <div
                        key={c.id}
                        onClick={() => seleccionarClientePredictivo(c)}
                        className="p-2.5 hover:bg-orange-50/60 cursor-pointer text-xs transition-colors"
                      >
                        <div className="flex justify-between font-bold text-gray-900">
                          <span>{c.nombreCompleto}</span>
                          <span className="font-mono text-orange-600">{c.telefono}</span>
                        </div>
                        {c.origenesHabituales?.length > 0 && (
                          <div className="text-[11px] text-gray-500 mt-1 flex flex-wrap gap-1">
                            {c.origenesHabituales.slice(0, 2).map((orig: string, i: number) => (
                              <span key={i} className="bg-gray-100 px-1.5 py-0.5 rounded text-[10px]">
                                📍 {orig}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Nombre y Apellido */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Nombre</label>
                  <input
                    type="text"
                    maxLength={50}
                    value={expressData.nombre}
                    onChange={(e) => setExpressData({ ...expressData, nombre: soloLetras(e.target.value) })}
                    placeholder="Ej: Juan"
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Apellido</label>
                  <input
                    type="text"
                    maxLength={50}
                    value={expressData.apellido}
                    onChange={(e) => setExpressData({ ...expressData, apellido: soloLetras(e.target.value) })}
                    placeholder="Ej: Pérez"
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm"
                  />
                </div>
              </div>

              {/* Origen y Destino */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1 flex items-center justify-between">
                  <span>📍 Origen (Dirección de recogida) *</span>
                  {buscandoExpressOrigen && (
                    <span className="flex items-center text-[11px] text-blue-600 font-normal">
                      <Loader2 className="w-3 h-3 animate-spin mr-1" /> Buscando...
                    </span>
                  )}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={expressData.origen}
                    onFocus={() => {
                      setFocusedAddressField('ex-origen');
                      setHighlightedSuggestionIdx(-1);
                    }}
                    onBlur={() =>
                      setTimeout(() => setFocusedAddressField((prev) => (prev === 'ex-origen' ? null : prev)), 150)
                    }
                    onKeyDown={(e) =>
                      handleAddressKeyDown(
                        e,
                        focusedAddressField === 'ex-origen' && !isExpressOrigenSelected ? expressOrigenSuggestions : [],
                        (sug) =>
                          seleccionarSugerenciaDireccion(
                            sug,
                            'ex-origen',
                            expressData.origen,
                            (dir) => setExpressData((prev) => ({ ...prev, origen: dir })),
                            setExpressOrigenCoords,
                            setIsExpressOrigenSelected,
                            setExpressOrigenSuggestions
                          ),
                        () => {
                          setExpressOrigenSuggestions([]);
                          setFocusedAddressField(null);
                        }
                      )
                    }
                    onChange={(e) => {
                      setExpressData({ ...expressData, origen: e.target.value });
                      setExpressOrigenCoords(null);
                      setIsExpressOrigenSelected(false);
                      setFocusedAddressField('ex-origen');
                      setHighlightedSuggestionIdx(-1);
                    }}
                    placeholder="Ej: Av. San Martín 450"
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                  {focusedAddressField === 'ex-origen' && expressOrigenSuggestions.length > 0 && !isExpressOrigenSelected && (
                    <div className="absolute z-40 left-0 right-0 bg-white mt-1 border border-blue-200 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-gray-100">
                      <div className="px-3 py-1.5 bg-blue-50 flex items-center justify-between text-[10px] font-bold text-blue-800 uppercase">
                        <span>Sugerencias (↑↓ Enter • Esc)</span>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setExpressOrigenSuggestions([]);
                            setFocusedAddressField(null);
                          }}
                          className="text-blue-500 hover:text-blue-800 px-1"
                          title="Cerrar sugerencias"
                        >
                          ✕
                        </button>
                      </div>
                      {expressOrigenSuggestions.slice(0, 4).map((sug, idx) => {
                        const clean = formatCleanAddress(sug, expressData.origen);
                        return (
                          <div
                            key={idx}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              seleccionarSugerenciaDireccion(
                                sug,
                                'ex-origen',
                                expressData.origen,
                                (dir) => setExpressData((prev) => ({ ...prev, origen: dir })),
                                setExpressOrigenCoords,
                                setIsExpressOrigenSelected,
                                setExpressOrigenSuggestions
                              );
                            }}
                            className={`p-2.5 cursor-pointer text-xs text-gray-800 transition-colors flex items-start space-x-2 ${
                              highlightedSuggestionIdx === idx ? 'bg-blue-100/70' : 'hover:bg-blue-50/70'
                            }`}
                          >
                            <span className="text-blue-500 mt-0.5 shrink-0">📍</span>
                            <div className="flex flex-col min-w-0">
                              <span className="font-semibold text-gray-900 leading-tight">{clean.mainText}</span>
                              {clean.secondaryText && (
                                <span className="text-[11px] text-gray-500 truncate">{clean.secondaryText}</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                {/* Accesos rápidos de Origen en 1 sola fila compacta */}
                <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setExpressData((prev) => ({
                        ...prev,
                        origen: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                      }));
                      setExpressOrigenCoords({ lat: -34.9011383, lon: -60.0137782 });
                      setIsExpressOrigenSelected(true);
                      setExpressOrigenSuggestions([]);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-colors"
                    title="Avenida Sarmiento 271, Chivilcoy"
                  >
                    🏢 Agencia
                  </button>
                  {Array.isArray(selectedPredictiveClient?.lugaresFrecuentes) &&
                    selectedPredictiveClient.lugaresFrecuentes.map((lug: any, idx: number) => (
                      <button
                        key={`orig-freq-${idx}`}
                        type="button"
                        onClick={() => {
                          setExpressData((prev) => ({ ...prev, origen: lug.direccion }));
                          if (lug.lat && lug.lon) {
                            setExpressOrigenCoords({ lat: Number(lug.lat), lon: Number(lug.lon) });
                          } else {
                            setExpressOrigenCoords(null);
                          }
                          setIsExpressOrigenSelected(true);
                          setExpressOrigenSuggestions([]);
                        }}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition-colors max-w-[200px] truncate"
                        title={lug.direccion}
                      >
                        ⭐ {lug.alias}
                      </button>
                    ))}
                  {(!selectedPredictiveClient?.lugaresFrecuentes ||
                    selectedPredictiveClient.lugaresFrecuentes.length === 0) &&
                    Array.isArray(selectedPredictiveClient?.origenesHabituales) &&
                    selectedPredictiveClient.origenesHabituales.slice(0, 3).map((dir: string, idx: number) => (
                      <button
                        key={`orig-hab-${idx}`}
                        type="button"
                        onClick={() => {
                          setExpressData((prev) => ({ ...prev, origen: dir }));
                          setExpressOrigenCoords(null);
                          setIsExpressOrigenSelected(true);
                          setExpressOrigenSuggestions([]);
                        }}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition-colors max-w-[180px] truncate"
                        title={dir}
                      >
                        📍 {dir}
                      </button>
                    ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1 flex items-center justify-between">
                  <span>🏁 Destino (Opcional o a convenir)</span>
                  {buscandoExpressDestino && (
                    <span className="flex items-center text-[11px] text-emerald-600 font-normal">
                      <Loader2 className="w-3 h-3 animate-spin mr-1" /> Buscando...
                    </span>
                  )}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={expressData.destino}
                    onFocus={() => {
                      setFocusedAddressField('ex-destino');
                      setHighlightedSuggestionIdx(-1);
                    }}
                    onBlur={() =>
                      setTimeout(() => setFocusedAddressField((prev) => (prev === 'ex-destino' ? null : prev)), 150)
                    }
                    onKeyDown={(e) =>
                      handleAddressKeyDown(
                        e,
                        focusedAddressField === 'ex-destino' && !isExpressDestinoSelected ? expressDestinoSuggestions : [],
                        (sug) =>
                          seleccionarSugerenciaDireccion(
                            sug,
                            'ex-destino',
                            expressData.destino,
                            (dir) => setExpressData((prev) => ({ ...prev, destino: dir })),
                            setExpressDestinoCoords,
                            setIsExpressDestinoSelected,
                            setExpressDestinoSuggestions
                          ),
                        () => {
                          setExpressDestinoSuggestions([]);
                          setFocusedAddressField(null);
                        }
                      )
                    }
                    onChange={(e) => {
                      setExpressData({ ...expressData, destino: e.target.value });
                      setExpressDestinoCoords(null);
                      setIsExpressDestinoSelected(false);
                      setFocusedAddressField('ex-destino');
                      setHighlightedSuggestionIdx(-1);
                    }}
                    placeholder="Ej: Hospital Municipal / Terminal"
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                  {focusedAddressField === 'ex-destino' && expressDestinoSuggestions.length > 0 && !isExpressDestinoSelected && (
                    <div className="absolute z-40 left-0 right-0 bg-white mt-1 border border-emerald-200 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-gray-100">
                      <div className="px-3 py-1.5 bg-emerald-50 flex items-center justify-between text-[10px] font-bold text-emerald-800 uppercase">
                        <span>Sugerencias (↑↓ Enter • Esc)</span>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setExpressDestinoSuggestions([]);
                            setFocusedAddressField(null);
                          }}
                          className="text-emerald-600 hover:text-emerald-900 px-1"
                          title="Cerrar sugerencias"
                        >
                          ✕
                        </button>
                      </div>
                      {expressDestinoSuggestions.slice(0, 4).map((sug, idx) => {
                        const clean = formatCleanAddress(sug, expressData.destino);
                        return (
                          <div
                            key={idx}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              seleccionarSugerenciaDireccion(
                                sug,
                                'ex-destino',
                                expressData.destino,
                                (dir) => setExpressData((prev) => ({ ...prev, destino: dir })),
                                setExpressDestinoCoords,
                                setIsExpressDestinoSelected,
                                setExpressDestinoSuggestions
                              );
                            }}
                            className={`p-2.5 cursor-pointer text-xs text-gray-800 transition-colors flex items-start space-x-2 ${
                              highlightedSuggestionIdx === idx ? 'bg-emerald-100/70' : 'hover:bg-emerald-50/70'
                            }`}
                          >
                            <span className="text-emerald-500 mt-0.5 shrink-0">🏁</span>
                            <div className="flex flex-col min-w-0">
                              <span className="font-semibold text-gray-900 leading-tight">{clean.mainText}</span>
                              {clean.secondaryText && (
                                <span className="text-[11px] text-gray-500 truncate">{clean.secondaryText}</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                {/* Accesos rápidos de Destino en 1 sola fila compacta */}
                <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setExpressData((prev) => ({
                        ...prev,
                        destino: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                      }));
                      setExpressDestinoCoords({ lat: -34.9011383, lon: -60.0137782 });
                      setIsExpressDestinoSelected(true);
                      setExpressDestinoSuggestions([]);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-colors"
                    title="Avenida Sarmiento 271, Chivilcoy"
                  >
                    🏢 Agencia
                  </button>
                  {Array.isArray(selectedPredictiveClient?.lugaresFrecuentes) &&
                    selectedPredictiveClient.lugaresFrecuentes.map((lug: any, idx: number) => (
                      <button
                        key={`dest-freq-${idx}`}
                        type="button"
                        onClick={() => {
                          setExpressData((prev) => ({ ...prev, destino: lug.direccion }));
                          if (lug.lat && lug.lon) {
                            setExpressDestinoCoords({ lat: Number(lug.lat), lon: Number(lug.lon) });
                          } else {
                            setExpressDestinoCoords(null);
                          }
                          setIsExpressDestinoSelected(true);
                          setExpressDestinoSuggestions([]);
                        }}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors max-w-[200px] truncate"
                        title={lug.direccion}
                      >
                        ⭐ {lug.alias}
                      </button>
                    ))}
                  {(!selectedPredictiveClient?.lugaresFrecuentes ||
                    selectedPredictiveClient.lugaresFrecuentes.length === 0) &&
                    Array.isArray(selectedPredictiveClient?.destinosHabituales) &&
                    selectedPredictiveClient.destinosHabituales.slice(0, 3).map((dir: string, idx: number) => (
                      <button
                        key={`dest-hab-${idx}`}
                        type="button"
                        onClick={() => {
                          setExpressData((prev) => ({ ...prev, destino: dir }));
                          setExpressDestinoCoords(null);
                          setIsExpressDestinoSelected(true);
                          setExpressDestinoSuggestions([]);
                        }}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors max-w-[180px] truncate"
                        title={dir}
                      >
                        🏁 {dir}
                      </button>
                    ))}
                </div>
              </div>

              {/* Convenio ART / Empresa Corporativa */}
              <div className="p-3 bg-amber-50/80 rounded-xl border border-amber-200">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-amber-900 uppercase">
                    🏢 Convenio ART / Empresa (Opcional)
                  </label>
                  {expressData.artEmpresaId && (
                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-full">
                      Tarifa ART activa
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={expressData.artEmpresaId}
                    onChange={(e) => {
                      const newArtId = e.target.value;
                      setExpressData((prev) => ({ ...prev, artEmpresaId: newArtId }));
                      if (expressData.origen && expressData.destino) {
                        setTimeout(() => ejecutarCalculoPrecioExpress(), 50);
                      }
                    }}
                    className="w-full px-3 py-2 border border-amber-300 rounded-xl text-xs bg-white text-gray-800 font-medium focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  >
                    <option value="">Particular / Tarifa Estándar</option>
                    {artList.map((art) => (
                      <option key={art.id} value={art.id}>
                        {art.nombre} (Tramo: ${art.precioTramo} - Km: ${art.valorKm})
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    placeholder="N° Siniestro / Bono ART"
                    value={expressData.numeroSiniestro}
                    onChange={(e) => setExpressData({ ...expressData, numeroSiniestro: e.target.value })}
                    className="w-full px-3 py-2 border border-amber-300 rounded-xl text-xs bg-white text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  />
                </div>

                {expressData.artEmpresaId && (
                  <div className="mt-2.5 pt-2.5 border-t border-amber-200/80 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setExpressData((prev) => ({ ...prev, esViajeLocal: true, cobrarDesdeBase: false }))}
                        className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all ${
                          expressData.esViajeLocal
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                            : 'bg-white text-slate-700 border-amber-200 hover:border-amber-400'
                        }`}
                      >
                        Viaje Local (Tarifa fija)
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpressData((prev) => ({ ...prev, esViajeLocal: false }))}
                        className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all ${
                          !expressData.esViajeLocal
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-white text-slate-700 border-amber-200 hover:border-amber-400'
                        }`}
                      >
                        Por Km (No local)
                      </button>
                    </div>

                    {!expressData.esViajeLocal && (
                      <label className="flex items-start gap-2 p-2 rounded-xl bg-white border border-amber-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={expressData.cobrarDesdeBase}
                          onChange={(e) => setExpressData((prev) => ({ ...prev, cobrarDesdeBase: e.target.checked }))}
                          className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="text-[11px] text-slate-700 leading-tight">
                          <strong className="text-slate-900">Cobrar desde la base hasta el destino</strong>
                          <span className="block text-[10px] text-slate-500">
                            Marcar cuando el móvil debe salir a buscar al pasajero a otra localidad.
                          </span>
                        </span>
                      </label>
                    )}
                  </div>
                )}
              </div>

              {/* Asignar Móvil Inmediato */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  🚖 Despachar al Móvil Directo (Opcional)
                </label>
                <select
                  value={expressData.choferId}
                  onChange={(e) => setExpressData({ ...expressData, choferId: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white"
                >
                  <option value="">Dejar en cola sin asignar (Automático)</option>
                  {choferesParaAsignar.map((c) => {
                    const op = opcionChofer(c);
                    return (
                      <option key={c.id} value={c.id} style={op.style}>
                        {op.prefijo}{c.nombre} {c.apellido} — {c.vehiculo?.patente || 'Auto'} ({op.estadoTexto})
                        {c.enParadaVirtual ? ' [En Base]' : ''}
                      </option>
                    );
                  })}
                </select>
                {renderLeyendaEstadosChofer()}
              </div>

              {/* Tarifa Estimada */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-gray-700 uppercase">
                    Tarifa Estimada ($)
                  </label>
                  <button
                    type="button"
                    onClick={ejecutarCalculoPrecioExpress}
                    disabled={calculandoPrecioExpress || !expressData.origen || !expressData.destino}
                    className="text-[10px] text-amber-700 hover:text-amber-900 font-bold underline cursor-pointer disabled:opacity-40"
                    title="Recalcular tarifa con el origen y destino actuales"
                  >
                    {calculandoPrecioExpress ? 'Calculando...' : '⚡ Recalcular'}
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  value={expressData.precio}
                  onChange={(e) => setExpressData({ ...expressData, precio: e.target.value })}
                  placeholder="Se calcula al ingresar origen y destino..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-bold text-emerald-700 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                />
                {calculandoPrecioExpress && (
                  <p className="text-[11px] text-blue-600 font-medium mt-1 flex items-center">
                    <Loader2 className="w-3 h-3 mr-1 animate-spin" /> Calculando tarifa...
                  </p>
                )}
                {!calculandoPrecioExpress && distanciaExpressEstimada !== null && (
                  <p className="text-[11px] text-emerald-700 font-semibold mt-1 flex items-center">
                    <span>🛣️ Distancia est.: {distanciaExpressEstimada} km</span>
                  </p>
                )}
              </div>

              {/* Botones */}
              <div className="flex justify-end space-x-2.5 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsExpressModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 rounded-xl text-gray-700 text-xs font-semibold hover:bg-gray-50"
                >
                  Cancelar (Esc)
                </button>
                <button
                  type="submit"
                  disabled={creandoViajeExpress}
                  className="flex-1 bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-600 hover:to-orange-700 text-white font-bold py-2.5 px-4 rounded-xl text-sm shadow-md transition-all flex items-center justify-center space-x-2 cursor-pointer"
                >
                  {creandoViajeExpress ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Despachando...</span>
                    </>
                  ) : (
                    <>
                      <Zap className="h-4 w-4 fill-current text-yellow-200" />
                      <span>⚡ Despachar Viaje Ya (Enter)</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 5: 🔄 Reasignación Rápida de Móvil en Caliente */}
      {isReassignModalOpen && viajeAReasignar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-gray-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-amber-600 to-orange-600 p-5 text-white flex justify-between items-center">
              <div>
                <h3 className="text-lg font-bold flex items-center space-x-2">
                  <ArrowLeftRight className="h-5 w-5" />
                  <span>Reasignar Móvil en Caliente</span>
                </h3>
                <p className="text-xs text-amber-100 mt-0.5">
                  Transferir viaje a otro chofer sin cancelar el pedido
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsReassignModalOpen(false);
                  setViajeAReasignar(null);
                }}
                className="p-1 rounded-full hover:bg-white/20 text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Resumen del Viaje */}
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="font-bold text-gray-700">Pasajero:</span>
                  <span className="font-semibold text-gray-900">{viajeAReasignar.cliente}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold text-gray-700">Origen:</span>
                  <span className="text-gray-900 truncate max-w-[200px]">{viajeAReasignar.origen}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold text-gray-700">Móvil Actual:</span>
                  <span className="text-red-700 font-bold">{viajeAReasignar.chofer} ({viajeAReasignar.vehiculo})</span>
                </div>
              </div>

              {/* Selector de Nuevo Chofer */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Nuevo Chofer de Reemplazo *
                </label>
                <select
                  value={nuevoChoferIdReasignar}
                  onChange={(e) => setNuevoChoferIdReasignar(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white"
                >
                  <option value="">Seleccione el chofer que toma el viaje...</option>
                  {choferesParaAsignar
                    .filter((c) => c.id !== viajeAReasignar.rawViaje?.choferId)
                    .map((c) => {
                      const op = opcionChofer(c);
                      return (
                        <option key={c.id} value={c.id} style={op.style}>
                          {op.prefijo}{c.nombre} {c.apellido} — {c.vehiculo?.patente || 'Auto'} ({op.estadoTexto})
                          {c.enParadaVirtual ? ' [En Base]' : ''}
                        </option>
                      );
                    })}
                </select>
                {renderLeyendaEstadosChofer()}
              </div>

              {/* Motivo de la Reasignación */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Motivo de la Transferencia
                </label>
                <div className="space-y-1.5">
                  {[
                    'Desperfecto mecánico / Pinchadura',
                    'Demora excesiva / Tránsito trabado',
                    'Chofer no responde la radio/app',
                    'Cambio de turno / Relevo',
                    'Otro'
                  ].map((mot) => (
                    <label key={mot} className="flex items-center space-x-2 text-xs text-gray-700 cursor-pointer">
                      <input
                        type="radio"
                        name="motivoReasignar"
                        value={mot}
                        checked={motivoReasignar === mot}
                        onChange={(e) => setMotivoReasignar(e.target.value)}
                        className="text-orange-600 focus:ring-orange-500"
                      />
                      <span>{mot}</span>
                    </label>
                  ))}
                </div>

                {motivoReasignar === 'Otro' && (
                  <input
                    type="text"
                    value={otroMotivoReasignar}
                    onChange={(e) => setOtroMotivoReasignar(e.target.value)}
                    placeholder="Especifique el motivo..."
                    className="w-full mt-2 px-3 py-1.5 border border-gray-300 rounded-lg text-xs"
                  />
                )}
              </div>

              {/* Botones */}
              <div className="flex justify-end space-x-2.5 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsReassignModalOpen(false);
                    setViajeAReasignar(null);
                  }}
                  className="px-4 py-2 border border-gray-300 rounded-xl text-gray-700 text-xs font-semibold hover:bg-gray-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmarReasignar}
                  disabled={reasignandoEnCaliente || !nuevoChoferIdReasignar}
                  className="flex-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold py-2 px-4 rounded-xl text-xs shadow transition-all flex items-center justify-center space-x-1.5 cursor-pointer"
                >
                  {reasignandoEnCaliente ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Transfiriendo viaje...</span>
                    </>
                  ) : (
                    <>
                      <ArrowLeftRight className="h-4 w-4" />
                      <span>Confirmar Transferencia Inmediata</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Asignación Manual */}
      {isAssignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-gray-100 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-red-600 to-rose-600 p-6 text-white flex justify-between items-center">
              <div>
                <h3 className="text-xl font-bold flex items-center space-x-2">
                  <Car className="h-6 w-6" />
                  <span>Asignar Móvil y Chofer</span>
                </h3>
                <p className="text-xs text-red-100 mt-1">
                  Despachar auto para viaje pendiente
                </p>
              </div>
              <button 
                type="button"
                onClick={() => setIsAssignModalOpen(false)}
                className="p-1 rounded-full hover:bg-white hover:bg-opacity-20 transition-colors text-white"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <form onSubmit={handleAsignarViaje} className="p-6 space-y-4">
              {selectedViajeObj && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold text-gray-600">Cliente:</span>
                    <span className="font-bold text-gray-900">{selectedViajeObj.cliente}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-semibold text-gray-600">Origen:</span>
                    <span className="text-gray-900 truncate max-w-[220px]">{selectedViajeObj.origen}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-semibold text-gray-600">Destino:</span>
                    <span className="text-gray-900 truncate max-w-[220px]">{selectedViajeObj.destino}</span>
                  </div>
                  {selectedViajeObj.preferenciaSexoChofer && selectedViajeObj.preferenciaSexoChofer !== 'INDISTINTO' && (
                    <div className="pt-1.5 mt-1 border-t border-red-200 flex items-center justify-between">
                      <span className="font-semibold text-gray-600">Preferencia de Chofer:</span>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        selectedViajeObj.preferenciaSexoChofer === 'FEMENINO'
                          ? 'bg-pink-100 text-pink-800 border border-pink-300'
                          : 'bg-sky-100 text-sky-800 border border-sky-300'
                      }`}>
                        {selectedViajeObj.preferenciaSexoChofer === 'FEMENINO' ? '♀ Solo chofer mujer' : '♂ Solo chofer hombre'}
                      </span>
                    </div>
                  )}
                  {((selectedViajeObj.tipoServicio && selectedViajeObj.tipoServicio !== 'VIAJE') || (selectedViajeObj.cantidadPasajeros && selectedViajeObj.cantidadPasajeros > 1) || selectedViajeObj.conMascota || selectedViajeObj.conSillaRuedas || selectedViajeObj.conBaul) && (
                    <div className="pt-1.5 mt-1 border-t border-red-200 flex flex-wrap gap-1.5">
                      {selectedViajeObj.tipoServicio === 'ENVIO' && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-100 text-orange-900 border border-orange-300">
                          📦 Envío{selectedViajeObj.detalleEncargo ? `: ${selectedViajeObj.detalleEncargo}` : ''}
                        </span>
                      )}
                      {selectedViajeObj.tipoServicio === 'MANDADO' && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-fuchsia-100 text-fuchsia-900 border border-fuchsia-300">
                          🛍️ Mandado{selectedViajeObj.detalleEncargo ? `: ${selectedViajeObj.detalleEncargo}` : ''}
                        </span>
                      )}
                      {selectedViajeObj.cantidadPasajeros && selectedViajeObj.cantidadPasajeros > 1 && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800 border border-blue-300">
                          👥 {selectedViajeObj.cantidadPasajeros} pasajeros
                          {(selectedViajeObj.cantidadVehiculos || 1) > 1
                            ? ` • Auto ${selectedViajeObj.vehiculoNumero || 1} de ${selectedViajeObj.cantidadVehiculos}`
                            : ''}
                        </span>
                      )}
                      {selectedViajeObj.conMascota && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                          🐾 Viaja con mascota
                        </span>
                      )}
                      {selectedViajeObj.conSillaRuedas && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-300">
                          ♿ Viaja con silla de ruedas
                        </span>
                      )}
                      {selectedViajeObj.conBaul && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-800 border border-sky-300">
                          🧳 Solicita con baúl
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Chofer Asignado *
                </label>
                <select
                  required
                  value={selectedChoferId}
                  onChange={(e) => handleChoferSelectChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-red-500 focus:border-transparent outline-none bg-white"
                >
                  <option value="">Seleccione un chofer disponible...</option>
                  {choferesParaAsignar.map((c: any) => (
                    <option key={c.id} value={c.id} style={opcionChofer(c).style}>
                      {opcionChofer(c).prefijo}{c.sexo === 'FEMENINO' ? '♀ ' : '♂ '}{c.nombre} {c.apellido} — {c.vehiculo?.patente || 'Auto propio'} ({opcionChofer(c).estadoTexto})
                      {c.aceptaMascotas ? ' [🐾]' : ''}
                      {c.aceptaSillaRuedas === false ? ' [Sin ♿]' : ''}
                      {c.aceptaBaul === false ? ' [Sin 🧳]' : ''}
                      {c.enParadaVirtual ? ' [En Base]' : ''}
                      {c.proximoViajeArt ? ` [⚠️ ART Salida: ${c.proximoViajeArt.horaSalidaChofer}hs - NO DISPONIBLE]` : ''}
                    </option>
                  ))}
                </select>
                {renderLeyendaEstadosChofer()}
                {(() => {
                  const choferSeleccionado = choferesParaAsignar.find((c: any) => c.id === selectedChoferId);
                  const prefSexo = selectedViajeObj?.preferenciaSexoChofer;
                  const mismatchSexo =
                    choferSeleccionado &&
                    prefSexo &&
                    prefSexo !== 'INDISTINTO' &&
                    (choferSeleccionado.sexo || 'MASCULINO') !== prefSexo;
                  const mismatchMascota =
                    choferSeleccionado && selectedViajeObj?.conMascota && !choferSeleccionado.aceptaMascotas;
                  const mismatchSilla =
                    choferSeleccionado && selectedViajeObj?.conSillaRuedas && choferSeleccionado.aceptaSillaRuedas === false;
                  const mismatchBaul =
                    choferSeleccionado && selectedViajeObj?.conBaul && choferSeleccionado.aceptaBaul === false;
                  return (
                    <>
                      {mismatchSexo && (
                        <div className="p-3 bg-pink-50 border border-pink-300 rounded-xl text-pink-900 text-xs space-y-1 mt-2">
                          <div className="font-bold flex items-center gap-1.5 text-pink-950">
                            <span>⚠️</span> PREFERENCIA DE CHOFER NO COINCIDE
                          </div>
                          <div>
                            El pasajero solicitó chofer{' '}
                            <strong>{prefSexo === 'FEMENINO' ? 'mujer (Femenino)' : 'hombre (Masculino)'}</strong>, pero el chofer elegido está registrado como{' '}
                            <strong>{choferSeleccionado.sexo === 'FEMENINO' ? 'Femenino' : 'Masculino'}</strong>. Confirmá con el pasajero antes de asignar.
                          </div>
                        </div>
                      )}
                      {mismatchMascota && (
                        <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs space-y-1 mt-2">
                          <div className="font-bold flex items-center gap-1.5 text-amber-950">
                            <span>🐾</span> ATENCIÓN: PASAJERO CON MASCOTA
                          </div>
                          <div>
                            Este chofer <strong>no tiene habilitado aceptar mascotas</strong>. Consultá con el chofer antes de asignar.
                          </div>
                        </div>
                      )}
                      {mismatchSilla && (
                        <div className="p-3 bg-indigo-50 border border-indigo-300 rounded-xl text-indigo-900 text-xs space-y-1 mt-2">
                          <div className="font-bold flex items-center gap-1.5 text-indigo-950">
                            <span>♿</span> ATENCIÓN: PASAJERO CON SILLA DE RUEDAS
                          </div>
                          <div>
                            Este chofer <strong>no tiene habilitado traslado con silla de ruedas</strong>. Verificá si dispone de espacio antes de asignar.
                          </div>
                        </div>
                      )}
                      {mismatchBaul && (
                        <div className="p-3 bg-sky-50 border border-sky-300 rounded-xl text-sky-900 text-xs space-y-1 mt-2">
                          <div className="font-bold flex items-center gap-1.5 text-sky-950">
                            <span>🧳</span> ATENCIÓN: PASAJERO SOLICITA CON BAÚL
                          </div>
                          <div>
                            Este chofer <strong>no tiene habilitado baúl disponible</strong>. Verificá si dispone de espacio antes de asignar.
                          </div>
                        </div>
                      )}
                      {choferSeleccionado?.proximoViajeArt && (
                        <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs space-y-1 mt-2">
                          <div className="font-bold flex items-center gap-1.5 text-amber-950">
                            <span>⚠️</span> ATENCIÓN COORDINADOR: MÓVIL COMPROMETIDO POR ART
                          </div>
                          <div>
                            Este chofer tiene asignado un viaje de <strong>{choferSeleccionado.proximoViajeArt.artNombre}</strong>.
                          </div>
                          <div className="font-semibold text-amber-900">
                            🚗 Salida del Chofer: <strong>{choferSeleccionado.proximoViajeArt.horaSalidaChofer} hs</strong> | 🏥 Turno: <strong>{choferSeleccionado.proximoViajeArt.horaTurno} hs</strong>
                          </div>
                          <p className="text-[11px] text-red-600 font-bold">
                            Asegúrese de no asignar viajes que impidan al chofer salir puntual a las {choferSeleccionado.proximoViajeArt.horaSalidaChofer} hs.
                          </p>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Vehículo
                </label>
                <select
                  value={selectedVehiculoId}
                  onChange={(e) => setSelectedVehiculoId(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-red-500 focus:border-transparent outline-none bg-white"
                >
                  <option value="">Vehículo por defecto del chofer</option>
                  {todosLosVehiculos.map((v: any) => (
                    <option key={v.id} value={v.id}>
                      {v.patente} — {v.marca} {v.modelo}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end space-x-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsAssignModalOpen(false)}
                  className="px-4 py-2.5 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-50 font-medium text-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={asignandoViaje || !selectedChoferId}
                  className="flex-1 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white py-2.5 px-4 rounded-xl font-bold text-sm shadow transition-colors flex items-center justify-center space-x-2"
                >
                  {asignandoViaje ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Asignando...</span>
                    </>
                  ) : (
                    <>
                      <Car className="h-4 w-4" />
                      <span>Confirmar Despacho</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Despacho Óptimo por Lotes (Batch Matching) */}
      {isBatchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl border border-gray-100 overflow-hidden my-8 animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 p-6 text-white flex justify-between items-center">
              <div>
                <h3 className="text-xl font-bold flex items-center space-x-2">
                  <Zap className="h-6 w-6 fill-current text-amber-200" />
                  <span>Despacho Óptimo por Lotes</span>
                </h3>
                <p className="text-xs text-amber-100 mt-1">
                  Algoritmo Global de Asignación Bipartita (Kuhn-Munkres / Uber-style)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsBatchModalOpen(false)}
                className="p-1 rounded-full hover:bg-white/20 text-white transition-colors"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              {isLoadingBatch ? (
                <div className="py-12 text-center text-gray-500 space-y-3">
                  <Loader2 className="h-10 w-10 text-orange-500 animate-spin mx-auto" />
                  <p className="font-semibold text-gray-800 text-base">Optimizando matriz de emparejamiento...</p>
                  <p className="text-xs text-gray-400">
                    Calculando distancias geodésicas, paradas FIFO y equidad de ingresos.
                  </p>
                </div>
              ) : !batchResult || !batchResult.matches || batchResult.matches.length === 0 ? (
                <div className="py-10 text-center text-gray-500">
                  <AlertCircle className="h-10 w-10 text-amber-500 mx-auto mb-2" />
                  <p className="font-bold text-gray-800 text-base">No hay asignaciones automáticas disponibles</p>
                  <p className="text-xs text-gray-500 mt-1">
                    {batchResult?.message || 'Asegúrese de tener viajes pendientes y choferes conectados.'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-center">
                      <span className="text-xs text-amber-800 font-semibold block">Emparejamientos</span>
                      <span className="text-2xl font-black text-amber-600">{batchResult.matches.length}</span>
                    </div>
                    <div className="p-3 bg-blue-50 rounded-xl border border-blue-200 text-center">
                      <span className="text-xs text-blue-800 font-semibold block">Viajes en Cola</span>
                      <span className="text-2xl font-black text-blue-600">{batchResult.totalViajes}</span>
                    </div>
                    <div className="p-3 bg-green-50 rounded-xl border border-green-200 text-center">
                      <span className="text-xs text-green-800 font-semibold block">Choferes Libres</span>
                      <span className="text-2xl font-black text-green-600">{batchResult.totalChoferes}</span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                      Asignaciones Optimizadas Sugeridas
                    </h4>
                    {batchResult.matches.map((m: any, idx: number) => (
                      <div key={idx} className="p-3.5 bg-gray-50 rounded-xl border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <div className="space-y-1">
                          <p className="font-bold text-gray-900 text-sm">
                            {m.viaje.clienteNombre || 'Pasajero'}
                          </p>
                          <p className="text-gray-600">
                            <strong>Origen:</strong> {m.viaje.origen}
                          </p>
                          <p className="text-gray-600">
                            <strong>Destino:</strong> {m.viaje.destino}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="font-bold text-orange-700 text-sm block">
                            🚖 {m.chofer.nombre} {m.chofer.apellido}
                          </span>
                          <span className="text-gray-500 text-[11px] block">
                            {m.chofer.vehiculo ? `${m.chofer.vehiculo.marca} (${m.chofer.vehiculo.patente})` : 'Auto Propio'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div className="flex justify-end space-x-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsBatchModalOpen(false)}
                  className="px-4 py-2.5 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-50 font-medium text-sm transition-colors"
                >
                  Cerrar
                </button>
                {batchResult && batchResult.matches?.length > 0 && (
                  <button
                    type="button"
                    onClick={aplicarLoteOptimo}
                    disabled={isApplyingBatch}
                    className="flex-1 bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-600 hover:to-orange-700 text-white py-2.5 px-5 rounded-xl font-bold transition-all flex items-center justify-center space-x-2 disabled:opacity-50 text-sm shadow-lg hover:shadow-orange-200 cursor-pointer"
                  >
                    {isApplyingBatch ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Despachando flota...</span>
                      </>
                    ) : (
                      <>
                        <Zap className="h-4 w-4 fill-current" />
                        <span>Confirmar y Despachar Lote ({batchResult.matches.length} Viajes)</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 6: Detalle Completo de Viaje del Historial */}
      {isDetailModalOpen && selectedHistorialViaje && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl border border-gray-100 overflow-hidden my-8 animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-blue-600 to-indigo-700 p-5 text-white flex justify-between items-center">
              <div>
                <h3 className="text-lg font-bold flex items-center space-x-2">
                  <FileText className="h-5 w-5" />
                  <span>Auditoría de Viaje #{selectedHistorialViaje.id.slice(-6)}</span>
                </h3>
                <p className="text-xs text-blue-100 mt-0.5">
                  {selectedHistorialViaje.fecha} a las {selectedHistorialViaje.hora}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsDetailModalOpen(false);
                  setSelectedHistorialViaje(null);
                }}
                className="p-1 rounded-full hover:bg-white/20 text-white transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-gray-500 uppercase font-bold text-[10px] block mb-1">Cliente / Pasajero</span>
                  <p className="font-bold text-gray-900 text-sm">{selectedHistorialViaje.cliente}</p>
                  <p className="text-gray-600 font-mono mt-0.5">{selectedHistorialViaje.telefono}</p>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-gray-500 uppercase font-bold text-[10px] block mb-1">Móvil Interviniente</span>
                  <p className="font-bold text-gray-900 text-sm">{selectedHistorialViaje.chofer}</p>
                  <p className="text-gray-600 mt-0.5">{selectedHistorialViaje.vehiculo}</p>
                </div>
              </div>

              <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-200 space-y-2">
                <div>
                  <span className="text-gray-500 font-bold uppercase text-[10px] block">Origen de recogida</span>
                  <p className="text-gray-900 font-medium text-xs mt-0.5">{selectedHistorialViaje.origen}</p>
                </div>
                <div className="pt-2 border-t border-gray-200">
                  <span className="text-gray-500 font-bold uppercase text-[10px] block">Destino</span>
                  <p className="text-gray-900 font-medium text-xs mt-0.5">{selectedHistorialViaje.destino}</p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 bg-emerald-50 rounded-xl border border-emerald-200">
                  <span className="text-[10px] uppercase font-bold text-emerald-800 block">Tarifa</span>
                  <span className="text-base font-black text-emerald-700">${Number(selectedHistorialViaje.precio || 0).toLocaleString()}</span>
                </div>
                <div className="p-2.5 bg-blue-50 rounded-xl border border-blue-200">
                  <span className="text-[10px] uppercase font-bold text-blue-800 block">Medio de Pago</span>
                  <span className="text-xs font-bold text-blue-900 block mt-1">{selectedHistorialViaje.metodoPago || 'EFECTIVO'}</span>
                </div>
                <div className="p-2.5 bg-purple-50 rounded-xl border border-purple-200">
                  <span className="text-[10px] uppercase font-bold text-purple-800 block">Estado</span>
                  <span className="text-xs font-bold text-purple-900 block mt-1">{selectedHistorialViaje.estado}</span>
                </div>
              </div>

              {selectedHistorialViaje.motivoCancelacion && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-900 space-y-1">
                  <span className="font-bold text-[10px] uppercase block">Detalles de Cancelación:</span>
                  <p><strong>Cancelado por:</strong> {selectedHistorialViaje.canceladoPor || 'Central'}</p>
                  <p><strong>Motivo:</strong> {selectedHistorialViaje.motivoCancelacion}</p>
                  {selectedHistorialViaje.costoCancelacion > 0 && (
                    <p className="font-bold text-rose-700">Cobro de viaje mínimo: ${selectedHistorialViaje.costoCancelacion}</p>
                  )}
                </div>
              )}

              {/* Línea de Tiempo y Duraciones por Etapa */}
              {(() => {
                const raw = selectedHistorialViaje.rawViaje || selectedHistorialViaje;
                const pedidoStr = raw.createdAt || selectedHistorialViaje.createdAt || raw.fecha || selectedHistorialViaje.rawFecha;
                const aceptadoStr = raw.aceptadoEn || selectedHistorialViaje.aceptadoEn;
                const enCaminoStr = raw.enCaminoEn || selectedHistorialViaje.enCaminoEn;
                const enCursoStr = raw.enCursoEn || selectedHistorialViaje.enCursoEn;
                const finStr = raw.finalizadoEn || selectedHistorialViaje.finalizadoEn || raw.canceladoEn || selectedHistorialViaje.canceladoEn;

                const pedidoT = pedidoStr ? new Date(pedidoStr).getTime() : null;
                const aceptadoT = aceptadoStr ? new Date(aceptadoStr).getTime() : null;
                const enCaminoT = enCaminoStr ? new Date(enCaminoStr).getTime() : null;
                const enCursoT = enCursoStr ? new Date(enCursoStr).getTime() : null;
                const finT = finStr ? new Date(finStr).getTime() : null;

                const fmtHora = (t: number | null) =>
                  t
                    ? new Date(t).toLocaleTimeString('es-AR', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })
                    : null;

                const esActivo = ['PENDIENTE', 'ACEPTADO', 'EN_CAMINO', 'EN_CURSO'].includes(
                  selectedHistorialViaje.estadoRaw || raw.estado
                );
                const finEfectivo = finT ?? (esActivo ? ahoraMs : null);
                const duracionTotal = pedidoT && finEfectivo ? formatearDuracionMs(finEfectivo - pedidoT) : null;

                const etapas = [
                  {
                    titulo: '1. Pedido por el cliente',
                    hora: fmtHora(pedidoT),
                    duracion: null as string | null,
                    activo: Boolean(pedidoT),
                  },
                  {
                    titulo: '2. Aceptado por el chofer',
                    hora: fmtHora(aceptadoT),
                    duracion:
                      pedidoT && aceptadoT
                        ? `Demoró ${formatearDuracionMs(aceptadoT - pedidoT)} en aceptar`
                        : !aceptadoT && esActivo
                          ? `Esperando (${pedidoT ? formatearDuracionMs(ahoraMs - pedidoT) : ''})`
                          : null,
                    activo: Boolean(aceptadoT),
                  },
                  {
                    titulo: '3. Chofer en camino al origen',
                    hora: fmtHora(enCaminoT),
                    duracion:
                      aceptadoT && enCaminoT
                        ? `${formatearDuracionMs(enCaminoT - aceptadoT)} desde aceptación`
                        : null,
                    activo: Boolean(enCaminoT),
                  },
                  {
                    titulo: '4. Iniciado con pasajero (En viaje)',
                    hora: fmtHora(enCursoT),
                    duracion:
                      enCursoT && (enCaminoT || aceptadoT || pedidoT)
                        ? `${formatearDuracionMs(enCursoT - (enCaminoT || aceptadoT || pedidoT)!)} hasta abordar`
                        : !enCursoT && (enCaminoT || aceptadoT) && esActivo
                          ? `Yendo / esperando (${formatearDuracionMs(ahoraMs - (enCaminoT || aceptadoT)! )})`
                          : null,
                    activo: Boolean(enCursoT),
                  },
                  {
                    titulo: selectedHistorialViaje.estadoRaw === 'CANCELADO' ? '5. Anulado / Cancelado' : '5. Finalizado',
                    hora: fmtHora(finT),
                    duracion:
                      finT && enCursoT
                        ? `Traslado con pasajero: ${formatearDuracionMs(finT - enCursoT)}`
                        : !finT && enCursoT && esActivo
                          ? `Viajando (${formatearDuracionMs(ahoraMs - enCursoT)})`
                          : null,
                    activo: Boolean(finT),
                  },
                ];

                return (
                  <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-700 font-bold uppercase text-[10px] flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-blue-600" />
                        Tiempos y Duración del Viaje
                      </span>
                      {duracionTotal && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold text-[11px]">
                          {esActivo ? `Transcurrido: ${duracionTotal}` : `Total: ${duracionTotal}`}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {etapas.map((et) => (
                        <div
                          key={et.titulo}
                          className="flex items-center justify-between gap-2 py-1 border-b border-slate-200/70 last:border-b-0"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                et.activo ? 'bg-emerald-500' : 'bg-slate-300'
                              }`}
                            />
                            <div className="min-w-0">
                              <p className={`font-semibold text-xs ${et.activo ? 'text-slate-900' : 'text-slate-400'}`}>
                                {et.titulo}
                              </p>
                              {et.duracion && (
                                <p className="text-[10px] font-medium text-blue-700">{et.duracion}</p>
                              )}
                            </div>
                          </div>
                          <span className="font-mono text-[11px] font-semibold text-slate-600 shrink-0">
                            {et.hora || '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Historial de Ofertas enviadas a Choferes (Auditoría de Despacho) */}
              {(() => {
                let ofertas: any[] = [];
                try {
                  const rawOfertas = selectedHistorialViaje.rawViaje?.historialOfertas || selectedHistorialViaje.historialOfertas;
                  if (rawOfertas) {
                    const parsed = typeof rawOfertas === 'string' ? JSON.parse(rawOfertas) : rawOfertas;
                    if (Array.isArray(parsed)) ofertas = parsed;
                  }
                } catch {}

                if (ofertas.length === 0) return null;

                return (
                  <div className="p-3.5 bg-amber-50/60 rounded-xl border border-amber-200 space-y-2">
                    <span className="text-amber-900 font-bold uppercase text-[10px] flex items-center gap-1.5">
                      <Zap className="h-3.5 w-3.5 text-amber-600" />
                      Ofertas de Despacho a Choferes ({ofertas.length})
                    </span>
                    <div className="space-y-1.5">
                      {ofertas.map((of: any, idx: number) => {
                        const horaOf = of.ofrecidoEn
                          ? new Date(of.ofrecidoEn).toLocaleTimeString('es-AR', {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })
                          : '';
                        const horaResp = of.respondidoEn
                          ? new Date(of.respondidoEn).toLocaleTimeString('es-AR', {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })
                          : '';
                        const badgeClass =
                          of.resultado === 'ACEPTADO'
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                            : of.resultado === 'RECHAZADO'
                              ? 'bg-rose-100 text-rose-800 border-rose-200'
                              : of.resultado === 'EXPIRADO'
                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                : 'bg-blue-100 text-blue-800 border-blue-200';
                        const badgeLabel =
                          of.resultado === 'ACEPTADO'
                            ? '✓ Aceptado'
                            : of.resultado === 'RECHAZADO'
                              ? '✕ Lo rechazó'
                              : of.resultado === 'EXPIRADO'
                                ? '⏱ No llegó a aceptar (20s)'
                                : '⏳ Esperando respuesta';

                        return (
                          <div
                            key={`${of.choferId}-${idx}`}
                            className="flex items-center justify-between gap-2 bg-white px-2.5 py-2 rounded-lg border border-amber-200/70"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-gray-900 text-xs truncate">
                                {of.choferNombre || 'Chofer'}
                                {of.numeroChofer ? ` (#${of.numeroChofer})` : ''}
                              </p>
                              <p className="text-[10px] text-gray-500">
                                Enviado: {horaOf}
                                {horaResp ? ` · Respuesta: ${horaResp}` : ''}
                                {of.motivoOferta ? ` · ${of.motivoOferta}` : ''}
                              </p>
                              {of.motivo && (
                                <p className="text-[10px] text-rose-700 italic mt-0.5">&quot;{of.motivo}&quot;</p>
                              )}
                            </div>
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${badgeClass}`}>
                              {badgeLabel}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Registro de Auditoría del Chat entre Cliente y Chofer */}
              {(() => {
                let chatMsgs: any[] = [];
                try {
                  const rawChat = selectedHistorialViaje.rawViaje?.mensajesChat || selectedHistorialViaje.mensajesChat;
                  if (rawChat) {
                    chatMsgs = typeof rawChat === 'string' ? JSON.parse(rawChat) : rawChat;
                  }
                } catch {}
                if (!Array.isArray(chatMsgs) || chatMsgs.length === 0) return null;
                return (
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                      <span className="font-bold text-[10px] uppercase text-slate-700">
                        Registro de Chat Previo al Viaje ({chatMsgs.length} mensajes)
                      </span>
                      <span className="text-[10px] text-slate-500">Respaldo de auditoría</span>
                    </div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      {chatMsgs.map((m: any, idx: number) => (
                        <div
                          key={m.id || idx}
                          className={`p-2 rounded-lg text-xs border ${
                            m.remitente === 'CHOFER'
                              ? 'bg-blue-50 border-blue-200 text-blue-950'
                              : 'bg-white border-gray-200 text-gray-800'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] text-gray-500 mb-0.5">
                            <span className="font-bold uppercase">
                              {m.remitente === 'CHOFER' ? '🚕 Chofer' : '👤 Pasajero'} ({m.remitenteNombre || m.remitente})
                            </span>
                            {m.timestamp && (
                              <span>
                                {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            )}
                          </div>
                          <p className="font-medium">{m.texto}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="p-4 bg-gray-50 border-t flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => {
                  setIsDetailModalOpen(false);
                  setSelectedHistorialViaje(null);
                }}
                className="px-4 py-2 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-100 font-semibold text-xs"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsDetailModalOpen(false);
                  handleRepetirViaje(selectedHistorialViaje);
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold text-xs flex items-center space-x-1.5 shadow-sm"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Re-solicitar Viaje</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Control Operativo: Estado de Atención de la Central (Tormentas / Calles Intransitables / Pausa) */}
      {isEstadoCentralModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div
              className={`p-5 text-white flex items-center justify-between ${
                agenciaAbierta
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-700'
                  : 'bg-gradient-to-r from-rose-600 to-red-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-white/15 rounded-2xl">
                  {agenciaAbierta ? <CheckCircle2 className="h-6 w-6" /> : <CloudRain className="h-6 w-6" />}
                </div>
                <div>
                  <h3 className="text-lg font-black">Estado de Atención de la Central</h3>
                  <p className="text-xs text-white/85">
                    {agenciaAbierta
                      ? 'Actualmente ABIERTA • Recibiendo viajes en App y Bot de WhatsApp'
                      : 'Actualmente EN PAUSA / CERRADA • Nuevos pedidos detenidos'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEstadoCentralModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              {/* Selector principal Abierta / Cerrada */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={isGuardandoEstadoCentral || agenciaAbierta}
                  onClick={() => handleCambiarEstadoCentral(true)}
                  className={`py-3 px-4 rounded-2xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                    agenciaAbierta
                      ? 'bg-emerald-600 text-white border-emerald-700 shadow-md'
                      : 'bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border-slate-200'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Central Abierta</span>
                </button>

                <button
                  type="button"
                  disabled={isGuardandoEstadoCentral || !agenciaAbierta}
                  onClick={() => handleCambiarEstadoCentral(false)}
                  className={`py-3 px-4 rounded-2xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                    !agenciaAbierta
                      ? 'bg-rose-600 text-white border-rose-700 shadow-md'
                      : 'bg-slate-50 hover:bg-rose-50 text-slate-700 hover:text-rose-800 border-slate-200'
                  }`}
                >
                  <Power className="w-4 h-4" />
                  <span>Pausar / Cerrar Central</span>
                </button>
              </div>

              {/* Acción rápida de 1 clic para emergencia climática en madrugada */}
              {agenciaAbierta && (
                <div className="p-3.5 rounded-2xl bg-sky-50 border border-sky-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <CloudRain className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-extrabold text-sky-950">
                        ⛈️ ¿Tormenta fuerte o calles anegadas?
                      </p>
                      <p className="text-[11px] text-sky-800 leading-snug">
                        Pausá la recepción automática en 1 clic con el aviso climático listo para WhatsApp y la App.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isGuardandoEstadoCentral}
                    onClick={() => {
                      const msgTormenta =
                        '⛈️ Por tormenta fuerte y calles temporalmente intransitables, el servicio se encuentra momentáneamente pausado por seguridad. Retomaremos apenas mejoren las condiciones.';
                      handleCambiarEstadoCentral(false, msgTormenta);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs shrink-0 shadow-sm transition-all cursor-pointer disabled:opacity-60"
                  >
                    Pausar por Tormenta
                  </button>
                </div>
              )}

              {/* Editor de mensaje de aviso */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-blue-600" />
                    <span>Mensaje para los pasajeros (Bot de WhatsApp y App):</span>
                  </label>
                </div>

                <textarea
                  rows={3}
                  value={mensajeCierre}
                  onChange={(e) => setMensajeCierre(e.target.value)}
                  placeholder="Ej: Por tormenta fuerte y calles anegadas, el servicio se encuentra temporalmente pausado..."
                  className="w-full text-xs p-3 rounded-xl border border-slate-300 bg-white font-medium text-slate-800 placeholder-slate-400 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 leading-relaxed"
                />

                <div className="space-y-1.5 pt-1">
                  <span className="text-[11px] font-bold text-slate-500 block">
                    Plantillas rápidas para cargar en el mensaje:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setMensajeCierre(
                          '⛈️ Por tormenta fuerte y calles temporalmente intransitables, el servicio se encuentra momentáneamente pausado por seguridad. Retomaremos apenas mejoren las condiciones.'
                        )
                      }
                      className="px-2.5 py-1 text-[11px] font-semibold bg-sky-50 hover:bg-sky-100 text-sky-800 rounded-lg border border-sky-200 transition-colors cursor-pointer"
                    >
                      ⛈️ Tormenta / Calles Intransitables
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setMensajeCierre(
                          '🌧️ Por razones climáticas adversas y anegamiento de calles, el servicio se encuentra momentáneamente pausado. Retomamos a la brevedad.'
                        )
                      }
                      className="px-2.5 py-1 text-[11px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-800 rounded-lg border border-blue-200 transition-colors cursor-pointer"
                    >
                      🌧️ Lluvia / Anegamiento
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setMensajeCierre(
                          '🛑 En este momento todos nuestros móviles se encuentran afectados a servicios previos. Retomamos la toma de pedidos en breves minutos.'
                        )
                      }
                      className="px-2.5 py-1 text-[11px] font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg border border-amber-200 transition-colors cursor-pointer"
                    >
                      🚕 Alta Demanda / Pausa Breve
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setMensajeCierre('La agencia se encuentra momentáneamente cerrada. Disculpe las molestias.')
                      }
                      className="px-2.5 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg border border-slate-300 transition-colors cursor-pointer"
                    >
                      🛑 Cierre General
                    </button>
                  </div>
                </div>
              </div>

              {/* Sincronización y guardado */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-600">
                  <input
                    type="checkbox"
                    checked={cierreAutomaticoFiestas}
                    onChange={(e) => setCierreAutomaticoFiestas(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-4 h-4"
                  />
                  <span>Cierre automático en Navidad y Año Nuevo</span>
                </label>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEstadoCentralModalOpen(false)}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-semibold"
                  >
                    Cerrar
                  </button>
                  <button
                    type="button"
                    disabled={isGuardandoEstadoCentral}
                    onClick={handleGuardarConfigCentral}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Guardar Mensaje</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <CoordinadorLargaDistanciaModal
        open={isLargaDistanciaModalOpen}
        onClose={() => setIsLargaDistanciaModalOpen(false)}
        cotizaciones={cotizacionesLargaDistancia}
        onRespondida={(id) => {
          setCotizacionesLargaDistancia((prev) => prev.filter((c) => c.id !== id));
        }}
        onCancelada={(id) => {
          setCotizacionesLargaDistancia((prev) => prev.filter((c) => c.id !== id));
        }}
      />

      {choferViajesModal && (
        <ChoferViajesModal
          chofer={choferesConectados.find((c: any) => c.id === choferViajesModal.id) || choferViajesModal}
          viajesActivos={viajesEnCurso.filter((v: any) => v.choferId === choferViajesModal.id)}
          reservas={reservas.filter((r: any) => r.choferId === choferViajesModal.id)}
          onClose={() => setChoferViajesModal(null)}
        />
      )}

      <EnviarMensajeChoferesModal
        isOpen={isMensajeChoferesOpen}
        onClose={() => setIsMensajeChoferesOpen(false)}
        choferes={(todosLosChoferes.length > 0 ? todosLosChoferes : choferesConectados).map((c: any) => ({
          ...c,
          isOnline: choferesConectados.some((on: any) => on.id === c.id) || Boolean(c.isOnline),
        }))}
        respuestasRecientes={respuestasChoferes}
      />
    </div>
  );
}
