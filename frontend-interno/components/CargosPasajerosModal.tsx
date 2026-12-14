'use client';

import { useCallback, useEffect, useState } from 'react';
import { Ban, Banknote, Search, X, Check, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import { cargosPasajerosService } from '@/lib/api';

// Cargos de pasajeros por cancelación con el móvil cerca o pasajero ausente.
// Si el pasajero se acerca a pagar a la agencia, se marca "Cobrado en la agencia": así ningún chofer
// se lo vuelve a cobrar y al chofer que le correspondía se le avisa que retire la plata.
// La pestaña "Por entregar" muestra los cobrados que el chofer todavía no confirmó haber recibido.

type ChoferDeuda = { numeroChofer: string; nombre: string; apellido: string };
type Cargo = {
  id: string;
  monto: number;
  motivo: string;
  estado: string;
  createdAt: string;
  fechaCobro: string | null;
  cobradaEnAgencia: boolean;
  clienteNombre: string | null;
  clienteTelefono: string | null;
  cliente: { nombre: string; apellido: string; telefono: string; dni: string } | null;
  choferAcreedor: ChoferDeuda;
  choferCobrador: ChoferDeuda | null;
  viajeOrigen: { fecha: string; origen: string } | null;
};

const pesos = (n: number) => `$${Number(n || 0).toLocaleString('es-AR')}`;
const dia = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '');
const movil = (c?: ChoferDeuda | null) => (c ? `Móvil #${c.numeroChofer} (${c.nombre} ${c.apellido})` : '');
const pasajero = (c: Cargo) =>
  c.cliente ? `${c.cliente.nombre} ${c.cliente.apellido}`.trim() : c.clienteNombre || 'Pasajero sin nombre';
const telefono = (c: Cargo) => c.cliente?.telefono || c.clienteTelefono || '';
const motivo = (m: string) => (m === 'PASAJERO_AUSENTE' ? 'Pasajero ausente' : 'Canceló con el móvil cerca');

