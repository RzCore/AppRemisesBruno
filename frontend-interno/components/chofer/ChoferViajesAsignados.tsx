'use client';

import { useState } from 'react';
import { CalendarDays, Check, Clock, Crown, MapPin, X } from 'lucide-react';
import { useChofer } from '@/contexts/ChoferContext';
import type { ViajeAsignadoChofer } from '@/types/chofer';

// Viajes que la central (dueño o coordinador) le asignó al chofer:
//  - "Esperando tu respuesta": el chofer acepta o rechaza. Mientras tanto puede seguir tomando
//    otros viajes; se le recuerda hasta que decida y, si no responde, se avisa al dueño.
//  - "Confirmados": programados ya aceptados; pasan a ser su viaje actual 30 min antes del horario.
// Se muestra siempre (libre, en viaje o desconectado) para que pueda decidir en cualquier momento.

function RenglonDirecciones({ viaje }: { viaje: ViajeAsignadoChofer }) {
  return (
    <div className="space-y-1 text-[11px]">
      <p className="flex items-start gap-1.5 text-slate-800 dark:text-slate-200">
        <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <span className="break-words">{viaje.origen}</span>
      </p>
      <p className="flex items-start gap-1.5 text-slate-700 dark:text-slate-300">
        <MapPin className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
        <span className="break-words">{viaje.destino}</span>
      </p>
    </div>
  );
}

export default function ChoferViajesAsignados() {
  const { viajesAsignados, responderViajeAsignado, respondiendoViajeAsignadoId } = useChofer();
  const [confirmarRechazoId, setConfirmarRechazoId] = useState<string | null>(null);

  if (!viajesAsignados || viajesAsignados.length === 0) return null;

  const pendientes = viajesAsignados.filter((v) => v.estado === 'PENDIENTE');
  const confirmados = viajesAsignados.filter((v) => v.estado === 'ACEPTADO');

  const rechazar = async (viajeId: string) => {
    if (confirmarRechazoId !== viajeId) {
      setConfirmarRechazoId(viajeId);
      return;
    }
    setConfirmarRechazoId(null);
    await responderViajeAsignado(viajeId, 'rechazar');
  };

  return (
    <div className="space-y-2">
      {pendientes.map((v) => {
        const ocupado = respondiendoViajeAsignadoId === v.id;
        const esDuenio = v.asignadoPorRol === 'DUENIO';
        return (
          <div
            key={v.id}
            className="rounded-2xl border border-amber-300 dark:border-amber-400/50 bg-white dark:bg-slate-900 text-slate-900 dark:text-white p-3 space-y-2.5 shadow-sm dark:shadow-lg dark:shadow-amber-500/10"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-400/30 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  {esDuenio ? <Crown className="w-4 h-4" /> : <Clock className="w-4 h-4 animate-pulse" />}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                    {esDuenio ? 'Viaje asignado por el Dueño' : 'Viaje asignado por la central'}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">Esperando tu respuesta</p>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                  v.esProgramado
                    ? 'bg-sky-50 dark:bg-sky-500/15 border border-sky-300 dark:border-sky-400/30 text-sky-800 dark:text-sky-200'
                    : 'bg-rose-50 dark:bg-rose-500/20 border border-rose-300 dark:border-rose-400/40 text-rose-800 dark:text-rose-200'
                }`}
              >
                {v.esProgramado ? `${v.fechaTexto} hs` : 'Para ahora'}
              </span>
            </div>

            <RenglonDirecciones viaje={v} />

            {(v.clienteNombre || v.observaciones) && (
              <div className="text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5">
                {v.clienteNombre && <p>Pasajero: {v.clienteNombre}</p>}
                {v.observaciones && <p className="italic">“{v.observaciones}”</p>}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={ocupado}
                onClick={() => rechazar(v.id)}
                className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors disabled:opacity-50 ${
                  confirmarRechazoId === v.id
                    ? 'bg-rose-600 border-rose-500 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <X className="w-4 h-4" />
                {confirmarRechazoId === v.id ? 'Tocá para confirmar' : 'Rechazar'}
              </button>
              <button
                type="button"
                disabled={ocupado}
                onClick={() => {
                  setConfirmarRechazoId(null);
                  void responderViajeAsignado(v.id, 'aceptar');
                }}
                className="py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 transition-colors"
              >
                <Check className="w-4 h-4" />
                {ocupado ? 'Enviando...' : 'Aceptar'}
              </button>
            </div>
          </div>
        );
      })}

      {confirmados.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/90 text-slate-900 dark:text-white shadow-sm p-3 space-y-2">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <CalendarDays className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Viajes programados confirmados ({confirmados.length})</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">Pasan a ser tu viaje actual 30 min antes del horario</p>
            </div>
          </div>
          {confirmados.map((v) => (
            <div key={v.id} className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-white/5 p-2.5 space-y-1.5">
              <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">{v.fechaTexto} hs</p>
              <RenglonDirecciones viaje={v} />
              {v.clienteNombre && <p className="text-[11px] text-slate-600 dark:text-slate-400">Pasajero: {v.clienteNombre}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
