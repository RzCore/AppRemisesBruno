'use client';

import { useEffect, useState } from 'react';
import { Car, Clock, Loader2, MapPin, X } from 'lucide-react';
import { coordinadorDashboardService } from '@/lib/api';

interface Props {
  chofer: any;
  /** Viajes asignados al chofer que siguen abiertos (aceptados, en camino, en curso), ya mapeados por el dashboard. */
  viajesActivos: any[];
  /** Reservas asignadas al chofer, ya mapeadas por el dashboard. */
  reservas: any[];
  onClose: () => void;
}

const formatearHora = (fecha: string | Date | null | undefined) =>
  fecha ? new Date(fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '';

const ESTADO_BADGE: Record<string, string> = {
  ACEPTADO: 'bg-indigo-100 text-indigo-800',
  EN_CAMINO: 'bg-amber-100 text-amber-800',
  EN_CURSO: 'bg-blue-100 text-blue-800',
  COMPLETADO: 'bg-green-100 text-green-800',
  CANCELADO: 'bg-gray-200 text-gray-700',
  IMPAGO: 'bg-red-100 text-red-800',
};

const ESTADO_TEXTO: Record<string, string> = {
  ACEPTADO: 'Asignado',
  EN_CAMINO: 'En camino',
  EN_CURSO: 'En viaje',
  COMPLETADO: 'Finalizado',
  CANCELADO: 'Anulado',
  IMPAGO: 'Impago',
};

function FilaViaje({ v, fecha, hora, estado }: { v: any; fecha: string; hora: string; estado?: string }) {
  return (
    <li className="p-3 rounded-xl border border-gray-200 bg-white text-xs space-y-1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-bold text-gray-900 truncate">{v.cliente || 'S/N'}</span>
          {v.tipoServicio === 'ENVIO' ? (
            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-orange-100 text-orange-900 border border-orange-300 shrink-0">
              📦 Envío
            </span>
          ) : v.tipoServicio === 'MANDADO' ? (
            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-fuchsia-100 text-fuchsia-900 border border-fuchsia-300 shrink-0">
              🛍️ Mandado
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
              🚕 Viaje
            </span>
          )}
        </div>
        <span className="flex items-center gap-1.5 shrink-0">
          <span className="text-gray-500">
            {fecha} {hora}
          </span>
          {estado && (
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${ESTADO_BADGE[estado] || 'bg-gray-100 text-gray-700'}`}>
              {ESTADO_TEXTO[estado] || estado}
            </span>
          )}
        </span>
      </div>
      <div className="flex items-start gap-1 text-gray-600">
        <MapPin className="h-3.5 w-3.5 text-green-600 shrink-0 mt-px" />
        <span>{v.origen}</span>
      </div>
      {v.destino && (
        <div className="flex items-start gap-1 text-gray-600">
          <MapPin className="h-3.5 w-3.5 text-red-500 shrink-0 mt-px" />
          <span>{v.destino}</span>
        </div>
      )}
      {v.precio ? <div className="text-right font-semibold text-gray-800">${Number(v.precio).toLocaleString('es-AR')}</div> : null}
    </li>
  );
}

/** Todos los viajes de un chofer: los abiertos, sus reservas y los que cerró hoy. */
export default function ChoferViajesModal({ chofer, viajesActivos, reservas, onClose }: Props) {
  const [cerradosHoy, setCerradosHoy] = useState<any[]>([]);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vigente = true;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    setCargando(true);
    coordinadorDashboardService
      .getViajesHistorial({ choferId: chofer.id, fechaDesde: hoy.toISOString(), limit: 200 })
      .then((res) => {
        if (vigente) setCerradosHoy(res.success && Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => vigente && setCerradosHoy([]))
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, [chofer.id]);

  const activosOrdenados = [...viajesActivos].sort(
    (a, b) => new Date(a.rawFecha || 0).getTime() - new Date(b.rawFecha || 0).getTime()
  );
  const finalizadosHoy = cerradosHoy.filter((v) => v.estado === 'COMPLETADO');
  const recaudadoHoy = finalizadosHoy.reduce((acc, v) => acc + (Number(v.precio) || 0), 0);

  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-2xl max-h-[88vh] bg-white rounded-2xl shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between p-5 border-b border-gray-100">
          <div>
            <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
              <Car className="h-5 w-5 text-blue-600" />
              {chofer.numeroChofer ? `Móvil #${chofer.numeroChofer} · ` : ''}
              {chofer.nombre} {chofer.apellido}
            </h3>
            <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1">
              {chofer.vehiculo?.patente ? `${chofer.vehiculo.patente} · ` : ''}
              {chofer.conectadoDesde && (
                <>
                  <Clock className="h-3.5 w-3.5" /> Conectado desde las {formatearHora(chofer.conectadoDesde)} hs
                </>
              )}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-100">
              <div className="text-lg font-black text-blue-800">{activosOrdenados.length}</div>
              <div className="text-[10px] font-bold uppercase text-blue-700">Abiertos</div>
            </div>
            <div className="p-2.5 rounded-xl bg-green-50 border border-green-100">
              <div className="text-lg font-black text-green-800">{cargando ? '…' : finalizadosHoy.length}</div>
              <div className="text-[10px] font-bold uppercase text-green-700">Finalizados hoy</div>
            </div>
            <div className="p-2.5 rounded-xl bg-gray-50 border border-gray-200">
              <div className="text-lg font-black text-gray-800">
                {cargando ? '…' : `$${recaudadoHoy.toLocaleString('es-AR')}`}
              </div>
              <div className="text-[10px] font-bold uppercase text-gray-600">Facturado hoy</div>
            </div>
          </div>

          <section>
            <h4 className="text-xs font-bold uppercase text-gray-700 mb-2">Viajes abiertos ({activosOrdenados.length})</h4>
            {activosOrdenados.length === 0 ? (
              <p className="text-xs text-gray-400">No tiene viajes asignados en este momento.</p>
            ) : (
              <ul className="space-y-2">
                {activosOrdenados.map((v) => (
                  <FilaViaje key={v.id} v={v} fecha={v.fecha} hora={v.hora} estado={v.estadoRaw} />
                ))}
              </ul>
            )}
          </section>

          {reservas.length > 0 && (
            <section>
              <h4 className="text-xs font-bold uppercase text-gray-700 mb-2">Reservas asignadas ({reservas.length})</h4>
              <ul className="space-y-2">
                {reservas.map((r) => (
                  <FilaViaje key={r.id} v={r} fecha={r.fecha} hora={r.hora ? `${r.hora} hs` : ''} />
                ))}
              </ul>
            </section>
          )}

          <section>
            <h4 className="text-xs font-bold uppercase text-gray-700 mb-2">
              Cerrados hoy {cargando ? '' : `(${cerradosHoy.length})`}
            </h4>
            {cargando ? (
              <div className="flex items-center gap-2 text-xs text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
              </div>
            ) : cerradosHoy.length === 0 ? (
              <p className="text-xs text-gray-400">Todavía no cerró viajes hoy.</p>
            ) : (
              <ul className="space-y-2">
                {cerradosHoy.map((v) => (
                  <FilaViaje
                    key={v.id}
                    v={{
                      ...v,
                      cliente: v.clienteNombre || (v.cliente ? `${v.cliente.nombre} ${v.cliente.apellido}` : 'S/N'),
                    }}
                    fecha=""
                    hora={formatearHora(v.fecha)}
                    estado={v.estado}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
