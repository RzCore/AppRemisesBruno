'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Banknote,
  Calendar,
  Car,
  Check,
  Clock,
  CreditCard,
  Crosshair,
  DollarSign,
  MapPin,
  Navigation,
  Phone,
  User,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { coordinadorDashboardService } from '@/lib/api';
import { choferExtraService } from '@/lib/choferApi';
import { useChofer } from '@/contexts/ChoferContext';
import { ReservaPropiaItem } from '@/types/chofer';

interface ChoferPedidoPropioModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'INMEDIATO' | 'RESERVA';
  editingReserva?: ReservaPropiaItem | null;
}

const getTodayLocalYMD = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const toArgentinaYMD = (dateStr: string): string => {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return getTodayLocalYMD();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
};

const stripReservaPrefix = (obs?: string | null): string =>
  String(obs || '')
    .replace(/^\[(Viaje de la central|Reserva propia chofer)\]\s*/i, '')
    .replace(/\[Con retorno\]\s*/gi, '')
    .trim();

const getDefaultReservaTime = (): string => {
  const now = new Date(Date.now() + 30 * 60 * 1000);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
};

export default function ChoferPedidoPropioModal({
  isOpen,
  onClose,
  initialMode = 'INMEDIATO',
  editingReserva = null,
}: ChoferPedidoPropioModalProps) {
  const {
    viajeActual,
    setViajeActualState,
    viajeActualRef,
    previousViajeIdRef,
    acceptedAtRef,
    tripDistanceRef,
    lastCoordsRef,
    latestCoords,
    emitirUbicacionGps,
    sincronizarEstado,
    isActive,
    setIsActiveState,
  } = useChofer();

  const [modo, setModo] = useState<'INMEDIATO' | 'RESERVA'>(initialMode);
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [origen, setOrigen] = useState('');
  const [origenCoords, setOrigenCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [origenSuggestions, setOrigenSuggestions] = useState<any[]>([]);
  const [origenSelected, setOrigenSelected] = useState(false);
  const [searchingOrigen, setSearchingOrigen] = useState(false);

  const [destino, setDestino] = useState('');
  const [destinoCoords, setDestinoCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [destinoSuggestions, setDestinoSuggestions] = useState<any[]>([]);
  const [destinoSelected, setDestinoSelected] = useState(false);
  const [searchingDestino, setSearchingDestino] = useState(false);

  const [precioInput, setPrecioInput] = useState('');
  const [cotizando, setCotizando] = useState(false);
  const [cotizacionInfo, setCotizacionInfo] = useState<{
    distancia?: number;
    tiempoEstimado?: number;
  } | null>(null);

  const [metodoPago, setMetodoPago] = useState<'EFECTIVO' | 'TRANSFERENCIA'>('EFECTIVO');
  // Por defecto el viaje se crea para ir a buscar al pasajero (ACEPTADO): los choferes suelen cargar el
  // pedido antes de llegar al origen. Si ya está arriba, marcan la casilla y arranca EN_CURSO.
  const [yaAbordo, setYaAbordo] = useState(false);
  // Viaje que pasó la central por teléfono (ej. corte de luz): queda como viaje de la remisería
  const [deLaCentral, setDeLaCentral] = useState(false);
  const [conRetorno, setConRetorno] = useState(false);
  const [observaciones, setObservaciones] = useState('');

  // Campos de reserva propia
  const [fechaInicio, setFechaInicio] = useState<string>(getTodayLocalYMD);
  const [horaInicio, setHoraInicio] = useState<string>(getDefaultReservaTime);

  const [submitting, setSubmitting] = useState(false);
  const [capturingGps, setCapturingGps] = useState(false);
  const [routeDirty, setRouteDirty] = useState(true);
  const origenFieldRef = useRef<HTMLDivElement | null>(null);
  const destinoFieldRef = useRef<HTMLDivElement | null>(null);

  const scrollFieldIntoView = (el: HTMLElement | null) => {
    if (!el) return;
    const run = () => el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    run();
    setTimeout(run, 260);
  };

  useEffect(() => {
    if (!isOpen) return;
    if (editingReserva) {
      const esCentral = Boolean(editingReserva.observaciones?.startsWith('[Viaje de la central]'));
      setModo('RESERVA');
      setDeLaCentral(esCentral);
      setConRetorno(/\[Con retorno\]/i.test(editingReserva.observaciones || ''));
      setClienteNombre(editingReserva.clienteNombre || '');
      setClienteTelefono(editingReserva.clienteTelefono || '');
      setOrigen(editingReserva.origen || '');
      setOrigenCoords(null);
      setOrigenSelected(true);
      setOrigenSuggestions([]);
      setDestino(editingReserva.destino || '');
      setDestinoCoords(null);
      setDestinoSelected(true);
      setDestinoSuggestions([]);
      setPrecioInput(editingReserva.precioEstimado ? String(editingReserva.precioEstimado) : '');
      setCotizacionInfo(null);
      setObservaciones(stripReservaPrefix(editingReserva.observaciones));
      setFechaInicio(toArgentinaYMD(editingReserva.fechaInicio));
      setHoraInicio(editingReserva.horaInicio || getDefaultReservaTime());
      setRouteDirty(false);
    } else {
      resetForm();
      setModo(initialMode);
      setFechaInicio(getTodayLocalYMD());
      setHoraInicio(getDefaultReservaTime());
      setRouteDirty(true);
    }
  }, [isOpen, initialMode, editingReserva]);

  // Autocompletado de Origen
  useEffect(() => {
    if (!isOpen || origenSelected || !origen || origen.trim().length < 3) {
      setOrigenSuggestions([]);
      setSearchingOrigen(false);
      return;
    }
    setSearchingOrigen(true);
    const timer = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.geocode(origen.trim());
        if (res.success && Array.isArray(res.data)) {
          setOrigenSuggestions(res.data);
        } else {
          setOrigenSuggestions([]);
        }
      } catch {
        setOrigenSuggestions([]);
      } finally {
        setSearchingOrigen(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [origen, origenSelected, isOpen]);

  // Autocompletado de Destino
  useEffect(() => {
    if (!isOpen || destinoSelected || !destino || destino.trim().length < 3) {
      setDestinoSuggestions([]);
      setSearchingDestino(false);
      return;
    }
    setSearchingDestino(true);
    const timer = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.geocode(destino.trim());
        if (res.success && Array.isArray(res.data)) {
          setDestinoSuggestions(res.data);
        } else {
          setDestinoSuggestions([]);
        }
      } catch {
        setDestinoSuggestions([]);
      } finally {
        setSearchingDestino(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [destino, destinoSelected, isOpen]);

  const handleUsarUbicacionActual = () => {
    const aplicarCoords = (lat: number, lon: number) => {
      setOrigen(`Ubicación GPS actual (${lat.toFixed(5)}, ${lon.toFixed(5)})`);
      setOrigenCoords({ lat, lon });
      setOrigenSelected(true);
      setOrigenSuggestions([]);
      setRouteDirty(true);
      toast.success('Ubicación GPS cargada como origen');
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
      setCapturingGps(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setCapturingGps(false);
          aplicarCoords(pos.coords.latitude, pos.coords.longitude);
        },
        () => {
          setCapturingGps(false);
          toast.error('No se pudo obtener la ubicación GPS actual');
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    } else {
      toast.error('GPS no disponible en este dispositivo');
    }
  };

  const handleCotizarTarifa = async (
    origText = origen,
    destText = destino,
    origC = origenCoords,
    destC = destinoCoords,
    silencioso = false,
    retornoFlag = conRetorno
  ) => {
    if (!origText.trim() || !destText.trim()) {
      if (!silencioso) toast.error('Ingresá origen y destino para calcular la tarifa');
      return;
    }
    setCotizando(true);
    try {
      const res = await choferExtraService.calcularPrecioPedidoPropio({
        origen: origText.trim(),
        destino: destText.trim(),
        latitudOrigen: origC?.lat,
        longitudOrigen: origC?.lon,
        latitudDestino: destC?.lat,
        longitudDestino: destC?.lon,
        conRetorno: retornoFlag,
      });
      if (res.success && res.data) {
        setPrecioInput(String(Math.round(res.data.precioEstimado || 0)));
        setCotizacionInfo({
          distancia: res.data.distanciaViaje ?? res.data.distancia,
          tiempoEstimado: res.data.tiempoEstimado,
        });
      } else if (!silencioso) {
        toast.error(res.message || 'No se pudo calcular la tarifa automática');
      }
    } catch {
      if (!silencioso) toast.error('Error al calcular tarifa');
    } finally {
      setCotizando(false);
    }
  };

  // Auto-cotizar cuando ambos puntos tienen coordenadas o direcciones válidas
  useEffect(() => {
    if (!isOpen || !routeDirty) return;
    const oTrim = origen.trim();
    const dTrim = destino.trim();
    const tieneCoords = Boolean(origenCoords && destinoCoords);
    const ambosSel = origenSelected && destinoSelected;
    const ambosEscritos = oTrim.length >= 5 && dTrim.length >= 5;
    if (oTrim.length < 3 || dTrim.length < 3 || (!tieneCoords && !ambosSel && !ambosEscritos)) {
      return;
    }
    const timer = setTimeout(() => {
      handleCotizarTarifa(origen, destino, origenCoords, destinoCoords, !tieneCoords && !ambosSel, conRetorno);
    }, tieneCoords || ambosSel ? 250 : 650);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origen, destino, origenSelected, destinoSelected, origenCoords?.lat, origenCoords?.lon, destinoCoords?.lat, destinoCoords?.lon, conRetorno, isOpen]);

  const resetForm = () => {
    setClienteNombre('');
    setClienteTelefono('');
    setOrigen('');
    setOrigenCoords(null);
    setOrigenSelected(false);
    setOrigenSuggestions([]);
    setDestino('');
    setDestinoCoords(null);
    setDestinoSelected(false);
    setDestinoSuggestions([]);
    setPrecioInput('');
    setCotizacionInfo(null);
    setMetodoPago('EFECTIVO');
    setYaAbordo(false);
    setDeLaCentral(false);
    setConRetorno(false);
    setObservaciones('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!origen.trim()) {
      toast.error('Ingresá el lugar de origen');
      return;
    }
    if (deLaCentral && !clienteNombre.trim()) {
      toast.error('Ingresá el nombre del pasajero que te pasó la central');
      return;
    }
    const nombrePorDefecto = deLaCentral ? 'Pasajero de la central' : 'Pasajero propio';

    if (modo === 'INMEDIATO') {
      if (viajeActual) {
        toast.error('Ya tenés un viaje activo en curso');
        return;
      }
      setSubmitting(true);
      try {
        const precioNum = precioInput.trim() ? parseFloat(precioInput) : undefined;
        const res = await choferExtraService.crearPedidoPropio({
          origen: origen.trim(),
          destino: destino.trim() || undefined,
          origenDetallado: origenCoords
            ? JSON.stringify({ lat: origenCoords.lat, lng: origenCoords.lon })
            : undefined,
          destinoDetallado: destinoCoords
            ? JSON.stringify({ lat: destinoCoords.lat, lng: destinoCoords.lon })
            : undefined,
          clienteNombre: clienteNombre.trim() || nombrePorDefecto,
          clienteTelefono: clienteTelefono.trim() || undefined,
          metodoPago,
          precio: precioNum && !isNaN(precioNum) && precioNum > 0 ? precioNum : undefined,
          observaciones: observaciones.trim() || undefined,
          yaAbordo,
          deLaCentral,
          conRetorno,
        });

        if (res.success && res.data) {
          if (!isActive) {
            setIsActiveState(true);
          }
          acceptedAtRef.current = Date.now();
          previousViajeIdRef.current = res.data.id;
          viajeActualRef.current = res.data;
          tripDistanceRef.current = { con: 0, sin: 0 };
          setViajeActualState(res.data);
          if (lastCoordsRef.current) {
            emitirUbicacionGps(lastCoordsRef.current[0], lastCoordsRef.current[1], 'en_viaje');
          }
          toast.success(
            deLaCentral
              ? yaAbordo
                ? '¡Viaje de la central iniciado con pasajero a bordo!'
                : '¡Viaje de la central creado! Dirigite al origen.'
              : yaAbordo
              ? '¡Pedido propio iniciado con pasajero a bordo!'
              : '¡Pedido propio creado! Dirigite al origen.'
          );
          resetForm();
          onClose();
          await sincronizarEstado(true);
        } else {
          toast.error(res.message || 'No se pudo cargar el pedido propio');
        }
      } finally {
        setSubmitting(false);
      }
    } else {
      // MODO RESERVA PROPIA
      if (!destino.trim()) {
        toast.error('Ingresá el destino para la reserva propia');
        return;
      }
      if (!fechaInicio || !horaInicio) {
        toast.error('Seleccioná fecha y hora para la reserva');
        return;
      }
      setSubmitting(true);
      try {
        const precioNum = precioInput.trim() ? parseFloat(precioInput) : undefined;
        const payload = {
          origen: origen.trim(),
          destino: destino.trim(),
          fechaInicio,
          horaInicio,
          clienteNombre: clienteNombre.trim() || nombrePorDefecto,
          clienteTelefono: clienteTelefono.trim() || undefined,
          observaciones: observaciones.trim() || undefined,
          deLaCentral,
          conRetorno,
          origenDetallado: origenCoords
            ? JSON.stringify({ lat: origenCoords.lat, lng: origenCoords.lon })
            : undefined,
          destinoDetallado: destinoCoords
            ? JSON.stringify({ lat: destinoCoords.lat, lng: destinoCoords.lon })
            : undefined,
          precioEstimado:
            precioNum && !isNaN(precioNum) && precioNum > 0
              ? precioNum
              : editingReserva
              ? null
              : undefined,
        };

        const res = editingReserva
          ? await choferExtraService.actualizarReservaPropia(editingReserva.id, payload)
          : await choferExtraService.crearReservaPropia(payload);

        if (res.success) {
          toast.success(
            editingReserva
              ? '✏️ Reserva propia actualizada correctamente'
              : `📅 Reserva propia agendada para el ${fechaInicio} a las ${horaInicio} hs`
          );
          resetForm();
          onClose();
          await sincronizarEstado();
        } else {
          toast.error(
            res.message ||
              (editingReserva ? 'No se pudo actualizar la reserva' : 'No se pudo agendar la reserva')
          );
        }
      } finally {
        setSubmitting(false);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-start sm:items-center justify-center p-2 sm:p-4 animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-5 pb-10 sm:p-6 border border-gray-100 dark:border-slate-800 shadow-2xl space-y-4 max-h-[calc(100dvh-1rem)] sm:max-h-[92dvh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Car className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-gray-900 dark:text-white">
                {editingReserva ? 'Editar Reserva Propia' : 'Cargar Pedido Propio'}
              </h3>
              <p className="text-xs text-gray-400 dark:text-slate-400">
                {editingReserva
                  ? 'Modificá fecha, hora, recorrido o datos del pasajero'
                  : 'Viaje inmediato o reserva programada'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs: Para el momento vs Reserva propia (oculto en modo edición) */}
        {!editingReserva && (
          <div className="grid grid-cols-2 gap-1.5 bg-gray-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setModo('INMEDIATO')}
              className={`py-2.5 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                modo === 'INMEDIATO'
                  ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                  : 'text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Car className="w-3.5 h-3.5" />
              <span>Para el momento</span>
            </button>
            <button
              type="button"
              onClick={() => setModo('RESERVA')}
              className={`py-2.5 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                modo === 'RESERVA'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Reserva propia</span>
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {/* Fecha y Hora solo en modo Reserva */}
          {modo === 'RESERVA' && (
            <div className="grid grid-cols-2 gap-2.5 p-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50">
              <div>
                <label className="text-[11px] font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1 mb-1">
                  <Calendar className="w-3.5 h-3.5" />
                  Fecha *
                </label>
                <input
                  type="date"
                  required
                  value={fechaInicio}
                  onChange={(e) => setFechaInicio(e.target.value)}
                  className="w-full p-2 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1 mb-1">
                  <Clock className="w-3.5 h-3.5" />
                  Hora *
                </label>
                <input
                  type="time"
                  required
                  value={horaInicio}
                  onChange={(e) => setHoraInicio(e.target.value)}
                  className="w-full p-2 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-gray-900 dark:text-white"
                />
              </div>
            </div>
          )}

          {/* Viaje pasado por la central (ej. corte de luz): es de la remisería, no un pedido propio */}
          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 cursor-pointer">
            <input
              type="checkbox"
              checked={deLaCentral}
              onChange={(e) => setDeLaCentral(e.target.checked)}
              className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500"
            />
            <div>
              <p className="font-bold text-amber-900 dark:text-amber-200">Viaje de la central</p>
              <p className="text-[10px] text-amber-700 dark:text-amber-400">
                {deLaCentral
                  ? 'Te lo pasó el coordinador por teléfono: queda como viaje de la remisería.'
                  : 'Marcalo si el coordinador te pasó el viaje por teléfono (ej. corte de luz).'}
              </p>
            </div>
          </label>

          {/* Pasajero y Teléfono */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1 mb-1">
                <User className="w-3 h-3 text-gray-400" />
                {deLaCentral ? 'Pasajero *' : 'Pasajero (opcional)'}
              </label>
              <input
                type="text"
                value={clienteNombre}
                onChange={(e) => setClienteNombre(e.target.value)}
                required={deLaCentral}
                placeholder={deLaCentral ? 'Nombre y apellido' : 'Pasajero propio'}
                className="w-full p-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1 mb-1">
                <Phone className="w-3 h-3 text-gray-400" />
                Teléfono (opcional)
              </label>
              <input
                type="tel"
                value={clienteTelefono}
                onChange={(e) => setClienteTelefono(e.target.value)}
                placeholder="Ej: 2346..."
                className="w-full p-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
              />
            </div>
          </div>

          {/* Origen con GPS y Autocompletado */}
          <div ref={origenFieldRef} className="relative scroll-mt-3">
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                Origen *
              </label>
              <button
                type="button"
                onClick={handleUsarUbicacionActual}
                disabled={capturingGps}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                <Crosshair className="w-3 h-3" />
                {capturingGps ? 'Obteniendo GPS...' : 'Mi ubicación actual'}
              </button>
            </div>
            <div className="relative">
              <input
                type="text"
                required
                value={origen}
                onFocus={() => scrollFieldIntoView(origenFieldRef.current)}
                onChange={(e) => {
                  setOrigen(e.target.value);
                  setOrigenSelected(false);
                  setOrigenCoords(null);
                  setRouteDirty(true);
                }}
                placeholder="Ej: Av. Mitre 250"
                className="w-full p-2.5 pr-8 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
              />
              {searchingOrigen && (
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
              )}
              {origenCoords && (
                <Check className="w-4 h-4 text-emerald-500 absolute right-2.5 top-1/2 -translate-y-1/2" />
              )}
            </div>
            {origenSuggestions.length > 0 && (
              <div className="mt-1.5 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 rounded-xl shadow-lg max-h-44 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-800">
                {origenSuggestions.map((sug, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setOrigen(sug.display_name);
                      setOrigenCoords({ lat: parseFloat(sug.lat), lon: parseFloat(sug.lon) });
                      setOrigenSelected(true);
                      setOrigenSuggestions([]);
                    }}
                    className="w-full text-left p-2.5 text-xs hover:bg-emerald-50/50 dark:hover:bg-slate-800 truncate"
                  >
                    {sug.display_name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Destino con Autocompletado */}
          <div ref={destinoFieldRef} className="relative scroll-mt-3">
            <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1 mb-1">
              <Navigation className="w-3.5 h-3.5 text-rose-500" />
              {modo === 'INMEDIATO'
                ? 'Destino (opcional — si va vacío corre taxímetro)'
                : 'Destino *'}
            </label>
            <div className="relative">
              <input
                type="text"
                required={modo === 'RESERVA'}
                value={destino}
                onFocus={() => scrollFieldIntoView(destinoFieldRef.current)}
                onChange={(e) => {
                  setDestino(e.target.value);
                  setDestinoSelected(false);
                  setDestinoCoords(null);
                  setRouteDirty(true);
                }}
                placeholder="Ej: Estación de tren"
                className="w-full p-2.5 pr-8 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
              />
              {searchingDestino && (
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
              )}
              {destinoCoords && (
                <Check className="w-4 h-4 text-emerald-500 absolute right-2.5 top-1/2 -translate-y-1/2" />
              )}
            </div>
            {destinoSuggestions.length > 0 && (
              <div className="mt-1.5 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/60 rounded-xl shadow-lg max-h-44 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-800">
                {destinoSuggestions.map((sug, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setDestino(sug.display_name);
                      setDestinoCoords({ lat: parseFloat(sug.lat), lon: parseFloat(sug.lon) });
                      setDestinoSelected(true);
                      setDestinoSuggestions([]);
                    }}
                    className="w-full text-left p-2.5 text-xs hover:bg-rose-50/50 dark:hover:bg-slate-800 truncate"
                  >
                    {sug.display_name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Con retorno (Ida y vuelta) */}
          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/50 cursor-pointer">
            <input
              type="checkbox"
              checked={conRetorno}
              onChange={(e) => {
                setConRetorno(e.target.checked);
                setRouteDirty(true);
              }}
              className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500"
            />
            <div>
              <p className="font-bold text-sky-900 dark:text-sky-200">Con retorno (Ida y vuelta)</p>
              <p className="text-[10px] text-sky-700 dark:text-sky-400">
                Calcula el recorrido completo de ida hasta el destino y regreso al origen.
              </p>
            </div>
          </label>

          {/* Precio + Cotización automática */}
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1">
                <DollarSign className="w-3.5 h-3.5 text-emerald-500" />
                {modo === 'RESERVA' ? 'Precio estimado ($ opcional)' : 'Tarifa ($ ARS, opcional)'}
              </label>
              <button
                type="button"
                disabled={cotizando || !origen.trim() || !destino.trim()}
                onClick={() => handleCotizarTarifa()}
                className="px-2.5 py-1 rounded-lg bg-primary-600 hover:bg-primary-700 disabled:opacity-40 text-white text-[10px] font-bold cursor-pointer"
              >
                {cotizando ? 'Calculando...' : 'Calcular tarifa'}
              </button>
            </div>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-gray-400">
                $
              </span>
              <input
                type="number"
                min="0"
                step="any"
                value={precioInput}
                onChange={(e) => setPrecioInput(e.target.value)}
                placeholder="Automático / Taxímetro"
                className="w-full pl-7 pr-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-bold text-gray-900 dark:text-white"
              />
            </div>
            {cotizacionInfo?.distancia !== undefined && (
              <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                Distancia estimada: ~{Number(cotizacionInfo.distancia).toFixed(1)} km
                {cotizacionInfo.tiempoEstimado
                  ? ` • ~${cotizacionInfo.tiempoEstimado} min`
                  : ''}
              </p>
            )}
          </div>

          {/* Método de pago y yaAbordo (solo Inmediato) */}
          {modo === 'INMEDIATO' && (
            <>
              <div>
                <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 block mb-1">
                  Método de pago
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMetodoPago('EFECTIVO')}
                    className={`py-2 px-3 rounded-xl border font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                      metodoPago === 'EFECTIVO'
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300'
                    }`}
                  >
                    <Banknote className="w-4 h-4" />
                    Efectivo
                  </button>
                  <button
                    type="button"
                    onClick={() => setMetodoPago('TRANSFERENCIA')}
                    className={`py-2 px-3 rounded-xl border font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                      metodoPago === 'TRANSFERENCIA'
                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                        : 'border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300'
                    }`}
                  >
                    <CreditCard className="w-4 h-4" />
                    Transferencia
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={yaAbordo}
                  onChange={(e) => setYaAbordo(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
                <div>
                  <p className="font-bold text-emerald-900 dark:text-emerald-200">
                    Pasajero ya está a bordo
                  </p>
                  <p className="text-[10px] text-emerald-700 dark:text-emerald-400">
                    {yaAbordo
                      ? 'El viaje comienza directamente en curso hacia el destino.'
                      : 'El viaje se crea para ir a buscar al pasajero al origen.'}
                  </p>
                </div>
              </label>
            </>
          )}

          {/* Observaciones */}
          <div>
            <label className="text-[11px] font-bold text-gray-700 dark:text-slate-300 block mb-1">
              Observaciones (opcional)
            </label>
            <input
              type="text"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Ej: Cliente habitual, valija, etc."
              className="w-full p-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
            />
          </div>

          <div className="flex gap-2 pt-2 border-t border-gray-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 font-bold rounded-xl cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || (modo === 'INMEDIATO' && Boolean(viajeActual))}
              className={`flex-2 py-3 px-4 text-white font-black rounded-xl shadow-md disabled:opacity-50 cursor-pointer ${
                modo === 'INMEDIATO'
                  ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
                  : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-600/20'
              }`}
            >
              {submitting
                ? 'Guardando...'
                : modo === 'INMEDIATO'
                ? 'Cargar Pedido Ahora'
                : editingReserva
                ? 'Guardar Cambios'
                : 'Agendar Reserva Propia'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
