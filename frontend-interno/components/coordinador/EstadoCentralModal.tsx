'use client';

import { CheckCircle2, CloudRain, MessageSquare, Power, Send, X } from 'lucide-react';

interface EstadoCentralModalProps {
  open: boolean;
  onClose: () => void;
  agenciaAbierta: boolean;
  isGuardandoEstadoCentral: boolean;
  mensajeCierre: string;
  setMensajeCierre: (msg: string) => void;
  cierreAutomaticoFiestas: boolean;
  setCierreAutomaticoFiestas: (val: boolean) => void;
  onCambiarEstadoCentral: (abierta: boolean, mensaje?: string) => void;
  onGuardarConfigCentral: () => void;
}

export default function EstadoCentralModal({
  open,
  onClose,
  agenciaAbierta,
  isGuardandoEstadoCentral,
  mensajeCierre,
  setMensajeCierre,
  cierreAutomaticoFiestas,
  setCierreAutomaticoFiestas,
  onCambiarEstadoCentral,
  onGuardarConfigCentral,
}: EstadoCentralModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div
          className={`p-5 text-white flex items-center justify-between ${
            agenciaAbierta
              ? 'bg-gradient-to-r from-emerald-600 to-teal-700'
              : 'bg-gradient-to-r from-rose-600 to-red-800'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-white/15 rounded-2xl">
              {agenciaAbierta ? <CheckCircle2 className="h-6 w-6" /> : <CloudRain className="h-6 w-6" />}
            </div>
            <div>
              <h3 className="text-lg font-black">Estado de Atención de la Central</h3>
              <p className="text-xs text-white/85">
                {agenciaAbierta
                  ? 'Actualmente ABIERTA • Recibiendo viajes en App y Bot de WhatsApp'
                  : 'Actualmente EN PAUSA / CERRADA • Nuevos pedidos detenidos'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {/* Selector principal Abierta / Cerrada */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={isGuardandoEstadoCentral || agenciaAbierta}
              onClick={() => onCambiarEstadoCentral(true)}
              className={`py-3 px-4 rounded-2xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                agenciaAbierta
                  ? 'bg-emerald-600 text-white border-emerald-700 shadow-md'
                  : 'bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border-slate-200'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Central Abierta</span>
            </button>

            <button
              type="button"
              disabled={isGuardandoEstadoCentral || !agenciaAbierta}
              onClick={() => onCambiarEstadoCentral(false)}
              className={`py-3 px-4 rounded-2xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                !agenciaAbierta
                  ? 'bg-rose-600 text-white border-rose-700 shadow-md'
                  : 'bg-slate-50 hover:bg-rose-50 text-slate-700 hover:text-rose-800 border-slate-200'
              }`}
            >
              <Power className="w-4 h-4" />
              <span>Pausar / Cerrar Central</span>
            </button>
          </div>

          {/* Acción rápida de 1 clic para emergencia climática en madrugada */}
          {agenciaAbierta && (
            <div className="p-3.5 rounded-2xl bg-sky-50 border border-sky-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CloudRain className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-extrabold text-sky-950">
                    ⛈️ ¿Tormenta fuerte o calles anegadas?
                  </p>
                  <p className="text-[11px] text-sky-800 leading-snug">
                    Pausá la recepción automática en 1 clic con el aviso climático listo para WhatsApp y la App.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isGuardandoEstadoCentral}
                onClick={() => {
                  const msgTormenta =
                    '⛈️ Por tormenta fuerte y calles temporalmente intransitables, el servicio se encuentra momentáneamente pausado por seguridad. Retomaremos apenas mejoren las condiciones.';
                  onCambiarEstadoCentral(false, msgTormenta);
                }}
                className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs shrink-0 shadow-sm transition-all cursor-pointer disabled:opacity-60"
              >
                Pausar por Tormenta
              </button>
            </div>
          )}

          {/* Editor de mensaje de aviso */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-blue-600" />
                <span>Mensaje para los pasajeros (Bot de WhatsApp y App):</span>
              </label>
            </div>

            <textarea
              rows={3}
              value={mensajeCierre}
              onChange={(e) => setMensajeCierre(e.target.value)}
              placeholder="Ej: Por tormenta fuerte y calles anegadas, el servicio se encuentra temporalmente pausado..."
              className="w-full text-xs p-3 rounded-xl border border-slate-300 bg-white font-medium text-slate-800 placeholder-slate-400 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 leading-relaxed"
            />

            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] font-bold text-slate-500 block">
                Plantillas rápidas para cargar en el mensaje:
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setMensajeCierre(
                      '⛈️ Por tormenta fuerte y calles temporalmente intransitables, el servicio se encuentra momentáneamente pausado por seguridad. Retomaremos apenas mejoren las condiciones.'
                    )
                  }
                  className="px-2.5 py-1 text-[11px] font-semibold bg-sky-50 hover:bg-sky-100 text-sky-800 rounded-lg border border-sky-200 transition-colors cursor-pointer"
                >
                  ⛈️ Tormenta / Calles Intransitables
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMensajeCierre(
                      '🌧️ Por razones climáticas adversas y anegamiento de calles, el servicio se encuentra momentáneamente pausado. Retomamos a la brevedad.'
                    )
                  }
                  className="px-2.5 py-1 text-[11px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-800 rounded-lg border border-blue-200 transition-colors cursor-pointer"
                >
                  🌧️ Lluvia / Anegamiento
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMensajeCierre(
                      '🛑 En este momento todos nuestros móviles se encuentran afectados a servicios previos. Retomamos la toma de pedidos en breves minutos.'
                    )
                  }
                  className="px-2.5 py-1 text-[11px] font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg border border-amber-200 transition-colors cursor-pointer"
                >
                  🚕 Alta Demanda / Pausa Breve
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMensajeCierre('La agencia se encuentra momentáneamente cerrada. Disculpe las molestias.')
                  }
                  className="px-2.5 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg border border-slate-300 transition-colors cursor-pointer"
                >
                  🛑 Cierre General
                </button>
              </div>
            </div>
          </div>

          {/* Sincronización y guardado */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={cierreAutomaticoFiestas}
                onChange={(e) => setCierreAutomaticoFiestas(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-4 h-4"
              />
              <span>Cierre automático en Navidad y Año Nuevo</span>
            </label>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-semibold"
              >
                Cerrar
              </button>
              <button
                type="button"
                disabled={isGuardandoEstadoCentral}
                onClick={onGuardarConfigCentral}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Guardar Mensaje</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
