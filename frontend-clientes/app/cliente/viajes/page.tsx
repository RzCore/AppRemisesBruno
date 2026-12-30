'use client';

import { useState, useEffect, useMemo } from 'react';
import { memoriaSesion } from '@/lib/memoriaSesion';
import { useAuth } from '@/contexts/AuthContext';
import { useAppTracking } from '@/hooks/useAppTracking';
import { clienteService, remiseriaService } from '@/lib/api';
import { ViajeCliente, ReservaCliente, ChoferBloqueadoCliente, DireccionFrecuente } from '@/types';
import { 
  Car, 
  Calendar, 
  Clock, 
  MapPin, 
  Navigation,
  XCircle, 
  ChevronRight, 
  RotateCcw, 
  Phone,
  Trash2,
  AlertTriangle,
  History,
  AlertCircle,
  Ban,
  ShieldCheck,
  Pencil,
  Minus,
  Plus,
  Bookmark
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import AvisoDeudasPendientes from '@/components/AvisoDeudasPendientes';
import DetalleViajeModal, { ayudaViajeVigente, contactarCentralPorViaje, fechaHoraAR, urlRepetirViaje } from '@/components/DetalleViajeModal';
import SugerenciaTexto from '@/components/SugerenciaDireccion';
import ListaRecientes, { useDireccionesRecientes, type DireccionReciente } from '@/components/DireccionesRecientes';

export default function MisViajesPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  useAppTracking('CLIENTE_MIS_VIAJES');

  const [activeTab, setActiveTab] = useState<'activas' | 'historial'>('activas');
  // Al volver a la pantalla se muestra lo último cargado al instante y se actualiza por detrás
  const [viajes, setViajes] = useState<ViajeCliente[]>(() => memoriaSesion.misViajes?.viajes || []);
  const [reservas, setReservas] = useState<ReservaCliente[]>(() => memoriaSesion.misViajes?.reservas || []);
  const [choferesBloqueados, setChoferesBloqueados] = useState<ChoferBloqueadoCliente[]>(
    () => memoriaSesion.misViajes?.bloqueados || []
  );
  const [isLoading, setIsLoading] = useState(() => !memoriaSesion.misViajes);
  const [editReservaModal, setEditReservaModal] = useState<{
    id: string;
    origen: string;
    destino: string;
    fechaInicio: string;
    horaInicio: string;
    cantidadPasajeros: number;
    preferenciaSexoChofer: 'INDISTINTO' | 'FEMENINO' | 'MASCULINO';
    observaciones: string;
  } | null>(null);
  const [isGuardandoReserva, setIsGuardandoReserva] = useState(false);
  const [editOrigenSuggestions, setEditOrigenSuggestions] = useState<any[]>([]);
  const [editDestinoSuggestions, setEditDestinoSuggestions] = useState<any[]>([]);
  const [isEditOrigenSelected, setIsEditOrigenSelected] = useState(true);
  const [isEditDestinoSelected, setIsEditDestinoSelected] = useState(true);
  const [campoEditEnfocado, setCampoEditEnfocado] = useState<'origen' | 'destino' | null>(null);
  const { recientes } = useDireccionesRecientes(Boolean(user));

  const direccionesFrecuentes: DireccionFrecuente[] = useMemo(() => {
    const raw = user?.cliente?.direccionesFrecuentes;
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  }, [user?.cliente?.direccionesFrecuentes]);
  const [estadoAgencia, setEstadoAgencia] = useState<{
    abierta: boolean;
    mensaje?: string | null;
    reaperturaEstimada?: string | null;
  }>({ abierta: true });
  const [cancelarId, setCancelarId] = useState<string | null>(null);
  const [cancelarTipo, setCancelarTipo] = useState<'viaje' | 'reserva' | null>(null);
  const [isCanceling, setIsCanceling] = useState(false);
  const [bloqueoModal, setBloqueoModal] = useState<{
    choferId: string;
    choferNombre: string;
    viajeId?: string;
    accion: 'bloquear' | 'desbloquear';
  } | null>(null);
  const [isProcesandoBloqueo, setIsProcesandoBloqueo] = useState(false);
  const [viajeDetalle, setViajeDetalle] = useState<ViajeCliente | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.rol !== 'CLIENTE') {
      router.replace('/cliente/login');
      return;
    }
    loadData();
  }, [user, authLoading, router]);

  const loadData = async () => {
    if (!memoriaSesion.misViajes) setIsLoading(true);
    try {
      const [viajesRes, reservasRes, bloqueadosRes, agenciaRes] = await Promise.all([
        clienteService.getViajes(),
        clienteService.getReservas(),
        clienteService.getChoferesBloqueados(),
        remiseriaService.getActiva().catch(() => null),
      ]);

      if (agenciaRes?.success && agenciaRes.data) {
        if (agenciaRes.data.estadoOperativo) {
          setEstadoAgencia(agenciaRes.data.estadoOperativo);
        } else if (agenciaRes.data.agenciaAbierta !== undefined) {
          setEstadoAgencia({
            abierta: agenciaRes.data.agenciaAbierta,
            mensaje: agenciaRes.data.mensajeCierre || undefined,
          });
        }
      }

      if (viajesRes.success) {
        setViajes(viajesRes.data || []);
      }
      if (reservasRes.success) {
        setReservas(reservasRes.data || []);
      }
      if (bloqueadosRes.success && Array.isArray(bloqueadosRes.data)) {
        setChoferesBloqueados(bloqueadosRes.data);
      }
      if (viajesRes.success && reservasRes.success) {
        memoriaSesion.misViajes = {
          viajes: viajesRes.data || [],
          reservas: reservasRes.data || [],
          bloqueados: bloqueadosRes.success && Array.isArray(bloqueadosRes.data) ? bloqueadosRes.data : [],
        };
      }
    } catch (error) {
      console.error('Error cargando viajes/reservas:', error);
      toast.error('Error al cargar la información');
    } finally {
      setIsLoading(false);
    }
  };

  const blockedChoferIds = new Set(choferesBloqueados.map((b) => b.choferId));

  const abrirEditarReserva = (reserva: ReservaCliente) => {
    const fechaISO = reserva.fechaInicio
      ? new Date(reserva.fechaInicio).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    setEditOrigenSuggestions([]);
    setEditDestinoSuggestions([]);
    setIsEditOrigenSelected(true);
    setIsEditDestinoSelected(true);
    setCampoEditEnfocado(null);
    setEditReservaModal({
      id: reserva.id,
      origen: reserva.origen || '',
      destino: reserva.destino || '',
      fechaInicio: fechaISO,
      horaInicio: reserva.horaInicio || '08:00',
      cantidadPasajeros: Number((reserva as any).cantidadPasajeros || 1),
      preferenciaSexoChofer: ((reserva as any).preferenciaSexoChofer || 'INDISTINTO') as 'INDISTINTO' | 'FEMENINO' | 'MASCULINO',
      observaciones: reserva.observaciones || '',
    });
  };

  useEffect(() => {
    if (!editReservaModal || isEditOrigenSelected || editReservaModal.origen.trim().length < 3) {
      setEditOrigenSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await clienteService.buscarSugerencias(editReservaModal.origen, 'origen');
        if (res.success && res.data) {
          setEditOrigenSuggestions(res.data);
        }
      } catch {}
    }, 350);
    return () => clearTimeout(timer);
  }, [editReservaModal?.origen, isEditOrigenSelected, Boolean(editReservaModal)]);

  useEffect(() => {
    if (!editReservaModal || isEditDestinoSelected || editReservaModal.destino.trim().length < 3) {
      setEditDestinoSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await clienteService.buscarSugerencias(editReservaModal.destino, 'destino');
        if (res.success && res.data) {
          setEditDestinoSuggestions(res.data);
        }
      } catch {}
    }, 350);
    return () => clearTimeout(timer);
  }, [editReservaModal?.destino, isEditDestinoSelected, Boolean(editReservaModal)]);

  const elegirSugerenciaEdicion = async (campo: 'origen' | 'destino', s: any) => {
    if (campo === 'origen') setEditOrigenSuggestions([]);
    else setEditDestinoSuggestions([]);
    const completa = await clienteService.completarSugerencia(s, campo);
    const direccionFinal = completa?.display_name || s?.display_name || '';
    if (!direccionFinal) return;
    setEditReservaModal((prev) =>
      prev
        ? {
            ...prev,
            ...(campo === 'origen' ? { origen: direccionFinal } : { destino: direccionFinal }),
          }
        : prev
    );
    if (campo === 'origen') setIsEditOrigenSelected(true);
    else setIsEditDestinoSelected(true);
    setCampoEditEnfocado(null);
  };

  const aplicarRecienteEdicion = (campo: 'origen' | 'destino', r: DireccionReciente) => {
    setEditReservaModal((prev) =>
      prev
        ? {
            ...prev,
            ...(campo === 'origen' ? { origen: r.direccion } : { destino: r.direccion }),
          }
        : prev
    );
    if (campo === 'origen') {
      setIsEditOrigenSelected(true);
      setEditOrigenSuggestions([]);
    } else {
      setIsEditDestinoSelected(true);
      setEditDestinoSuggestions([]);
    }
    setCampoEditEnfocado(null);
  };

  const aplicarFrecuenteEdicion = (dir: DireccionFrecuente) => {
    const campo: 'origen' | 'destino' =
      campoEditEnfocado === 'origen' || !editReservaModal?.origen.trim() ? 'origen' : 'destino';
    setEditReservaModal((prev) =>
      prev
        ? {
            ...prev,
            ...(campo === 'origen' ? { origen: dir.direccion } : { destino: dir.direccion }),
          }
        : prev
    );
    if (campo === 'origen') {
      setIsEditOrigenSelected(true);
      setEditOrigenSuggestions([]);
    } else {
      setIsEditDestinoSelected(true);
      setEditDestinoSuggestions([]);
    }
    toast.success(`${dir.alias} cargado en ${campo}`);
  };

  const handleGuardarEdicionReserva = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editReservaModal) return;
    if (!editReservaModal.origen.trim() || !editReservaModal.destino.trim()) {
      toast.error('Completá origen y destino');
      return;
    }
    if (!isEditOrigenSelected) {
      toast.error('Debe seleccionar una dirección válida de las sugerencias para el origen.');
      return;
    }
    if (!isEditDestinoSelected) {
      toast.error('Debe seleccionar una dirección válida de las sugerencias para el destino.');
      return;
    }
    setIsGuardandoReserva(true);
    try {
      const res = await clienteService.actualizarReserva(editReservaModal.id, {
        origen: editReservaModal.origen.trim(),
        destino: editReservaModal.destino.trim(),
        fechaInicio: editReservaModal.fechaInicio,
        horaInicio: editReservaModal.horaInicio,
        cantidadPasajeros: editReservaModal.cantidadPasajeros,
        preferenciaSexoChofer: editReservaModal.preferenciaSexoChofer,
        observaciones: editReservaModal.observaciones.trim() || null,
      });
      if (res.success) {
        toast.success('Reserva modificada correctamente');
        setEditReservaModal(null);
        await loadData();
      } else {
        toast.error(res.message || 'No se pudo modificar la reserva');
      }
    } catch {
      toast.error('Error al modificar la reserva');
    } finally {
      setIsGuardandoReserva(false);
    }
  };

  const handleConfirmarBloqueoChofer = async () => {
    if (!bloqueoModal) return;
    setIsProcesandoBloqueo(true);
    try {
      if (bloqueoModal.accion === 'bloquear') {
        const res = await clienteService.bloquearChofer({
          choferId: bloqueoModal.choferId,
          viajeOrigenId: bloqueoModal.viajeId,
        });
        if (res.success) {
          toast.success(`No volveremos a enviarte a ${bloqueoModal.choferNombre}`);
          const listRes = await clienteService.getChoferesBloqueados();
          if (listRes.success && Array.isArray(listRes.data)) {
            setChoferesBloqueados(listRes.data);
          } else if (res.data) {
            setChoferesBloqueados((prev) => [...prev, res.data!]);
          }
        } else {
          toast.error(res.message || 'No se pudo bloquear al chofer');
        }
      } else {
        const res = await clienteService.desbloquearChofer(bloqueoModal.choferId);
        if (res.success) {
          toast.success(`${bloqueoModal.choferNombre} fue desbloqueado`);
          setChoferesBloqueados((prev) =>
            prev.filter((b) => b.choferId !== bloqueoModal.choferId)
          );
        } else {
          toast.error(res.message || 'No se pudo desbloquear al chofer');
        }
      }
    } catch {
      toast.error('Error de red al actualizar preferencia de chofer');
    } finally {
      setIsProcesandoBloqueo(false);
      setBloqueoModal(null);
    }
  };

  const openCancelModal = (id: string, tipo: 'viaje' | 'reserva') => {
    setCancelarId(id);
    setCancelarTipo(tipo);
  };

  const closeCancelModal = () => {
    setCancelarId(null);
    setCancelarTipo(null);
  };

  const handleCancelar = async () => {
    if (!cancelarId || !cancelarTipo) return;
    setIsCanceling(true);

    try {
      let response;
      if (cancelarTipo === 'viaje') {
        response = await clienteService.cancelarViaje(cancelarId);
      } else {
        response = await clienteService.cancelarReserva(cancelarId);
      }

      if (response.success) {
        toast.success(`${cancelarTipo === 'viaje' ? 'Viaje' : 'Reserva'} cancelado/a exitosamente`);
        loadData();
      } else {
        toast.error(response.message || `Error al cancelar`);
      }
    } catch (error) {
      console.error(error);
      toast.error('Error de red al intentar cancelar');
    } finally {
      setIsCanceling(false);
      closeCancelModal();
    }
  };

  // Filtrar activos
  const viajesActivos = viajes.filter(v => ['PENDIENTE', 'ACEPTADO', 'EN_CAMINO', 'EN_CURSO'].includes(v.estado));
  const reservasActivas = reservas.filter(r => (r.estado as string) === 'ACTIVA');

  // Filtrar pasados/historial
  const viajesPasados = viajes.filter(v => ['COMPLETADO', 'CANCELADO'].includes(v.estado));
  const reservasPasadas = reservas.filter(r => ['CANCELADA', 'COMPLETADA'].includes(r.estado as string));
  const tieneHistorialPrevio = viajes.length > 0 || reservas.length > 0;

  const getEstadoBadge = (estado: string) => {
    switch (estado) {
      case 'PENDIENTE':
        return <span className="bg-yellow-50 dark:bg-yellow-950/60 text-yellow-700 dark:text-yellow-300 border border-yellow-200 dark:border-yellow-800 px-2.5 py-0.5 rounded-full text-xs font-semibold animate-pulse shrink-0 whitespace-nowrap">Buscando Chofer</span>;
      case 'ACEPTADO':
      case 'EN_CAMINO':
        return <span className="bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-2.5 py-0.5 rounded-full text-xs font-semibold shrink-0 whitespace-nowrap">Chofer en Camino</span>;
      case 'EN_CURSO':
        return <span className="bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 px-2.5 py-0.5 rounded-full text-xs font-semibold shrink-0 whitespace-nowrap">En Curso</span>;
      case 'COMPLETADO':
        return <span className="bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 rounded-full text-xs font-semibold shrink-0 whitespace-nowrap">Completado</span>;
      case 'CANCELADO':
      case 'CANCELADA':
        return <span className="bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 px-2.5 py-0.5 rounded-full text-xs font-semibold shrink-0 whitespace-nowrap">Cancelado</span>;
      default:
        return <span className="bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-slate-300 border border-gray-200 dark:border-slate-700 px-2.5 py-0.5 rounded-full text-xs font-semibold shrink-0 whitespace-nowrap">{estado}</span>;
    }
  };

  if (!user) return null;

  return (
    <div className="flex-1 bg-[#F5F6F5] dark:bg-[#0B1117] text-zinc-900 dark:text-zinc-100 pb-4 transition-colors">
      {/* Header */}
      <div className="bg-white/95 dark:bg-[#131B24]/95 backdrop-blur-md border-b border-zinc-200/80 dark:border-zinc-800 sticky top-0 z-10 transition-colors">
        <div className="max-w-4xl mx-auto px-4 py-4 flex justify-between items-center">
          <div>
            <h1 className="text-xl font-bold text-zinc-950 dark:text-white tracking-tight">Mis Viajes y Reservas</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">Administra tus traslados programados y en curso</p>
          </div>
          <button 
            onClick={loadData}
            className="p-2 text-zinc-600 dark:text-zinc-400 hover:text-primary-600 dark:hover:text-primary-400 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            title="Refrescar datos"
          >
            <RotateCcw className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-6">
        <AvisoDeudasPendientes className="mb-4" />

        {/* Pestañas (control segmentado) */}
        <div className="grid grid-cols-2 bg-zinc-200/70 dark:bg-zinc-800/90 rounded-xl p-1 mb-6 transition-colors">
          <button
            onClick={() => setActiveTab('activas')}
            className={`py-2.5 text-[13px] font-semibold rounded-lg transition-colors flex items-center justify-center space-x-2 tabular-nums ${
              activeTab === 'activas' 
                ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-2xs' 
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
            }`}
          >
            <AlertCircle className="w-4 h-4" />
            <span>Activos ({viajesActivos.length + reservasActivas.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('historial')}
            className={`py-2.5 text-[13px] font-semibold rounded-lg transition-colors flex items-center justify-center space-x-2 tabular-nums ${
              activeTab === 'historial' 
                ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-2xs' 
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Historial ({viajesPasados.length + reservasPasadas.length})</span>
          </button>
        </div>

        {/* Aviso si la agencia está cerrada */}
        {!estadoAgencia.abierta && (
          <div className="mb-5 bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-2xl p-4 flex items-start gap-3 text-amber-900 dark:text-amber-200">
            <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-[13px] space-y-1 min-w-0">
              <p className="font-semibold">Agencia cerrada</p>
              <p className="font-medium">
                {estadoAgencia.mensaje || 'La agencia está cerrada momentáneamente. Podrás pedir o programar viajes cuando vuelva a abrir.'}
              </p>
              {estadoAgencia.reaperturaEstimada && (
                <p className="font-semibold">Reabrimos: {estadoAgencia.reaperturaEstimada}</p>
              )}
            </div>
          </div>
        )}

        {/* Acciones Rápidas */}
        <div className="grid grid-cols-2 gap-4 mb-6">
          {estadoAgencia.abierta ? (
            <>
              <Link 
                href="/cliente/app" 
                className="bg-white dark:bg-slate-900 hover:bg-primary-50 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col items-center justify-center text-center shadow-sm hover:shadow-md transition-all group min-w-0"
              >
                <div className="w-12 h-12 bg-primary-100 dark:bg-primary-950/60 rounded-full flex items-center justify-center text-primary-600 dark:text-primary-400 mb-2 group-hover:scale-110 transition-transform">
                  <Car className="w-6 h-6" />
                </div>
                <span className="font-bold text-gray-900 dark:text-white text-sm">Pedir Remís Ahora</span>
                <span className="text-xs text-gray-500 dark:text-slate-400 mt-1">Viaje inmediato</span>
              </Link>
              <Link 
                href="/cliente/reserva" 
                className="bg-white dark:bg-slate-900 hover:bg-primary-50 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col items-center justify-center text-center shadow-sm hover:shadow-md transition-all group min-w-0"
              >
                <div className="w-12 h-12 bg-emerald-100 dark:bg-emerald-950/60 rounded-full flex items-center justify-center text-emerald-600 dark:text-emerald-400 mb-2 group-hover:scale-110 transition-transform">
                  <Calendar className="w-6 h-6" />
                </div>
                <span className="font-bold text-gray-900 dark:text-white text-sm">Programar Viaje</span>
                <span className="text-xs text-gray-500 dark:text-slate-400 mt-1">Reserva anticipada</span>
              </Link>
            </>
          ) : (
            <>
              <div
                aria-disabled="true"
                className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col items-center justify-center text-center opacity-50 cursor-not-allowed min-w-0"
              >
                <div className="w-12 h-12 bg-gray-100 dark:bg-slate-800 rounded-full flex items-center justify-center text-gray-400 mb-2">
                  <Car className="w-6 h-6" />
                </div>
                <span className="font-bold text-gray-500 dark:text-slate-400 text-sm">Pedir Remís Ahora</span>
                <span className="text-xs text-gray-400 dark:text-slate-500 mt-1">Agencia cerrada</span>
              </div>
              <div
                aria-disabled="true"
                className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col items-center justify-center text-center opacity-50 cursor-not-allowed min-w-0"
              >
                <div className="w-12 h-12 bg-gray-100 dark:bg-slate-800 rounded-full flex items-center justify-center text-gray-400 mb-2">
                  <Calendar className="w-6 h-6" />
                </div>
                <span className="font-bold text-gray-500 dark:text-slate-400 text-sm">Programar Viaje</span>
                <span className="text-xs text-gray-400 dark:text-slate-500 mt-1">Agencia cerrada</span>
              </div>
            </>
          )}
        </div>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-20 text-gray-500">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary-600 mb-4"></div>
            <span>Cargando tus solicitudes...</span>
          </div>
        ) : (
          <div className="space-y-6">
            
            {activeTab === 'activas' ? (
              // PESTAÑA ACTIVAS
              <>
                {/* 1. VIAJES ACTIVOS */}
                {viajesActivos.length > 0 && (
                  <div>
                    <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-3">Viajes en Curso o Pedidos</h2>
                    <div className="space-y-4">
                      {viajesActivos.map((viaje) => (
                        <div key={viaje.id} className="bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-sm border border-gray-150 dark:border-slate-800 relative overflow-hidden transition-colors">
                          {/* Franja de estado */}
                          <div className="flex justify-between items-start gap-2 mb-4">
                            <div className="flex items-center space-x-2 min-w-0">
                              <span className="p-2 bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-primary-400 rounded-lg">
                                <Car className="w-5 h-5" />
                              </span>
                              <div>
                                <h3 className="font-bold text-gray-900 dark:text-white text-sm">Viaje Inmediato</h3>
                                <p className="text-xs text-gray-500 dark:text-slate-400 flex items-center">
                                  <Clock className="w-3.5 h-3.5 mr-1" />
                                  {fechaHoraAR(viaje.fecha)}
                                </p>
                              </div>
                            </div>
                            {getEstadoBadge(viaje.estado)}
                          </div>

                          {/* Ruta */}
                          <div className="space-y-2 border-l-2 border-dashed border-gray-200 dark:border-slate-700 ml-4 pl-4 relative mb-4">
                            <div className="relative">
                              <div className="absolute -left-[21px] top-1.5 w-2 h-2 rounded-full bg-green-500"></div>
                              <span className="text-xs text-gray-500 dark:text-slate-400 block">Origen</span>
                              <span className="text-sm text-gray-900 dark:text-white font-medium block leading-tight">{viaje.origen}</span>
                            </div>
                            <div className="relative mt-2">
                              <div className="absolute -left-[21px] top-1.5 w-2 h-2 bg-red-500"></div>
                              <span className="text-xs text-gray-500 dark:text-slate-400 block">Destino</span>
                              <span className="text-sm text-gray-900 dark:text-white font-medium block leading-tight">{viaje.destino}</span>
                            </div>
                          </div>

                          {/* Chofer asignado */}
                          {viaje.chofer ? (
                            <div className="bg-gray-50 dark:bg-slate-800/80 rounded-xl p-3 flex justify-between items-center mb-4 border border-transparent dark:border-slate-700">
                              <div className="flex items-center space-x-3">
                                <div className="w-9 h-9 rounded-full bg-gray-200 dark:bg-slate-700 flex items-center justify-center text-gray-600 dark:text-slate-200 font-bold text-sm">
                                  {viaje.chofer.nombre.charAt(0)}
                                </div>
                                <div>
                                  <p className="text-sm font-bold text-gray-900 dark:text-white">{viaje.chofer.nombre}</p>
                                  {viaje.chofer.vehiculo && (
                                    <p className="text-xs text-gray-500 dark:text-slate-400">
                                      {viaje.chofer.vehiculo.marca} {viaje.chofer.vehiculo.modelo} • <span className="font-semibold bg-gray-250 dark:bg-slate-700 px-1 py-0.5 rounded text-gray-800 dark:text-slate-200">{viaje.chofer.vehiculo.patente}</span>
                                    </p>
                                  )}
                                </div>
                              </div>
                              <a 
                                href={`tel:${viaje.chofer.telefono}`}
                                className="p-2 bg-white dark:bg-slate-700 border border-gray-250 dark:border-slate-600 hover:bg-gray-100 dark:hover:bg-slate-600 rounded-full text-gray-600 dark:text-slate-200"
                                title="Llamar chofer"
                              >
                                <Phone className="w-4 h-4" />
                              </a>
                            </div>
                          ) : (
                            <div className="text-xs text-gray-500 dark:text-amber-300 bg-yellow-50 dark:bg-amber-950/40 text-yellow-800 border border-yellow-100 dark:border-amber-800/60 rounded-xl p-3 flex items-center mb-4">
                              <AlertCircle className="w-4 h-4 mr-2 text-yellow-600 dark:text-amber-400 shrink-0" />
                              <span>Esperando asignación de conductor por el coordinador</span>
                            </div>
                          )}

                          {/* Footer tarjeta */}
                          <div className="flex justify-between items-center pt-3 border-t border-gray-100 dark:border-slate-800">
                            <div>
                              <span className="text-xs text-gray-500 dark:text-slate-400 block">Costo estimado</span>
                              <span className="text-lg font-bold text-gray-950 dark:text-white">${viaje.precio}</span>
                            </div>
                            {['PENDIENTE', 'ACEPTADO', 'EN_CAMINO'].includes(viaje.estado) && (
                              <button
                                onClick={() => openCancelModal(viaje.id, 'viaje')}
                                className="text-red-500 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 text-xs font-semibold flex items-center gap-1 py-2 px-3 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Cancelar Viaje</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 2. RESERVAS ACTIVAS */}
                {reservasActivas.length > 0 && (
                  <div>
                    <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-3">Reservas Programadas</h2>
                    <div className="space-y-4">
                      {reservasActivas.map((reserva) => (
                        <div key={reserva.id} className="bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-sm border border-gray-150 dark:border-slate-800 transition-colors">
                          <div className="flex justify-between items-start mb-4">
                            <div className="flex items-center space-x-2">
                              <span className="p-2 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-lg">
                                <Calendar className="w-5 h-5" />
                              </span>
                              <div>
                                <h3 className="font-bold text-gray-900 dark:text-white text-sm">
                                  Reserva {reserva.tipoReserva === 'periodica' ? 'Periódica' : 'Única'}
                                </h3>
                                <p className="text-xs text-gray-500 dark:text-slate-400 flex items-center">
                                  <Clock className="w-3.5 h-3.5 mr-1" />
                                  {new Date(reserva.fechaInicio).toLocaleDateString('es-AR')} a las {reserva.horaInicio} hs
                                </p>
                              </div>
                            </div>
                            {getEstadoBadge(reserva.estado)}
                          </div>

                          {/* Detalles periocidad */}
                          {reserva.tipoReserva === 'periodica' && (
                            <div className="mb-3 text-xs bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 rounded-lg p-2.5 flex items-center border border-transparent dark:border-emerald-800/40">
                              <span className="font-medium mr-1">Días:</span> {reserva.diasSemana ? reserva.diasSemana.join(', ') : ''}
                              {reserva.fechaFin && (
                                <span className="ml-2 pl-2 border-l border-emerald-200 dark:border-emerald-800">
                                  <span className="font-medium">Hasta:</span> {new Date(reserva.fechaFin).toLocaleDateString('es-AR')}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Ruta */}
                          <div className="space-y-2 border-l-2 border-dashed border-gray-250 dark:border-slate-700 ml-4 pl-4 relative mb-4">
                            <div className="relative">
                              <div className="absolute -left-[21px] top-1.5 w-2 h-2 rounded-full bg-green-500"></div>
                              <span className="text-xs text-gray-500 dark:text-slate-400 block">Origen</span>
                              <span className="text-sm text-gray-900 dark:text-white font-medium block leading-tight">{reserva.origen}</span>
                            </div>
                            <div className="relative mt-2">
                              <div className="absolute -left-[21px] top-1.5 w-2 h-2 bg-red-500"></div>
                              <span className="text-xs text-gray-500 dark:text-slate-400 block">Destino</span>
                              <span className="text-sm text-gray-900 dark:text-white font-medium block leading-tight">{reserva.destino}</span>
                            </div>
                          </div>

                          {reserva.observaciones && (
                            <p className="text-xs text-gray-650 dark:text-slate-300 bg-gray-50 dark:bg-slate-800/70 p-2.5 rounded-lg mb-4 italic border border-transparent dark:border-slate-700">
                              &quot;{reserva.observaciones}&quot;
                            </p>
                          )}

                          {/* Footer */}
                          <div className="flex flex-wrap justify-between items-center gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                            <span className="text-xs text-zinc-400 dark:text-zinc-400 tabular-nums">Creada el {new Date(reserva.createdAt).toLocaleDateString('es-AR')}</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => abrirEditarReserva(reserva)}
                                className="text-primary-700 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-950/40 text-xs font-semibold flex items-center gap-1 py-2 px-3 rounded-lg transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Modificar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openCancelModal(reserva.id, 'reserva')}
                                className="text-red-500 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 text-xs font-semibold flex items-center gap-1 py-2 px-3 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Cancelar</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {viajesActivos.length === 0 && reservasActivas.length === 0 && (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl p-10 text-center border border-gray-150 dark:border-slate-800 shadow-sm flex flex-col items-center transition-colors">
                    <Car className="w-12 h-12 text-gray-300 dark:text-slate-600 mb-3" />
                    <h3 className="font-bold text-gray-800 dark:text-white mb-1">
                      {tieneHistorialPrevio
                        ? 'No tenés viajes ni reservas activas'
                        : 'No tenés viajes activos'}
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-slate-400 mb-6">
                      {tieneHistorialPrevio
                        ? 'Podés pedir un auto ahora o programar una reserva para más tarde'
                        : 'Pide un auto ahora o agenda uno para más tarde en pocos clicks'}
                    </p>
                    {estadoAgencia.abierta ? (
                      <Link 
                        href="/cliente/app" 
                        className="bg-primary-600 hover:bg-primary-700 text-white font-bold px-6 py-3 rounded-xl shadow-lg transition-colors text-sm"
                      >
                        {tieneHistorialPrevio ? 'Pedir un Auto' : 'Pedir mi primer Auto'}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="bg-gray-200 dark:bg-slate-800 text-gray-500 dark:text-slate-400 font-bold px-6 py-3 rounded-xl text-sm cursor-not-allowed"
                      >
                        Agencia cerrada
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : (
              // PESTAÑA HISTORIAL
              <>
                <div className="space-y-4">
                  {/* Historial Combinado de Viajes y Reservas */}
                  {[...viajesPasados.map(v => ({ ...v, itemType: 'viaje' as const })), ...reservasPasadas.map(r => ({ ...r, itemType: 'reserva' as const }))].length > 0 ? (
                    [...viajesPasados.map(v => ({ ...v, itemType: 'viaje' as const })), ...reservasPasadas.map(r => ({ ...r, itemType: 'reserva' as const }))]
                      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                      .map((item) => {
                        const isViaje = item.itemType === 'viaje';
                        return (
                          <div key={item.id} className="bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-sm border border-gray-150 dark:border-slate-800 opacity-80 hover:opacity-100 transition-all">
                            <div className="flex justify-between items-start gap-2 mb-3">
                              <div className="flex items-center space-x-2 min-w-0">
                                <span className={`p-2 rounded-lg ${isViaje ? 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300' : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'}`}>
                                  {isViaje ? <Car className="w-4 h-4" /> : <Calendar className="w-4 h-4" />}
                                </span>
                                <div>
                                  <h4 className="font-bold text-gray-800 dark:text-white text-sm">
                                    {isViaje ? 'Viaje Inmediato' : `Reserva ${item.tipoReserva === 'periodica' ? 'Periódica' : 'Única'}`}
                                  </h4>
                                  <p className="text-xs text-gray-500 dark:text-slate-400 flex items-center">
                                    <Clock className="w-3.5 h-3.5 mr-1" />
                                    {isViaje ? fechaHoraAR(item.fecha) : new Date(item.fechaInicio).toLocaleDateString('es-AR') + ' ' + item.horaInicio}
                                  </p>
                                </div>
                              </div>
                              {getEstadoBadge(item.estado)}
                            </div>

                            {/* Ruta */}
                            <div className="text-xs text-gray-600 dark:text-slate-300 space-y-1 mb-2">
                              <p><span className="font-semibold text-gray-700 dark:text-slate-200">De:</span> {item.origen}</p>
                              <p><span className="font-semibold text-gray-700 dark:text-slate-200">A:</span> {item.destino}</p>
                            </div>

                            <div className="flex flex-wrap justify-between items-center gap-2 pt-2.5 border-t border-gray-100 dark:border-slate-800 text-xs">
                              {isViaje ? (
                                <span className="font-bold text-gray-800 dark:text-white">
                                  Costo: ${Math.round(Number(item.precio) || 0).toLocaleString('es-AR')}
                                </span>
                              ) : (
                                <span className="text-gray-500 dark:text-slate-400">Reservada</span>
                              )}
                              {isViaje && item.chofer && (() => {
                                const choferId = item.chofer?.id || item.choferId;
                                const choferNombreCompleto = `${item.chofer.nombre} ${item.chofer.apellido || ''}`.trim();
                                const estaBloqueado = choferId ? blockedChoferIds.has(choferId) : false;
                                return (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-gray-500 dark:text-slate-400">
                                      Chofer: {choferNombreCompleto}
                                    </span>
                                    {choferId && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setBloqueoModal({
                                            choferId,
                                            choferNombre: choferNombreCompleto || 'este chofer',
                                            viajeId: item.id,
                                            accion: estaBloqueado ? 'desbloquear' : 'bloquear',
                                          })
                                        }
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold text-xs border transition-colors ${
                                          estaBloqueado
                                            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/60'
                                            : 'bg-gray-50 dark:bg-slate-800 text-gray-600 dark:text-slate-300 border-gray-200 dark:border-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-300'
                                        }`}
                                      >
                                        {estaBloqueado ? (
                                          <>
                                            <ShieldCheck className="w-3.5 h-3.5" />
                                            <span>Chofer bloqueado (Desbloquear)</span>
                                          </>
                                        ) : (
                                          <>
                                            <Ban className="w-3.5 h-3.5" />
                                            <span>No volver a mandar este chofer</span>
                                          </>
                                        )}
                                      </button>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>

                            {isViaje && (() => {
                              const conAyuda = ayudaViajeVigente(item as ViajeCliente);
                              const olvido = item.estado === 'COMPLETADO' && conAyuda;
                              return (
                              <div className={`grid ${olvido ? 'grid-cols-3' : 'grid-cols-2'} gap-2 pt-3`}>
                                <button
                                  type="button"
                                  onClick={() => setViajeDetalle(item as ViajeCliente)}
                                  className="py-2 px-2 min-w-0 leading-tight rounded-lg bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-200 text-xs font-bold hover:bg-gray-200 dark:hover:bg-slate-700"
                                >
                                  {conAyuda ? 'Detalle y ayuda' : 'Detalle'}
                                </button>
                                <button
                                  type="button"
                                  disabled={!estadoAgencia.abierta}
                                  onClick={() => {
                                    if (!estadoAgencia.abierta) return;
                                    router.push(urlRepetirViaje(item as ViajeCliente));
                                  }}
                                  className="py-2 px-2 min-w-0 leading-tight rounded-lg bg-primary-50 dark:bg-primary-950/50 text-primary-700 dark:text-primary-300 text-xs font-bold hover:bg-primary-100 dark:hover:bg-primary-900/50 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  Repetir viaje
                                </button>
                                {olvido && (
                                <button
                                  type="button"
                                  onClick={() => contactarCentralPorViaje(item as ViajeCliente, 'me olvidé algo en el auto')}
                                  className="py-2 px-2 min-w-0 leading-tight rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-bold hover:bg-amber-100 dark:hover:bg-amber-900/40"
                                >
                                  Me olvidé algo
                                </button>
                                )}
                              </div>
                              );
                            })()}
                          </div>
                        );
                      })
                  ) : (
                    <div className="bg-white dark:bg-slate-900 rounded-2xl p-10 text-center border border-gray-150 dark:border-slate-800 shadow-sm flex flex-col items-center transition-colors">
                      <History className="w-12 h-12 text-gray-300 dark:text-slate-600 mb-3" />
                      <h3 className="font-bold text-gray-800 dark:text-white mb-1">Tu historial está vacío</h3>
                      <p className="text-sm text-gray-500 dark:text-slate-400">Aquí aparecerán tus traslados completados y cancelaciones pasadas</p>
                    </div>
                  )}
                </div>
              </>
            )}

          </div>
        )}
      </div>

      {viajeDetalle && (
        <DetalleViajeModal
          viaje={viajeDetalle}
          onClose={() => setViajeDetalle(null)}
          agenciaAbierta={estadoAgencia.abierta}
        />
      )}

      {/* CONFIRMATION DIALOG */}
      {cancelarId && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-gray-100 dark:border-slate-800 animate-scale-up transition-colors">
            <div className="w-12 h-12 bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            
            <h3 className="font-bold text-lg text-gray-900 dark:text-white text-center mb-2">¿Confirmas la cancelación?</h3>
            <p className="text-sm text-gray-600 dark:text-slate-300 text-center mb-6">
              Esta acción no se puede deshacer y cancelará el/la {cancelarTipo === 'viaje' ? 'viaje inmediato solicitado' : 'reserva programada'} permanentemente.
            </p>

            <div className="flex space-x-3">
              <button
                onClick={closeCancelModal}
                disabled={isCanceling}
                className="flex-1 py-3 bg-gray-150 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 font-bold rounded-xl transition-colors text-sm"
              >
                Cerrar
              </button>
              <button
                onClick={handleCancelar}
                disabled={isCanceling}
                className="flex-1 py-3 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl shadow-lg shadow-red-500/20 transition-colors text-sm flex items-center justify-center space-x-1"
              >
                {isCanceling && <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-1"></div>}
                <span>Sí, Cancelar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL BLOQUEO / DESBLOQUEO DE CHOFER */}
      {bloqueoModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-gray-100 dark:border-slate-800 animate-scale-up transition-colors">
            <div className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-4 ${
              bloqueoModal.accion === 'bloquear'
                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
            }`}>
              {bloqueoModal.accion === 'bloquear' ? <Ban className="w-6 h-6" /> : <ShieldCheck className="w-6 h-6" />}
            </div>

            <h3 className="font-bold text-lg text-gray-900 dark:text-white text-center mb-2">
              {bloqueoModal.accion === 'bloquear'
                ? '¿No volver a mandar este chofer?'
                : '¿Desbloquear este chofer?'}
            </h3>
            <p className="text-sm text-gray-600 dark:text-slate-300 text-center mb-6">
              {bloqueoModal.accion === 'bloquear'
                ? `Si confirmás, no volveremos a asignarte a ${bloqueoModal.choferNombre} en tus próximos viajes.`
                : `Si confirmás, ${bloqueoModal.choferNombre} volverá a estar habilitado para tomar tus viajes.`}
            </p>

            <div className="flex space-x-3">
              <button
                type="button"
                onClick={() => setBloqueoModal(null)}
                disabled={isProcesandoBloqueo}
                className="flex-1 py-3 bg-gray-150 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 font-bold rounded-xl transition-colors text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmarBloqueoChofer}
                disabled={isProcesandoBloqueo}
                className={`flex-1 py-3 text-white font-bold rounded-xl shadow-lg transition-colors text-sm flex items-center justify-center gap-1.5 ${
                  bloqueoModal.accion === 'bloquear'
                    ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-500/20'
                    : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/20'
                }`}
              >
                {isProcesandoBloqueo && <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>}
                <span>{bloqueoModal.accion === 'bloquear' ? 'Sí, bloquear' : 'Sí, desbloquear'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDITAR RESERVA */}
      {editReservaModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <form
            onSubmit={handleGuardarEdicionReserva}
            className="bg-white dark:bg-[#131B24] rounded-3xl p-6 max-w-md w-full shadow-2xl border border-zinc-200/80 dark:border-zinc-800 animate-scale-up space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg text-zinc-950 dark:text-white">Modificar reserva</h3>
              <button
                type="button"
                onClick={() => setEditReservaModal(null)}
                className="text-sm font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
              >
                Cerrar
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[13px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">Fecha</label>
                <input
                  type="date"
                  required
                  value={editReservaModal.fechaInicio}
                  onChange={(e) => setEditReservaModal({ ...editReservaModal, fechaInicio: e.target.value })}
                  className="w-full bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-[14px] tabular-nums text-zinc-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">Hora</label>
                <input
                  type="time"
                  required
                  value={editReservaModal.horaInicio}
                  onChange={(e) => setEditReservaModal({ ...editReservaModal, horaInicio: e.target.value })}
                  className="w-full bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-[14px] tabular-nums text-zinc-900 dark:text-white"
                />
              </div>
            </div>

            <div className="relative">
              <label className="block text-[13px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">Origen</label>
              <input
                type="text"
                required
                value={editReservaModal.origen}
                onFocus={() => setCampoEditEnfocado('origen')}
                onBlur={() => setTimeout(() => setCampoEditEnfocado((c) => (c === 'origen' ? null : c)), 150)}
                onChange={(e) => {
                  setEditReservaModal({ ...editReservaModal, origen: e.target.value });
                  setIsEditOrigenSelected(false);
                }}
                className="w-full bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-[14px] text-zinc-900 dark:text-white"
              />
              {campoEditEnfocado === 'origen' &&
                editOrigenSuggestions.length === 0 &&
                (editReservaModal.origen.trim().length < 3 || isEditOrigenSelected) && (
                  <ListaRecientes
                    recientes={recientes}
                    excluir={editReservaModal.destino}
                    onElegir={(r) => aplicarRecienteEdicion('origen', r)}
                  />
                )}
              {editOrigenSuggestions.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl shadow-xl z-50 max-h-44 overflow-y-auto">
                  {editOrigenSuggestions.map((s, idx) => (
                    <button
                      type="button"
                      key={idx}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        elegirSugerenciaEdicion('origen', s);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 border-b border-zinc-100 dark:border-zinc-800 last:border-0 flex items-start gap-2"
                    >
                      <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-zinc-400" />
                      <SugerenciaTexto nombre={s.display_name} />
                    </button>
                  ))}
                </div>
              )}
              {editReservaModal.origen.trim().length >= 3 && !isEditOrigenSelected && (editOrigenSuggestions.length === 0 || campoEditEnfocado !== 'origen') && (
                <p className="mt-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
                  Debe seleccionar una dirección válida de las sugerencias.
                </p>
              )}
            </div>

            <div className="relative">
              <label className="block text-[13px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">Destino</label>
              <input
                type="text"
                required
                value={editReservaModal.destino}
                onFocus={() => setCampoEditEnfocado('destino')}
                onBlur={() => setTimeout(() => setCampoEditEnfocado((c) => (c === 'destino' ? null : c)), 150)}
                onChange={(e) => {
                  setEditReservaModal({ ...editReservaModal, destino: e.target.value });
                  setIsEditDestinoSelected(false);
                }}
                className="w-full bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-[14px] text-zinc-900 dark:text-white"
              />
              {campoEditEnfocado === 'destino' &&
                editDestinoSuggestions.length === 0 &&
                (editReservaModal.destino.trim().length < 3 || isEditDestinoSelected) && (
                  <ListaRecientes
                    recientes={recientes}
                    excluir={editReservaModal.origen}
                    onElegir={(r) => aplicarRecienteEdicion('destino', r)}
                  />
                )}
              {editDestinoSuggestions.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl shadow-xl z-50 max-h-44 overflow-y-auto">
                  {editDestinoSuggestions.map((s, idx) => (
                    <button
                      type="button"
                      key={idx}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        elegirSugerenciaEdicion('destino', s);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 border-b border-zinc-100 dark:border-zinc-800 last:border-0 flex items-start gap-2"
                    >
                      <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-zinc-400" />
                      <SugerenciaTexto nombre={s.display_name} />
                    </button>
                  ))}
                </div>
              )}
              {editReservaModal.destino.trim().length >= 3 && !isEditDestinoSelected && (editDestinoSuggestions.length === 0 || campoEditEnfocado !== 'destino') && (
                <p className="mt-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
                  Debe seleccionar una dirección válida de las sugerencias.
                </p>
              )}
            </div>

            {direccionesFrecuentes.length > 0 && (
              <div className="space-y-1.5">
                <span className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-500 dark:text-zinc-400">
                  <Bookmark className="w-3.5 h-3.5 text-primary-600 dark:text-primary-400" />
                  <span>Lugares frecuentes (toca para usar)</span>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {direccionesFrecuentes.map((dir, idx) => (
                    <button
                      key={dir.id || idx}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        aplicarFrecuenteEdicion(dir);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-primary-50 dark:hover:bg-primary-950/40 text-zinc-700 dark:text-zinc-200 text-[12px] font-semibold transition-colors"
                    >
                      <span>{dir.alias}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-[14px] font-medium text-zinc-800 dark:text-zinc-200">Pasajeros</span>
              <div className="inline-flex items-center gap-3 bg-zinc-100 dark:bg-zinc-800/90 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setEditReservaModal({ ...editReservaModal, cantidadPasajeros: Math.max(1, editReservaModal.cantidadPasajeros - 1) })}
                  className="w-8 h-8 rounded-lg bg-white dark:bg-zinc-900 flex items-center justify-center text-zinc-800 dark:text-zinc-200"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-5 text-center text-[15px] font-bold tabular-nums text-zinc-950 dark:text-white">
                  {editReservaModal.cantidadPasajeros}
                </span>
                <button
                  type="button"
                  onClick={() => setEditReservaModal({ ...editReservaModal, cantidadPasajeros: Math.min(12, editReservaModal.cantidadPasajeros + 1) })}
                  className="w-8 h-8 rounded-lg bg-white dark:bg-zinc-900 flex items-center justify-center text-zinc-800 dark:text-zinc-200"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">Preferencia de chofer</span>
              <div className="grid grid-cols-3 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800/90">
                {(['INDISTINTO', 'FEMENINO', 'MASCULINO'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setEditReservaModal({ ...editReservaModal, preferenciaSexoChofer: opt })}
                    className={`py-1.5 rounded-lg text-[13px] font-semibold transition-colors ${
                      editReservaModal.preferenciaSexoChofer === opt
                        ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-2xs'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {opt === 'INDISTINTO' ? 'Indistinto' : opt === 'FEMENINO' ? 'Mujer' : 'Hombre'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">Indicaciones</label>
              <input
                type="text"
                value={editReservaModal.observaciones}
                onChange={(e) => setEditReservaModal({ ...editReservaModal, observaciones: e.target.value })}
                placeholder="Opcional"
                className="w-full bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-[14px] text-zinc-900 dark:text-white"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditReservaModal(null)}
                disabled={isGuardandoReserva}
                className="flex-1 py-3 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 font-semibold text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isGuardandoReserva}
                className="flex-1 py-3 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-semibold text-sm disabled:opacity-50"
              >
                {isGuardandoReserva ? 'Guardando…' : 'Guardar cambios'}
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}
