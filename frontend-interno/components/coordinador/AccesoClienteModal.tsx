'use client';

import { useState } from 'react';
import { KeyRound, Search, X, Mail, RotateCcw, CheckCircle, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import { coordinadorDashboardService } from '@/lib/api';

interface AccesoCliente {
  id: string;
  dni: string;
  nombre: string;
  apellido: string;
  telefono: string;
  email: string | null;
  tienePin: boolean;
  bloqueado: boolean;
}

/**
 * Botón + ventana para que la central ayude a un pasajero que no puede entrar a la app:
 * corregir su correo o resetear su PIN (el pasajero elige uno nuevo al entrar).
 */
export default function AccesoClienteModal({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [dni, setDni] = useState('');
  const [cliente, setCliente] = useState<AccesoCliente | null>(null);
  const [email, setEmail] = useState('');
  const [cargando, setCargando] = useState(false);

  const cerrar = () => {
    setAbierto(false);
    setDni('');
    setCliente(null);
    setEmail('');
  };

  const buscar = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const limpio = dni.replace(/\D/g, '');
    if (limpio.length < 7) return void toast.error('Ingresá un DNI válido');
    setCargando(true);
    const res = await coordinadorDashboardService.consultarAccesoCliente(limpio);
    setCargando(false);
    if (!res.success || !res.data) {
      setCliente(null);
      return void toast.error(res.message || 'No se encontró el cliente');
    }
    setCliente(res.data);
    setEmail(res.data.email || '');
  };

  const guardarEmail = async () => {
    if (!cliente) return;
    setCargando(true);
    const res = await coordinadorDashboardService.actualizarAccesoCliente(cliente.dni, { email: email.trim().toLowerCase() });
    setCargando(false);
    if (!res.success) return void toast.error(res.message || 'No se pudo guardar el correo');
    toast.success('Correo actualizado');
    await buscar();
  };

  const resetearPin = async () => {
    if (!cliente) return;
    const ok = window.confirm(
      `¿Resetear el PIN de ${cliente.nombre} ${cliente.apellido}?\n\nConfirmá antes con el cliente por WhatsApp o teléfono. La próxima vez que entre con su DNI va a elegir un PIN nuevo.`
    );
    if (!ok) return;
    setCargando(true);
    const res = await coordinadorDashboardService.actualizarAccesoCliente(cliente.dni, { resetearPin: true });
    setCargando(false);
    if (!res.success) return void toast.error(res.message || 'No se pudo resetear el PIN');
    toast.success('PIN reseteado. El cliente elige uno nuevo al entrar.');
    await buscar();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        title="Acceso de pasajeros a la app"
        aria-label="Acceso de pasajeros a la app"
        className={
          className ||
          (compact
            ? 'w-11 h-11 bg-teal-600 text-white rounded-xl flex items-center justify-center hover:bg-teal-700 transition-colors shadow-sm'
            : 'w-full bg-teal-600 text-white px-4 py-2.5 rounded-xl flex items-center space-x-3 hover:bg-teal-700 transition-colors shadow-sm font-medium text-sm')
        }
      >
        <KeyRound className={compact ? 'h-5 w-5' : 'h-4 w-4'} />
        {!compact && <span>Acceso de pasajeros a la app</span>}
      </button>

      {abierto && (
        <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4" onClick={cerrar}>
          <div
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-teal-600" />
                Acceso de pasajeros a la app
              </h3>
              <button type="button" onClick={cerrar} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={buscar} className="flex gap-2">
              <input
                type="tel"
                inputMode="numeric"
                autoFocus
                maxLength={8}
                value={dni}
                onChange={(e) => setDni(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="DNI del pasajero"
                className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="submit"
                disabled={cargando}
                className="px-3 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm font-semibold flex items-center gap-1 disabled:opacity-50"
              >
                <Search className="h-4 w-4" />
                Buscar
              </button>
            </form>

            {cliente && (
              <div className="space-y-4">
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-sm space-y-1">
                  <p className="font-bold text-gray-900">
                    {cliente.nombre} {cliente.apellido}
                  </p>
                  <p className="text-gray-600">
                    DNI {cliente.dni} · Cel. {cliente.telefono}
                  </p>
                  <p className="flex items-center gap-1.5 text-xs font-semibold pt-1">
                    {cliente.tienePin ? (
                      <>
                        <CheckCircle className="h-4 w-4 text-green-600" />
                        <span className="text-green-700">Tiene PIN propio</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                        <span className="text-amber-700">Sin PIN: lo elige la próxima vez que entra</span>
                      </>
                    )}
                    {cliente.bloqueado && <span className="text-red-600 ml-2">· Bloqueado por intentos fallidos</span>}
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-gray-700">Correo para recuperar el PIN</label>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value.trim())}
                      placeholder="Sin correo cargado"
                      className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <button
                      type="button"
                      onClick={guardarEmail}
                      disabled={cargando || !email || email.toLowerCase() === (cliente.email || '').toLowerCase()}
                      className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold flex items-center gap-1 disabled:opacity-40"
                    >
                      <Mail className="h-4 w-4" />
                      Guardar
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={resetearPin}
                  disabled={cargando}
                  className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" />
                  Resetear PIN
                </button>
                <p className="text-[11px] text-gray-500 leading-relaxed">
                  Confirmá con el pasajero por WhatsApp o teléfono antes de resetear. Al entrar con su DNI va a cargar su
                  correo y elegir un PIN nuevo.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
