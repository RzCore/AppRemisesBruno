'use client';

import { useState } from 'react';
import { ListOrdered, X, ChevronUp, ChevronDown, Save, RefreshCw, ArrowDown01 } from 'lucide-react';
import toast from 'react-hot-toast';
import { coordinadorDashboardService } from '@/lib/api';

interface ChoferTabla {
  id: string;
  nombre: string;
  numeroChofer: string;
  patente: string | null;
  ocupado: boolean;
  enPausa: boolean;
}

/**
 * Apartado para que la central acomode a mano el orden de la tabla de choferes libres.
 * Pensado para el arranque (cuando todos se conectan a la vez, en cualquier orden).
 * Después la tabla sigue con sus reglas: quien termina un viaje o se conecta entra al final.
 */
export default function OrdenTablaChoferesModal({ className }: { className?: string }) {
  const [abierto, setAbierto] = useState(false);
  const [libres, setLibres] = useState<ChoferTabla[]>([]);
  const [ocupados, setOcupados] = useState<ChoferTabla[]>([]);
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [cambios, setCambios] = useState(false);

  const aplicar = (data: ChoferTabla[]) => {
    setLibres(data.filter((c) => !c.ocupado));
    setOcupados(data.filter((c) => c.ocupado));
    setCambios(false);
  };

  const cargar = async () => {
    setCargando(true);
    const res = await coordinadorDashboardService.obtenerTablaChoferes();
    setCargando(false);
    if (!res.success || !Array.isArray(res.data)) return void toast.error(res.message || 'No se pudo cargar la tabla');
    aplicar(res.data);
  };

  const abrir = () => {
    setAbierto(true);
    cargar();
  };

  const mover = (desde: number, hasta: number) => {
    if (hasta < 0 || hasta >= libres.length || desde === hasta) return;
    const copia = [...libres];
    const [item] = copia.splice(desde, 1);
    copia.splice(hasta, 0, item);
    setLibres(copia);
    setCambios(true);
  };

  const ordenarPorNumero = () => {
    const num = (c: ChoferTabla) => {
      const n = parseInt(String(c.numeroChofer).replace(/\D/g, ''), 10);
      return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
    };
    setLibres([...libres].sort((a, b) => num(a) - num(b)));
    setCambios(true);
  };

  const guardar = async () => {
    if (!libres.length) return;
    setGuardando(true);
    const res = await coordinadorDashboardService.guardarOrdenTablaChoferes(libres.map((c) => c.id));
    setGuardando(false);
    if (!res.success || !Array.isArray(res.data)) return void toast.error(res.message || 'No se pudo guardar el orden');
    toast.success(res.message || 'Tabla ordenada');
    aplicar(res.data);
  };

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        className={
          className ||
          'w-full bg-orange-600 text-white px-4 py-2.5 rounded-xl flex items-center space-x-3 hover:bg-orange-700 transition-colors shadow-sm font-medium text-sm'
        }
      >
        <ListOrdered className="h-4 w-4" />
        <span>Ordenar tabla de choferes</span>
      </button>

      {abierto && (
        <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4" onClick={() => setAbierto(false)}>
          <div
            className="w-full max-w-lg bg-white rounded-2xl shadow-2xl flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 pb-3 flex items-center justify-between border-b border-gray-100">
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <ListOrdered className="h-5 w-5 text-orange-600" />
                Orden de la tabla
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cargar}
                  disabled={cargando || guardando}
                  className="p-1.5 text-gray-500 hover:text-gray-700 disabled:opacity-40"
                  title="Recargar"
                >
                  <RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />
                </button>
                <button type="button" onClick={() => setAbierto(false)} className="text-gray-400 hover:text-gray-600" aria-label="Cerrar">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="px-5 pt-3 text-xs text-gray-600 space-y-1">
              <p>
                Acomodá a los choferes en el orden en que tienen que recibir viajes. El #1 recibe el próximo viaje.
              </p>
              <p className="text-gray-500">
                Solo aparecen los choferes <strong>conectados y libres</strong>. Si falta alguno, pedile que abra la app e
                inicie el turno, y tocá recargar.
              </p>
            </div>

            <div className="px-5 py-3 overflow-y-auto flex-1 space-y-1.5">
              {cargando && !libres.length && <p className="text-sm text-gray-500 py-6 text-center">Cargando…</p>}
              {!cargando && !libres.length && (
                <p className="text-sm text-gray-500 py-6 text-center">No hay choferes conectados y libres.</p>
              )}

              {libres.map((c, i) => (
                <div
                  key={c.id}
                  className="flex items-center gap-2 p-2 rounded-xl border border-gray-200 bg-gray-50"
                >
                  <span className="w-9 text-center text-sm font-black text-orange-700">#{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900 truncate">
                      {c.nombre}
                      {c.enPausa && (
                        <span className="ml-1.5 text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                          EN PAUSA
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-gray-500">
                      Chofer N° {c.numeroChofer || '—'}
                      {c.patente ? ` · ${c.patente}` : ''}
                    </p>
                  </div>
                  <select
                    value={i}
                    onChange={(e) => mover(i, Number(e.target.value))}
                    className="text-xs border border-gray-300 rounded-lg px-1.5 py-1 bg-white"
                    title="Mover a la posición"
                  >
                    {libres.map((_, pos) => (
                      <option key={pos} value={pos}>
                        #{pos + 1}
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-col">
                    <button
                      type="button"
                      onClick={() => mover(i, i - 1)}
                      disabled={i === 0}
                      className="p-0.5 text-gray-500 hover:text-gray-900 disabled:opacity-20"
                      aria-label="Subir"
                    >
                      <ChevronUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => mover(i, i + 1)}
                      disabled={i === libres.length - 1}
                      className="p-0.5 text-gray-500 hover:text-gray-900 disabled:opacity-20"
                      aria-label="Bajar"
                    >
                      <ChevronDown className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}

              {ocupados.length > 0 && (
                <div className="pt-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1.5">
                    En viaje ({ocupados.length}) — vuelven al final de la tabla al terminar
                  </p>
                  {ocupados.map((c) => (
                    <p key={c.id} className="text-xs text-gray-500 py-0.5">
                      {c.nombre} · N° {c.numeroChofer || '—'}
                    </p>
                  ))}
                </div>
              )}
            </div>

            <div className="p-5 pt-3 border-t border-gray-100 flex gap-2">
              <button
                type="button"
                onClick={ordenarPorNumero}
                disabled={libres.length < 2 || guardando}
                className="px-3 py-2.5 rounded-xl border border-gray-300 text-gray-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-gray-50 disabled:opacity-40"
                title="Ordenar por número de chofer, de menor a mayor"
              >
                <ArrowDown01 className="h-4 w-4" />
                Por N° de chofer
              </button>
              <button
                type="button"
                onClick={guardar}
                disabled={!cambios || guardando || !libres.length}
                className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-40"
              >
                <Save className="h-4 w-4" />
                {guardando ? 'Guardando…' : 'Guardar orden'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
