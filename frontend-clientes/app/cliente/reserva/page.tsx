'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useAuth } from '@/contexts/AuthContext';
import { useAppTracking } from '@/hooks/useAppTracking';
import { clienteService, coordinadorDashboardService, remiseriaService, getSocketUrl, resolverCoordenadasSiFalta } from '@/lib/api';
import { subscribeToPushNotifications } from '@/lib/pushNotifications';
import { io, Socket } from 'socket.io-client';
import {
  Calendar,
  MapPin,
  Clock,
  ArrowLeft,
  ArrowRight,
  Loader2,
  Navigation,
  Repeat,
  Car,
  Search,
  Users,
  Home,
  Briefcase,
  Dumbbell,
  Heart,
  GraduationCap,
  Check,
  PawPrint,
  Accessibility,
  MessageSquare,
} from 'lucide-react';
import SugerenciaTexto from '@/components/SugerenciaDireccion';
import ListaRecientes, { useDireccionesRecientes, type DireccionReciente } from '@/components/DireccionesRecientes';
import { obtenerPosicionPrecisa, direccionDesdeCoords, textoDireccion, tieneAlturaDireccion } from '@/lib/ubicacion';
import type { DireccionFrecuente } from '@/types';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
const AjustarPuntoMapa = dynamic(() => import('@/components/AjustarPuntoMapa'), { ssr: false });

interface ReservaForm {
  origen: string;
  destino: string;
  fechaInicio: string;
  horaInicio: string;
  tipoReserva: 'unica' | 'periodica';
  fechaFin?: string;
  diasSemana: string[];
  horaFin?: string;
  observaciones: string;
  preferenciaSexoChofer: 'INDISTINTO' | 'FEMENINO' | 'MASCULINO';
  conMascota: boolean;
  conSillaRuedas: boolean;
  conBaul: boolean;
  conRetorno: boolean;
  cantidadPasajeros: number;
}

interface CotizacionReservaState {
  precio: number | null;
  distancia: string;
  tiempo: string;
  esOrigenRemoto: boolean;
  tienePeajes: boolean;
  requiereCotizacionCoordinador: boolean;
  esLargaDistancia: boolean;
  cotizacionId: string | null;
  cotizacionEstado: 'PENDIENTE_PRECIO' | 'COTIZADA' | 'CANCELADA' | null;
  notasCoordinador: string | null;
}