// puedeAnular: solo el dueño de la remisería anula cargos (el coordinador no ve el botón y el backend lo rechaza)
export default function CargosPasajerosModal({
  className,
  puedeAnular = false,
  compact = false,
}: {
  className?: string;
  puedeAnular?: boolean;
  compact?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [pestana, setPestana] = useState<'PENDIENTE' | 'COBRADA'>('PENDIENTE');
  const [busqueda, setBusqueda] = useState('');
  const [cargos, setCargos] = useState<Cargo[]>([]);
  const [cargando, setCargando] = useState(false);
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null);

  const cargar = useCallback(async (estado: 'PENDIENTE' | 'COBRADA', q: string) => {
    setCargando(true);
    const res = await cargosPasajerosService.listar({ estado, q: q.trim() || undefined });
    setCargando(false);
    if (res.success && res.data) setCargos(res.data);
    else toast.error(res.message || 'No se pudieron cargar los cargos');
  }, []);

  useEffect(() => {
    if (abierto) void cargar(pestana, busqueda);
    // La búsqueda se dispara con el botón, no en cada tecla
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, pestana, cargar]);

  const cerrar = () => {
    setAbierto(false);
    setBusqueda('');
    setConfirmandoId(null);
    setPestana('PENDIENTE');
  };

  const cobrar = async (c: Cargo) => {
    if (confirmandoId !== c.id) {
      setConfirmandoId(c.id);
      return;
    }
    setConfirmandoId(null);
    const res = await cargosPasajerosService.cobrarEnAgencia(c.id);
    if (!res.success) {
      toast.error(res.message || 'No se pudo registrar el cobro');
    } else {
      toast.success(res.message || 'Cobro registrado', { duration: 6000 });
    }
    void cargar(pestana, busqueda);
  };

  const anular = async (c: Cargo) => {
    const motivoAnulacion = window.prompt(
      `¿Anular el cargo de ${pesos(c.monto)} de ${pasajero(c)}?\n\nNadie se lo va a cobrar y se le avisa al ${movil(c.choferAcreedor)}. Escribí el motivo:`
    );
    if (motivoAnulacion === null) return;
    if (motivoAnulacion.trim().length < 3) return void toast.error('Escribí el motivo de la anulación');
    const res = await cargosPasajerosService.anular(c.id, motivoAnulacion);
    if (!res.success) toast.error(res.message || 'No se pudo anular el cargo');
    else toast.success(res.message || 'Cargo anulado');
    void cargar(pestana, busqueda);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        title="Cargos pendientes de pasajeros"
        aria-label="Cargos pendientes de pasajeros"
        className={
          className ||
          (compact
            ? 'w-11 h-11 bg-amber-600 text-white rounded-xl flex items-center justify-center hover:bg-amber-700 transition-colors shadow-sm'
            : 'w-full bg-amber-600 text-white px-4 py-2.5 rounded-xl flex items-center space-x-3 hover:bg-amber-700 transition-colors shadow-sm font-medium text-sm')
        }
      >
        <Banknote className={compact ? 'h-5 w-5' : 'h-4 w-4'} />
        {!compact && <span>Cargos pendientes de pasajeros</span>}
      </button>

      {abierto && (
        <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4" onClick={cerrar}>
          <div
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <Banknote className="h-5 w-5 text-amber-600" />
                Cargos de pasajeros
              </h3>
              <button type="button" onClick={cerrar} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl text-xs font-bold">
              {(
                [
                  ['PENDIENTE', 'Sin cobrar'],
                  ['COBRADA', 'Por entregar al chofer'],
                ] as const
              ).map(([valor, texto]) => (
                <button
                  key={valor}
                  type="button"
                  onClick={() => {
                    setConfirmandoId(null);
                    setPestana(valor);
                  }}
                  className={`py-2 rounded-lg transition-colors ${
                    pestana === valor ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'
                  }`}
                >
                  {texto}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void cargar(pestana, busqueda);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Nombre, teléfono o DNI del pasajero"
                className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
              <button
                type="submit"
                disabled={cargando}
                className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-sm font-semibold flex items-center gap-1 disabled:opacity-50"
              >
                <Search className="h-4 w-4" />
                Buscar
              </button>
            </form>

            {cargando && cargos.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-6">Cargando…</p>
            ) : cargos.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-6">
                {pestana === 'PENDIENTE' ? 'No hay cargos sin cobrar.' : 'No hay cobros pendientes de entregar.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {cargos.map((c) => (
                  <li key={c.id} className="p-3 rounded-xl border border-gray-200 bg-gray-50 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-gray-900 truncate">{pasajero(c)}</p>
                        <p className="text-[11px] text-gray-500">
                          {telefono(c)}
                          {c.cliente?.dni ? ` · DNI ${c.cliente.dni}` : ''}
                        </p>
                      </div>
                      <span className="text-base font-black text-gray-900 shrink-0">{pesos(c.monto)}</span>
                    </div>
                    <p className="text-[11px] text-gray-600">
                      {motivo(c.motivo)} el {dia(c.viajeOrigen?.fecha || c.createdAt)}
                      {c.viajeOrigen?.origen ? ` · ${c.viajeOrigen.origen}` : ''}
                    </p>
                    <p className="text-[11px] font-semibold text-rose-700">Corresponde a {movil(c.choferAcreedor)}</p>

                    {pestana === 'PENDIENTE' ? (
                      <button
                        type="button"
                        onClick={() => cobrar(c)}
                        className={`w-full mt-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 text-white ${
                          confirmandoId === c.id ? 'bg-emerald-700 ring-2 ring-emerald-300' : 'bg-emerald-600 hover:bg-emerald-700'
                        }`}
                      >
                        <Check className="h-4 w-4" />
                        {confirmandoId === c.id ? `Tocá de nuevo: cobré ${pesos(c.monto)} en la agencia` : 'Cobrado en la agencia'}
                      </button>
                    ) : null}
                    {pestana === 'PENDIENTE' && puedeAnular && (
                      <button
                        type="button"
                        onClick={() => anular(c)}
                        className="w-full py-1.5 rounded-lg text-xs font-bold text-rose-700 border border-rose-200 hover:bg-rose-50 flex items-center justify-center gap-1.5"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Anular cargo
                      </button>
                    )}
                    {pestana === 'COBRADA' && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        {c.cobradaEnAgencia
                          ? `Cobrado en la agencia el ${dia(c.fechaCobro)}. Falta entregárselo al chofer.`
                          : `Lo cobró ${movil(c.choferCobrador)} el ${dia(c.fechaCobro)}. Falta que se lo entregue.`}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <p className="text-[11px] text-gray-500 leading-relaxed">
              {pestana === 'PENDIENTE'
                ? 'Si el pasajero paga acá, marcalo cobrado: así ningún chofer se lo vuelve a cobrar y le avisamos al chofer que lo retire.'
                : 'Sale de esta lista cuando el chofer confirma en su app que recibió la plata.'}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
