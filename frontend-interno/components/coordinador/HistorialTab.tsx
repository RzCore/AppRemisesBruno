'use client';

import type { ReactNode } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  History,
  Loader2,
  MapPin as LocationIcon,
  Printer,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { buildGoogleMapsUrl, isSharedLocationText } from '@/lib/mapsLinkUtils';

interface HistorialTabProps {
  historialTotalCount: number;
  subTabHistorial: 'lista' | 'auditoria';
  setSubTabHistorial: (tab: 'lista' | 'auditoria') => void;
  fetchData: () => void;
  imprimirPlanillaTurno: () => void;
  exportarHistorialCSV: () => void;
  historialCompletadosCount: number;
  historialTotalRecaudado: number;
  historialCanceladosCount: number;
  historialEfectividad: number;
  historialFiltroEstado: 'TODOS' | 'COMPLETADO' | 'CANCELADO';
  setHistorialFiltroEstado: (estado: 'TODOS' | 'COMPLETADO' | 'CANCELADO') => void;
  viajesHistorial: any[];
  filtroFecha: string;
  setFiltroFecha: (f: string) => void;
  historialFiltroFecha: 'hoy' | 'semana' | 'mes' | 'todos';
  setHistorialFiltroFecha: (f: 'hoy' | 'semana' | 'mes' | 'todos') => void;
  filteredHistorial: any[];
  paginatedHistorial: any[];
  onAbrirDetalleViaje: (viaje: any) => void;
  onRepetirViaje: (viaje: any) => void;
  renderPagination: (total: number) => ReactNode;
  auditoriaData: any;
  loadingAuditoria: boolean;
  filtroCanceladoPor: 'TODOS' | 'CLIENTE' | 'CHOFER' | 'COORDINADOR';
  setFiltroCanceladoPor: (f: 'TODOS' | 'CLIENTE' | 'CHOFER' | 'COORDINADOR') => void;
  filteredAuditoriaViajes: any[];
  paginatedAuditoriaViajes: any[];
  auditoriaAppChoferes: any[];
}

