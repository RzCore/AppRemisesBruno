'use client';

import type { ReactNode } from 'react';
import { Calendar, Pencil, Trash2 } from 'lucide-react';
import { getArtColorClasses } from '@/lib/artColorUtils';

interface ReservadosTabProps {
  filteredReservas: any[];
  paginatedReservas: any[];
  onAbrirEditarReserva: (reserva: any) => void;
  onEliminarReserva: (reserva: any) => void;
  renderPagination: (total: number) => ReactNode;
}

export default function ReservadosTab({
  filteredReservas,
  paginatedReservas,
  onAbrirEditarReserva,
  onEliminarReserva,
  renderPagination,
}: ReservadosTabProps) {
  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-gray-900">Viajes Reservados ({filteredReservas.length})</h3>
      </div>
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="overflow-auto max-h-[68vh]">
          <table className="w-full text-left text-sm divide-y divide-gray-200 table-auto lg:table-fixed">
            <thead className="bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wider sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(229,231,235,1)]">
              <tr>
                <th className="px-3 sm:px-4 py-3 w-40 lg:w-[18%]">Cliente</th>
                <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[22%]">Origen</th>
                <th className="px-3 sm:px-4 py-3 min-w-[140px] lg:w-[22%]">Destino</th>
                <th className="px-3 sm:px-4 py-3 w-28 lg:w-[12%]">Fecha</th>
                <th className="px-3 sm:px-4 py-3 w-20 lg:w-[8%]">Hora</th>
                <th className="px-3 sm:px-4 py-3 w-24 lg:w-[8%]">Tipo / Chofer</th>
                <th className="px-3 sm:px-4 py-3 w-28 lg:w-[10%] text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {filteredReservas.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-gray-500">
                    <Calendar className="h-8 w-8 mx-auto mb-2 text-gray-400" />
                    <p className="font-semibold text-gray-700">No hay reservas programadas</p>
                    <p className="text-xs text-gray-400 mt-1">Los viajes agendados con anticipación aparecerán aquí.</p>
                  </td>
                </tr>
              ) : (
                paginatedReservas.map((reserva) => (
                  <tr
                    key={reserva.id}
                    className={`hover:bg-gray-50 transition-colors ${
                      reserva.isViajeArt ? 'bg-amber-50/40 border-l-4 border-l-amber-500' : ''
                    }`}
                  >
                    <td className="px-3 sm:px-4 py-3 font-medium text-gray-900 text-xs sm:text-sm">
                      <div>{reserva.cliente}</div>
                      {reserva.telefono && <div className="text-xs text-gray-500">{reserva.telefono}</div>}
                      {reserva.isViajeArt &&
                        (() => {
                          const artColors = getArtColorClasses(reserva.artNombre);
                          return (
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${artColors.badge}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${artColors.dot}`} />
                                {reserva.artNombre || 'ART'}
                              </span>
                              {reserva.numeroSiniestro && (
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${artColors.siniestro}`}>
                                  Sin: {reserva.numeroSiniestro}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                    </td>
                    <td className="px-3 sm:px-4 py-3 text-xs sm:text-sm text-gray-900">{reserva.origen}</td>
                    <td className="px-3 sm:px-4 py-3 text-xs sm:text-sm text-gray-900">{reserva.destino}</td>
                    <td className="px-3 sm:px-4 py-3 text-xs text-gray-600">{reserva.fecha}</td>
                    <td className="px-3 sm:px-4 py-3 text-xs font-mono">
                      {reserva.isViajeArt ? (
                        <div className="flex flex-col gap-1">
                          <span className="font-black text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300 inline-block w-fit">
                            🚗 Salida: {reserva.horaSalidaChofer || reserva.hora} hs
                          </span>
                          {reserva.horaTurno && (
                            <span className="font-bold text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded border border-emerald-300 inline-block w-fit">
                              🏥 Turno: {reserva.horaTurno} hs
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-col gap-1">
                          <span className="text-gray-800 font-semibold">{reserva.hora}</span>
                          {reserva.horaDisparoAutomatico && (
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border w-fit ${
                                (reserva.anticipacionMinutos || 15) > 15
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-slate-50 text-slate-600 border-slate-200'
                              }`}
                              title={`El sistema disparará el viaje automáticamente a las ${reserva.horaDisparoAutomatico} hs (${reserva.anticipacionMinutos || 15} min antes)`}
                            >
                              ⚡ Auto: {reserva.horaDisparoAutomatico} hs
                              {reserva.disparoDiaAnterior ? ' (día ant.)' : ''}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-3 sm:px-4 py-3">
                      {reserva.isViajeArt ? (
                        <div className="flex flex-col gap-1">
                          <span className="inline-flex px-2 py-0.5 text-[11px] font-black rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 w-fit">
                            🏢 ART Asignado
                          </span>
                          {reserva.chofer && (
                            <span className="text-[11px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200 w-fit">
                              Móvil #{reserva.chofer.numeroChofer || ''} {reserva.chofer.nombre}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-col gap-1">
                          <span className="inline-flex px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-800 w-fit">
                            {reserva.tipo}
                          </span>
                          {reserva.chofer && (
                            <span
                              className="inline-flex items-center px-1.5 py-0.5 text-[11px] font-bold rounded bg-purple-50 text-purple-800 border border-purple-200 w-fit"
                              title={reserva.chofer.telefono ? `Tel: ${reserva.chofer.telefono}` : undefined}
                            >
                              🚕 {reserva.chofer.numeroChofer ? `#${reserva.chofer.numeroChofer} · ` : ''}
                              {reserva.chofer.nombre} {reserva.chofer.apellido || ''}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-3 sm:px-4 py-3 text-right whitespace-nowrap">
                      {reserva.isViajeArt ? (
                        <span className="text-[11px] text-gray-400 italic">Gestión Dueño</span>
                      ) : (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onAbrirEditarReserva(reserva)}
                            className="p-1.5 text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200 transition-colors"
                            title="Editar reserva"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEliminarReserva(reserva)}
                            className="p-1.5 text-red-600 hover:text-red-800 bg-red-50 hover:bg-red-100 rounded-lg border border-red-200 transition-colors"
                            title="Eliminar reserva"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {renderPagination(filteredReservas.length)}
      </div>
    </div>
  );
}
