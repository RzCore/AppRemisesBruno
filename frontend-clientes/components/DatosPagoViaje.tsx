'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, Landmark, Wallet } from 'lucide-react';
import { clienteService } from '@/lib/api';
import type { CuentaTransferencia, DatosPagoViaje as DatosPago } from '@/types';

const pesos = (n: number) => `$${Number(n || 0).toLocaleString('es-AR')}`;

async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {}
  // Respaldo para navegadores viejos o sin permiso de portapapeles
  try {
    const ta = document.createElement('textarea');
    ta.value = texto;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function BotonCopiar({ valor, etiqueta }: { valor: string; etiqueta: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        if (await copiarTexto(valor)) {
          setCopiado(true);
          setTimeout(() => setCopiado(false), 2000);
        }
      }}
      aria-label={`Copiar ${etiqueta}`}
      className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
        copiado
          ? 'bg-emerald-600 border-emerald-600 text-white'
          : 'bg-white dark:bg-slate-900 border-gray-200 dark:border-slate-700 text-primary-700 dark:text-primary-300'
      }`}
    >
      {copiado ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      {copiado ? 'Copiado' : 'Copiar'}
    </button>
  );
}

function Dato({ etiqueta, valor, mono }: { etiqueta: string; valor: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">{etiqueta}</p>
        <p className={`text-sm font-bold text-slate-900 dark:text-white break-all ${mono ? 'font-mono text-xs' : ''}`}>
          {valor}
        </p>
      </div>
      <BotonCopiar valor={valor} etiqueta={etiqueta} />
    </div>
  );
}

function TarjetaCuenta({ cuenta, indicada }: { cuenta: CuentaTransferencia; indicada: boolean }) {
  const titulo = cuenta.tipo === 'AGENCIA' ? `Cuenta de la agencia` : `Cuenta del chofer`;
  return (
    <div
      className={`p-3 rounded-xl border space-y-2 text-left ${
        indicada
          ? 'border-primary-500 bg-primary-50/70 dark:bg-primary-950/40 ring-2 ring-primary-500/20'
          : 'border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/60'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <Landmark className="w-3.5 h-3.5 text-primary-600" />
          {titulo}
          <span className="font-semibold text-slate-500 dark:text-slate-400">· {cuenta.nombre}</span>
        </p>
        {indicada && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary-600 text-white">Indicada por el chofer</span>
        )}
      </div>
      {cuenta.alias && <Dato etiqueta="Alias" valor={cuenta.alias} />}
      {cuenta.cbu && <Dato etiqueta="CBU / CVU" valor={cuenta.cbu} mono />}
      <p className="text-[11px] text-slate-600 dark:text-slate-300">
        Titular: <span className="font-bold">{cuenta.titular}</span>
        {cuenta.banco ? ` · ${cuenta.banco}` : ''}
      </p>
    </div>
  );
}

/** Total a abonar y cuentas para transferir, al terminar el viaje. */
export default function DatosPagoViaje({ viajeId, montoInicial }: { viajeId: string; montoInicial?: number }) {
  const [datos, setDatos] = useState<DatosPago | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let activo = true;
    setCargando(true);
    clienteService.getDatosPagoViaje(viajeId).then((res) => {
      if (!activo) return;
      if (res.success && res.data) setDatos(res.data);
      setCargando(false);
    });
    return () => {
      activo = false;
    };
  }, [viajeId]);

  const monto = datos?.monto ?? montoInicial ?? 0;

  if (datos?.cuentaCorriente) {
    return (
      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-center">
        <p className="text-xs font-bold text-amber-900 dark:text-amber-200">Viaje a cuenta corriente</p>
        <p className="text-[11px] text-amber-800 dark:text-amber-300">{pesos(monto)} se cargan a tu cuenta. No tenés que pagar nada ahora.</p>
      </div>
    );
  }

  const indicada = (c: CuentaTransferencia) =>
    datos?.metodoPago === 'TRANSFERENCIA' &&
    ((c.tipo === 'AGENCIA' && datos.destinoTransferencia === 'CUENTA_AGENCIA') ||
      (c.tipo === 'CHOFER' && datos.destinoTransferencia === 'CUENTA_PROPIA'));

  const cuentas = datos?.cuentas || [];

  return (
    <div className="space-y-2.5">
      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2">
        <div className="text-left">
          <p className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
            <Wallet className="w-3.5 h-3.5" /> Total a abonar
          </p>
          <p className="text-2xl font-black text-emerald-700 dark:text-emerald-300">{pesos(monto)}</p>
        </div>
        {monto > 0 && <BotonCopiar valor={String(Math.round(monto))} etiqueta="monto" />}
      </div>

      {cargando && !datos ? (
        <div className="h-16 rounded-xl bg-gray-100 dark:bg-slate-800 animate-pulse" />
      ) : cuentas.length > 0 ? (
        <>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 text-left">
            Pagás en efectivo al chofer o transferís a {cuentas.length > 1 ? 'cualquiera de estas cuentas' : 'esta cuenta'}:
          </p>
          {[...cuentas]
            .sort((a, b) => Number(indicada(b)) - Number(indicada(a)))
            .map((c) => (
              <TarjetaCuenta key={c.tipo} cuenta={c} indicada={indicada(c)} />
            ))}
        </>
      ) : null}
    </div>
  );
}
