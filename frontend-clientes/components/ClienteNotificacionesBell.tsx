'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Clock, CheckCircle2, XCircle, DollarSign, ChevronRight, X } from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '@/contexts/AuthContext';
import { clienteService, getSocketUrl } from '@/lib/api';
import type { CotizacionLargaDistanciaCliente } from '@/types';

const STORAGE_PREFIX = 'cliente_notif_vistas_';

function claveEstado(c: CotizacionLargaDistanciaCliente): string {
  return `${c.id}:${c.estado}`;
}

function formatearHora(fechaIso?: string | null): string {
  if (!fechaIso) return '';
  try {
    return new Date(fechaIso).toLocaleTimeString('es-AR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

export default function ClienteNotificacionesBell() {
  const { user } = useAuth();
  const router = useRouter();
  const clienteId = user?.cliente?.id;
  const remiseriaId = user?.cliente?.remiseriaId;

  const [abierto, setAbierto] = useState(false);
  const [cotizaciones, setCotizaciones] = useState<CotizacionLargaDistanciaCliente[]>([]);
  const [vistas, setVistas] = useState<Set<string>>(new Set());
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!clienteId || typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${clienteId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setVistas(new Set(parsed));
      }
    } catch {}
  }, [clienteId]);

  const guardarVistas = useCallback(
    (next: Set<string>) => {
      setVistas(next);
      if (!clienteId || typeof window === 'undefined') return;
      try {
        const arr = Array.from(next).slice(-60);
        localStorage.setItem(`${STORAGE_PREFIX}${clienteId}`, JSON.stringify(arr));
      } catch {}
    },
    [clienteId]
  );

  const cargarCotizaciones = useCallback(async () => {
    if (!clienteId) return;
    const res = await clienteService.getMisCotizacionesLargaDistancia();
    if (res.success && Array.isArray(res.data)) {
      setCotizaciones(res.data);
    }
  }, [clienteId]);

  useEffect(() => {
    if (!clienteId) return;
    cargarCotizaciones();

    const onRefresh = () => {
      cargarCotizaciones();
    };
    const onVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        cargarCotizaciones();
      }
    };

    window.addEventListener('cliente-cotizaciones-refresh', onRefresh);
    document.addEventListener('visibilitychange', onVisibility);
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        cargarCotizaciones();
      }
    }, 20000);

    return () => {
      window.removeEventListener('cliente-cotizaciones-refresh', onRefresh);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(interval);
    };
  }, [clienteId, cargarCotizaciones]);

  useEffect(() => {
    if (!clienteId) return;
    const socket = io(getSocketUrl(), {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      if (remiseriaId) {
        socket.emit('join_room', { remiseriaId });
      }
    });

    socket.on('cotizacion_larga_distancia_respondida', (data: any) => {
      if (!data) return;
      if (data.clienteId && data.clienteId !== clienteId) return;
      cargarCotizaciones();
    });

    return () => {
      socketRef.current = null;
      socket.disconnect();
    };
  }, [clienteId, remiseriaId, cargarCotizaciones]);

  if (!clienteId) return null;

  const noLeidas = cotizaciones.filter(
    (c) => (c.estado === 'COTIZADA' || c.estado === 'CANCELADA') && !vistas.has(claveEstado(c))
  );
  const pendientesCount = cotizaciones.filter((c) => c.estado === 'PENDIENTE_PRECIO').length;

  const handleToggle = () => {
    const nextAbierto = !abierto;
    setAbierto(nextAbierto);
    if (nextAbierto) {
      cargarCotizaciones();
      if (noLeidas.length > 0) {
        const nextVistas = new Set(vistas);
        noLeidas.forEach((c) => nextVistas.add(claveEstado(c)));
        guardarVistas(nextVistas);
      }
    }
  };

  const handleSeleccionar = (c: CotizacionLargaDistanciaCliente) => {
    const nextVistas = new Set(vistas);
    nextVistas.add(claveEstado(c));
    guardarVistas(nextVistas);
    setAbierto(false);

    if (c.estado === 'COTIZADA' || c.estado === 'PENDIENTE_PRECIO') {
      const base = c.esReserva ? '/cliente/reserva' : '/cliente/app';
      router.push(`${base}?cotizacionId=${encodeURIComponent(c.id)}`);
      window.dispatchEvent(
        new CustomEvent('cliente-abrir-cotizacion', { detail: { cotizacionId: c.id } })
      );
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleToggle}
        className="relative flex items-center justify-center w-9 h-9 rounded-full bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-200 hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
        title="Notificaciones y cotizaciones"
        aria-label="Notificaciones y cotizaciones"
      >
        <Bell className="w-4 h-4" />
        {noLeidas.length > 0 ? (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold flex items-center justify-center shadow-sm">
            {noLeidas.length}
          </span>
        ) : pendientesCount > 0 ? (
          <span className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900" />
        ) : null}
      </button>

      {abierto && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setAbierto(false)}
            aria-hidden="true"
          />
          <div className="fixed left-3 right-3 top-[max(3.75rem,calc(env(safe-area-inset-top)+3.25rem))] sm:absolute sm:left-auto sm:right-0 sm:top-11 sm:w-88 z-50 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-700 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-gray-900 dark:text-slate-100">
                  Notificaciones
                </h3>
                <p className="text-[11px] text-gray-500 dark:text-slate-400">
                  Cotizaciones de viajes, envíos y mandados (últimas 24 hs)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAbierto(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-slate-200"
                aria-label="Cerrar notificaciones"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-800">
              {cotizaciones.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-gray-500 dark:text-slate-400">
                  No tenés cotizaciones ni avisos recientes.
                </div>
              ) : (
                cotizaciones.map((c) => {
                  const esCotizada = c.estado === 'COTIZADA';
                  const esPendiente = c.estado === 'PENDIENTE_PRECIO';
                  const esAceptada = c.estado === 'ACEPTADA';
                  const esCancelada = c.estado === 'CANCELADA';
                  const clickeable = esCotizada || esPendiente;
                  const etiquetaServicio =
                    c.tipoServicio === 'ENVIO'
                      ? 'Envío'
                      : c.tipoServicio === 'MANDADO'
                      ? 'Mandado'
                      : c.esReserva
                      ? 'Reserva'
                      : 'Viaje';

                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={!clickeable}
                      onClick={() => handleSeleccionar(c)}
                      className={`w-full text-left px-4 py-3 transition-colors flex items-start gap-3 ${
                        clickeable
                          ? 'hover:bg-gray-50 dark:hover:bg-slate-800/70 cursor-pointer'
                          : 'opacity-75 cursor-default'
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                          esCotizada
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : esPendiente
                            ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                            : esAceptada
                            ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                            : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {esCotizada ? (
                          <DollarSign className="w-4 h-4" />
                        ) : esPendiente ? (
                          <Clock className="w-4 h-4" />
                        ) : esAceptada ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : (
                          <XCircle className="w-4 h-4" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-gray-900 dark:text-slate-100 truncate">
                            {esCotizada && typeof c.precioAsignado === 'number'
                              ? `${etiquetaServicio} cotizado: $${Number(c.precioAsignado).toLocaleString('es-AR')}`
                              : esPendiente
                              ? `${etiquetaServicio} en cotización…`
                              : esAceptada
                              ? `${etiquetaServicio} confirmado`
                              : `${etiquetaServicio} cancelado`}
                          </span>
                          <span className="text-[10px] text-gray-400 shrink-0">
                            {formatearHora(c.cotizadaEn || c.createdAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-600 dark:text-slate-300 truncate">
                          {c.origen} ➔ {c.destino}
                        </p>
                        {c.notasCoordinador && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300 line-clamp-2">
                            {c.notasCoordinador}
                          </p>
                        )}
                        {esCotizada && (
                          <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 pt-0.5 flex items-center gap-0.5">
                            <span>Tocar para pedir el auto</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
