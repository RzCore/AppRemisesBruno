'use client';

import type { ReactNode } from 'react';
import { AlertTriangle, Car, CheckCircle2, Clock, MapPin as LocationIcon, X, Zap } from 'lucide-react';
import { buildGoogleMapsUrl, isSharedLocationText } from '@/lib/mapsLinkUtils';

interface SinAsignarTabProps {
  filteredSinAsignar: any[];
  paginatedSinAsignar: any[];
  hasAlerts: boolean;
  ahoraMs: number;
  formatearDuracionMs: (ms: number) => string;
  onAbrirModalLoteOptimo: () => void;
  onOpenAssignModalForViaje: (viaje: any) => void;
  onCancelarViaje: (id: string) => void;
  renderPagination: (total: number) => ReactNode;
}

export default function SinAsignarTab({
  filteredSinAsignar,
  paginatedSinAsignar,
  hasAlerts,
  ahoraMs,
  formatearDuracionMs,
  onAbrirModalLoteOptimo,
  onOpenAssignModalForViaje,
  onCancelarViaje,
  renderPagination,
}: SinAsignarTabProps) {
  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <div className="flex items-center space-x-3">
          <h3 className="text-lg font-semibold text-gray-900">Viajes Sin Asignar ({filteredSinAsignar.length})</h3>
          {hasAlerts && (
            <div className="flex items-center space-x-1.5 bg-red-100 text-red-800 px-3 py-1 rounded-full text-xs font-medium">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Requiere atención</span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onAbrirModalLoteOptimo}
          className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-600 hover:to-orange-700 text-white px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center space-x-2 shadow-md transition-all hover:scale-[1.02] cursor-pointer"
        >
          <Zap className="h-4 w-4 fill-current" />
          <span>Despacho Óptimo por Lotes (AI / Uber)</span>
        </button>
      </div>
      <div className="bg-white rounded-xl shadow-sm border-2 border-red-200 overflow-hidden">
        <div className="overflow-auto max-h-[68vh]">
          <table className="w-full text-left text-sm divide-y divide-gray-200 table-auto lg:table-fixed">
            <thead className="bg-red-50 text-xs font-semibold text-red-700 uppercase tracking-wider sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(254,202,202,1)]">
              <tr>
                <th className="px-3 sm:px-4 py-3 w-40 lg:w-[18%]">Cliente</th>
                <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[25%]">Origen</th>
                <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[25%]">Destino</th>
                <th className="px-3 sm:px-4 py-3 w-24 lg:w-[12%]">Prioridad</th>
                <th className="px-3 sm:px-4 py-3 w-20 lg:w-[8%]">Tiempo</th>
                <th className="px-3 sm:px-4 py-3 w-32 lg:w-[12%] text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {filteredSinAsignar.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-gray-500">
                    <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-green-500" />
                    <p className="font-semibold text-gray-700">¡Todo al día! No hay viajes pendientes de asignación</p>
                    <p className="text-xs text-gray-400 mt-1">Todos los pedidos tienen móvil asignado o han concluido.</p>
                  </td>
                </tr>
              ) : (
                paginatedSinAsignar.map((viaje) => {
                  const pedidoMs = new Date(viaje.createdAt || viaje.rawFecha || Date.now()).getTime();
                  const duracionLive = formatearDuracionMs(ahoraMs - pedidoMs);
                  return (
                    <tr key={viaje.id} className="hover:bg-red-50/30 transition-colors">
                      <td className="px-3 sm:px-4 py-3">
                        <div
                          className="font-medium text-gray-900 text-xs sm:text-sm truncate flex items-center gap-1.5"
                          title={viaje.cliente}
                        >
                          <span>{viaje.cliente}</span>
                          {viaje.tipoServicio === 'ENVIO' ? (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 text-orange-900 border border-orange-300 shrink-0"
                              title={viaje.detalleEncargo || 'Envío de paquete'}
                            >
                              📦 Envío
                            </span>
                          ) : viaje.tipoServicio === 'MANDADO' ? (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-fuchsia-100 text-fuchsia-900 border border-fuchsia-300 shrink-0"
                              title={viaje.detalleEncargo || 'Mandado / compra'}
                            >
                              🛍️ Mandado
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                              🚕 Viaje
                            </span>
                          )}
                          {viaje.artEmpresa && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                              ART - {viaje.artEmpresa.nombre}
                            </span>
                          )}
                          {viaje.codigoPin && (
                            <span
                              className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-black bg-emerald-100 text-emerald-800 border border-emerald-300 shrink-0"
                              title="Código PIN dictado al chofer para abordar"
                            >
                              PIN: {viaje.codigoPin}
                            </span>
                          )}
                        </div>
                        {(viaje.rawViaje?.horaTurno || viaje.artEmpresa) && viaje.rawFecha && (
                          <div className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                            <span>
                              Turno: {new Date(viaje.rawFecha).toLocaleDateString('es-AR')}
                              {viaje.rawViaje?.horaTurno ? ` • ${viaje.rawViaje.horaTurno} hs` : ''}
                            </span>
                            {viaje.rawViaje?.horaSalidaChofer && (
                              <span className="text-indigo-600 font-semibold">
                                (Sal: {viaje.rawViaje.horaSalidaChofer})
                              </span>
                            )}
                          </div>
                        )}
                        <div className="text-xs text-gray-500 truncate mt-0.5">{viaje.telefono}</div>
                      </td>
                      <td className="px-3 sm:px-4 py-3">
                        <div className="text-xs sm:text-sm text-gray-900 line-clamp-2 leading-snug" title={viaje.origen}>
                          <LocationIcon className="h-3.5 w-3.5 mr-1 inline text-blue-500 shrink-0" />
                          {isSharedLocationText(viaje.origen, (viaje as any).origenDetallado) ? (
                            <a
                              href={buildGoogleMapsUrl(viaje.origen, (viaje as any).origenDetallado, 'search')}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="text-blue-700 hover:underline font-medium"
                              title="Abrir ubicación compartida en Google Maps"
                            >
                              {viaje.origen} <span className="text-[10px] font-bold text-blue-600">(Maps ↗)</span>
                            </a>
                          ) : (
                            <span>{viaje.origen}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 sm:px-4 py-3">
                        <div className="text-xs sm:text-sm text-gray-900 line-clamp-2 leading-snug" title={viaje.destino}>
                          <LocationIcon className="h-3.5 w-3.5 mr-1 inline text-emerald-500 shrink-0" />
                          <span>{viaje.destino}</span>
                        </div>
                      </td>
                      <td className="px-3 sm:px-4 py-3">
                        <span
                          className={`inline-flex px-2 py-0.5 text-xs font-semibold rounded-full ${
                            viaje.prioridad === 'URGENTE'
                              ? 'bg-red-100 text-red-800 animate-pulse'
                              : viaje.prioridad === 'ALTA'
                                ? 'bg-orange-100 text-orange-800'
                                : 'bg-gray-100 text-gray-800'
                          }`}
                        >
                          {viaje.prioridad}
                        </span>
                      </td>
                      <td className="px-3 sm:px-4 py-3 text-xs font-mono text-gray-600 whitespace-nowrap">
                        <div>{viaje.tiempo}</div>
                        <div className="mt-0.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                          <Clock className="h-2.5 w-2.5" />
                          {duracionLive}
                        </div>
                      </td>
                      <td onClick={(e) => e.stopPropagation()} className="px-3 sm:px-4 py-3 text-right cursor-default">
                        {viaje.choferId ? (
                          <div className="flex flex-col items-end gap-1">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800 animate-pulse">
                              <Clock className="w-3 h-3 mr-1" />
                              {viaje.chofer} (Esperando aceptación)
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onOpenAssignModalForViaje(viaje)}
                                className="text-[11px] text-gray-500 hover:text-gray-800 underline cursor-pointer"
                              >
                                Reasignar otro móvil
                              </button>
                              <button
                                type="button"
                                onClick={() => onCancelarViaje(viaje.id)}
                                className="px-2 py-0.5 bg-red-50 text-red-700 hover:bg-red-100 rounded text-[11px] font-semibold border border-red-200 transition-colors inline-flex items-center space-x-1 cursor-pointer"
                                title="Anular / eliminar viaje"
                              >
                                <X className="h-3 w-3" />
                                <span>Anular</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1.5 justify-end items-center">
                            <button
                              type="button"
                              onClick={() => onOpenAssignModalForViaje(viaje)}
                              className="bg-red-600 hover:bg-red-700 text-white px-2.5 sm:px-3 py-1.5 rounded-lg font-semibold text-xs shadow-sm transition-colors inline-flex items-center space-x-1 cursor-pointer"
                            >
                              <Car className="h-3.5 w-3.5" />
                              <span>Asignar Auto</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onCancelarViaje(viaje.id)}
                              className="px-2 py-1.5 bg-red-50 text-red-700 hover:bg-red-100 rounded-lg text-xs font-semibold border border-red-200 transition-colors inline-flex items-center space-x-1 cursor-pointer"
                              title="Anular / eliminar viaje"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Anular</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {renderPagination(filteredSinAsignar.length)}
      </div>
    </div>
  );
}
