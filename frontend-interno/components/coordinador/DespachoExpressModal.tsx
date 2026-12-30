'use client';

import type { CSSProperties, Dispatch, FormEvent, KeyboardEvent, ReactNode, SetStateAction } from 'react';
import { Loader2, X, Zap } from 'lucide-react';
import { formatCleanAddress, soloLetras, soloNumeros } from './dashboardHelpers';

export interface ExpressFormData {
  telefono: string;
  nombre: string;
  apellido: string;
  origen: string;
  destino: string;
  precio: string;
  choferId: string;
  observaciones: string;
  prioridad: 'BAJA' | 'NORMAL' | 'ALTA' | 'URGENTE';
  artEmpresaId: string;
  numeroSiniestro: string;
  esViajeLocal: boolean;
  cobrarDesdeBase: boolean;
  esRecorrido: boolean;
}

interface DespachoExpressModalProps {
  open: boolean;
  onClose: () => void;
  expressData: ExpressFormData;
  setExpressData: Dispatch<SetStateAction<ExpressFormData>>;
  predictiveSuggestions: any[];
  seleccionarClientePredictivo: (c: any) => void;
  selectedPredictiveClient: any;
  buscandoExpressOrigen: boolean;
  buscandoExpressDestino: boolean;
  expressOrigenSuggestions: any[];
  setExpressOrigenSuggestions: (s: any[]) => void;
  expressDestinoSuggestions: any[];
  setExpressDestinoSuggestions: (s: any[]) => void;
  isExpressOrigenSelected: boolean;
  setIsExpressOrigenSelected: (v: boolean) => void;
  isExpressDestinoSelected: boolean;
  setIsExpressDestinoSelected: (v: boolean) => void;
  setExpressOrigenCoords: (coords: { lat: number; lon: number } | null) => void;
  setExpressDestinoCoords: (coords: { lat: number; lon: number } | null) => void;
  focusedAddressField: 'nv-origen' | 'nv-destino' | 'ex-origen' | 'ex-destino' | null;
  setFocusedAddressField: Dispatch<SetStateAction<'nv-origen' | 'nv-destino' | 'ex-origen' | 'ex-destino' | null>>;
  highlightedSuggestionIdx: number;
  setHighlightedSuggestionIdx: (idx: number) => void;
  handleAddressKeyDown: (
    e: KeyboardEvent<HTMLInputElement>,
    suggestions: any[],
    onSelect: (sug: any) => void,
    onClose: () => void
  ) => void;
  seleccionarSugerenciaDireccion: (
    sug: any,
    campo: 'nv-origen' | 'nv-destino' | 'ex-origen' | 'ex-destino',
    userInput: string,
    setTexto: (dir: string) => void,
    setCoords: (coords: { lat: number; lon: number } | null) => void,
    setSelected: (v: boolean) => void,
    setSuggestions: (s: any[]) => void
  ) => void;
  artList: any[];
  ejecutarCalculoPrecioExpress: () => void;
  choferesParaAsignar: any[];
  opcionChofer: (c: any) => { prefijo: string; estadoTexto: string; style?: CSSProperties };
  renderLeyendaEstadosChofer: () => ReactNode;
  calculandoPrecioExpress: boolean;
  distanciaExpressEstimada: number | null;
  creandoViajeExpress: boolean;
  onSubmit: (e: FormEvent) => void;
}

