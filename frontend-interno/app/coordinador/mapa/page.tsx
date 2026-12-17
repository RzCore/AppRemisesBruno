'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useAppTracking } from '@/hooks/useAppTracking';
import { 
  ArrowLeft, 
  MapPin, 
  Car, 
  Users, 
  Clock, 
  Filter,
  RefreshCw,
  Eye,
  EyeOff,
  Navigation,
  Building2,
  Maximize2,
  Minimize2,
  Compass,
  Search,
  Phone,
  Camera
} from 'lucide-react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { 
  getVehicleColor, 
  getVehicleStatusText, 
  MAP_CONFIG, 
  CHIVILCOY_COORDS,
  calculateDistance,
  formatDistance,
  isEnChivilcoy
} from '@/lib/mapConfig';
import { coordinadorDashboardService, remiseriaService, radarService, getSocketUrl } from '@/lib/api';
import { RemiseriaBase, RadarMapa } from '@/components/RealMapComponent';
import { io, Socket } from 'socket.io-client';

// Cargar dinámicamente el componente del mapa real (Leaflet) para desactivar SSR
const MapComponent = dynamic(
  () => import('@/components/RealMapComponent'),
  { 
    ssr: false,
    loading: () => (
      <div className="w-full h-[520px] bg-gray-50 flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-300 animate-pulse">
        <svg className="w-10 h-10 text-indigo-600 animate-spin mb-3" fill="none" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <span className="text-sm font-semibold text-gray-700">Cargando mapa interactivo...</span>
        <span className="text-xs text-gray-400 mt-1">Obteniendo coordenadas de la base y móviles en tiempo real</span>
      </div>
    )
  }
);

interface Vehiculo {
  id: string;
  choferId?: string;
  patente: string;
  numeroChofer?: string | null;
  chofer: string;
  estado: 'disponible' | 'en_viaje' | 'en_pausa' | 'fuera_servicio';
  ubicacion: {
    lat: number;
    lng: number;
  };
  ultimaActualizacion: string;
  direccionActual: string;
  velocidadKmh?: number | null;
}

