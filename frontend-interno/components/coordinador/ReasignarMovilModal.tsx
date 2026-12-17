'use client';

import type { CSSProperties, ReactNode } from 'react';
import { ArrowLeftRight, Loader2, X } from 'lucide-react';

interface ReasignarMovilModalProps {
  open: boolean;
  viajeAReasignar: any;
  onClose: () => void;
  choferesParaAsignar: any[];
  opcionChofer: (c: any) => { prefijo: string; estadoTexto: string; style?: CSSProperties };
  renderLeyendaEstadosChofer: () => ReactNode;
  nuevoChoferIdReasignar: string;
  setNuevoChoferIdReasignar: (id: string) => void;
  motivoReasignar: string;
  setMotivoReasignar: (motivo: string) => void;
  otroMotivoReasignar: string;
  setOtroMotivoReasignar: (motivo: string) => void;
  reasignandoEnCaliente: boolean;
  onConfirmar: () => void;
}

const MOTIVOS_REASIGNACION = [
  'Desperfecto mecánico / Pinchadura',
  'Demora excesiva / Tránsito trabado',
  'Chofer no responde la radio/app',
  'Cambio de turno / Relevo',
  'Otro',
];

export default function ReasignarMovilModal({
  open,
  viajeAReasignar,
  onClose,
  choferesParaAsignar,
  opcionChofer,
  renderLeyendaEstadosChofer,
  nuevoChoferIdReasignar,
  setNuevoChoferIdReasignar,
  motivoReasignar,
  setMotivoReasignar,
  otroMotivoReasignar,
  setOtroMotivoReasignar,
  reasignandoEnCaliente,
  onConfirmar,
}: ReasignarMovilModalProps) {
  if (!open || !viajeAReasignar) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-gray-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="bg-gradient-to-r from-amber-600 to-orange-600 p-5 text-white flex justify-between items-center">
          <div>
            <h3 className="text-lg font-bold flex items-center space-x-2">
              <ArrowLeftRight className="h-5 w-5" />
              <span>Reasignar Móvil en Caliente</span>
            </h3>
            <p className="text-xs text-amber-100 mt-0.5">
              Transferir viaje a otro chofer sin cancelar el pedido
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full hover:bg-white/20 text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Resumen del Viaje */}
          <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-xs space-y-1">
            <div className="flex justify-between">
              <span className="font-bold text-gray-700">Pasajero:</span>
              <span className="font-semibold text-gray-900">{viajeAReasignar.cliente}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-bold text-gray-700">Origen:</span>
              <span className="text-gray-900 truncate max-w-[200px]">{viajeAReasignar.origen}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-bold text-gray-700">Móvil Actual:</span>
              <span className="text-red-700 font-bold">
                {viajeAReasignar.chofer} ({viajeAReasignar.vehiculo})
              </span>
            </div>
          </div>

          {/* Selector de Nuevo Chofer */}
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
              Nuevo Chofer de Reemplazo *
            </label>
            <select
              value={nuevoChoferIdReasignar}
              onChange={(e) => setNuevoChoferIdReasignar(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white"
            >
              <option value="">Seleccione el chofer que toma el viaje...</option>
              {choferesParaAsignar
                .filter((c) => c.id !== viajeAReasignar.rawViaje?.choferId)
                .map((c) => {
                  const op = opcionChofer(c);
                  return (
                    <option key={c.id} value={c.id} style={op.style}>
                      {op.prefijo}
                      {c.nombre} {c.apellido} — {c.vehiculo?.patente || 'Auto'} ({op.estadoTexto})
                      {c.enParadaVirtual ? ' [En Base]' : ''}
                    </option>
                  );
                })}
            </select>
            {renderLeyendaEstadosChofer()}
          </div>

          {/* Motivo de la Reasignación */}
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
              Motivo de la Transferencia
            </label>
            <div className="space-y-1.5">
              {MOTIVOS_REASIGNACION.map((mot) => (
                <label key={mot} className="flex items-center space-x-2 text-xs text-gray-700 cursor-pointer">
                  <input
                    type="radio"
                    name="motivoReasignar"
                    value={mot}
                    checked={motivoReasignar === mot}
                    onChange={(e) => setMotivoReasignar(e.target.value)}
                    className="text-orange-600 focus:ring-orange-500"
                  />
                  <span>{mot}</span>
                </label>
              ))}
            </div>

            {motivoReasignar === 'Otro' && (
              <input
                type="text"
                value={otroMotivoReasignar}
                onChange={(e) => setOtroMotivoReasignar(e.target.value)}
                placeholder="Especifique el motivo..."
                className="w-full mt-2 px-3 py-1.5 border border-gray-300 rounded-lg text-xs"
              />
            )}
          </div>

          {/* Botones */}
          <div className="flex justify-end space-x-2.5 pt-3 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-gray-300 rounded-xl text-gray-700 text-xs font-semibold hover:bg-gray-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={onConfirmar}
              disabled={reasignandoEnCaliente || !nuevoChoferIdReasignar}
              className="flex-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold py-2 px-4 rounded-xl text-xs shadow transition-all flex items-center justify-center space-x-1.5 cursor-pointer"
            >
              {reasignandoEnCaliente ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Transfiriendo viaje...</span>
                </>
              ) : (
                <>
                  <ArrowLeftRight className="h-4 w-4" />
                  <span>Confirmar Transferencia Inmediata</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
