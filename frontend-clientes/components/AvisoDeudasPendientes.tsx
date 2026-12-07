'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { clienteService } from '@/lib/api';

type Deuda = { id: string; monto: number; motivo: string; fecha: string; origen?: string | null; destino?: string | null };

const MOTIVOS: Record<string, string> = {
  CANCELACION_MENOS_10_CUADRAS: 'Cancelación con el móvil cerca',
  PASAJERO_AUSENTE: 'Pasajero ausente',
};

const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;

/**
 * Avisa al pasajero de los cargos pendientes (cancelación tardía o pasajero ausente)
 * que el chofer le va a cobrar en el próximo viaje. No muestra nada si no hay deudas.
 */
export default function AvisoDeudasPendientes({ className = '' }: { className?: string }) {
  const [total, setTotal] = useState(0);
  const [deudas, setDeudas] = useState<Deuda[]>([]);
  const [verDetalle, setVerDetalle] = useState(false);

  useEffect(() => {
    let cancelado = false;
    clienteService.getDeudasPendientes().then((res) => {
      if (cancelado || !res.success || !res.data) return;
      setTotal(res.data.total || 0);
      setDeudas(res.data.deudas || []);
    });
    return () => {
      cancelado = true;
    };
  }, []);

  if (total <= 0) return null;

  return (
    <div
      className={`bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/60 rounded-2xl p-3.5 text-amber-900 dark:text-amber-100 ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0 text-xs space-y-1">
          <p className="font-black text-sm">Tenés {pesos(total)} de cargos pendientes</p>
          <p className="leading-relaxed">
            Se los pagás al chofer en tu próximo viaje, o si preferís, podés pagarlos en la agencia. Si creés que hay un
            error, comunicate con la central.
          </p>
          <button
            type="button"
            onClick={() => setVerDetalle(!verDetalle)}
            className="font-bold underline text-amber-800 dark:text-amber-300"
          >
            {verDetalle ? 'Ocultar detalle' : 'Ver detalle'}
          </button>
          {verDetalle && (
            <ul className="pt-1 space-y-1.5">
              {deudas.map((d) => (
                <li key={d.id} className="flex justify-between gap-2 border-t border-amber-200/70 dark:border-amber-800/50 pt-1.5">
                  <span className="min-w-0">
                    <span className="font-bold">{MOTIVOS[d.motivo] || 'Cargo pendiente'}</span>
                    <span className="block text-xs opacity-80 truncate">
                      {new Date(d.fecha).toLocaleDateString('es-AR')}
                      {d.origen ? ` · ${d.origen}` : ''}
                    </span>
                  </span>
                  <span className="font-black shrink-0">{pesos(d.monto)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
