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
import { formatCleanAddress, soloNumeros, soloLetras } from '@/components/coordinador/dashboardHelpers';
import EstadoCentralModal from '@/components/coordinador/EstadoCentralModal';
import ReasignarMovilModal from '@/components/coordinador/ReasignarMovilModal';
import AsignarMovilModal from '@/components/coordinador/AsignarMovilModal';
import DespachoLotesModal from '@/components/coordinador/DespachoLotesModal';
import HistorialViajeDetalleModal from '@/components/coordinador/HistorialViajeDetalleModal';
import DespachoExpressModal from '@/components/coordinador/DespachoExpressModal';
import NuevoViajeReservaModal from '@/components/coordinador/NuevoViajeReservaModal';
import HistorialTab from '@/components/coordinador/HistorialTab';
import EnCursoTab from '@/components/coordinador/EnCursoTab';
import SinAsignarTab from '@/components/coordinador/SinAsignarTab';
import SinAsignarArtTab from '@/components/coordinador/SinAsignarArtTab';
import ReservadosTab from '@/components/coordinador/ReservadosTab';
import ConectadosTab from '@/components/coordinador/ConectadosTab';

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
    cobrarDesdeBase: false,
    esRecorrido: false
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
    numeroSiniestro: '',
    conRetorno: false,
    esRecorrido: false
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
          costoEspera: Number(v.costoEspera || 0),
          tiempoEsperaSegundos: Number(v.tiempoEsperaSegundos || 0),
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
  const ejecutarCalculoPrecioNuevoViaje = async (silencioso = false) => {
    if (tripData.esRecorrido) {
      setDistanciaEstimada(null);
      return;
    }
    const origenTrim = tripData.origen?.trim() || '';
    const destinoTrim = tripData.destino?.trim() || '';
    if (origenTrim.length < 3 || destinoTrim.length < 3) {
      if (!silencioso) toast.error('Ingresá origen y destino para calcular la tarifa');
      return;
    }
    setCalculandoPrecioNuevoViaje(true);
    try {
      const res = await coordinadorDashboardService.calcularPrecio(origenTrim, destinoTrim, {
        latOrigen: origenCoords?.lat,
        lonOrigen: origenCoords?.lon,
        latDestino: destinoCoords?.lat,
        lonDestino: destinoCoords?.lon,
        clienteId: clientData.id || undefined,
        conRetorno: Boolean((tripData as any).conRetorno),
      });
      if (res.success && res.data) {
        const nuevoPrecio = res.data.precio ?? res.data.precioEstimado ?? res.data.precioSugerido;
        if (nuevoPrecio !== undefined && nuevoPrecio !== null) {
          setTripData((prev) => ({ ...prev, precio: nuevoPrecio.toString() }));
        }
        if (res.data.distanciaKm !== undefined) {
          setDistanciaEstimada(res.data.distanciaKm);
        }
        if (res.data.coords?.origen && !origenCoords) {
          setOrigenCoords(res.data.coords.origen);
        }
        if (res.data.coords?.destino && !destinoCoords) {
          setDestinoCoords(res.data.coords.destino);
        }
      } else if (!silencioso) {
        toast.error(res.message || 'No se pudo calcular la tarifa');
      }
    } catch (err) {
      console.error('Error calculando precio automático:', err);
      if (!silencioso) toast.error('Error al calcular la tarifa');
    } finally {
      setCalculandoPrecioNuevoViaje(false);
    }
  };

  useEffect(() => {
    if (!isModalOpen) return;
    if (tripData.esRecorrido) {
      setDistanciaEstimada(null);
      return;
    }
    const origenTrim = tripData.origen?.trim() || '';
    const destinoTrim = tripData.destino?.trim() || '';
    const ambosSeleccionados = isOrigenSelected && isDestinoSelected;
    const ambosEscritos = origenTrim.length >= 4 && destinoTrim.length >= 4;
    if (origenTrim.length < 3 || destinoTrim.length < 3 || (!ambosSeleccionados && !ambosEscritos)) {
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
          conRetorno: Boolean((tripData as any).conRetorno),
        });
        if (!cancelled && res.success && res.data) {
          const nuevoPrecio = res.data.precio ?? res.data.precioEstimado ?? res.data.precioSugerido;
          if (nuevoPrecio !== undefined && nuevoPrecio !== null) {
            setTripData((prev) => ({ ...prev, precio: nuevoPrecio.toString() }));
          }
          if (res.data.distanciaKm !== undefined) {
            setDistanciaEstimada(res.data.distanciaKm);
          }
          if (res.data.coords?.origen && !origenCoords) {
            setOrigenCoords(res.data.coords.origen);
          }
          if (res.data.coords?.destino && !destinoCoords) {
            setDestinoCoords(res.data.coords.destino);
          }
        }
      } catch (err) {
        console.error('Error calculando precio automático:', err);
      } finally {
        if (!cancelled) setCalculandoPrecioNuevoViaje(false);
      }
    }, ambosSeleccionados ? 300 : 600);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isModalOpen, tripData.origen, tripData.destino, isOrigenSelected, isDestinoSelected, origenCoords, destinoCoords, clientData.id, (tripData as any).conRetorno]);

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
    const isRecorrido = Boolean(tripData.esRecorrido);
    if (!tripData.origen || (!isRecorrido && !tripData.destino)) {
      toast.error(isRecorrido ? 'Complete el punto de origen' : 'Complete origen y destino');
      return;
    }
    const precioNum = Number(tripData.precio);
    if (!isRecorrido && (!Number.isFinite(precioNum) || precioNum <= 0)) {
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

      if (!isOrigenSelected || !origenCoords || !Number.isFinite(origenCoords.lat) || !Number.isFinite(origenCoords.lon)) {
        toast.error('Seleccioná el origen desde la lista de sugerencias para ubicarlo correctamente.');
        setCreandoViaje(false);
        return;
      }
      if (!isRecorrido && (!isDestinoSelected || !destinoCoords || !Number.isFinite(destinoCoords.lat) || !Number.isFinite(destinoCoords.lon))) {
        toast.error('Seleccioná el destino desde la lista de sugerencias para ubicarlo correctamente.');
        setCreandoViaje(false);
        return;
      }
      const coordsOrigenFinal = origenCoords;
      const coordsDestinoFinal = isRecorrido ? null : destinoCoords;

      const payload = {
        origen: tripData.origen,
        destino: isRecorrido ? (tripData.destino.trim() || 'Recorrido (destino a indicar)') : tripData.destino,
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
        distanciaKm: isRecorrido ? undefined : (distanciaEstimada ?? undefined),
        observaciones: tripData.observaciones,
        conRetorno: isRecorrido ? false : Boolean((tripData as any).conRetorno),
        esRecorrido: isRecorrido,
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
          numeroSiniestro: '',
          conRetorno: false,
          esRecorrido: false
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
    const isRecorridoReserva = Boolean(tripData.esRecorrido);
    if (!tripData.origen || (!isRecorridoReserva && !tripData.destino)) {
      toast.error(isRecorridoReserva ? 'Complete el punto de origen' : 'Complete origen y destino');
      return;
    }
    const precioNum = Number(tripData.precio);
    if (!isRecorridoReserva && (!Number.isFinite(precioNum) || precioNum <= 0)) {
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
        conRetorno: Boolean((tripData as any).conRetorno),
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
          numeroSiniestro: '',
          conRetorno: false,
          esRecorrido: false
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
    if (!window.confirm('¿Confirmas que deseas anular/cancelar este viaje?')) return;
    try {
      const res = await coordinadorDashboardService.actualizarEstadoViaje(viajeId, 'CANCELADO');
      if (res.success) {
        toast.success('Viaje anulado correctamente');
        fetchData();
      } else {
        toast.error(res.message || 'Error al anular el viaje');
      }
    } catch (error) {
      toast.error('Error al anular el viaje');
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
      cobrarDesdeBase: false,
      esRecorrido: false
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
    if (expressData.esRecorrido) {
      setDistanciaExpressEstimada(null);
      return;
    }
    const origenTrim = expressData.origen?.trim();
    const destinoTrim = expressData.destino?.trim();

    if (!origenTrim || origenTrim.length < 3) return;
    if (!destinoTrim || destinoTrim.length < 3 || destinoTrim.toLowerCase() === 'a convenir') return;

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
    if (expressData.esRecorrido) {
      setDistanciaExpressEstimada(null);
      return;
    }
    const origenTrim = expressData.origen?.trim();
    const destinoTrim = expressData.destino?.trim();
    const ambosSeleccionados = isExpressOrigenSelected && isExpressDestinoSelected;
    const ambosEscritos = Boolean(origenTrim && origenTrim.length >= 4 && destinoTrim && destinoTrim.length >= 4);

    if (
      !origenTrim ||
      origenTrim.length < 3 ||
      !destinoTrim ||
      destinoTrim.length < 3 ||
      destinoTrim.toLowerCase() === 'a convenir' ||
      (!ambosSeleccionados && !ambosEscritos)
    ) {
      if (!destinoTrim || destinoTrim.toLowerCase() === 'a convenir') {
        setDistanciaExpressEstimada(null);
      }
      return;
    }

    const timer = setTimeout(() => {
      ejecutarCalculoPrecioExpress();
    }, ambosSeleccionados ? 300 : 600);

    return () => clearTimeout(timer);
  }, [expressData.origen, expressData.destino, isExpressOrigenSelected, isExpressDestinoSelected, expressData.artEmpresaId, expressData.esViajeLocal, expressData.cobrarDesdeBase, expressOrigenCoords, expressDestinoCoords, isExpressModalOpen]);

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
    if (!isExpressOrigenSelected) {
      toast.error('Seleccioná la dirección de origen desde la lista de sugerencias.');
      return;
    }
    const destinoExpressTrim = expressData.destino.trim();
    const isRecorridoExpress =
      Boolean(expressData.esRecorrido) ||
      destinoExpressTrim.toLowerCase().startsWith('recorrido');
    if (!isRecorridoExpress && destinoExpressTrim && destinoExpressTrim.toLowerCase() !== 'a convenir' && !isExpressDestinoSelected) {
      toast.error('Seleccioná la dirección de destino desde la lista de sugerencias o dejala vacía ("A convenir").');
      return;
    }

    setCreandoViajeExpress(true);
    try {
      const payload = {
        telefono: expressData.telefono,
        nombre: expressData.nombre,
        apellido: expressData.apellido,
        origen: expressData.origen,
        destino: isRecorridoExpress ? (destinoExpressTrim || 'Recorrido (destino a indicar)') : (expressData.destino || 'A convenir'),
        precio: expressData.precio,
        choferId: expressData.choferId || undefined,
        observaciones: expressData.observaciones,
        prioridad: expressData.prioridad,
        artEmpresaId: expressData.artEmpresaId || undefined,
        numeroSiniestro: expressData.numeroSiniestro || undefined,
        esViajeLocal: expressData.artEmpresaId ? expressData.esViajeLocal : undefined,
        cobrarDesdeBase: expressData.artEmpresaId && !expressData.esViajeLocal ? expressData.cobrarDesdeBase : undefined,
        distanciaKm: isRecorridoExpress ? undefined : (distanciaExpressEstimada ?? undefined),
        esRecorrido: isRecorridoExpress,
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
    const term = searchTerm.trim().toLowerCase();
    const idTerm = term.replace(/^#+/, '');
    return filtered.filter((item: any) => {
      const id = (item.id || '').toLowerCase();
      const cliente = (item.cliente || '').toLowerCase();
      const telefono = (item.telefono || '').toLowerCase();
      const origen = (item.origen || '').toLowerCase();
      const destino = (item.destino || '').toLowerCase();
      const chofer = (typeof item.chofer === 'string' ? item.chofer : `${item.chofer?.nombre || item.nombre || ''} ${item.chofer?.apellido || item.apellido || ''}`).toLowerCase();
      const vehiculo = (typeof item.vehiculo === 'string' ? item.vehiculo : (item.vehiculo?.patente ? `${item.vehiculo.patente} ${item.vehiculo.marca} ${item.vehiculo.modelo}` : '')).toLowerCase();
      return (
        (Boolean(idTerm) && id.includes(idTerm)) ||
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
      const term = searchTerm.trim().toLowerCase();
      const idTerm = term.replace(/^#+/, '');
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
          (Boolean(idTerm) && id.includes(idTerm))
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
                    placeholder="Buscar por código (#...), cliente, teléfono, chofer, dirección..."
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
              <EnCursoTab
                filteredEnCurso={filteredEnCurso}
                paginatedEnCurso={paginatedEnCurso}
                ahoraMs={ahoraMs}
                formatearDuracionMs={formatearDuracionMs}
                onAbrirDetalleViaje={abrirDetalleViaje}
                onAbrirModalReasignar={abrirModalReasignar}
                onCancelarViaje={handleCancelarViaje}
                renderPagination={renderPagination}
              />
            )}

            {activeTab === 'sin-asignar' && (
              <SinAsignarTab
                filteredSinAsignar={filteredSinAsignar}
                paginatedSinAsignar={paginatedSinAsignar}
                hasAlerts={hasAlerts}
                ahoraMs={ahoraMs}
                formatearDuracionMs={formatearDuracionMs}
                onAbrirModalLoteOptimo={abrirModalLoteOptimo}
                onOpenAssignModalForViaje={openAssignModalForViaje}
                onCancelarViaje={handleCancelarViaje}
                renderPagination={renderPagination}
              />
            )}

            {activeTab === 'sin-asignar-art' && (
              <SinAsignarArtTab
                filteredSinAsignarArt={filteredSinAsignarArt}
                paginatedSinAsignarArt={paginatedSinAsignarArt}
                onOpenAssignModalForViaje={openAssignModalForViaje}
                onCancelarViaje={handleCancelarViaje}
                renderPagination={renderPagination}
              />
            )}

            {activeTab === 'reservados' && (
              <ReservadosTab
                filteredReservas={filteredReservas}
                paginatedReservas={paginatedReservas}
                onAbrirEditarReserva={abrirEditarReserva}
                onEliminarReserva={handleEliminarReserva}
                renderPagination={renderPagination}
              />
            )}

            {activeTab === 'conectados' && (
              <ConectadosTab
                filteredChoferes={filteredChoferes}
                viajesSinAsignarCount={viajesSinAsignar.length}
                onSelectChoferViajes={setChoferViajesModal}
                onOpenAssignModalForChofer={openAssignModalForChofer}
                onRefresh={fetchData}
              />
            )}

            {activeTab === 'historial' && (
              <HistorialTab
                historialTotalCount={historialTotalCount}
                subTabHistorial={subTabHistorial}
                setSubTabHistorial={setSubTabHistorial}
                fetchData={fetchData}
                imprimirPlanillaTurno={imprimirPlanillaTurno}
                exportarHistorialCSV={exportarHistorialCSV}
                historialCompletadosCount={historialCompletadosCount}
                historialTotalRecaudado={historialTotalRecaudado}
                historialCanceladosCount={historialCanceladosCount}
                historialEfectividad={historialEfectividad}
                historialFiltroEstado={historialFiltroEstado}
                setHistorialFiltroEstado={setHistorialFiltroEstado}
                viajesHistorial={viajesHistorial}
                filtroFecha={filtroFecha}
                setFiltroFecha={setFiltroFecha}
                historialFiltroFecha={historialFiltroFecha}
                setHistorialFiltroFecha={setHistorialFiltroFecha}
                filteredHistorial={filteredHistorial}
                paginatedHistorial={paginatedHistorial}
                onAbrirDetalleViaje={abrirDetalleViaje}
                onRepetirViaje={handleRepetirViaje}
                renderPagination={renderPagination}
                auditoriaData={auditoriaData}
                loadingAuditoria={loadingAuditoria}
                filtroCanceladoPor={filtroCanceladoPor}
                setFiltroCanceladoPor={setFiltroCanceladoPor}
                filteredAuditoriaViajes={filteredAuditoriaViajes}
                paginatedAuditoriaViajes={paginatedAuditoriaViajes}
                auditoriaAppChoferes={auditoriaAppChoferes}
              />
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
      <NuevoViajeReservaModal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        modalMode={modalMode}
        editingReservaId={editingReservaId}
        modalStep={modalStep}
        setModalStep={setModalStep}
        dniSearch={dniSearch}
        setDniSearch={setDniSearch}
        buscandoDni={buscandoDni}
        handleBuscarDni={handleBuscarDni}
        cuentasCorrientesList={cuentasCorrientesList}
        clientData={clientData}
        setClientData={setClientData}
        clientFrequentPlaces={clientFrequentPlaces}
        setClientFrequentPlaces={setClientFrequentPlaces}
        frequentAddresses={frequentAddresses}
        setFrequentAddresses={setFrequentAddresses}
        pasajeroAutorizado={pasajeroAutorizado}
        setPasajeroAutorizado={setPasajeroAutorizado}
        tripData={tripData}
        setTripData={setTripData}
        reservaData={reservaData}
        setReservaData={setReservaData}
        setOrigenCoords={setOrigenCoords}
        setDestinoCoords={setDestinoCoords}
        isOrigenSelected={isOrigenSelected}
        setIsOrigenSelected={setIsOrigenSelected}
        isDestinoSelected={isDestinoSelected}
        setIsDestinoSelected={setIsDestinoSelected}
        isDireccionSelected={isDireccionSelected}
        setIsDireccionSelected={setIsDireccionSelected}
        origenSuggestions={origenSuggestions}
        setOrigenSuggestions={setOrigenSuggestions}
        destinoSuggestions={destinoSuggestions}
        setDestinoSuggestions={setDestinoSuggestions}
        direccionSuggestions={direccionSuggestions}
        setDireccionSuggestions={setDireccionSuggestions}
        focusedAddressField={focusedAddressField}
        setFocusedAddressField={setFocusedAddressField}
        highlightedSuggestionIdx={highlightedSuggestionIdx}
        setHighlightedSuggestionIdx={setHighlightedSuggestionIdx}
        handleAddressKeyDown={handleAddressKeyDown}
        seleccionarSugerenciaDireccion={seleccionarSugerenciaDireccion}
        creandoCliente={creandoCliente}
        handleCrearCliente={handleCrearCliente}
        calculandoPrecioNuevoViaje={calculandoPrecioNuevoViaje}
        ejecutarCalculoPrecioNuevoViaje={() => ejecutarCalculoPrecioNuevoViaje(false)}
        distanciaEstimada={distanciaEstimada}
        choferesParaAsignar={choferesParaAsignar}
        opcionChofer={opcionChofer}
        renderLeyendaEstadosChofer={renderLeyendaEstadosChofer}
        creandoViaje={creandoViaje}
        handleCrearViaje={handleCrearViaje}
        handleCrearReserva={handleCrearReserva}
      />

      {/* Modal 4: ⚡ Carga Ultrarrápida Express Telefónica (< 5s) */}
      <DespachoExpressModal
        open={isExpressModalOpen}
        onClose={() => setIsExpressModalOpen(false)}
        expressData={expressData}
        setExpressData={setExpressData}
        predictiveSuggestions={predictiveSuggestions}
        seleccionarClientePredictivo={seleccionarClientePredictivo}
        selectedPredictiveClient={selectedPredictiveClient}
        buscandoExpressOrigen={buscandoExpressOrigen}
        buscandoExpressDestino={buscandoExpressDestino}
        expressOrigenSuggestions={expressOrigenSuggestions}
        setExpressOrigenSuggestions={setExpressOrigenSuggestions}
        expressDestinoSuggestions={expressDestinoSuggestions}
        setExpressDestinoSuggestions={setExpressDestinoSuggestions}
        isExpressOrigenSelected={isExpressOrigenSelected}
        setIsExpressOrigenSelected={setIsExpressOrigenSelected}
        isExpressDestinoSelected={isExpressDestinoSelected}
        setIsExpressDestinoSelected={setIsExpressDestinoSelected}
        setExpressOrigenCoords={setExpressOrigenCoords}
        setExpressDestinoCoords={setExpressDestinoCoords}
        focusedAddressField={focusedAddressField}
        setFocusedAddressField={setFocusedAddressField}
        highlightedSuggestionIdx={highlightedSuggestionIdx}
        setHighlightedSuggestionIdx={setHighlightedSuggestionIdx}
        handleAddressKeyDown={handleAddressKeyDown}
        seleccionarSugerenciaDireccion={seleccionarSugerenciaDireccion}
        artList={artList}
        ejecutarCalculoPrecioExpress={ejecutarCalculoPrecioExpress}
        choferesParaAsignar={choferesParaAsignar}
        opcionChofer={opcionChofer}
        renderLeyendaEstadosChofer={renderLeyendaEstadosChofer}
        calculandoPrecioExpress={calculandoPrecioExpress}
        distanciaExpressEstimada={distanciaExpressEstimada}
        creandoViajeExpress={creandoViajeExpress}
        onSubmit={handleSubmitExpress}
      />

      {/* Modal 5: 🔄 Reasignación Rápida de Móvil en Caliente */}
      <ReasignarMovilModal
        open={isReassignModalOpen}
        viajeAReasignar={viajeAReasignar}
        onClose={() => {
          setIsReassignModalOpen(false);
          setViajeAReasignar(null);
        }}
        choferesParaAsignar={choferesParaAsignar}
        opcionChofer={opcionChofer}
        renderLeyendaEstadosChofer={renderLeyendaEstadosChofer}
        nuevoChoferIdReasignar={nuevoChoferIdReasignar}
        setNuevoChoferIdReasignar={setNuevoChoferIdReasignar}
        motivoReasignar={motivoReasignar}
        setMotivoReasignar={setMotivoReasignar}
        otroMotivoReasignar={otroMotivoReasignar}
        setOtroMotivoReasignar={setOtroMotivoReasignar}
        reasignandoEnCaliente={reasignandoEnCaliente}
        onConfirmar={handleConfirmarReasignar}
      />

      {/* Modal de Asignación Manual */}
      <AsignarMovilModal
        open={isAssignModalOpen}
        onClose={() => setIsAssignModalOpen(false)}
        selectedViajeObj={selectedViajeObj}
        selectedChoferId={selectedChoferId}
        onChoferChange={handleChoferSelectChange}
        selectedVehiculoId={selectedVehiculoId}
        setSelectedVehiculoId={setSelectedVehiculoId}
        choferesParaAsignar={choferesParaAsignar}
        todosLosVehiculos={todosLosVehiculos}
        opcionChofer={opcionChofer}
        renderLeyendaEstadosChofer={renderLeyendaEstadosChofer}
        asignandoViaje={asignandoViaje}
        onSubmit={handleAsignarViaje}
      />

      {/* Modal de Despacho Óptimo por Lotes (Batch Matching) */}
      <DespachoLotesModal
        open={isBatchModalOpen}
        onClose={() => setIsBatchModalOpen(false)}
        isLoadingBatch={isLoadingBatch}
        batchResult={batchResult}
        isApplyingBatch={isApplyingBatch}
        onAplicarLote={aplicarLoteOptimo}
      />

      {/* Modal 6: Detalle Completo de Viaje del Historial */}
      <HistorialViajeDetalleModal
        open={isDetailModalOpen}
        viaje={selectedHistorialViaje}
        ahoraMs={ahoraMs}
        formatearDuracionMs={formatearDuracionMs}
        onClose={() => {
          setIsDetailModalOpen(false);
          setSelectedHistorialViaje(null);
        }}
        onRepetirViaje={handleRepetirViaje}
      />

      {/* Modal Control Operativo: Estado de Atención de la Central (Tormentas / Calles Intransitables / Pausa) */}
      <EstadoCentralModal
        open={isEstadoCentralModalOpen}
        onClose={() => setIsEstadoCentralModalOpen(false)}
        agenciaAbierta={agenciaAbierta}
        isGuardandoEstadoCentral={isGuardandoEstadoCentral}
        mensajeCierre={mensajeCierre}
        setMensajeCierre={setMensajeCierre}
        cierreAutomaticoFiestas={cierreAutomaticoFiestas}
        setCierreAutomaticoFiestas={setCierreAutomaticoFiestas}
        onCambiarEstadoCentral={handleCambiarEstadoCentral}
        onGuardarConfigCentral={handleGuardarConfigCentral}
      />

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
