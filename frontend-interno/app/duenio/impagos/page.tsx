'use client';

import { useCallback, useEffect, useState } from 'react';
import { useDuenioData, DUENIO_CACHE_KEYS } from '@/contexts/DuenioDataContext';
import { viajeImpagoService, ResolucionImpago, ImpagosPorChofer } from '@/lib/api';
import { AlertTriangle, RefreshCw, MapPin, Navigation, User, Car, X, CheckCircle2, Ban } from 'lucide-react';
import { toast } from 'react-hot-toast';
import CargosPasajerosModal from '@/components/CargosPasajerosModal';

type Filtro = 'PENDIENTES' | 'RESUELTOS' | 'TODOS';

const MOTIVOS: Record<string, string> = {
  SE_ESCAPO: 'Se bajó y salió corriendo',
  NO_VOLVIO: 'Se bajó a buscar la plata y no volvió',
  OTRO: 'Otro motivo',
};

const RESOLUCIONES: Record<string, { label: string; className: string }> = {
  PENDIENTE: {
    label: 'Pendiente',
    className: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  COBRADO_CHOFER: {
    label: 'Cobrado por el chofer',
    className: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  COBRADO_AGENCIA: {
    label: 'Cobrado por la agencia',
    className: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  PERDIDA: {
    label: 'Pérdida',
    className: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
};

const OPCIONES_RESOLUCION: { value: ResolucionImpago; titulo: string; detalle: string }[] = [
  {
    value: 'COBRADO_CHOFER',
    titulo: 'Lo cobró el chofer',
    detalle: 'El pasajero le pagó después al chofer. Entra en su próxima liquidación como viaje en efectivo.',
  },
  {
    value: 'COBRADO_AGENCIA',
    titulo: 'Lo cobró la agencia',
    detalle: 'El pasajero pagó en la base o por transferencia. El chofer recibe su parte en la próxima liquidación.',
  },
  {
    value: 'PERDIDA',
    titulo: 'No se cobra (pérdida)',
    detalle: 'Queda como impago: no genera comisión para la agencia ni ganancia para el chofer.',
  },
];

const formatMonto = (n: number) => `$${Number(n || 0).toLocaleString('es-AR')}`;

// A partir de cuántos impagos en 30 días se resalta al chofer en rojo
const UMBRAL_ALERTA_CHOFER = 3;

export default function DuenioImpagosPage() {
  const { invalidate } = useDuenioData();
  const [filtro, setFiltro] = useState<Filtro>('PENDIENTES');
  const [viajes, setViajes] = useState<any[]>([]);
  const [porChofer, setPorChofer] = useState<ImpagosPorChofer[]>([]);
  const [loading, setLoading] = useState(true);

  const [viajeAResolver, setViajeAResolver] = useState<any | null>(null);
  const [resolucion, setResolucion] = useState<ResolucionImpago | null>(null);
  const [montoCobrado, setMontoCobrado] = useState('');
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    setLoading(true);
    try {
      const res = await viajeImpagoService.listar(filtro);
      if (res.success) {
        setViajes(res.data || []);
        setPorChofer(res.porChofer || []);
      } else {
        toast.error(res.message || 'No se pudieron cargar los viajes impagos');
      }
    } finally {
      setLoading(false);
    }
  }, [filtro]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const abrirResolver = (v: any) => {
    setViajeAResolver(v);
    setResolucion(null);
    setMontoCobrado(String(v.impagoMonto ?? v.precio ?? ''));
    setNota('');
  };

  const confirmarResolucion = async () => {
    if (!viajeAResolver || !resolucion) return;
    const esCobro = resolucion !== 'PERDIDA';
    const monto = Number(montoCobrado);
    if (esCobro && (!Number.isFinite(monto) || monto <= 0)) {
      toast.error('Ingresá el monto cobrado.');
      return;
    }
    setGuardando(true);
    try {
      const res = await viajeImpagoService.resolver(viajeAResolver.id, {
        resolucion,
        montoCobrado: esCobro ? monto : undefined,
        nota: nota.trim() || undefined,
      });
      if (res.success) {
        toast.success(res.message || 'Viaje resuelto');
        setViajeAResolver(null);
        invalidate([DUENIO_CACHE_KEYS.VIAJES_IMPAGOS]);
        await cargar();
      } else {
        toast.error(res.message || 'No se pudo resolver el viaje');
      }
    } finally {
      setGuardando(false);
    }
  };

  const pendientes = viajes.filter((v) => v.impagoResolucion === 'PENDIENTE');
  const montoPendiente = pendientes.reduce((acc, v) => acc + Number(v.impagoMonto ?? v.precio ?? 0), 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-100 dark:border-red-900 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">Viajes impagos</h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              Viajes que los choferes marcaron como no pagados. Mientras estén pendientes no se liquidan: ni comisión
              para la agencia ni ganancia para el chofer.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-center">
          {/* Cancelaciones con el móvil cerca / pasajero ausente: registrar si el pasajero pagó en la agencia */}
          <CargosPasajerosModal puedeAnular className="px-3 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors" />
          <button
            type="button"
            onClick={cargar}
            className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
            title="Refrescar"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Resumen + filtros */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {filtro !== 'RESUELTOS' && (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            <strong className="text-slate-900 dark:text-white">{pendientes.length}</strong>{' '}
            {pendientes.length === 1 ? 'viaje pendiente' : 'viajes pendientes'} ·{' '}
            <strong className="text-red-600 dark:text-red-400">{formatMonto(montoPendiente)}</strong> sin cobrar
          </p>
        )}
        <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl self-start">
          {(['PENDIENTES', 'RESUELTOS', 'TODOS'] as Filtro[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFiltro(f)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                filtro === f
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
              }`}
            >
              {f === 'PENDIENTES' ? 'Pendientes' : f === 'RESUELTOS' ? 'Resueltos' : 'Todos'}
            </button>
          ))}
        </div>
      </div>

      {/* Impagos por chofer (solo lo ve el dueño) */}
      {porChofer.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Impagos por chofer</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Si un mismo chofer reporta impagos seguido, conviene revisarlo. Los choferes no ven este dato.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                  <th className="py-1.5 pr-3 font-semibold">Chofer</th>
                  <th className="py-1.5 pr-3 font-semibold text-right">Últimos 30 días</th>
                  <th className="py-1.5 pr-3 font-semibold text-right">Total</th>
                  <th className="py-1.5 font-semibold text-right">Monto total</th>
                </tr>
              </thead>
              <tbody>
                {porChofer.map((p) => (
                  <tr key={p.chofer.id} className="border-b border-slate-50 dark:border-slate-800/60 last:border-0">
                    <td className="py-1.5 pr-3 text-slate-800 dark:text-slate-200">
                      Móvil #{p.chofer.numeroChofer} · {p.chofer.nombre} {p.chofer.apellido}
                    </td>
                    <td className="py-1.5 pr-3 text-right">
                      <span
                        className={`font-bold ${
                          p.ultimos30Dias >= UMBRAL_ALERTA_CHOFER
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {p.ultimos30Dias}
                      </span>
                    </td>
                    <td className="py-1.5 pr-3 text-right text-slate-600 dark:text-slate-300">{p.total}</td>
                    <td className="py-1.5 text-right text-slate-600 dark:text-slate-300">{formatMonto(p.montoTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Listado */}
      {loading && viajes.length === 0 ? (
        <div className="text-center py-12 text-sm text-slate-500">Cargando...</div>
      ) : viajes.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center">
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {filtro === 'PENDIENTES' ? 'No hay viajes impagos pendientes.' : 'No hay viajes para mostrar.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {viajes.map((v) => {
            const pasajero =
              v.clienteNombre || (v.cliente ? `${v.cliente.nombre} ${v.cliente.apellido || ''}`.trim() : null);
            const telefono = v.clienteTelefono || v.cliente?.telefono;
            const res = RESOLUCIONES[v.impagoResolucion] || RESOLUCIONES.PENDIENTE;
            return (
              <div
                key={v.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-lg font-black text-slate-900 dark:text-white">
                      {formatMonto(v.impagoMonto ?? v.precio)}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {new Date(v.impagoReportadoEn || v.fecha).toLocaleString('es-AR', {
                        day: '2-digit',
                        month: '2-digit',
                        year: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      hs
                    </p>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${res.className}`}>
                    {res.label}
                  </span>
                </div>

                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50 text-xs">
                  <p className="font-bold text-red-800 dark:text-red-300">{MOTIVOS[v.impagoMotivo] || 'Impago'}</p>
                  {v.impagoObservaciones && (
                    <p className="text-red-700 dark:text-red-300/90 mt-0.5">“{v.impagoObservaciones}”</p>
                  )}
                </div>

                <div className="space-y-1 text-xs">
                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 text-green-500 shrink-0 mt-0.5" />
                    <span className="text-slate-700 dark:text-slate-200 truncate">{v.origen}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Navigation className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
                    <span className="text-slate-700 dark:text-slate-200 truncate">{v.destino}</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 pt-1">
                    <Car className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Móvil #{v.chofer?.numeroChofer} · {v.chofer?.nombre} {v.chofer?.apellido}
                    </span>
                    {v.impagosDelChofer > 1 && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          v.impagosDelChofer30d >= UMBRAL_ALERTA_CHOFER
                            ? 'bg-red-600 text-white'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                        title={`${v.impagosDelChofer30d} en los últimos 30 días`}
                      >
                        {v.impagosDelChofer} impagos del chofer
                      </span>
                    )}
                  </div>
                  {(pasajero || telefono) && (
                    <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 flex-wrap">
                      <User className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {pasajero || 'Pasajero'} {telefono && <span className="text-slate-400">({telefono})</span>}
                      </span>
                      {v.impagosDelPasajero > 1 && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-600 text-white">
                          {v.impagosDelPasajero} impagos
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {v.impagoResolucion !== 'PENDIENTE' && v.impagoNotaResolucion && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2">
                    Nota: {v.impagoNotaResolucion}
                  </p>
                )}

                {!v.liquidacionId && (
                  <button
                    type="button"
                    onClick={() => abrirResolver(v)}
                    className={`w-full py-2.5 rounded-xl text-xs font-bold transition-colors ${
                      v.impagoResolucion === 'PENDIENTE'
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90'
                        : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {v.impagoResolucion === 'PENDIENTE' ? 'Resolver' : 'Cambiar resolución'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal resolver */}
      {viajeAResolver && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-md shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base text-slate-900 dark:text-white">Resolver viaje impago</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatMonto(viajeAResolver.impagoMonto ?? viajeAResolver.precio)} · Móvil #
                  {viajeAResolver.chofer?.numeroChofer}
                </p>
              </div>
              <button
                onClick={() => setViajeAResolver(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              {OPCIONES_RESOLUCION.map((op) => (
                <button
                  key={op.value}
                  type="button"
                  onClick={() => setResolucion(op.value)}
                  className={`w-full p-3 rounded-xl border text-left transition-all ${
                    resolucion === op.value
                      ? 'border-slate-900 dark:border-white bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'
                  }`}
                >
                  <p className="text-sm font-bold flex items-center gap-1.5">
                    {op.value === 'PERDIDA' ? <Ban className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                    {op.titulo}
                  </p>
                  <p
                    className={`text-[11px] mt-0.5 ${
                      resolucion === op.value ? 'opacity-80' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {op.detalle}
                  </p>
                </button>
              ))}
            </div>

            {resolucion && resolucion !== 'PERDIDA' && (
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Monto cobrado</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={montoCobrado}
                  onChange={(e) => setMontoCobrado(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-400"
                />
                <p className="text-[10px] text-slate-500">Si pagó solo una parte, poné lo que efectivamente se cobró.</p>
              </div>
            )}

            <textarea
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder="Nota (opcional)"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-400"
            />

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setViajeAResolver(null)}
                className="flex-1 py-3 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmarResolucion}
                disabled={!resolucion || guardando}
                className="flex-2 py-3 px-4 bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs rounded-xl disabled:opacity-50"
              >
                {guardando ? 'Guardando...' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
