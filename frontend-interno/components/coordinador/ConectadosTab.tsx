'use client';

import { Car, Clock, Phone, Plus, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { choferService } from '@/lib/api';

interface ConectadosTabProps {
  filteredChoferes: any[];
  viajesSinAsignarCount: number;
  onSelectChoferViajes: (chofer: any) => void;
  onOpenAssignModalForChofer: (chofer: any) => void;
  onRefresh: () => void;
}

export default function ConectadosTab({
  filteredChoferes,
  viajesSinAsignarCount,
  onSelectChoferViajes,
  onOpenAssignModalForChofer,
  onRefresh,
}: ConectadosTabProps) {
  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-gray-900">Choferes Conectados ({filteredChoferes.length})</h3>
      </div>
      {filteredChoferes.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-12 text-center text-gray-500">
          <Users className="h-8 w-8 mx-auto mb-2 text-gray-400" />
          <p className="font-semibold text-gray-700">No hay choferes conectados en este momento</p>
          <p className="text-xs text-gray-400 mt-1">
            Cuando los choferes inicien sesión en su app, aparecerán listados aquí.
          </p>
        </div>
      ) : (
        <div className="overflow-y-auto max-h-[68vh] pr-1">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredChoferes.map((chofer) => (
              <div
                key={chofer.id}
                role="button"
                tabIndex={0}
                title="Ver los viajes de este chofer"
                onClick={() => onSelectChoferViajes(chofer)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectChoferViajes(chofer);
                  }
                }}
                className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm hover:shadow-md hover:border-blue-300 transition-shadow cursor-pointer"
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="font-bold text-gray-900 text-sm">
                    {chofer.numeroChofer ? <span className="text-blue-700">#{chofer.numeroChofer} </span> : null}
                    {chofer.nombre} {chofer.apellido}
                  </div>
                  <span
                    className={`inline-flex px-2 py-0.5 text-[10px] font-bold rounded-full uppercase ${
                      chofer.estado === 'disponible'
                        ? 'bg-green-100 text-green-800'
                        : chofer.estado === 'en_viaje'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {chofer.estado === 'en_viaje'
                      ? 'En Viaje'
                      : chofer.estado === 'disponible'
                        ? 'Disponible'
                        : chofer.estado === 'en_pausa'
                          ? 'En Pausa'
                          : chofer.estado || 'Conectado'}
                  </span>
                </div>
                <div className="text-xs text-gray-500 space-y-1 mb-3">
                  <div className="flex items-center space-x-1">
                    <Car className="h-3.5 w-3.5 text-gray-400" />
                    <span>
                      {chofer.vehiculo
                        ? `${chofer.vehiculo.marca} ${chofer.vehiculo.modelo} (${chofer.vehiculo.patente})`
                        : 'Auto Propio'}
                    </span>
                  </div>
                  <div className="flex items-center space-x-1">
                    <Phone className="h-3.5 w-3.5 text-gray-400" />
                    <span>{chofer.telefono}</span>
                  </div>
                  <div className="flex items-center space-x-1">
                    <Clock className="h-3.5 w-3.5 text-gray-400" />
                    <span>
                      Ingresó:{' '}
                      <strong className="text-gray-700">
                        {chofer.conectadoDesde
                          ? `${new Date(chofer.conectadoDesde).toLocaleTimeString('es-AR', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })} hs${
                              new Date(chofer.conectadoDesde).toDateString() !== new Date().toDateString()
                                ? ` (${new Date(chofer.conectadoDesde).toLocaleDateString('es-AR', {
                                    day: '2-digit',
                                    month: '2-digit',
                                  })})`
                                : ''
                            }`
                          : 'sin registro'}
                      </strong>
                    </span>
                  </div>
                  {chofer.estado === 'en_viaje' ? (
                    <div className="inline-flex items-center text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded mt-1">
                      🚕 En viaje con pasajero / yendo al origen
                    </div>
                  ) : chofer.enParadaVirtual ? (
                    <div className="inline-flex items-center text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded mt-1">
                      📍 Esperando en Parada Base (FIFO)
                    </div>
                  ) : null}

                  {chofer.proximoViajeArt && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 mt-2 space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-black text-amber-900">
                        <span className="flex items-center gap-1">
                          <span>⚠️</span> COMPROMETIDO ART
                        </span>
                        <span className="bg-amber-200/80 px-1.5 py-0.5 rounded text-amber-950 font-black">
                          Salida: {chofer.proximoViajeArt.horaSalidaChofer} hs
                        </span>
                      </div>
                      <div className="text-[10px] text-amber-800">
                        🏢 {chofer.proximoViajeArt.artNombre} • Turno: {chofer.proximoViajeArt.horaTurno} hs
                      </div>
                      <div className="text-[10px] font-bold text-red-600">🚫 MÓVIL NO DISPONIBLE</div>
                    </div>
                  )}
                </div>
                <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => onOpenAssignModalForChofer(chofer)}
                    disabled={viajesSinAsignarCount === 0 || chofer.estado === 'en_viaje'}
                    className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold py-2 rounded-lg transition-colors flex items-center justify-center space-x-1.5"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{chofer.estado === 'en_viaje' ? 'Ocupado en Viaje' : 'Asignar Viaje'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={chofer.estado === 'en_viaje'}
                    onClick={async () => {
                      const motivo = window.prompt(
                        `¿Desconectar a ${chofer.nombre} ${chofer.apellido}?\nMotivo (opcional):`,
                        'Fuera de turno'
                      );
                      if (motivo === null) return;
                      const res = await choferService.desconectarChofer(chofer.id, motivo);
                      if (res.success) {
                        toast.success(res.message || 'Chofer desconectado');
                        onRefresh();
                      } else {
                        toast.error(res.message || 'No se pudo desconectar al chofer');
                      }
                    }}
                    title={
                      chofer.estado === 'en_viaje'
                        ? 'No se puede desconectar durante un viaje activo'
                        : 'Desconectar chofer'
                    }
                    className="px-3 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-bold py-2 rounded-lg transition-colors shrink-0"
                  >
                    Desconectar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
