'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Banknote, Check } from 'lucide-react';
import toast from 'react-hot-toast';
import { choferService } from '@/lib/api';

// Cancelaciones (viaje mínimo) que un chofer le cobró al pasajero para otro chofer:
//  - "A tu favor": otro chofer cobró plata tuya. Cuando te la da, tocás "Ya me lo entregó".
//  - "Tenés que entregar": cobraste plata de otro chofer; queda acá hasta que él confirme.
// Si no hay ninguna pendiente, no se muestra nada.

type ChoferDeuda = { id: string; numeroChofer: string; nombre: string; apellido: string };
type DeudaEntrega = {
  id: string;
  monto: number;
  motivo: string;
  fechaCobro: string | null;
  choferAcreedor: ChoferDeuda;
  choferCobrador: ChoferDeuda | null;
  cobradaEnAgencia?: boolean;
  viajeOrigen?: { fecha: string; origen: string } | null;
};

const pesos = (n: number) => `$${Number(n || 0).toLocaleString('es-AR')}`;
const movil = (c?: ChoferDeuda | null) => (c ? `Móvil #${c.numeroChofer} (${c.nombre} ${c.apellido})` : 'otro chofer');
const dia = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '';
const motivoTexto = (m: string) => (m === 'PASAJERO_AUSENTE' ? 'pasajero ausente' : 'cancelación');

export default function ChoferCobrosEntreChoferes() {
  const [aRecibir, setARecibir] = useState<DeudaEntrega[]>([]);
  const [aEntregar, setAEntregar] = useState<DeudaEntrega[]>([]);
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null);
  const [enviandoId, setEnviandoId] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const res = await choferService.getEntregasDeudas();
    if (res.success && res.data) {
      setARecibir(res.data.aRecibir || []);
      setAEntregar(res.data.aEntregar || []);
    }
  }, []);

  useEffect(() => {
    void cargar();
    const alVolver = () => {
      if (document.visibilityState === 'visible') void cargar();
    };
    const alCambiar = () => void cargar();
    window.addEventListener('deudas_cancelacion_actualizadas', alCambiar);
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      window.removeEventListener('deudas_cancelacion_actualizadas', alCambiar);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [cargar]);

  const confirmar = async (id: string) => {
    if (confirmandoId !== id) {
      setConfirmandoId(id);
      return;
    }
    setEnviandoId(id);
    try {
      const res = await choferService.confirmarEntregaDeuda(id);
      if (res.success) {
        toast.success(res.message || 'Entrega confirmada');
        setARecibir((prev) => prev.filter((d) => d.id !== id));
      } else {
        toast.error(res.message || 'No se pudo confirmar');
        void cargar();
      }
    } finally {
      setEnviandoId(null);
      setConfirmandoId(null);
    }
  };

  if (aRecibir.length === 0 && aEntregar.length === 0) return null;

  return (
    <div className="space-y-2">
      {aRecibir.map((d) => (
        <div
          key={d.id}
          className="rounded-2xl border border-emerald-300 dark:border-emerald-400/50 bg-white dark:bg-slate-900 text-slate-900 dark:text-white p-3 space-y-2.5 shadow-sm dark:shadow-lg dark:shadow-emerald-500/10"
        >
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-400/30 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Banknote className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-200">Cobraron {pesos(d.monto)} a tu favor</p>
              <p className="text-[11px] text-slate-700 dark:text-slate-300">
                {d.cobradaEnAgencia ? 'El pasajero lo pagó en la agencia' : `${movil(d.choferCobrador)} lo cobró`} el{' '}
                {dia(d.fechaCobro)}
              </p>
            </div>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            Es por la {motivoTexto(d.motivo)}
            {d.viajeOrigen?.fecha ? ` del ${dia(d.viajeOrigen.fecha)}` : ''}
            {d.viajeOrigen?.origen ? ` en ${d.viajeOrigen.origen}` : ''}.{' '}
            {d.cobradaEnAgencia
              ? 'Retiralo en la central y confirmalo cuando lo tengas.'
              : 'Te lo tiene que entregar; confirmalo cuando lo tengas.'}
          </p>
          <button
            type="button"
            disabled={enviandoId === d.id}
            onClick={() => confirmar(d.id)}
            className={`w-full py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
              confirmandoId === d.id
                ? 'bg-emerald-500 text-white ring-2 ring-emerald-300'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            <Check className="w-4 h-4" />
            {enviandoId === d.id
              ? 'Enviando...'
              : confirmandoId === d.id
                ? `Tocá de nuevo: recibí ${pesos(d.monto)}`
                : 'Ya me lo entregó'}
          </button>
        </div>
      ))}

      {aEntregar.map((d) => (
        <div
          key={d.id}
          className="rounded-2xl border border-amber-300 dark:border-amber-400/50 bg-white dark:bg-slate-900 text-slate-900 dark:text-white p-3 space-y-1.5 shadow-sm dark:shadow-lg dark:shadow-amber-500/10"
        >
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-400/30 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <ArrowRightLeft className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                Tenés que entregar {pesos(d.monto)}
              </p>
              <p className="text-[11px] text-slate-700 dark:text-slate-300">A {movil(d.choferAcreedor)}</p>
            </div>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            Lo cobraste el {dia(d.fechaCobro)} por una {motivoTexto(d.motivo)}. Desaparece cuando confirme que lo recibió.
          </p>
        </div>
      ))}
    </div>
  );
}
