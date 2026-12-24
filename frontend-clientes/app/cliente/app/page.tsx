'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useAuth } from '@/contexts/AuthContext';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { io, Socket } from 'socket.io-client';
import { 
  MapPin, 
  Navigation, 
  Car, 
  CreditCard, 
  Clock, 
  Search,
  MessageSquare,
  Phone,
  Trash2,
  Calendar,

  ArrowLeft,
  ArrowRight,
  Info,
  BellRing,
  Volume2,
  Bookmark,
  Home,
  Briefcase,
  Dumbbell,
  Heart,
  GraduationCap,
  Star,
  ShieldAlert,
  Share2,
  Plus,
  X,
  Check,
  Banknote,
  DollarSign,
  AlertTriangle,
  Copy,
  ExternalLink,
  Key,
  ShieldCheck,
  Users,
  Landmark,
  SlidersHorizontal,
  ChevronDown,
  Package,
  ShoppingBag
} from 'lucide-react';
import { DireccionFrecuente, ParadaIntermedia, TipoServicio } from '@/types';
import { clienteService, coordinadorDashboardService, remiseriaService, getSocketUrl, resolverCoordenadasSiFalta } from '@/lib/api';
import AvisoDeudasPendientes from '@/components/AvisoDeudasPendientes';
import DatosPagoViaje from '@/components/DatosPagoViaje';
import SugerenciaTexto from '@/components/SugerenciaDireccion';
import { memoriaSesion } from '@/lib/memoriaSesion';
import ListaRecientes, { useDireccionesRecientes, type DireccionReciente } from '@/components/DireccionesRecientes';
import { subscribeToPushNotifications } from '@/lib/pushNotifications';
import { getVozClienteHabilitada, hablarTextoCliente } from '@/lib/clienteVoz';
import {
  obtenerPosicionPrecisa,
  direccionDesdeCoords,
  textoDireccion,
  tieneAlturaDireccion,
  guardarUltimaUbicacion,
  leerUltimaUbicacion,
  type PosicionPrecisa,
  type DireccionGps,
} from '@/lib/ubicacion';
import Link from 'next/link';

// Mapa de la pantalla de inicio (sin SSR: Leaflet necesita el navegador)
const AjustarPuntoMapa = dynamic(() => import('@/components/AjustarPuntoMapa'), { ssr: false });
const InicioMapa = dynamic(() => import('@/components/InicioMapa'), {
  ssr: false,
  loading: () => <div className="w-full h-full bg-slate-200 dark:bg-slate-900" />,
});

const ClienteTrackingMap = dynamic(() => import('@/components/ClienteTrackingMap'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-44 bg-slate-100 dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 flex flex-col items-center justify-center text-xs text-gray-500 animate-pulse">
      Cargando mapa…
    </div>
  ),
});

// Generador de tono de campana / timbre de llegada
function reproducirAlertaLlegada() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextClass) {
      const ctx = new AudioContextClass();
      const now = ctx.currentTime;

      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(587.33, now); // D5
      gain1.gain.setValueAtTime(0.35, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.35);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(880, now + 0.18); // A5
      gain2.gain.setValueAtTime(0.4, now + 0.18);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.18);
      osc2.stop(now + 0.65);
    }
  } catch (err) {
    console.warn('Audio de llegada no disponible:', err);
  }

  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate([200, 100, 200, 100, 300]);
    } catch {}
  }
}

// Tono suave para aviso "Estoy llegando" (a pocas cuadras)
function reproducirAlertaLlegando() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextClass) {
      const ctx = new AudioContextClass();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.setValueAtTime(659.25, now + 0.15); // E5
      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.45);
    }
  } catch {}
}

// Alerta sonora de cancelación
function reproducirAlertaCancelacion() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextClass) {
      const ctx = new AudioContextClass();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.45);
      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.45);
    }
  } catch {}
}

const PREDEFINED_TAGS = [
  'Manejo prudente',
  'Auto limpio',
  'Puntual',
  'Aire acondicionado',
  'Excelente atención',
  'Buena música',
];

const TAGS_ENVIO = [
  'Paquete cuidado',
  'Entrega rápida',
  'Puntual',
  'Buena comunicación',
  'Excelente atención',
  'Avisó al llegar',
];

const TAGS_MANDADO = [
  'Compró todo bien',
  'Rápido',
  'Puntual',
  'Buena comunicación',
  'Excelente atención',
  'Cuidó el pedido',
];

const MOTIVOS_CANCELACION = [
  'El chofer demora demasiado',
  'Cambio de planes',
  'Pedí por error',
  'Conseguí otro medio de transporte',
  'Otro motivo'
];