export default function NuevaReserva() {
  const { user } = useAuth();
  const router = useRouter();
  useAppTracking('CLIENTE_NUEVA_RESERVA');
  
  const [isLoading, setIsLoading] = useState(false);
  const [ubicacionActual, setUbicacionActual] = useState<{ lat: number; lng: number; direccion: string } | null>(null);
  const [origenSuggestions, setOrigenSuggestions] = useState<any[]>([]);
  const [destinoSuggestions, setDestinoSuggestions] = useState<any[]>([]);
  const [isOrigenSelected, setIsOrigenSelected] = useState(false);
  const [isDestinoSelected, setIsDestinoSelected] = useState(false);
  const [origenCoords, setOrigenCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [destinoCoords, setDestinoCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [isCalculandoCotizacion, setIsCalculandoCotizacion] = useState(false);
  const [cotizacionReserva, setCotizacionReserva] = useState<CotizacionReservaState | null>(null);
  const [remiseriaIdActiva, setRemiseriaIdActiva] = useState<string | null>(null);
  // Reserva en pasos: 1 recorrido, 2 cuándo, 3 detalles, 4 confirmar
  const [paso, setPaso] = useState<1 | 2 | 3 | 4>(1);
  const [avanzando, setAvanzando] = useState(false);
  const [buscandoGps, setBuscandoGps] = useState(false);
  const { recientes } = useDireccionesRecientes(Boolean(user));
  const [campoEnfocado, setCampoEnfocado] = useState<'origen' | 'destino' | null>(null);
  const [ajustandoPunto, setAjustandoPunto] = useState<'origen' | 'destino' | null>(null);

  const cotizacionReservaRef = useRef<CotizacionReservaState | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const notifiedCotizacionIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    cotizacionReservaRef.current = cotizacionReserva;
  }, [cotizacionReserva]);
  
  const [formData, setFormData] = useState<ReservaForm>({
    origen: '',
    destino: '',
    fechaInicio: '',
    horaInicio: '',
    tipoReserva: 'unica',
    diasSemana: [],
    observaciones: '',
    preferenciaSexoChofer: (user?.cliente?.preferenciaSexoChofer as 'INDISTINTO' | 'FEMENINO' | 'MASCULINO') || 'INDISTINTO',
    conMascota: false,
    conSillaRuedas: false,
    conBaul: false,
    conRetorno: false,
    cantidadPasajeros: 1
  });

  const prefSexoUsuario = user?.cliente?.preferenciaSexoChofer;
  useEffect(() => {
    if (prefSexoUsuario) {
      setFormData((prev) => ({
        ...prev,
        preferenciaSexoChofer: prefSexoUsuario as 'INDISTINTO' | 'FEMENINO' | 'MASCULINO',
      }));
    }
  }, [prefSexoUsuario]);

  const [estadoAgencia, setEstadoAgencia] = useState<{
    abierta: boolean;
    motivo?: string;
    mensaje?: string;
    reaperturaEstimada?: string;
  }>({ abierta: true });

  useEffect(() => {
    remiseriaService.getActiva().then((res) => {
      if (res.success && res.data) {
        if (res.data.id) {
          setRemiseriaIdActiva(res.data.id);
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
    }).catch(err => console.warn('Error obteniendo estado de remiseria:', err));
  }, []);

  const resolvedRemiseriaId = user?.cliente?.remiseriaId || remiseriaIdActiva || null;
  const resolvedRemiseriaIdRef = useRef<string | null>(resolvedRemiseriaId);
  const skipNextAutoCalcReservaRef = useRef<boolean>(false);

  useEffect(() => {
    resolvedRemiseriaIdRef.current = resolvedRemiseriaId;
    if (resolvedRemiseriaId && socketRef.current?.connected) {
      socketRef.current.emit('join_room', { remiseriaId: resolvedRemiseriaId });
    }
  }, [resolvedRemiseriaId]);

  const restaurarCotizacionReserva = async (cotizacionId: string) => {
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

      skipNextAutoCalcReservaRef.current = Boolean(oCoords && dCoords);

      setFormData((prev) => ({
        ...prev,
        origen: cot.origen || prev.origen,
        destino: cot.destino || prev.destino,
        conMascota: typeof cot.conMascota === 'boolean' ? cot.conMascota : prev.conMascota,
        conSillaRuedas: typeof cot.conSillaRuedas === 'boolean' ? cot.conSillaRuedas : prev.conSillaRuedas,
        conBaul: typeof cot.conBaul === 'boolean' ? cot.conBaul : prev.conBaul,
        observaciones: cot.observaciones ?? prev.observaciones,
      }));
      if (oCoords) {
        setOrigenCoords(oCoords);
        setIsOrigenSelected(true);
      }
      if (dCoords) {
        setDestinoCoords(dCoords);
        setIsDestinoSelected(true);
      }

      setCotizacionReserva({
        precio: cot.estado === 'COTIZADA' ? cot.precioAsignado ?? null : null,
        distanciaKm: cot.distanciaKm ?? null,
        tiempoEstimado: cot.tiempoEstimado ?? null,
        requiereCotizacionCoordinador: true,
        cotizacionId: cot.id,
        cotizacionEstado: cot.estado,
        notasCoordinador: cot.notasCoordinador ?? null,
      });
    } catch {
      // Ignorar errores al restaurar cotización de reserva
    }
  };

  useEffect(() => {
    if (!user?.cliente?.id || typeof window === 'undefined') return;
    const cotIdParam = new URLSearchParams(window.location.search).get('cotizacionId');
    if (cotIdParam) {
      restaurarCotizacionReserva(cotIdParam);
    }
    const onAbrirCotizacion = (ev: Event) => {
      const detail = (ev as CustomEvent<{ cotizacionId?: string }>).detail;
      if (detail?.cotizacionId) {
        restaurarCotizacionReserva(detail.cotizacionId);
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
    estado?: string;
    precioAsignado?: number | null;
    notasCoordinador?: string | null;
  }) => {
    const targetId = data?.cotizacionId || data?.id;
    if (typeof window !== 'undefined' && targetId) {
      window.dispatchEvent(new Event('cliente-cotizaciones-refresh'));
    }
    const current = cotizacionReservaRef.current;
    if (!targetId || !current?.cotizacionId || current.cotizacionId !== targetId) {
      return;
    }

    if (data.estado === 'COTIZADA' && typeof data.precioAsignado === 'number' && data.precioAsignado > 0) {
      setCotizacionReserva((prev) =>
        prev && prev.cotizacionId === targetId
          ? {
              ...prev,
              precio: data.precioAsignado ?? null,
              cotizacionEstado: 'COTIZADA',
              notasCoordinador: data.notasCoordinador ?? prev.notasCoordinador ?? null,
            }
          : prev
      );

      if (!notifiedCotizacionIdsRef.current.has(targetId)) {
        notifiedCotizacionIdsRef.current.add(targetId);
        toast.success(
          `¡Precio confirmado para tu reserva! Tarifa: $${Number(data.precioAsignado).toLocaleString('es-AR')}`,
          { duration: 7000, icon: '💰' }
        );
      }
    } else if (data.estado === 'CANCELADA') {
      setCotizacionReserva((prev) =>
        prev && prev.cotizacionId === targetId
          ? {
              ...prev,
              cotizacionEstado: 'CANCELADA',
              notasCoordinador: data.notasCoordinador ?? prev.notasCoordinador ?? null,
            }
          : prev
      );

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

  useEffect(() => {
    const socket = io(getSocketUrl(), {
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
      if (resolvedRemiseriaIdRef.current) {
        socket.emit('join_room', { remiseriaId: resolvedRemiseriaIdRef.current });
      }
    });

    socket.on('cotizacion_larga_distancia_respondida', (data: any) => {
      aplicarCotizacionRespondidaRef.current(data);
    });

    return () => {
      socketRef.current = null;
      socket.disconnect();
    };
  }, []);

  // Polling de respaldo cada 5s cuando hay una cotización >= 20 km pendiente de precio
  useEffect(() => {
    if (!user?.cliente?.id) return;
    const cotId = cotizacionReserva?.cotizacionId;
    if (!cotizacionReserva?.requiereCotizacionCoordinador || !cotId) return;
    if (
      cotizacionReserva.cotizacionEstado === 'COTIZADA' ||
      cotizacionReserva.cotizacionEstado === 'CANCELADA'
    ) {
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
          });
        }
      } catch {
        // Ignorar fallos transitorios en polling de respaldo
      }
    };

    const interval = setInterval(consultarCotizacion, 5000);
    return () => clearInterval(interval);
  }, [
    user?.cliente?.id,
    cotizacionReserva?.requiereCotizacionCoordinador,
    cotizacionReserva?.cotizacionId,
    cotizacionReserva?.cotizacionEstado,
  ]);

  useEffect(() => {
    if (isOrigenSelected || !formData.origen || formData.origen.length < 3) {
      setOrigenSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await clienteService.buscarSugerencias(formData.origen, 'origen');
        if (res.success && res.data) {
          setOrigenSuggestions(res.data);
        }
      } catch (err) {
        console.error(err);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [formData.origen, isOrigenSelected]);

  useEffect(() => {
    if (isDestinoSelected || !formData.destino || formData.destino.length < 3) {
      setDestinoSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await clienteService.buscarSugerencias(formData.destino, 'destino');
        if (res.success && res.data) {
          setDestinoSuggestions(res.data);
        }
      } catch (err) {
        console.error(err);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [formData.destino, isDestinoSelected]);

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

  const handleSelectOrigen = (item: any) => {
    const lat = parseFloat(item.lat);
    const lon = parseFloat(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setIsOrigenSelected(false);
      setOrigenCoords(null);
      toast.error('No pudimos obtener las coordenadas del origen. Elegí otra opción de la lista.');
      return;
    }
    setFormData(prev => ({ ...prev, origen: item.display_name }));
    setOrigenCoords({ lat, lon });
    setIsOrigenSelected(true);
    setOrigenSuggestions([]);
    setCotizacionReserva(null);
  };

  const aplicarReciente = async (campo: 'origen' | 'destino', r: DireccionReciente) => {
    setCampoEnfocado(null);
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
        setFormData(prev => ({ ...prev, origen: r.direccion }));
        setIsOrigenSelected(false);
        setOrigenCoords(null);
      } else {
        setFormData(prev => ({ ...prev, destino: r.direccion }));
        setIsDestinoSelected(false);
        setDestinoCoords(null);
      }
      setCotizacionReserva(null);
      toast.error('No pudimos ubicar esa dirección reciente. Elegí una opción de la lista.');
      return;
    }
    const item = { display_name: r.direccion, lat: String(latNum), lon: String(lonNum) };
    if (campo === 'origen') {
      handleSelectOrigen(item);
    } else {
      handleSelectDestino(item);
    }
  };

  const handleSelectDestino = (item: any) => {
    const lat = parseFloat(item.lat);
    const lon = parseFloat(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setIsDestinoSelected(false);
      setDestinoCoords(null);
      toast.error('No pudimos obtener las coordenadas del destino. Elegí otra opción de la lista.');
      return;
    }
    setFormData(prev => ({ ...prev, destino: item.display_name }));
    setDestinoCoords({ lat, lon });
    setIsDestinoSelected(true);
    setDestinoSuggestions([]);
    setCotizacionReserva(null);
  };

  const calcularCotizacionReserva = async (silencioso = false, conRetornoOverride?: boolean): Promise<boolean> => {
    if (!formData.origen.trim() || !formData.destino.trim()) {
      if (!silencioso) {
        toast.error('Ingresá el origen y el destino');
      }
      return false;
    }
    if (!isOrigenSelected || !origenCoords || !Number.isFinite(origenCoords.lat) || !Number.isFinite(origenCoords.lon)) {
      if (!silencioso) toast.error('Seleccioná el origen desde la lista de sugerencias.');
      return false;
    }
    if (!isDestinoSelected || !destinoCoords || !Number.isFinite(destinoCoords.lat) || !Number.isFinite(destinoCoords.lon)) {
      if (!silencioso) toast.error('Seleccioná el destino desde la lista de sugerencias.');
      return false;
    }
    if (!tieneAlturaDireccion(formData.origen, origenCoords)) {
      if (!silencioso) toast.error('El origen debe incluir la altura (calle y número)');
      return false;
    }
    if (!tieneAlturaDireccion(formData.destino, destinoCoords)) {
      if (!silencioso) toast.error('El destino debe incluir la altura (calle y número)');
      return false;
    }

    setIsCalculandoCotizacion(true);
    try {
      const [resolvedOrigen, resolvedDestino] = await Promise.all([
        resolverCoordenadasSiFalta(formData.origen, origenCoords, origenSuggestions, 'origen'),
        resolverCoordenadasSiFalta(formData.destino, destinoCoords, destinoSuggestions, 'destino'),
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
        formData.origen,
        formData.destino,
        resolvedOrigen?.lat,
        resolvedOrigen?.lon,
        resolvedDestino?.lat,
        resolvedDestino?.lon,
        undefined,
        user?.cliente?.id,
        undefined,
        { conRetorno: conRetornoOverride ?? formData.conRetorno }
      );

      if (res.success && res.data) {
        const data = res.data;
        if (typeof data.latOrigen === 'number' && typeof data.lonOrigen === 'number' && !origenCoords) {
          setOrigenCoords({ lat: data.latOrigen, lon: data.lonOrigen });
          setIsOrigenSelected(true);
        }
        if (typeof data.latDestino === 'number' && typeof data.lonDestino === 'number' && !destinoCoords) {
          setDestinoCoords({ lat: data.latDestino, lon: data.lonDestino });
          setIsDestinoSelected(true);
        }

        const requiereCotizacion = Boolean(data.requiereCotizacionCoordinador);
        if (
          requiereCotizacion &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          subscribeToPushNotifications().catch(() => {});
        }

        setCotizacionReserva({
          precio: requiereCotizacion ? null : data.precioEstimado,
          distancia: data.distanciaViaje
            ? `${data.distanciaViaje} km`
            : data.distancia
              ? `${data.distancia} km`
              : 'Calculada',
          tiempo: data.tiempoEstimado ? `${data.tiempoEstimado} min` : '10-15 min',
          esOrigenRemoto: Boolean(data.esOrigenRemoto),
          tienePeajes: Boolean(data.tienePeajes),
          requiereCotizacionCoordinador: requiereCotizacion,
          esLargaDistancia: Boolean(data.esLargaDistancia ?? requiereCotizacion),
          cotizacionId: data.cotizacionId || null,
          cotizacionEstado: requiereCotizacion ? 'PENDIENTE_PRECIO' : null,
          notasCoordinador: null,
        });
        return true;
      } else if (!silencioso) {
        setCotizacionReserva(null);
        toast.error(
          res.message ||
            'No pudimos ubicar esa dirección en el mapa. Seleccioná una opción de la lista o verificá que esté bien escrita.',
          { duration: 6000 }
        );
      }
    } catch {
      if (!silencioso) {
        toast.error('No pudimos calcular el precio. Probá de nuevo.');
      }
    } finally {
      setIsCalculandoCotizacion(false);
    }
    return false;
  };

  useEffect(() => {
    if (!isOrigenSelected || !origenCoords || !isDestinoSelected || !destinoCoords) return;
    if (!tieneAlturaDireccion(formData.origen, origenCoords) || !tieneAlturaDireccion(formData.destino, destinoCoords)) return;
    if (skipNextAutoCalcReservaRef.current) {
      skipNextAutoCalcReservaRef.current = false;
      return;
    }

    const timer = setTimeout(() => {
      calcularCotizacionReserva(true);
    }, 250);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOrigenSelected, origenCoords, isDestinoSelected, destinoCoords]);

  const diasSemana = [
    { value: 'LUNES', label: 'Lunes' },
    { value: 'MARTES', label: 'Martes' },
    { value: 'MIERCOLES', label: 'Miércoles' },
    { value: 'JUEVES', label: 'Jueves' },
    { value: 'VIERNES', label: 'Viernes' },
    { value: 'SABADO', label: 'Sábado' },
    { value: 'DOMINGO', label: 'Domingo' }
  ];

  const handleDiaSemanaChange = (dia: string) => {
    setFormData(prev => ({
      ...prev,
      diasSemana: prev.diasSemana.includes(dia)
        ? prev.diasSemana.filter(d => d !== dia)
        : [...prev.diasSemana, dia]
    }));
  };

  const evaluarCierreEnFecha = (dateToCheck: Date): { cerrada: boolean; mensaje: string; reapertura?: string } => {
    const month = dateToCheck.getMonth() + 1;
    const day = dateToCheck.getDate();
    const timeDec = dateToCheck.getHours() + dateToCheck.getMinutes() / 60;

    // NAVIDAD: 24/12 desde las 18:00 hs hasta el 25/12 a las 19:00 hs
    const isNavidadEve = (month === 12 && day === 24 && timeDec >= 18);
    const isNavidadDay = (month === 12 && day === 25 && timeDec < 19);
    if (isNavidadEve || isNavidadDay) {
      return {
        cerrada: true,
        mensaje: '🎄 Por vísperas y celebración de Navidad, la central permanecerá cerrada desde el 24/12 a las 18:00 hs hasta el 25/12 a las 19:00 hs.',
        reapertura: '25/12 a las 19:00 hs'
      };
    }

    // AÑO NUEVO: 31/12 desde las 18:00 hs hasta el 01/01 a las 19:00 hs
    const isNewYearEve = (month === 12 && day === 31 && timeDec >= 18);
    const isNewYearDay = (month === 1 && day === 1 && timeDec < 19);
    if (isNewYearEve || isNewYearDay) {
      return {
        cerrada: true,
        mensaje: '🎆 Por vísperas y celebración de Fin de Año, la central permanecerá cerrada desde el 31/12 a las 18:00 hs hasta el 01/01 a las 19:00 hs.',
        reapertura: '01/01 a las 19:00 hs'
      };
    }

    // Cierre manual vigente
    if (!estadoAgencia.abierta) {
      return {
        cerrada: true,
        mensaje: estadoAgencia.mensaje || 'La agencia se encuentra momentáneamente en pausa.',
        reapertura: estadoAgencia.reaperturaEstimada
      };
    }

    return { cerrada: false, mensaje: '' };
  };

  const obtenerUbicacionActual = async () => {
    setBuscandoGps(true);
    const toastId = toast.loading('Buscando tu ubicación…');
    try {
      const pos = await obtenerPosicionPrecisa();
      const dir = await direccionDesdeCoords(pos.lat, pos.lon);
      let texto = dir ? textoDireccion(dir) : '';
      if (!texto) {
        try {
          const bRes = await clienteService.getUbicacionActual(pos.lat, pos.lon);
          if (bRes.success && bRes.data?.direccion) texto = bRes.data.direccion;
        } catch {}
      }
      if (!texto) texto = 'Mi ubicación actual';

      setUbicacionActual({ lat: pos.lat, lng: pos.lon, direccion: texto });
      setFormData((prev) => ({ ...prev, origen: texto }));
      setOrigenCoords({ lat: pos.lat, lon: pos.lon });
      setIsOrigenSelected(true);
      setOrigenSuggestions([]);
      setCotizacionReserva(null);
      toast.success(
        dir && !dir.altura ? `Estás sobre ${dir.calle}. Si querés, agregá la altura.` : `Origen: ${texto}`,
        { id: toastId, duration: 4000 }
      );
    } catch (error: any) {
      toast.error(
        error?.code === 1
          ? 'No tenemos permiso para ver tu ubicación. Habilitalo en los ajustes del celular o escribí la dirección.'
          : 'No pudimos encontrar tu ubicación. Escribí la dirección.',
        { id: toastId, duration: 5000 }
      );
    } finally {
      setBuscandoGps(false);
    }
  };

  // Lugares frecuentes del perfil (Casa, Trabajo, etc.)
  const direccionesFrecuentes: DireccionFrecuente[] = useMemo(() => {
    const raw = user?.cliente?.direccionesFrecuentes;
    if (!raw) {
      return user?.cliente?.direccion
        ? [{ id: 'casa-def', alias: 'Casa', direccion: user.cliente.direccion, icono: 'home' } as DireccionFrecuente]
        : [];
    }
    try {
      const lista = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return Array.isArray(lista) ? lista : [];
    } catch {
      return [];
    }
  }, [user]);

  const iconoFrecuente = (icono?: string) => {
    const cls = 'w-3.5 h-3.5';
    switch (icono) {
      case 'home': return <Home className={`${cls} text-emerald-500`} />;
      case 'briefcase': return <Briefcase className={`${cls} text-blue-500`} />;
      case 'dumbbell': return <Dumbbell className={`${cls} text-purple-500`} />;
      case 'heart': return <Heart className={`${cls} text-rose-500`} />;
      case 'graduation': return <GraduationCap className={`${cls} text-amber-500`} />;
      default: return <MapPin className={`${cls} text-primary-500`} />;
    }
  };

  // Va al origen si está vacío; si no, al destino
  const aplicarFrecuente = async (dir: DireccionFrecuente) => {
    const enOrigen = !formData.origen.trim();
    let coords =
      typeof dir.latitud === 'number' && typeof dir.longitud === 'number'
        ? { lat: dir.latitud, lon: dir.longitud }
        : null;
    if (!coords) {
      try {
        const res = await coordinadorDashboardService.geocode(dir.direccion);
        if (res.success && res.data && res.data[0]) {
          coords = { lat: parseFloat(res.data[0].lat), lon: parseFloat(res.data[0].lon) };
        }
      } catch {}
    }
    setCotizacionReserva(null);
    const coordsValidas = Boolean(coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lon));
    if (enOrigen) {
      setFormData((prev) => ({ ...prev, origen: dir.direccion }));
      setOrigenCoords(coordsValidas ? coords : null);
      setIsOrigenSelected(coordsValidas);
      setOrigenSuggestions([]);
    } else {
      setFormData((prev) => ({ ...prev, destino: dir.direccion }));
      setDestinoCoords(coordsValidas ? coords : null);
      setIsDestinoSelected(coordsValidas);
      setDestinoSuggestions([]);
    }
    if (!coordsValidas) {
      toast.error('No pudimos ubicar esa dirección guardada. Elegí una opción de la lista.');
    }
  };

  // ---- Validación por paso ----
  const validarRecorrido = (): boolean => {
    if (!formData.origen.trim()) return void toast.error('Ingresá desde dónde salís'), false;
    if (!isOrigenSelected || !origenCoords || !Number.isFinite(origenCoords.lat) || !Number.isFinite(origenCoords.lon)) {
      toast.error('Seleccioná el origen desde la lista de sugerencias.');
      return false;
    }
    if (!tieneAlturaDireccion(formData.origen, origenCoords)) {
      toast.error('El origen debe incluir la altura (calle y número)');
      return false;
    }
    if (!formData.destino.trim()) return void toast.error('Ingresá a dónde vas'), false;
    if (!isDestinoSelected || !destinoCoords || !Number.isFinite(destinoCoords.lat) || !Number.isFinite(destinoCoords.lon)) {
      toast.error('Seleccioná el destino desde la lista de sugerencias.');
      return false;
    }
    if (!tieneAlturaDireccion(formData.destino, destinoCoords)) {
      toast.error('El destino debe incluir la altura (calle y número)');
      return false;
    }
    if (cotizacionReserva?.cotizacionEstado === 'CANCELADA') {
      toast.error('La cotización fue cancelada. Cambiá el recorrido o volvé a cotizar.');
      return false;
    }
    return true;
  };

  const validarCuando = (): boolean => {
    if (!formData.fechaInicio) return void toast.error('Elegí el día del viaje'), false;
    if (!formData.horaInicio) return void toast.error('Elegí la hora del viaje'), false;
    const fechaHora = new Date(`${formData.fechaInicio}T${formData.horaInicio}`);
    if (fechaHora <= new Date()) return void toast.error('El día y la hora tienen que ser a futuro'), false;
    const cierre = evaluarCierreEnFecha(fechaHora);
    if (cierre.cerrada) {
      toast.error(`La agencia está cerrada en ese horario: ${cierre.mensaje}`, { duration: 6000 });
      return false;
    }
    if (formData.tipoReserva === 'periodica') {
      if (formData.diasSemana.length === 0) return void toast.error('Elegí al menos un día de la semana'), false;
      if (formData.fechaFin && new Date(formData.fechaFin) <= new Date(formData.fechaInicio)) {
        toast.error('La fecha de fin tiene que ser posterior al inicio');
        return false;
      }
    }
    return true;
  };

  const continuar = async () => {
    if (paso === 1) {
      if (!validarRecorrido()) return;
      // Si escribió las direcciones sin elegirlas de la lista, se calcula el precio antes de seguir
      if (!cotizacionReserva) {
        setAvanzando(true);
        const ok = await calcularCotizacionReserva(false);
        setAvanzando(false);
        if (!ok) return;
      }
      setPaso(2);
    } else if (paso === 2) {
      if (validarCuando()) setPaso(3);
    } else if (paso === 3) {
      setPaso(4);
    }
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const volver = () => {
    if (paso === 1) router.push('/cliente/app');
    else setPaso((paso - 1) as 1 | 2 | 3);
  };

  const validarFormulario = () => {
    if (!formData.origen.trim()) {
      toast.error('El origen es requerido');
      return false;
    }
    if (!formData.destino.trim()) {
      toast.error('El destino es requerido');
      return false;
    }
    if (!formData.fechaInicio) {
      toast.error('La fecha de inicio es requerida');
      return false;
    }
    if (!formData.horaInicio) {
      toast.error('La hora de inicio es requerida');
      return false;
    }

    const fechaHora = new Date(`${formData.fechaInicio}T${formData.horaInicio}`);
    if (fechaHora <= new Date()) {
      toast.error('El día y la hora tienen que ser a futuro');
      return false;
    }

    // Validar si cae en horario de fiestas o cierre de la agencia
    const checkCierre = evaluarCierreEnFecha(fechaHora);
    if (checkCierre.cerrada) {
      toast.error(`La agencia está cerrada en ese horario: ${checkCierre.mensaje}`, { duration: 6000 });
      return false;
    }

    if (formData.tipoReserva === 'periodica') {
      if (formData.diasSemana.length === 0) {
        toast.error('Elegí al menos un día de la semana');
        return false;
      }
      if (formData.fechaFin && new Date(formData.fechaFin) <= new Date(formData.fechaInicio)) {
        toast.error('La fecha de fin debe ser posterior a la fecha de inicio');
        return false;
      }
    }

    if (cotizacionReserva?.requiereCotizacionCoordinador) {
      if (cotizacionReserva.cotizacionEstado === 'CANCELADA') {
        toast.error('La cotización fue cancelada. Cambiá la ruta o volvé a cotizar para continuar.');
        return false;
      }
      if (
        !cotizacionReserva.cotizacionId ||
        cotizacionReserva.cotizacionEstado !== 'COTIZADA' ||
        typeof cotizacionReserva.precio !== 'number' ||
        cotizacionReserva.precio <= 0
      ) {
        toast.error('Aguardá a que el coordinador confirme el precio de tu reserva de larga distancia.');
        return false;
      }
    }

    return true;
  };

  const crearReserva = async () => {
    // Si algo de un paso anterior quedó mal, se vuelve directo a ese paso
    if (!validarRecorrido()) return void setPaso(1);
    if (!validarCuando()) return void setPaso(2);
    if (!validarFormulario()) return;

    setIsLoading(true);
    try {
      const datosReserva = {
        origen: formData.origen,
        destino: formData.destino,
        fechaInicio: formData.fechaInicio,
        horaInicio: formData.horaInicio,
        tipoReserva: formData.tipoReserva,
        fechaFin: formData.fechaFin || undefined,
        diasSemana: formData.tipoReserva === 'periodica' ? formData.diasSemana : undefined,
        horaFin: formData.horaFin || undefined,
        observaciones: formData.observaciones || undefined,
        latitudOrigen: origenCoords?.lat,
        longitudOrigen: origenCoords?.lon,
        latitudDestino: destinoCoords?.lat,
        longitudDestino: destinoCoords?.lon,
        preferenciaSexoChofer: formData.preferenciaSexoChofer,
        conMascota: formData.conMascota,
        conSillaRuedas: formData.conSillaRuedas,
        conBaul: formData.conBaul,
        conRetorno: formData.conRetorno,
        cantidadPasajeros: formData.cantidadPasajeros,
        cotizacionId: cotizacionReserva?.cotizacionId || undefined,
      };

      const res = await clienteService.crearReserva(datosReserva);

      if (res.success) {
        toast.success('¡Listo! Tu reserva quedó registrada.');
        router.push('/cliente/viajes');
      } else {
        if (
          res.code === 'REQUIERE_COTIZACION_COORDINADOR' ||
          res.code === 'COTIZACION_RUTA_NO_COINCIDE'
        ) {
          toast.error(
            res.message ||
              'Este viaje de larga distancia requiere cotización previa del coordinador.',
            { duration: 6000 }
          );
          setCotizacionReserva(null);
          calcularCotizacionReserva(false);
        } else {
          toast.error(res.message || 'No pudimos registrar la reserva. Probá de nuevo.');
        }
      }
    } catch (error) {
      toast.error('No pudimos registrar la reserva. Revisá tu conexión y probá de nuevo.');
    } finally {
      setIsLoading(false);
    }
  };

  // ---- Ayudas de presentación ----
  const fechaLocal = (dias = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + dias);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mm}-${dd}`;
  };
  const hoy = fechaLocal(0);
  const manana = fechaLocal(1);

  const fechaLarga = (iso?: string) => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    const texto = new Date(y, m - 1, d).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  };

  const DIAS_CORTOS: Record<string, string> = {
    LUNES: 'L', MARTES: 'M', MIERCOLES: 'X', JUEVES: 'J', VIERNES: 'V', SABADO: 'S', DOMINGO: 'D',
  };
  const DIAS_HABILES = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'];

  const textoDias = () => {
    const sel = diasSemana.filter((d) => formData.diasSemana.includes(d.value));
    if (sel.length === 7) return 'Todos los días';
    if (sel.length === 5 && DIAS_HABILES.every((d) => formData.diasSemana.includes(d))) return 'De lunes a viernes';
    return sel.map((d) => d.label).join(', ');
  };

  const vehiculosNecesarios = Math.min(3, Math.ceil(formData.cantidadPasajeros / 4));
  const esperandoPrecio = Boolean(
    cotizacionReserva?.requiereCotizacionCoordinador && cotizacionReserva.cotizacionEstado === 'PENDIENTE_PRECIO'
  );

  const PASOS = ['Recorrido', 'Cuándo', 'Detalles', 'Confirmar'];
  const inputCls =
    'w-full px-3.5 py-3 border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 rounded-xl text-base text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent';
  const tituloCls = 'text-lg font-extrabold text-gray-900 dark:text-white';
  const etiquetaCls = 'block text-sm font-bold text-gray-700 dark:text-slate-300 mb-2';
  const opcionCls = (activa: boolean) =>
    `rounded-xl border-2 transition-all active:scale-[0.98] ${
      activa
        ? 'border-primary-500 bg-primary-50 dark:bg-primary-950/40 text-primary-900 dark:text-primary-100'
        : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-gray-700 dark:text-slate-300 hover:border-gray-300 dark:hover:border-slate-600'
    }`;

  const filaResumen = (
    icono: React.ReactNode,
    titulo: string,
    editarPaso: 1 | 2 | 3,
    contenido: React.ReactNode
  ) => (
    <div className="flex items-start gap-3 py-3 border-b border-gray-100 dark:border-slate-800 last:border-0">
      <div className="p-2 rounded-xl bg-primary-50 dark:bg-primary-950/50 text-primary-600 dark:text-primary-400 shrink-0">{icono}</div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-slate-400">{titulo}</p>
        <div className="text-sm text-gray-900 dark:text-white mt-0.5 space-y-0.5">{contenido}</div>
      </div>
      <button
        type="button"
        onClick={() => setPaso(editarPaso)}
        className="text-sm font-bold text-primary-600 dark:text-primary-400 hover:underline shrink-0"
      >
        Editar
      </button>
    </div>
  );

  const etiquetaSinMargen = 'text-sm font-bold text-gray-700 dark:text-slate-300';

  return (
    <div className="bg-gray-50 dark:bg-slate-950 text-gray-900 dark:text-slate-100 transition-colors pb-6">
      {ajustandoPunto && (
        <AjustarPuntoMapa
          inicial={ajustandoPunto === 'origen' ? origenCoords : destinoCoords || origenCoords}
          titulo={ajustandoPunto === 'origen' ? '¿Dónde te buscamos?' : '¿A dónde vas?'}
          color={ajustandoPunto === 'origen' ? '#10b981' : '#f43f5e'}
          onConfirmar={({ punto, texto }) => {
            const item = { display_name: texto, lat: String(punto.lat), lon: String(punto.lon) };
            if (ajustandoPunto === 'origen') handleSelectOrigen(item);
            else handleSelectDestino(item);
            setAjustandoPunto(null);
          }}
          onCerrar={() => setAjustandoPunto(null)}
        />
      )}
      <div className="max-w-lg mx-auto px-4 pt-4">
        {/* Encabezado con progreso */}
        <div className="flex items-center gap-3 mb-3">
          <button
            type="button"
            onClick={volver}
            aria-label={paso === 1 ? 'Volver al inicio' : 'Paso anterior'}
            className="p-2 -ml-2 rounded-xl text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-extrabold text-gray-900 dark:text-white leading-tight">Nueva reserva</h1>
            <p className="text-sm text-gray-500 dark:text-slate-400">
              Paso {paso} de 4 · {PASOS[paso - 1]}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-1.5 mb-5" aria-hidden="true">
          {PASOS.map((nombre, i) => (
            <div
              key={nombre}
              className={`h-1.5 rounded-full transition-colors duration-300 ${
                i < paso ? 'bg-primary-600 dark:bg-primary-400' : 'bg-gray-200 dark:bg-slate-800'
              }`}
            />
          ))}
        </div>

        {/* Aviso de horario especial o pausa */}
        {!estadoAgencia.abierta && (
          <div className="mb-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-300/70 dark:border-amber-800/60 rounded-2xl p-4 text-amber-900 dark:text-amber-200">
            <div className="flex items-start gap-3">
              <Clock className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
              <div className="space-y-1">
                <p className="text-sm font-bold">Horario especial: la central está en pausa</p>
                <p className="text-sm leading-relaxed">
                  {estadoAgencia.mensaje || 'La agencia está cerrada por festividades o receso programado.'}
                </p>
                {estadoAgencia.reaperturaEstimada && (
                  <p className="text-sm font-bold">Reabrimos: {estadoAgencia.reaperturaEstimada}</p>
                )}
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  Podés reservar para días y horarios en los que la agencia esté atendiendo.
                </p>
              </div>
            </div>
          </div>
        )}

        <div key={paso} className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm p-5 border border-gray-200 dark:border-slate-800 transition-colors animate-fade-in">
          {/* ============ PASO 1: RECORRIDO ============ */}
          {paso === 1 && (
            <div className="space-y-5">
              <h2 className={tituloCls}>¿De dónde a dónde vas?</h2>

              <div>
                <label htmlFor="reserva-origen" className={etiquetaCls}>Desde</label>
                <div className="relative">
                  <MapPin className="absolute left-3.5 top-3.5 h-5 w-5 text-emerald-500 pointer-events-none" />
                  <input
                    id="reserva-origen"
                    type="text"
                    placeholder="Dirección de salida"
                    value={formData.origen}
                    onFocus={() => setCampoEnfocado('origen')}
                    onBlur={() => setCampoEnfocado((c) => (c === 'origen' ? null : c))}
                    onChange={(e) => {
                      setFormData((prev) => ({ ...prev, origen: e.target.value }));
                      setIsOrigenSelected(false);
                      setOrigenCoords(null);
                      setCotizacionReserva(null);
                    }}
                    className={`${inputCls} pl-11`}
                  />
                  {campoEnfocado === 'origen' &&
                    origenSuggestions.length === 0 &&
                    (formData.origen.trim().length < 3 || isOrigenSelected) && (
                      <ListaRecientes
                        recientes={recientes}
                        excluir={formData.destino}
                        onElegir={(r) => aplicarReciente('origen', r)}
                      />
                    )}
                  {origenSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-56 overflow-y-auto">
                      {origenSuggestions.map((s, idx) => (
                        <button
                          type="button"
                          key={idx}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            elegirSugerencia('origen', s);
                          }}
                          className="w-full text-left px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-slate-800 border-b border-gray-100 dark:border-slate-800 last:border-0 flex items-start gap-2.5"
                        >
                          <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
                          <SugerenciaTexto nombre={s.display_name} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={obtenerUbicacionActual}
                  disabled={buscandoGps}
                  className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-primary-600 dark:text-primary-400 hover:underline disabled:opacity-60"
                >
                  {buscandoGps ? <Loader2 className="h-4 w-4 animate-spin" /> : <Navigation className="h-4 w-4" />}
                  <span>{buscandoGps ? 'Buscando tu ubicación…' : 'Usar mi ubicación actual'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAjustandoPunto('origen')}
                  className="mt-2 ml-4 inline-flex items-center gap-1.5 text-sm font-bold text-primary-600 dark:text-primary-400 hover:underline"
                >
                  <MapPin className="h-4 w-4" />
                  <span>{origenCoords ? 'Ajustar en el mapa' : 'Marcar en el mapa'}</span>
                </button>
                {formData.origen.trim().length >= 3 && !isOrigenSelected && (origenSuggestions.length === 0 || campoEnfocado !== 'origen') ? (
                  <p className="mt-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
                    Debe seleccionar una dirección válida de las sugerencias.
                  </p>
                ) : (
                  formData.origen.trim().length >= 3 && !tieneAlturaDireccion(formData.origen, origenCoords) && origenSuggestions.length === 0 && (
                    <p className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                      Falta la altura del origen (calle y número).
                    </p>
                  )
                )}
              </div>

              <div>
                <label htmlFor="reserva-destino" className={etiquetaCls}>Hasta</label>
                <div className="relative">
                  <MapPin className="absolute left-3.5 top-3.5 h-5 w-5 text-rose-500 pointer-events-none" />
                  <input
                    id="reserva-destino"
                    type="text"
                    placeholder="¿A dónde vas?"
                    value={formData.destino}
                    onFocus={() => setCampoEnfocado('destino')}
                    onBlur={() => setCampoEnfocado((c) => (c === 'destino' ? null : c))}
                    onChange={(e) => {
                      setFormData((prev) => ({ ...prev, destino: e.target.value }));
                      setIsDestinoSelected(false);
                      setDestinoCoords(null);
                      setCotizacionReserva(null);
                    }}
                    className={`${inputCls} pl-11`}
                  />
                  {campoEnfocado === 'destino' &&
                    destinoSuggestions.length === 0 &&
                    (formData.destino.trim().length < 3 || isDestinoSelected) && (
                      <ListaRecientes
                        recientes={recientes}
                        excluir={formData.origen}
                        onElegir={(r) => aplicarReciente('destino', r)}
                      />
                    )}
                  {destinoSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-56 overflow-y-auto">
                      {destinoSuggestions.map((s, idx) => (
                        <button
                          type="button"
                          key={idx}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            elegirSugerencia('destino', s);
                          }}
                          className="w-full text-left px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-slate-800 border-b border-gray-100 dark:border-slate-800 last:border-0 flex items-start gap-2.5"
                        >
                          <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
                          <SugerenciaTexto nombre={s.display_name} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setAjustandoPunto('destino')}
                  className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-primary-600 dark:text-primary-400 hover:underline"
                >
                  <MapPin className="h-4 w-4" />
                  <span>{destinoCoords ? 'Ajustar en el mapa' : 'Marcar en el mapa'}</span>
                </button>
                {formData.destino.trim().length >= 3 && !isDestinoSelected && (destinoSuggestions.length === 0 || campoEnfocado !== 'destino') ? (
                  <p className="mt-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
                    Debe seleccionar una dirección válida de las sugerencias.
                  </p>
                ) : (
                  formData.destino.trim().length >= 3 && !tieneAlturaDireccion(formData.destino, destinoCoords) && destinoSuggestions.length === 0 && (
                    <p className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                      Falta la altura del destino (calle y número).
                    </p>
                  )
                )}
              </div>

              {direccionesFrecuentes.length > 0 && (
                <div>
                  <p className="text-sm font-bold text-gray-500 dark:text-slate-400 mb-2">Tus lugares</p>
                  <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                    {direccionesFrecuentes.map((dir, idx) => (
                      <button
                        key={dir.id || idx}
                        type="button"
                        onClick={() => aplicarFrecuente(dir)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 hover:border-primary-500 rounded-xl text-sm font-semibold text-gray-700 dark:text-slate-200 shrink-0 transition-all active:scale-95"
                      >
                        {iconoFrecuente(dir.icono)}
                        <span>{dir.alias}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Cotización de ruta y flujo >= 20 km */}
              {formData.origen.trim().length >= 3 && formData.destino.trim().length >= 3 && (
                <div className="space-y-3">
                  {!cotizacionReserva && !isCalculandoCotizacion && (() => {
                    const direccionesConfirmadas =
                      isOrigenSelected &&
                      Boolean(origenCoords && Number.isFinite(origenCoords.lat) && Number.isFinite(origenCoords.lon)) &&
                      isDestinoSelected &&
                      Boolean(destinoCoords && Number.isFinite(destinoCoords.lat) && Number.isFinite(destinoCoords.lon));
                    return (
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        aria-pressed={formData.conRetorno}
                        onClick={() => {
                          const next = !formData.conRetorno;
                          setFormData((prev) => ({ ...prev, conRetorno: next }));
                          if (direccionesConfirmadas || cotizacionReserva) {
                            calcularCotizacionReserva(true, next);
                          }
                        }}
                        className={`w-full py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 transition-all ${
                          formData.conRetorno
                            ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-500 text-sky-900 dark:text-sky-200 ring-1 ring-sky-300'
                            : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span>🔄</span>
                          <span>Con retorno (Ida y vuelta)</span>
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          formData.conRetorno
                            ? 'bg-sky-600 text-white'
                            : 'bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-400'
                        }`}>
                          {formData.conRetorno ? 'Activado' : 'Opcional'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => calcularCotizacionReserva(false)}
                        disabled={!direccionesConfirmadas}
                        className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-slate-800 dark:hover:bg-slate-700 border border-gray-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
                      >
                        <Search className="h-4 w-4 text-primary-600 dark:text-primary-400" />
                        <span>Ver precio estimado</span>
                      </button>
                      {!direccionesConfirmadas && (
                        <p className="text-xs text-center font-semibold text-amber-700 dark:text-amber-400">
                          Elegí origen y destino de la lista para calcular el precio exacto.
                        </p>
                      )}
                    </div>
                    );
                  })()}

                  {isCalculandoCotizacion && (
                    <div className="p-4 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/60 flex items-center gap-3 text-xs text-gray-700 dark:text-slate-300">
                      <Loader2 className="h-4 w-4 animate-spin text-primary-600 dark:text-primary-400 shrink-0" />
                      <span>Calculando el precio…</span>
                    </div>
                  )}

                  {cotizacionReserva && !isCalculandoCotizacion && (() => {
                    const vehiculosNec = Math.min(3, Math.ceil(formData.cantidadPasajeros / 4));
                    const esperandoCotizacionManual = Boolean(
                      cotizacionReserva.requiereCotizacionCoordinador &&
                        (typeof cotizacionReserva.precio !== 'number' ||
                          cotizacionReserva.precio <= 0 ||
                          cotizacionReserva.cotizacionEstado === 'PENDIENTE_PRECIO')
                    );
                    const cotizacionCancelada = Boolean(
                      cotizacionReserva.requiereCotizacionCoordinador &&
                        cotizacionReserva.cotizacionEstado === 'CANCELADA'
                    );
                    const cotizacionConfirmada = Boolean(
                      cotizacionReserva.requiereCotizacionCoordinador &&
                        !esperandoCotizacionManual &&
                        !cotizacionCancelada &&
                        typeof cotizacionReserva.precio === 'number' &&
                        cotizacionReserva.precio > 0
                    );

                    return (
                      <div className="p-4 rounded-xl border border-gray-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 space-y-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="p-2 rounded-xl bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-primary-400 shrink-0">
                              <Car className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-gray-900 dark:text-white">
                                {cotizacionReserva.requiereCotizacionCoordinador
                                  ? 'Reserva de larga distancia'
                                  : 'Precio estimado'}
                              </p>
                              <p className="text-xs text-gray-500 dark:text-slate-400">
                                {cotizacionReserva.tiempo} • {cotizacionReserva.distancia}
                              </p>
                              {cotizacionReserva.esOrigenRemoto && (
                                <p className="text-xs font-medium text-amber-600 dark:text-amber-400 mt-0.5">
                                  Incluye traslado desde Chivilcoy
                                </p>
                              )}
                              {cotizacionReserva.tienePeajes && (
                                <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
                                  Incluye peajes (se pagan aparte)
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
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
                            ) : typeof cotizacionReserva.precio === 'number' && cotizacionReserva.precio > 0 ? (
                              <>
                                <span className="text-xl font-black text-gray-900 dark:text-white">
                                  ${(Number(cotizacionReserva.precio) * vehiculosNec).toLocaleString('es-AR')}
                                </span>
                                {vehiculosNec > 1 ? (
                                  <span className="text-xs font-bold text-primary-600 dark:text-primary-400 block">
                                    {vehiculosNec} autos × ${Number(cotizacionReserva.precio).toLocaleString('es-AR')} c/u
                                  </span>
                                ) : cotizacionConfirmada ? (
                                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 block">
                                    Precio confirmado por la central
                                  </span>
                                ) : (
                                  <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 block">
                                    Valor estimativo
                                  </span>
                                )}
                              </>
                            ) : null}
                          </div>
                        </div>

                        {esperandoCotizacionManual && (
                          <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-start gap-3">
                            <div className="animate-spin rounded-full h-4 w-4 border-2 border-amber-600 border-t-transparent shrink-0 mt-0.5" />
                            <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1">
                              <p className="font-bold">La central está calculando el precio…</p>
                              <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                                Por tratarse de un viaje de larga distancia, la central confirma el precio. Te avisamos acá apenas esté, para que puedas confirmar la reserva.
                              </p>
                            </div>
                          </div>
                        )}

                        {cotizacionConfirmada && cotizacionReserva.notasCoordinador && (
                          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-xs text-emerald-900 dark:text-emerald-200">
                            <span className="font-bold">Nota de la central:</span> {cotizacionReserva.notasCoordinador}
                          </div>
                        )}

                        {cotizacionCancelada && (
                          <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl text-xs text-rose-900 dark:text-rose-200 space-y-2">
                            <p className="font-bold">Solicitud de cotización cancelada</p>
                            <p className="text-xs text-rose-800 dark:text-rose-300">
                              {cotizacionReserva.notasCoordinador || 'La coordinación canceló esta consulta. Podés cambiar la ruta, volver a cotizar o comunicarte a nuestros teléfonos fijos.'}
                            </p>
                            <button
                              type="button"
                              onClick={() => calcularCotizacionReserva(false)}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors"
                            >
                              Volver a cotizar
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* ============ PASO 2: CUÁNDO ============ */}
          {paso === 2 && (
            <div className="space-y-5">
              <h2 className={tituloCls}>¿Cuándo viajás?</h2>

              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { valor: 'unica' as const, titulo: 'Una vez', detalle: 'Un día y una hora', Icono: Calendar },
                  { valor: 'periodica' as const, titulo: 'Se repite', detalle: 'Ciertos días de la semana', Icono: Repeat },
                ].map(({ valor, titulo, detalle, Icono }) => (
                  <button
                    key={valor}
                    type="button"
                    onClick={() => setFormData((prev) => ({ ...prev, tipoReserva: valor }))}
                    className={`${opcionCls(formData.tipoReserva === valor)} p-3.5 text-left`}
                  >
                    <Icono className="h-5 w-5 text-primary-600 dark:text-primary-400 mb-1.5" />
                    <span className="block text-sm font-bold">{titulo}</span>
                    <span className="block text-xs text-gray-500 dark:text-slate-400">{detalle}</span>
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="reserva-fecha" className={etiquetaCls}>
                  {formData.tipoReserva === 'periodica' ? 'A partir del' : 'Día'}
                </label>
                <div className="flex gap-2 mb-2">
                  {[
                    { valor: hoy, texto: 'Hoy' },
                    { valor: manana, texto: 'Mañana' },
                  ].map(({ valor, texto }) => (
                    <button
                      key={texto}
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, fechaInicio: valor }))}
                      className={`${opcionCls(formData.fechaInicio === valor)} px-4 py-2 text-sm font-bold`}
                    >
                      {texto}
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <Calendar className="absolute left-3.5 top-3.5 h-5 w-5 text-gray-400 pointer-events-none" />
                  <input
                    id="reserva-fecha"
                    type="date"
                    min={hoy}
                    value={formData.fechaInicio}
                    onChange={(e) => setFormData((prev) => ({ ...prev, fechaInicio: e.target.value }))}
                    className={`${inputCls} pl-11`}
                  />
                </div>
                {formData.fechaInicio && (
                  <p className="text-sm text-gray-500 dark:text-slate-400 mt-1.5">{fechaLarga(formData.fechaInicio)}</p>
                )}
              </div>

              <div>
                <label htmlFor="reserva-hora" className={etiquetaCls}>Hora en que te buscamos</label>
                <div className="relative">
                  <Clock className="absolute left-3.5 top-3.5 h-5 w-5 text-gray-400 pointer-events-none" />
                  <input
                    id="reserva-hora"
                    type="time"
                    value={formData.horaInicio}
                    onChange={(e) => setFormData((prev) => ({ ...prev, horaInicio: e.target.value }))}
                    className={`${inputCls} pl-11`}
                  />
                </div>
              </div>

              {formData.tipoReserva === 'periodica' && (
                <div className="space-y-5 animate-fade-in">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className={etiquetaSinMargen}>Días</span>
                      <button
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, diasSemana: [...DIAS_HABILES] }))}
                        className="text-sm font-bold text-primary-600 dark:text-primary-400 hover:underline"
                      >
                        Lunes a viernes
                      </button>
                    </div>
                    <div className="grid grid-cols-7 gap-1.5">
                      {diasSemana.map((dia) => {
                        const activo = formData.diasSemana.includes(dia.value);
                        return (
                          <button
                            key={dia.value}
                            type="button"
                            onClick={() => handleDiaSemanaChange(dia.value)}
                            aria-pressed={activo}
                            aria-label={dia.label}
                            title={dia.label}
                            className={`aspect-square rounded-xl text-sm font-bold border-2 transition-all active:scale-95 ${
                              activo
                                ? 'bg-primary-600 border-primary-600 text-white'
                                : 'bg-white dark:bg-slate-800/60 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-300'
                            }`}
                          >
                            {DIAS_CORTOS[dia.value]}
                          </button>
                        );
                      })}
                    </div>
                    {formData.diasSemana.length > 0 && (
                      <p className="text-sm text-gray-500 dark:text-slate-400 mt-1.5">{textoDias()}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="reserva-fin" className={etiquetaCls}>
                      Hasta el <span className="font-normal text-gray-500 dark:text-slate-400">(opcional)</span>
                    </label>
                    <div className="relative">
                      <Calendar className="absolute left-3.5 top-3.5 h-5 w-5 text-gray-400 pointer-events-none" />
                      <input
                        id="reserva-fin"
                        type="date"
                        min={formData.fechaInicio || hoy}
                        value={formData.fechaFin || ''}
                        onChange={(e) => setFormData((prev) => ({ ...prev, fechaFin: e.target.value }))}
                        className={`${inputCls} pl-11`}
                      />
                    </div>
                    <p className="text-xs text-gray-500 dark:text-slate-400 mt-1.5">
                      Si no elegís una fecha, se repite hasta que la canceles.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============ PASO 3: DETALLES ============ */}
          {paso === 3 && (
            <div className="space-y-5">
              <h2 className={tituloCls}>Detalles del viaje</h2>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className={etiquetaSinMargen}>¿Cuántas personas viajan?</span>
                  {vehiculosNecesarios > 1 && (
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-primary-100 dark:bg-primary-950/60 text-primary-800 dark:text-primary-200">
                      {vehiculosNecesarios} autos
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/60">
                  <button
                    type="button"
                    aria-label="Una persona menos"
                    onClick={() => setFormData((prev) => ({ ...prev, cantidadPasajeros: Math.max(1, prev.cantidadPasajeros - 1) }))}
                    disabled={formData.cantidadPasajeros <= 1}
                    className="w-11 h-11 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-600 text-xl font-black text-gray-700 dark:text-slate-200 disabled:opacity-40 active:scale-95 transition-all"
                  >
                    −
                  </button>
                  <div className="text-center">
                    <p className="text-xl font-black text-gray-900 dark:text-white leading-none">
                      {formData.cantidadPasajeros} {formData.cantidadPasajeros === 1 ? 'persona' : 'personas'}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                      {formData.cantidadPasajeros <= 4
                        ? 'Hasta 4 personas viajan en 1 auto'
                        : `Se envían ${vehiculosNecesarios} autos (hasta 4 por auto)`}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Una persona más"
                    onClick={() => setFormData((prev) => ({ ...prev, cantidadPasajeros: Math.min(12, prev.cantidadPasajeros + 1) }))}
                    disabled={formData.cantidadPasajeros >= 12}
                    className="w-11 h-11 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-600 text-xl font-black text-gray-700 dark:text-slate-200 disabled:opacity-40 active:scale-95 transition-all"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <span className={etiquetaCls}>Preferencia de chofer</span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { value: 'INDISTINTO' as const, label: 'Indistinto' },
                    { value: 'FEMENINO' as const, label: 'Mujer' },
                    { value: 'MASCULINO' as const, label: 'Hombre' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, preferenciaSexoChofer: opt.value }))}
                      className={`${opcionCls(formData.preferenciaSexoChofer === opt.value)} py-2.5 text-sm font-bold`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className={etiquetaCls}>¿Necesitás avisar algo?</span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    aria-pressed={formData.conMascota}
                    onClick={() => setFormData((prev) => ({ ...prev, conMascota: !prev.conMascota }))}
                    className={`${opcionCls(formData.conMascota)} py-3 px-3 text-sm font-bold flex items-center justify-center gap-2`}
                  >
                    <PawPrint className="w-4 h-4" />
                    <span>Viajo con mascota</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={formData.conSillaRuedas}
                    onClick={() => setFormData((prev) => ({ ...prev, conSillaRuedas: !prev.conSillaRuedas }))}
                    className={`${opcionCls(formData.conSillaRuedas)} py-3 px-3 text-sm font-bold flex items-center justify-center gap-2`}
                  >
                    <Accessibility className="w-4 h-4" />
                    <span>Silla de ruedas</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={formData.conBaul}
                    onClick={() => setFormData((prev) => ({ ...prev, conBaul: !prev.conBaul }))}
                    className={`${opcionCls(formData.conBaul)} py-3 px-3 text-sm font-bold flex items-center justify-center gap-2`}
                  >
                    <Briefcase className="w-4 h-4" />
                    <span>Con baúl</span>
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="reserva-obs" className={etiquetaCls}>
                  Indicaciones para el chofer <span className="font-normal text-gray-500 dark:text-slate-400">(opcional)</span>
                </label>
                <textarea
                  id="reserva-obs"
                  rows={3}
                  placeholder="Ej: portón verde, timbre B, llevo valijas"
                  value={formData.observaciones}
                  onChange={(e) => setFormData((prev) => ({ ...prev, observaciones: e.target.value }))}
                  className={inputCls}
                />
              </div>
            </div>
          )}

          {/* ============ PASO 4: CONFIRMAR ============ */}
          {paso === 4 && (
            <div className="space-y-4">
              <h2 className={tituloCls}>Revisá tu reserva</h2>

              <div>
                {filaResumen(
                  <MapPin className="w-4 h-4" />,
                  'Recorrido',
                  1,
                  <>
                    <p className="flex items-start gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1.5" />
                      <span className="font-semibold">{formData.origen}</span>
                    </p>
                    <p className="flex items-start gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0 mt-1.5" />
                      <span className="font-semibold">{formData.destino}</span>
                    </p>
                  </>
                )}

                {filaResumen(
                  formData.tipoReserva === 'periodica' ? <Repeat className="w-4 h-4" /> : <Calendar className="w-4 h-4" />,
                  'Cuándo',
                  2,
                  formData.tipoReserva === 'periodica' ? (
                    <>
                      <p className="font-semibold">
                        {textoDias()} a las {formData.horaInicio} hs
                      </p>
                      <p className="text-gray-500 dark:text-slate-400">
                        Desde el {fechaLarga(formData.fechaInicio).toLowerCase()}
                        {formData.fechaFin ? ` hasta el ${fechaLarga(formData.fechaFin).toLowerCase()}` : ''}
                      </p>
                    </>
                  ) : (
                    <p className="font-semibold">
                      {fechaLarga(formData.fechaInicio)} a las {formData.horaInicio} hs
                    </p>
                  )
                )}

                {filaResumen(
                  <Users className="w-4 h-4" />,
                  'Detalles',
                  3,
                  <>
                    <p className="font-semibold">
                      {[
                        `${formData.cantidadPasajeros} ${formData.cantidadPasajeros === 1 ? 'persona' : 'personas'}`,
                        vehiculosNecesarios > 1 ? `${vehiculosNecesarios} autos` : null,
                        formData.preferenciaSexoChofer === 'FEMENINO'
                          ? 'Chofer mujer'
                          : formData.preferenciaSexoChofer === 'MASCULINO'
                          ? 'Chofer hombre'
                          : null,
                        formData.conMascota ? 'Con mascota' : null,
                        formData.conSillaRuedas ? 'Silla de ruedas' : null,
                        formData.conBaul ? 'Con baúl' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {formData.observaciones.trim() && (
                      <p className="text-gray-500 dark:text-slate-400 flex items-start gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{formData.observaciones.trim()}</span>
                      </p>
                    )}
                  </>
                )}
              </div>

              {/* Cotización de ruta y flujo >= 20 km */}
              {formData.origen.trim().length >= 3 && formData.destino.trim().length >= 3 && (
                <div className="space-y-3">
                  {!cotizacionReserva && !isCalculandoCotizacion && (() => {
                    const direccionesConfirmadas =
                      isOrigenSelected &&
                      Boolean(origenCoords && Number.isFinite(origenCoords.lat) && Number.isFinite(origenCoords.lon)) &&
                      isDestinoSelected &&
                      Boolean(destinoCoords && Number.isFinite(destinoCoords.lat) && Number.isFinite(destinoCoords.lon));
                    return (
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        aria-pressed={formData.conRetorno}
                        onClick={() => {
                          const next = !formData.conRetorno;
                          setFormData((prev) => ({ ...prev, conRetorno: next }));
                          if (direccionesConfirmadas || cotizacionReserva) {
                            calcularCotizacionReserva(true, next);
                          }
                        }}
                        className={`w-full py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 transition-all ${
                          formData.conRetorno
                            ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-500 text-sky-900 dark:text-sky-200 ring-1 ring-sky-300'
                            : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span>🔄</span>
                          <span>Con retorno (Ida y vuelta)</span>
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          formData.conRetorno
                            ? 'bg-sky-600 text-white'
                            : 'bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-400'
                        }`}>
                          {formData.conRetorno ? 'Activado' : 'Opcional'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => calcularCotizacionReserva(false)}
                        disabled={!direccionesConfirmadas}
                        className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-slate-800 dark:hover:bg-slate-700 border border-gray-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
                      >
                        <Search className="h-4 w-4 text-primary-600 dark:text-primary-400" />
                        <span>Ver precio estimado</span>
                      </button>
                      {!direccionesConfirmadas && (
                        <p className="text-xs text-center font-semibold text-amber-700 dark:text-amber-400">
                          Elegí origen y destino de la lista para calcular el precio exacto.
                        </p>
                      )}
                    </div>
                    );
                  })()}

                  {isCalculandoCotizacion && (
                    <div className="p-4 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/60 flex items-center gap-3 text-xs text-gray-700 dark:text-slate-300">
                      <Loader2 className="h-4 w-4 animate-spin text-primary-600 dark:text-primary-400 shrink-0" />
                      <span>Calculando el precio…</span>
                    </div>
                  )}

                  {cotizacionReserva && !isCalculandoCotizacion && (() => {
                    const vehiculosNec = Math.min(3, Math.ceil(formData.cantidadPasajeros / 4));
                    const esperandoCotizacionManual = Boolean(
                      cotizacionReserva.requiereCotizacionCoordinador &&
                        (typeof cotizacionReserva.precio !== 'number' ||
                          cotizacionReserva.precio <= 0 ||
                          cotizacionReserva.cotizacionEstado === 'PENDIENTE_PRECIO')
                    );
                    const cotizacionCancelada = Boolean(
                      cotizacionReserva.requiereCotizacionCoordinador &&
                        cotizacionReserva.cotizacionEstado === 'CANCELADA'
                    );
                    const cotizacionConfirmada = Boolean(
                      cotizacionReserva.requiereCotizacionCoordinador &&
                        !esperandoCotizacionManual &&
                        !cotizacionCancelada &&
                        typeof cotizacionReserva.precio === 'number' &&
                        cotizacionReserva.precio > 0
                    );

                    return (
                      <div className="p-4 rounded-xl border border-gray-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 space-y-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="p-2 rounded-xl bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-primary-400 shrink-0">
                              <Car className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-gray-900 dark:text-white">
                                {cotizacionReserva.requiereCotizacionCoordinador
                                  ? 'Reserva de larga distancia'
                                  : 'Precio estimado'}
                              </p>
                              <p className="text-xs text-gray-500 dark:text-slate-400">
                                {cotizacionReserva.tiempo} • {cotizacionReserva.distancia}
                              </p>
                              {cotizacionReserva.esOrigenRemoto && (
                                <p className="text-xs font-medium text-amber-600 dark:text-amber-400 mt-0.5">
                                  Incluye traslado desde Chivilcoy
                                </p>
                              )}
                              {cotizacionReserva.tienePeajes && (
                                <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
                                  Incluye peajes (se pagan aparte)
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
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
                            ) : typeof cotizacionReserva.precio === 'number' && cotizacionReserva.precio > 0 ? (
                              <>
                                <span className="text-xl font-black text-gray-900 dark:text-white">
                                  ${(Number(cotizacionReserva.precio) * vehiculosNec).toLocaleString('es-AR')}
                                </span>
                                {vehiculosNec > 1 ? (
                                  <span className="text-xs font-bold text-primary-600 dark:text-primary-400 block">
                                    {vehiculosNec} autos × ${Number(cotizacionReserva.precio).toLocaleString('es-AR')} c/u
                                  </span>
                                ) : cotizacionConfirmada ? (
                                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 block">
                                    Precio confirmado por la central
                                  </span>
                                ) : (
                                  <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 block">
                                    Valor estimativo
                                  </span>
                                )}
                              </>
                            ) : null}
                          </div>
                        </div>

                        {esperandoCotizacionManual && (
                          <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-start gap-3">
                            <div className="animate-spin rounded-full h-4 w-4 border-2 border-amber-600 border-t-transparent shrink-0 mt-0.5" />
                            <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1">
                              <p className="font-bold">La central está calculando el precio…</p>
                              <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                                Por tratarse de un viaje de larga distancia, la central confirma el precio. Te avisamos acá apenas esté, para que puedas confirmar la reserva.
                              </p>
                            </div>
                          </div>
                        )}

                        {cotizacionConfirmada && cotizacionReserva.notasCoordinador && (
                          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-xs text-emerald-900 dark:text-emerald-200">
                            <span className="font-bold">Nota de la central:</span> {cotizacionReserva.notasCoordinador}
                          </div>
                        )}

                        {cotizacionCancelada && (
                          <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl text-xs text-rose-900 dark:text-rose-200 space-y-2">
                            <p className="font-bold">Solicitud de cotización cancelada</p>
                            <p className="text-xs text-rose-800 dark:text-rose-300">
                              {cotizacionReserva.notasCoordinador || 'La coordinación canceló esta consulta. Podés cambiar la ruta, volver a cotizar o comunicarte a nuestros teléfonos fijos.'}
                            </p>
                            <button
                              type="button"
                              onClick={() => calcularCotizacionReserva(false)}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors"
                            >
                              Volver a cotizar
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Barra de acción debajo del contenido para no superponerse a desplegables */}
        <div className="pt-4 pb-2">
          {paso < 4 ? (
            <button
              type="button"
              onClick={continuar}
              disabled={avanzando || (paso === 1 && isCalculandoCotizacion)}
              className="w-full py-4 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-base font-bold shadow-lg shadow-primary-600/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-60"
            >
              {avanzando || (paso === 1 && isCalculandoCotizacion) ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>Calculando precio…</span>
                </>
              ) : (
                <>
                  <span>Continuar</span>
                  <ArrowRight className="h-5 w-5" />
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={crearReserva}
              disabled={isLoading || esperandoPrecio}
              className="w-full py-4 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-base font-bold shadow-lg shadow-primary-600/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : esperandoPrecio ? <Clock className="h-5 w-5" /> : <Check className="h-5 w-5" />}
              <span>
                {isLoading ? 'Reservando…' : esperandoPrecio ? 'Esperando el precio de la central…' : 'Confirmar reserva'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
