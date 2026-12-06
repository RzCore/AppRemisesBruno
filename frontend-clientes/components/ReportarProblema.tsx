'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Loader2, MessageSquare, X } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { clienteService } from '@/lib/api';

/**
 * Ventana para que el pasajero cuente qué falló.
 * Solo escribe el problema: su nombre, teléfono, último viaje, pantalla y celular los agrega el servidor.
 */
export default function ReportarProblema({ abierto, onCerrar }: { abierto: boolean; onCerrar: () => void }) {
  const [mensaje, setMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  // En una ref: si el padre pasa una función nueva en cada dibujado, no se reinicia la ventana
  const onCerrarRef = useRef(onCerrar);
  onCerrarRef.current = onCerrar;

  useEffect(() => {
    if (!abierto) return;
    setEnviado(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrarRef.current();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [abierto]);

  if (!abierto || typeof document === 'undefined') return null;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mensaje.trim().length < 5) {
      toast.error('Contanos un poco más qué pasó');
      return;
    }
    setEnviando(true);
    const res = await clienteService.reportarProblema(mensaje.trim(), window.location.pathname);
    setEnviando(false);
    if (res.success) {
      setEnviado(true);
      setMensaje('');
    } else {
      toast.error(res.message || 'No pudimos enviar el reporte');
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      onClick={onCerrar}
      role="dialog"
      aria-modal="true"
      aria-label="Reportar un problema"
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white leading-tight">Reportar un problema</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Lo lee el equipo que hace la app</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {enviado ? (
          <div className="p-6 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
            <p className="text-base font-bold text-slate-900 dark:text-white">¡Gracias por avisarnos!</p>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Lo vamos a revisar. Si hace falta, te contactamos al teléfono de tu cuenta.
            </p>
            <button
              type="button"
              onClick={onCerrar}
              className="mt-2 w-full py-3 rounded-2xl bg-primary-600 hover:bg-primary-700 text-white text-sm font-bold"
            >
              Listo
            </button>
          </div>
        ) : (
          <form onSubmit={enviar} className="p-5 space-y-3">
            <label htmlFor="reporte-mensaje" className="block text-sm font-semibold text-slate-700 dark:text-slate-200">
              ¿Qué pasó?
            </label>
            <textarea
              id="reporte-mensaje"
              value={mensaje}
              onChange={(e) => setMensaje(e.target.value.slice(0, 2000))}
              rows={5}
              autoFocus
              placeholder="Ej: puse mi dirección y el mapa me marcó otra calle"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 text-base text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Junto con tu mensaje nos llegan tu nombre, tu teléfono y tu último viaje, para poder ayudarte.
              Si es urgente o estás esperando un remís, llamá a la central.
            </p>
            <button
              type="submit"
              disabled={enviando || mensaje.trim().length < 5}
              className="w-full py-3 rounded-2xl bg-primary-600 hover:bg-primary-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-sm font-bold flex items-center justify-center gap-2"
            >
              {enviando && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{enviando ? 'Enviando…' : 'Enviar reporte'}</span>
            </button>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
