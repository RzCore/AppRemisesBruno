'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeftRight, Car, Clock, MapPin, MapPin as LocationIcon, Phone, X } from 'lucide-react';
import { buildGoogleMapsUrl, isSharedLocationText } from '@/lib/mapsLinkUtils';

interface EnCursoTabProps {
  filteredEnCurso: any[];
  paginatedEnCurso: any[];
  ahoraMs: number;
  formatearDuracionMs: (ms: number) => string;
  onAbrirDetalleViaje: (viaje: any) => void;
  onAbrirModalReasignar: (viaje: any) => void;
  onCancelarViaje: (id: string) => void;
  renderPagination: (total: number) => ReactNode;
}

export default function EnCursoTab({
  filteredEnCurso,
  paginatedEnCurso,
  ahoraMs,
  formatearDuracionMs,
  onAbrirDetalleViaje,
  onAbrirModalReasignar,
  onCancelarViaje,
  renderPagination,
}: EnCursoTabProps) {
  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-gray-900">Viajes en Curso ({filteredEnCurso.length})</h3>
      </div>
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="overflow-auto max-h-[68vh]">
          <table className="w-full text-left text-sm divide-y divide-gray-200 table-auto lg:table-fixed">
            <thead className="bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wider sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(229,231,235,1)]">
              <tr>
                <th className="px-3 sm:px-4 py-3 w-36 lg:w-[15%]">Cliente</th>
                <th className="px-3 sm:px-4 py-3 min-w-[130px] lg:w-[22%]">Origen</th>
                <th className="px-3 sm:px-4 py-3 min-w-[130px] lg:w-[22%]">Destino</th>
                <th className="px-3 sm:px-4 py-3 w-32 lg:w-[13%]">Chofer</th>
                <th className="px-3 sm:px-4 py-3 w-32 lg:w-[12%]">Vehículo</th>
                <th className="px-3 sm:px-4 py-3 w-28 lg:w-[8%]">Estado</th>
                <th className="px-3 sm:px-4 py-3 w-20 lg:w-[6%]">Hora</th>
                <th className="px-3 sm:px-4 py-3 w-36 lg:w-[12%] text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {filteredEnCurso.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-gray-500">
                    <Car className="h-8 w-8 mx-auto mb-2 text-gray-400" />
                    <p className="font-semibold text-gray-700">No hay viajes en curso en este momento</p>
                    <p className="text-xs text-gray-400 mt-1">Los viajes aceptados por los choferes aparecerán aquí.</p>
                  </td>
                </tr>
              ) : (
                paginatedEnCurso.map((viaje) => {
                  const pedidoMs = new Date(viaje.createdAt || viaje.rawFecha || Date.now()).getTime();
                  const duracionLive = formatearDuracionMs(ahoraMs - pedidoMs);
                  return (
                    <tr
                      key={viaje.id}
                      onClick={() => onAbrirDetalleViaje(viaje)}
                      className="hover:bg-gray-50 cursor-pointer transition-colors"
                      title="Clic para ver detalle y tiempos del viaje"
                    >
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
                        <div className="text-xs text-gray-500 flex items-center space-x-1.5 mt-0.5">
                          <span className="truncate">{viaje.telefono}</span>
                          {viaje.telefono && viaje.telefono !== 'S/N' && (
                            <a
                              href={`https://wa.me/${viaje.telefono.replace(/\D/g, '')}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="text-emerald-600 hover:text-emerald-800 text-[10px] font-bold"
                              title="Enviar WhatsApp"
                            >
                              WA
                            </a>
                          )}
                        </div>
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
                        <div className="text-xs sm:text-sm font-medium text-gray-900 truncate" title={viaje.chofer}>
                          {viaje.chofer}
                        </div>
                      </td>
                      <td className="px-3 sm:px-4 py-3">
                        <div className="text-xs font-semibold text-gray-900 truncate" title={viaje.vehiculo}>
                          {viaje.vehiculo}
                        </div>
                      </td>
                      <td className="px-3 sm:px-4 py-3">
                        <span className="inline-flex px-2 py-0.5 text-xs font-semibold rounded-full bg-green-100 text-green-800 whitespace-nowrap">
                          {viaje.estado}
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
                        <div className="flex flex-wrap gap-1.5 justify-end items-center">
                          <Link
                            href="/coordinador/mapa"
                            className="px-2 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded text-xs font-semibold border border-blue-200 transition-colors inline-flex items-center space-x-1"
                            title="Rastrear chofer en el mapa en tiempo real"
                          >
                            <MapPin className="h-3 w-3" />
                            <span>Mapa</span>
                          </Link>

                          <button
                            type="button"
                            onClick={() => onAbrirModalReasignar(viaje)}
                            className="px-2 py-1 bg-amber-50 text-amber-700 hover:bg-amber-100 rounded text-xs font-semibold border border-amber-200 transition-colors inline-flex items-center space-x-1"
                            title="Reasignar en caliente a otro móvil por desperfecto mecánico, pinchadura o demora"
                          >
                            <ArrowLeftRight className="h-3 w-3" />
                            <span>Reasignar</span>
                          </button>

                          {viaje.telefono && viaje.telefono !== 'S/N' && (
                            <a
                              href={`tel:${viaje.telefono}`}
                              className="p-1 text-gray-500 hover:text-green-600 rounded hover:bg-green-50 transition-colors border border-gray-200 hover:border-green-300"
                              title={`Llamar cliente (${viaje.telefono})`}
                            >
                              <Phone className="h-3.5 w-3.5" />
                            </a>
                          )}

                          <button
                            type="button"
                            onClick={() => onCancelarViaje(viaje.id)}
                            className="px-2 py-1 bg-red-50 text-red-700 hover:bg-red-100 rounded text-xs font-semibold border border-red-200 transition-colors inline-flex items-center space-x-1"
                            title="Cancelar viaje (por solicitud del cliente o fuerza mayor)"
                          >
                            <X className="h-3 w-3" />
                            <span>Cancelar</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {renderPagination(filteredEnCurso.length)}
      </div>
    </div>
  );
}
