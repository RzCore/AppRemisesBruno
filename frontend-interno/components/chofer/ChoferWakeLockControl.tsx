'use client';

import React from 'react';
import { Sun } from 'lucide-react';
import toast from 'react-hot-toast';
import { useChofer } from '@/contexts/ChoferContext';

export default function ChoferWakeLockControl() {
  const { wakeLockEnabled, wakeLockActive, isActive, toggleWakeLockEnabled } = useChofer();

  const handleToggle = () => {
    const next = !wakeLockEnabled;
    toggleWakeLockEnabled(next);
    toast.success(
      next
        ? 'Pantalla Activa habilitada: el teléfono no se apagará mientras estés en línea.'
        : 'Pantalla Activa desactivada.'
    );
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              wakeLockEnabled
                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800/50'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <Sun className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h4 className="font-bold text-sm text-gray-900 dark:text-white">
              Pantalla Activa
            </h4>
            <p className="text-xs text-gray-500 dark:text-slate-400 leading-snug">
              Evita que el celular bloquee o apague la pantalla mientras estás trabajando.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={wakeLockEnabled}
          onClick={handleToggle}
          className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-amber-500 ${
            wakeLockEnabled ? 'bg-amber-500' : 'bg-gray-300 dark:bg-slate-700'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
              wakeLockEnabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      <div className="flex items-center justify-between text-[11px] pt-2 border-t border-gray-100 dark:border-slate-800">
        <span className="text-gray-500 dark:text-slate-400">Estado actual:</span>
        {wakeLockEnabled ? (
          <span className="font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                wakeLockActive ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'
              }`}
            />
            {wakeLockActive
              ? 'Activa en este momento'
              : isActive
              ? 'Habilitada (esperando foco)'
              : 'Habilitada (se activa al conectarte)'}
          </span>
        ) : (
          <span className="font-semibold text-gray-400 dark:text-slate-500">Desactivada</span>
        )}
      </div>
    </div>
  );
}
