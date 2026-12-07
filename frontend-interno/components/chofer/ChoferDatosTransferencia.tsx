'use client';

import { useEffect, useState } from 'react';
import { Landmark, Pencil, Trash2, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { choferService } from '@/lib/api';

type Cuenta = {
  transferenciaAlias: string;
  transferenciaCbu: string;
  transferenciaTitular: string;
  transferenciaBanco: string;
};

const VACIA: Cuenta = { transferenciaAlias: '', transferenciaCbu: '', transferenciaTitular: '', transferenciaBanco: '' };

const desdeChofer = (c: any): Cuenta => ({
  transferenciaAlias: c?.transferenciaAlias || '',
  transferenciaCbu: c?.transferenciaCbu || '',
  transferenciaTitular: c?.transferenciaTitular || '',
  transferenciaBanco: c?.transferenciaBanco || '',
});

function validar(c: Cuenta): string | null {
  const alias = c.transferenciaAlias.trim();
  const cbu = c.transferenciaCbu.replace(/[\s-]/g, '');
  if (!alias && !cbu) return c.transferenciaTitular.trim() || c.transferenciaBanco.trim() ? 'Cargá el alias o el CBU/CVU.' : null;
  if (alias && !/^[A-Za-z0-9.\-]{6,20}$/.test(alias)) return 'El alias tiene entre 6 y 20 caracteres, sin espacios.';
  if (cbu && !/^\d{22}$/.test(cbu)) return 'El CBU/CVU tiene 22 números.';
  if (!c.transferenciaTitular.trim()) return 'Cargá el nombre del titular de la cuenta.';
  return null;
}

/**
 * Cuenta propia del chofer para que el pasajero le transfiera (opcional).
 * El pasajero la ve al terminar el viaje, junto a la cuenta de la agencia.
 */
export default function ChoferDatosTransferencia() {
  const { user, updateUser } = useAuth();
  const [guardada, setGuardada] = useState<Cuenta>(() => desdeChofer(user?.chofer));
  const [form, setForm] = useState<Cuenta>(guardada);
  const [editando, setEditando] = useState(false);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (editando) return;
    const c = desdeChofer(user?.chofer);
    setGuardada(c);
    setForm(c);
  }, [user?.chofer, editando]);

  const tieneCuenta = Boolean(guardada.transferenciaAlias || guardada.transferenciaCbu);

  const guardar = async (datos: Cuenta) => {
    const error = validar(datos);
    if (error) {
      toast.error(error);
      return;
    }
    setGuardando(true);
    try {
      const res = await choferService.updateMiPerfil({
        transferenciaAlias: datos.transferenciaAlias.trim(),
        transferenciaCbu: datos.transferenciaCbu.trim(),
        transferenciaTitular: datos.transferenciaTitular.trim(),
        transferenciaBanco: datos.transferenciaBanco.trim(),
      });
      if (!res.success || !res.data) {
        toast.error(res.message || 'No se pudo guardar la cuenta');
        return;
      }
      const nueva = desdeChofer(res.data);
      if (user?.chofer) {
        updateUser({ ...user, chofer: { ...user.chofer, ...nueva } as any });
      }
      setGuardada(nueva);
      setForm(nueva);
      setEditando(false);
      toast.success(nueva.transferenciaAlias || nueva.transferenciaCbu ? 'Cuenta guardada' : 'Cuenta borrada');
    } catch {
      toast.error('No se pudo guardar la cuenta');
    } finally {
      setGuardando(false);
    }
  };

  const campo = (
    key: keyof Cuenta,
    label: string,
    placeholder: string,
    extra?: { inputMode?: 'numeric' | 'text' }
  ) => (
    <label className="block">
      <span className="text-[11px] font-bold text-gray-600 dark:text-slate-400">{label}</span>
      <input
        type="text"
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        placeholder={placeholder}
        inputMode={extra?.inputMode}
        autoComplete="off"
        className="mt-1 w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-primary-500 focus:outline-none"
      />
    </label>
  );

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
      <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <Landmark className="w-4 h-4 text-primary-500 dark:text-primary-400" />
          <h4 className="font-semibold text-xs text-gray-700 dark:text-slate-300 uppercase tracking-wider">
            Cobro por transferencia
          </h4>
        </div>
        {!editando && (
          <button
            type="button"
            onClick={() => setEditando(true)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-950/60 px-2.5 py-1.5 rounded-xl border border-primary-200 dark:border-primary-800"
          >
            <Pencil className="w-3.5 h-3.5" />
            {tieneCuenta ? 'Editar' : 'Cargar'}
          </button>
        )}
      </div>

      {!editando && (
        tieneCuenta ? (
          <div className="text-xs space-y-1 text-gray-700 dark:text-slate-300">
            {guardada.transferenciaAlias && (
              <p>Alias: <span className="font-bold text-gray-900 dark:text-white">{guardada.transferenciaAlias}</span></p>
            )}
            {guardada.transferenciaCbu && (
              <p>CBU/CVU: <span className="font-mono font-bold text-gray-900 dark:text-white">{guardada.transferenciaCbu}</span></p>
            )}
            <p>Titular: <span className="font-bold text-gray-900 dark:text-white">{guardada.transferenciaTitular}</span></p>
            {guardada.transferenciaBanco && <p>Banco: {guardada.transferenciaBanco}</p>}
            <p className="text-[11px] text-gray-500 dark:text-slate-400 pt-1">
              Al terminar el viaje, el pasajero ve tu cuenta y la de la agencia para transferir.
            </p>
          </div>
        ) : (
          <p className="text-xs text-gray-500 dark:text-slate-400">
            Opcional. Si cargás tu alias o CBU/CVU, el pasajero lo ve al terminar el viaje y te puede transferir a vos. Si no, solo ve la cuenta de la agencia.
          </p>
        )
      )}

      {editando && (
        <div className="space-y-2.5">
          {campo('transferenciaAlias', 'Alias', 'juan.perez.mp')}
          {campo('transferenciaCbu', 'CBU / CVU (opcional si tenés alias)', '22 números', { inputMode: 'numeric' })}
          {campo('transferenciaTitular', 'Titular de la cuenta', 'Juan Pérez')}
          {campo('transferenciaBanco', 'Banco o billetera (opcional)', 'Mercado Pago, Banco Provincia…')}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={guardando}
              onClick={() => {
                setForm(guardada);
                setEditando(false);
              }}
              className="py-2 px-3 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-600 dark:text-slate-300"
            >
              Cancelar
            </button>
            {tieneCuenta && (
              <button
                type="button"
                disabled={guardando}
                onClick={() => guardar(VACIA)}
                className="py-2 px-3 rounded-xl border border-rose-200 dark:border-rose-900 text-xs font-bold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Borrar
              </button>
            )}
            <button
              type="button"
              disabled={guardando}
              onClick={() => guardar(form)}
              className="flex-1 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {guardando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Guardar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
