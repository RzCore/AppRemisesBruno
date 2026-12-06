'use client';

import { useCallback, useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { clienteService } from '@/lib/api';
import SugerenciaTexto from '@/components/SugerenciaDireccion';

export interface DireccionReciente {
  direccion: string;
  lat: number | null;
  lon: number | null;
  usos: number;
  ultimoUso: string;
}

/**
 * Carga las últimas direcciones del pasajero una vez por pantalla.
 * `recargar` sirve para actualizarlas después de pedir un viaje.
 */
export function useDireccionesRecientes(habilitado = true) {
  const [recientes, setRecientes] = useState<DireccionReciente[]>([]);

  const recargar = useCallback(async () => {
    const res = await clienteService.getDireccionesRecientes();
    if (res.success && Array.isArray(res.data)) setRecientes(res.data);
  }, []);

  useEffect(() => {
    if (habilitado) recargar();
  }, [habilitado, recargar]);

  return { recientes, recargar };
}

/**
 * Lista desplegable "Recientes" para mostrar debajo de un campo de dirección vacío.
 * Usa onMouseDown para que el toque se registre antes de que el campo pierda el foco.
 */
export default function ListaRecientes({
  recientes,
  excluir,
  onElegir,
  maximo = 6,
}: {
  recientes: DireccionReciente[];
  /** Dirección que ya está elegida en el otro campo (no tiene sentido sugerirla) */
  excluir?: string;
  onElegir: (d: DireccionReciente) => void;
  maximo?: number;
}) {
  const norm = (t?: string) => String(t || '').trim().toLowerCase();
  const lista = recientes.filter((r) => !excluir || norm(r.direccion) !== norm(excluir)).slice(0, maximo);
  if (lista.length === 0) return null;

  return (
    <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-72 overflow-y-auto animate-fade-in">
      <p className="px-3 pt-2.5 pb-1 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-slate-400">
        Recientes
      </p>
      {lista.map((r) => (
        <button
          key={r.direccion}
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onElegir(r);
          }}
          className="w-full text-left px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-slate-800 border-t border-gray-100 dark:border-slate-800 flex items-start gap-2.5"
        >
          <Clock className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
          <SugerenciaTexto nombre={r.direccion} />
        </button>
      ))}
    </div>
  );
}
