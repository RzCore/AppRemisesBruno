'use client';

import type { CSSProperties, FormEvent, ReactNode } from 'react';
import { Car, Loader2, X } from 'lucide-react';

interface AsignarMovilModalProps {
  open: boolean;
  onClose: () => void;
  selectedViajeObj: any;
  selectedChoferId: string;
  onChoferChange: (id: string) => void;
  selectedVehiculoId: string;
  setSelectedVehiculoId: (id: string) => void;
  choferesParaAsignar: any[];
  todosLosVehiculos: any[];
  opcionChofer: (c: any) => { prefijo: string; estadoTexto: string; style?: CSSProperties };
  renderLeyendaEstadosChofer: () => ReactNode;
  asignandoViaje: boolean;
  onSubmit: (e: FormEvent) => void;
}

export default function AsignarMovilModal({
  open,
  onClose,
  selectedViajeObj,
  selectedChoferId,
  onChoferChange,
  selectedVehiculoId,
  setSelectedVehiculoId,
  choferesParaAsignar,
  todosLosVehiculos,
  opcionChofer,
  renderLeyendaEstadosChofer,
  asignandoViaje,
  onSubmit,
}: AsignarMovilModalProps) {
  if (!open) return null;

  const choferSeleccionado = choferesParaAsignar.find((c: any) => c.id === selectedChoferId);
  const prefSexo = selectedViajeObj?.preferenciaSexoChofer;
  const mismatchSexo =
    choferSeleccionado &&
    prefSexo &&
    prefSexo !== 'INDISTINTO' &&
    (choferSeleccionado.sexo || 'MASCULINO') !== prefSexo;
  const mismatchMascota =
    choferSeleccionado && selectedViajeObj?.conMascota && !choferSeleccionado.aceptaMascotas;
  const mismatchSilla =
    choferSeleccionado && selectedViajeObj?.conSillaRuedas && choferSeleccionado.aceptaSillaRuedas === false;
  const mismatchBaul =
    choferSeleccionado && selectedViajeObj?.conBaul && choferSeleccionado.aceptaBaul === false;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-gray-100 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="bg-gradient-to-r from-red-600 to-rose-600 p-6 text-white flex justify-between items-center">
          <div>
            <h3 className="text-xl font-bold flex items-center space-x-2">
              <Car className="h-6 w-6" />
              <span>Asignar Móvil y Chofer</span>
            </h3>
            <p className="text-xs text-red-100 mt-1">Despachar auto para viaje pendiente</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full hover:bg-white hover:bg-opacity-20 transition-colors text-white"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="p-6 space-y-4">
          {selectedViajeObj && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs space-y-1">
              <div className="flex justify-between">
                <span className="font-semibold text-gray-600">Cliente:</span>
                <span className="font-bold text-gray-900">{selectedViajeObj.cliente}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-semibold text-gray-600">Origen:</span>
                <span className="text-gray-900 truncate max-w-[220px]">{selectedViajeObj.origen}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-semibold text-gray-600">Destino:</span>
                <span className="text-gray-900 truncate max-w-[220px]">{selectedViajeObj.destino}</span>
              </div>
              {selectedViajeObj.preferenciaSexoChofer && selectedViajeObj.preferenciaSexoChofer !== 'INDISTINTO' && (
                <div className="pt-1.5 mt-1 border-t border-red-200 flex items-center justify-between">
                  <span className="font-semibold text-gray-600">Preferencia de Chofer:</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                      selectedViajeObj.preferenciaSexoChofer === 'FEMENINO'
                        ? 'bg-pink-100 text-pink-800 border border-pink-300'
                        : 'bg-sky-100 text-sky-800 border border-sky-300'
                    }`}
                  >
                    {selectedViajeObj.preferenciaSexoChofer === 'FEMENINO'
                      ? '♀ Solo chofer mujer'
                      : '♂ Solo chofer hombre'}
                  </span>
                </div>
              )}
              {((selectedViajeObj.tipoServicio && selectedViajeObj.tipoServicio !== 'VIAJE') ||
                (selectedViajeObj.cantidadPasajeros && selectedViajeObj.cantidadPasajeros > 1) ||
                selectedViajeObj.conMascota ||
                selectedViajeObj.conSillaRuedas ||
                selectedViajeObj.conBaul) && (
                <div className="pt-1.5 mt-1 border-t border-red-200 flex flex-wrap gap-1.5">
                  {selectedViajeObj.tipoServicio === 'ENVIO' && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-100 text-orange-900 border border-orange-300">
                      📦 Envío{selectedViajeObj.detalleEncargo ? `: ${selectedViajeObj.detalleEncargo}` : ''}
                    </span>
                  )}
                  {selectedViajeObj.tipoServicio === 'MANDADO' && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-fuchsia-100 text-fuchsia-900 border border-fuchsia-300">
                      🛍️ Mandado{selectedViajeObj.detalleEncargo ? `: ${selectedViajeObj.detalleEncargo}` : ''}
                    </span>
                  )}
                  {selectedViajeObj.cantidadPasajeros && selectedViajeObj.cantidadPasajeros > 1 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800 border border-blue-300">
                      👥 {selectedViajeObj.cantidadPasajeros} pasajeros
                      {(selectedViajeObj.cantidadVehiculos || 1) > 1
                        ? ` • Auto ${selectedViajeObj.vehiculoNumero || 1} de ${selectedViajeObj.cantidadVehiculos}`
                        : ''}
                    </span>
                  )}
                  {selectedViajeObj.conMascota && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                      🐾 Viaja con mascota
                    </span>
                  )}
                  {selectedViajeObj.conSillaRuedas && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-300">
                      ♿ Viaja con silla de ruedas
                    </span>
                  )}
                  {selectedViajeObj.conBaul && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-800 border border-sky-300">
                      🧳 Solicita con baúl
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
              Chofer Asignado *
            </label>
            <select
              required
              value={selectedChoferId}
              onChange={(e) => onChoferChange(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-red-500 focus:border-transparent outline-none bg-white"
            >
              <option value="">Seleccione un chofer disponible...</option>
              {choferesParaAsignar.map((c: any) => (
                <option key={c.id} value={c.id} style={opcionChofer(c).style}>
                  {opcionChofer(c).prefijo}
                  {c.sexo === 'FEMENINO' ? '♀ ' : '♂ '}
                  {c.nombre} {c.apellido} — {c.vehiculo?.patente || 'Auto propio'} ({opcionChofer(c).estadoTexto})
                  {c.aceptaMascotas ? ' [🐾]' : ''}
                  {c.aceptaSillaRuedas === false ? ' [Sin ♿]' : ''}
                  {c.aceptaBaul === false ? ' [Sin 🧳]' : ''}
                  {c.enParadaVirtual ? ' [En Base]' : ''}
                  {c.proximoViajeArt ? ` [⚠️ ART Salida: ${c.proximoViajeArt.horaSalidaChofer}hs - NO DISPONIBLE]` : ''}
                </option>
              ))}
            </select>
            {renderLeyendaEstadosChofer()}
            {mismatchSexo && (
              <div className="p-3 bg-pink-50 border border-pink-300 rounded-xl text-pink-900 text-xs space-y-1 mt-2">
                <div className="font-bold flex items-center gap-1.5 text-pink-950">
                  <span>⚠️</span> PREFERENCIA DE CHOFER NO COINCIDE
                </div>
                <div>
                  El pasajero solicitó chofer{' '}
                  <strong>{prefSexo === 'FEMENINO' ? 'mujer (Femenino)' : 'hombre (Masculino)'}</strong>, pero el chofer elegido está registrado como{' '}
                  <strong>{choferSeleccionado.sexo === 'FEMENINO' ? 'Femenino' : 'Masculino'}</strong>. Confirmá con el pasajero antes de asignar.
                </div>
              </div>
            )}
            {mismatchMascota && (
              <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs space-y-1 mt-2">
                <div className="font-bold flex items-center gap-1.5 text-amber-950">
                  <span>🐾</span> ATENCIÓN: PASAJERO CON MASCOTA
                </div>
                <div>
                  Este chofer <strong>no tiene habilitado aceptar mascotas</strong>. Consultá con el chofer antes de asignar.
                </div>
              </div>
            )}
            {mismatchSilla && (
              <div className="p-3 bg-indigo-50 border border-indigo-300 rounded-xl text-indigo-900 text-xs space-y-1 mt-2">
                <div className="font-bold flex items-center gap-1.5 text-indigo-950">
                  <span>♿</span> ATENCIÓN: PASAJERO CON SILLA DE RUEDAS
                </div>
                <div>
                  Este chofer <strong>no tiene habilitado traslado con silla de ruedas</strong>. Verificá si dispone de espacio antes de asignar.
                </div>
              </div>
            )}
            {mismatchBaul && (
              <div className="p-3 bg-sky-50 border border-sky-300 rounded-xl text-sky-900 text-xs space-y-1 mt-2">
                <div className="font-bold flex items-center gap-1.5 text-sky-950">
                  <span>🧳</span> ATENCIÓN: PASAJERO SOLICITA CON BAÚL
                </div>
                <div>
                  Este chofer <strong>no tiene habilitado baúl disponible</strong>. Verificá si dispone de espacio antes de asignar.
                </div>
              </div>
            )}
            {choferSeleccionado?.proximoViajeArt && (
              <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs space-y-1 mt-2">
                <div className="font-bold flex items-center gap-1.5 text-amber-950">
                  <span>⚠️</span> ATENCIÓN COORDINADOR: MÓVIL COMPROMETIDO POR ART
                </div>
                <div>
                  Este chofer tiene asignado un viaje de <strong>{choferSeleccionado.proximoViajeArt.artNombre}</strong>.
                </div>
                <div className="font-semibold text-amber-900">
                  🚗 Salida del Chofer: <strong>{choferSeleccionado.proximoViajeArt.horaSalidaChofer} hs</strong> | 🏥 Turno:{' '}
                  <strong>{choferSeleccionado.proximoViajeArt.horaTurno} hs</strong>
                </div>
                <p className="text-[11px] text-red-600 font-bold">
                  Asegúrese de no asignar viajes que impidan al chofer salir puntual a las {choferSeleccionado.proximoViajeArt.horaSalidaChofer} hs.
                </p>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
              Vehículo
            </label>
            <select
              value={selectedVehiculoId}
              onChange={(e) => setSelectedVehiculoId(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-red-500 focus:border-transparent outline-none bg-white"
            >
              <option value="">Vehículo por defecto del chofer</option>
              {todosLosVehiculos.map((v: any) => (
                <option key={v.id} value={v.id}>
                  {v.patente} — {v.marca} {v.modelo}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end space-x-3 pt-3 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-50 font-medium text-sm"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={asignandoViaje || !selectedChoferId}
              className="flex-1 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white py-2.5 px-4 rounded-xl font-bold text-sm shadow transition-colors flex items-center justify-center space-x-2"
            >
              {asignandoViaje ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Asignando...</span>
                </>
              ) : (
                <>
                  <Car className="h-4 w-4" />
                  <span>Confirmar Despacho</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
