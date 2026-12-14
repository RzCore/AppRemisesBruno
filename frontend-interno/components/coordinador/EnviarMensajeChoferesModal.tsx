'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, MessageSquare, Search, Send, Users, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { coordinadorDashboardService } from '@/lib/api';

interface ChoferItem {
  id: string;
  nombre: string;
  apellido: string;
  numeroChofer?: string | number | null;
  isOnline?: boolean;
  estado?: string;
}

export interface RespuestaChoferItem {
  id: string;
  choferId: string;
  numeroChofer?: string;
  choferNombre: string;
  respuesta: string;
  fecha: string;
}

interface EnviarMensajeChoferesModalProps {
  isOpen: boolean;
  onClose: () => void;
  choferes: ChoferItem[];
  respuestasRecientes?: RespuestaChoferItem[];
}

const MENSAJES_RAPIDOS = [
  'Por favor conectarse a la app',
  'Mucha demanda en zona centro',
  'Pasar por base cuando finalices',
  'Revisar la app: tenés un viaje pendiente',
];

export default function EnviarMensajeChoferesModal({
  isOpen,
  onClose,
  choferes,
  respuestasRecientes = [],
}: EnviarMensajeChoferesModalProps) {
  const [modo, setModo] = useState<'todos' | 'seleccion'>('todos');
  const [seleccionados, setSeleccionados] = useState<string[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);

  const choferesActivos = useMemo(() => {
    return (choferes || [])
      .filter((c) => !c.estado || c.estado === 'ACTIVO')
      .sort((a, b) => {
        if (Boolean(b.isOnline) !== Boolean(a.isOnline)) return b.isOnline ? 1 : -1;
        return Number(a.numeroChofer || 9999) - Number(b.numeroChofer || 9999);
      });
  }, [choferes]);

  const choferesFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return choferesActivos;
    return choferesActivos.filter((c) => {
      const nombre = `${c.nombre || ''} ${c.apellido || ''}`.toLowerCase();
      const movil = String(c.numeroChofer || '').toLowerCase();
      return nombre.includes(q) || movil.includes(q);
    });
  }, [choferesActivos, busqueda]);

  useEffect(() => {
    if (!isOpen) return;
    setBusqueda('');
    setMensaje('');
    setModo('todos');
    setSeleccionados([]);
  }, [isOpen]);

  if (!isOpen) return null;

  const toggleChofer = (id: string) => {
    setSeleccionados((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const seleccionarOnline = () => {
    setSeleccionados(choferesActivos.filter((c) => c.isOnline).map((c) => c.id));
  };

  const handleEnviar = async (e: React.FormEvent) => {
    e.preventDefault();
    const texto = mensaje.trim();
    if (!texto) {
      toast.error('Escribí un mensaje para enviar');
      return;
    }
    if (modo === 'seleccion' && seleccionados.length === 0) {
      toast.error('Elegí al menos un chofer destinatario');
      return;
    }

    setEnviando(true);
    try {
      const res = await coordinadorDashboardService.enviarMensajeChoferes({
        mensaje: texto,
        todos: modo === 'todos',
        choferIds: modo === 'seleccion' ? seleccionados : undefined,
      });

      if (res.success) {
        toast.success(res.message || 'Mensaje enviado a los choferes');
        onClose();
      } else {
        toast.error(res.message || 'No se pudo enviar el mensaje');
      }
    } catch {
      toast.error('Error de conexión al enviar el mensaje');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Enviar mensaje a choferes"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-700 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-200 dark:border-slate-800 flex items-center justify-between bg-sky-50/70 dark:bg-sky-950/30">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900 dark:text-white">
                Enviar mensaje a choferes
              </h3>
              <p className="text-xs text-gray-500 dark:text-slate-400">
                Llega al instante en la app del chofer (alerta + notificación)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-200/70 dark:hover:bg-slate-800"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleEnviar} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {respuestasRecientes.length > 0 && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 space-y-2">
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                Respuestas recientes de choferes
              </p>
              <div className="max-h-28 overflow-y-auto space-y-1.5">
                {respuestasRecientes.slice(0, 6).map((r) => (
                  <div
                    key={r.id}
                    className="flex items-start justify-between gap-2 bg-white dark:bg-slate-900 rounded-lg px-2.5 py-1.5 border border-emerald-100 dark:border-emerald-900/50"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold text-gray-800 dark:text-slate-100 truncate">
                        {r.numeroChofer ? `#${r.numeroChofer} · ` : ''}
                        {r.choferNombre}{' '}
                        <span className="font-normal text-gray-400">
                          {new Date(r.fecha).toLocaleTimeString('es-AR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </p>
                      <p className="text-xs text-gray-700 dark:text-slate-200 break-words">
                        {r.respuesta}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setModo('seleccion');
                        setSeleccionados([r.choferId]);
                      }}
                      className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline shrink-0 pt-0.5"
                    >
                      Responder
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* Selector Todos vs Elegir choferes */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-gray-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setModo('todos')}
              className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                modo === 'todos'
                  ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 shadow-xs'
                  : 'text-gray-600 dark:text-slate-400 hover:text-gray-900'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Todos ({choferesActivos.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setModo('seleccion')}
              className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                modo === 'seleccion'
                  ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 shadow-xs'
                  : 'text-gray-600 dark:text-slate-400 hover:text-gray-900'
              }`}
            >
              <Check className="w-4 h-4" />
              <span>
                Elegir choferes{seleccionados.length > 0 ? ` (${seleccionados.length})` : ''}
              </span>
            </button>
          </div>

          {/* Lista de choferes cuando modo === 'seleccion' */}
          {modo === 'seleccion' && (
            <div className="space-y-2 border border-gray-200 dark:border-slate-700 rounded-xl p-3 bg-gray-50/70 dark:bg-slate-800/40">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    placeholder="Buscar por nombre o N° móvil..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={seleccionarOnline}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold hover:bg-emerald-200 shrink-0"
                >
                  En línea
                </button>
                <button
                  type="button"
                  onClick={() => setSeleccionados([])}
                  className="px-2.5 py-1.5 rounded-lg bg-gray-200 dark:bg-slate-700 text-gray-700 dark:text-slate-200 text-[11px] font-bold hover:bg-gray-300 shrink-0"
                >
                  Limpiar
                </button>
              </div>

              <div className="max-h-44 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-lg border border-gray-100 dark:border-slate-800">
                {choferesFiltrados.length === 0 ? (
                  <p className="text-xs text-gray-500 dark:text-slate-400 text-center py-4">
                    No se encontraron choferes
                  </p>
                ) : (
                  choferesFiltrados.map((c) => {
                    const checked = seleccionados.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-800/70"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleChofer(c.id)}
                          className="rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                        />
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            c.isOnline ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-slate-600'
                          }`}
                          title={c.isOnline ? 'En línea' : 'Desconectado'}
                        />
                        <span className="text-xs font-semibold text-gray-800 dark:text-slate-100 flex-1 truncate">
                          {c.numeroChofer ? `#${c.numeroChofer} · ` : ''}
                          {c.nombre} {c.apellido}
                        </span>
                        <span className="text-[11px] text-gray-400">
                          {c.isOnline ? 'Online' : 'Offline'}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Mensaje y accesos rápidos */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-gray-700 dark:text-slate-300">
                Mensaje
              </label>
              <span className="text-[11px] text-gray-400">{mensaje.length}/500</span>
            </div>
            <textarea
              rows={3}
              maxLength={500}
              value={mensaje}
              onChange={(e) => setMensaje(e.target.value)}
              placeholder="Escribí el aviso para los choferes..."
              className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500 resize-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {MENSAJES_RAPIDOS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setMensaje(preset)}
                  className="px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-[11px] font-medium text-gray-600 dark:text-slate-300 border border-gray-200 dark:border-slate-700"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={enviando || !mensaje.trim()}
              className="flex-1 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm"
            >
              {enviando ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Enviando...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>
                    {modo === 'todos'
                      ? 'Enviar a todos'
                      : `Enviar (${seleccionados.length})`}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
