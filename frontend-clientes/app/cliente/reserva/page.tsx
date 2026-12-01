'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useAppTracking } from '@/hooks/useAppTracking';
import { clienteService, coordinadorDashboardService, remiseriaService, getSocketUrl } from '@/lib/api';
import { subscribeToPushNotifications } from '@/lib/pushNotifications';
import { io, Socket } from 'socket.io-client';
import { 
  Calendar, 
  MapPin, 
  Clock, 
  User, 
  ArrowLeft, 
  Loader2, 
  Navigation, 
  Repeat,
  Car,
  Search
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';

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

  useEffect(() => {
    resolvedRemiseriaIdRef.current = resolvedRemiseriaId;
    if (resolvedRemiseriaId && socketRef.current?.connected) {
      socketRef.current.emit('join_room', { remiseriaId: resolvedRemiseriaId });
    }
  }, [resolvedRemiseriaId]);

  const aplicarCotizacionRespondida = (data: {
    cotizacionId?: string;
    id?: string;
    estado?: string;
    precioAsignado?: number | null;
    notasCoordinador?: string | null;
  }) => {
    const targetId = data?.cotizacionId || data?.id;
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
        const res = await coordinadorDashboardService.geocode(formData.origen);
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
        const res = await coordinadorDashboardService.geocode(formData.destino);
        if (res.success && res.data) {
          setDestinoSuggestions(res.data);
        }
      } catch (err) {
        console.error(err);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [formData.destino, isDestinoSelected]);

  const handleSelectOrigen = (item: any) => {
    setFormData(prev => ({ ...prev, origen: item.display_name }));
    setOrigenCoords({ lat: parseFloat(item.lat), lon: parseFloat(item.lon) });
    setIsOrigenSelected(true);
    setOrigenSuggestions([]);
    setCotizacionReserva(null);
  };

  const handleSelectDestino = (item: any) => {
    setFormData(prev => ({ ...prev, destino: item.display_name }));
    setDestinoCoords({ lat: parseFloat(item.lat), lon: parseFloat(item.lon) });
    setIsDestinoSelected(true);
    setDestinoSuggestions([]);
    setCotizacionReserva(null);
  };

  const calcularCotizacionReserva = async (silencioso = false) => {
    if (!formData.origen.trim() || !formData.destino.trim()) {
      if (!silencioso) {
        toast.error('Por favor ingresá origen y destino para cotizar');
      }
      return;
    }

    setIsCalculandoCotizacion(true);
    try {
      const res = await clienteService.calcularPrecio(
        formData.origen,
        formData.destino,
        origenCoords?.lat,
        origenCoords?.lon,
        destinoCoords?.lat,
        destinoCoords?.lon,
        undefined,
        user?.cliente?.id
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
        toast.error('Error al cotizar la ruta de la reserva');
      }
    } finally {
      setIsCalculandoCotizacion(false);
    }
  };

  useEffect(() => {
    if (!isOrigenSelected || !origenCoords || !isDestinoSelected || !destinoCoords) return;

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

  const obtenerUbicacionActual = () => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      toast.error('Geolocalización no soportada por el dispositivo o navegador');
      return;
    }

    const toastId = toast.loading('📍 Obteniendo tu ubicación GPS real...');

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&addressdetails=1`,
            { headers: { 'Accept': 'application/json' } }
          );
          const data = await res.json();
          let direccionFormateada = '';

          if (data?.address) {
            const road = data.address.road || data.address.pedestrian || data.address.street;
            const houseNumber = data.address.house_number || '';
            const city = data.address.city || data.address.town || data.address.village || 'Chivilcoy';
            if (road) {
              direccionFormateada = `${road} ${houseNumber}`.trim() + `, ${city}`;
            } else if (data.display_name) {
              direccionFormateada = data.display_name.split(',').slice(0, 3).join(',').trim();
            }
          }

          if (!direccionFormateada) {
            try {
              const bRes = await clienteService.getUbicacionActual(latitude, longitude);
              if (bRes.success && bRes.data?.direccion) {
                direccionFormateada = bRes.data.direccion;
              }
            } catch (bErr) {
              console.warn('Backend reverse geocode fallback:', bErr);
            }
          }

          if (!direccionFormateada) {
            direccionFormateada = `Ubicación GPS (${latitude.toFixed(5)}, ${longitude.toFixed(5)})`;
          }

          setUbicacionActual({ lat: latitude, lng: longitude, direccion: direccionFormateada });
          setFormData(prev => ({ ...prev, origen: direccionFormateada }));
          setOrigenCoords({ lat: latitude, lon: longitude });
          setIsOrigenSelected(true);
          setOrigenSuggestions([]);
          setCotizacionReserva(null);
          toast.success(`📍 Ubicación real obtenida: ${direccionFormateada}`, { id: toastId, duration: 4000 });
        } catch (error) {
          console.error('Error al obtener dirección:', error);
          const fallbackDir = `Ubicación GPS (${latitude.toFixed(5)}, ${longitude.toFixed(5)})`;
          setUbicacionActual({ lat: latitude, lng: longitude, direccion: fallbackDir });
          setFormData(prev => ({ ...prev, origen: fallbackDir }));
          setOrigenCoords({ lat: latitude, lon: longitude });
          setIsOrigenSelected(true);
          setOrigenSuggestions([]);
          setCotizacionReserva(null);
          toast.success('📍 Ubicación GPS obtenida', { id: toastId });
        }
      },
      (error) => {
        console.error('Error de geolocalización:', error);
        if (error.code === error.PERMISSION_DENIED) {
          toast.error('Permiso de GPS denegado. Habilitá la ubicación en tu navegador o celular.', { id: toastId });
        } else {
          toast.error('No se pudo obtener tu ubicación actual', { id: toastId });
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0
      }
    );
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
      toast.error('La fecha y hora deben ser futuras');
      return false;
    }

    // Validar si cae en horario de fiestas o cierre de la agencia
    const checkCierre = evaluarCierreEnFecha(fechaHora);
    if (checkCierre.cerrada) {
      toast.error(`⚠️ La agencia permanecerá cerrada en el horario solicitado: ${checkCierre.mensaje}`, { duration: 6000 });
      return false;
    }

    if (formData.tipoReserva === 'periodica') {
      if (formData.diasSemana.length === 0) {
        toast.error('Debes seleccionar al menos un día de la semana');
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
        cantidadPasajeros: formData.cantidadPasajeros,
        cotizacionId: cotizacionReserva?.cotizacionId || undefined,
      };

      const res = await clienteService.crearReserva(datosReserva);

      if (res.success) {
        toast.success('Reserva creada exitosamente');
        router.push('/cliente/viajes');
      } else {
        if (
          res.code === 'REQUIERE_COTIZACION_COORDINADOR' ||
          res.code === 'COTIZACION_RUTA_NO_COINCIDE'
        ) {
          toast.error(
            res.message ||
              'Este viaje de 20 km o más requiere cotización previa del coordinador.',
            { duration: 6000 }
          );
          setCotizacionReserva(null);
          calcularCotizacionReserva(false);
        } else {
          toast.error(res.message || 'Error al crear reserva');
        }
      }
    } catch (error) {
      toast.error('Error al crear reserva');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950 text-gray-900 dark:text-slate-100 transition-colors">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 shadow-sm border-b border-gray-200 dark:border-slate-800 transition-colors">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center py-4">
            <div className="flex items-center space-x-3">
              <Link 
                href="/cliente/app"
                className="p-2 text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
              >
                <ArrowLeft className="h-5 w-5" />
              </Link>
              <div>
                <h1 className="text-xl font-bold text-gray-900 dark:text-white">Nueva Reserva</h1>
                <p className="text-sm text-gray-600 dark:text-slate-400">Programa tu viaje</p>
              </div>
            </div>
            
            <div className="flex items-center space-x-2">
              <Link 
                href="/cliente/perfil"
                className="p-2 text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
              >
                <User className="h-5 w-5" />
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Contenido principal */}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Banner de Aviso de Horario Especial o Pausa */}
        {!estadoAgencia.abierta && (
          <div className="mb-6 bg-gradient-to-r from-amber-500/15 via-rose-500/15 to-amber-500/15 border-2 border-amber-500/40 rounded-2xl p-4 text-amber-900 dark:text-amber-200 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-amber-500 text-white rounded-xl shrink-0 mt-0.5">
                <Clock className="w-5 h-5" />
              </div>
              <div className="space-y-1 flex-1">
                <h4 className="text-sm font-bold flex items-center gap-2">
                  <span>ATENCIÓN: HORARIO ESPECIAL / CENTRAL EN PAUSA</span>
                </h4>
                <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200 font-medium">
                  {estadoAgencia.mensaje || 'La agencia permanecerá cerrada por festividades o receso programado.'}
                </p>
                {estadoAgencia.reaperturaEstimada && (
                  <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                    🚗 Reapertura estimada: {estadoAgencia.reaperturaEstimada}
                  </p>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Podés programar reservas únicamente para fechas y horarios en los que la agencia ya se encuentre operativa.
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm p-6 border border-gray-200 dark:border-slate-800 transition-colors">
          <div className="mb-6">
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">Crear Nueva Reserva</h2>
            <p className="text-gray-600 dark:text-slate-400">Programa tu viaje para una fecha y hora específica</p>
          </div>

          <div className="space-y-6">
            {/* Origen y Destino */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                  Origen *
                </label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder="¿Desde dónde?"
                    value={formData.origen}
                    onChange={(e) => {
                      setFormData(prev => ({ ...prev, origen: e.target.value }));
                      setIsOrigenSelected(false);
                      setOrigenCoords(null);
                      setCotizacionReserva(null);
                    }}
                    className="w-full pl-10 pr-4 py-3 border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-slate-500"
                  />
                  <MapPin className="absolute left-3 top-3.5 h-5 w-5 text-gray-400 dark:text-slate-500" />
                  {origenSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-48 overflow-y-auto">
                      {origenSuggestions.map((s, idx) => (
                        <button
                          type="button"
                          key={idx}
                          onClick={() => handleSelectOrigen(s)}
                          className="w-full text-left p-3 text-xs hover:bg-gray-50 dark:hover:bg-slate-800 border-b border-gray-100 dark:border-slate-800 last:border-0 text-gray-800 dark:text-slate-200 font-medium truncate block"
                        >
                          {s.display_name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={obtenerUbicacionActual}
                  className="mt-2 text-sm text-blue-600 dark:text-primary-400 hover:text-blue-800 dark:hover:text-primary-300 flex items-center space-x-1"
                >
                  <MapPin className="h-4 w-4" />
                  <span>Usar ubicación actual</span>
                </button>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                  Destino *
                </label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder="¿A dónde?"
                    value={formData.destino}
                    onChange={(e) => {
                      setFormData(prev => ({ ...prev, destino: e.target.value }));
                      setIsDestinoSelected(false);
                      setDestinoCoords(null);
                      setCotizacionReserva(null);
                    }}
                    className="w-full pl-10 pr-4 py-3 border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-slate-500"
                  />
                  <Navigation className="absolute left-3 top-3.5 h-5 w-5 text-gray-400 dark:text-slate-500" />
                  {destinoSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-48 overflow-y-auto">
                      {destinoSuggestions.map((s, idx) => (
                        <button
                          type="button"
                          key={idx}
                          onClick={() => handleSelectDestino(s)}
                          className="w-full text-left p-3 text-xs hover:bg-gray-50 dark:hover:bg-slate-800 border-b border-gray-100 dark:border-slate-800 last:border-0 text-gray-800 dark:text-slate-200 font-medium truncate block"
                        >
                          {s.display_name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Cotización de ruta y flujo >= 20 km */}
            {formData.origen.trim().length >= 3 && formData.destino.trim().length >= 3 && (
              <div className="space-y-3">
                {!cotizacionReserva && !isCalculandoCotizacion && (
                  <button
                    type="button"
                    onClick={() => calcularCotizacionReserva(false)}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-gray-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
                  >
                    <Search className="h-4 w-4 text-blue-600 dark:text-primary-400" />
                    <span>Cotizar ruta estimada</span>
                  </button>
                )}

                {isCalculandoCotizacion && (
                  <div className="p-4 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/60 flex items-center gap-3 text-xs text-gray-700 dark:text-slate-300">
                    <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-primary-400 shrink-0" />
                    <span>Calculando distancia y tarifa de la reserva...</span>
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
                          <div className="p-2 rounded-xl bg-blue-50 dark:bg-primary-950/60 text-blue-600 dark:text-primary-400 shrink-0">
                            <Car className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-gray-900 dark:text-white">
                              {cotizacionReserva.requiereCotizacionCoordinador
                                ? `🛣️ Reserva de Larga Distancia (${cotizacionReserva.distancia})`
                                : 'Tarifa estimada de reserva'}
                            </p>
                            <p className="text-xs text-gray-500 dark:text-slate-400">
                              {cotizacionReserva.tiempo} • {cotizacionReserva.distancia}
                            </p>
                            {cotizacionReserva.esOrigenRemoto && (
                              <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400 mt-0.5">
                                Incluye traslado desde Chivilcoy
                              </p>
                            )}
                            {cotizacionReserva.tienePeajes && (
                              <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
                                🛣️ Este recorrido incluye peajes (se abonan aparte)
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
                              <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 block">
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
                                <span className="text-[11px] font-bold text-blue-600 dark:text-primary-400 block">
                                  {vehiculosNec} autos × ${Number(cotizacionReserva.precio).toLocaleString('es-AR')} c/u
                                </span>
                              ) : cotizacionConfirmada ? (
                                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 block">
                                  ✓ Precio confirmado por coordinación
                                </span>
                              ) : (
                                <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 block">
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
                            <p className="font-bold">El coordinador está cotizando tu viaje...</p>
                            <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                              Como es un viaje de 20 km o más, la central confirmará la tarifa exacta. Te avisaremos en pantalla apenas ingrese el importe para que puedas confirmar tu reserva.
                            </p>
                          </div>
                        </div>
                      )}

                      {cotizacionConfirmada && cotizacionReserva.notasCoordinador && (
                        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-xs text-emerald-900 dark:text-emerald-200">
                          <span className="font-bold">Nota del coordinador:</span> {cotizacionReserva.notasCoordinador}
                        </div>
                      )}

                      {cotizacionCancelada && (
                        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl text-xs text-rose-900 dark:text-rose-200 space-y-2">
                          <p className="font-bold">Solicitud de cotización cancelada</p>
                          <p className="text-[11px] text-rose-800 dark:text-rose-300">
                            {cotizacionReserva.notasCoordinador || 'La coordinación canceló esta consulta. Podés cambiar la ruta, volver a cotizar o comunicarte a nuestros teléfonos fijos.'}
                          </p>
                          <button
                            type="button"
                            onClick={() => calcularCotizacionReserva(false)}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors"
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

            {/* Fecha y Hora */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                  Fecha de Inicio *
                </label>
                <div className="relative">
                  <input
                    type="date"
                    value={formData.fechaInicio}
                    onChange={(e) => setFormData(prev => ({ ...prev, fechaInicio: e.target.value }))}
                    className="w-full pl-10 pr-4 py-3 border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-white rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                  <Calendar className="absolute left-3 top-3.5 h-5 w-5 text-gray-400 dark:text-slate-500" />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                  Hora de Inicio *
                </label>
                <div className="relative">
                  <input
                    type="time"
                    value={formData.horaInicio}
                    onChange={(e) => setFormData(prev => ({ ...prev, horaInicio: e.target.value }))}
                    className="w-full pl-10 pr-4 py-3 border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-white rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                  <Clock className="absolute left-3 top-3.5 h-5 w-5 text-gray-400 dark:text-slate-500" />
                </div>
              </div>
            </div>

            {/* Tipo de Reserva */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                Tipo de Reserva *
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setFormData(prev => ({ ...prev, tipoReserva: 'unica' }))}
                  className={`p-4 border-2 rounded-xl text-left transition-colors ${
                    formData.tipoReserva === 'unica'
                      ? 'border-blue-500 dark:border-primary-500 bg-blue-50 dark:bg-primary-950/40 text-blue-900 dark:text-primary-200'
                      : 'border-gray-300 dark:border-slate-700 hover:border-gray-400 dark:hover:border-slate-600 bg-white dark:bg-slate-800/60 text-gray-700 dark:text-slate-300'
                  }`}
                >
                  <Calendar className="h-6 w-6 text-blue-600 dark:text-primary-400 mb-2" />
                  <h3 className="font-medium text-gray-900 dark:text-white">Reserva Única</h3>
                  <p className="text-sm text-gray-600 dark:text-slate-400">Para una fecha y hora específica</p>
                </button>

                <button
                  type="button"
                  onClick={() => setFormData(prev => ({ ...prev, tipoReserva: 'periodica' }))}
                  className={`p-4 border-2 rounded-xl text-left transition-colors ${
                    formData.tipoReserva === 'periodica'
                      ? 'border-blue-500 dark:border-primary-500 bg-blue-50 dark:bg-primary-950/40 text-blue-900 dark:text-primary-200'
                      : 'border-gray-300 dark:border-slate-700 hover:border-gray-400 dark:hover:border-slate-600 bg-white dark:bg-slate-800/60 text-gray-700 dark:text-slate-300'
                  }`}
                >
                  <Repeat className="h-6 w-6 text-blue-600 dark:text-primary-400 mb-2" />
                  <h3 className="font-medium text-gray-900 dark:text-white">Reserva Periódica</h3>
                  <p className="text-sm text-gray-600 dark:text-slate-400">Se repite en días específicos</p>
                </button>
              </div>
            </div>

            {/* Campos adicionales para reserva periódica */}
            {formData.tipoReserva === 'periodica' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      Fecha de Fin
                    </label>
                    <div className="relative">
                      <input
                        type="date"
                        value={formData.fechaFin || ''}
                        onChange={(e) => setFormData(prev => ({ ...prev, fechaFin: e.target.value }))}
                        className="w-full pl-10 pr-4 py-3 border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-white rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      />
                      <Calendar className="absolute left-3 top-3.5 h-5 w-5 text-gray-400 dark:text-slate-500" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                      Hora de Fin
                    </label>
                    <div className="relative">
                      <input
                        type="time"
                        value={formData.horaFin || ''}
                        onChange={(e) => setFormData(prev => ({ ...prev, horaFin: e.target.value }))}
                        className="w-full pl-10 pr-4 py-3 border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-white rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      />
                      <Clock className="absolute left-3 top-3.5 h-5 w-5 text-gray-400 dark:text-slate-500" />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                    Días de la Semana *
                  </label>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {diasSemana.map((dia) => (
                      <label key={dia.value} className="flex items-center space-x-2 p-2 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors">
                        <input
                          type="checkbox"
                          checked={formData.diasSemana.includes(dia.value)}
                          onChange={() => handleDiaSemanaChange(dia.value)}
                          className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 dark:border-slate-600 rounded bg-white dark:bg-slate-700"
                        />
                        <span className="text-sm text-gray-700 dark:text-slate-300">{dia.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Cantidad de Pasajeros */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-sm font-medium text-gray-700 dark:text-slate-300">
                  ¿Cuántas personas viajan?
                </label>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-100 dark:bg-primary-950/60 text-blue-800 dark:text-primary-200">
                  {Math.ceil(formData.cantidadPasajeros / 4)}{' '}
                  {Math.ceil(formData.cantidadPasajeros / 4) === 1 ? 'vehículo' : 'vehículos'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl border-2 border-gray-200 dark:border-slate-700 bg-gray-50/70 dark:bg-slate-800/60">
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({
                      ...prev,
                      cantidadPasajeros: Math.max(1, prev.cantidadPasajeros - 1),
                    }))
                  }
                  disabled={formData.cantidadPasajeros <= 1}
                  className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-600 text-lg font-black text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors"
                >
                  −
                </button>
                <div className="text-center">
                  <div className="text-xl font-black text-gray-900 dark:text-white leading-none">
                    {formData.cantidadPasajeros}{' '}
                    <span className="text-xs font-semibold text-gray-500 dark:text-slate-400">
                      {formData.cantidadPasajeros === 1 ? 'persona' : 'personas'}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-1">
                    {formData.cantidadPasajeros <= 4
                      ? 'Hasta 4 personas viajan en 1 vehículo'
                      : formData.cantidadPasajeros <= 8
                      ? 'De 5 a 8 personas: se enviarán 2 vehículos'
                      : 'De 9 a 12 personas: se enviarán 3 vehículos (máx.)'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({
                      ...prev,
                      cantidadPasajeros: Math.min(12, prev.cantidadPasajeros + 1),
                    }))
                  }
                  disabled={formData.cantidadPasajeros >= 12}
                  className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-600 text-lg font-black text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors"
                >
                  +
                </button>
              </div>
            </div>

            {/* Preferencia de Chofer */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                Preferencia de Chofer
              </label>
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { value: 'INDISTINTO' as const, label: 'Indistinto', icon: '🚕' },
                  { value: 'FEMENINO' as const, label: 'Chofer mujer', icon: '♀' },
                  { value: 'MASCULINO' as const, label: 'Chofer hombre', icon: '♂' },
                ].map((opt) => {
                  const active = formData.preferenciaSexoChofer === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, preferenciaSexoChofer: opt.value }))}
                      className={`py-2.5 px-3 rounded-xl border-2 text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                        active
                          ? opt.value === 'FEMENINO'
                            ? 'border-pink-500 bg-pink-50 dark:bg-pink-950/40 text-pink-800 dark:text-pink-200'
                            : opt.value === 'MASCULINO'
                            ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200'
                            : 'border-blue-500 bg-blue-50 dark:bg-primary-950/40 text-blue-900 dark:text-primary-200'
                          : 'border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-gray-700 dark:text-slate-300 hover:border-gray-400'
                      }`}
                    >
                      <span>{opt.icon}</span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mascota y Silla de ruedas */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                ¿Necesitás avisar algo especial?
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setFormData((prev) => ({ ...prev, conMascota: !prev.conMascota }))}
                  className={`py-3 px-4 rounded-xl border-2 text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                    formData.conMascota
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                      : 'border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-gray-700 dark:text-slate-300 hover:border-gray-400'
                  }`}
                >
                  <span>🐾</span>
                  <span>Viajo con mascota</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFormData((prev) => ({ ...prev, conSillaRuedas: !prev.conSillaRuedas }))}
                  className={`py-3 px-4 rounded-xl border-2 text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                    formData.conSillaRuedas
                      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200'
                      : 'border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-gray-700 dark:text-slate-300 hover:border-gray-400'
                  }`}
                >
                  <span>♿</span>
                  <span>Viajo con silla de ruedas</span>
                </button>
              </div>
            </div>

            {/* Observaciones */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">
                Observaciones
              </label>
              <textarea
                rows={4}
                placeholder="Información adicional (opcional)"
                value={formData.observaciones}
                onChange={(e) => setFormData(prev => ({ ...prev, observaciones: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-slate-500 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>

            {/* Botones */}
            <div className="flex space-x-4 pt-6">
              <Link
                href="/cliente/app"
                className="flex-1 bg-gray-600 dark:bg-slate-800 text-white px-6 py-3 rounded-lg font-medium hover:bg-gray-700 dark:hover:bg-slate-700 transition-colors text-center"
              >
                Cancelar
              </Link>
              <button
                onClick={crearReserva}
                disabled={
                  isLoading ||
                  Boolean(
                    cotizacionReserva?.requiereCotizacionCoordinador &&
                      cotizacionReserva.cotizacionEstado === 'PENDIENTE_PRECIO'
                  )
                }
                className="flex-1 bg-blue-600 dark:bg-primary-600 text-white px-6 py-3 rounded-lg font-medium hover:bg-blue-700 dark:hover:bg-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center space-x-2"
              >
                {isLoading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Calendar className="h-5 w-5" />
                )}
                <span>
                  {isLoading
                    ? 'Creando...'
                    : cotizacionReserva?.requiereCotizacionCoordinador &&
                        cotizacionReserva.cotizacionEstado === 'PENDIENTE_PRECIO'
                      ? 'Esperando cotización...'
                      : 'Crear Reserva'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
