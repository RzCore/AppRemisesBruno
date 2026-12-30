'use client';

import type { ReactNode } from 'react';
import { Car, CheckCircle2, Clock, MapPin as LocationIcon, X } from 'lucide-react';
import { buildGoogleMapsUrl, isSharedLocationText } from '@/lib/mapsLinkUtils';
import { getArtColorClasses } from '@/lib/artColorUtils';

interface SinAsignarArtTabProps {
  filteredSinAsignarArt: any[];
  paginatedSinAsignarArt: any[];
  onOpenAssignModalForViaje: (viaje: any) => void;
  onCancelarViaje: (id: string) => void;
  renderPagination: (total: number) => ReactNode;
}

export default function SinAsignarArtTab({
  filteredSinAsignarArt,
  paginatedSinAsignarArt,
  onOpenAssignModalForViaje,
  onCancelarViaje,
  renderPagination,
}: SinAsignarArtTabProps) {
  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <div className="flex items-center space-x-3">
          <h3 className="text-lg font-semibold text-gray-900">
            Viajes ART Sin Asignar ({filteredSinAsignarArt.length})
          </h3>
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
            Ordenados por fecha de turno
          </span>
        </div>
      </div>
      <div className="bg-white rounded-xl shadow-sm border-2 border-amber-200 overflow-hidden">
        <div className="overflow-auto max-h-[68vh]">
          <table className="w-full text-left text-sm divide-y divide-gray-200 table-auto lg:table-fixed">
            <thead className="bg-amber-50 text-xs font-semibold text-amber-900 uppercase tracking-wider sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(253,230,138,1)]">
              <tr>
                <th className="px-3 sm:px-4 py-3 w-36 lg:w-[16%]">Fecha / Turno</th>
                <th className="px-3 sm:px-4 py-3 w-44 lg:w-[20%]">Pasajero / ART</th>
                <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[24%]">Origen</th>
                <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[24%]">Destino</th>
                <th className="px-3 sm:px-4 py-3 w-32 lg:w-[16%] text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {filteredSinAsignarArt.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-gray-500">
                    <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-emerald-500" />
                    <p className="font-semibold text-gray-700">No hay viajes ART sin asignar</p>
                    <p className="text-xs text-gray-400 mt-1">Todos los traslados ART tienen móvil asignado.</p>
                  </td>
                </tr>
              ) : (
                paginatedSinAsignarArt.map((viaje) => {
                  const artColors = getArtColorClasses(viaje.artEmpresa?.nombre, viaje.artEmpresa?.id);
                  return (
                    <tr key={viaje.id} className="hover:bg-amber-50/40 transition-colors">
                      <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
                        <div className="font-bold text-gray-900 text-xs sm:text-sm">
                          {viaje.rawFecha ? new Date(viaje.rawFecha).toLocaleDateString('es-AR') : '-'}
                        </div>
                        <div className="text-[11px] font-bold text-indigo-700">
                          Turno:{' '}
                          {viaje.rawViaje?.horaTurno ||
                            (viaje.rawFecha
                              ? new Date(viaje.rawFecha).toLocaleTimeString('es-AR', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '-')}{' '}
                          hs
                        </div>
                        {viaje.rawViaje?.horaSalidaChofer && (
                          <div className="text-[10px] font-semibold text-amber-800">
                            Salida: {viaje.rawViaje.horaSalidaChofer} hs
                          </div>
                        )}
                      </td>
                      <td className="px-3 sm:px-4 py-3">
                        <div className="font-semibold text-gray-900 text-xs sm:text-sm truncate" title={viaje.cliente}>
                          {viaje.cliente}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          {viaje.artEmpresa && (
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${artColors.badge}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${artColors.dot}`} />
                              ART - {viaje.artEmpresa.nombre}
                            </span>
                          )}
                          {viaje.numeroSiniestro && (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${artColors.siniestro}`}>
                              Sin: {viaje.numeroSiniestro}
                            </span>
                          )}
                        </div>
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
                      <td className="px-3 sm:px-4 py-3 text-right">
                        {viaje.choferId ? (
                          <div className="flex flex-col items-end gap-1">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800 animate-pulse">
                              <Clock className="w-3 h-3 mr-1" />
                              {viaje.chofer} (Esperando)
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
                              className="bg-amber-600 hover:bg-amber-700 text-white px-2.5 sm:px-3 py-1.5 rounded-lg font-semibold text-xs shadow-sm transition-colors inline-flex items-center space-x-1 cursor-pointer"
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
        {renderPagination(filteredSinAsignarArt.length)}
      </div>
    </div>
  );
}
