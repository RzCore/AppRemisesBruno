'use client';

import { AlertCircle, Loader2, X, Zap } from 'lucide-react';

interface DespachoLotesModalProps {
  open: boolean;
  onClose: () => void;
  isLoadingBatch: boolean;
  batchResult: any;
  isApplyingBatch: boolean;
  onAplicarLote: () => void;
}

export default function DespachoLotesModal({
  open,
  onClose,
  isLoadingBatch,
  batchResult,
  isApplyingBatch,
  onAplicarLote,
}: DespachoLotesModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl border border-gray-100 overflow-hidden my-8 animate-in fade-in zoom-in-95 duration-200">
        <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 p-6 text-white flex justify-between items-center">
          <div>
            <h3 className="text-xl font-bold flex items-center space-x-2">
              <Zap className="h-6 w-6 fill-current text-amber-200" />
              <span>Despacho Óptimo por Lotes</span>
            </h3>
            <p className="text-xs text-amber-100 mt-1">
              Algoritmo Global de Asignación Bipartita (Kuhn-Munkres / Uber-style)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full hover:bg-white/20 text-white transition-colors"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {isLoadingBatch ? (
            <div className="py-12 text-center text-gray-500 space-y-3">
              <Loader2 className="h-10 w-10 text-orange-500 animate-spin mx-auto" />
              <p className="font-semibold text-gray-800 text-base">Optimizando matriz de emparejamiento...</p>
              <p className="text-xs text-gray-400">
                Calculando distancias geodésicas, paradas FIFO y equidad de ingresos.
              </p>
            </div>
          ) : !batchResult || !batchResult.matches || batchResult.matches.length === 0 ? (
            <div className="py-10 text-center text-gray-500">
              <AlertCircle className="h-10 w-10 text-amber-500 mx-auto mb-2" />
              <p className="font-bold text-gray-800 text-base">No hay asignaciones automáticas disponibles</p>
              <p className="text-xs text-gray-500 mt-1">
                {batchResult?.message || 'Asegúrese de tener viajes pendientes y choferes conectados.'}
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-center">
                  <span className="text-xs text-amber-800 font-semibold block">Emparejamientos</span>
                  <span className="text-2xl font-black text-amber-600">{batchResult.matches.length}</span>
                </div>
                <div className="p-3 bg-blue-50 rounded-xl border border-blue-200 text-center">
                  <span className="text-xs text-blue-800 font-semibold block">Viajes en Cola</span>
                  <span className="text-2xl font-black text-blue-600">{batchResult.totalViajes}</span>
                </div>
                <div className="p-3 bg-green-50 rounded-xl border border-green-200 text-center">
                  <span className="text-xs text-green-800 font-semibold block">Choferes Libres</span>
                  <span className="text-2xl font-black text-green-600">{batchResult.totalChoferes}</span>
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Asignaciones Optimizadas Sugeridas
                </h4>
                {batchResult.matches.map((m: any, idx: number) => (
                  <div
                    key={idx}
                    className="p-3.5 bg-gray-50 rounded-xl border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <p className="font-bold text-gray-900 text-sm">
                        {m.viaje.clienteNombre || 'Pasajero'}
                      </p>
                      <p className="text-gray-600">
                        <strong>Origen:</strong> {m.viaje.origen}
                      </p>
                      <p className="text-gray-600">
                        <strong>Destino:</strong> {m.viaje.destino}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="font-bold text-orange-700 text-sm block">
                        🚖 {m.chofer.nombre} {m.chofer.apellido}
                      </span>
                      <span className="text-gray-500 text-[11px] block">
                        {m.chofer.vehiculo
                          ? `${m.chofer.vehiculo.marca} (${m.chofer.vehiculo.patente})`
                          : 'Auto Propio'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="flex justify-end space-x-3 pt-3 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-50 font-medium text-sm transition-colors"
            >
              Cerrar
            </button>
            {batchResult && batchResult.matches?.length > 0 && (
              <button
                type="button"
                onClick={onAplicarLote}
                disabled={isApplyingBatch}
                className="flex-1 bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-600 hover:to-orange-700 text-white py-2.5 px-5 rounded-xl font-bold transition-all flex items-center justify-center space-x-2 disabled:opacity-50 text-sm shadow-lg hover:shadow-orange-200 cursor-pointer"
              >
                {isApplyingBatch ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Despachando flota...</span>
                  </>
                ) : (
                  <>
                    <Zap className="h-4 w-4 fill-current" />
                    <span>Confirmar y Despachar Lote ({batchResult.matches.length} Viajes)</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