export default function ClienteApp() {
  const { user, loading: authLoading, updateUser } = useAuth();
  const router = useRouter();
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  // Inputs y Autocompletado de Origen / Destino
  const [origen, setOrigen] = useState('');
  const [destino, setDestino] = useState('');
  const [origenSuggestions, setOrigenSuggestions] = useState<any[]>([]);
  const [destinoSuggestions, setDestinoSuggestions] = useState<any[]>([]);
  const [isOrigenSelected, setIsOrigenSelected] = useState(false);
  const [isDestinoSelected, setIsDestinoSelected] = useState(false);
  const [editandoOrigen, setEditandoOrigen] = useState(false);
  const [detectandoGps, setDetectandoGps] = useState(false);
  // Dirección armada desde el GPS (calle/altura/ciudad) para poder corregir solo la altura
  // sin perder el punto exacto del GPS, que es el que usa el chofer
  const [origenGps, setOrigenGps] = useState<DireccionGps | null>(null);
  const [precisionGps, setPrecisionGps] = useState<number | null>(null);
  const [editandoAltura, setEditandoAltura] = useState(false);
  // Últimas direcciones del pasajero (se muestran al tocar un campo de dirección)
  const { recientes, recargar: recargarRecientes } = useDireccionesRecientes(Boolean(user));
  const [campoEnfocado, setCampoEnfocado] = useState<'origen' | 'destino' | null>(null);
  const [paradaActivaIdx, setParadaActivaIdx] = useState<number | null>(null);
  // Guardar la dirección corregida como lugar frecuente (con el punto GPS exacto)
  const [eligiendoAliasLugar, setEligiendoAliasLugar] = useState(false);
  const [guardandoLugar, setGuardandoLugar] = useState(false);
  // Pantalla para mover el pin y marcar el punto exacto
  const [ajustandoPunto, setAjustandoPunto] = useState<'origen' | 'destino' | null>(null);
  const gpsAutoIntentadoRef = useRef(false);
  const origenEditadoManualRef = useRef(false);

  // "Repetir viaje" desde Mis Viajes: /cliente/app?repetirOrigen=...&repetirDestino=...
  // Carga el mismo recorrido y lo cotiza. Va antes del GPS automático para que no pise el origen.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const o = params.get('repetirOrigen');
    const d = params.get('repetirDestino');
    if (!o || !d) return;
    gpsAutoIntentadoRef.current = true;
    window.history.replaceState(null, '', window.location.pathname);

    const ubicar = async (dir: string): Promise<{ lat: number; lon: number } | null> => {
      const gps = dir.match(/\((-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\)/);
      if (gps) return { lat: parseFloat(gps[1]), lon: parseFloat(gps[2]) };
      try {
        const res = await coordinadorDashboardService.geocode(dir);
        if (res.success && res.data && res.data[0]) {
          return { lat: parseFloat(res.data[0].lat), lon: parseFloat(res.data[0].lon) };
        }
      } catch {}
      return null;
    };

    setOrigen(o);
    setDestino(d);
    setIsOrigenSelected(true);
    setIsDestinoSelected(true);
    setEditandoOrigen(false);
    (async () => {
      const [co, cd] = await Promise.all([ubicar(o), ubicar(d)]);
      if (co) setOrigenCoords(co);
      if (cd) setDestinoCoords(cd);
      if (co && cd) toast.success('Cargamos el mismo recorrido. Revisalo y pedí tu remís.', { icon: '🔁' });
      else toast.error('No pudimos ubicar alguna de las direcciones. Revisalas antes de pedir.');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  
  // Coordenadas
  const [origenCoords, setOrigenCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [destinoCoords, setDestinoCoords] = useState<{ lat: number; lon: number } | null>(null);

  // Múltiples Paradas Intermedias (Iniciales)
  const [paradas, setParadas] = useState<
    Array<{ direccion: string; lat?: number; lon?: number; suggestions?: any[]; isSelected?: boolean }>
  >([]);

  // Método de pago
  const [metodoPago, setMetodoPago] = useState<'EFECTIVO' | 'TRANSFERENCIA' | 'CUENTA_CORRIENTE'>('EFECTIVO');
  const [empresaVerificada, setEmpresaVerificada] = useState<{
    empresaId: string;
    nombre: string;
    cuit: string;
    codigoUnico: string;
  } | null>(null);
  const empresasAdministradas = user?.cliente?.empresasAdministradas || [];
  const empresasAutorizadas = user?.cliente?.empresasAutorizadas || [];
  const tieneCuentaCorrientePersonal = Boolean(user?.cliente?.cuentaCorrienteHabilitada);
  const [preferenciaSexoChofer, setPreferenciaSexoChofer] = useState<'INDISTINTO' | 'FEMENINO' | 'MASCULINO'>('INDISTINTO');
  const [conMascota, setConMascota] = useState(false);
  const [conRetorno, setConRetorno] = useState(false);
  const [conSillaRuedas, setConSillaRuedas] = useState(false);
  const [conBaul, setConBaul] = useState(false);
  const [cantidadPasajeros, setCantidadPasajeros] = useState<number>(1);
  const cantidadVehiculosNecesarios = Math.min(3, Math.ceil(cantidadPasajeros / 4));
  const [cambiandoPreferenciaSexo, setCambiandoPreferenciaSexo] = useState(false);

  // Estados del Proceso
  const [isCalculando, setIsCalculando] = useState(false);
  // Recotización liviana al cambiar el método de pago: solo se actualiza el importe
  const [isActualizandoImporte, setIsActualizandoImporte] = useState(false);
  const cotizacionSeqRef = useRef(0);
  const [presupuesto, setPresupuesto] = useState<any>(null);
  const [observaciones, setObservaciones] = useState('');
  const [tipoServicio, setTipoServicio] = useState<TipoServicio>('VIAJE');
  const [detalleEncargo, setDetalleEncargo] = useState('');
  const [destinatarioNombre, setDestinatarioNombre] = useState('');
  const [destinatarioTelefono, setDestinatarioTelefono] = useState('');
  const [montoCompraEstimado, setMontoCompraEstimado] = useState('');
  const [mandadoPagoCompra, setMandadoPagoCompra] = useState<'PAGO_EN_COMERCIO' | 'COORDINAR_CON_CLIENTE'>('PAGO_EN_COMERCIO');
  
  // Viaje(s) Activo(s) y Polling (soporta 1, 2 o 3 vehículos simultáneos)
  const [activeViajes, setActiveViajes] = useState<any[]>([]);
  const [activeViaje, setActiveViaje] = useState<any | null>(null);
  const [estadoViaje, setEstadoViaje] = useState<'IDLE' | 'BUSCANDO' | 'ACEPTADO' | 'EN_CAMINO' | 'EN_CURSO'>('IDLE');
  const [choferLiveCoords, setChoferLiveCoords] = useState<[number, number] | null>(null);
  // Tiempo estimado de llegada del auto al origen (solo con GPS real del chofer)
  const [etaLlegada, setEtaLlegada] = useState<{ min: number; cuadras: number } | null>(null);
  // Mientras se consulta si hay un viaje en curso, no se muestra el formulario de pedido
  // (evita que al reabrir la app durante un viaje aparezca un instante "¿A dónde vas?")
  // Solo se muestra "Cargando…" si no se sabe todavía si hay un viaje en curso.
  // Si ya se confirmó que no hay, se muestra el formulario al instante y se verifica por detrás.
  const [cargandoViajeInicial, setCargandoViajeInicial] = useState(() => memoriaSesion.hayViajeActivo !== false);
  // Opciones del viaje (pasajeros, preferencia, avisos, indicaciones) plegadas por defecto
  const [opcionesAbiertas, setOpcionesAbiertas] = useState(false);

  // El tiempo de llegada solo tiene sentido mientras el auto va a buscar al pasajero
  useEffect(() => {
    if (estadoViaje !== 'ACEPTADO') setEtaLlegada(null);
  }, [estadoViaje]);
  const [isRequesting, setIsRequesting] = useState(false);
  const [isCanceling, setIsCanceling] = useState(false);
  const [estadoAgencia, setEstadoAgencia] = useState<{
    abierta: boolean;
    motivo?: string;
    mensaje?: string;
    reaperturaEstimada?: string;
  }>({ abierta: true });

  // Modales
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [motivoCancelacion, setMotivoCancelacion] = useState('El chofer demora demasiado');
  const [motivoCancelacionCustom, setMotivoCancelacionCustom] = useState('');

  // Modal Calificación
  const [isRatingModalOpen, setIsRatingModalOpen] = useState(false);
  const [viajeParaCalificar, setViajeParaCalificar] = useState<any | null>(null);
  const [estrellasChofer, setEstrellasChofer] = useState(5);
  const [estrellasVehiculo, setEstrellasVehiculo] = useState(5);
  const [tagsSeleccionados, setTagsSeleccionados] = useState<string[]>([]);
  const [comentarioCalificacion, setComentarioCalificacion] = useState('');
  const [isEnviandoCalificacion, setIsEnviandoCalificacion] = useState(false);

  // Modal Compartir Viaje
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  // Modal SOS de Emergencia
  const [isSosModalOpen, setIsSosModalOpen] = useState(false);
  const [isSendingSos, setIsSendingSos] = useState(false);

  // Remisería activa para room de Socket.IO
  const [remiseriaIdActiva, setRemiseriaIdActiva] = useState<string | null>(null);

  // Agregar parada intermedia en curso
  const [isAddStopModalOpen, setIsAddStopModalOpen] = useState(false);
  const [nuevaParadaDireccion, setNuevaParadaDireccion] = useState('');
  const [isNuevaParadaSelected, setIsNuevaParadaSelected] = useState(false);
  const [nuevaParadaSuggestions, setNuevaParadaSuggestions] = useState<any[]>([]);
  const [nuevaParadaCoords, setNuevaParadaCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [isSearchingParada, setIsSearchingParada] = useState(false);
  const [isAddingStop, setIsAddingStop] = useState(false);

  // Cronómetro en vivo de espera del viaje actual (sumando cada segundo en tiempo real)
  const [segundosEsperaLive, setSegundosEsperaLive] = useState<number>(0);

  useEffect(() => {
    if (!activeViaje) {
      setSegundosEsperaLive(0);
      return;
    }
    const baseSegundos = Number(activeViaje.tiempoEsperaSegundos) || 0;
    if (!activeViaje.enEspera || !activeViaje.inicioEsperaActual) {
      setSegundosEsperaLive(baseSegundos);
      return;
    }
    const updateWaitTicker = () => {
      const inicio = new Date(activeViaje.inicioEsperaActual).getTime();
      const deltaSec = Math.max(0, Math.floor((Date.now() - inicio) / 1000));
      setSegundosEsperaLive(baseSegundos + deltaSec);
    };
    updateWaitTicker();
    const waitInterval = setInterval(updateWaitTicker, 1000);
    return () => clearInterval(waitInterval);
  }, [activeViaje?.enEspera, activeViaje?.inicioEsperaActual, activeViaje?.tiempoEsperaSegundos]);

  const valorHoraEsperaCliente = activeViaje?.remiseria?.valorHoraEspera || 12000;
  const minutosEsperaCliente = Math.floor(segundosEsperaLive / 60);
  const segundosRestantesCliente = segundosEsperaLive % 60;
  const costoEsperaClienteLive = Math.round(((segundosEsperaLive / 3600) * valorHoraEsperaCliente) / 100) * 100;
  const precioBaseCliente = Number(activeViaje?.precio || 0) - (Number(activeViaje?.costoEspera) || 0);
  const precioTotalClienteLive = Math.max(0, precioBaseCliente + costoEsperaClienteLive);

  // Direcciones Frecuentes / Favoritas del Cliente
  const direccionesFrecuentesList: DireccionFrecuente[] = useMemo(() => {
    if (!user?.cliente?.direccionesFrecuentes) {
      if (user?.cliente?.direccion) {
        return [{ id: 'casa-def', alias: 'Casa', direccion: user.cliente.direccion, icono: 'home' }];
      }
      return [];
    }
    try {
      if (Array.isArray(user.cliente.direccionesFrecuentes)) {
        return user.cliente.direccionesFrecuentes;
      }
      if (typeof user.cliente.direccionesFrecuentes === 'string') {
        const parsed = JSON.parse(user.cliente.direccionesFrecuentes);
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch {
      return [];
    }
    return [];
  }, [user]);

  const handleAplicarDireccionFrecuente = async (dir: DireccionFrecuente) => {
    // Va al ORIGEN si el pasajero tocó "Cambiar" (aunque el GPS ya haya completado el origen)
    // o si el origen está vacío; si no, va al DESTINO.
    const aplicarEnOrigen = editandoOrigen || !origen.trim();

    // Si el lugar frecuente ya tiene coordenadas guardadas, se usan directo (sin geocodificar)
    const coordsGuardadas =
      typeof dir.latitud === 'number' && typeof dir.longitud === 'number'
        ? { lat: dir.latitud, lon: dir.longitud }
        : null;
    const obtenerCoords = async (): Promise<{ lat: number; lon: number } | null> => {
      if (coordsGuardadas) return coordsGuardadas;
      try {
        const res = await coordinadorDashboardService.geocode(dir.direccion);
        if (res.success && res.data && res.data[0]) {
          return { lat: parseFloat(res.data[0].lat), lon: parseFloat(res.data[0].lon) };
        }
      } catch {}
      return null;
    };

    const idxParadaVacia = destino.trim() ? paradas.findIndex((p) => !p.direccion.trim()) : -1;
    const targetParadaIdx =
      !aplicarEnOrigen && paradaActivaIdx !== null && paradas[paradaActivaIdx]
        ? paradaActivaIdx
        : !aplicarEnOrigen && idxParadaVacia !== -1
          ? idxParadaVacia
          : null;

    if (aplicarEnOrigen) {
      origenEditadoManualRef.current = true;
      setIsOrigenSelected(true);
      setOrigen(dir.direccion);
      setOrigenCoords(coordsGuardadas);
      setOrigenGps(null);
      setPrecisionGps(null);
      setEditandoAltura(false);
      setOrigenSuggestions([]);
      setPresupuesto(null);
      setParadaActivaIdx(null);
      // Vuelve a la vista compacta "Desde: ..." con el lugar elegido
      setEditandoOrigen(false);
      const coords = coordsGuardadas ?? (await obtenerCoords());
      if (coords) setOrigenCoords(coords);
      toast.success(`Origen fijado: ${dir.alias}`);
    } else if (targetParadaIdx !== null) {
      const updated = paradas.map((p, idx) =>
        idx === targetParadaIdx
          ? {
              ...p,
              direccion: dir.direccion,
              lat: coordsGuardadas?.lat,
              lon: coordsGuardadas?.lon,
              isSelected: true,
              suggestions: [],
            }
          : p
      );
      setParadas(updated);
      setParadaActivaIdx(null);
      const coords = coordsGuardadas ?? (await obtenerCoords());
      const conCoords = coords
        ? updated.map((p, idx) => (idx === targetParadaIdx ? { ...p, lat: coords.lat, lon: coords.lon } : p))
        : updated;
      if (coords) setParadas(conCoords);
      if (origen && destino) {
        recalcularConParadas(conCoords);
      } else {
        setPresupuesto(null);
      }
      toast.success(`Parada ${targetParadaIdx + 1} fijada: ${dir.alias}`);
    } else {
      setIsDestinoSelected(true);
      setDestino(dir.direccion);
      setDestinoCoords(coordsGuardadas);
      setPresupuesto(null);
      setParadaActivaIdx(null);
      const coords = await obtenerCoords();
      if (coords) setDestinoCoords(coords);
      toast.success(`Destino fijado: ${dir.alias}`);
    }
  };

  const normDir = (t: string) => String(t || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const origenYaGuardado = direccionesFrecuentesList.some((d) => normDir(d.direccion) === normDir(origen));

  const guardarOrigenComoLugar = async (alias: string, icono: string) => {
    if (!user?.cliente || !origen.trim() || guardandoLugar) return;
    setGuardandoLugar(true);
    try {
      const nuevo: DireccionFrecuente = {
        id: Date.now().toString(),
        alias,
        icono,
        direccion: origen.trim(),
        ...(origenCoords ? { latitud: origenCoords.lat, longitud: origenCoords.lon } : {}),
      };
      // "Casa" y "Trabajo" son únicos: si ya existían, se reemplazan por la dirección nueva
      const reemplaza = alias !== 'Otro' && direccionesFrecuentesList.some((d) => d.alias === alias);
      const lista = reemplaza
        ? direccionesFrecuentesList.map((d) => (d.alias === alias ? { ...nuevo, id: d.id } : d))
        : [...direccionesFrecuentesList.filter((d) => d.id !== 'casa-def'), nuevo];
      const res = await clienteService.updateProfile({ direccionesFrecuentes: lista });
      if (res.success) {
        updateUser({ ...user, cliente: { ...user.cliente, direccionesFrecuentes: lista } });
        setEligiendoAliasLugar(false);
        toast.success(reemplaza ? `Actualizamos "${alias}" en tus lugares` : `Guardado en tus lugares como "${alias}"`);
      } else {
        toast.error(res.message || 'No pudimos guardar el lugar');
      }
    } catch {
      toast.error('No pudimos guardar el lugar');
    } finally {
      setGuardandoLugar(false);
    }
  };

  const renderIconoDir = (icono?: string) => {
    switch (icono) {
      case 'home':
        return <Home className="w-3.5 h-3.5 text-emerald-500" />;
      case 'briefcase':
        return <Briefcase className="w-3.5 h-3.5 text-blue-500" />;
      case 'dumbbell':
        return <Dumbbell className="w-3.5 h-3.5 text-purple-500" />;
      case 'heart':
        return <Heart className="w-3.5 h-3.5 text-rose-500" />;
      case 'graduation':
        return <GraduationCap className="w-3.5 h-3.5 text-amber-500" />;
      default:
        return <MapPin className="w-3.5 h-3.5 text-primary-500" />;
    }
  };

  const previousEstadoRef = useRef<string | null>(null);
  const activeViajeRef = useRef<any>(null);
  const activeViajesRef = useRef<any[]>([]);
  const socketRef = useRef<Socket | null>(null);
  const presupuestoRef = useRef<any>(null);
  const skipNextAutoCalcRef = useRef<boolean>(false);
  const notifiedCotizacionIdsRef = useRef<Set<string>>(new Set());
  const notificacionesLlegadaRef = useRef<Set<string>>(new Set());
  const notificacionesLlegandoRef = useRef<Set<string>>(new Set());
  const [choferLlegandoAviso, setChoferLlegandoAviso] = useState<boolean>(false);
  const [avisoMovilModal, setAvisoMovilModal] = useState<{
    tipo: 'llegando' | 'en_puerta';
    choferNombre: string;
    autoStr: string;
  } | null>(null);

  useEffect(() => {
    if (!avisoMovilModal) return;
    const timer = setTimeout(() => {
      setAvisoMovilModal(null);
    }, 6000);
    return () => clearTimeout(timer);
  }, [avisoMovilModal]);

  const resolvedRemiseriaId = user?.cliente?.remiseriaId || activeViaje?.remiseriaId || remiseriaIdActiva || null;
  const resolvedRemiseriaIdRef = useRef<string | null>(resolvedRemiseriaId);
  useEffect(() => {
    resolvedRemiseriaIdRef.current = resolvedRemiseriaId;
    if (resolvedRemiseriaId && socketRef.current?.connected) {
      socketRef.current.emit('join_room', { remiseriaId: resolvedRemiseriaId });
    }
  }, [resolvedRemiseriaId]);

  useEffect(() => {
    presupuestoRef.current = presupuesto;
  }, [presupuesto]);

  useEffect(() => {
    activeViajesRef.current = activeViajes;
  }, [activeViajes]);

  useEffect(() => {
    activeViajeRef.current = activeViaje;
  }, [activeViaje]);

  const restaurarCotizacionDesdeId = async (cotizacionId: string) => {
    if (!cotizacionId) return;
    try {
      const res = await clienteService.getCotizacionLargaDistancia(cotizacionId);
      if (!res.success || !res.data) return;
      const cot = res.data;
      if (cot.estado === 'ACEPTADA' || cot.estado === 'CANCELADA') {
        if (cot.estado === 'CANCELADA') {
          toast.error('Esta cotización fue cancelada por la central.');
        }
        return;
      }

      const parseCoords = (raw?: string | null) => {
        if (!raw || !raw.includes(',')) return null;
        const [latStr, lonStr] = raw.split(',');
        const lat = Number(latStr);
        const lon = Number(lonStr);
        return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
      };

      const oCoords = parseCoords(cot.origenDetallado);
      const dCoords = parseCoords(cot.destinoDetallado);

      skipNextAutoCalcRef.current = Boolean(oCoords && dCoords);

      if (cot.origen) {
        setOrigen(cot.origen);
        setEditandoOrigen(false);
        setOrigenSuggestions([]);
      }
      if (oCoords) {
        setOrigenCoords(oCoords);
        setIsOrigenSelected(true);
      }
      if (cot.destino) {
        setDestino(cot.destino);
        setDestinoSuggestions([]);
      }
      if (dCoords) {
        setDestinoCoords(dCoords);
        setIsDestinoSelected(true);
      }
      if (cot.tipoServicio) {
        setTipoServicio(cot.tipoServicio);
      }
      if (typeof cot.conMascota === 'boolean') setConMascota(cot.conMascota);
      if (typeof cot.conSillaRuedas === 'boolean') setConSillaRuedas(cot.conSillaRuedas);
      if (typeof cot.conBaul === 'boolean') setConBaul(cot.conBaul);
      if (cot.observaciones) setObservaciones(cot.observaciones);
      if (cot.detalleEncargo) setDetalleEncargo(cot.detalleEncargo);
      if (cot.destinatarioNombre) setDestinatarioNombre(cot.destinatarioNombre);
      if (cot.destinatarioTelefono) setDestinatarioTelefono(cot.destinatarioTelefono);
      if (cot.mandadoPagoCompra) setMandadoPagoCompra(cot.mandadoPagoCompra as any);

      setPresupuesto({
        precio: cot.estado === 'COTIZADA' ? cot.precioAsignado ?? null : null,
        distancia: cot.distanciaKm ? `${cot.distanciaKm} km` : 'Calculada',
        tiempo: cot.tiempoEstimado ? `${cot.tiempoEstimado} min` : 'Calculado',
        esTarifaDiferenciada: false,
        esOrigenRemoto: false,
        kmAproximacion: 0,
        tienePeajes: false,
        requiereCotizacionCoordinador: true,
        esLargaDistancia: true,
        tipoServicio: (cot.tipoServicio || 'VIAJE') as TipoServicio,
        detalleEncargo: cot.detalleEncargo ?? null,
        destinatarioNombre: cot.destinatarioNombre ?? null,
        destinatarioTelefono: cot.destinatarioTelefono ?? null,
        montoCompraEstimado: cot.montoCompraEstimado ?? null,
        mandadoPagoCompra: cot.mandadoPagoCompra ?? null,
        cotizacionId: cot.id,
        cotizacionEstado: cot.estado,
        notasCoordinador: cot.notasCoordinador ?? null,
      });
      setEstadoViaje('IDLE');
    } catch {
      // Ignorar errores al restaurar cotización
    }
  };

  useEffect(() => {
    if (!user?.cliente?.id) return;
    if (typeof window === 'undefined') return;

    const params = new URLSearchParams(window.location.search);
    const cotIdParam = params.get('cotizacionId');
    if (cotIdParam) {
      restaurarCotizacionDesdeId(cotIdParam);
    }

    const onAbrirCotizacion = (ev: Event) => {
      const detail = (ev as CustomEvent<{ cotizacionId?: string }>).detail;
      if (detail?.cotizacionId) {
        restaurarCotizacionDesdeId(detail.cotizacionId);
      }
    };
    window.addEventListener('cliente-abrir-cotizacion', onAbrirCotizacion);
    return () => {
      window.removeEventListener('cliente-abrir-cotizacion', onAbrirCotizacion);
    };
  }, [user?.cliente?.id]);

  const aplicarCotizacionRespondida = (data: {
    cotizacionId?: string;
    id?: string;
    clienteId?: string | null;
    estado?: string;
    precioAsignado?: number | null;
    notasCoordinador?: string | null;
    mandadoPagoCompra?: string | null;
    tipoServicio?: string | null;
  }) => {
    const targetId = data?.cotizacionId || data?.id;
    if (!targetId) return;

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('cliente-cotizaciones-refresh'));
    }

    const currentPresupuesto = presupuestoRef.current;
    const esCotizacionActual = Boolean(
      currentPresupuesto?.cotizacionId && currentPresupuesto.cotizacionId === targetId
    );
    const esParaEsteClienteSinPresupuesto = Boolean(
      !currentPresupuesto &&
        data.clienteId &&
        user?.cliente?.id &&
        data.clienteId === user.cliente.id &&
        estadoViaje === 'IDLE'
    );

    if (!esCotizacionActual && !esParaEsteClienteSinPresupuesto) {
      return;
    }

    if (data.estado === 'COTIZADA' && typeof data.precioAsignado === 'number' && data.precioAsignado > 0) {
      if (esCotizacionActual) {
        setPresupuesto((prev: any) =>
          prev && prev.cotizacionId === targetId
            ? {
                ...prev,
                precio: data.precioAsignado,
                cotizacionEstado: 'COTIZADA',
                notasCoordinador: data.notasCoordinador ?? prev.notasCoordinador ?? null,
                mandadoPagoCompra: data.mandadoPagoCompra ?? prev.mandadoPagoCompra ?? null,
              }
            : prev
        );
      } else {
        restaurarCotizacionDesdeId(targetId);
      }

      if (!notifiedCotizacionIdsRef.current.has(targetId)) {
        notifiedCotizacionIdsRef.current.add(targetId);
        reproducirAlertaLlegando();
        const tipoSrv = currentPresupuesto?.tipoServicio || data.tipoServicio;
        const etiqueta =
          tipoSrv === 'ENVIO'
            ? 'envío'
            : tipoSrv === 'MANDADO'
            ? 'mandado'
            : 'viaje';
        toast.success(
          `¡Precio confirmado! Tu ${etiqueta} sale $${Number(data.precioAsignado).toLocaleString('es-AR')}`,
          { duration: 7000, icon: '💰' }
        );
      }
    } else if (data.estado === 'CANCELADA') {
      if (esCotizacionActual) {
        setPresupuesto((prev: any) =>
          prev && prev.cotizacionId === targetId
            ? {
                ...prev,
                cotizacionEstado: 'CANCELADA',
                notasCoordinador: data.notasCoordinador ?? prev.notasCoordinador ?? null,
              }
            : prev
        );
      }

      const cancelKey = `${targetId}-cancel`;
      if (!notifiedCotizacionIdsRef.current.has(cancelKey)) {
        notifiedCotizacionIdsRef.current.add(cancelKey);
        toast.error('La cotización de larga distancia fue cancelada por la coordinación.', {
          duration: 6000,
        });
      }
    }
  };

  const aplicarCotizacionRespondidaRef = useRef(aplicarCotizacionRespondida);
  useEffect(() => {
    aplicarCotizacionRespondidaRef.current = aplicarCotizacionRespondida;
  });

  const notificarLlegadaChofer = (viajeInfo?: any) => {
    const viajeTarget = viajeInfo || activeViajeRef.current;
    const vId = viajeTarget?.id;
    if (vId) {
      if (notificacionesLlegadaRef.current.has(vId)) {
        return; // DEDUPLICADO: ya se mostró notificación de llegada
      }
      notificacionesLlegadaRef.current.add(vId);
    }
    previousEstadoRef.current = 'EN_CAMINO';

    reproducirAlertaLlegada();
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([200, 100, 200]);
      } catch {}
    }
    const choferNombre = viajeTarget?.chofer?.nombre || activeViajeRef.current?.chofer?.nombre || 'El chofer';
    const vehiculo = viajeTarget?.vehiculo || viajeTarget?.chofer?.vehiculo || activeViajeRef.current?.vehiculo || activeViajeRef.current?.chofer?.vehiculo;
    const autoStr = vehiculo ? ` (${vehiculo.marca} ${vehiculo.modelo} - ${vehiculo.patente})` : '';

    if (getVozClienteHabilitada()) {
      const textoVoz = vehiculo
        ? `Tu remís ya está en la puerta. Te espera ${choferNombre}, en ${vehiculo.marca} ${vehiculo.modelo}.`
        : `Tu remís ya está en la puerta. Te espera ${choferNombre}.`;
      setTimeout(() => {
        hablarTextoCliente(textoVoz);
      }, 650);
    }

    setAvisoMovilModal({
      tipo: 'en_puerta',
      choferNombre,
      autoStr,
    });

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification('¡Tu remís ha llegado!', {
          body: `${choferNombre}${autoStr} está esperándote afuera en la puerta.`,
          icon: '/favicon.ico',
        });
      } catch {}
    }
  };

  const notificarChoferLlegando = (viajeInfo?: any) => {
    const viajeTarget = viajeInfo || activeViajeRef.current;
    const vId = viajeTarget?.id;
    if (vId) {
      if (notificacionesLlegandoRef.current.has(vId)) {
        return; // DEDUPLICADO: ya se mostró aviso de que está llegando
      }
      notificacionesLlegandoRef.current.add(vId);
    }

    setChoferLlegandoAviso(true);
    reproducirAlertaLlegando();
    const choferNombre = viajeTarget?.chofer?.nombre || activeViajeRef.current?.chofer?.nombre || 'El chofer';
    const vehiculo = viajeTarget?.vehiculo || viajeTarget?.chofer?.vehiculo || activeViajeRef.current?.vehiculo || activeViajeRef.current?.chofer?.vehiculo;
    const autoStr = vehiculo ? ` (${vehiculo.marca} ${vehiculo.modelo} - ${vehiculo.patente})` : '';

    setAvisoMovilModal({
      tipo: 'llegando',
      choferNombre,
      autoStr,
    });

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification('¡Tu remís está llegando!', {
          body: `${choferNombre}${autoStr} está a pocas cuadras de tu ubicación.`,
          icon: '/favicon.ico',
        });
      } catch {}
    }
  };

  // Conexión WebSocket para notificaciones inmediatas en tiempo real
  useEffect(() => {
    const socketUrl = getSocketUrl();
    const socket: Socket = io(socketUrl, {
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 10000,
      timeout: 15000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      const remId =
        resolvedRemiseriaIdRef.current ||
        userRef.current?.cliente?.remiseriaId ||
        activeViajeRef.current?.remiseriaId;
      if (remId) {
        socket.emit('join_room', { remiseriaId: remId });
      }
      if (activeViajeRef.current) {
        buscarViajeActivo();
      }
    });

    const handleNetworkOnline = () => {
      if (!socket.connected) {
        socket.connect();
      }
      if (activeViajeRef.current) {
        buscarViajeActivo();
      }
    };
    window.addEventListener('online', handleNetworkOnline);

    // Cargar estado operativo de la remisería
    remiseriaService.getActiva().then((res) => {
      if (res.success && res.data) {
        if (res.data.id) {
          setRemiseriaIdActiva(res.data.id);
          if (socket.connected) {
            socket.emit('join_room', { remiseriaId: res.data.id });
          }
        }
        if (res.data.estadoOperativo) {
          setEstadoAgencia(res.data.estadoOperativo);
        } else if (res.data.agenciaAbierta !== undefined) {
          setEstadoAgencia({
            abierta: res.data.agenciaAbierta,
            mensaje: res.data.mensajeCierre || undefined
          });
        }
      }
    }).catch(() => {});

    // Escuchar actualizaciones de cuenta corriente habilitada/deshabilitada por el dueño en vivo
    socket.on('cliente_cuenta_corriente_actualizada', (data: any) => {
      const currentUser = userRef.current;
      if (currentUser?.cliente && data?.clienteId === currentUser.cliente.id) {
        const estabaHabilitada = Boolean(currentUser.cliente.cuentaCorrienteHabilitada);
        const nuevaHabilitada = Boolean(data.cuentaCorrienteHabilitada);
        updateUser({
          ...currentUser,
          cliente: {
            ...currentUser.cliente,
            cuentaCorrienteHabilitada: nuevaHabilitada,
            limiteCuentaCorriente: data.limiteCuentaCorriente ?? currentUser.cliente.limiteCuentaCorriente,
            saldoCuentaCorriente: data.saldoCuentaCorriente ?? currentUser.cliente.saldoCuentaCorriente,
            tipoTarifa: data.tipoTarifa ?? currentUser.cliente.tipoTarifa,
            tarifaValorKm: data.tarifaValorKm ?? currentUser.cliente.tarifaValorKm,
            tarifaPrecioTramo: data.tarifaPrecioTramo ?? currentUser.cliente.tarifaPrecioTramo,
            tarifaValorHoraEspera: data.tarifaValorHoraEspera ?? currentUser.cliente.tarifaValorHoraEspera,
          },
        });
        if (!estabaHabilitada && nuevaHabilitada) {
          toast.success('🏛️ ¡Tu Cuenta Corriente fue habilitada! Ya podés elegirla como método de pago.', {
            duration: 6000,
          });
        } else if (estabaHabilitada && !nuevaHabilitada) {
          setMetodoPago((prev) => (prev === 'CUENTA_CORRIENTE' ? 'EFECTIVO' : prev));
        }
      }
    });

    // Escuchar actualizaciones de apertura/cierre de la agencia en vivo
    socket.on('agencia_estado_actualizado', (data: any) => {
      if (data?.estadoOperativo) {
        setEstadoAgencia(data.estadoOperativo);
        if (!data.estadoOperativo.abierta) {
          toast(data.estadoOperativo.mensaje || 'La agencia permanecerá cerrada por horario especial.', {
            icon: '⛔',
            duration: 6000
          });
        }
      }
    });

    socket.on('viaje_estado_actualizado', (data: { viajeId: string; estado: string; mensaje?: string; choferNombre?: string; vehiculo?: any; viaje?: any; choferFinalizandoViajeAnterior?: boolean }) => {
      const matchedViaje =
        activeViajesRef.current.find((v) => v.id === data.viajeId) ||
        (activeViajeRef.current?.id === data.viajeId ? activeViajeRef.current : null);
      if (!matchedViaje) return;

      const isSelected = activeViajeRef.current?.id === data.viajeId;
      const totalVeh = matchedViaje.cantidadVehiculos || activeViajesRef.current.length || 1;
      const autoLabel = totalVeh > 1 ? `Auto ${matchedViaje.vehiculoNumero || 1}/${totalVeh}: ` : '';

      if (data.estado === 'ACEPTADO') {
        const updatedViaje = {
          ...matchedViaje,
          estado: 'ACEPTADO',
          ...(data.viaje || {}),
          ...(data.choferFinalizandoViajeAnterior !== undefined
            ? { choferFinalizandoViajeAnterior: data.choferFinalizandoViajeAnterior }
            : {}),
        };
        setActiveViajes((prev) =>
          prev.length > 0
            ? prev.map((v) => (v.id === data.viajeId ? updatedViaje : v))
            : [updatedViaje]
        );
        if (isSelected) {
          previousEstadoRef.current = 'ACEPTADO';
          setEstadoViaje('ACEPTADO');
          activeViajeRef.current = updatedViaje;
          setActiveViaje(updatedViaje);
          const vLat = updatedViaje.vehiculo?.latitud ?? updatedViaje.chofer?.vehiculo?.latitud;
          const vLon = updatedViaje.vehiculo?.longitud ?? updatedViaje.chofer?.vehiculo?.longitud;
          if (typeof vLat === 'number' && typeof vLon === 'number') {
            setChoferLiveCoords([vLat, vLon]);
          }
        }

        const choferNombre = data.choferNombre || (updatedViaje.chofer ? `${updatedViaje.chofer.nombre} ${updatedViaje.chofer.apellido || ''}`.trim() : 'Conductor');
        const vehiculoObj = data.vehiculo || updatedViaje.vehiculo || updatedViaje.chofer?.vehiculo;
        const marcaAuto = vehiculoObj?.marca || 'Vehículo';
        const modeloAuto = vehiculoObj?.modelo || '';
        const colorAuto = vehiculoObj?.color || '';
        const patenteAuto = vehiculoObj?.patente || '';
        const colorStr = colorAuto ? ` - Color ${colorAuto}` : '';
        const patenteStr = patenteAuto ? ` (Patente ${patenteAuto})` : '';
        const msjAviso = `🚕 ${autoLabel}¡Viaje aceptado por ${choferNombre}! Auto: ${marcaAuto} ${modeloAuto}${colorStr}${patenteStr}`;

        toast.success(data.mensaje || msjAviso, {
          duration: 8000,
          icon: '🚗',
          style: {
            background: '#065f46',
            color: '#ffffff',
            fontWeight: 'bold',
            borderRadius: '16px',
            padding: '14px',
            fontSize: '13px'
          }
        });

        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification(`${autoLabel}¡Viaje aceptado por ${choferNombre}!`, {
              body: `${marcaAuto} ${modeloAuto}${colorStr} - Patente: ${patenteAuto || 'Asignada'}`,
              icon: '/favicon.ico',
            });
          } catch {}
        }
      } else if (data.estado === 'EN_CAMINO') {
        const updatedViaje = { ...matchedViaje, estado: 'EN_CAMINO', ...(data.viaje || {}) };
        setActiveViajes((prev) => prev.map((v) => (v.id === data.viajeId ? updatedViaje : v)));
        notificarLlegadaChofer(updatedViaje);
        if (isSelected) {
          previousEstadoRef.current = 'EN_CAMINO';
          setEstadoViaje('EN_CAMINO');
          setActiveViaje(updatedViaje);
        }
      } else if (data.estado === 'COMPLETADO') {
        const vCompletado = { ...matchedViaje, ...(data.viaje || {}), estado: 'COMPLETADO' };
        setViajeParaCalificar(vCompletado);
        setIsRatingModalOpen(true);
        toast.success(`${autoLabel}¡Viaje finalizado! Por favor califica el servicio.`);
        const restantes = activeViajesRef.current.filter((v) => v.id !== data.viajeId);
        if (restantes.length > 0) {
          aplicarListaViajesActivos(restantes, isSelected ? restantes[0].id : activeViajeRef.current?.id);
        } else {
          resetRequestState();
        }
      } else if (data.estado === 'IMPAGO') {
        // El chofer registró el viaje como no pagado: deja de estar activo
        const restantes = activeViajesRef.current.filter((v) => v.id !== data.viajeId);
        if (restantes.length > 0) {
          aplicarListaViajesActivos(restantes, isSelected ? restantes[0].id : activeViajeRef.current?.id);
        } else {
          resetRequestState();
        }
      } else if (data.estado === 'CANCELADO') {
        reproducirAlertaCancelacion();
        toast.error(data.mensaje || `${autoLabel}El viaje fue cancelado.`);
        const restantes = activeViajesRef.current.filter((v) => v.id !== data.viajeId);
        if (restantes.length > 0) {
          aplicarListaViajesActivos(restantes, isSelected ? restantes[0].id : activeViajeRef.current?.id);
        } else {
          resetRequestState();
        }
      } else if (data.estado === 'EN_CURSO') {
        const updatedViaje = { ...matchedViaje, estado: 'EN_CURSO', ...(data.viaje || {}) };
        setActiveViajes((prev) => prev.map((v) => (v.id === data.viajeId ? updatedViaje : v)));
        if (isSelected) {
          setEstadoViaje('EN_CURSO');
          setActiveViaje(updatedViaje);
        }
      }
    });

    // Escucha movimiento GPS en tiempo real del móvil asignado al viaje del cliente
    socket.on('vehiculo_movido', (data: any) => {
      const currentViaje = activeViajeRef.current;
      if (!currentViaje) return;
      const assignedChoferId = currentViaje.choferId || currentViaje.chofer?.id;
      const assignedVehiculoId = currentViaje.vehiculoId || currentViaje.vehiculo?.id || currentViaje.chofer?.vehiculo?.id;
      const matchesDriver = assignedChoferId && (data.choferId === assignedChoferId || data.id === assignedChoferId);
      const matchesVehicle = assignedVehiculoId && (data.vehiculoId === assignedVehiculoId || data.id === assignedVehiculoId);

      if ((matchesDriver || matchesVehicle) && data.ubicacion && typeof data.ubicacion.lat === 'number' && typeof data.ubicacion.lng === 'number') {
        setChoferLiveCoords([data.ubicacion.lat, data.ubicacion.lng]);
      }
    });

    // Escucha aviso de que el chofer está llegando a pocas cuadras
    socket.on('chofer_llegando', (data: any) => {
      const matched = activeViajesRef.current.find((v) => v.id === data.viajeId) || (activeViajeRef.current?.id === data.viajeId ? activeViajeRef.current : null);
      if (matched) {
        notificarChoferLlegando(data.viaje || matched);
      }
    });

    // Escucha cancelación con sonido y motivo
    socket.on('viaje_cancelado', (data: any) => {
      const matched = activeViajesRef.current.find((v) => v.id === data.viajeId) || (activeViajeRef.current?.id === data.viajeId ? activeViajeRef.current : null);
      if (matched) {
        reproducirAlertaCancelacion();
        const totalVeh = matched.cantidadVehiculos || activeViajesRef.current.length || 1;
        const autoLabel = totalVeh > 1 ? `Auto ${matched.vehiculoNumero || 1}/${totalVeh}: ` : '';
        toast.error(`${autoLabel}Viaje cancelado. ${data.motivo ? `Motivo: ${data.motivo}` : ''}`);
        const restantes = activeViajesRef.current.filter((v) => v.id !== data.viajeId);
        if (restantes.length > 0) {
          const isSelected = activeViajeRef.current?.id === data.viajeId;
          aplicarListaViajesActivos(restantes, isSelected ? restantes[0].id : activeViajeRef.current?.id);
        } else {
          resetRequestState();
        }
      }
    });

    // Escucha respuesta del coordinador para viajes >= 20 km
    socket.on('cotizacion_larga_distancia_respondida', (data: any) => {
      aplicarCotizacionRespondidaRef.current(data);
    });

    // Escucha actualización de espera (botón de espera del chofer)
    socket.on('espera_actualizada', (data: any) => {
      if (activeViajeRef.current && data.viajeId === activeViajeRef.current.id) {
        setActiveViaje((prev: any) => ({
          ...prev,
          enEspera: data.enEspera,
          inicioEsperaActual: data.inicioEsperaActual,
          tiempoEsperaSegundos: data.tiempoEsperaSegundos,
          costoEspera: data.costoEspera,
          precio: data.nuevoPrecio || prev?.precio
        }));
      }
    });

    // Escucha nueva parada agregada dinámicamente
    socket.on('parada_agregada', (data: any) => {
      if (activeViajeRef.current && data.viajeId === activeViajeRef.current.id) {
        setActiveViaje((prev: any) => ({
          ...prev,
          paradas: data.paradas,
          precio: data.nuevoPrecio || prev?.precio
        }));
        toast.success('Nueva parada agregada al itinerario');
      }
    });

    return () => {
      window.removeEventListener('online', handleNetworkOnline);
      socketRef.current = null;
      socket.disconnect();
    };
  }, []);

  // Polling de respaldo cada 5s cuando hay una cotización >= 20 km pendiente de precio
  useEffect(() => {
    if (estadoViaje !== 'IDLE') return;
    if (!user?.cliente?.id) return;
    const cotId = presupuesto?.cotizacionId;
    if (!presupuesto?.requiereCotizacionCoordinador || !cotId) return;
    if (presupuesto?.cotizacionEstado === 'COTIZADA' || presupuesto?.cotizacionEstado === 'CANCELADA') {
      return;
    }

    const consultarCotizacion = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await clienteService.getCotizacionLargaDistancia(cotId);
        if (res.success && res.data) {
          aplicarCotizacionRespondidaRef.current({
            cotizacionId: res.data.id,
            estado: res.data.estado,
            precioAsignado: res.data.precioAsignado,
            notasCoordinador: res.data.notasCoordinador,
            mandadoPagoCompra: res.data.mandadoPagoCompra,
          });
        }
      } catch {
        // Ignorar fallos transitorios en polling de respaldo
      }
    };

    const interval = setInterval(consultarCotizacion, 5000);
    return () => clearInterval(interval);
  }, [
    estadoViaje,
    user?.cliente?.id,
    presupuesto?.requiereCotizacionCoordinador,
    presupuesto?.cotizacionId,
    presupuesto?.cotizacionEstado,
  ]);

  const [disponibilidad, setDisponibilidad] = useState<{
    hayAutosDisponibles: boolean;
    autosDisponibles: number;
    autosEnViaje: number;
    choferesConectados: number;
    totalVehiculosActivos: number;
    viajesPendientes: number;
    todosOcupados: boolean;
    demoraMin: number | null;
    demoraMax: number | null;
    choferesFemeninoOnline?: number;
    autosDisponiblesFemenino?: number;
    choferesMasculinoOnline?: number;
    autosDisponiblesMasculino?: number;
    choferesMascotasOnline?: number;
    autosDisponiblesMascotas?: number;
    choferesSillaRuedasOnline?: number;
    autosDisponiblesSillaRuedas?: number;
    choferesBaulOnline?: number;
    autosDisponiblesBaul?: number;
  } | null>(null);

  useEffect(() => {
    if (user?.cliente?.preferenciaSexoChofer) {
      setPreferenciaSexoChofer(
        user.cliente.preferenciaSexoChofer as 'INDISTINTO' | 'FEMENINO' | 'MASCULINO'
      );
    }
  }, [user?.cliente?.preferenciaSexoChofer]);

  // Al pasar al paso 2 (cotización/confirmación), llevar suavemente al inicio para evitar scroll
  const hayPresupuesto = Boolean(presupuesto);
  useEffect(() => {
    if (estadoViaje === 'IDLE' && (isCalculando || hayPresupuesto)) {
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, [estadoViaje, isCalculando, hayPresupuesto]);

  const cargarDisponibilidad = async (coords?: { lat: number; lon: number } | null) => {
    try {
      const res = await clienteService.getDisponibilidad(coords ?? origenCoords);
      if (res.success && res.data) {
        setDisponibilidad(res.data);
      }
    } catch (error) {
      console.error('Error consultando disponibilidad:', error);
    }
  };

  useEffect(() => {
    if (!user || activeViajeRef.current) return;
    if (origenCoords) {
      cargarDisponibilidad(origenCoords);
    }
  }, [origenCoords?.lat, origenCoords?.lon]);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.rol !== 'CLIENTE') {
      router.replace('/cliente/login');
      return;
    }
    buscarViajeActivo().finally(() => setCargandoViajeInicial(false));
    cargarDisponibilidad();

    const refrescarPerfilCliente = async () => {
      try {
        const res = await clienteService.getProfile();
        const currentUser = userRef.current;
        if (res.success && res.data && currentUser) {
          const { user: _nestedUser, ...freshCliente } = res.data as any;
          const prevCC = Boolean(currentUser.cliente?.cuentaCorrienteHabilitada);
          const nextCC = Boolean(freshCliente.cuentaCorrienteHabilitada);
          const prevSaldo = Number(currentUser.cliente?.saldoCuentaCorriente || 0);
          const nextSaldo = Number(freshCliente.saldoCuentaCorriente || 0);
          const prevTipoTarifa = currentUser.cliente?.tipoTarifa;
          const nextTipoTarifa = freshCliente.tipoTarifa;
          const prevAdminsJson = JSON.stringify(currentUser.cliente?.empresasAdministradas || []);
          const nextAdminsJson = JSON.stringify(freshCliente.empresasAdministradas || []);
          const prevAutJson = JSON.stringify(currentUser.cliente?.empresasAutorizadas || []);
          const nextAutJson = JSON.stringify(freshCliente.empresasAutorizadas || []);
          if (
            prevCC !== nextCC ||
            prevSaldo !== nextSaldo ||
            prevTipoTarifa !== nextTipoTarifa ||
            prevAdminsJson !== nextAdminsJson ||
            prevAutJson !== nextAutJson
          ) {
            updateUser({
              ...currentUser,
              cliente: {
                ...(currentUser.cliente || {}),
                ...freshCliente,
              },
            });
          }
        }
      } catch {}
    };

    refrescarPerfilCliente();
    const handleFocusRefresh = () => {
      if (document.visibilityState === 'visible') {
        refrescarPerfilCliente();
        if (activeViajeRef.current) {
          buscarViajeActivo();
        } else {
          cargarDisponibilidad();
        }
      }
    };
    window.addEventListener('focus', refrescarPerfilCliente);
    document.addEventListener('visibilitychange', handleFocusRefresh);

    // Disponibilidad de flota cada 30s solo si la pestaña está visible y no está en medio de un viaje
    // (con miles de pasajeros con la app abierta, cada 12s cargaba de más al servidor)
    const dispInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (activeViajeRef.current) return;
      cargarDisponibilidad();
    }, 30000);
    return () => {
      clearInterval(dispInterval);
      window.removeEventListener('focus', refrescarPerfilCliente);
      document.removeEventListener('visibilitychange', handleFocusRefresh);
    };
  }, [user?.id, authLoading, router]);

  // El refresco periódico no trae la foto del chofer: se conserva la que ya se tenía del mismo chofer
  const conservarFotoChofer = (v: any) => {
    if (!v?.chofer || v.chofer.fotoUrl) return v;
    const previo = activeViajesRef.current.find((p) => p.id === v.id) ||
      (activeViajeRef.current?.id === v.id ? activeViajeRef.current : null);
    const fotoPrevia = previo?.chofer?.id === v.chofer.id ? previo.chofer.fotoUrl : null;
    return fotoPrevia ? { ...v, chofer: { ...v.chofer, fotoUrl: fotoPrevia } } : v;
  };

  const aplicarListaViajesActivos = (lista: any[], preferId?: string) => {
    const ordenados = lista
      .map(conservarFotoChofer)
      .sort((a, b) => (a.vehiculoNumero || 1) - (b.vehiculoNumero || 1));
    activeViajesRef.current = ordenados;
    setActiveViajes(ordenados);

    if (ordenados.length === 0) {
      resetRequestState();
      return;
    }

    const objetivo =
      (preferId ? ordenados.find((v) => v.id === preferId) : null) ||
      (activeViajeRef.current ? ordenados.find((v) => v.id === activeViajeRef.current.id) : null) ||
      ordenados[0];

    actualizarEstadoSegunViaje(objetivo);
  };

  // Recordar si hay viaje en curso, para la próxima vez que se entre a esta pantalla
  useEffect(() => {
    if (!cargandoViajeInicial) memoriaSesion.hayViajeActivo = estadoViaje !== 'IDLE';
  }, [estadoViaje, cargandoViajeInicial]);

  const buscarViajeActivo = async () => {
    try {
      const res = await clienteService.getViajes();
      if (res.success && res.data) {
        const activos = res.data.filter((v: any) => 
          ['PENDIENTE', 'ACEPTADO', 'EN_CAMINO', 'EN_CURSO'].includes(v.estado)
        );
        if (activos.length > 0) {
          aplicarListaViajesActivos(activos);
        }
      }
    } catch (error) {
      console.error('Error buscando viajes activos:', error);
    }
  };

  const actualizarEstadoSegunViaje = (viaje: any) => {
    const mismoViaje = activeViajeRef.current?.id === viaje.id;
    const estadoAnterior = mismoViaje ? previousEstadoRef.current : null;
    previousEstadoRef.current = viaje.estado;
    activeViajeRef.current = viaje;
    setActiveViaje(viaje);

    const vLat = viaje.vehiculo?.latitud ?? viaje.chofer?.vehiculo?.latitud;
    const vLon = viaje.vehiculo?.longitud ?? viaje.chofer?.vehiculo?.longitud;
    if (typeof vLat === 'number' && typeof vLon === 'number') {
      setChoferLiveCoords((prev) => (mismoViaje && prev ? prev : [vLat, vLon]));
    } else if (!mismoViaje) {
      setChoferLiveCoords(null);
    }

    if (viaje.estado === 'PENDIENTE') {
      setEstadoViaje('BUSCANDO');
    } else if (viaje.estado === 'ACEPTADO') {
      setEstadoViaje('ACEPTADO');
    } else if (viaje.estado === 'EN_CAMINO') {
      setEstadoViaje('EN_CAMINO');
      if (estadoAnterior && estadoAnterior !== 'EN_CAMINO') {
        notificarLlegadaChofer(viaje);
      }
    } else if (viaje.estado === 'EN_CURSO') {
      setEstadoViaje('EN_CURSO');
    }
  };

  // Polling único de respaldo de los viajes activos cada 7s (los cambios llegan al instante vía Socket.IO)
  // Se pausa si la pantalla está oculta y sincroniza al volver visible o al reconectar 4G
  useEffect(() => {
    const viajeId = activeViaje?.id;
    if (!viajeId) return;

    const interval = setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        // Si ya tenemos la foto de cada chofer asignado, no se vuelve a descargar cada 7 s
        const seguidos = activeViajesRef.current.length > 0 ? activeViajesRef.current : [activeViajeRef.current];
        const yaTieneFotos = seguidos.every((v: any) => !v?.chofer || Boolean(v.chofer.fotoUrl));
        const res = await clienteService.getViajes({ sinFotoChofer: yaTieneFotos });
        if (res.success && res.data) {
          const trackedIds = new Set(
            activeViajesRef.current.length > 0
              ? activeViajesRef.current.map((v) => v.id)
              : [viajeId]
          );

          const activosEnServidor = res.data.filter((v: any) =>
            ['PENDIENTE', 'ACEPTADO', 'EN_CAMINO', 'EN_CURSO'].includes(v.estado)
          );

          // Revisar si alguno de los viajes que seguíamos terminó o se canceló
          for (const tId of Array.from(trackedIds)) {
            const vSrv = res.data.find((v: any) => v.id === tId);
            if (!vSrv) continue;
            if (vSrv.estado === 'COMPLETADO') {
              setViajeParaCalificar(vSrv);
              setIsRatingModalOpen(true);
              toast.success('¡Viaje finalizado! Por favor califica tu experiencia.');
            } else if (vSrv.estado === 'CANCELADO') {
              toast.error('Un viaje de tu solicitud fue cancelado.');
            }
          }

          if (activosEnServidor.length > 0) {
            aplicarListaViajesActivos(activosEnServidor);
          } else {
            resetRequestState();
          }
        }
      } catch (error) {
        console.error('Error en polling de viaje:', error);
      }
    }, 7000);

    return () => clearInterval(interval);
  }, [activeViaje?.id]);

  const resetRequestState = () => {
    setActiveViajes([]);
    activeViajesRef.current = [];
    setActiveViaje(null);
    activeViajeRef.current = null;
    setEstadoViaje('IDLE');
    setChoferLiveCoords(null);
    setPresupuesto(null);
    setOrigen('');
    setDestino('');
    setParadas([]);
    setOrigenCoords(null);
    setDestinoCoords(null);
    setIsOrigenSelected(false);
    setIsDestinoSelected(false);
    setEditandoOrigen(false);
    gpsAutoIntentadoRef.current = false;
    origenEditadoManualRef.current = false;
    setObservaciones('');
    setCantidadPasajeros(1);
    setChoferLlegandoAviso(false);
    notificacionesLlegadaRef.current.clear();
    notificacionesLlegandoRef.current.clear();
    previousEstadoRef.current = null;
  };

  // Autocompletado de dirección de origen
  useEffect(() => {
    if (isOrigenSelected || !origen || origen.length < 3) {
      setOrigenSuggestions([]);
      return;
    }
    let cancelado = false;
    const delayDebounceFn = setTimeout(async () => {
      try {
        const res = await clienteService.buscarSugerencias(origen, 'origen');
        if (!cancelado && res.success && res.data) {
          setOrigenSuggestions(res.data);
        }
      } catch (err) {}
    }, 400);

    return () => {
      cancelado = true;
      clearTimeout(delayDebounceFn);
    };
  }, [origen, isOrigenSelected]);

  // Autocompletado de dirección de destino
  useEffect(() => {
    if (isDestinoSelected || !destino || destino.length < 3) {
      setDestinoSuggestions([]);
      return;
    }
    let cancelado = false;
    const delayDebounceFn = setTimeout(async () => {
      try {
        const res = await clienteService.buscarSugerencias(destino, 'destino');
        if (!cancelado && res.success && res.data) {
          setDestinoSuggestions(res.data);
        }
      } catch (err) {}
    }, 400);

    return () => {
      cancelado = true;
      clearTimeout(delayDebounceFn);
    };
  }, [destino, isDestinoSelected]);

  // Autocompletado de dirección para la parada en curso con búsqueda en Maps
  useEffect(() => {
    if (!isAddStopModalOpen || isNuevaParadaSelected || !nuevaParadaDireccion || nuevaParadaDireccion.length < 3) {
      setNuevaParadaSuggestions([]);
      setIsSearchingParada(false);
      return;
    }

    setIsSearchingParada(true);
    const delayDebounceFn = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.geocode(nuevaParadaDireccion);
        if (res.success && Array.isArray(res.data)) {
          setNuevaParadaSuggestions(res.data);
        } else {
          setNuevaParadaSuggestions([]);
        }
      } catch (err) {
        setNuevaParadaSuggestions([]);
      } finally {
        setIsSearchingParada(false);
      }
    }, 350);

    return () => clearTimeout(delayDebounceFn);
  }, [nuevaParadaDireccion, isNuevaParadaSelected, isAddStopModalOpen]);

  // Al tocar una sugerencia: las de Google traen las coordenadas recién ahora (una sola consulta paga)
  const elegirSugerencia = async (campo: 'origen' | 'destino', s: any) => {
    if (campo === 'origen') setOrigenSuggestions([]);
    else setDestinoSuggestions([]);
    const completa = await clienteService.completarSugerencia(s, campo);
    if (!completa) {
      toast.error('No pudimos ubicar esa dirección. Probá con otra o marcala en el mapa.');
      return;
    }
    if (campo === 'origen') handleSelectOrigen(completa);
    else handleSelectDestino(completa);
  };

  const handleSelectOrigen = (s: any) => {
    origenEditadoManualRef.current = true;
    const lat = parseFloat(s.lat);
    const lon = parseFloat(s.lon);
    setIsOrigenSelected(true);
    setOrigen(s.display_name);
    setOrigenCoords(Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null);
    setOrigenGps(null);
    setPrecisionGps(null);
    setEditandoAltura(false);
    setOrigenSuggestions([]);
    setEditandoOrigen(false);
    setPresupuesto(null);
  };

  // Elegir una dirección reciente: si el viaje guardó las coordenadas se usan directo
  const aplicarReciente = async (campo: 'origen' | 'destino', r: DireccionReciente) => {
    setCampoEnfocado(null);
    if (campo === 'origen') {
      origenEditadoManualRef.current = true;
    }
    let lat = r.lat;
    let lon = r.lon;
    if (lat === null || lon === null) {
      try {
        const res = await coordinadorDashboardService.geocode(r.direccion);
        if (res.success && res.data && res.data[0]) {
          lat = parseFloat(res.data[0].lat);
          lon = parseFloat(res.data[0].lon);
        }
      } catch {}
    }
    const latNum = typeof lat === 'number' ? lat : parseFloat(String(lat ?? ''));
    const lonNum = typeof lon === 'number' ? lon : parseFloat(String(lon ?? ''));
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) {
      if (campo === 'origen') {
        setOrigen(r.direccion);
        setIsOrigenSelected(false);
        setOrigenCoords(null);
        setEditandoOrigen(true);
      } else {
        setDestino(r.direccion);
        setIsDestinoSelected(false);
        setDestinoCoords(null);
      }
      setPresupuesto(null);
      toast.error('No pudimos ubicar esa dirección reciente. Elegí una opción de la lista o marcala en el mapa.');
      return;
    }
    const item = { display_name: r.direccion, lat: String(latNum), lon: String(lonNum) };
    if (campo === 'origen') {
      handleSelectOrigen(item);
    } else {
      handleSelectDestino(item);
    }
  };

  const confirmarPuntoMapa = ({ punto, dir, texto }: { punto: { lat: number; lon: number }; dir: DireccionGps | null; texto: string }) => {
    if (ajustandoPunto === 'origen') {
      const ajustandoGpsActual = Boolean(origenGps) && !origenEditadoManualRef.current;
      origenEditadoManualRef.current = true;
      setOrigen(texto);
      setOrigenCoords(punto);
      setOrigenGps(dir);
      setPrecisionGps(null);
      setIsOrigenSelected(true);
      setEditandoOrigen(false);
      setEditandoAltura(false);
      setOrigenSuggestions([]);
      if (ajustandoGpsActual) {
        guardarUltimaUbicacion({ ...punto, precisionM: 0 }, dir, texto);
      }
    } else {
      setDestino(texto);
      setDestinoCoords(punto);
      setIsDestinoSelected(true);
      setDestinoSuggestions([]);
    }
    setPresupuesto(null);
    setAjustandoPunto(null);
  };

  const handleSelectDestino = (s: any) => {
    const lat = parseFloat(s.lat);
    const lon = parseFloat(s.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setIsDestinoSelected(false);
      setDestinoCoords(null);
      toast.error('No pudimos obtener las coordenadas de esa dirección. Elegí otra de la lista o marcala en el mapa.');
      return;
    }
    setIsDestinoSelected(true);
    setDestino(s.display_name);
    setDestinoCoords({ lat, lon });
    setDestinoSuggestions([]);
    setPresupuesto(null);
  };

  const construirPresupuestoDesdeCalculo = (data: any) => {
    const requiereCotizacion = Boolean(data.requiereCotizacionCoordinador);
    if (
      requiereCotizacion &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      subscribeToPushNotifications().catch(() => {});
    }

    const yaCotizada =
      requiereCotizacion &&
      data.estado === 'COTIZADA' &&
      typeof data.precioEstimado === 'number' &&
      data.precioEstimado > 0;

    return {
      precio: yaCotizada ? data.precioEstimado : requiereCotizacion ? null : data.precioEstimado,
      distancia: data.distanciaViaje
        ? `${data.distanciaViaje} km`
        : data.distancia
          ? `${data.distancia} km`
          : 'Calculada',
      tiempo: data.tiempoEstimado ? `${data.tiempoEstimado} min` : '10-15 min',
      esTarifaDiferenciada: data.esTarifaDiferenciada,
      esOrigenRemoto: Boolean(data.esOrigenRemoto),
      kmAproximacion: Number(data.kmAproximacion || 0),
      tienePeajes: Boolean(data.tienePeajes),
      requiereCotizacionCoordinador: requiereCotizacion,
      esLargaDistancia: Boolean(data.esLargaDistancia ?? requiereCotizacion),
      tipoServicio: (data.tipoServicio || tipoServicio) as TipoServicio,
      detalleEncargo: tipoServicio !== 'VIAJE' ? detalleEncargo.trim() : null,
      destinatarioNombre: tipoServicio === 'ENVIO' ? destinatarioNombre.trim() || null : null,
      destinatarioTelefono: tipoServicio === 'ENVIO' ? destinatarioTelefono.trim() || null : null,
      montoCompraEstimado:
        tipoServicio === 'MANDADO' &&
        mandadoPagoCompra !== 'PAGO_EN_COMERCIO' &&
        montoCompraEstimado.trim() !== '' &&
        Number.isFinite(Number(montoCompraEstimado))
          ? Number(montoCompraEstimado)
          : null,
      mandadoPagoCompra: tipoServicio === 'MANDADO' ? mandadoPagoCompra : null,
      cotizacionId: data.cotizacionId || null,
      cotizacionEstado: yaCotizada ? 'COTIZADA' : requiereCotizacion ? 'PENDIENTE_PRECIO' : null,
      notasCoordinador: data.notasCoordinador ?? null,
    };
  };

  const buildExtrasCalculo = () => {
    if (tipoServicio === 'VIAJE') return undefined;
    const montoNum = montoCompraEstimado.trim() !== '' ? Number(montoCompraEstimado) : undefined;
    return {
      tipoServicio,
      detalleEncargo: detalleEncargo.trim() || undefined,
      destinatarioNombre: tipoServicio === 'ENVIO' ? destinatarioNombre.trim() || undefined : undefined,
      destinatarioTelefono: tipoServicio === 'ENVIO' ? destinatarioTelefono.trim() || undefined : undefined,
      montoCompraEstimado:
        tipoServicio === 'MANDADO' &&
        mandadoPagoCompra !== 'PAGO_EN_COMERCIO' &&
        montoNum !== undefined &&
        Number.isFinite(montoNum) &&
        montoNum >= 0
          ? montoNum
          : undefined,
      mandadoPagoCompra: tipoServicio === 'MANDADO' ? mandadoPagoCompra : undefined,
    };
  };

  const origenTieneUbicacion = () =>
    tieneAlturaDireccion(
      origen,
      !origenGps || origenGps.altura || origenEditadoManualRef.current ? origenCoords : null
    );

  const paradaTieneUbicacion = (p: { direccion?: string; lat?: number | null; lon?: number | null }) =>
    tieneAlturaDireccion(p.direccion || '', p.lat != null && p.lon != null ? { lat: p.lat, lon: p.lon } : null);

  const validarAlturasParaViaje = (paradasList = paradas): boolean => {
    if (!origenTieneUbicacion()) {
      toast.error('Falta la altura del origen. Agregá el número de puerta para continuar.');
      if (origenGps && !origenGps.altura) setEditandoAltura(true);
      else setEditandoOrigen(true);
      return false;
    }
    if (!tieneAlturaDireccion(destino, destinoCoords)) {
      toast.error('Falta la altura del destino. Indicá calle y número.');
      return false;
    }
    const paradaSinAltura = paradasList.find(
      (p) => p.direccion && p.direccion.trim().length > 0 && !paradaTieneUbicacion(p)
    );
    if (paradaSinAltura) {
      toast.error('Falta la altura en una de las paradas intermedias. Indicá calle y número.');
      return false;
    }
    return true;
  };

  const recalcularConParadas = async (paradasList: any[]) => {
    if (!origen || !destino) return;
    if (!origenTieneUbicacion() || !tieneAlturaDireccion(destino, destinoCoords)) return;
    if (paradasList.some((p) => p.direccion && p.direccion.trim().length > 0 && !paradaTieneUbicacion(p))) {
      return;
    }
    setIsCalculando(true);
    try {
      const paradasPayload = paradasList
        .filter((p) => p.direccion && p.direccion.trim().length > 0)
        .map((p) => ({ direccion: p.direccion, lat: p.lat, lon: p.lon }));

      const res = await clienteService.calcularPrecio(
        origen,
        destino,
        origenCoords?.lat,
        origenCoords?.lon,
        destinoCoords?.lat,
        destinoCoords?.lon,
        paradasPayload.length > 0 ? paradasPayload : undefined,
        user?.cliente?.id,
        metodoPago,
        buildExtrasCalculo()
      );

      if (res.success && res.data) {
        setPresupuesto(construirPresupuestoDesdeCalculo(res.data));
        if (typeof window !== 'undefined' && res.data?.cotizacionId) {
          window.dispatchEvent(new Event('cliente-cotizaciones-refresh'));
        }
      }
    } catch {
      // ignore
    } finally {
      setIsCalculando(false);
    }
  };

  // Gestión de Paradas Intermedias antes de pedir
  const handleAgregarParada = () => {
    if (paradas.length >= 3) {
      toast.error('Máximo 3 paradas intermedias por viaje');
      return;
    }
    setParadas([...paradas, { direccion: '' }]);
    setParadaActivaIdx(paradas.length);
    setPresupuesto(null);
  };

  const handleEliminarParada = (index: number) => {
    const updated = paradas.filter((_, idx) => idx !== index);
    setParadas(updated);
    setParadaActivaIdx((prev) => (prev === null || prev === index ? null : prev > index ? prev - 1 : prev));
    if (origen && destino && presupuesto) {
      recalcularConParadas(updated);
    } else {
      setPresupuesto(null);
    }
  };

  const handleParadaChange = async (index: number, val: string) => {
    const updated = [...paradas];
    updated[index].direccion = val;
    updated[index].isSelected = false;
    updated[index].lat = undefined;
    updated[index].lon = undefined;
    setParadas(updated);
    setPresupuesto(null);

    if (val.length >= 3) {
      try {
        const res = await coordinadorDashboardService.geocode(val);
        if (res.success && res.data) {
          const withSug = [...paradas];
          withSug[index].suggestions = res.data;
          setParadas(withSug);
        }
      } catch {}
    }
  };

  const handleSelectParada = (index: number, suggestion: any) => {
    const updated = [...paradas];
    updated[index].direccion = suggestion.display_name;
    updated[index].lat = parseFloat(suggestion.lat);
    updated[index].lon = parseFloat(suggestion.lon);
    updated[index].isSelected = true;
    updated[index].suggestions = [];
    setParadas(updated);
    if (origen && destino) {
      recalcularConParadas(updated);
    }
  };

  const normalizarCalle = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\b(av\.?|avenida|calle|pasaje|pje\.?)\b/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const completarAlturaDesdePrincipal = (dir: DireccionGps | null): DireccionGps | null => {
    if (!dir || dir.altura || !dir.calle) return dir;
    const calleGps = normalizarCalle(dir.calle);
    if (calleGps.length < 3) return dir;

    const candidatas: string[] = [];
    if (user?.cliente?.direccion) candidatas.push(user.cliente.direccion);
    for (const f of direccionesFrecuentesList) {
      if (f?.direccion) candidatas.push(f.direccion);
    }

    for (const raw of candidatas) {
      const tramo = raw.split(',')[0]?.trim() || '';
      const m = /^(.+?)\s+(\d{1,5})(?:\b|$)/.exec(tramo);
      if (!m) continue;
      const calleGuardada = normalizarCalle(m[1]);
      if (!calleGuardada) continue;
      if (calleGuardada === calleGps || calleGuardada.includes(calleGps) || calleGps.includes(calleGuardada)) {
        return { ...dir, altura: m[2] };
      }
    }
    return dir;
  };

  const usarUbicacionActual = (silencioso = false) => {
    if (!silencioso) {
      origenEditadoManualRef.current = false;
    }
    if (typeof window === 'undefined' || !navigator.geolocation) {
      if (!silencioso) {
        toast.error('Tu dispositivo o navegador no soporta geolocalización GPS');
      } else {
        setEditandoOrigen(true);
      }
      return;
    }

    const aplicarOrigenGps = (pos: PosicionPrecisa, dir: DireccionGps | null, texto: string) => {
      if (silencioso && origenEditadoManualRef.current) return;
      setOrigen(texto);
      setOrigenCoords({ lat: pos.lat, lon: pos.lon });
      setOrigenGps(dir);
      setPrecisionGps(pos.precisionM);
      setIsOrigenSelected(true);
      setEditandoOrigen(false);
      setOrigenSuggestions([]);
    };

    // Detección automática al volver a la pantalla: si hay una ubicación reciente, se reutiliza
    if (silencioso) {
      const guardada = leerUltimaUbicacion();
      if (guardada) {
        aplicarOrigenGps(guardada.pos, guardada.dir, guardada.texto);
        setEditandoAltura(false);
        return;
      }
    }

    setDetectandoGps(true);
    const toastId = silencioso ? undefined : toast.loading('Buscando tu ubicación…');

    (async () => {
      let pos: PosicionPrecisa;
      try {
        pos = await obtenerPosicionPrecisa();
      } catch (error: any) {
        console.error('Error GPS:', error);
        setDetectandoGps(false);
        if (!(silencioso && origenEditadoManualRef.current)) {
          setEditandoOrigen(true);
        }
        if (!silencioso && toastId) {
          if (error?.code === 1) {
            toast.error('No tenemos permiso para ver tu ubicación. Habilitalo en los ajustes del celular o escribí la dirección.', { id: toastId, duration: 5000 });
          } else if (error?.code === 3) {
            toast.error('No pudimos encontrar tu ubicación a tiempo. Probá de nuevo o escribí la dirección.', { id: toastId });
          } else {
            toast.error('No pudimos encontrar tu ubicación. Escribí la dirección.', { id: toastId });
          }
        }
        return;
      }

      try {
        let dir = completarAlturaDesdePrincipal(await direccionDesdeCoords(pos.lat, pos.lon));
        let texto = dir ? textoDireccion(dir) : '';

        if (!texto) {
          // Respaldo: geocodificación inversa del servidor
          try {
            const bRes = await clienteService.getUbicacionActual(pos.lat, pos.lon);
            if (bRes.success && bRes.data?.direccion) texto = bRes.data.direccion;
          } catch (bErr) {
            console.warn('Backend reverse geocode fallback:', bErr);
          }
          dir = null;
        }
        if (!texto) texto = 'Tu ubicación actual';

        aplicarOrigenGps(pos, dir, texto);
        guardarUltimaUbicacion(pos, dir, texto);
        // Sin altura, si el pasajero tocó "usar mi ubicación" se abre la corrección directamente.
        // En la detección automática al abrir la app solo se avisa (no se abre el teclado solo).
        setEditandoAltura(Boolean(dir && !dir.altura && !silencioso));

        if (!silencioso && toastId) {
          toast.success(
            dir && !dir.altura ? `Estás sobre ${dir.calle}. Agregá la altura de tu puerta.` : `Te buscamos en ${texto}`,
            { id: toastId, duration: 4500 }
          );
        } else if (toastId) {
          toast.dismiss(toastId);
        }
      } catch (err) {
        console.warn('Error en reverse geocoding:', err);
        aplicarOrigenGps(pos, null, 'Tu ubicación actual');
        if (!silencioso && toastId) toast.success('Ubicación encontrada', { id: toastId });
      } finally {
        setDetectandoGps(false);
      }
    })();
  };

  // Estilo Uber: detectar automáticamente la ubicación GPS al abrir la app en modo solicitud
  useEffect(() => {
    if (authLoading || !user || user.rol !== 'CLIENTE') return;
    if (estadoViaje !== 'IDLE' || !estadoAgencia.abierta) return;
    if (origen.trim() || gpsAutoIntentadoRef.current) return;
    gpsAutoIntentadoRef.current = true;
    usarUbicacionActual(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id, estadoViaje, estadoAgencia.abierta]);

  const calcularPrecio = async (
    metodoPagoParam?: 'EFECTIVO' | 'TRANSFERENCIA' | 'CUENTA_CORRIENTE',
    opciones?: { soloImporte?: boolean; conRetornoOverride?: boolean }
  ) => {
    if (opciones?.soloImporte && presupuesto?.requiereCotizacionCoordinador) {
      return;
    }
    if (!origen || !destino) {
      toast.error('Ingresá el origen y el destino del viaje');
      return;
    }
    const origenValidoSinCoords = origen.trim().length >= 4;
    const destinoValidoSinCoords = destino.trim().length >= 4;
    if ((!isOrigenSelected || !origenCoords || !Number.isFinite(origenCoords.lat) || !Number.isFinite(origenCoords.lon)) && !origenValidoSinCoords) {
      toast.error('Seleccioná el origen de la lista de sugerencias o marcalo en el mapa.');
      setEditandoOrigen(true);
      return;
    }
    if ((!isDestinoSelected || !destinoCoords || !Number.isFinite(destinoCoords.lat) || !Number.isFinite(destinoCoords.lon)) && !destinoValidoSinCoords) {
      toast.error('Seleccioná el destino de la lista de sugerencias o marcalo en el mapa.');
      return;
    }
    const paradaSinConfirmar = paradas.find(
      (p) => p.direccion.trim().length > 0 && (!p.isSelected || !Number.isFinite(p.lat) || !Number.isFinite(p.lon))
    );
    if (paradaSinConfirmar) {
      toast.error('Seleccioná cada parada intermedia de la lista de sugerencias.');
      return;
    }
    if (!validarAlturasParaViaje()) return;

    if (tipoServicio !== 'VIAJE' && !detalleEncargo.trim()) {
      toast.error(
        tipoServicio === 'ENVIO'
          ? 'Contanos qué paquete o encomienda querés enviar para que el coordinador pueda cotizarlo.'
          : 'Contanos qué tiene que comprar o retirar el chofer para que el coordinador pueda cotizarlo.'
      );
      return;
    }
    
    const metodoActual = metodoPagoParam || metodoPago;
    // Con soloImporte se mantiene la pantalla de confirmación y solo cambia el precio
    const soloImporte = Boolean(opciones?.soloImporte && presupuesto);
    const seq = ++cotizacionSeqRef.current;
    if (soloImporte) setIsActualizandoImporte(true);
    else setIsCalculando(true);
    try {
      const paradasPayload = paradas
        .filter((p) => p.direccion.trim().length > 0)
        .map((p) => ({ direccion: p.direccion, lat: p.lat, lon: p.lon }));

      const [resolvedOrigen, resolvedDestino] = await Promise.all([
        resolverCoordenadasSiFalta(origen, origenCoords, origenSuggestions, 'origen'),
        resolverCoordenadasSiFalta(destino, destinoCoords, destinoSuggestions, 'destino'),
      ]);

      if (resolvedOrigen && !origenCoords) {
        setOrigenCoords(resolvedOrigen);
        setIsOrigenSelected(true);
      }
      if (resolvedDestino && !destinoCoords) {
        setDestinoCoords(resolvedDestino);
        setIsDestinoSelected(true);
      }

      const res = await clienteService.calcularPrecio(
        origen,
        destino,
        resolvedOrigen?.lat,
        resolvedOrigen?.lon,
        resolvedDestino?.lat,
        resolvedDestino?.lon,
        paradasPayload.length > 0 ? paradasPayload : undefined,
        user?.cliente?.id,
        metodoActual,
        {
          ...buildExtrasCalculo(),
          conRetorno: opciones?.conRetornoOverride ?? conRetorno,
        }
      );

      // Si el usuario cambió de método de nuevo, ignorar la respuesta vieja
      if (seq !== cotizacionSeqRef.current) return;
      
      if (res.success && res.data) {
        if (typeof res.data.latOrigen === 'number' && typeof res.data.lonOrigen === 'number' && !origenCoords) {
          setOrigenCoords({ lat: res.data.latOrigen, lon: res.data.lonOrigen });
          setIsOrigenSelected(true);
        }
        if (typeof res.data.latDestino === 'number' && typeof res.data.lonDestino === 'number' && !destinoCoords) {
          setDestinoCoords({ lat: res.data.latDestino, lon: res.data.lonDestino });
          setIsDestinoSelected(true);
        }
        setPresupuesto(construirPresupuestoDesdeCalculo(res.data));
        if (typeof window !== 'undefined' && res.data?.cotizacionId) {
          window.dispatchEvent(new Event('cliente-cotizaciones-refresh'));
        }
      } else {
        if (!soloImporte) setPresupuesto(null);
        toast.error(
          res.message ||
            'No pudimos ubicar esa dirección en el mapa. Seleccioná una opción de la lista o verificá que esté bien escrita.',
          { duration: 6000 }
        );
      }
    } catch (error) {
      console.error('Error calculando precio:', error);
      toast.error(
        'Inconveniente al cotizar. Por favor comunicate a los teléfonos fijos 2346-427637 o 2346-433000.',
        { duration: 6000 }
      );
    } finally {
      if (seq === cotizacionSeqRef.current) {
        setIsCalculando(false);
        setIsActualizandoImporte(false);
      }
    }
  };

  // Cotización automática ÚNICAMENTE cuando tanto origen como destino fueron seleccionados
  // con coordenadas reales (nunca interrumpe al usuario mientras sigue escribiendo)
  useEffect(() => {
    if (estadoViaje !== 'IDLE' || !estadoAgencia.abierta) return;
    if (!isOrigenSelected || !isDestinoSelected) return;
    if (!origenTieneUbicacion() || !tieneAlturaDireccion(destino, destinoCoords)) return;
    if (paradas.some((p) => p.direccion.trim().length > 0 && !paradaTieneUbicacion(p))) return;
    if (tipoServicio !== 'VIAJE' && !detalleEncargo.trim()) return;
    if (skipNextAutoCalcRef.current) {
      skipNextAutoCalcRef.current = false;
      return;
    }

    const timer = setTimeout(() => {
      calcularPrecio();
    }, 250);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOrigenSelected, origenCoords, isDestinoSelected, destinoCoords, paradas, estadoViaje, estadoAgencia.abierta, tipoServicio]);

  const pedirAuto = async () => {
    if (!origen || !destino || !presupuesto) return;
    if (
      !isOrigenSelected ||
      !origenCoords ||
      !Number.isFinite(origenCoords.lat) ||
      !Number.isFinite(origenCoords.lon) ||
      !isDestinoSelected ||
      !destinoCoords ||
      !Number.isFinite(destinoCoords.lat) ||
      !Number.isFinite(destinoCoords.lon)
    ) {
      toast.error('Confirmá el origen y el destino desde la lista de sugerencias o el mapa antes de pedir.');
      setPresupuesto(null);
      return;
    }
    if (!validarAlturasParaViaje()) return;

    if (!estadoAgencia.abierta) {
      toast.error(estadoAgencia.mensaje || 'La agencia se encuentra momentáneamente cerrada.', { duration: 6000 });
      return;
    }

    if (
      presupuesto.requiereCotizacionCoordinador &&
      (!presupuesto.cotizacionId ||
        presupuesto.cotizacionEstado !== 'COTIZADA' ||
        typeof presupuesto.precio !== 'number' ||
        presupuesto.precio <= 0)
    ) {
      const etiqueta =
        presupuesto.tipoServicio === 'ENVIO'
          ? 'tu envío'
          : presupuesto.tipoServicio === 'MANDADO'
          ? 'tu mandado'
          : 'tu viaje de larga distancia';
      toast.error(`Aguardá a que el coordinador confirme el precio de ${etiqueta}.`);
      return;
    }

    setIsRequesting(true);
    setEstadoViaje('BUSCANDO');
    
    try {
      const paradasPayload = paradas
        .filter((p) => p.direccion.trim().length > 0)
        .map((p, idx) => ({
          direccion: p.direccion,
          lat: p.lat,
          lon: p.lon,
          orden: idx + 1,
          completada: false
        }));

      const tipoServicioPedido: TipoServicio = presupuesto.tipoServicio || tipoServicio;
      const montoCompraNum = montoCompraEstimado.trim() !== '' ? Number(montoCompraEstimado) : undefined;
      const payload = {
        origen,
        destino,
        latitudOrigen: origenCoords?.lat,
        longitudOrigen: origenCoords?.lon,
        latitudDestino: destinoCoords?.lat,
        longitudDestino: destinoCoords?.lon,
        observaciones: observaciones || undefined,
        paradas: paradasPayload.length > 0 ? paradasPayload : undefined,
        metodoPago,
        empresaCuentaCorrienteId:
          metodoPago === 'CUENTA_CORRIENTE' && empresaVerificada
            ? empresaVerificada.empresaId
            : undefined,
        cuitEmpresa:
          metodoPago === 'CUENTA_CORRIENTE' && empresaVerificada
            ? empresaVerificada.cuit
            : undefined,
        preferenciaSexoChofer,
        conMascota: tipoServicioPedido === 'VIAJE' ? conMascota : false,
        conSillaRuedas: tipoServicioPedido === 'VIAJE' ? conSillaRuedas : false,
        conBaul: tipoServicioPedido === 'VIAJE' ? conBaul : false,
        conRetorno: tipoServicioPedido === 'VIAJE' ? conRetorno : false,
        cantidadPasajeros: tipoServicioPedido === 'VIAJE' ? cantidadPasajeros : 1,
        cotizacionId: presupuesto.cotizacionId || undefined,
        tipoServicio: tipoServicioPedido,
        detalleEncargo: tipoServicioPedido !== 'VIAJE' ? (presupuesto.detalleEncargo || detalleEncargo.trim() || undefined) : undefined,
        destinatarioNombre: tipoServicioPedido === 'ENVIO' ? (presupuesto.destinatarioNombre || destinatarioNombre.trim() || undefined) : undefined,
        destinatarioTelefono: tipoServicioPedido === 'ENVIO' ? (presupuesto.destinatarioTelefono || destinatarioTelefono.trim() || undefined) : undefined,
        montoCompraEstimado:
          tipoServicioPedido === 'MANDADO' && (presupuesto.mandadoPagoCompra || mandadoPagoCompra) !== 'PAGO_EN_COMERCIO'
            ? (presupuesto.montoCompraEstimado ?? (montoCompraNum !== undefined && Number.isFinite(montoCompraNum) ? montoCompraNum : undefined))
            : undefined,
        mandadoPagoCompra:
          tipoServicioPedido === 'MANDADO'
            ? (presupuesto.mandadoPagoCompra || mandadoPagoCompra)
            : undefined,
      };

      const res = await clienteService.solicitarViaje(payload);
      if (res.success && res.data) {
        const creados =
          Array.isArray((res as any).viajes) && (res as any).viajes.length > 0
            ? (res as any).viajes
            : [res.data];
        aplicarListaViajesActivos(creados, creados[0]?.id);
        setEmpresaVerificada(null);
        setMetodoPago('EFECTIVO');
        const viajeData: any = creados[0];
        const rId = viajeData?.remiseriaId || viajeData?.remiseria?.id;
        if (rId && socketRef.current) {
          socketRef.current.emit('join_room', { remiseriaId: rId });
        }
        // Asegurar que el cliente reciba alertas push cuando el auto llegue a la puerta
        subscribeToPushNotifications().catch(() => {});
        // La dirección recién usada pasa a encabezar las recientes
        recargarRecientes();
        // Si todavía no dio permiso de notificaciones, el layout le ofrece activarlas ahora (en contexto)
        try {
          localStorage.setItem('cliente_ya_pidio_viaje', '1');
          window.dispatchEvent(new Event('cliente:viaje-pedido'));
        } catch {}
        const saludoCumple = (res as any).saludoCumpleanios;
        if (saludoCumple) {
          toast.success(saludoCumple, { duration: 7500, icon: '🎂' });
        } else if (creados.length > 1) {
          toast.success(`Buscando ${creados.length} vehículos para ${cantidadPasajeros} pasajeros...`, { duration: 5000 });
        } else if (tipoServicioPedido === 'ENVIO') {
          toast.success('Buscando móvil para retirar tu envío…');
        } else if (tipoServicioPedido === 'MANDADO') {
          toast.success('Buscando móvil para realizar tu mandado…');
        } else {
          toast.success('Buscando el auto más cercano…');
        }
      } else {
        toast.error(
          res.message ||
            'No pudimos enviar el pedido por la App. Comunicate a los teléfonos fijos 2346-427637 o 2346-433000.',
          { duration: 7000 }
        );
        setEstadoViaje('IDLE');
      }
    } catch (error) {
      console.error(error);
      toast.error(
        'Error de conexión. Para pedir tu remís ahora, comunicate a los teléfonos fijos 2346-427637 o 2346-433000.',
        { duration: 7000 }
      );
      setEstadoViaje('IDLE');
    } finally {
      setIsRequesting(false);
    }
  };

  const handleAceptarCualquierChofer = async () => {
    if (!activeViaje?.id || cambiandoPreferenciaSexo) return;
    setCambiandoPreferenciaSexo(true);
    try {
      const res = await clienteService.actualizarPreferenciaSexoViaje(activeViaje.id, 'INDISTINTO');
      if (res.success && res.data) {
        setActiveViaje(res.data);
        toast.success('¡Listo! Ahora cualquier chofer disponible puede tomar tu viaje.', { duration: 5000 });
        buscarViajeActivo();
      } else {
        toast.error(res.message || 'No se pudo cambiar la preferencia de este viaje');
      }
    } catch {
      toast.error('Error de conexión al actualizar la preferencia');
    } finally {
      setCambiandoPreferenciaSexo(false);
    }
  };

  const confirmarCancelacionViaje = async () => {
    if (!activeViaje) return;
    const motivoFinal = motivoCancelacion === 'Otro motivo' ? motivoCancelacionCustom : motivoCancelacion;
    if (!motivoFinal.trim()) {
      toast.error('Por favor especifica el motivo de la cancelación');
      return;
    }

    setIsCanceling(true);
    try {
      const res = await clienteService.cancelarViaje(activeViaje.id, motivoFinal);
      if (res.success) {
        if (res.data?.debeAbonarMinimo) {
          toast(
            `Viaje cancelado. El chofer estaba a menos de 10 cuadras. Deberás abonar el viaje mínimo ($${res.data.costoCancelacion}).`,
            {
              duration: 8000,
              icon: '⚠️',
              style: { background: '#991b1b', color: '#fff', fontWeight: 'bold' }
            }
          );
        } else {
          toast.success('Viaje cancelado exitosamente');
        }
        setIsCancelModalOpen(false);
        const restantes = activeViajesRef.current.filter((v) => v.id !== activeViaje.id);
        if (restantes.length > 0) {
          aplicarListaViajesActivos(restantes, restantes[0].id);
        } else {
          resetRequestState();
        }
      } else {
        toast.error(res.message || 'Error al cancelar viaje');
      }
    } catch {
      toast.error('Error al intentar cancelar viaje');
    } finally {
      setIsCanceling(false);
    }
  };

  // Enviar calificación
  const handleEnviarCalificacion = async () => {
    if (!viajeParaCalificar) return;
    setIsEnviandoCalificacion(true);
    try {
      const res = await clienteService.calificarViaje(viajeParaCalificar.id, {
        estrellasChofer,
        estrellasVehiculo,
        tags: tagsSeleccionados,
        comentario: comentarioCalificacion
      });
      if (res.success) {
        toast.success('¡Gracias por tus comentarios y calificación!');
        setIsRatingModalOpen(false);
        setViajeParaCalificar(null);
      } else {
        toast.error(res.message || 'No se pudo registrar la calificación');
      }
    } catch {
      toast.error('Error al enviar calificación');
    } finally {
      setIsEnviandoCalificacion(false);
    }
  };

  // Emitir alerta SOS
  const handleEmitirAlertaSos = async () => {
    if (!activeViaje) return;
    setIsSendingSos(true);
    try {
      const res = await clienteService.enviarAlertaSOS(activeViaje.id, origenCoords || undefined);
      if (res.success) {
        toast.success('🚨 Alerta SOS enviada con éxito a la central de la agencia', { duration: 6000 });
      } else {
        toast.error(res.message || 'Error al emitir alerta');
      }
    } catch {
      toast.error('Error al contactar con la central');
    } finally {
      setIsSendingSos(false);
    }
  };

  // Agregar parada en curso
  const handleAgregarParadaEnCurso = async () => {
    if (!nuevaParadaDireccion.trim() || !activeViaje) return;
    if (!tieneAlturaDireccion(nuevaParadaDireccion, nuevaParadaCoords)) {
      toast.error('Ingresá la altura de la parada (calle y número).');
      return;
    }
    setIsAddingStop(true);
    try {
      let coords = nuevaParadaCoords;
      if (!coords) {
        // Si no seleccionó de la lista, intentar geocodificar antes de enviar
        try {
          const geoRes = await coordinadorDashboardService.geocode(nuevaParadaDireccion.trim());
          if (geoRes.success && Array.isArray(geoRes.data) && geoRes.data.length > 0) {
            coords = {
              lat: parseFloat(geoRes.data[0].lat),
              lon: parseFloat(geoRes.data[0].lon)
            };
          }
        } catch {}
      }

      const res = await clienteService.agregarParada(activeViaje.id, {
        direccion: nuevaParadaDireccion.trim(),
        lat: coords?.lat,
        lon: coords?.lon
      });
      if (res.success && res.data) {
        setActiveViaje(res.data);
        toast.success(`Parada agregada. Tarifa actualizada: $${res.data.precio?.toLocaleString('es-AR')}`);
        setIsAddStopModalOpen(false);
        setNuevaParadaDireccion('');
        setNuevaParadaCoords(null);
        setIsNuevaParadaSelected(false);
        setNuevaParadaSuggestions([]);
      } else {
        toast.error(res.message || 'Error al agregar parada');
      }
    } catch {
      toast.error('Error al actualizar recorrido');
    } finally {
      setIsAddingStop(false);
    }
  };

  if (!user) return null;

  return (
    <div className="relative flex flex-col flex-1 pb-2 bg-gray-50 dark:bg-slate-950 transition-colors">
      
      {/* Carga inicial: se consulta si hay un viaje en curso antes de mostrar nada */}
      {cargandoViajeInicial && (
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-3 py-24 text-slate-500 dark:text-slate-400 animate-fade-in">
          <div className="w-9 h-9 border-[3px] border-primary-200 dark:border-primary-900 border-t-primary-600 dark:border-t-primary-400 rounded-full animate-spin" />
          <p className="text-sm font-medium">Cargando…</p>
        </div>
      )}

      {ajustandoPunto && (
        <AjustarPuntoMapa
          inicial={ajustandoPunto === 'origen' ? origenCoords : destinoCoords || origenCoords}
          titulo={ajustandoPunto === 'origen' ? '¿Dónde te buscamos?' : '¿A dónde vas?'}
          color={ajustandoPunto === 'origen' ? '#10b981' : '#f43f5e'}
          onConfirmar={confirmarPuntoMapa}
          onCerrar={() => setAjustandoPunto(null)}
        />
      )}

      {/* MODAL CENTRADO: AVISO DE AUTO LLEGANDO O EN LA PUERTA (se cierra solo) */}
      {avisoMovilModal && (
        <div
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setAvisoMovilModal(null)}
        >
          <div
            className={`w-full max-w-sm rounded-3xl shadow-2xl border-2 p-6 text-center space-y-4 animate-scale-up bg-white dark:bg-slate-900 ${
              avisoMovilModal.tipo === 'en_puerta'
                ? 'border-emerald-500'
                : 'border-blue-500'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`w-16 h-16 mx-auto rounded-2xl flex items-center justify-center shadow-md ${
                avisoMovilModal.tipo === 'en_puerta'
                  ? 'bg-emerald-500 text-white animate-bounce'
                  : 'bg-blue-600 text-white animate-pulse'
              }`}
            >
              {avisoMovilModal.tipo === 'en_puerta' ? (
                <BellRing className="w-8 h-8" />
              ) : (
                <Car className="w-8 h-8" />
              )}
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xl font-black text-gray-900 dark:text-white leading-tight">
                {avisoMovilModal.tipo === 'en_puerta'
                  ? '¡Tu remís está en la puerta!'
                  : '¡Tu remís está llegando!'}
              </h3>
              <p className="text-sm font-semibold text-gray-700 dark:text-slate-200 leading-relaxed">
                {avisoMovilModal.tipo === 'en_puerta'
                  ? `${avisoMovilModal.choferNombre}${avisoMovilModal.autoStr} ya llegó y te está esperando afuera.`
                  : `${avisoMovilModal.choferNombre}${avisoMovilModal.autoStr} está a pocas cuadras. Podés ir preparándote.`}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setAvisoMovilModal(null)}
              className={`w-full py-3 rounded-2xl font-bold text-sm text-white shadow-md transition-all active:scale-95 ${
                avisoMovilModal.tipo === 'en_puerta'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              ¡Entendido!
            </button>
          </div>
        </div>
      )}

      {/* MAPA REAL (pantalla de pedido): muestra el origen y, al elegirlo, el destino */}
      {!cargandoViajeInicial && estadoViaje === 'IDLE' && estadoAgencia.abierta && (
        <div
          className={`relative z-0 w-full overflow-hidden transition-[height] duration-300 ${
            presupuesto ? 'h-[18vh] min-h-[120px]' : 'h-[22vh] min-h-[140px]'
          } max-h-[240px]`}
        >
          <InicioMapa origen={origenCoords} destino={destinoCoords} />
          {/* Tocar el mapa abre la pantalla para mover el pin del punto de partida */}
          <button
            type="button"
            onClick={() => setAjustandoPunto('origen')}
            className="absolute inset-0 z-[400] cursor-pointer"
            aria-label="Marcar el punto de partida en el mapa"
          />
          <button
            type="button"
            onClick={() => setAjustandoPunto('origen')}
            className="absolute right-3 top-3 z-[600] inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/95 dark:bg-slate-900/95 shadow-md border border-gray-200 dark:border-slate-700 text-sm font-bold text-gray-800 dark:text-slate-100"
          >
            <MapPin className="w-4 h-4 text-emerald-600" />
            <span>{origenCoords ? 'Ajustar pin' : 'Marcar en el mapa'}</span>
          </button>
          <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-gray-50 dark:from-slate-950 to-transparent pointer-events-none z-[500]" />
        </div>
      )}

      {/* CONTROLES SUPERIORES (Paso 1: Ingreso de dirección — solo se oculta cuando ya hay presupuesto válido) */}
      {!cargandoViajeInicial && estadoViaje === 'IDLE' && (!estadoAgencia.abierta || !presupuesto) && (
        <div className={`relative z-20 px-4 pt-2 pb-1 w-full max-w-lg mx-auto ${estadoAgencia.abierta ? '-mt-8' : ''}`}>
          {/* Cargos pendientes (cancelación tardía / pasajero ausente) que se cobran en este viaje */}
          <AvisoDeudasPendientes className="mb-3.5 shadow-md" />

          {/* Banner de Aviso: Agencia Cerrada por Horario Especial o Festividades */}
          {!estadoAgencia.abierta && (
            <div className="mb-3.5 bg-gradient-to-r from-amber-500/15 via-rose-500/15 to-amber-500/15 border-2 border-amber-500/40 rounded-2xl p-4 text-amber-900 dark:text-amber-200 shadow-md">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-amber-500 text-white rounded-xl shrink-0 mt-0.5 shadow-sm">
                  <Clock className="w-5 h-5" />
                </div>
                <div className="space-y-1 flex-1">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-xs uppercase tracking-wider text-amber-900 dark:text-amber-200">
                      Agencia cerrada
                    </h4>
                    <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-rose-500 text-white shadow-xs">
                      Cerrado
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200 font-medium">
                    {estadoAgencia.mensaje || 'La agencia permanecerá cerrada por festividades.'}
                  </p>
                  {estadoAgencia.reaperturaEstimada && (
                    <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                      Reabrimos: {estadoAgencia.reaperturaEstimada}
                    </p>
                  )}
                  <p className="text-xs text-slate-600 dark:text-slate-400 pt-1">
                    Vas a poder pedir tu remís apenas volvamos a atender.
                  </p>
                </div>
              </div>
            </div>
          )}

          {estadoAgencia.abierta && (
            <>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-gray-150 dark:border-slate-800 transition-colors">
            <div className="p-3.5 space-y-2.5">
              {/* Accesos rápidos en 2 toques (cuando aún no eligió destino) */}
              {!destino.trim() && (direccionesFrecuentesList.length > 0 || recientes.length > 0) && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                  {direccionesFrecuentesList.slice(0, 3).map((dir, idx) => (
                    <button
                      key={`quick-freq-${dir.id || idx}`}
                      type="button"
                      onClick={() => handleAplicarDireccionFrecuente(dir)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-primary-50 dark:bg-primary-950/40 border border-primary-200/80 dark:border-primary-800/50 text-primary-700 dark:text-primary-300 text-xs font-bold shrink-0 hover:bg-primary-100 dark:hover:bg-primary-900/50 transition-colors active:scale-95"
                    >
                      {renderIconoDir(dir.icono)}
                      <span>Ir a {dir.alias}</span>
                    </button>
                  ))}
                  {recientes.slice(0, 2).map((rec, idx) => {
                    const textoReciente = String(rec?.direccion || (rec as any)?.texto || '').trim();
                    if (!textoReciente) return null;
                    const etiqueta = textoReciente.split(',')[0]?.trim() || textoReciente;
                    return (
                      <button
                        key={`quick-rec-${idx}`}
                        type="button"
                        onClick={() => {
                          setDestino(textoReciente);
                          setIsDestinoSelected(true);
                          setDestinoCoords(
                            rec.lat != null && rec.lon != null
                              ? { lat: rec.lat, lon: rec.lon }
                              : null
                          );
                          setDestinoSuggestions([]);
                          setPresupuesto(null);
                          toast.success(`Destino: ${etiqueta}`);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-200 text-xs font-semibold shrink-0 hover:border-primary-400 transition-colors active:scale-95 max-w-[180px]"
                      >
                        <Clock className="w-3 h-3 text-gray-400 shrink-0" />
                        <span className="truncate">{etiqueta}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Selector de tipo de servicio: Viaje / Envío / Mandado */}
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-gray-100 dark:bg-slate-800 rounded-xl">
                {([
                  { id: 'VIAJE', label: 'Viaje', icon: Car },
                  { id: 'ENVIO', label: 'Envío', icon: Package },
                  { id: 'MANDADO', label: 'Mandado', icon: ShoppingBag },
                ] as const).map(({ id, label, icon: Icon }) => {
                  const active = tipoServicio === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        if (tipoServicio !== id) {
                          setTipoServicio(id);
                          setPresupuesto(null);
                        }
                      }}
                      className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-extrabold transition-all ${
                        active
                          ? 'bg-white dark:bg-slate-900 text-primary-600 dark:text-primary-400 shadow-xs'
                          : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              {tipoServicio !== 'VIAJE' && (
                <div className="px-3 py-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-200 leading-snug">
                  {tipoServicio === 'ENVIO' ? (
                    <span>📦 <strong>Envío de paquete:</strong> el chofer cobra el traslado al retirar el paquete en el origen. Si no hay nadie en destino, se coordina la devolución.</span>
                  ) : (
                    <span>🛍️ <strong>Mandado / compra:</strong> incluye un adicional por gestión (aprox. $2.000–$3.000). Si ya lo pagaste en el negocio, solo cotizamos el viaje; si no, el coordinador te contactará antes para acordar transferencia o retiro de efectivo.</span>
                  )}
                </div>
              )}

              {/* Origen compacto estilo Uber (auto-detectado por GPS) o desplegado si elige Cambiar */}
              {!editandoOrigen && (origen.trim() || detectandoGps) ? (
                <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50 rounded-xl">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className={`w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0 ${detectandoGps ? 'animate-ping' : ''}`} />
                    <span className="text-sm font-semibold text-emerald-900 dark:text-emerald-200 truncate">
                      {detectandoGps ? 'Buscando tu ubicación…' : `Desde: ${origen}`}
                    </span>
                  </div>
                  <div className="flex items-center shrink-0">
                    <button
                      type="button"
                      onClick={() => setAjustandoPunto('origen')}
                      className="text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline px-1.5 py-0.5"
                    >
                      Mapa
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        origenEditadoManualRef.current = true;
                        setEditandoOrigen(true);
                      }}
                      className="text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline px-1.5 py-0.5"
                    >
                      Cambiar
                    </button>
                  </div>
                </div>

                {/* Aviso si el origen quedó sin altura sin usar GPS */}
                {!detectandoGps && !origenGps && origen.trim().length >= 3 && !tieneAlturaDireccion(origen, origenCoords) && (
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                      Falta la altura del origen (calle y número).
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        origenEditadoManualRef.current = true;
                        setEditandoOrigen(true);
                      }}
                      className="text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline shrink-0"
                    >
                      Agregar altura
                    </button>
                  </div>
                )}

                {/* Corrección de la altura: cambia el texto pero mantiene el punto GPS exacto */}
                {!detectandoGps && origenGps && origen === textoDireccion(origenGps) && (
                  editandoAltura ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        setEditandoAltura(false);
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 animate-fade-in"
                    >
                      <label htmlFor="altura-origen" className="text-sm text-amber-900 dark:text-amber-200 min-w-0 flex-1 leading-snug">
                        ¿A qué altura de <strong>{origenGps.calle}</strong> estás?
                      </label>
                      <input
                        id="altura-origen"
                        type="text"
                        inputMode="numeric"
                        autoFocus
                        maxLength={5}
                        value={origenGps.altura}
                        onChange={(e) => {
                          const dir = { ...origenGps, altura: e.target.value.replace(/\D/g, '').slice(0, 5) };
                          setOrigenGps(dir);
                          setOrigen(textoDireccion(dir));
                          // La altura corregida también queda recordada al volver a la pantalla
                          if (origenCoords) {
                            guardarUltimaUbicacion(
                              { lat: origenCoords.lat, lon: origenCoords.lon, precisionM: precisionGps ?? 0 },
                              dir,
                              textoDireccion(dir)
                            );
                          }
                        }}
                        placeholder="Ej: 277"
                        className="w-20 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-sm font-bold text-gray-900 dark:text-white text-center focus:outline-none focus:ring-2 focus:ring-primary-500"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-bold shrink-0"
                      >
                        Listo
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center justify-between gap-2 px-1">
                      <span
                        className={`text-xs ${
                          !origenGps.altura ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-gray-500 dark:text-slate-400'
                        }`}
                      >
                        {!origenGps.altura
                          ? 'Falta la altura de tu puerta.'
                          : precisionGps && precisionGps > 40
                          ? `Ubicación aproximada (±${precisionGps} m): revisá la altura.`
                          : 'El chofer va al punto exacto del mapa.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditandoAltura(true)}
                        className="text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline shrink-0"
                      >
                        {!origenGps.altura ? 'Agregar altura' : 'Corregir altura'}
                      </button>
                    </div>
                  )
                )}

                {/* Ofrecer guardar la dirección (ya corregida) como lugar frecuente */}
                {!detectandoGps &&
                  !editandoAltura &&
                  origenGps &&
                  origenGps.altura &&
                  origen === textoDireccion(origenGps) &&
                  !origenYaGuardado &&
                  (eligiendoAliasLugar ? (
                    <div className="flex items-center gap-1.5 px-1 animate-fade-in">
                      <span className="text-xs text-gray-500 dark:text-slate-400 mr-0.5">Guardar como:</span>
                      {[
                        { alias: 'Casa', icono: 'home' },
                        { alias: 'Trabajo', icono: 'briefcase' },
                        { alias: 'Otro', icono: 'mappin' },
                      ].map((op) => (
                        <button
                          key={op.alias}
                          type="button"
                          disabled={guardandoLugar}
                          onClick={() => guardarOrigenComoLugar(op.alias, op.icono)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-gray-700 dark:text-slate-200 hover:border-primary-500 disabled:opacity-50"
                        >
                          {renderIconoDir(op.icono)}
                          <span>{op.alias}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEligiendoAliasLugar(true)}
                      className="inline-flex items-center gap-1.5 px-1 text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline"
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      <span>Guardar en mis lugares</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="relative z-40">
                  <div className="flex gap-3 items-center">
                    <div className="w-4 h-4 rounded-full flex items-center justify-center shrink-0">
                      <div className="w-2.5 h-2.5 bg-emerald-500 rounded-full"></div>
                    </div>
                    <div className="flex-1 relative">
                      <input 
                        type="text" 
                        value={origen}
                        onChange={(e) => {
                          origenEditadoManualRef.current = true;
                          setOrigen(e.target.value);
                          setIsOrigenSelected(false);
                          setOrigenCoords(null);
                          setOrigenGps(null);
                          setOrigenSuggestions([]);
                          setPresupuesto(null);
                        }}
                        onFocus={() => {
                          setCampoEnfocado('origen');
                          setParadaActivaIdx(null);
                        }}
                        onBlur={() => setCampoEnfocado((c) => (c === 'origen' ? null : c))}
                        placeholder={
                          tipoServicio === 'ENVIO'
                            ? '¿Dónde retiramos el paquete? (Origen)'
                            : tipoServicio === 'MANDADO'
                            ? '¿En qué comercio o farmacia? (Origen)'
                            : '¿Dónde te buscamos? (Origen)'
                        }
                        className="w-full bg-gray-50 dark:bg-slate-800 border-none rounded-xl p-3 pr-9 text-sm focus:ring-2 focus:ring-primary-500 text-gray-900 dark:text-white font-medium placeholder-gray-500 dark:placeholder-slate-400"
                      />
                      <button 
                        type="button"
                        onClick={() => usarUbicacionActual(false)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-primary-600 dark:text-primary-400 hover:text-primary-800 transition-colors p-1"
                        title="Usar mi ubicación actual"
                        aria-label="Usar mi ubicación actual"
                      >
                        <Navigation className="w-4 h-4" />
                      </button>
                      {campoEnfocado === 'origen' &&
                        origenSuggestions.length === 0 &&
                        (origen.trim().length < 3 || isOrigenSelected) && (
                          <ListaRecientes
                            recientes={recientes}
                            excluir={destino}
                            onElegir={(r) => aplicarReciente('origen', r)}
                          />
                        )}
                    </div>
                  </div>

                  {/* Acceso rápido destacado para usar ubicación GPS real */}
                  {!isOrigenSelected && !origen.trim() && (
                    <div className="pl-7 pt-1.5">
                      <button
                        type="button"
                        onClick={() => usarUbicacionActual(false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80 rounded-xl text-xs font-bold transition-all shadow-2xs active:scale-95"
                      >
                        <Navigation className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Usar mi ubicación actual</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAjustandoPunto('origen')}
                        className="ml-2 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-gray-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-all shadow-2xs active:scale-95"
                      >
                        <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Marcar en el mapa</span>
                      </button>
                    </div>
                  )}

                  {/* Sugerencias Origen */}
                  {origenSuggestions.length > 0 && (
                    <div className="absolute left-7 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-48 overflow-y-auto">
                      <button
                        type="button"
                        onClick={() => usarUbicacionActual(false)}
                        className="w-full text-left p-2.5 text-xs bg-emerald-50/70 hover:bg-emerald-100/90 dark:bg-emerald-950/30 dark:hover:bg-emerald-900/50 border-b border-emerald-100 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-bold flex items-center gap-2 transition-colors"
                      >
                        <Navigation className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>Usar mi ubicación actual</span>
                      </button>
                      {origenSuggestions.map((s, idx) => (
                        <button
                          type="button"
                          key={idx}
                          onClick={() => elegirSugerencia('origen', s)}
                          className="w-full text-left px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-slate-800 border-b border-gray-100 dark:border-slate-800 last:border-0 flex items-start gap-2.5"
                        >
                          <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
                          <SugerenciaTexto nombre={s.display_name} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* PARADAS INTERMEDIAS */}
              {paradas.map((parada, idx) => (
                <div key={idx} className="relative z-15 pl-1.5 space-y-1">
                  <div className="w-0.5 h-3 bg-amber-400 ml-[10px] -my-1"></div>
                  <div className="flex gap-2 items-center">
                    <div className="w-4 h-4 rounded-full flex items-center justify-center shrink-0">
                      <div className="w-2.5 h-2.5 bg-amber-500 rounded-full"></div>
                    </div>
                    <div className="flex-1 relative">
                      <input
                        type="text"
                        value={parada.direccion}
                        onFocus={() => setParadaActivaIdx(idx)}
                        onChange={(e) => handleParadaChange(idx, e.target.value)}
                        placeholder={`Parada ${idx + 1} (ej: farmacia, banco)`}
                        className="w-full bg-amber-50/50 dark:bg-slate-800/80 border border-amber-200/60 dark:border-amber-900/40 rounded-xl p-2.5 text-xs focus:ring-1 focus:ring-amber-500 text-gray-900 dark:text-white font-medium"
                      />
                      {parada.suggestions && parada.suggestions.length > 0 && (
                        <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-40 overflow-y-auto">
                          {parada.suggestions.map((sug, sIdx) => (
                            <button
                              type="button"
                              key={sIdx}
                              onClick={() => handleSelectParada(idx, sug)}
                              className="w-full text-left px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-slate-800 border-b border-gray-100 dark:border-slate-800 last:border-0 flex items-start gap-2.5"
                            >
                              <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
                              <SugerenciaTexto nombre={sug.display_name} />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleEliminarParada(idx)}
                      className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                      title="Quitar parada"
                      aria-label="Quitar parada"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {/* Botón para añadir parada intermedia */}
              <div className="flex justify-between items-center pl-7 pr-1">
                <button
                  type="button"
                  onClick={handleAgregarParada}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-600 dark:text-amber-400 hover:text-amber-700 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar parada</span>
                </button>
                {paradas.length > 0 && (
                  <span className="text-xs text-slate-400">{paradas.length}/3 paradas</span>
                )}
              </div>

              <div className="w-0.5 h-3 bg-gray-200 dark:bg-slate-700 ml-[7px] -my-1"></div>

              {/* Input de Destino */}
              <div className="relative z-30">
                <div className="flex gap-3 items-center">
                  <div className="w-4 h-4 rounded-full flex items-center justify-center shrink-0">
                    <div className="w-2.5 h-2.5 bg-rose-500 rounded-full"></div>
                  </div>
                  <div className="flex-1 relative">
                    <input 
                      type="text" 
                      value={destino}
                      onFocus={() => {
                        setCampoEnfocado('destino');
                        setParadaActivaIdx(null);
                      }}
                      onBlur={() => setCampoEnfocado((c) => (c === 'destino' ? null : c))}
                      onChange={(e) => {
                        setDestino(e.target.value);
                        setIsDestinoSelected(false);
                        setDestinoCoords(null);
                        setDestinoSuggestions([]);
                        setPresupuesto(null);
                      }}
                      placeholder={
                        tipoServicio === 'ENVIO'
                          ? '¿Dónde lo entregamos?'
                          : tipoServicio === 'MANDADO'
                          ? '¿Dónde te lo llevamos?'
                          : '¿A dónde vas?'
                      }
                      className="w-full bg-gray-100 dark:bg-slate-800 border-none rounded-xl p-3.5 text-base focus:ring-2 focus:ring-primary-500 text-gray-900 dark:text-white font-semibold placeholder-gray-500 dark:placeholder-slate-400"
                    />
                    {campoEnfocado === 'destino' &&
                      destinoSuggestions.length === 0 &&
                      (destino.trim().length < 3 || isDestinoSelected) && (
                        <ListaRecientes
                          recientes={recientes}
                          excluir={origen}
                          onElegir={(r) => aplicarReciente('destino', r)}
                        />
                      )}
                  </div>
                </div>
                {isDestinoSelected && destinoCoords && (
                  <div className="pl-7 pt-1">
                    <button
                      type="button"
                      onClick={() => setAjustandoPunto('destino')}
                      className="inline-flex items-center gap-1 text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Ajustar el destino en el mapa</span>
                    </button>
                  </div>
                )}
                {destino.trim().length >= 3 && !tieneAlturaDireccion(destino, destinoCoords) && destinoSuggestions.length === 0 && (
                  <p className="pl-7 pt-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                    Falta la altura del destino (calle y número).
                  </p>
                )}

                {/* Sugerencias Destino */}
                {destinoSuggestions.length > 0 && (
                  <div className="absolute left-7 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-48 overflow-y-auto">
                    {destinoSuggestions.map((s, idx) => (
                      <button
                        type="button"
                        key={idx}
                        onClick={() => elegirSugerencia('destino', s)}
                        className="w-full text-left px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-slate-800 border-b border-gray-100 dark:border-slate-800 last:border-0 flex items-start gap-2.5"
                      >
                        <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
                        <SugerenciaTexto nombre={s.display_name} />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Datos del envío o mandado (requeridos para que el coordinador cotice) */}
              {tipoServicio !== 'VIAJE' && (
                <div className="pt-2 border-t border-gray-100 dark:border-slate-800 space-y-2.5">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 dark:text-slate-200 mb-1">
                      {tipoServicio === 'ENVIO'
                        ? '¿Qué paquete o encomienda enviás? *'
                        : '¿Qué tiene que comprar o retirar el chofer? *'}
                    </label>
                    <textarea
                      rows={2}
                      value={detalleEncargo}
                      onChange={(e) => {
                        setDetalleEncargo(e.target.value);
                        setPresupuesto(null);
                      }}
                      placeholder={
                        tipoServicio === 'ENVIO'
                          ? 'Ej: Caja chica con ropa, llaves, sobre con documentación...'
                          : 'Ej: Ibuprofeno 600 en Farmacia del Centro (tengo receta), o retirar pedido a nombre de...'
                      }
                      className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl p-2.5 text-xs focus:ring-2 focus:ring-primary-500 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-slate-500 resize-none"
                    />
                  </div>

                  {tipoServicio === 'ENVIO' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-600 dark:text-slate-300 mb-1">
                          Quién recibe (opc.)
                        </label>
                        <input
                          type="text"
                          value={destinatarioNombre}
                          onChange={(e) => setDestinatarioNombre(e.target.value)}
                          placeholder="Ej: María Pérez"
                          className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl px-2.5 py-2 text-xs focus:ring-2 focus:ring-primary-500 text-gray-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-gray-600 dark:text-slate-300 mb-1">
                          Tel. destinatario (opc.)
                        </label>
                        <input
                          type="tel"
                          value={destinatarioTelefono}
                          onChange={(e) => setDestinatarioTelefono(e.target.value)}
                          placeholder="Ej: 2346-..."
                          className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl px-2.5 py-2 text-xs focus:ring-2 focus:ring-primary-500 text-gray-900 dark:text-white"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <label className="block text-[11px] font-bold text-gray-600 dark:text-slate-300">
                        ¿Cómo se paga la compra en el comercio?
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setMandadoPagoCompra('PAGO_EN_COMERCIO')}
                          className={`px-2.5 py-2 rounded-xl border text-[11px] font-bold text-left transition-colors cursor-pointer ${
                            mandadoPagoCompra === 'PAGO_EN_COMERCIO'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                              : 'bg-gray-50 dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300'
                          }`}
                        >
                          ✅ Ya está pago en el negocio
                        </button>
                        <button
                          type="button"
                          onClick={() => setMandadoPagoCompra('COORDINAR_CON_CLIENTE')}
                          className={`px-2.5 py-2 rounded-xl border text-[11px] font-bold text-left transition-colors cursor-pointer ${
                            mandadoPagoCompra === 'COORDINAR_CON_CLIENTE'
                              ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-500 text-amber-900 dark:text-amber-200'
                              : 'bg-gray-50 dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300'
                          }`}
                        >
                          💳 Lo abona el chofer
                        </button>
                      </div>
                      {mandadoPagoCompra === 'PAGO_EN_COMERCIO' ? (
                        <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-lg px-2.5 py-1.5">
                          🛍️ Solo cotizamos el traslado y el chofer pasa directo a retirar tu pedido.
                        </p>
                      ) : (
                        <>
                          <input
                            type="number"
                            min="0"
                            inputMode="numeric"
                            value={montoCompraEstimado}
                            onChange={(e) => setMontoCompraEstimado(e.target.value)}
                            placeholder="Importe aprox. de la compra ($, opcional)"
                            className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl px-2.5 py-2 text-xs focus:ring-2 focus:ring-primary-500 text-gray-900 dark:text-white"
                          />
                          <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5">
                            📞 El coordinador se comunicará con vos antes de despachar para acordar si transferís o si el chofer pasa primero a buscar el efectivo.
                          </p>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Acceso para Administradores de Empresa / Institución */}
              {empresasAdministradas.length > 0 && (
                <div className="pt-2 border-t border-gray-100 dark:border-slate-800">
                  <Link
                    href="/cliente/empresa"
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800/80 transition-colors"
                  >
                    <div className="text-xs min-w-0">
                      <span className="font-bold text-indigo-900 dark:text-indigo-200 block truncate">
                        🏢 Administrar Empresa ({empresasAdministradas.map((e) => e.nombre).join(', ')})
                      </span>
                      <span className="text-[11px] text-indigo-700 dark:text-indigo-300 block">
                        Dar de alta o quitar DNIs autorizados a viajar
                      </span>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold shrink-0">
                      Gestionar
                    </span>
                  </Link>
                </div>
              )}

              {/* Lugares Frecuentes */}
              {direccionesFrecuentesList.length > 0 && (
                <div className="pt-2 border-t border-gray-100 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs font-bold text-gray-500 dark:text-slate-400 mb-1.5 px-0.5">
                    <span className="flex items-center gap-1">
                      <Bookmark className="w-3 h-3 text-primary-500" />
                      Tus lugares frecuentes:
                    </span>
                    <Link href="/cliente/perfil" className="text-primary-600 dark:text-primary-400 hover:underline">
                      Gestionar
                    </Link>
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                    {direccionesFrecuentesList.map((dir, idx) => (
                      <button
                        key={dir.id || idx}
                        type="button"
                        onClick={() => handleAplicarDireccionFrecuente(dir)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-gray-50 dark:bg-slate-800 border border-gray-200/80 dark:border-slate-700/80 hover:border-primary-500 rounded-xl text-xs font-semibold text-gray-700 dark:text-slate-200 shrink-0 shadow-2xs transition-all active:scale-95"
                      >
                        {renderIconoDir(dir.icono)}
                        <span>{dir.alias}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Opción Con retorno visible donde se cargan las direcciones */}
              {tipoServicio === 'VIAJE' && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !conRetorno;
                    setConRetorno(next);
                    if (presupuesto) {
                      calcularPrecio(undefined, { conRetornoOverride: next });
                    }
                  }}
                  className={`w-full py-2.5 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-between gap-2 ${
                    conRetorno
                      ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-500 text-sky-900 dark:text-sky-200 ring-1 ring-sky-300'
                      : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span>🔄</span>
                    <span>Con retorno (Ida y vuelta)</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    conRetorno
                      ? 'bg-sky-600 text-white'
                      : 'bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-400'
                  }`}>
                    {conRetorno ? 'Activado' : 'Opcional'}
                  </span>
                </button>
              )}

              {/* Botón explícito para cotizar: exige direcciones seleccionadas de la lista, GPS o mapa */}
              {origen.trim().length >= 3 && destino.trim().length >= 3 && (() => {
                const direccionesConfirmadas =
                  isOrigenSelected &&
                  Boolean(origenCoords && Number.isFinite(origenCoords.lat) && Number.isFinite(origenCoords.lon)) &&
                  isDestinoSelected &&
                  Boolean(destinoCoords && Number.isFinite(destinoCoords.lat) && Number.isFinite(destinoCoords.lon));
                return (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => calcularPrecio()}
                    disabled={isCalculando || !direccionesConfirmadas}
                    className="w-full py-3 px-4 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-primary-500/20 active:scale-95 transition-all"
                  >
                    {isCalculando ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" />
                        <span>Calculando precio…</span>
                      </>
                    ) : (
                      <>
                        <Search className="w-4 h-4" />
                        <span>{tipoServicio !== 'VIAJE' ? 'Solicitar cotización' : 'Ver precio'}</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                  {!direccionesConfirmadas && (
                    <p className="text-xs text-center font-semibold text-amber-700 dark:text-amber-400 mt-1.5">
                      Elegí origen y destino de la lista o marcalos en el mapa para calcular el precio exacto.
                    </p>
                  )}
                </div>
                );
              })()}


            </div>
          </div>

          {/* Botón prominente para programar una Reserva anticipada */}
          <Link
            href="/cliente/reserva"
            className="mt-3 w-full bg-white dark:bg-slate-900 hover:bg-emerald-50/70 dark:hover:bg-slate-800 border border-emerald-200 dark:border-emerald-800/60 rounded-2xl px-4 py-3 shadow-sm flex items-center justify-between gap-3 transition-all active:scale-[0.99] group"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0">
                <p className="text-xs font-extrabold text-gray-900 dark:text-white">
                  Reservar para más tarde
                </p>
                <p className="text-xs text-gray-500 dark:text-slate-400 truncate">
                  Programá un viaje único o periódico con fecha y hora
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 group-hover:bg-emerald-700 text-white text-xs font-bold shrink-0 transition-colors">
              <span>Reservar</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </Link>

          {/* Disponibilidad */}
          {disponibilidad && (
            <div className="mt-3 space-y-2 relative z-0">
              {disponibilidad.hayAutosDisponibles ? (
                <div className="bg-emerald-50/95 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800/60 rounded-xl px-4 py-3 shadow-sm flex items-center justify-between transition-colors">
                  <div className="flex items-center gap-2.5">
                    <span className="relative flex h-3 w-3 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
                    </span>
                    <div>
                      <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                        Hay autos disponibles ahora
                      </p>
                      <p className="text-xs text-emerald-700 dark:text-emerald-300">
                        Te asignamos uno apenas pidas
                      </p>
                    </div>
                  </div>
                  {disponibilidad.demoraMin && disponibilidad.demoraMax && (
                    <div className="flex items-center gap-1 bg-white dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-emerald-100 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold shrink-0">
                      <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>{disponibilidad.demoraMin}-{disponibilidad.demoraMax} min</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-amber-50/95 dark:bg-amber-950/70 border border-amber-200 dark:border-amber-800/60 rounded-xl p-3.5 shadow-sm space-y-2 transition-colors">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <span className="relative flex h-3 w-3 shrink-0 mt-1">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500"></span>
                      </span>
                      <div>
                        <p className="text-xs font-bold text-amber-950 dark:text-amber-200">
                          Hay mucha demanda en este momento
                        </p>
                        <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                          {disponibilidad.todosOcupados
                            ? 'Podés pedir igual: te asignamos el primer auto que se libere.'
                            : 'Podés pedir tu viaje igual: la central te asigna el primer auto que se libere.'}
                        </p>
                      </div>
                    </div>

                    {disponibilidad.todosOcupados && disponibilidad.demoraMin && disponibilidad.demoraMax && (
                      <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 rounded-xl px-3 py-1.5 text-right shrink-0 shadow-xs">
                        <span className="block text-xs font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                          Demora aprox.
                        </span>
                        <span className="text-xs font-extrabold text-amber-950 dark:text-amber-200 flex items-center justify-end gap-1">
                          <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          {disponibilidad.demoraMin} - {disponibilidad.demoraMax} min
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
            </>
          )}
        </div>
      )}

      {/* ÁREA INFERIOR / PASO 2 (Confirmación de Viaje o Estado del Viaje) */}
      <div
        className={`${
          estadoViaje === 'IDLE' ? `relative ${presupuesto && estadoAgencia.abierta ? '-mt-10' : 'pt-3'}` : 'mt-auto pt-4'
        } z-10 w-full max-w-lg mx-auto px-4 pb-4 animate-slide-up`}
      >
        
        {/* Caso 2: Calculando (solo al recalcular desde Paso 2; en Paso 1 el spinner va en el botón) */}
        {isCalculando && presupuesto && estadoAgencia.abierta && (
          <div className="p-8 bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 shadow-xl text-center space-y-3">
            <div className="animate-spin rounded-full h-9 w-9 border-b-2 border-primary-600 dark:border-primary-400 mx-auto"></div>
            <div>
              <p className="text-gray-900 dark:text-white font-bold text-sm">Calculando tu viaje...</p>
              <p className="text-gray-500 dark:text-slate-400 text-xs mt-0.5 truncate">
                {origen} → {destino}
              </p>
            </div>
          </div>
        )}

        {/* Caso 3: Paso 2 — Pantalla limpia de Confirmación de Viaje (sin scroll innecesario) */}
        {estadoViaje === 'IDLE' && estadoAgencia.abierta && presupuesto && !isCalculando && (() => {
          const esperandoCotizacionManual = Boolean(
            presupuesto.requiereCotizacionCoordinador &&
              (typeof presupuesto.precio !== 'number' ||
                presupuesto.precio <= 0 ||
                presupuesto.cotizacionEstado === 'PENDIENTE_PRECIO')
          );
          const cotizacionCancelada = Boolean(
            presupuesto.requiereCotizacionCoordinador &&
              presupuesto.cotizacionEstado === 'CANCELADA'
          );
          const cotizacionConfirmada = Boolean(
            presupuesto.requiereCotizacionCoordinador &&
              !esperandoCotizacionManual &&
              !cotizacionCancelada &&
              typeof presupuesto.precio === 'number' &&
              presupuesto.precio > 0
          );

          return (
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-gray-200/80 dark:border-slate-800 transition-colors">
            {/* Cabecera compacta con botón Volver + Resumen de Ruta */}
            <div className="bg-slate-50 dark:bg-slate-800/70 rounded-t-2xl px-4 py-3 border-b border-gray-100 dark:border-slate-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setPresupuesto(null)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-primary-600 dark:text-primary-400 hover:text-primary-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-slate-700 shadow-2xs active:scale-95 transition-all shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                  <span>Cambiar ruta</span>
                </button>
                {disponibilidad && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border shrink-0 max-w-full ${
                      disponibilidad.hayAutosDisponibles
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        disponibilidad.hayAutosDisponibles ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                      }`}
                    />
                    {disponibilidad.hayAutosDisponibles
                      ? disponibilidad.demoraMin && disponibilidad.demoraMax
                        ? `Sale en ${disponibilidad.demoraMin}–${disponibilidad.demoraMax} min`
                        : 'Autos disponibles'
                      : 'Mucha demanda'}
                  </span>
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-xl px-3 py-2 border border-gray-200/80 dark:border-slate-700/80 space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span className="font-semibold text-gray-800 dark:text-slate-100 truncate">{origen}</span>
                </div>
                {paradas.filter((p) => p.direccion.trim()).length > 0 && (
                  <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400 pl-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                    <span className="font-semibold">
                      {paradas.filter((p) => p.direccion.trim()).length === 1
                        ? '+1 parada'
                        : `+${paradas.filter((p) => p.direccion.trim()).length} paradas`}
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-2 text-xs">
                  <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                  <span className="font-semibold text-gray-800 dark:text-slate-100 truncate">{destino}</span>
                </div>
              </div>
            </div>

            <div className="p-4 space-y-3">
              {/* Hero de Precio y Tiempo Estimado */}
              <div className="flex justify-between items-center pb-2.5 border-b border-gray-100 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="bg-primary-50 dark:bg-primary-950/60 p-2 rounded-xl text-primary-600 dark:text-primary-400">
                    <Car className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-900 dark:text-white text-sm">
                      {presupuesto.tipoServicio === 'ENVIO'
                        ? '📦 Envío de paquete'
                        : presupuesto.tipoServicio === 'MANDADO'
                        ? '🛍️ Mandado / compra'
                        : presupuesto.requiereCotizacionCoordinador
                        ? 'Viaje de larga distancia'
                        : 'Remís'}
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                      <Clock className="w-3.5 h-3.5" />
                      {presupuesto.tiempo} • {presupuesto.distancia}
                    </p>
                    {presupuesto.esOrigenRemoto && (
                      <p className="text-xs font-medium text-amber-600 dark:text-amber-400 mt-0.5">
                        Incluye traslado desde Chivilcoy
                      </p>
                    )}
                    {presupuesto.tienePeajes && (
                      <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
                        Incluye peajes (se pagan aparte)
                      </p>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  {esperandoCotizacionManual ? (
                    <>
                      <span className="text-sm font-black text-amber-700 dark:text-amber-300 block">
                        A confirmar
                      </span>
                      <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 block">
                        Cotizando...
                      </span>
                    </>
                  ) : cotizacionCancelada ? (
                    <span className="text-sm font-black text-rose-600 dark:text-rose-400 block">
                      Cancelada
                    </span>
                  ) : (
                    <>
                      <span
                        className={`text-2xl font-black text-gray-950 dark:text-white transition-opacity ${
                          isActualizandoImporte ? 'opacity-40 animate-pulse' : ''
                        }`}
                      >
                        ${(Number(presupuesto.precio) * cantidadVehiculosNecesarios).toLocaleString('es-AR')}
                      </span>
                      {cantidadVehiculosNecesarios > 1 ? (
                        <span className="text-xs font-bold text-primary-600 dark:text-primary-400 block">
                          {cantidadVehiculosNecesarios} autos × ${Number(presupuesto.precio).toLocaleString('es-AR')} c/u
                        </span>
                      ) : cotizacionConfirmada ? (
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 block">
                          Precio confirmado por la central
                        </span>
                      ) : metodoPago === 'CUENTA_CORRIENTE' && (presupuesto.esTarifaDiferenciada || user?.cliente?.tipoTarifa === 'PERSONALIZADA') ? (
                        <span className="text-xs font-bold text-amber-600 dark:text-amber-400 block">Tarifa especial</span>
                      ) : (
                        <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 block" title="El importe final puede variar por desvíos, paradas o espera">
                          Valor estimativo
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Aviso de Cotización Manual en curso (envío / mandado / >= 20 km) */}
              {esperandoCotizacionManual && (
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-start gap-3">
                  <div className="animate-spin rounded-full h-4 w-4 border-2 border-amber-600 border-t-transparent shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1">
                    <p className="font-bold">
                      La central está cotizando tu {presupuesto.tipoServicio === 'ENVIO' ? 'envío' : presupuesto.tipoServicio === 'MANDADO' ? 'mandado' : 'viaje'}…
                    </p>
                    <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                      {presupuesto.tipoServicio === 'ENVIO' || presupuesto.tipoServicio === 'MANDADO'
                        ? 'El coordinador revisa los detalles del encargo y te confirma el valor del traslado acá mismo en instantes.'
                        : 'Por tratarse de un viaje de larga distancia, la central confirma el precio. Te avisamos acá apenas esté, para que puedas pedir tu auto.'}
                    </p>
                  </div>
                </div>
              )}

              {presupuesto.tipoServicio && presupuesto.tipoServicio !== 'VIAJE' && presupuesto.detalleEncargo && (
                <div className="p-3 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs space-y-1">
                  <p className="font-bold text-slate-800 dark:text-slate-100">
                    {presupuesto.tipoServicio === 'ENVIO' ? '📦 Detalle del envío:' : '🛍️ Detalle del mandado:'}
                  </p>
                  <p className="text-slate-700 dark:text-slate-300">{presupuesto.detalleEncargo}</p>
                  {(presupuesto.destinatarioNombre || presupuesto.destinatarioTelefono) && (
                    <p className="text-slate-500 dark:text-slate-400">
                      Recibe: {[presupuesto.destinatarioNombre, presupuesto.destinatarioTelefono].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  {presupuesto.tipoServicio === 'MANDADO' && (
                    <p className="text-amber-700 dark:text-amber-300 font-semibold">
                      {presupuesto.mandadoPagoCompra === 'PAGO_EN_COMERCIO'
                        ? '✅ Compra ya paga en el negocio (solo retirar).'
                        : presupuesto.mandadoPagoCompra === 'TRANSFERENCIA_CHOFER'
                        ? '💳 Compra acordada por transferencia al chofer.'
                        : presupuesto.mandadoPagoCompra === 'RETIRAR_EFECTIVO'
                        ? '💵 El chofer pasa primero por tu domicilio a buscar el efectivo.'
                        : '📞 El coordinador acordará con vos si transferís o si se retira el efectivo.'}
                      {typeof presupuesto.montoCompraEstimado === 'number' && presupuesto.montoCompraEstimado > 0
                        ? ` (Compra aprox.: $${Number(presupuesto.montoCompraEstimado).toLocaleString('es-AR')})`
                        : ''}
                    </p>
                  )}
                  {presupuesto.tipoServicio === 'ENVIO' && (
                    <p className="text-emerald-700 dark:text-emerald-300 font-semibold">
                      💵 El traslado se abona al retirar el paquete en el origen.
                    </p>
                  )}
                </div>
              )}

              {cotizacionConfirmada && presupuesto.notasCoordinador && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-xs text-emerald-900 dark:text-emerald-200">
                  <span className="font-bold">Nota de la central:</span> {presupuesto.notasCoordinador}
                </div>
              )}

              {cotizacionCancelada && (
                <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl text-xs text-rose-900 dark:text-rose-200 space-y-1">
                  <p className="font-bold">Solicitud de cotización cancelada</p>
                  <p className="text-xs text-rose-800 dark:text-rose-300">
                    {presupuesto.notasCoordinador || 'La coordinación canceló esta consulta. Podés cambiar la ruta o comunicarte a nuestros teléfonos fijos.'}
                  </p>
                </div>
              )}

              {/* SELECCIÓN DE MÉTODO DE PAGO Y DETALLE DE CAMBIO */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-gray-600 dark:text-slate-300 uppercase tracking-wider">
                  Forma de pago
                </label>
                <div className={`grid gap-2 ${tieneCuentaCorrientePersonal || empresaVerificada ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  <button
                    type="button"
                    onClick={() => {
                      setMetodoPago('EFECTIVO');
                      setEmpresaVerificada(null);
                      if (!presupuesto?.requiereCotizacionCoordinador && user?.cliente?.tipoTarifa === 'PERSONALIZADA') {
                        calcularPrecio('EFECTIVO', { soloImporte: true });
                      }
                    }}
                    className={`py-2.5 px-1.5 min-w-0 rounded-xl border text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all ${
                      metodoPago === 'EFECTIVO'
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 shadow-xs'
                        : 'border-gray-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-gray-50'
                    }`}
                  >
                    <Banknote className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="truncate">Efectivo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMetodoPago('TRANSFERENCIA');
                      setEmpresaVerificada(null);
                      if (!presupuesto?.requiereCotizacionCoordinador && user?.cliente?.tipoTarifa === 'PERSONALIZADA') {
                        calcularPrecio('TRANSFERENCIA', { soloImporte: true });
                      }
                    }}
                    className={`py-2.5 px-1.5 min-w-0 rounded-xl border text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all ${
                      metodoPago === 'TRANSFERENCIA'
                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 shadow-xs'
                        : 'border-gray-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-gray-50'
                    }`}
                  >
                    <CreditCard className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="truncate">Transferencia</span>
                  </button>
                  {(tieneCuentaCorrientePersonal || empresaVerificada) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMetodoPago('CUENTA_CORRIENTE');
                        if (!presupuesto?.requiereCotizacionCoordinador) {
                          calcularPrecio('CUENTA_CORRIENTE', { soloImporte: true });
                        }
                      }}
                      className={`py-2.5 px-1.5 min-w-0 rounded-xl border text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all ${
                        metodoPago === 'CUENTA_CORRIENTE'
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 shadow-xs'
                          : 'border-gray-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-gray-50'
                      }`}
                    >
                      <Landmark className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="truncate">Cuenta cte.</span>
                    </button>
                  )}
                </div>

                {/* Viajar por Empresa (solo visible si el DNI está autorizado en al menos una empresa) */}
                {empresasAutorizadas.length > 0 && (
                  !empresaVerificada ? (
                    <div className="pt-1 space-y-1.5">
                      {empresasAutorizadas.map((emp) => (
                        <button
                          key={emp.id}
                          type="button"
                          onClick={() => {
                            setEmpresaVerificada({
                              empresaId: emp.id,
                              nombre: emp.nombre,
                              cuit: emp.codigoUnico,
                              codigoUnico: emp.codigoUnico,
                            });
                            setMetodoPago('CUENTA_CORRIENTE');
                          }}
                          className="w-full py-2 px-3 rounded-xl border border-dashed border-indigo-300 dark:border-indigo-700 bg-indigo-50/50 dark:bg-indigo-950/30 hover:bg-indigo-50 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <span>🏢 Viajar por {emp.nombre}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3 bg-amber-50/90 dark:bg-amber-950/40 rounded-xl border border-amber-300 dark:border-amber-800/60 flex items-center justify-between gap-2">
                      <div className="text-xs">
                        <span className="font-bold text-amber-900 dark:text-amber-200 block">
                          🏢 Viaje autorizado por {empresaVerificada.nombre}
                        </span>
                        <span className="text-[11px] text-amber-800 dark:text-amber-300">
                          CUIT {empresaVerificada.cuit} • Se carga a Cuenta Corriente de la empresa
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEmpresaVerificada(null);
                          setMetodoPago('EFECTIVO');
                        }}
                        className="text-[11px] font-bold text-rose-600 hover:underline shrink-0"
                      >
                        Viajar por mi cuenta
                      </button>
                    </div>
                  )
                )}

                {metodoPago === 'CUENTA_CORRIENTE' && !empresaVerificada && tieneCuentaCorrientePersonal && (
                  <div className="p-3 bg-amber-50/80 dark:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-800/60 space-y-1">
                    <span className="text-xs font-bold text-amber-900 dark:text-amber-200 block">
                      Se carga a tu cuenta corriente personal
                    </span>
                    <p className="text-xs text-amber-800 dark:text-amber-300">
                      No le pagás al chofer: el importe se suma a tu cuenta del mes.
                    </p>
                  </div>
                )}
              </div>

              {/* OPCIONES DEL VIAJE: plegadas para que la confirmación sea corta */}
              <div className="rounded-xl border border-gray-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setOpcionesAbiertas((v) => !v)}
                  aria-expanded={opcionesAbiertas}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-left"
                >
                  <SlidersHorizontal className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-gray-900 dark:text-white">
                      {presupuesto.tipoServicio && presupuesto.tipoServicio !== 'VIAJE' ? 'Opciones del pedido' : 'Opciones del viaje'}
                    </span>
                    <span className="block text-xs text-gray-500 dark:text-slate-400 truncate">
                      {[
                        (!presupuesto.tipoServicio || presupuesto.tipoServicio === 'VIAJE')
                          ? `${cantidadPasajeros} ${cantidadPasajeros === 1 ? 'pasajero' : 'pasajeros'}`
                          : null,
                        preferenciaSexoChofer === 'FEMENINO'
                          ? 'Chofer mujer'
                          : preferenciaSexoChofer === 'MASCULINO'
                          ? 'Chofer hombre'
                          : null,
                        (!presupuesto.tipoServicio || presupuesto.tipoServicio === 'VIAJE') && conMascota ? 'Con mascota' : null,
                        (!presupuesto.tipoServicio || presupuesto.tipoServicio === 'VIAJE') && conSillaRuedas ? 'Silla de ruedas' : null,
                        (!presupuesto.tipoServicio || presupuesto.tipoServicio === 'VIAJE') && conBaul ? 'Con baúl' : null,
                        observaciones.trim() ? 'Con indicaciones' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Sin opciones adicionales'}
                    </span>
                  </span>
                  <span className="text-xs font-bold text-primary-600 dark:text-primary-400 shrink-0">
                    {opcionesAbiertas ? 'Listo' : 'Cambiar'}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${opcionesAbiertas ? 'rotate-180' : ''}`}
                  />
                </button>
                {opcionesAbiertas && (
                  <div className="px-3 pb-3 pt-1 space-y-3 border-t border-gray-100 dark:border-slate-800 animate-fade-in">
                  {/* CANTIDAD DE PASAJEROS (solo para viajes de pasajeros) */}
                  {(!presupuesto.tipoServicio || presupuesto.tipoServicio === 'VIAJE') && (
                  <div className="space-y-2 pb-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400 tracking-wider flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-primary-600 dark:text-primary-400" />
                        <span>¿Cuántas personas viajan?</span>
                      </label>
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-black border ${
                          cantidadVehiculosNecesarios === 1
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                            : cantidadVehiculosNecesarios === 2
                            ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                            : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                        }`}
                      >
                        {cantidadVehiculosNecesarios} {cantidadVehiculosNecesarios === 1 ? 'auto' : 'autos'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 rounded-xl p-2">
                      <button
                        type="button"
                        onClick={() => setCantidadPasajeros((prev) => Math.max(1, prev - 1))}
                        disabled={cantidadPasajeros <= 1}
                        aria-label="Restar pasajero"
                        className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 font-black text-base text-slate-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-700 disabled:opacity-40 active:scale-95 transition-all"
                      >
                        −
                      </button>
                      <div className="text-center flex-1">
                        <div className="text-sm font-black text-gray-900 dark:text-white leading-tight">
                          {cantidadPasajeros} {cantidadPasajeros === 1 ? 'pasajero' : 'pasajeros'}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {cantidadPasajeros <= 4
                            ? 'Hasta 4 personas viajan en 1 vehículo'
                            : cantidadPasajeros <= 8
                            ? 'De 5 a 8 personas: se envían 2 vehículos'
                            : 'De 9 a 12 personas: se envían 3 vehículos (máximo)'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCantidadPasajeros((prev) => Math.min(12, prev + 1))}
                        disabled={cantidadPasajeros >= 12}
                        aria-label="Sumar pasajero"
                        className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 font-black text-base text-slate-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-700 disabled:opacity-40 active:scale-95 transition-all"
                      >
                        +
                      </button>
                    </div>

                    {cantidadVehiculosNecesarios > 1 && (
                      <p className="text-xs font-semibold text-blue-800 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/50 rounded-lg px-2.5 py-1.5">
                        Se envían <strong>{cantidadVehiculosNecesarios} autos</strong> al mismo lugar (hasta 4 personas por auto).
                        {typeof presupuesto.precio === 'number' && presupuesto.precio > 0
                          ? ` Cada chofer cobra su viaje individual ($${Number(presupuesto.precio).toLocaleString('es-AR')} c/u).`
                          : ''}
                      </p>
                    )}

                    {cantidadVehiculosNecesarios > 1 && disponibilidad && disponibilidad.autosDisponibles < cantidadVehiculosNecesarios && (
                      <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-lg px-2.5 py-1.5">
                        Puede que los {cantidadVehiculosNecesarios} autos no salgan juntos: se asignan a medida que se liberan.
                      </p>
                    )}
                  </div>
                  )}

                  {/* Preferencia de Chofer (por viaje, pre-cargada del perfil) */}
                  <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400 tracking-wider">
                        Preferencia de chofer
                      </label>
                      {user?.cliente?.preferenciaSexoChofer && user.cliente.preferenciaSexoChofer !== 'INDISTINTO' && (
                        <span className="text-xs font-semibold text-pink-600 dark:text-pink-400">
                          Según tu perfil
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { value: 'INDISTINTO' as const, label: 'Indistinto', icon: '🚕' },
                        { value: 'FEMENINO' as const, label: 'Mujer', icon: '♀' },
                        { value: 'MASCULINO' as const, label: 'Hombre', icon: '♂' },
                      ].map((opt) => {
                        const active = preferenciaSexoChofer === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setPreferenciaSexoChofer(opt.value)}
                            className={`py-2 px-2 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1 ${
                              active
                                ? opt.value === 'FEMENINO'
                                  ? 'bg-pink-50 dark:bg-pink-950/40 border-pink-500 text-pink-800 dark:text-pink-200 ring-1 ring-pink-300'
                                  : opt.value === 'MASCULINO'
                                  ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-500 text-sky-800 dark:text-sky-200 ring-1 ring-sky-300'
                                  : 'bg-primary-50 dark:bg-primary-950/40 border-primary-500 text-primary-700 dark:text-primary-300 ring-1 ring-primary-300'
                                : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700'
                            }`}
                          >
                            <span>{opt.icon}</span>
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {preferenciaSexoChofer !== 'INDISTINTO' && disponibilidad && (() => {
                      const esFem = preferenciaSexoChofer === 'FEMENINO';
                      const libres = esFem
                        ? (disponibilidad.autosDisponiblesFemenino ?? 0)
                        : (disponibilidad.autosDisponiblesMasculino ?? 0);
                      const online = esFem
                        ? (disponibilidad.choferesFemeninoOnline ?? 0)
                        : (disponibilidad.choferesMasculinoOnline ?? 0);

                      if (libres > 0) {
                        return (
                          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-lg px-2.5 py-1.5">
                            {esFem ? 'Hay choferes mujeres disponibles ahora.' : 'Hay choferes hombres disponibles ahora.'}
                          </p>
                        );
                      }
                      if (online > 0) {
                        return (
                          <div className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-lg px-2.5 py-2 space-y-1">
                            <p className="font-semibold">
                              {esFem
                                ? 'Las choferes mujeres están en viaje en este momento.'
                                : 'Los choferes hombres están en viaje en este momento.'}
                            </p>
                            <p className="text-xs opacity-90">
                              Podés pedir igual y esperar a que se libere, o elegir <strong>Indistinto</strong> por este viaje si preferís salir antes.
                            </p>
                          </div>
                        );
                      }
                      return (
                        <div className="text-xs text-rose-800 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 rounded-lg px-2.5 py-2 space-y-1">
                          <p className="font-semibold">
                            {esFem ? 'No hay choferes mujeres trabajando en este momento.' : 'No hay choferes hombres trabajando en este momento.'}
                          </p>
                          <p className="text-xs opacity-90">
                            Si querés salir ahora, podés elegir <strong>Indistinto</strong> solo para este viaje (tu preferencia del perfil no cambia).
                          </p>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Avisos especiales: Mascota y Silla de ruedas (solo viajes de pasajeros) */}
                  {(!presupuesto.tipoServicio || presupuesto.tipoServicio === 'VIAJE') && (
                  <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-slate-800">
                    <label className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400 tracking-wider block">
                      ¿Necesitás avisar algo especial?
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setConMascota((prev) => !prev)}
                        className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                          conMascota
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-200 ring-1 ring-emerald-300'
                            : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span>🐾</span>
                        <span>Viajo con mascota</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConSillaRuedas((prev) => !prev)}
                        className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                          conSillaRuedas
                            ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-500 text-indigo-800 dark:text-indigo-200 ring-1 ring-indigo-300'
                            : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span>♿</span>
                        <span>Silla de ruedas</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConBaul((prev) => !prev)}
                        className={`col-span-2 sm:col-span-1 py-2.5 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                          conBaul
                            ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-500 text-sky-800 dark:text-sky-200 ring-1 ring-sky-300'
                            : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span>🧳</span>
                        <span>Con baúl</span>
                      </button>
                    </div>

                    {conMascota && disponibilidad && (() => {
                      const libres = disponibilidad.autosDisponiblesMascotas ?? 0;
                      const online = disponibilidad.choferesMascotasOnline ?? 0;
                      if (libres > 0) {
                        return (
                          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-lg px-2.5 py-1.5">
                            Hay autos que aceptan mascotas disponibles ahora.
                          </p>
                        );
                      }
                      if (online > 0) {
                        return (
                          <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-lg px-2.5 py-1.5">
                            Los autos que aceptan mascotas están en viaje. Puede demorar un poco más.
                          </p>
                        );
                      }
                      return (
                        <p className="text-xs text-rose-800 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 rounded-lg px-2.5 py-1.5">
                          Ahora no hay autos que acepten mascotas. Tu pedido queda en espera o podés consultar a la central.
                        </p>
                      );
                    })()}

                    {conSillaRuedas && disponibilidad && (() => {
                      const libres = disponibilidad.autosDisponiblesSillaRuedas ?? 0;
                      const online = disponibilidad.choferesSillaRuedasOnline ?? 0;
                      if (libres === 0 && online === 0) {
                        return (
                          <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-lg px-2.5 py-1.5">
                            Ahora no hay autos preparados para silla de ruedas trabajando. La central coordina tu pedido.
                          </p>
                        );
                      }
                      return null;
                    })()}

                    {conBaul && disponibilidad && (() => {
                      const libres = disponibilidad.autosDisponiblesBaul ?? 0;
                      const online = disponibilidad.choferesBaulOnline ?? 0;
                      if (libres === 0 && online === 0) {
                        return (
                          <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-lg px-2.5 py-1.5">
                            Ahora no hay autos con baúl disponible trabajando. La central coordina tu pedido.
                          </p>
                        );
                      }
                      return null;
                    })()}
                  </div>
                  )}

                  {/* Indicaciones opcionales para el chofer */}
                  <div className="pt-1">
                    <input
                      type="text"
                      value={observaciones}
                      onChange={(e) => setObservaciones(e.target.value)}
                      placeholder="Indicaciones para el chofer (ej: portón verde, timbre B)"
                      className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:ring-1 focus:ring-primary-500"
                    />
                  </div>

                  </div>
                )}
              </div>

              {/* Botón de pedir: queda fijo abajo de la pantalla mientras se recorre la confirmación */}
              <div
                className="sticky z-10 -mx-4 px-4 pt-3 pb-1 rounded-b-2xl bg-gradient-to-t from-white via-white to-white/0 dark:from-slate-900 dark:via-slate-900 dark:to-slate-900/0"
                style={{ bottom: 'calc(4.25rem + env(safe-area-inset-bottom))' }}
              >
                <button 
                  onClick={pedirAuto}
                  disabled={isRequesting || isActualizandoImporte || !estadoAgencia.abierta || esperandoCotizacionManual || cotizacionCancelada}
                  className={`w-full font-bold rounded-xl py-4 shadow-lg active:scale-[0.98] transition-all flex items-center justify-center gap-2 text-base ${
                    !estadoAgencia.abierta || esperandoCotizacionManual || cotizacionCancelada
                      ? 'bg-slate-400 dark:bg-slate-700 text-white cursor-not-allowed shadow-none'
                      : 'bg-primary-600 hover:bg-primary-700 text-white shadow-primary-500/25'
                  }`}
                >
                  {!estadoAgencia.abierta ? (
                    <>
                      <Clock className="w-4 h-4" />
                      <span>Agencia cerrada por horario especial</span>
                    </>
                  ) : esperandoCotizacionManual ? (
                    <>
                      <Clock className="w-4 h-4 animate-pulse" />
                      <span>Esperando el precio de la central…</span>
                    </>
                  ) : cotizacionCancelada ? (
                    <>
                      <X className="w-4 h-4" />
                      <span>Cotización cancelada</span>
                    </>
                  ) : isRequesting ? (
                    <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                  ) : (
                    <>
                      <Car className="w-4 h-4" />
                      <span>
                        {presupuesto.tipoServicio === 'ENVIO'
                          ? 'Confirmar envío'
                          : presupuesto.tipoServicio === 'MANDADO'
                          ? 'Confirmar mandado'
                          : cantidadVehiculosNecesarios > 1
                          ? `Pedir ${cantidadVehiculosNecesarios} autos`
                          : 'Pedir remís'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
          );
        })()}

        {/* Selector de Vehículos Activos (cuando el pasajero pidió 2 o 3 vehículos) */}
        {estadoViaje !== 'IDLE' && activeViajes.length > 1 && (
          <div className="mb-3 bg-white dark:bg-slate-900 rounded-2xl border border-primary-200 dark:border-primary-800/60 shadow-lg p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                <Users className="w-4 h-4 text-primary-600 dark:text-primary-400" />
                <span>
                  {activeViaje?.cantidadPasajeros || activeViajes[0]?.cantidadPasajeros || 5} pasajeros •{' '}
                  {activeViajes.length} vehículos activos
                </span>
              </span>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Tocá para ver cada móvil
              </span>
            </div>
            <div className={`grid gap-1.5 ${activeViajes.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
              {activeViajes.map((vItem, idx) => {
                const isSelected = activeViaje?.id === vItem.id;
                const numAuto = vItem.vehiculoNumero || idx + 1;
                const totalAutos = vItem.cantidadVehiculos || activeViajes.length;
                const estadoCorto =
                  vItem.estado === 'PENDIENTE'
                    ? 'Buscando'
                    : vItem.estado === 'ACEPTADO'
                    ? 'En camino'
                    : vItem.estado === 'EN_CAMINO'
                    ? 'En puerta'
                    : 'En viaje';
                const dotColor =
                  vItem.estado === 'PENDIENTE'
                    ? 'bg-amber-400 animate-pulse'
                    : vItem.estado === 'EN_CAMINO'
                    ? 'bg-amber-500 animate-ping'
                    : 'bg-emerald-500';
                return (
                  <button
                    key={vItem.id}
                    type="button"
                    onClick={() => actualizarEstadoSegunViaje(vItem)}
                    className={`p-2 rounded-xl border text-left transition-all ${
                      isSelected
                        ? 'bg-primary-50 dark:bg-primary-950/50 border-primary-500 ring-1 ring-primary-400 shadow-xs'
                        : 'bg-slate-50 dark:bg-slate-800/70 border-gray-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-black text-gray-900 dark:text-white">
                        Auto {numAuto}/{totalAutos}
                      </span>
                      <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
                    </div>
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate mt-0.5">
                      {estadoCorto}
                      {vItem.chofer?.nombre ? ` • ${vItem.chofer.nombre}` : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Caso 4: Buscando Chofer */}
        {estadoViaje === 'BUSCANDO' && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-250 dark:border-slate-800 shadow-xl p-6 text-center space-y-4">
            <div className="relative w-16 h-16 mx-auto">
              <div className="absolute inset-0 bg-primary-100 dark:bg-primary-950/60 rounded-full animate-ping"></div>
              <div className="relative bg-primary-600 text-white w-16 h-16 rounded-full flex items-center justify-center shadow-lg">
                <Navigation className="w-8 h-8 rotate-45" />
              </div>
            </div>
            <div>
              <h3 className="font-bold text-lg text-gray-900 dark:text-white">
                {activeViaje?.preferenciaSexoChofer === 'FEMENINO'
                  ? 'Buscando chofer mujer...'
                  : activeViaje?.preferenciaSexoChofer === 'MASCULINO'
                  ? 'Buscando chofer hombre...'
                  : 'Buscando tu remís…'}
              </h3>
              <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">Tu pedido ya llegó a la central</p>
              {(activeViaje?.tipoServicio === 'ENVIO' || activeViaje?.tipoServicio === 'MANDADO' || activeViaje?.conMascota || activeViaje?.conSillaRuedas || activeViaje?.conBaul) && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 mt-2">
                  {activeViaje?.tipoServicio === 'ENVIO' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                      📦 Envío de paquete
                    </span>
                  )}
                  {activeViaje?.tipoServicio === 'MANDADO' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 border border-purple-300 dark:border-purple-800">
                      🛍️ Mandado
                    </span>
                  )}
                  {activeViaje?.conMascota && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                      🐾 Con mascota
                    </span>
                  )}
                  {activeViaje?.conSillaRuedas && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800">
                      ♿ Con silla de ruedas
                    </span>
                  )}
                  {activeViaje?.conBaul && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border border-sky-300 dark:border-sky-800">
                      🧳 Con baúl
                    </span>
                  )}
                </div>
              )}
            </div>

            {activeViaje?.preferenciaSexoChofer && activeViaje.preferenciaSexoChofer !== 'INDISTINTO' && (() => {
              const esFem = activeViaje.preferenciaSexoChofer === 'FEMENINO';
              const dispSexo = activeViaje.disponibilidadSexoChofer;
              const disponiblesAhora =
                dispSexo?.disponiblesAhora ??
                (esFem ? disponibilidad?.autosDisponiblesFemenino : disponibilidad?.autosDisponiblesMasculino) ??
                0;
              const trabajandoOnline =
                dispSexo?.trabajandoOnline ??
                (esFem ? disponibilidad?.choferesFemeninoOnline : disponibilidad?.choferesMasculinoOnline) ??
                0;

              if (disponiblesAhora > 0) {
                return (
                  <div className="bg-pink-50 dark:bg-pink-950/30 border border-pink-200 dark:border-pink-800/50 rounded-xl p-3 text-left text-xs text-pink-800 dark:text-pink-200 font-semibold">
                    {esFem ? 'Pediste chofer mujer.' : 'Pediste chofer hombre.'} Estamos ofreciendo tu viaje a {esFem ? 'las choferes disponibles' : 'los choferes disponibles'}.
                  </div>
                );
              }

              return (
                <div className="bg-pink-50 dark:bg-pink-950/30 border-2 border-pink-200 dark:border-pink-800/60 rounded-xl p-3.5 text-left space-y-2.5">
                  <div className="flex items-start gap-2">
                    <Users className="w-4 h-4 text-pink-700 dark:text-pink-300 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-pink-950 dark:text-pink-100">
                        {trabajandoOnline > 0
                          ? esFem
                            ? 'Las choferes mujeres están en viaje en este momento'
                            : 'Los choferes hombres están en viaje en este momento'
                          : esFem
                          ? 'No hay choferes mujeres disponibles en este momento'
                          : 'No hay choferes hombres disponibles en este momento'}
                      </p>
                      <p className="text-xs text-pink-900/90 dark:text-pink-200/90 leading-snug">
                        {trabajandoOnline > 0
                          ? 'Si querés esperar a que se libere, dejá esta pantalla abierta. O si preferís salir antes, podés aceptar que por este viaje vaya cualquier chofer disponible.'
                          : esFem
                          ? '¿Querés aceptar que por este viaje te enviemos un chofer masculino disponible? Si preferís no hacerlo, podés esperar o cancelar.'
                          : '¿Querés aceptar que por este viaje te enviemos cualquier chofer disponible? Si preferís no hacerlo, podés esperar o cancelar.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleAceptarCualquierChofer}
                    disabled={cambiandoPreferenciaSexo}
                    className="w-full py-2.5 px-3 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-bold text-xs shadow-sm active:scale-95 transition-all disabled:opacity-50"
                  >
                    {cambiandoPreferenciaSexo
                      ? 'Actualizando pedido...'
                      : esFem
                      ? 'Sí, aceptar chofer masculino por este viaje'
                      : 'Sí, aceptar cualquier chofer por este viaje'}
                  </button>
                  <p className="text-xs text-center text-pink-800/80 dark:text-pink-300/80">
                    Solo aplica a este viaje. Tu preferencia guardada en el perfil no cambia.
                  </p>
                </div>
              );
            })()}

            {(activeViaje?.posicionEnCola > 1 || disponibilidad?.todosOcupados) && (
              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-xl p-3 text-left space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    {disponibilidad?.todosOcupados ? 'Mucha demanda en este momento' : 'Hay otros pedidos antes que el tuyo'}
                  </span>
                  {activeViaje?.posicionEnCola > 0 && (
                    <span className="bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 text-xs font-black px-2 py-0.5 rounded-full">
                      Turno {activeViaje.posicionEnCola}
                    </span>
                  )}
                </div>
                <p className="text-xs text-amber-700 dark:text-amber-400 leading-snug">
                  {disponibilidad?.todosOcupados
                    ? disponibilidad.demoraMin && disponibilidad.demoraMax
                      ? `Demora estimada: ${disponibilidad.demoraMin}–${disponibilidad.demoraMax} min. Te asignamos el primer auto que se libere.`
                      : 'Te asignamos el primer auto que se libere.'
                    : `Tu pedido es el ${activeViaje?.posicionEnCola}.º en la fila y ya se está ofreciendo a los choferes.`}
                </p>
              </div>
            )}
            
            <div className="h-1.5 w-full bg-gray-150 dark:bg-slate-800 rounded-full overflow-hidden mt-6">
              <div className="h-full bg-primary-600 w-1/3 rounded-full animate-pulse-loader"></div>
            </div>

            <button 
              onClick={() => setIsCancelModalOpen(true)}
              disabled={isCanceling}
              className="mt-6 text-red-500 hover:text-red-700 font-bold text-xs flex items-center justify-center mx-auto gap-1 py-2 px-4 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl"
            >
              <Trash2 className="w-4 h-4" />
              <span>
                {activeViajes.length > 1
                  ? `Cancelar solo Auto ${activeViaje?.vehiculoNumero || 1}/${activeViaje?.cantidadVehiculos || activeViajes.length}`
                  : 'Cancelar pedido'}
              </span>
            </button>
          </div>
        )}

        {/* Caso 5: Viaje Aceptado / En Camino / En Curso */}
        {['ACEPTADO', 'EN_CAMINO', 'EN_CURSO'].includes(estadoViaje) && activeViaje && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-gray-150 dark:border-slate-800 overflow-hidden transition-colors">
            
            {/* Header del estado */}
            {estadoViaje === 'EN_CAMINO' ? (
              <div className="bg-amber-500 text-white p-4 text-center shadow-md animate-fade-in">
                <h3 className="font-black text-lg flex items-center justify-center gap-2">
                  <BellRing className="w-5 h-5" />
                  ¡Tu remís llegó!
                </h3>
                <p className="text-sm text-white/90 mt-0.5 font-medium">
                  El chofer te está esperando en la puerta
                </p>
              </div>
            ) : (
              <div className={`${estadoViaje === 'ACEPTADO' && activeViaje.choferFinalizandoViajeAnterior ? 'bg-indigo-600' : 'bg-emerald-600'} text-white p-4 text-center`}>
                <h3 className="font-bold text-sm flex items-center justify-center gap-2">
                  <Car className="w-4 h-4" />
                  {estadoViaje === 'EN_CURSO' ? '¡Estás en viaje!' : '¡Tu remís está en camino!'}
                </h3>
                <p
                  className={`mt-0.5 ${
                    estadoViaje === 'ACEPTADO' && etaLlegada && !choferLlegandoAviso && !activeViaje.choferFinalizandoViajeAnterior
                      ? 'text-xl font-black text-white'
                      : 'text-sm text-white/90'
                  }`}
                >
                  {estadoViaje === 'EN_CURSO'
                    ? 'Buen viaje a tu destino'
                    : activeViaje.choferFinalizandoViajeAnterior
                    ? `El chofer está terminando un viaje cerca${activeViaje.etaFinalizacionAnteriorMin ? ` (~${activeViaje.etaFinalizacionAnteriorMin} min)` : ''} y enseguida va para allá`
                    : choferLlegandoAviso
                    ? '¡Está a pocas cuadras!'
                    : etaLlegada
                    ? `Llega en ${etaLlegada.min} min${etaLlegada.cuadras <= 10 ? ` · a ${etaLlegada.cuadras} ${etaLlegada.cuadras === 1 ? 'cuadra' : 'cuadras'}` : ''}`
                    : 'El chofer va en camino a buscarte'}
                </p>
              </div>
            )}
            
            <div className="p-5 space-y-4">

              {/* Timeline visual del estado del viaje */}
              {(() => {
                const pasoActual =
                  estadoViaje === 'EN_CURSO'
                    ? 3
                    : estadoViaje === 'EN_CAMINO'
                    ? 2
                    : 1;
                const pasos = ['Pedido', 'En camino', 'En puerta', 'En viaje'];
                return (
                  <div className="px-1">
                    <div className="flex items-center justify-between gap-1">
                      {pasos.map((label, idx) => {
                        const completado = idx <= pasoActual;
                        const activo = idx === pasoActual;
                        return (
                          <div key={label} className="flex-1 flex flex-col items-center gap-1">
                            <div
                              className={`h-1.5 w-full rounded-full transition-colors ${
                                completado
                                  ? idx === 2 && activo
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                                  : 'bg-gray-200 dark:bg-slate-800'
                              }`}
                            />
                            <span
                              className={`text-[10px] font-bold tracking-tight ${
                                activo
                                  ? idx === 2
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                  : completado
                                  ? 'text-gray-700 dark:text-slate-300'
                                  : 'text-gray-400 dark:text-slate-500'
                              }`}
                            >
                              {label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
              
              {/* Información del Chofer y Auto */}
              <div className="flex items-center gap-4">
                {activeViaje.chofer?.fotoUrl ? (
                  <img
                    src={activeViaje.chofer.fotoUrl}
                    alt={activeViaje.chofer.nombre || 'Chofer'}
                    className="w-12 h-12 rounded-full object-cover border-2 border-emerald-500 shadow-sm"
                  />
                ) : (
                  <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 font-black text-sm">
                    {activeViaje.chofer?.nombre?.charAt(0) || 'C'}
                  </div>
                )}
                <div className="flex-1">
                  <h4 className="font-bold text-sm text-gray-900 dark:text-white">
                    {activeViaje.chofer
                      ? `${activeViaje.chofer.nombre} ${activeViaje.chofer.apellido || ''}`.trim()
                      : 'Conductor asignado'}
                  </h4>
                  {(activeViaje.vehiculo || activeViaje.chofer?.vehiculo) ? (
                    <div className="flex flex-wrap gap-1.5 items-center text-xs text-gray-500 dark:text-slate-400 mt-1">
                      <span className="font-bold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 px-1.5 py-0.5 rounded">
                        {(activeViaje.vehiculo || activeViaje.chofer?.vehiculo).patente}
                      </span>
                      <span>
                        • {(activeViaje.vehiculo || activeViaje.chofer?.vehiculo).marca}{' '}
                        {(activeViaje.vehiculo || activeViaje.chofer?.vehiculo).modelo}
                      </span>
                      {(activeViaje.vehiculo || activeViaje.chofer?.vehiculo).color && (
                        <span className="bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-medium px-1.5 py-0.5 rounded text-xs">
                          Color {(activeViaje.vehiculo || activeViaje.chofer?.vehiculo).color}
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">Auto de la agencia</p>
                  )}
                </div>
                <div className="text-right">
                  <span className="text-xs text-gray-400 dark:text-slate-500 block">Total</span>
                  <p className="font-black text-lg text-gray-950 dark:text-white">
                    ${precioTotalClienteLive.toLocaleString('es-AR')}
                  </p>
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 block">
                    {activeViaje.metodoPago === 'CUENTA_CORRIENTE'
                      ? 'Cuenta Corriente'
                      : activeViaje.metodoPago === 'TRANSFERENCIA'
                      ? 'Transferencia'
                      : 'Efectivo'}
                  </span>
                </div>
              </div>

              {/* Código PIN de 4 dígitos para iniciar viaje con el chofer (estilo Uber) */}
              {activeViaje.codigoPin && ['ACEPTADO', 'EN_CAMINO'].includes(activeViaje.estado) && (() => {
                const totalAutosGrupo = activeViaje.cantidadVehiculos || activeViajes.length || 1;
                const esGrupoMulti = totalAutosGrupo > 1;
                const numAutoActual = activeViaje.vehiculoNumero || 1;
                const vehiculoInfoObj = activeViaje.vehiculo || activeViaje.chofer?.vehiculo;
                const textoWhatsapp = encodeURIComponent(
                  [
                    `🚕 *Remises Bruno* — Auto ${numAutoActual} de ${totalAutosGrupo}`,
                    `🔑 *PIN para iniciar viaje:* ${activeViaje.codigoPin}`,
                    activeViaje.chofer
                      ? `👤 *Chofer:* ${activeViaje.chofer.nombre} ${activeViaje.chofer.apellido || ''}`.trim()
                      : null,
                    vehiculoInfoObj
                      ? `🚗 *Vehículo:* ${vehiculoInfoObj.marca} ${vehiculoInfoObj.modelo}${vehiculoInfoObj.color ? ` (${vehiculoInfoObj.color})` : ''} — Patente *${vehiculoInfoObj.patente}*`
                      : null,
                    `📍 *Origen:* ${activeViaje.origen}`,
                    `🏁 *Destino:* ${activeViaje.destino}`,
                  ]
                    .filter(Boolean)
                    .join('\n')
                );

                return (
                  <div className="bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 text-white p-3.5 sm:p-4 rounded-2xl shadow-lg shadow-emerald-700/20 border border-emerald-400/40 animate-scale-up space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="p-1 rounded-lg bg-white/20 text-white">
                            <Key className="w-3.5 h-3.5" />
                          </span>
                          <span className="text-xs sm:text-xs font-black uppercase tracking-wider text-emerald-100">
                            {esGrupoMulti ? `PIN compartido (${totalAutosGrupo} autos)` : 'Tu código para subir'}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-white font-medium mt-1 leading-snug">
                          {esGrupoMulti
                            ? `Este mismo PIN sirve para los ${totalAutosGrupo} vehículos del grupo. Pasáselo a tus acompañantes.`
                            : 'Decile estos 4 números al chofer cuando subas para iniciar el viaje.'}
                        </p>
                      </div>

                      <div className="flex flex-col items-center shrink-0">
                        <div className="px-3.5 py-1.5 sm:px-4 sm:py-2 bg-white text-emerald-900 rounded-xl font-mono text-2xl sm:text-3xl font-black tracking-widest shadow-inner border border-emerald-100 select-all">
                          {activeViaje.codigoPin}
                        </div>
                        <span className="text-xs uppercase tracking-wider text-emerald-200 mt-1 font-semibold flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 text-emerald-300" />
                          Viaje seguro
                        </span>
                      </div>
                    </div>

                    {esGrupoMulti && (
                      <a
                        href={`https://wa.me/?text=${textoWhatsapp}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2 px-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Compartir datos y PIN del Auto {numAutoActual}/{totalAutosGrupo} por WhatsApp</span>
                      </a>
                    )}
                  </div>
                );
              })()}

              {/* Mapa en vivo con el auto yendo a buscar al cliente y recorrido */}
              <ClienteTrackingMap
                onPickupEta={setEtaLlegada}
                origen={activeViaje.origen}
                destino={activeViaje.destino}
                origenDetallado={activeViaje.origenDetallado}
                destinoDetallado={activeViaje.destinoDetallado}
                estado={estadoViaje}
                choferCoords={
                  choferLiveCoords ||
                  (typeof (activeViaje.vehiculo?.latitud ?? activeViaje.chofer?.vehiculo?.latitud) === 'number' &&
                  typeof (activeViaje.vehiculo?.longitud ?? activeViaje.chofer?.vehiculo?.longitud) === 'number'
                    ? [
                        activeViaje.vehiculo?.latitud ?? activeViaje.chofer?.vehiculo?.latitud,
                        activeViaje.vehiculo?.longitud ?? activeViaje.chofer?.vehiculo?.longitud,
                      ]
                    : null)
                }
                baseCoords={
                  typeof activeViaje.remiseria?.latitud === 'number' &&
                  typeof activeViaje.remiseria?.longitud === 'number'
                    ? [activeViaje.remiseria.latitud, activeViaje.remiseria.longitud]
                    : null
                }
                choferNombre={
                  activeViaje.chofer
                    ? `${activeViaje.chofer.nombre} ${activeViaje.chofer.apellido || ''}`.trim()
                    : 'Tu remís'
                }
                vehiculoInfo={
                  activeViaje.vehiculo || activeViaje.chofer?.vehiculo
                    ? `${(activeViaje.vehiculo || activeViaje.chofer?.vehiculo).patente} • ${(activeViaje.vehiculo || activeViaje.chofer?.vehiculo).marca} ${(activeViaje.vehiculo || activeViaje.chofer?.vehiculo).modelo}`
                    : undefined
                }
              />

              {/* Indicador de Espera del Chofer (actualizándose en vivo segundo a segundo) */}
              {(activeViaje.enEspera || segundosEsperaLive > 0 || (activeViaje.costoEspera && activeViaje.costoEspera > 0)) && (
                <div className="p-2.5 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-center justify-between text-xs animate-pulse-subtle">
                  <div className="flex items-center gap-2">
                    <Clock className={`w-4 h-4 text-amber-600 ${activeViaje.enEspera ? 'animate-spin' : ''}`} />
                    <div>
                      <span className="font-bold text-amber-900 dark:text-amber-200">
                        {activeViaje.enEspera ? 'El chofer está esperando' : 'Tiempo de espera'}
                      </span>
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        {activeViaje.enEspera
                          ? `${minutosEsperaCliente}m ${segundosRestantesCliente < 10 ? '0' : ''}${segundosRestantesCliente}s transcurridos`
                          : `${minutosEsperaCliente} min de espera`
                        }
                      </p>
                    </div>
                  </div>
                  <span className="font-bold text-amber-950 dark:text-amber-100">
                    +${costoEsperaClienteLive.toLocaleString('es-AR')}
                  </span>
                </div>
              )}

              {/* Botón para agregar parada intermedia durante el viaje */}
              {estadoViaje === 'EN_CURSO' && (
                <button
                  type="button"
                  onClick={() => setIsAddStopModalOpen(true)}
                  className="w-full py-2 px-3 border border-dashed border-amber-400 bg-amber-50/50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-amber-100/50 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>¿Bajás a hacer un mandado? Agregar parada</span>
                </button>
              )}

              {/* Botones de acción y comunicación */}
              <div className="grid grid-cols-3 gap-2">
                {/* 1. Llamar al chofer */}
                {activeViaje.chofer?.telefono ? (
                  <a 
                    href={`tel:${activeViaje.chofer.telefono}`}
                    className="py-2.5 bg-gray-50 dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 border border-gray-200 dark:border-slate-700 font-bold text-gray-700 dark:text-slate-200 text-xs rounded-xl flex flex-col items-center justify-center gap-1 transition-colors"
                    title="Llamar al chofer"
                  >
                    <Phone className="w-4 h-4 text-emerald-600" />
                    <span className="text-xs">Llamar</span>
                  </a>
                ) : (
                  <div className="opacity-40 py-2.5 border rounded-xl flex flex-col items-center justify-center">
                    <Phone className="w-4 h-4" />
                    <span className="text-xs">Llamar</span>
                  </div>
                )}

                {/* 2. Compartir viaje en tiempo real */}
                <button
                  type="button"
                  onClick={() => setIsShareModalOpen(true)}
                  className="py-2.5 bg-gray-50 dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 border border-gray-200 dark:border-slate-700 font-bold text-gray-700 dark:text-slate-200 text-xs rounded-xl flex flex-col items-center justify-center gap-1 transition-colors"
                  title="Compartir con familiares"
                >
                  <Share2 className="w-4 h-4 text-purple-600" />
                  <span className="text-xs">Compartir</span>
                </button>

                {/* 3. Botón SOS de Emergencia */}
                <button
                  type="button"
                  onClick={() => setIsSosModalOpen(true)}
                  className="py-2.5 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 border border-rose-300 dark:border-rose-900 font-black text-rose-700 dark:text-rose-300 text-xs rounded-xl flex flex-col items-center justify-center gap-1 transition-colors"
                  title="Emergencia"
                  aria-label="Emergencia"
                >
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                  <span className="text-xs">SOS</span>
                </button>
              </div>

              {/* Botón Cancelar (disponible si aún no subió al auto) */}
              {estadoViaje !== 'EN_CURSO' && (
                <button 
                  onClick={() => setIsCancelModalOpen(true)}
                  disabled={isCanceling}
                  className="w-full text-red-500 hover:text-red-700 font-bold text-xs mt-2 py-2 flex items-center justify-center gap-1 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    {activeViajes.length > 1
                      ? `Cancelar solo Auto ${activeViaje?.vehiculoNumero || 1}/${activeViaje?.cantidadVehiculos || activeViajes.length}`
                      : 'Cancelar viaje'}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ======================================================== */}
      {/* MODAL 1: CANCELACIÓN CON MOTIVO & AVISO DE 10 CUADRAS */}
      {/* ======================================================== */}
      {isCancelModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 border border-gray-200 dark:border-slate-800 shadow-2xl space-y-4 animate-scale-up">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2 text-rose-600">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="font-bold text-base text-slate-900 dark:text-white">
                  {activeViajes.length > 1
                    ? `Cancelar solo Auto ${activeViaje?.vehiculoNumero || 1}/${activeViaje?.cantidadVehiculos || activeViajes.length}`
                    : 'Cancelar viaje'}
                </h3>
              </div>
              <button
                onClick={() => setIsCancelModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeViajes.length > 1 && (
              <div className="p-2.5 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-xl text-xs font-semibold text-blue-800 dark:text-blue-200">
                ℹ️ Solo se cancelará el <strong>Auto {activeViaje?.vehiculoNumero || 1}/{activeViaje?.cantidadVehiculos || activeViajes.length}</strong>. Los demás vehículos de tu pedido seguirán activos normalmente.
              </div>
            )}

            {/* Banner de regla de 10 cuadras */}
            {activeViaje && ['ACEPTADO', 'EN_CAMINO'].includes(activeViaje.estado) && (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 rounded-xl text-xs space-y-1">
                <p className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  Política de proximidad de la agencia
                </p>
                <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  Si el móvil ya se encuentra a menos de 10 cuadras de tu ubicación o esperando en la puerta,
                  se registrará el cobro de la tarifa mínima en compensación al chofer.
                </p>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                ¿Cuál es el motivo de la cancelación?
              </label>
              <div className="space-y-1.5">
                {MOTIVOS_CANCELACION.map((m) => (
                  <label
                    key={m}
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                      motivoCancelacion === m
                        ? 'border-rose-500 bg-rose-50/60 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 font-bold'
                        : 'border-gray-200 dark:border-slate-800 hover:bg-gray-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="motivoCancel"
                      checked={motivoCancelacion === m}
                      onChange={() => setMotivoCancelacion(m)}
                      className="text-rose-600 focus:ring-rose-500"
                    />
                    <span>{m}</span>
                  </label>
                ))}
              </div>

              {motivoCancelacion === 'Otro motivo' && (
                <textarea
                  value={motivoCancelacionCustom}
                  onChange={(e) => setMotivoCancelacionCustom(e.target.value)}
                  placeholder="Por favor cuéntanos brevemente qué sucedió..."
                  rows={2}
                  className="mt-2 w-full p-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs focus:ring-1 focus:ring-rose-500 text-slate-900 dark:text-white"
                />
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsCancelModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-gray-100"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={confirmarCancelacionViaje}
                disabled={isCanceling}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md"
              >
                {isCanceling ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                ) : (
                  <span>Confirmar Cancelación</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 2: CALIFICACIÓN Y RESEÑAS (1 a 5 estrellas) */}
      {/* ======================================================== */}
      {isRatingModalOpen && viajeParaCalificar && (() => {
        const tipoCalif = viajeParaCalificar.tipoServicio || 'VIAJE';
        const tagsDisponibles =
          tipoCalif === 'ENVIO' ? TAGS_ENVIO : tipoCalif === 'MANDADO' ? TAGS_MANDADO : PREDEFINED_TAGS;
        const tituloCalif =
          tipoCalif === 'ENVIO'
            ? '¡Envío entregado!'
            : tipoCalif === 'MANDADO'
            ? '¡Mandado completado!'
            : '¡Llegaste a tu destino!';
        const subtituloCalif =
          tipoCalif === 'ENVIO'
            ? `¿Cómo estuvo el envío con ${viajeParaCalificar.chofer?.nombre || 'el chofer'}?`
            : tipoCalif === 'MANDADO'
            ? `¿Cómo estuvo el mandado con ${viajeParaCalificar.chofer?.nombre || 'el chofer'}?`
            : `¿Cómo estuvo tu experiencia con ${viajeParaCalificar.chofer?.nombre || 'el conductor'}?`;
        const labelEstrella1 =
          tipoCalif === 'ENVIO'
            ? 'Atención y Cuidado del Paquete'
            : tipoCalif === 'MANDADO'
            ? 'Gestión de la Compra y Atención'
            : 'Calificación al Chofer';
        const labelEstrella2 =
          tipoCalif === 'ENVIO'
            ? 'Puntualidad y Comunicación'
            : tipoCalif === 'MANDADO'
            ? 'Rapidez y Comunicación'
            : 'Estado y Limpieza del Vehículo';
        const preguntaTags =
          tipoCalif === 'ENVIO'
            ? '¿Qué destacarías de este envío?'
            : tipoCalif === 'MANDADO'
            ? '¿Qué destacarías de este mandado?'
            : '¿Qué destacarías de este viaje?';
        return (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full max-h-[92vh] overflow-y-auto p-5 border border-gray-200 dark:border-slate-800 shadow-2xl space-y-4 animate-scale-up">
            <div className="text-center space-y-1">
              <div className="w-12 h-12 bg-amber-100 dark:bg-amber-950/60 text-amber-600 rounded-full flex items-center justify-center mx-auto">
                <Star className="w-6 h-6 fill-amber-500 text-amber-500" />
              </div>
              <h3 className="font-bold text-base text-slate-900 dark:text-white">{tituloCalif}</h3>
            </div>

            {/* Total a abonar y cuentas para transferir (agencia y chofer) */}
            <DatosPagoViaje
              viajeId={viajeParaCalificar.id}
              montoInicial={Number(viajeParaCalificar.precio) || 0}
            />

            <p className="text-xs text-center text-slate-500 dark:text-slate-400">
              {subtituloCalif}
            </p>

            {/* Estrellas Chofer / Gestión */}
            <div className="p-3 bg-gray-50 dark:bg-slate-800/60 rounded-xl space-y-1.5 text-center">
              <span className="text-xs font-bold text-slate-500 uppercase">{labelEstrella1}</span>
              <div className="flex justify-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setEstrellasChofer(star)}
                    className="p-1 transition-transform hover:scale-125"
                  >
                    <Star
                      className={`w-7 h-7 ${
                        star <= estrellasChofer ? 'text-amber-400 fill-amber-400' : 'text-slate-300 dark:text-slate-600'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>

            {/* Estrellas Vehículo / Puntualidad */}
            <div className="p-3 bg-gray-50 dark:bg-slate-800/60 rounded-xl space-y-1.5 text-center">
              <span className="text-xs font-bold text-slate-500 uppercase">{labelEstrella2}</span>
              <div className="flex justify-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setEstrellasVehiculo(star)}
                    className="p-1 transition-transform hover:scale-125"
                  >
                    <Star
                      className={`w-6 h-6 ${
                        star <= estrellasVehiculo ? 'text-amber-400 fill-amber-400' : 'text-slate-300 dark:text-slate-600'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>

            {/* Tags Predefinidos */}
            <div>
              <span className="text-xs font-bold text-slate-500 uppercase block mb-1.5">
                {preguntaTags}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {tagsDisponibles.map((tag) => {
                  const selected = tagsSeleccionados.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        if (selected) {
                          setTagsSeleccionados(tagsSeleccionados.filter((t) => t !== tag));
                        } else {
                          setTagsSeleccionados([...tagsSeleccionados, tag]);
                        }
                      }}
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition-all ${
                        selected
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200'
                          : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3 inline mr-1 text-emerald-600" />}
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Comentario opcional */}
            <div>
              <textarea
                value={comentarioCalificacion}
                onChange={(e) => setComentarioCalificacion(e.target.value)}
                placeholder="Comentarios adicionales para control de calidad (opcional)..."
                rows={2}
                className="w-full p-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:ring-1 focus:ring-primary-500"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setIsRatingModalOpen(false);
                  setViajeParaCalificar(null);
                }}
                className="py-2.5 px-4 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-slate-500 hover:bg-gray-100"
              >
                Omitir
              </button>
              <button
                type="button"
                onClick={handleEnviarCalificacion}
                disabled={isEnviandoCalificacion}
                className="flex-1 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md"
              >
                {isEnviandoCalificacion ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                ) : (
                  <span>Enviar Calificación</span>
                )}
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* ======================================================== */}
      {/* MODAL 3: COMPARTIR VIAJE EN TIEMPO REAL */}
      {/* ======================================================== */}
      {isShareModalOpen && activeViaje && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 border border-gray-200 dark:border-slate-800 shadow-2xl space-y-4 animate-scale-up">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2 text-purple-600">
                <Share2 className="w-5 h-5" />
                <h3 className="font-bold text-base text-slate-900 dark:text-white">Compartir viaje en vivo</h3>
              </div>
              <button
                onClick={() => setIsShareModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Envía este enlace seguro a tus amigos o familiares para que puedan seguir en vivo el trayecto de tu auto.
            </p>

            <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 flex items-center justify-between gap-2">
              <span className="text-xs font-mono text-slate-700 dark:text-slate-200 truncate flex-1">
                {typeof window !== 'undefined' ? `${window.location.origin}/track/${activeViaje.trackingToken}` : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    navigator.clipboard.writeText(`${window.location.origin}/track/${activeViaje.trackingToken}`);
                    setCopiedShare(true);
                    toast.success('¡Enlace copiado al portapapeles!');
                    setTimeout(() => setCopiedShare(false), 2500);
                  }
                }}
                className="px-2.5 py-1.5 bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 rounded-lg text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1 shrink-0"
              >
                {copiedShare ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedShare ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>

            {/* Botón WhatsApp */}
            {(() => {
              const autoShare = activeViaje.vehiculo || activeViaje.chofer?.vehiculo;
              const choferShare = activeViaje.chofer
                ? `${activeViaje.chofer.nombre} ${activeViaje.chofer.apellido || ''}`.trim()
                : null;
              const trackUrl =
                typeof window !== 'undefined' ? `${window.location.origin}/track/${activeViaje.trackingToken}` : '';
              const detallesAuto = [
                choferShare ? `Chofer: ${choferShare}` : null,
                autoShare ? `Auto: ${autoShare.marca} ${autoShare.modelo} (${autoShare.patente})` : null,
              ]
                .filter(Boolean)
                .join(' · ');
              const msg = [
                'Hola! Te comparto el seguimiento en vivo de mi viaje en Remises Bruno:',
                detallesAuto || null,
                trackUrl,
              ]
                .filter(Boolean)
                .join('\n');
              return (
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(msg)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 shadow-md transition-colors"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Enviar directo por WhatsApp</span>
                </a>
              );
            })()}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 4: BOTÓN DE EMERGENCIA / SOS */}
      {/* ======================================================== */}
      {isSosModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 border-2 border-rose-500 shadow-2xl space-y-4 animate-scale-up">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2 text-rose-600">
                <ShieldAlert className="w-6 h-6 animate-bounce" />
                <h3 className="font-black text-base text-rose-600">Emergencia</h3>
              </div>
              <button
                onClick={() => setIsSosModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300">
              Si te encuentras ante una situación de peligro, utiliza cualquiera de estos accesos directos inmediatos:
            </p>

            <div className="space-y-2">
              <a
                href="tel:911"
                className="w-full py-3.5 bg-rose-600 hover:bg-rose-700 text-white font-black text-sm rounded-xl flex items-center justify-center gap-2 shadow-lg"
              >
                <Phone className="w-5 h-5" />
                <span>Llamar al 911</span>
              </a>

              {activeViaje?.remiseria?.telefono && (
                <a
                  href={`tel:${activeViaje.remiseria.telefono}`}
                  className="w-full py-3 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2"
                >
                  <Phone className="w-4 h-4" />
                  <span>Llamar a Central de la Remisería ({activeViaje.remiseria.telefono})</span>
                </a>
              )}

              <button
                type="button"
                onClick={handleEmitirAlertaSos}
                disabled={isSendingSos}
                className="w-full py-3 bg-amber-500 hover:bg-amber-600 text-white font-black text-xs rounded-xl flex items-center justify-center gap-2 shadow-md"
              >
                {isSendingSos ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                ) : (
                  <>
                    <ShieldAlert className="w-4 h-4" />
                    <span>Emitir Alerta SOS con mis Coordenadas a la Central</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 5: AGREGAR PARADA INTERMEDIA EN CURSO */}
      {/* ======================================================== */}
      {isAddStopModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 border border-gray-200 dark:border-slate-800 shadow-2xl space-y-4 animate-scale-up">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2 text-amber-600">
                <Plus className="w-5 h-5" />
                <h3 className="font-bold text-base text-slate-900 dark:text-white">Agregar parada en curso</h3>
              </div>
              <button
                onClick={() => setIsAddStopModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Ingresá la dirección de la parada. El precio del viaje se actualiza y le avisamos al chofer.
            </p>

            <div className="relative">
              <div className="relative">
                <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-500">
                  <MapPin className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  value={nuevaParadaDireccion}
                  onChange={(e) => {
                    setNuevaParadaDireccion(e.target.value);
                    setIsNuevaParadaSelected(false);
                    setNuevaParadaCoords(null);
                  }}
                  placeholder="¿Dónde es la parada? (Ej: Av. Mitre 250)"
                  className="w-full pl-10 pr-9 p-3 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 font-medium placeholder-gray-400"
                  autoFocus
                />
                {isSearchingParada && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-amber-600"></div>
                  </div>
                )}
              </div>

              {/* Lista flotante de sugerencias encontradas desde Maps */}
              {nuevaParadaSuggestions.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-2xl z-50 max-h-52 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-800">
                  {nuevaParadaSuggestions.map((sug, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setNuevaParadaDireccion(sug.display_name);
                        setNuevaParadaCoords({ lat: parseFloat(sug.lat), lon: parseFloat(sug.lon) });
                        setIsNuevaParadaSelected(true);
                        setNuevaParadaSuggestions([]);
                      }}
                      className="w-full text-left p-3 text-xs hover:bg-amber-50/50 dark:hover:bg-slate-800 flex items-start gap-2.5 transition-colors group"
                    >
                      <MapPin className="w-3.5 h-3.5 text-amber-500 mt-0.5 shrink-0 group-hover:scale-110 transition-transform" />
                      <div className="flex-1 min-w-0">
                        <span className="font-semibold text-slate-800 dark:text-slate-100 block truncate">
                          {sug.display_name.split(',')[0]}
                        </span>
                        <span className="text-xs text-slate-400 dark:text-slate-400 block truncate">
                          {sug.display_name.split(',').slice(1).join(',').trim()}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {nuevaParadaCoords && (
                <div className="mt-2 flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-semibold bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/60">
                  <Check className="w-3.5 h-3.5" />
                  <span>Dirección validada en Maps</span>
                </div>
              )}
              {nuevaParadaDireccion.trim().length >= 3 && !tieneAlturaDireccion(nuevaParadaDireccion, nuevaParadaCoords) && nuevaParadaSuggestions.length === 0 && (
                <p className="mt-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                  Falta la altura (calle y número).
                </p>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsAddStopModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-gray-100"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleAgregarParadaEnCurso}
                disabled={isAddingStop || !nuevaParadaDireccion.trim()}
                className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md"
              >
                {isAddingStop ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                ) : (
                  <span>Agregar Parada</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
