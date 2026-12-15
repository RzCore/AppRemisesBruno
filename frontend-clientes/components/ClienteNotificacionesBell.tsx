'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Clock, CheckCircle2, XCircle, DollarSign, ChevronRight, X, Trash2, CheckSquare, Square } from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '@/contexts/AuthContext';
import { clienteService, getSocketUrl } from '@/lib/api';
import type { CotizacionLargaDistanciaCliente } from '@/types';

const STORAGE_PREFIX = 'cliente_notif_vistas_';
const STORAGE_DELETED_PREFIX = 'cliente_notif_borradas_';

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
  const [borradas, setBorradas] = useState<Set<string>>(new Set());
  const [modoSeleccion, setModoSeleccion] = useState(false);
  const [seleccionadas, setSeleccionadas] = useState<Set<string>>(new Set());
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!clienteId || typeof window === 'undefined') return;
    try {
      const rawVistas = localStorage.getItem(`${STORAGE_PREFIX}${clienteId}`);
      if (rawVistas) {
        const parsed = JSON.parse(rawVistas);
        if (Array.isArray(parsed)) setVistas(new Set(parsed));
      }
      const rawBorradas = localStorage.getItem(`${STORAGE_DELETED_PREFIX}${clienteId}`);
      if (rawBorradas) {
        const parsed = JSON.parse(rawBorradas);
        if (Array.isArray(parsed)) setBorradas(new Set(parsed));
      }
    } catch {}
  }, [clienteId]);

  const guardarBorradas = useCallback(
    (next: Set<string>) => {
      setBorradas(next);
      if (!clienteId || typeof window === 'undefined') return;
      try {
        const arr = Array.from(next).slice(-100);
        localStorage.setItem(`${STORAGE_DELETED_PREFIX}${clienteId}`, JSON.stringify(arr));
      } catch {}
    },
    [clienteId]
  );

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

  const cotizacionesVisibles = cotizaciones.filter((c) => !borradas.has(claveEstado(c)));
  const noLeidas = cotizacionesVisibles.filter(
    (c) => (c.estado === 'COTIZADA' || c.estado === 'CANCELADA') && !vistas.has(claveEstado(c))
  );
  const pendientesCount = cotizacionesVisibles.filter((c) => c.estado === 'PENDIENTE_PRECIO').length;

  const handleToggle = () => {
    const nextAbierto = !abierto;
    setAbierto(nextAbierto);
    if (!nextAbierto) {
      setModoSeleccion(false);
      setSeleccionadas(new Set());
    }
    if (nextAbierto) {
      cargarCotizaciones();
      if (noLeidas.length > 0) {
        const nextVistas = new Set(vistas);
        noLeidas.forEach((c) => nextVistas.add(claveEstado(c)));
        guardarVistas(nextVistas);
      }
    }
  };

  const toggleSeleccion = (clave: string) => {
    setSeleccionadas((prev) => {
      const next = new Set(prev);
      if (next.has(clave)) next.delete(clave);
      else next.add(clave);
      return next;
    });
  };

  const borrarUna = (c: CotizacionLargaDistanciaCliente) => {
    const clave = claveEstado(c);
    const next = new Set(borradas);
    next.add(clave);
    guardarBorradas(next);
    setSeleccionadas((prev) => {
      if (!prev.has(clave)) return prev;
      const s = new Set(prev);
      s.delete(clave);
      return s;
    });
  };

  const borrarSeleccionadas = () => {
    if (seleccionadas.size === 0) return;
    const next = new Set(borradas);
    seleccionadas.forEach((clave) => next.add(clave));
    guardarBorradas(next);
    setSeleccionadas(new Set());
    setModoSeleccion(false);
  };

  const seleccionarTodas = () => {
    if (seleccionadas.size === cotizacionesVisibles.length) {
      setSeleccionadas(new Set());
    } else {
      setSeleccionadas(new Set(cotizacionesVisibles.map(claveEstado)));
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
            <div className="px-4 py-3 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-gray-900 dark:text-slate-100">
                  Notificaciones
                </h3>
                <p className="text-[11px] text-gray-500 dark:text-slate-400">
                  Cotizaciones de viajes, envíos y mandados (últimas 24 hs)
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {cotizacionesVisibles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setModoSeleccion((prev) => !prev);
                      setSeleccionadas(new Set());
                    }}
                    className="px-2 py-1 rounded-lg text-[11px] font-bold text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-950/40 transition-colors cursor-pointer"
                  >
                    {modoSeleccion ? 'Cancelar' : 'Seleccionar'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAbierto(false);
                    setModoSeleccion(false);
                    setSeleccionadas(new Set());
                  }}
                  className="p-1 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Cerrar notificaciones"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {modoSeleccion && cotizacionesVisibles.length > 0 && (
              <div className="px-4 py-2 bg-gray-50 dark:bg-slate-800/70 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={seleccionarTodas}
                  className="font-bold text-gray-700 dark:text-slate-200 hover:underline cursor-pointer"
                >
                  {seleccionadas.size === cotizacionesVisibles.length ? 'Deseleccionar todas' : 'Seleccionar todas'}
                </button>
                <button
                  type="button"
                  disabled={seleccionadas.size === 0}
                  onClick={borrarSeleccionadas}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Borrar ({seleccionadas.size})</span>
                </button>
              </div>
            )}

            <div className="max-h-80 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-800">
              {cotizacionesVisibles.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-gray-500 dark:text-slate-400">
                  No tenés cotizaciones ni avisos recientes.
                </div>
              ) : (
                cotizacionesVisibles.map((c) => {
                  const clave = claveEstado(c);
                  const estaSeleccionada = seleccionadas.has(clave);
                  const esCotizada = c.estado === 'COTIZADA';
                  const esPendiente = c.estado === 'PENDIENTE_PRECIO';
                  const esAceptada = c.estado === 'ACEPTADA';
                  const clickeable = modoSeleccion || esCotizada || esPendiente;
                  const etiquetaServicio =
                    c.tipoServicio === 'ENVIO'
                      ? 'Envío'
                      : c.tipoServicio === 'MANDADO'
                      ? 'Mandado'
                      : c.esReserva
                      ? 'Reserva'
                      : 'Viaje';

                  return (
                    <div
                      key={c.id}
                      className={`flex items-start gap-2 px-4 py-3 transition-colors ${
                        estaSeleccionada
                          ? 'bg-primary-50/70 dark:bg-primary-950/30'
                          : clickeable
                          ? 'hover:bg-gray-50 dark:hover:bg-slate-800/70'
                          : 'opacity-80'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!clickeable}
                        onClick={() => (modoSeleccion ? toggleSeleccion(clave) : handleSeleccionar(c))}
                        className={`flex-1 min-w-0 text-left flex items-start gap-3 ${
                          clickeable ? 'cursor-pointer' : 'cursor-default'
                        }`}
                      >
                        {modoSeleccion ? (
                          <div className="pt-1.5 text-primary-600 dark:text-primary-400 shrink-0">
                            {estaSeleccionada ? (
                              <CheckSquare className="w-4 h-4" />
                            ) : (
                              <Square className="w-4 h-4 text-gray-400" />
                            )}
                          </div>
                        ) : (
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
                        )}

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
                          {!modoSeleccion && esCotizada && (
                            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 pt-0.5 flex items-center gap-0.5">
                              <span>Tocar para pedir el auto</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </p>
                          )}
                        </div>
                      </button>

                      {!modoSeleccion && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            borrarUna(c);
                          }}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0 cursor-pointer"
                          title="Borrar notificación"
                          aria-label="Borrar notificación"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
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