export default function HistorialTab({
  historialTotalCount,
  subTabHistorial,
  setSubTabHistorial,
  fetchData,
  imprimirPlanillaTurno,
  exportarHistorialCSV,
  historialCompletadosCount,
  historialTotalRecaudado,
  historialCanceladosCount,
  historialEfectividad,
  historialFiltroEstado,
  setHistorialFiltroEstado,
  viajesHistorial,
  filtroFecha,
  setFiltroFecha,
  historialFiltroFecha,
  setHistorialFiltroFecha,
  filteredHistorial,
  paginatedHistorial,
  onAbrirDetalleViaje,
  onRepetirViaje,
  renderPagination,
  auditoriaData,
  loadingAuditoria,
  filtroCanceladoPor,
  setFiltroCanceladoPor,
  filteredAuditoriaViajes,
  paginatedAuditoriaViajes,
  auditoriaAppChoferes,
}: HistorialTabProps) {
  return (
    <div>
      {/* Header de la pestaña con filtros y botones */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-4">
        <div>
          <h3 className="text-lg font-bold text-gray-900 flex items-center space-x-2">
            <span>Viajes Finalizados y Anulados</span>
            <span className="text-sm font-semibold text-gray-500 bg-gray-100 px-2.5 py-0.5 rounded-full">
              {historialTotalCount} {historialTotalCount === 1 ? 'viaje' : 'viajes'}
            </span>
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Auditoría operativa de viajes completados y cancelaciones de la agencia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Switcher de Sub-pestaña */}
          <div className="flex items-center space-x-1 bg-gray-100 p-1 rounded-lg border border-gray-200">
            <button
              type="button"
              onClick={() => setSubTabHistorial('lista')}
              className={`px-3 py-1 rounded text-xs font-bold transition-all ${
                subTabHistorial === 'lista'
                  ? 'bg-white text-gray-900 shadow-sm border border-gray-200'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              📋 Planilla de Viajes
            </button>
            <button
              type="button"
              onClick={() => setSubTabHistorial('auditoria')}
              className={`px-3 py-1 rounded text-xs font-bold transition-all flex items-center space-x-1 ${
                subTabHistorial === 'auditoria'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'text-rose-700 hover:bg-rose-50'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>Auditoría Cancelaciones</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              fetchData();
              toast.success('Historial actualizado');
            }}
            className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold rounded-lg flex items-center space-x-1.5 transition-colors border border-gray-200"
            title="Refrescar datos del historial"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Actualizar</span>
          </button>

          <button
            type="button"
            onClick={imprimirPlanillaTurno}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center space-x-1.5 transition-colors shadow-sm"
            title="Imprimir planilla física del turno para archivo de la remisería"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir Planilla</span>
          </button>

          <button
            type="button"
            onClick={exportarHistorialCSV}
            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center space-x-1.5 transition-colors shadow-sm"
            title="Descargar listado en planilla CSV/Excel"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exportar CSV</span>
          </button>
        </div>
      </div>

      {subTabHistorial === 'lista' ? (
        <>
          {/* Tarjetas resumen KPI */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5 shrink-0">
            <div className="bg-white p-3.5 rounded-xl border border-emerald-200 shadow-sm bg-gradient-to-br from-white to-emerald-50/40">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-800">Finalizados</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-bold text-emerald-700 mt-1">{historialCompletadosCount}</div>
              <p className="text-[11px] font-medium text-emerald-600 mt-0.5">
                ${historialTotalRecaudado.toLocaleString()} facturado
              </p>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-rose-200 shadow-sm bg-gradient-to-br from-white to-rose-50/40">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-rose-800">Anulados</span>
                <XCircle className="h-4 w-4 text-rose-600" />
              </div>
              <div className="text-2xl font-bold text-rose-700 mt-1">{historialCanceladosCount}</div>
              <p className="text-[11px] font-medium text-rose-600 mt-0.5">
                {historialTotalCount > 0 ? Math.round((historialCanceladosCount / historialTotalCount) * 100) : 0}% cancelaciones
              </p>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-blue-200 shadow-sm bg-gradient-to-br from-white to-blue-50/40">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-blue-800">Efectividad</span>
                <TrendingUp className="h-4 w-4 text-blue-600" />
              </div>
              <div className="text-2xl font-bold text-blue-700 mt-1">{historialEfectividad}%</div>
              <p className="text-[11px] font-medium text-blue-600 mt-0.5">Viajes concretados</p>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-gray-200 shadow-sm bg-gradient-to-br from-white to-gray-50">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-700">Total Período</span>
                <History className="h-4 w-4 text-gray-500" />
              </div>
              <div className="text-2xl font-bold text-gray-900 mt-1">{historialTotalCount}</div>
              <p className="text-[11px] font-medium text-gray-500 mt-0.5">Procesados en la vista</p>
            </div>
          </div>

          {/* Subfiltros de Estado y Rango de Fecha */}
          <div className="bg-white p-3 rounded-xl border border-gray-200 shadow-sm mb-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3 shrink-0">
            {/* Filtro por Estado */}
            <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 md:pb-0">
              <span className="text-xs font-semibold text-gray-500 mr-1 shrink-0">Estado:</span>
              <button
                type="button"
                onClick={() => setHistorialFiltroEstado('TODOS')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                  historialFiltroEstado === 'TODOS'
                    ? 'bg-gray-900 text-white shadow-sm'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                Todos ({viajesHistorial.length})
              </button>
              <button
                type="button"
                onClick={() => setHistorialFiltroEstado('COMPLETADO')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center space-x-1 shrink-0 ${
                  historialFiltroEstado === 'COMPLETADO'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                }`}
              >
                <CheckCircle2 className="h-3 w-3" />
                <span>Finalizados ({viajesHistorial.filter((v) => v.estadoRaw === 'COMPLETADO').length})</span>
              </button>
              <button
                type="button"
                onClick={() => setHistorialFiltroEstado('CANCELADO')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center space-x-1 shrink-0 ${
                  historialFiltroEstado === 'CANCELADO'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                }`}
              >
                <XCircle className="h-3 w-3" />
                <span>Anulados ({viajesHistorial.filter((v) => v.estadoRaw === 'CANCELADO').length})</span>
              </button>
            </div>

            {/* Filtro por Período de Fecha */}
            <div className="flex items-center space-x-1 overflow-x-auto">
              <span className="text-xs font-semibold text-gray-500 mr-1 shrink-0">Fecha:</span>
              {filtroFecha && (
                <span className="px-2.5 py-1 rounded-md text-xs font-bold bg-indigo-100 text-indigo-800 border border-indigo-200 shrink-0">
                  {filtroFecha.split('-').reverse().join('/')}
                </span>
              )}
              {(
                [
                  { id: 'hoy', label: 'Hoy' },
                  { id: 'semana', label: '7 días' },
                  { id: 'mes', label: 'Este mes' },
                  { id: 'todos', label: 'Histórico' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setFiltroFecha('');
                    setHistorialFiltroFecha(f.id);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors shrink-0 ${
                    !filtroFecha && historialFiltroFecha === f.id
                      ? 'bg-blue-600 text-white font-bold'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tabla de Viajes Finalizados y Anulados */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="overflow-auto max-h-[68vh]">
              <table className="w-full text-left text-sm divide-y divide-gray-200 table-auto">
                <thead className="bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wider sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(229,231,235,1)]">
                  <tr>
                    <th className="px-3 sm:px-4 py-3 min-w-[95px] w-24">Fecha / Hora</th>
                    <th className="px-3 sm:px-4 py-3 min-w-[130px] w-36">Cliente</th>
                    <th className="px-3 sm:px-4 py-3 min-w-[150px]">Origen</th>
                    <th className="px-3 sm:px-4 py-3 min-w-[150px]">Destino</th>
                    <th className="px-3 sm:px-4 py-3 min-w-[140px] w-40">Chofer / Móvil</th>
                    <th className="px-3 sm:px-4 py-3 min-w-[90px] w-28">Tarifa / Pago</th>
                    <th className="px-3 sm:px-4 py-3 min-w-[95px] w-28 text-center">Estado</th>
                    <th className="px-3 sm:px-4 py-3 min-w-[140px]">Detalle / Motivo</th>
                    <th className="px-3 sm:px-4 py-3 min-w-[110px] w-28 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {filteredHistorial.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-12 text-center text-gray-500">
                        <FileText className="h-9 w-9 mx-auto mb-2 text-gray-300" />
                        <p className="font-semibold text-gray-700">
                          No hay viajes en el historial para los filtros seleccionados.
                        </p>
                        <p className="text-xs text-gray-400 mt-1">
                          Prueba cambiando el rango de fecha o el estado seleccionado.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    paginatedHistorial.map((viaje) => {
                      const isCompletado = viaje.estadoRaw === 'COMPLETADO';
                      const isCancelado = viaje.estadoRaw === 'CANCELADO';

                      return (
                        <tr
                          key={viaje.id}
                          onClick={() => onAbrirDetalleViaje(viaje)}
                          className={`transition-colors hover:bg-gray-50/80 cursor-pointer ${
                            isCancelado ? 'bg-rose-50/20' : ''
                          }`}
                          title="Clic para ver detalle y tiempos del viaje"
                        >
                          <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
                            <div className="font-semibold text-gray-900 text-xs">{viaje.fecha}</div>
                            <div className="text-[11px] font-mono text-gray-500 flex items-center mt-0.5">
                              <Clock className="h-3 w-3 mr-1 text-gray-400" />
                              <span>{viaje.hora}</span>
                            </div>
                          </td>

                          <td className="px-3 sm:px-4 py-3">
                            <div
                              className="font-medium text-gray-900 text-xs sm:text-sm truncate max-w-[180px] flex items-center gap-1"
                              title={viaje.cliente}
                            >
                              <span className="truncate">{viaje.cliente}</span>
                              {viaje.tipoServicio === 'ENVIO' ? (
                                <span
                                  className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-orange-100 text-orange-900 border border-orange-300 shrink-0"
                                  title={viaje.detalleEncargo || 'Envío de paquete'}
                                >
                                  📦 Envío
                                </span>
                              ) : viaje.tipoServicio === 'MANDADO' ? (
                                <span
                                  className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-fuchsia-100 text-fuchsia-900 border border-fuchsia-300 shrink-0"
                                  title={viaje.detalleEncargo || 'Mandado / compra'}
                                >
                                  🛍️ Mandado
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                                  🚕 Viaje
                                </span>
                              )}
                              {viaje.artEmpresa && (
                                <span className="ml-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                                  ART - {viaje.artEmpresa.nombre}
                                </span>
                              )}
                            </div>
                            {(viaje.rawViaje?.horaTurno || viaje.artEmpresa) && viaje.rawFecha && (
                              <div className="mt-0.5 text-[10px] font-bold text-indigo-700">
                                Turno: {new Date(viaje.rawFecha).toLocaleDateString('es-AR')}
                                {viaje.rawViaje?.horaTurno ? ` • ${viaje.rawViaje.horaTurno} hs` : ''}
                              </div>
                            )}
                            <div className="text-xs text-gray-500 flex items-center space-x-1.5 mt-0.5">
                              <span className="truncate max-w-[90px]">{viaje.telefono}</span>
                              {viaje.telefono && viaje.telefono !== 'S/N' && (
                                <a
                                  href={`https://wa.me/${viaje.telefono.replace(/\D/g, '')}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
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
                            <div className="text-xs sm:text-sm font-semibold text-gray-900 truncate" title={viaje.chofer}>
                              {viaje.chofer}
                            </div>
                            <div className="text-[11px] text-gray-500 truncate" title={viaje.vehiculo}>
                              {viaje.vehiculo}
                            </div>
                          </td>

                          <td className="px-3 sm:px-4 py-3 whitespace-nowrap">
                            <div className="text-sm font-bold text-gray-900">
                              ${Number(viaje.precio || 0).toLocaleString()}
                            </div>
                            <span
                              className={`inline-block text-[10px] px-1.5 py-0.2 rounded font-semibold uppercase ${
                                viaje.metodoPago === 'TRANSFERENCIA'
                                  ? 'bg-purple-100 text-purple-800'
                                  : 'bg-gray-100 text-gray-700'
                              }`}
                            >
                              {viaje.metodoPago || 'EFECTIVO'}
                            </span>
                          </td>

                          <td className="px-3 sm:px-4 py-3 text-center whitespace-nowrap">
                            {isCompletado ? (
                              <span className="inline-flex items-center px-2 py-0.5 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                <CheckCircle2 className="h-3 w-3 mr-1 text-emerald-600" />
                                Finalizado
                              </span>
                            ) : isCancelado ? (
                              <span className="inline-flex items-center px-2 py-0.5 text-xs font-bold rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                                <XCircle className="h-3 w-3 mr-1 text-rose-600" />
                                Anulado
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full bg-gray-100 text-gray-800">
                                {viaje.estado}
                              </span>
                            )}
                          </td>

                          <td className="px-3 sm:px-4 py-3">
                            {isCancelado ? (
                              <div className="text-xs">
                                <div className="flex items-center space-x-1">
                                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.2 rounded bg-rose-200 text-rose-900">
                                    {viaje.canceladoPor || 'S/D'}
                                  </span>
                                  <span
                                    className="text-rose-900 font-medium line-clamp-1"
                                    title={viaje.motivoCancelacion || 'Sin motivo'}
                                  >
                                    {viaje.motivoCancelacion || 'Sin motivo especificado'}
                                  </span>
                                </div>
                                {viaje.costoCancelacion > 0 && (
                                  <div className="text-[10px] text-rose-700 font-bold mt-0.5">
                                    Cobro mín: ${viaje.costoCancelacion}
                                  </div>
                                )}
                              </div>
                            ) : isCompletado ? (
                              <div className="text-xs text-gray-600">
                                {viaje.distanciaKmConPasajero ? (
                                  <span className="font-semibold text-gray-700">
                                    {Number(viaje.distanciaKmConPasajero).toFixed(1)} km recorridos
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 font-medium">Viaje completado OK</span>
                                )}
                                {viaje.observaciones && (
                                  <p
                                    className="text-[11px] text-gray-500 line-clamp-1 italic mt-0.5"
                                    title={viaje.observaciones}
                                  >
                                    {viaje.observaciones}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-gray-400">-</span>
                            )}
                          </td>

                          <td className="px-3 sm:px-4 py-3 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end space-x-1.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onAbrirDetalleViaje(viaje);
                                }}
                                className="p-1.5 text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors border border-blue-200"
                                title="Ver desglose completo del viaje"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRepetirViaje(viaje);
                                }}
                                className="p-1.5 text-gray-700 hover:text-emerald-700 bg-gray-100 hover:bg-emerald-50 rounded-lg transition-colors border border-gray-200 hover:border-emerald-300"
                                title="Re-solicitar / Despachar nuevo viaje con estos datos"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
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
            {renderPagination(filteredHistorial.length)}
          </div>
        </>
      ) : (
        /* Vista Analítica de Auditoría de Cancelaciones */
        <div className="space-y-4">
          {/* KPI Cards de Cancelaciones */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white p-3.5 rounded-xl border border-rose-200 shadow-sm bg-gradient-to-br from-white to-rose-50/40">
              <span className="text-[11px] font-bold text-rose-800 uppercase">Total Cancelados</span>
              <div className="text-2xl font-black text-rose-700 mt-1">
                {auditoriaData?.metricas?.totalCancelados ??
                  filteredHistorial.filter((v) => v.estadoRaw === 'CANCELADO').length}
              </div>
              <p className="text-[10px] text-rose-600 mt-0.5">Viajes anulados</p>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-amber-200 shadow-sm bg-gradient-to-br from-white to-amber-50/40">
              <span className="text-[11px] font-bold text-amber-800 uppercase">Por Cliente</span>
              <div className="text-2xl font-black text-amber-700 mt-1">
                {auditoriaData?.metricas?.canceladosCliente ??
                  filteredHistorial.filter((v) => v.canceladoPor === 'CLIENTE').length}
              </div>
              <p className="text-[10px] text-amber-600 mt-0.5">Desistieron del viaje</p>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-orange-200 shadow-sm bg-gradient-to-br from-white to-orange-50/40">
              <span className="text-[11px] font-bold text-orange-800 uppercase">Por Chofer</span>
              <div className="text-2xl font-black text-orange-700 mt-1">
                {auditoriaData?.metricas?.canceladosChofer ??
                  filteredHistorial.filter((v) => v.canceladoPor === 'CHOFER').length}
              </div>
              <p className="text-[10px] text-orange-600 mt-0.5">Rechazo en ruta / Falla</p>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-blue-200 shadow-sm bg-gradient-to-br from-white to-blue-50/40">
              <span className="text-[11px] font-bold text-blue-800 uppercase">Por Central</span>
              <div className="text-2xl font-black text-blue-700 mt-1">
                {auditoriaData?.metricas?.canceladosCoordinador ??
                  filteredHistorial.filter(
                    (v) => v.canceladoPor === 'COORDINADOR' || (!v.canceladoPor && v.estadoRaw === 'CANCELADO')
                  ).length}
              </div>
              <p className="text-[10px] text-blue-600 mt-0.5">Operador / Sin flota</p>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-purple-200 shadow-sm bg-gradient-to-br from-white to-purple-50/40">
              <span className="text-[11px] font-bold text-purple-800 uppercase">Con Cobro Mínimo</span>
              <div className="text-2xl font-black text-purple-700 mt-1">
                {auditoriaData?.metricas?.conCostoMinimo ??
                  filteredHistorial.filter((v) => v.costoCancelacion > 0).length}
              </div>
              <p className="text-[10px] text-purple-600 mt-0.5">Auto &lt; 10 cuadras</p>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-emerald-200 shadow-sm bg-gradient-to-br from-white to-emerald-50/40">
              <span className="text-[11px] font-bold text-emerald-800 uppercase">Penalizaciones</span>
              <div className="text-2xl font-black text-emerald-700 mt-1">
                $
                {(
                  auditoriaData?.metricas?.totalRecaudadoCancelaciones ??
                  filteredHistorial.reduce((acc: number, v: any) => acc + (v.costoCancelacion || 0), 0)
                ).toLocaleString()}
              </div>
              <p className="text-[10px] text-emerald-600 mt-0.5">Recaudación mínima</p>
            </div>
          </div>

          {/* Ranking de Motivos más frecuentes y Filtros */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Top Motivos */}
            <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-3 flex items-center space-x-1.5">
                <AlertCircle className="h-4 w-4 text-rose-500" />
                <span>Cuellos de Botella (Ranking de Motivos)</span>
              </h4>
              <div className="space-y-2.5">
                {(auditoriaData?.metricas?.rankingMotivos || []).length === 0 ? (
                  <p className="text-xs text-gray-400">No hay cancelaciones registradas en el período.</p>
                ) : (
                  (auditoriaData?.metricas?.rankingMotivos || []).slice(0, 5).map((item: any, idx: number) => {
                    const total = auditoriaData?.metricas?.totalCancelados || 1;
                    const pct = Math.round((item.cantidad / total) * 100);
                    return (
                      <div key={idx} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-gray-800 truncate">{item.motivo}</span>
                          <span className="font-bold text-gray-600 ml-2">
                            {item.cantidad} ({pct}%)
                          </span>
                        </div>
                        <div className="w-full bg-gray-100 rounded-full h-1.5 overflow-hidden">
                          <div
                            className={`h-1.5 rounded-full ${
                              idx === 0 ? 'bg-rose-500' : idx === 1 ? 'bg-orange-500' : 'bg-amber-400'
                            }`}
                            style={{ width: `${Math.max(pct, 5)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Tabla detallada de cancelaciones con filtro rápido */}
            <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col">
              <div className="p-3 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-gray-700">Filtrar por Responsable:</span>
                <div className="flex items-center space-x-1">
                  {(['TODOS', 'CLIENTE', 'CHOFER', 'COORDINADOR'] as const).map((resp) => (
                    <button
                      key={resp}
                      type="button"
                      onClick={() => setFiltroCanceladoPor(resp)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                        filtroCanceladoPor === resp
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      {resp === 'TODOS'
                        ? 'Todos'
                        : resp === 'CLIENTE'
                          ? 'Cliente'
                          : resp === 'CHOFER'
                            ? 'Chofer'
                            : 'Central'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-auto max-h-[60vh]">
                <table className="w-full text-left text-xs divide-y divide-gray-200">
                  <thead className="bg-gray-50 text-gray-500 uppercase font-semibold sticky top-0 z-10 shadow-[inset_0_-1px_0_0_rgba(229,231,235,1)]">
                    <tr>
                      <th className="px-3 py-2">Fecha/Hora</th>
                      <th className="px-3 py-2">Pasajero</th>
                      <th className="px-3 py-2">Chofer Asignado</th>
                      <th className="px-3 py-2">Cancelado Por</th>
                      <th className="px-3 py-2">Motivo</th>
                      <th className="px-3 py-2 text-right">Costo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {loadingAuditoria ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-gray-400">
                          <Loader2 className="h-5 w-5 animate-spin mx-auto mb-1" />
                          <span>Cargando auditoría...</span>
                        </td>
                      </tr>
                    ) : filteredAuditoriaViajes.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-gray-400">
                          No hay cancelaciones para el filtro seleccionado.
                        </td>
                      </tr>
                    ) : (
                      paginatedAuditoriaViajes.map((v: any) => {
                        let ofertasPrevias: any[] = [];
                        try {
                          if (v.historialOfertas) {
                            const parsed =
                              typeof v.historialOfertas === 'string'
                                ? JSON.parse(v.historialOfertas)
                                : v.historialOfertas;
                            if (Array.isArray(parsed)) ofertasPrevias = parsed;
                          }
                        } catch {}
                        const noAceptadas = ofertasPrevias.filter(
                          (o) => o.resultado === 'RECHAZADO' || o.resultado === 'EXPIRADO'
                        ).length;

                        return (
                          <tr
                            key={v.id}
                            onClick={() =>
                              onAbrirDetalleViaje({
                                id: v.id,
                                cliente:
                                  v.clienteNombre || (v.cliente ? `${v.cliente.nombre} ${v.cliente.apellido}` : 'S/N'),
                                telefono: v.clienteTelefono || v.cliente?.telefono || 'S/N',
                                origen: v.origen,
                                destino: v.destino,
                                precio: v.precio,
                                chofer: v.chofer ? `${v.chofer.nombre} ${v.chofer.apellido}` : 'Sin móvil',
                                vehiculo: v.vehiculo
                                  ? `${v.vehiculo.patente} (${v.vehiculo.marca} ${v.vehiculo.modelo})`
                                  : 'Sin asignar',
                                estado: v.estado,
                                estadoRaw: v.estado,
                                fecha: new Date(v.fecha).toLocaleDateString(),
                                hora: new Date(v.fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                                motivoCancelacion: v.motivoCancelacion,
                                canceladoPor: v.canceladoPor,
                                costoCancelacion: v.costoCancelacion,
                                metodoPago: v.metodoPago,
                                historialOfertas: v.historialOfertas,
                                rawFecha: v.fecha,
                                rawViaje: v,
                              })
                            }
                            className="hover:bg-rose-50/30 cursor-pointer transition-colors"
                            title="Clic para ver auditoría completa de ofertas y tiempos"
                          >
                            <td className="px-3 py-2 whitespace-nowrap font-mono text-gray-600">
                              {new Date(v.fecha).toLocaleDateString()}{' '}
                              {new Date(v.fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </td>
                            <td className="px-3 py-2 font-medium text-gray-900">
                              {v.clienteNombre || (v.cliente ? `${v.cliente.nombre} ${v.cliente.apellido}` : 'S/N')}
                              <div className="text-[10px] text-gray-400 font-mono">
                                {v.clienteTelefono || v.cliente?.telefono}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-gray-700">
                              <div>
                                {v.chofer ? (
                                  `${v.chofer.nombre} ${v.chofer.apellido}`
                                ) : (
                                  <span className="text-gray-400 italic">Sin móvil</span>
                                )}
                              </div>
                              {noAceptadas > 0 && (
                                <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                  {noAceptadas} {noAceptadas === 1 ? 'chofer no aceptó' : 'choferes no aceptaron'}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  v.canceladoPor === 'CLIENTE'
                                    ? 'bg-amber-100 text-amber-800'
                                    : v.canceladoPor === 'CHOFER'
                                      ? 'bg-orange-100 text-orange-800'
                                      : 'bg-blue-100 text-blue-800'
                                }`}
                              >
                                {v.canceladoPor || 'COORDINADOR'}
                              </span>
                            </td>
                            <td
                              className="px-3 py-2 text-gray-800 max-w-xs truncate"
                              title={v.motivoCancelacion || 'Sin motivo'}
                            >
                              {v.motivoCancelacion || 'Sin motivo especificado'}
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">
                              {v.costoCancelacion > 0 ? (
                                <span className="text-rose-600 font-bold">${v.costoCancelacion}</span>
                              ) : (
                                <span className="text-gray-400">$0</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              {renderPagination(filteredAuditoriaViajes.length)}
            </div>
          </div>

          {/* Auditoría Antifraude: Cierres y Segundo Plano de App Choferes */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="p-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-800 flex items-center gap-1.5">
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                  <span>Registro de Cierres y Segundo Plano — App Choferes (Últimos 7 días)</span>
                </h4>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Se registra automáticamente cuando un chofer cierra o minimiza la app teniendo turno abierto o un viaje activo.
                </p>
              </div>
              <span className="text-xs font-bold text-gray-600 bg-white px-2.5 py-1 rounded-lg border border-gray-200">
                {auditoriaAppChoferes.length} eventos
              </span>
            </div>
            <div className="overflow-auto max-h-72">
              <table className="w-full text-left text-xs divide-y divide-gray-200">
                <thead className="bg-gray-50 text-gray-500 uppercase font-semibold sticky top-0 z-10">
                  <tr>
                    <th className="px-3 py-2">Fecha/Hora</th>
                    <th className="px-3 py-2">Chofer / Móvil</th>
                    <th className="px-3 py-2">Evento</th>
                    <th className="px-3 py-2">Contexto</th>
                    <th className="px-3 py-2 text-right">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {auditoriaAppChoferes.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-gray-400">
                        No se registraron cierres de app durante turnos activos en los últimos 7 días.
                      </td>
                    </tr>
                  ) : (
                    auditoriaAppChoferes.map((ev: any) => (
                      <tr key={ev.id} className="hover:bg-gray-50">
                        <td className="px-3 py-2 whitespace-nowrap text-gray-600">
                          {new Date(ev.createdAt).toLocaleString('es-AR', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </td>
                        <td className="px-3 py-2 font-semibold text-gray-900">
                          {ev.numeroChofer ? `#${ev.numeroChofer} ` : ''}
                          {ev.choferNombre}
                          {ev.patente ? <span className="text-gray-400 font-normal ml-1">({ev.patente})</span> : null}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              ev.action === 'CHOFER_APP_CERRADA_EN_TURNO'
                                ? 'bg-rose-100 text-rose-800'
                                : ev.action === 'CHOFER_APP_SEGUNDO_PLANO_EN_TURNO'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {ev.action === 'CHOFER_APP_CERRADA_EN_TURNO'
                              ? 'Cerró la App'
                              : ev.action === 'CHOFER_APP_SEGUNDO_PLANO_EN_TURNO'
                                ? 'Minimizó (>15s)'
                                : 'Volvió a abrir'}
                          </span>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {ev.enViaje ? (
                            <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold">
                              En Viaje ({ev.viajeEstado || 'ACTIVO'})
                            </span>
                          ) : (
                            <span className="text-gray-500">En turno (libre)</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right text-gray-600">
                          {ev.duracionSegundos !== null && ev.duracionSegundos !== undefined
                            ? `${ev.duracionSegundos}s fuera`
                            : ev.reason || 'Sin desconexión previa'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