export default function MapaTiempoReal() {
  const { user } = useAuth();
  useAppTracking('COORDINADOR_MAPA_TIEMPO_REAL');
  
  const [vehiculos, setVehiculos] = useState<Vehiculo[]>([]);
  const [remiseria, setRemiseria] = useState<RemiseriaBase | null>(null);
  const [filtroEstado, setFiltroEstado] = useState<string>('todos');
  const [filtroZona, setFiltroZona] = useState<string>('todos');
  const [busqueda, setBusqueda] = useState<string>('');
  const [mostrarDetalles, setMostrarDetalles] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [vehiculoSeleccionado, setVehiculoSeleccionado] = useState<Vehiculo | null>(null);
  const [radares, setRadares] = useState<RadarMapa[]>([]);
  const [mostrarRadares, setMostrarRadares] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const mapWrapperRef = useRef<HTMLDivElement>(null);
  const socketRef = useRef<Socket | null>(null);

  const toggleFullscreen = useCallback(async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        if (mapWrapperRef.current && mapWrapperRef.current.requestFullscreen) {
          await mapWrapperRef.current.requestFullscreen();
        }
      } catch {
        // Fallback CSS fixed overlay ya está activo con isFullscreen = true
      }
    } else {
      setIsFullscreen(false);
      try {
        if (typeof document !== 'undefined' && document.fullscreenElement) {
          await document.exitFullscreen();
        }
      } catch {
        // ignore
      }
    }
  }, [isFullscreen]);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (typeof document !== 'undefined' && !document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  // Ubicación base oficial de la remisería configurada por el dueño
  const baseLat = remiseria?.latitud || -34.901138;
  const baseLng = remiseria?.longitud || -60.013778;
  const baseNombre = remiseria?.nombreFantasia || 'Remises Bruno';
  const baseDireccion = remiseria?.direccion || 'Av. Sarmiento 271, Chivilcoy';
  const baseTelefono = remiseria?.telefono || '';
  const baseLatRef = useRef(baseLat);
  const baseLngRef = useRef(baseLng);
  const baseDireccionRef = useRef(baseDireccion);
  baseLatRef.current = baseLat;
  baseLngRef.current = baseLng;
  baseDireccionRef.current = baseDireccion;

  const resolvedRemiseriaId = user?.coordinador?.remiseriaId || (user as any)?.remiseriaId || remiseria?.id || null;
  const resolvedRemiseriaIdRef = useRef<string | null>(resolvedRemiseriaId);
  resolvedRemiseriaIdRef.current = resolvedRemiseriaId;

  // Cargar remisería oficial del coordinador
  const cargarRemiseria = async () => {
    try {
      const res = await coordinadorDashboardService.getMiRemiseria();
      if (res.success && res.data) {
        setRemiseria(res.data);
        return;
      }
    } catch (e) {
      // Intento alternativo
    }

    try {
      const resActiva = await remiseriaService.getActiva();
      if (resActiva.success && resActiva.data) {
        setRemiseria(resActiva.data);
      }
    } catch (e) {
      console.warn('Error al cargar datos de remisería activa:', e);
    }
  };

  // Cargar vehículos reales con turno activo o pausado desde la API
  const cargarVehiculosReales = useCallback(async (options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent);
    if (!silent) {
      setIsLoading(true);
    }
    try {
      const response = await coordinadorDashboardService.getVehiculosTiempoReal();
      const remData = (response as any).remiseria;
      if (remData) {
        setRemiseria(remData);
      }

      const fallbackLat = remData?.latitud || baseLatRef.current;
      const fallbackLng = remData?.longitud || baseLngRef.current;
      const fallbackDir = remData?.direccion || baseDireccionRef.current;

      if (response.success && Array.isArray(response.data)) {
        setVehiculos((prevVehiculos) => {
          const prevById = new Map(prevVehiculos.map((pv) => [pv.id, pv]));
          const prevByChofer = new Map(
            prevVehiculos
              .filter((pv) => pv.choferId)
              .map((pv) => [pv.choferId as string, pv])
          );

          return response.data!
            .map((v) => {
              const chofer =
                (v as any).choferActivo ||
                v.choferes?.find((c: any) => c.isOnline) ||
                (v.choferes && v.choferes[0]);
              const estadoOperativo = (v as any).estadoOperativo;
              if (estadoOperativo === 'fuera_servicio') return null;

              const estado: 'disponible' | 'en_viaje' | 'en_pausa' =
                estadoOperativo === 'en_viaje' || (v as any).enViaje
                  ? 'en_viaje'
                  : estadoOperativo === 'en_pausa' || (v as any).enPausa
                  ? 'en_pausa'
                  : 'disponible';

              const prevMatch = prevById.get(v.id) || (chofer?.id ? prevByChofer.get(chofer.id) : undefined);
              const apiLat = typeof v.latitud === 'number' ? v.latitud : null;
              const apiLng = typeof v.longitud === 'number' ? v.longitud : null;
              const apiTs = v.ultimaUbicacion ? new Date(v.ultimaUbicacion).getTime() : 0;
              const prevTs = prevMatch?.ultimaActualizacion ? new Date(prevMatch.ultimaActualizacion).getTime() : 0;

              // Si ya tenemos una posición más reciente por Socket.IO, o la API devolvió null para Auto Propio, conservar la última conocida
              const usePrevCoords =
                prevMatch?.ubicacion &&
                (apiLat === null || apiLng === null || prevTs > apiTs);

              const lat = usePrevCoords ? prevMatch!.ubicacion.lat : (apiLat ?? fallbackLat);
              const lng = usePrevCoords ? prevMatch!.ubicacion.lng : (apiLng ?? fallbackLng);
              const ultimaActualizacion =
                usePrevCoords && prevMatch?.ultimaActualizacion
                  ? prevMatch.ultimaActualizacion
                  : v.ultimaUbicacion || new Date().toISOString();

              return {
                id: v.id,
                choferId: chofer?.id,
                patente: v.patente || 'Móvil',
                numeroChofer: chofer?.numeroChofer || prevMatch?.numeroChofer || null,
                chofer: chofer
                  ? `${chofer.nombre} ${chofer.apellido}${chofer.esFranquero ? ' (Franquero)' : ''}`
                  : (v.propietario || 'Sin Chofer'),
                estado,
                ubicacion: { lat, lng },
                velocidadKmh:
                  typeof (v as any).velocidadKmh === 'number'
                    ? (v as any).velocidadKmh
                    : usePrevCoords
                    ? prevMatch?.velocidadKmh ?? null
                    : null,
                ultimaActualizacion,
                direccionActual:
                  estado === 'en_pausa'
                    ? 'Turno en pausa'
                    : usePrevCoords && prevMatch?.direccionActual
                    ? prevMatch.direccionActual
                    : v.observaciones || (apiLat !== null && apiLng !== null ? `Lat: ${apiLat.toFixed(4)}, Lng: ${apiLng.toFixed(4)}` : fallbackDir)
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null);
        });
      } else if (!silent) {
        setVehiculos([]);
      }
    } catch (error) {
      console.error('Error cargando vehículos en tiempo real:', error);
      if (!silent) {
        setVehiculos([]);
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    cargarRemiseria();
    cargarVehiculosReales({ silent: false });
    radarService.getRadaresMapa().then((res) => {
      if (res.success && Array.isArray(res.data)) {
        setRadares(res.data);
      }
    }).catch(() => {});

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      cargarVehiculosReales({ silent: true });
    }, 10000);

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        cargarVehiculosReales({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [cargarVehiculosReales]);

  // Suscripción a WebSockets para actualizaciones en vivo
  useEffect(() => {
    const socketUrl = getSocketUrl();
    const socket = io(socketUrl, {
      transports: ['websocket', 'polling'],
      withCredentials: true
    });
    socketRef.current = socket;

    const joinRoom = () => {
      const remId = resolvedRemiseriaIdRef.current;
      if (remId) {
        socket.emit('join_room', { remiseriaId: remId });
      }
    };

    socket.on('connect', joinRoom);
    if (socket.connected) {
      joinRoom();
    }

    socket.on('vehiculo_movido', (data: any) => {
      if (!data) return;
      // Si el chofer se desconectó / cerró turno, quitarlo inmediatamente del mapa
      if (data.estado === 'fuera_servicio' || data.desconectado) {
        setVehiculos((prevVehiculos) =>
          prevVehiculos.filter(
            (v) =>
              v.id !== data.id &&
              (!data.vehiculoId || v.id !== data.vehiculoId) &&
              (!data.choferId || (v.choferId !== data.choferId && v.id !== data.choferId))
          )
        );
        return;
      }

      const estadoNormalizado: 'disponible' | 'en_viaje' | 'en_pausa' =
        data.estado === 'en_viaje'
          ? 'en_viaje'
          : data.estado === 'en_pausa'
          ? 'en_pausa'
          : 'disponible';

      setVehiculos((prevVehiculos) => {
        const index = prevVehiculos.findIndex(
          (v) =>
            v.id === data.id ||
            (data.vehiculoId && v.id === data.vehiculoId) ||
            (data.choferId && (v.choferId === data.choferId || v.id === data.choferId)) ||
            (data.patente && data.patente !== 'Auto Propio' && v.patente === data.patente)
        );
        if (index !== -1) {
          const updated = [...prevVehiculos];
          const prev = updated[index];
          const hasValidLoc =
            data.ubicacion &&
            typeof data.ubicacion.lat === 'number' &&
            typeof data.ubicacion.lng === 'number';
          updated[index] = {
            ...prev,
            choferId: data.choferId || prev.choferId,
            chofer: data.chofer || prev.chofer,
            patente: data.patente || prev.patente,
            numeroChofer: data.numeroChofer ?? prev.numeroChofer ?? null,
            ubicacion: hasValidLoc ? data.ubicacion : prev.ubicacion,
            direccionActual:
              estadoNormalizado === 'en_pausa'
                ? data.motivoPausa
                  ? `En pausa (${data.motivoPausa})`
                  : 'Turno en pausa'
                : data.direccionActual ||
                  (hasValidLoc ? `${data.ubicacion.lat.toFixed(5)}, ${data.ubicacion.lng.toFixed(5)}` : prev.direccionActual),
            ultimaActualizacion: data.ultimaActualizacion || new Date().toISOString(),
            estado: estadoNormalizado,
            velocidadKmh:
              typeof data.velocidadKmh === 'number'
                ? data.velocidadKmh
                : prev.velocidadKmh ?? null,
          };
          return updated;
        }
        // Si no trae coordenadas válidas aún (ej. solo evento de pausa sin GPS), no crear marcador roto
        if (!data.ubicacion || typeof data.ubicacion.lat !== 'number' || typeof data.ubicacion.lng !== 'number') {
          return prevVehiculos;
        }
        return [
          ...prevVehiculos,
          {
            id: data.vehiculoId || data.id || data.choferId,
            choferId: data.choferId,
            patente: data.patente || 'Auto Propio',
            numeroChofer: data.numeroChofer || null,
            chofer: data.chofer || 'Chofer',
            estado: estadoNormalizado,
            ubicacion: data.ubicacion,
            ultimaActualizacion: data.ultimaActualizacion || new Date().toISOString(),
            direccionActual: data.direccionActual || `${data.ubicacion.lat.toFixed(5)}, ${data.ubicacion.lng.toFixed(5)}`,
            velocidadKmh: typeof data.velocidadKmh === 'number' ? data.velocidadKmh : null,
          }
        ];
      });
    });

    socket.on('chofer_desconectado_por_central', (data: any) => {
      if (!data?.choferId) return;
      setVehiculos((prevVehiculos) =>
        prevVehiculos.filter((v) => v.choferId !== data.choferId && v.id !== data.choferId)
      );
    });

    socket.on('chofer_pausa_cambiada', (data: any) => {
      if (!data?.choferId) return;
      setVehiculos((prevVehiculos) =>
        prevVehiculos.map((v) => {
          if (v.choferId !== data.choferId && v.id !== data.choferId) return v;
          return {
            ...v,
            estado: data.enPausa ? 'en_pausa' : 'disponible',
            direccionActual: data.enPausa
              ? data.motivo
                ? `En pausa (${data.motivo})`
                : 'Turno en pausa'
              : v.direccionActual,
            ultimaActualizacion: new Date().toISOString()
          };
        })
      );
    });

    return () => {
      socketRef.current = null;
      socket.disconnect();
    };
  }, []);

  // Re-emitir join_room cuando se resuelve remiseriaId (ej. tras cargar getMiRemiseria)
  useEffect(() => {
    if (resolvedRemiseriaId && socketRef.current?.connected) {
      socketRef.current.emit('join_room', { remiseriaId: resolvedRemiseriaId });
    }
  }, [resolvedRemiseriaId]);

  // Sincronizar vehículo seleccionado con actualizaciones (y cerrar si se desconectó)
  useEffect(() => {
    if (vehiculoSeleccionado) {
      const match = vehiculos.find(v => v.id === vehiculoSeleccionado.id);
      if (!match) {
        setVehiculoSeleccionado(null);
      } else if (
        match.ubicacion.lat !== vehiculoSeleccionado.ubicacion.lat ||
        match.ubicacion.lng !== vehiculoSeleccionado.ubicacion.lng ||
        match.estado !== vehiculoSeleccionado.estado
      ) {
        setVehiculoSeleccionado(match);
      }
    }
  }, [vehiculos, vehiculoSeleccionado]);

  // Filtrado de vehículos
  const vehiculosFiltrados = useMemo(() => {
    return vehiculos.filter(vehiculo => {
      if (filtroEstado !== 'todos' && vehiculo.estado !== filtroEstado) {
        return false;
      }
      
      const dist = calculateDistance(vehiculo.ubicacion.lat, vehiculo.ubicacion.lng, baseLat, baseLng);
      const enRadio = dist <= 12;

      if (filtroZona === 'chivilcoy' && !enRadio) {
        return false;
      }
      if (filtroZona === 'ruta' && enRadio) {
        return false;
      }

      if (busqueda.trim()) {
        const query = busqueda.toLowerCase();
        const coincideNumero = (vehiculo.numeroChofer || '').toLowerCase().includes(query);
        const coincidePatente = vehiculo.patente.toLowerCase().includes(query);
        const coincideChofer = vehiculo.chofer.toLowerCase().includes(query);
        const coincideDir = vehiculo.direccionActual.toLowerCase().includes(query);
        if (!coincideNumero && !coincidePatente && !coincideChofer && !coincideDir) {
          return false;
        }
      }

      return true;
    });
  }, [vehiculos, filtroEstado, filtroZona, busqueda, baseLat, baseLng]);

  const getEstadoColor = (estado: string) => getVehicleColor(estado);
  const getEstadoTexto = (estado: string) => getVehicleStatusText(estado);

  const centrarEnVehiculo = (vehiculo: Vehiculo) => {
    setVehiculoSeleccionado(vehiculo);
  };

  // Contadores para estadísticas operativas calculadas desde la base de la remisería
  const stats = useMemo(() => {
    const total = vehiculos.length;
    const disponibles = vehiculos.filter(v => v.estado === 'disponible').length;
    const enViaje = vehiculos.filter(v => v.estado === 'en_viaje').length;
    const enPausa = vehiculos.filter(v => v.estado === 'en_pausa').length;
    const enRadioBase = vehiculos.filter(v => {
      const dist = calculateDistance(v.ubicacion.lat, v.ubicacion.lng, baseLat, baseLng);
      return dist <= 12;
    }).length;
    const enRuta = total - enRadioBase;

    return { total, disponibles, enViaje, enPausa, enRadioBase, enRuta };
  }, [vehiculos, baseLat, baseLng]);

  return (
    <div className="min-h-screen bg-gray-50 overflow-x-hidden w-full">
      {/* Header */}
      <div className="bg-white shadow-sm border-b sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between py-4">
            <div className="flex items-center space-x-3">
              <Link 
                href="/coordinador/dashboard"
                className="p-2 text-gray-600 hover:text-gray-900 rounded-lg hover:bg-gray-100 transition-colors"
                title="Volver al Panel Principal"
              >
                <ArrowLeft className="h-5 w-5" />
              </Link>
              
              <div>
                <div className="flex items-center space-x-2 flex-wrap">
                  <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Mapa de Flota en Vivo</h1>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-100 text-indigo-800">
                    <Building2 className="w-3.5 h-3.5 mr-1" />
                    {baseNombre}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-gray-500">
                  Base Central: <span className="font-medium text-gray-700">{baseDireccion}</span>
                </p>
              </div>
            </div>
            
            <div className="flex items-center space-x-2 sm:space-x-3">
              <button
                type="button"
                onClick={() => cargarVehiculosReales({ silent: false })}
                disabled={isLoading}
                className="flex items-center space-x-1.5 px-3.5 py-2 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 active:scale-95 text-xs font-medium transition shadow-sm disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Actualizar</span>
              </button>
              
              <button
                type="button"
                onClick={() => setMostrarDetalles(!mostrarDetalles)}
                className="flex items-center space-x-1.5 px-3 py-2 border border-gray-300 rounded-xl hover:bg-gray-50 active:scale-95 text-xs font-medium transition bg-white"
              >
                {mostrarDetalles ? <EyeOff className="h-4 w-4 text-gray-500" /> : <Eye className="h-4 w-4 text-gray-500" />}
                <span className="hidden md:inline">{mostrarDetalles ? 'Ocultar' : 'Mostrar'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 w-full min-w-0">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 min-w-0">
          {/* Panel lateral de controles, filtros y vehículo seleccionado */}
          <div className="lg:col-span-1 space-y-5">
            {/* Buscador y Filtros */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-gray-900 flex items-center">
                  <Filter className="h-4 w-4 mr-1.5 text-indigo-600" />
                  Filtrar Vehículos
                </h3>
                {(filtroEstado !== 'todos' || filtroZona !== 'todos' || busqueda) && (
                  <button
                    onClick={() => {
                      setFiltroEstado('todos');
                      setFiltroZona('todos');
                      setBusqueda('');
                    }}
                    className="text-[11px] text-indigo-600 hover:underline font-semibold"
                  >
                    Limpiar
                  </button>
                )}
              </div>

              {/* Búsqueda por texto */}
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
                <input
                  type="text"
                  placeholder="Buscar patente o chofer..."
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-gray-50/50"
                />
              </div>
              
              {/* Filtro por Zona Geográfica */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  Zona Respecto a la Base
                </label>
                <div className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-xl text-[11px] font-medium text-gray-600">
                  <button
                    type="button"
                    onClick={() => setFiltroZona('todos')}
                    className={`py-1.5 rounded-lg transition-all ${filtroZona === 'todos' ? 'bg-white shadow text-indigo-700 font-bold' : 'hover:text-gray-900'}`}
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setFiltroZona('chivilcoy')}
                    className={`py-1.5 rounded-lg transition-all ${filtroZona === 'chivilcoy' ? 'bg-white shadow text-indigo-700 font-bold' : 'hover:text-gray-900'}`}
                    title="Vehículos en el radio urbano cercano a la base"
                  >
                    Urbano
                  </button>
                  <button
                    type="button"
                    onClick={() => setFiltroZona('ruta')}
                    className={`py-1.5 rounded-lg transition-all ${filtroZona === 'ruta' ? 'bg-white shadow text-indigo-700 font-bold' : 'hover:text-gray-900'}`}
                    title="Vehículos en viaje por rutas o ciudades vecinas"
                  >
                    En Ruta
                  </button>
                </div>
              </div>

              {/* Filtro por Estado */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  Estado Operativo
                </label>
                <select
                  value={filtroEstado}
                  onChange={(e) => setFiltroEstado(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-gray-50/50"
                >
                  <option value="todos">Todos los estados</option>
                  <option value="disponible">🟢 Disponibles</option>
                  <option value="en_viaje">🔵 En Viaje</option>
                  <option value="en_pausa">🟡 En Pausa</option>
                </select>
              </div>
            </div>

            {/* Ficha de la Base de la Remisería (Configurada por el Dueño) */}
            <div className="bg-gradient-to-br from-indigo-900 to-slate-900 rounded-2xl shadow-sm p-5 text-white space-y-3">
              <div className="flex items-center space-x-2">
                <div className="p-2 bg-indigo-500/20 text-indigo-400 rounded-xl border border-indigo-400/30">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300 block">Sede Registrada</span>
                  <h4 className="text-sm font-bold truncate">{baseNombre}</h4>
                </div>
              </div>
              <div className="text-xs space-y-1.5 text-slate-300 pt-1 border-t border-slate-700/60">
                <p className="flex items-start space-x-1.5">
                  <MapPin className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                  <span className="leading-snug">{baseDireccion}</span>
                </p>
                {baseTelefono && (
                  <p className="flex items-center space-x-1.5">
                    <Phone className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span>{baseTelefono}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Estadísticas de flota */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
              <h3 className="text-sm font-bold text-gray-900 mb-3 flex items-center justify-between">
                <span>Resumen de Flota</span>
                <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md">
                  {stats.total} total
                </span>
              </h3>
              
              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between items-center py-1 border-b border-gray-100">
                  <span className="text-gray-600 flex items-center">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 mr-2"></span>
                    Disponibles
                  </span>
                  <span className="font-bold text-emerald-600">{stats.disponibles}</span>
                </div>
                
                <div className="flex justify-between items-center py-1 border-b border-gray-100">
                  <span className="text-gray-600 flex items-center">
                    <span className="w-2 h-2 rounded-full bg-blue-500 mr-2"></span>
                    En Viaje
                  </span>
                  <span className="font-bold text-blue-600">{stats.enViaje}</span>
                </div>

                <div className="flex justify-between items-center py-1 border-b border-gray-100">
                  <span className="text-gray-600 flex items-center">
                    <span className="w-2 h-2 rounded-full bg-amber-500 mr-2"></span>
                    En Pausa
                  </span>
                  <span className="font-bold text-amber-600">{stats.enPausa}</span>
                </div>

                <div className="pt-2">
                  <div className="flex justify-between items-center text-[11px] text-gray-500">
                    <span>En radio de base ({baseNombre}):</span>
                    <span className="font-bold text-gray-800">{stats.enRadioBase}</span>
                  </div>
                  <div className="flex justify-between items-center text-[11px] text-gray-500 mt-1">
                    <span>En ruta / Interurbano:</span>
                    <span className="font-bold text-amber-600">{stats.enRuta}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Detalles del vehículo seleccionado */}
            {vehiculoSeleccionado && (
              <div className="bg-white rounded-2xl shadow-sm border border-indigo-200 p-5 ring-2 ring-indigo-500/10">
                <div className="flex items-center justify-between mb-3 border-b pb-2">
                  <div className="flex items-center space-x-2">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: getEstadoColor(vehiculoSeleccionado.estado) }}></div>
                    <h3 className="text-sm font-bold text-gray-900">Móvil Seleccionado</h3>
                  </div>
                  <button
                    onClick={() => setVehiculoSeleccionado(null)}
                    className="text-gray-400 hover:text-gray-600 p-1"
                    title="Cerrar detalle"
                  >
                    <EyeOff className="h-4 w-4" />
                  </button>
                </div>
                
                <div className="space-y-3 text-xs">
                  <div>
                    <h4 className="text-base font-extrabold text-gray-900">{vehiculoSeleccionado.patente}</h4>
                    <p className="text-gray-600 font-medium">{vehiculoSeleccionado.chofer}</p>
                  </div>
                  
                  <div className="bg-gray-50 p-2.5 rounded-xl space-y-1.5 border border-gray-100">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Estado:</span>
                      <span className="font-semibold" style={{ color: getEstadoColor(vehiculoSeleccionado.estado) }}>
                        {getEstadoTexto(vehiculoSeleccionado.estado)}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-500 block">Ubicación reportada:</span>
                      <span className="font-medium text-gray-800">{vehiculoSeleccionado.direccionActual}</span>
                    </div>
                    <div>
                      <span className="text-gray-500 block">Distancia a {baseNombre}:</span>
                      <span className="font-semibold text-indigo-700">
                        {(() => {
                          const dist = calculateDistance(
                            vehiculoSeleccionado.ubicacion.lat,
                            vehiculoSeleccionado.ubicacion.lng,
                            baseLat,
                            baseLng
                          );
                          return dist <= 12 ? `A ${formatDistance(dist)} (Radio urbano)` : `A ${formatDistance(dist)} de la Base (En Ruta)`;
                        })()}
                      </span>
                    </div>
                  </div>
                  
                  <button
                    type="button"
                    onClick={() => centrarEnVehiculo(vehiculoSeleccionado)}
                    className="w-full flex items-center justify-center space-x-1.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-xl text-xs font-semibold shadow transition"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    <span>Enfocar en Mapa</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Mapa interactivo principal y lista de móviles */}
          <div className="lg:col-span-3 space-y-6 min-w-0">
            {/* Contenedor del Mapa */}
            <div
              ref={mapWrapperRef}
              className={
                isFullscreen
                  ? 'fixed inset-0 z-50 bg-white flex flex-col overflow-hidden'
                  : 'bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden'
              }
            >
              <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center space-x-2">
                  <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                    <MapPin className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-gray-900">Ubicación en Tiempo Real</h2>
                    <p className="text-xs text-gray-500">
                      Sede oficial: <span className="font-semibold text-gray-800">{baseNombre}</span> ({baseDireccion})
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setVehiculoSeleccionado(null)}
                    className="flex items-center space-x-1 text-gray-600 hover:text-indigo-600 font-medium"
                    title="Restablecer selección a la base"
                  >
                    <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Base {baseNombre}</span>
                  </button>
                  <span className="text-gray-300">|</span>
                  <span className="font-semibold text-gray-700">
                    {vehiculosFiltrados.length} visibles
                  </span>
                  <span className="text-gray-300">|</span>
                  <button
                    type="button"
                    onClick={() => setMostrarRadares((v) => !v)}
                    className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                      mostrarRadares
                        ? 'bg-red-50 hover:bg-red-100 text-red-700 border border-red-200'
                        : 'bg-gray-100 hover:bg-gray-200 text-gray-600 border border-gray-200'
                    }`}
                    title={mostrarRadares ? 'Ocultar radares en el mapa' : 'Mostrar radares en el mapa'}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Radares ({radares.length})</span>
                  </button>
                  <span className="text-gray-300">|</span>
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                      isFullscreen
                        ? 'bg-gray-900 hover:bg-gray-800 text-white'
                        : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                    }`}
                    title={isFullscreen ? 'Salir de pantalla completa (Esc)' : 'Ver mapa en pantalla completa'}
                  >
                    {isFullscreen ? (
                      <>
                        <Minimize2 className="w-3.5 h-3.5" />
                        <span>Salir</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span>Pantalla completa</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
              
              <div className={isFullscreen ? 'flex-1 p-2 sm:p-3 min-h-0' : 'p-3 sm:p-4'}>
                <MapComponent
                  vehiculos={vehiculosFiltrados}
                  remiseria={remiseria}
                  onVehiculoClick={centrarEnVehiculo}
                  center={[baseLat, baseLng]}
                  zoom={MAP_CONFIG.DEFAULT_ZOOM}
                  height={isFullscreen ? '100%' : '520px'}
                  selectedVehiculo={vehiculoSeleccionado}
                  radares={radares}
                  mostrarRadares={mostrarRadares}
                />
              </div>
            </div>

            {/* Listado de Vehículos con geolocalización y salto directo */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-gray-900 flex items-center">
                    <Car className="h-4 w-4 mr-2 text-indigo-600" />
                    Flota de Móviles ({vehiculosFiltrados.length})
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Toca en cualquier vehículo para enfocarlo en el mapa inmediatamente
                  </p>
                </div>
              </div>
              
              <div className="divide-y divide-gray-100 max-h-[500px] overflow-y-auto">
                {vehiculosFiltrados.map((vehiculo) => {
                  const distKm = calculateDistance(
                    vehiculo.ubicacion.lat,
                    vehiculo.ubicacion.lng,
                    baseLat,
                    baseLng
                  );
                  const fueraDeRadio = distKm > 12;
                  const isSelected = vehiculoSeleccionado?.id === vehiculo.id;

                  return (
                    <div 
                      key={vehiculo.id} 
                      className={`p-4 transition-colors cursor-pointer ${
                        isSelected ? 'bg-indigo-50/70 border-l-4 border-indigo-600' : 'hover:bg-gray-50'
                      }`}
                      onClick={() => centrarEnVehiculo(vehiculo)}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-start space-x-3 min-w-0">
                          <div 
                            className="w-3.5 h-3.5 rounded-full mt-1 shrink-0 border border-white shadow-sm" 
                            style={{ backgroundColor: getEstadoColor(vehiculo.estado) }}
                          />
                          
                          <div className="min-w-0">
                            <div className="flex items-center space-x-2 flex-wrap">
                              <span className="font-bold text-gray-900 text-sm">
                                {vehiculo.numeroChofer ? `Móvil #${vehiculo.numeroChofer}` : vehiculo.patente}
                              </span>
                              <span className="text-gray-400">•</span>
                              <span className="text-xs text-gray-700 font-medium truncate">{vehiculo.chofer}</span>
                              
                              {fueraDeRadio ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  <Compass className="w-3 h-3 mr-1" />
                                  A {formatDistance(distKm)} de la Base (En ruta)
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <MapPin className="w-3 h-3 mr-1" />
                                  A {formatDistance(distKm)} de la Base
                                </span>
                              )}

                              {typeof vehiculo.velocidadKmh === 'number' && (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                    vehiculo.velocidadKmh > 0
                                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                                      : 'bg-gray-100 text-gray-600 border-gray-200'
                                  }`}
                                >
                                  {vehiculo.velocidadKmh > 0 ? `${vehiculo.velocidadKmh} km/h` : 'Detenido'}
                                </span>
                              )}
                            </div>
                            
                            {mostrarDetalles && (
                              <div className="mt-1.5 space-y-0.5 text-xs text-gray-600">
                                <p className="truncate flex items-center">
                                  <Navigation className="w-3 h-3 text-gray-400 mr-1 shrink-0" />
                                  <span>{vehiculo.direccionActual}</span>
                                </p>
                                <p className="text-[11px] text-gray-400">
                                  Actualizado: {new Date(vehiculo.ultimaActualizacion).toLocaleTimeString()}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                        
                        <div className="flex items-center space-x-1 shrink-0 ml-3">
                          <button 
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              centrarEnVehiculo(vehiculo);
                            }}
                            className="p-2 text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 rounded-xl transition"
                            title="Centrar en mapa"
                          >
                            <Navigation className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                
                {vehiculosFiltrados.length === 0 && (
                  <div className="p-8 text-center text-gray-500">
                    <Car className="h-10 w-10 mx-auto mb-2 text-gray-300" />
                    <p className="text-sm font-medium">
                      {vehiculos.length === 0
                        ? 'No hay choferes con turno activo o en pausa en este momento'
                        : 'No hay vehículos que coincidan con los filtros aplicados'}
                    </p>
                    {vehiculos.length > 0 && (
                      <button
                        onClick={() => {
                          setFiltroEstado('todos');
                          setFiltroZona('todos');
                          setBusqueda('');
                        }}
                        className="mt-2 text-xs text-indigo-600 font-semibold hover:underline"
                      >
                        Restablecer filtros
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