export default function DespachoExpressModal({
  open,
  onClose,
  expressData,
  setExpressData,
  predictiveSuggestions,
  seleccionarClientePredictivo,
  selectedPredictiveClient,
  buscandoExpressOrigen,
  buscandoExpressDestino,
  expressOrigenSuggestions,
  setExpressOrigenSuggestions,
  expressDestinoSuggestions,
  setExpressDestinoSuggestions,
  isExpressOrigenSelected,
  setIsExpressOrigenSelected,
  isExpressDestinoSelected,
  setIsExpressDestinoSelected,
  setExpressOrigenCoords,
  setExpressDestinoCoords,
  focusedAddressField,
  setFocusedAddressField,
  highlightedSuggestionIdx,
  setHighlightedSuggestionIdx,
  handleAddressKeyDown,
  seleccionarSugerenciaDireccion,
  artList,
  ejecutarCalculoPrecioExpress,
  choferesParaAsignar,
  opcionChofer,
  renderLeyendaEstadosChofer,
  calculandoPrecioExpress,
  distanciaExpressEstimada,
  creandoViajeExpress,
  onSubmit,
}: DespachoExpressModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-orange-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header del Modal Express */}
        <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 p-5 text-white flex justify-between items-center">
          <div>
            <h3 className="text-lg font-black flex items-center space-x-2">
              <Zap className="h-5 w-5 fill-current text-yellow-200" />
              <span>Despacho Telefónico Express</span>
            </h3>
            <p className="text-xs text-amber-100 mt-0.5">
              Carga en &lt; 5s · Búsqueda predictiva por teléfono o apellido
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full hover:bg-white/20 text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="p-5 space-y-3.5">
          {/* Teléfono y Búsqueda Predictiva */}
          <div className="relative">
            <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
              📞 Teléfono del Pasajero *
            </label>
            <input
              type="tel"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={15}
              autoFocus
              required
              value={expressData.telefono}
              onChange={(e) => setExpressData({ ...expressData, telefono: soloNumeros(e.target.value).slice(0, 15) })}
              placeholder="Ej: 2364123456"
              className="w-full px-3.5 py-2.5 border-2 border-orange-300 rounded-xl text-base font-semibold focus:ring-2 focus:ring-orange-500 focus:border-transparent outline-none"
            />

            {/* Dropdown Predictivo si hay coincidencias */}
            {predictiveSuggestions.length > 0 && (
              <div className="absolute z-30 w-full bg-white mt-1 border border-orange-200 rounded-xl shadow-xl max-h-52 overflow-y-auto divide-y divide-gray-100">
                <div className="p-2 bg-orange-50 text-[11px] font-bold text-orange-800 uppercase">
                  Clientes habituales encontrados:
                </div>
                {predictiveSuggestions.map((c: any) => (
                  <div
                    key={c.id}
                    onClick={() => seleccionarClientePredictivo(c)}
                    className="p-2.5 hover:bg-orange-50/60 cursor-pointer text-xs transition-colors"
                  >
                    <div className="flex justify-between font-bold text-gray-900">
                      <span>{c.nombreCompleto}</span>
                      <span className="font-mono text-orange-600">{c.telefono}</span>
                    </div>
                    {c.origenesHabituales?.length > 0 && (
                      <div className="text-[11px] text-gray-500 mt-1 flex flex-wrap gap-1">
                        {c.origenesHabituales.slice(0, 2).map((orig: string, i: number) => (
                          <span key={i} className="bg-gray-100 px-1.5 py-0.5 rounded text-[10px]">
                            📍 {orig}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Nombre y Apellido */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Nombre</label>
              <input
                type="text"
                maxLength={50}
                value={expressData.nombre}
                onChange={(e) => setExpressData({ ...expressData, nombre: soloLetras(e.target.value) })}
                placeholder="Ej: Juan"
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Apellido</label>
              <input
                type="text"
                maxLength={50}
                value={expressData.apellido}
                onChange={(e) => setExpressData({ ...expressData, apellido: soloLetras(e.target.value) })}
                placeholder="Ej: Pérez"
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm"
              />
            </div>
          </div>

          {/* Origen */}
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase mb-1 flex items-center justify-between">
              <span>📍 Origen (Dirección de recogida) *</span>
              {buscandoExpressOrigen && (
                <span className="flex items-center text-[11px] text-blue-600 font-normal">
                  <Loader2 className="w-3 h-3 animate-spin mr-1" /> Buscando...
                </span>
              )}
            </label>
            <div className="relative">
              <input
                type="text"
                required
                value={expressData.origen}
                onFocus={() => {
                  setFocusedAddressField('ex-origen');
                  setHighlightedSuggestionIdx(-1);
                }}
                onBlur={() =>
                  setTimeout(() => setFocusedAddressField((prev) => (prev === 'ex-origen' ? null : prev)), 150)
                }
                onKeyDown={(e) =>
                  handleAddressKeyDown(
                    e,
                    focusedAddressField === 'ex-origen' && !isExpressOrigenSelected ? expressOrigenSuggestions : [],
                    (sug) =>
                      seleccionarSugerenciaDireccion(
                        sug,
                        'ex-origen',
                        expressData.origen,
                        (dir) => setExpressData((prev) => ({ ...prev, origen: dir })),
                        setExpressOrigenCoords,
                        setIsExpressOrigenSelected,
                        setExpressOrigenSuggestions
                      ),
                    () => {
                      setExpressOrigenSuggestions([]);
                      setFocusedAddressField(null);
                    }
                  )
                }
                onChange={(e) => {
                  setExpressData({ ...expressData, origen: e.target.value });
                  setExpressOrigenCoords(null);
                  setIsExpressOrigenSelected(false);
                  setFocusedAddressField('ex-origen');
                  setHighlightedSuggestionIdx(-1);
                }}
                placeholder="Ej: Av. San Martín 450"
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
              {focusedAddressField === 'ex-origen' && expressOrigenSuggestions.length > 0 && !isExpressOrigenSelected && (
                <div className="absolute z-40 left-0 right-0 bg-white mt-1 border border-blue-200 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-gray-100">
                  <div className="px-3 py-1.5 bg-blue-50 flex items-center justify-between text-[10px] font-bold text-blue-800 uppercase">
                    <span>Sugerencias (↑↓ Enter • Esc)</span>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setExpressOrigenSuggestions([]);
                        setFocusedAddressField(null);
                      }}
                      className="text-blue-500 hover:text-blue-800 px-1"
                      title="Cerrar sugerencias"
                    >
                      ✕
                    </button>
                  </div>
                  {expressOrigenSuggestions.slice(0, 4).map((sug, idx) => {
                    const clean = formatCleanAddress(sug, expressData.origen);
                    return (
                      <div
                        key={idx}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          seleccionarSugerenciaDireccion(
                            sug,
                            'ex-origen',
                            expressData.origen,
                            (dir) => setExpressData((prev) => ({ ...prev, origen: dir })),
                            setExpressOrigenCoords,
                            setIsExpressOrigenSelected,
                            setExpressOrigenSuggestions
                          );
                        }}
                        className={`p-2.5 cursor-pointer text-xs text-gray-800 transition-colors flex items-start space-x-2 ${
                          highlightedSuggestionIdx === idx ? 'bg-blue-100/70' : 'hover:bg-blue-50/70'
                        }`}
                      >
                        <span className="text-blue-500 mt-0.5 shrink-0">📍</span>
                        <div className="flex flex-col min-w-0">
                          <span className="font-semibold text-gray-900 leading-tight">{clean.mainText}</span>
                          {clean.secondaryText && (
                            <span className="text-[11px] text-gray-500 truncate">{clean.secondaryText}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            {/* Accesos rápidos de Origen en 1 sola fila compacta */}
            <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => {
                  setExpressData((prev) => ({
                    ...prev,
                    origen: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                  }));
                  setExpressOrigenCoords({ lat: -34.9011383, lon: -60.0137782 });
                  setIsExpressOrigenSelected(true);
                  setExpressOrigenSuggestions([]);
                }}
                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-colors"
                title="Avenida Sarmiento 271, Chivilcoy"
              >
                🏢 Agencia
              </button>
              {Array.isArray(selectedPredictiveClient?.lugaresFrecuentes) &&
                selectedPredictiveClient.lugaresFrecuentes.map((lug: any, idx: number) => (
                  <button
                    key={`orig-freq-${idx}`}
                    type="button"
                    onClick={() => {
                      setExpressData((prev) => ({ ...prev, origen: lug.direccion }));
                      if (lug.lat && lug.lon) {
                        setExpressOrigenCoords({ lat: Number(lug.lat), lon: Number(lug.lon) });
                      } else {
                        setExpressOrigenCoords(null);
                      }
                      setIsExpressOrigenSelected(true);
                      setExpressOrigenSuggestions([]);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition-colors max-w-[200px] truncate"
                    title={lug.direccion}
                  >
                    ⭐ {lug.alias}
                  </button>
                ))}
              {(!selectedPredictiveClient?.lugaresFrecuentes ||
                selectedPredictiveClient.lugaresFrecuentes.length === 0) &&
                Array.isArray(selectedPredictiveClient?.origenesHabituales) &&
                selectedPredictiveClient.origenesHabituales.slice(0, 3).map((dir: string, idx: number) => (
                  <button
                    key={`orig-hab-${idx}`}
                    type="button"
                    onClick={() => {
                      setExpressData((prev) => ({ ...prev, origen: dir }));
                      setExpressOrigenCoords(null);
                      setIsExpressOrigenSelected(true);
                      setExpressOrigenSuggestions([]);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition-colors max-w-[180px] truncate"
                    title={dir}
                  >
                    📍 {dir}
                  </button>
                ))}
            </div>
          </div>

          {/* Destino */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-gray-700 uppercase flex items-center gap-2">
                <span>🏁 Destino {expressData.esRecorrido ? '(Recorrido abierto)' : '(Opcional o a convenir)'}</span>
                {buscandoExpressDestino && !expressData.esRecorrido && (
                  <span className="flex items-center text-[11px] text-emerald-600 font-normal normal-case">
                    <Loader2 className="w-3 h-3 animate-spin mr-1" /> Buscando...
                  </span>
                )}
              </label>
              <label className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-300 cursor-pointer text-[11px] font-bold text-amber-900 hover:bg-amber-100 transition-colors">
                <input
                  type="checkbox"
                  checked={Boolean(expressData.esRecorrido)}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setExpressData((prev) => ({
                      ...prev,
                      esRecorrido: checked,
                      destino: checked
                        ? 'Recorrido (destino a indicar)'
                        : prev.destino === 'Recorrido (destino a indicar)'
                          ? ''
                          : prev.destino,
                    }));
                    if (checked) {
                      setExpressDestinoCoords(null);
                      setIsExpressDestinoSelected(false);
                      setExpressDestinoSuggestions([]);
                    }
                  }}
                  className="h-3.5 w-3.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                />
                <span>🛣️ Recorrido</span>
              </label>
            </div>
            <div className="relative">
              <input
                type="text"
                disabled={Boolean(expressData.esRecorrido)}
                value={expressData.destino}
                onFocus={() => {
                  if (expressData.esRecorrido) return;
                  setFocusedAddressField('ex-destino');
                  setHighlightedSuggestionIdx(-1);
                }}
                onBlur={() =>
                  setTimeout(() => setFocusedAddressField((prev) => (prev === 'ex-destino' ? null : prev)), 150)
                }
                onKeyDown={(e) =>
                  handleAddressKeyDown(
                    e,
                    focusedAddressField === 'ex-destino' && !isExpressDestinoSelected ? expressDestinoSuggestions : [],
                    (sug) =>
                      seleccionarSugerenciaDireccion(
                        sug,
                        'ex-destino',
                        expressData.destino,
                        (dir) => setExpressData((prev) => ({ ...prev, destino: dir })),
                        setExpressDestinoCoords,
                        setIsExpressDestinoSelected,
                        setExpressDestinoSuggestions
                      ),
                    () => {
                      setExpressDestinoSuggestions([]);
                      setFocusedAddressField(null);
                    }
                  )
                }
                onChange={(e) => {
                  setExpressData({ ...expressData, destino: e.target.value });
                  setExpressDestinoCoords(null);
                  setIsExpressDestinoSelected(false);
                  setFocusedAddressField('ex-destino');
                  setHighlightedSuggestionIdx(-1);
                }}
                placeholder="Ej: Hospital Municipal / Terminal"
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none disabled:bg-amber-50/70 disabled:text-amber-900 disabled:font-semibold"
              />
              {!expressData.esRecorrido && focusedAddressField === 'ex-destino' && expressDestinoSuggestions.length > 0 && !isExpressDestinoSelected && (
                <div className="absolute z-40 left-0 right-0 bg-white mt-1 border border-emerald-200 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-gray-100">
                  <div className="px-3 py-1.5 bg-emerald-50 flex items-center justify-between text-[10px] font-bold text-emerald-800 uppercase">
                    <span>Sugerencias (↑↓ Enter • Esc)</span>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setExpressDestinoSuggestions([]);
                        setFocusedAddressField(null);
                      }}
                      className="text-emerald-600 hover:text-emerald-900 px-1"
                      title="Cerrar sugerencias"
                    >
                      ✕
                    </button>
                  </div>
                  {expressDestinoSuggestions.slice(0, 4).map((sug, idx) => {
                    const clean = formatCleanAddress(sug, expressData.destino);
                    return (
                      <div
                        key={idx}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          seleccionarSugerenciaDireccion(
                            sug,
                            'ex-destino',
                            expressData.destino,
                            (dir) => setExpressData((prev) => ({ ...prev, destino: dir })),
                            setExpressDestinoCoords,
                            setIsExpressDestinoSelected,
                            setExpressDestinoSuggestions
                          );
                        }}
                        className={`p-2.5 cursor-pointer text-xs text-gray-800 transition-colors flex items-start space-x-2 ${
                          highlightedSuggestionIdx === idx ? 'bg-emerald-100/70' : 'hover:bg-emerald-50/70'
                        }`}
                      >
                        <span className="text-emerald-500 mt-0.5 shrink-0">🏁</span>
                        <div className="flex flex-col min-w-0">
                          <span className="font-semibold text-gray-900 leading-tight">{clean.mainText}</span>
                          {clean.secondaryText && (
                            <span className="text-[11px] text-gray-500 truncate">{clean.secondaryText}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            {/* Accesos rápidos de Destino en 1 sola fila compacta */}
            <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => {
                  setExpressData((prev) => ({
                    ...prev,
                    destino: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                  }));
                  setExpressDestinoCoords({ lat: -34.9011383, lon: -60.0137782 });
                  setIsExpressDestinoSelected(true);
                  setExpressDestinoSuggestions([]);
                }}
                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-colors"
                title="Avenida Sarmiento 271, Chivilcoy"
              >
                🏢 Agencia
              </button>
              {Array.isArray(selectedPredictiveClient?.lugaresFrecuentes) &&
                selectedPredictiveClient.lugaresFrecuentes.map((lug: any, idx: number) => (
                  <button
                    key={`dest-freq-${idx}`}
                    type="button"
                    onClick={() => {
                      setExpressData((prev) => ({ ...prev, destino: lug.direccion }));
                      if (lug.lat && lug.lon) {
                        setExpressDestinoCoords({ lat: Number(lug.lat), lon: Number(lug.lon) });
                      } else {
                        setExpressDestinoCoords(null);
                      }
                      setIsExpressDestinoSelected(true);
                      setExpressDestinoSuggestions([]);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors max-w-[200px] truncate"
                    title={lug.direccion}
                  >
                    ⭐ {lug.alias}
                  </button>
                ))}
              {(!selectedPredictiveClient?.lugaresFrecuentes ||
                selectedPredictiveClient.lugaresFrecuentes.length === 0) &&
                Array.isArray(selectedPredictiveClient?.destinosHabituales) &&
                selectedPredictiveClient.destinosHabituales.slice(0, 3).map((dir: string, idx: number) => (
                  <button
                    key={`dest-hab-${idx}`}
                    type="button"
                    onClick={() => {
                      setExpressData((prev) => ({ ...prev, destino: dir }));
                      setExpressDestinoCoords(null);
                      setIsExpressDestinoSelected(true);
                      setExpressDestinoSuggestions([]);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors max-w-[180px] truncate"
                    title={dir}
                  >
                    🏁 {dir}
                  </button>
                ))}
            </div>
          </div>

          {/* Convenio ART / Empresa Corporativa */}
          <div className="p-3 bg-amber-50/80 rounded-xl border border-amber-200">
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold text-amber-900 uppercase">
                🏢 Convenio ART / Empresa (Opcional)
              </label>
              {expressData.artEmpresaId && (
                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-full">
                  Tarifa ART activa
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={expressData.artEmpresaId}
                onChange={(e) => {
                  const newArtId = e.target.value;
                  setExpressData((prev) => ({ ...prev, artEmpresaId: newArtId }));
                  if (expressData.origen && expressData.destino) {
                    setTimeout(() => ejecutarCalculoPrecioExpress(), 50);
                  }
                }}
                className="w-full px-3 py-2 border border-amber-300 rounded-xl text-xs bg-white text-gray-800 font-medium focus:ring-2 focus:ring-amber-500 focus:outline-none"
              >
                <option value="">Particular / Tarifa Estándar</option>
                {artList.map((art) => (
                  <option key={art.id} value={art.id}>
                    {art.nombre} (Tramo: ${art.precioTramo} - Km: ${art.valorKm})
                  </option>
                ))}
              </select>

              <input
                type="text"
                placeholder="N° Siniestro / Bono ART"
                value={expressData.numeroSiniestro}
                onChange={(e) => setExpressData({ ...expressData, numeroSiniestro: e.target.value })}
                className="w-full px-3 py-2 border border-amber-300 rounded-xl text-xs bg-white text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-amber-500 focus:outline-none"
              />
            </div>

            {expressData.artEmpresaId && (
              <div className="mt-2.5 pt-2.5 border-t border-amber-200/80 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setExpressData((prev) => ({ ...prev, esViajeLocal: true, cobrarDesdeBase: false }))}
                    className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all ${
                      expressData.esViajeLocal
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white text-slate-700 border-amber-200 hover:border-amber-400'
                    }`}
                  >
                    Viaje Local (Tarifa fija)
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpressData((prev) => ({ ...prev, esViajeLocal: false }))}
                    className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all ${
                      !expressData.esViajeLocal
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-white text-slate-700 border-amber-200 hover:border-amber-400'
                    }`}
                  >
                    Por Km (No local)
                  </button>
                </div>

                {!expressData.esViajeLocal && (
                  <label className="flex items-start gap-2 p-2 rounded-xl bg-white border border-amber-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={expressData.cobrarDesdeBase}
                      onChange={(e) => setExpressData((prev) => ({ ...prev, cobrarDesdeBase: e.target.checked }))}
                      className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="text-[11px] text-slate-700 leading-tight">
                      <strong className="text-slate-900">Cobrar desde la base hasta el destino</strong>
                      <span className="block text-[10px] text-slate-500">
                        Marcar cuando el móvil debe salir a buscar al pasajero a otra localidad.
                      </span>
                    </span>
                  </label>
                )}
              </div>
            )}
          </div>

          {/* Asignar Móvil Inmediato */}
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
              🚖 Despachar al Móvil Directo (Opcional)
            </label>
            <select
              value={expressData.choferId}
              onChange={(e) => setExpressData({ ...expressData, choferId: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white"
            >
              <option value="">Dejar en cola sin asignar (Automático)</option>
              {choferesParaAsignar
                .filter((c) => Boolean(c.isOnline) && c.estadoOperativo !== 'desconectado')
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

          {/* Tarifa Estimada */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-gray-700 uppercase">Tarifa Estimada ($)</label>
              {!expressData.esRecorrido && (
                <button
                  type="button"
                  onClick={ejecutarCalculoPrecioExpress}
                  disabled={calculandoPrecioExpress || !expressData.origen || !expressData.destino}
                  className="text-[10px] text-amber-700 hover:text-amber-900 font-bold underline cursor-pointer disabled:opacity-40"
                  title="Recalcular tarifa con el origen y destino actuales"
                >
                  {calculandoPrecioExpress ? 'Calculando...' : '⚡ Recalcular'}
                </button>
              )}
            </div>
            <input
              type="number"
              min="0"
              value={expressData.precio}
              onChange={(e) => setExpressData({ ...expressData, precio: e.target.value })}
              placeholder={
                expressData.esRecorrido
                  ? 'Opcional (toma bajada de bandera al crear)'
                  : 'Se calcula al ingresar origen y destino...'
              }
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-bold text-emerald-700 focus:ring-2 focus:ring-amber-500 focus:outline-none"
            />
            {calculandoPrecioExpress && (
              <p className="text-[11px] text-blue-600 font-medium mt-1 flex items-center">
                <Loader2 className="w-3 h-3 mr-1 animate-spin" /> Calculando tarifa...
              </p>
            )}
            {!calculandoPrecioExpress && distanciaExpressEstimada !== null && (
              <p className="text-[11px] text-emerald-700 font-semibold mt-1 flex items-center">
                <span>🛣️ Distancia est.: {distanciaExpressEstimada} km</span>
              </p>
            )}
          </div>

          {/* Botones */}
          <div className="flex justify-end space-x-2.5 pt-3 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-gray-300 rounded-xl text-gray-700 text-xs font-semibold hover:bg-gray-50"
            >
              Cancelar (Esc)
            </button>
            <button
              type="submit"
              disabled={creandoViajeExpress}
              className="flex-1 bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-600 hover:to-orange-700 text-white font-bold py-2.5 px-4 rounded-xl text-sm shadow-md transition-all flex items-center justify-center space-x-2 cursor-pointer"
            >
              {creandoViajeExpress ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Despachando...</span>
                </>
              ) : (
                <>
                  <Zap className="h-4 w-4 fill-current text-yellow-200" />
                  <span>⚡ Despachar Viaje Ya (Enter)</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
