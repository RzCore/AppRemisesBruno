'use client';

import type { CSSProperties, Dispatch, FormEvent, KeyboardEvent, ReactNode, SetStateAction } from 'react';
import { Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatCleanAddress, soloLetras, soloNumeros } from './dashboardHelpers';

export interface ClientFormData {
  id: string;
  nombre: string;
  apellido: string;
  telefono: string;
  email: string;
  direccion: string;
  cuentaCorrienteHabilitada: boolean;
}

export interface TripFormData {
  origen: string;
  destino: string;
  precio: string;
  fecha: string;
  hora: string;
  tipoViaje: 'inmediato' | 'programado';
  observaciones: string;
  prioridad: 'BAJA' | 'NORMAL' | 'ALTA' | 'URGENTE';
  choferId: string;
  artEmpresaId: string;
  numeroSiniestro: string;
  conRetorno: boolean;
  esRecorrido: boolean;
}

export interface ReservaFormState {
  tipo: 'UNICA' | 'PERIODICA';
  fechaInicio: string;
  horaInicio: string;
  fechaFin: string;
  horaFin: string;
  diasSemana: string[];
}

interface NuevoViajeReservaModalProps {
  open: boolean;
  onClose: () => void;
  modalMode: 'viaje' | 'reserva';
  editingReservaId: string | null;
  modalStep: number;
  setModalStep: (step: number) => void;
  dniSearch: string;
  setDniSearch: (val: string) => void;
  buscandoDni: boolean;
  handleBuscarDni: () => void;
  cuentasCorrientesList: any[];
  clientData: ClientFormData;
  setClientData: Dispatch<SetStateAction<ClientFormData>>;
  clientFrequentPlaces: Array<{ alias: string; direccion: string; lat?: number; lon?: number }>;
  setClientFrequentPlaces: (places: Array<{ alias: string; direccion: string; lat?: number; lon?: number }>) => void;
  frequentAddresses: { origenes: string[]; destinos: string[] };
  setFrequentAddresses: (addrs: { origenes: string[]; destinos: string[] }) => void;
  pasajeroAutorizado: string;
  setPasajeroAutorizado: (val: string) => void;
  tripData: TripFormData;
  setTripData: Dispatch<SetStateAction<TripFormData>>;
  reservaData: ReservaFormState;
  setReservaData: Dispatch<SetStateAction<ReservaFormState>>;
  setOrigenCoords: (coords: { lat: number; lon: number } | null) => void;
  setDestinoCoords: (coords: { lat: number; lon: number } | null) => void;
  isOrigenSelected: boolean;
  setIsOrigenSelected: (v: boolean) => void;
  isDestinoSelected: boolean;
  setIsDestinoSelected: (v: boolean) => void;
  isDireccionSelected: boolean;
  setIsDireccionSelected: (v: boolean) => void;
  origenSuggestions: any[];
  setOrigenSuggestions: (s: any[]) => void;
  destinoSuggestions: any[];
  setDestinoSuggestions: (s: any[]) => void;
  direccionSuggestions: any[];
  setDireccionSuggestions: (s: any[]) => void;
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
  creandoCliente: boolean;
  handleCrearCliente: (e: FormEvent) => void;
  calculandoPrecioNuevoViaje: boolean;
  ejecutarCalculoPrecioNuevoViaje?: () => void;
  distanciaEstimada: number | null;
  choferesParaAsignar: any[];
  opcionChofer: (c: any) => { prefijo: string; estadoTexto: string; style?: CSSProperties };
  renderLeyendaEstadosChofer: () => ReactNode;
  creandoViaje: boolean;
  handleCrearViaje: (e: FormEvent) => void;
  handleCrearReserva: (e: FormEvent) => void;
}

const DIAS_SEMANA_OPCIONES = [
  { value: '1', label: 'Lun' },
  { value: '2', label: 'Mar' },
  { value: '3', label: 'Mié' },
  { value: '4', label: 'Jue' },
  { value: '5', label: 'Vie' },
  { value: '6', label: 'Sáb' },
  { value: '0', label: 'Dom' },
];

export default function NuevoViajeReservaModal({
  open,
  onClose,
  modalMode,
  editingReservaId,
  modalStep,
  setModalStep,
  dniSearch,
  setDniSearch,
  buscandoDni,
  handleBuscarDni,
  cuentasCorrientesList,
  clientData,
  setClientData,
  clientFrequentPlaces,
  setClientFrequentPlaces,
  frequentAddresses,
  setFrequentAddresses,
  pasajeroAutorizado,
  setPasajeroAutorizado,
  tripData,
  setTripData,
  reservaData,
  setReservaData,
  setOrigenCoords,
  setDestinoCoords,
  isOrigenSelected,
  setIsOrigenSelected,
  isDestinoSelected,
  setIsDestinoSelected,
  isDireccionSelected,
  setIsDireccionSelected,
  origenSuggestions,
  setOrigenSuggestions,
  destinoSuggestions,
  setDestinoSuggestions,
  direccionSuggestions,
  setDireccionSuggestions,
  focusedAddressField,
  setFocusedAddressField,
  highlightedSuggestionIdx,
  setHighlightedSuggestionIdx,
  handleAddressKeyDown,
  seleccionarSugerenciaDireccion,
  creandoCliente,
  handleCrearCliente,
  calculandoPrecioNuevoViaje,
  ejecutarCalculoPrecioNuevoViaje,
  distanciaEstimada,
  choferesParaAsignar,
  opcionChofer,
  renderLeyendaEstadosChofer,
  creandoViaje,
  handleCrearViaje,
  handleCrearReserva,
}: NuevoViajeReservaModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-gray-100 transform transition-all my-auto">
        <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-6 rounded-t-2xl text-white flex justify-between items-center">
          <div>
            <h3 className="text-xl font-bold">
              {modalMode === 'reserva'
                ? editingReservaId
                  ? 'Editar Reserva'
                  : 'Nueva Reserva'
                : 'Nuevo Viaje'}
            </h3>
            <p className="text-xs text-blue-100">
              {modalMode === 'reserva'
                ? editingReservaId
                  ? 'Modificar datos de la reserva'
                  : `Programar reserva manual - Paso ${modalStep} de 4`
                : `Crear viaje manual - Paso ${modalStep} de 4`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full hover:bg-white hover:bg-opacity-20 transition-colors text-white"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="p-6">
          {modalStep === 1 && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  DNI del Cliente o Código de Empresa
                </label>
                <div className="flex space-x-2">
                  <input
                    type="text"
                    maxLength={20}
                    value={dniSearch}
                    onChange={(e) => setDniSearch(e.target.value.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 20))}
                    placeholder="Ej: 38450123 o AMCOR / HOGAR"
                    className="flex-1 px-4 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm font-mono uppercase"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleBuscarDni();
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleBuscarDni}
                    disabled={buscandoDni}
                    className="bg-blue-600 text-white px-5 py-2 rounded-xl text-sm font-medium hover:bg-blue-700 transition-colors flex items-center justify-center min-w-[90px]"
                  >
                    {buscandoDni ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Buscar'}
                  </button>
                </div>
                <p className="text-xs text-gray-500 mt-1.5">
                  Ingresá el DNI del pasajero o el código único de una empresa/institución.
                </p>
              </div>

              {/* Acceso rápido 1 clic: Empresas / Instituciones */}
              {cuentasCorrientesList.length > 0 && (
                <div className="pt-2 border-t border-gray-100">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    🏢 Empresas / Instituciones (1 clic)
                  </p>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {cuentasCorrientesList.map((cc) => (
                      <button
                        key={cc.id}
                        type="button"
                        onClick={() => {
                          setClientData({
                            id: cc.id,
                            nombre: cc.nombre,
                            apellido: cc.apellido || '',
                            telefono: cc.telefono || '',
                            email: cc.email || '',
                            direccion: cc.direccion || '',
                            cuentaCorrienteHabilitada: true,
                          });
                          setClientFrequentPlaces(Array.isArray(cc.lugaresFrecuentes) ? cc.lugaresFrecuentes : []);
                          setFrequentAddresses({
                            origenes: cc.direccion ? [cc.direccion] : [],
                            destinos: [],
                          });
                          setPasajeroAutorizado('');
                          setModalStep(3);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold transition-colors"
                      >
                        <span>🏢 {cc.nombreMostrar || cc.nombre}</span>
                        <span className="text-[10px] font-mono bg-amber-200/70 px-1.5 py-0.5 rounded text-amber-950">
                          {cc.dni}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {modalMode === 'viaje' && (
                <div className="pt-2 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => {
                      setClientData({
                        id: '',
                        nombre: 'Pasajero',
                        apellido: 'Telefónico',
                        telefono: '',
                        email: '',
                        direccion: '',
                        cuentaCorrienteHabilitada: false,
                      });
                      setClientFrequentPlaces([]);
                      setFrequentAddresses({ origenes: [], destinos: [] });
                      setPasajeroAutorizado('');
                      setTripData((prev) => ({ ...prev, origen: '', destino: '', choferId: '' }));
                      setOrigenCoords(null);
                      setDestinoCoords(null);
                      setIsOrigenSelected(false);
                      setIsDestinoSelected(false);
                      setOrigenSuggestions([]);
                      setDestinoSuggestions([]);
                      setModalStep(3);
                    }}
                    className="w-full py-3 px-3 rounded-xl bg-green-600 hover:bg-green-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                  >
                    <span>📞 Viaje rápido — sin datos del pasajero</span>
                  </button>
                  <p className="text-[11px] text-gray-500 mt-1 text-center">
                    Cargás solo origen y destino. El sistema se lo manda al chofer que corresponde.
                  </p>
                </div>
              )}

              <div className="pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => {
                    setClientData({
                      id: '',
                      nombre: 'Pasajero',
                      apellido: 'en Agencia',
                      telefono: '',
                      email: '',
                      direccion: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                      cuentaCorrienteHabilitada: false,
                    });
                    setClientFrequentPlaces([]);
                    setFrequentAddresses({ origenes: [], destinos: [] });
                    setPasajeroAutorizado('');
                    setTripData((prev) => ({
                      ...prev,
                      origen: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                    }));
                    setOrigenCoords({ lat: -34.9011383, lon: -60.0137782 });
                    setIsOrigenSelected(true);
                    setOrigenSuggestions([]);
                    setModalStep(3);
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>🏢 Pasajero en Agencia (Av. Sarmiento 271) — Sin DNI</span>
                </button>
              </div>
            </div>
          )}

          {modalStep === 2 && (
            <form onSubmit={handleCrearCliente} className="space-y-3">
              <p className="text-xs text-amber-700 bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                El cliente no existe en la base de datos. Complete los siguientes datos básicos:
              </p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-0.5">Nombre *</label>
                  <input
                    type="text"
                    required
                    maxLength={50}
                    value={clientData.nombre}
                    onChange={(e) => setClientData({ ...clientData, nombre: soloLetras(e.target.value) })}
                    placeholder="Ej: Juan"
                    className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-0.5">Apellido *</label>
                  <input
                    type="text"
                    required
                    maxLength={50}
                    value={clientData.apellido}
                    onChange={(e) => setClientData({ ...clientData, apellido: soloLetras(e.target.value) })}
                    placeholder="Ej: Pérez"
                    className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-0.5">Teléfono *</label>
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={15}
                  required
                  value={clientData.telefono}
                  onChange={(e) => setClientData({ ...clientData, telefono: soloNumeros(e.target.value).slice(0, 15) })}
                  placeholder="Ej: 2346551234"
                  className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div className="relative">
                <label className="block text-xs font-medium text-gray-700 mb-0.5">Dirección Particular</label>
                <input
                  type="text"
                  value={clientData.direccion}
                  onChange={(e) => {
                    setClientData({ ...clientData, direccion: e.target.value });
                    setIsDireccionSelected(false);
                  }}
                  className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                  placeholder="Calle y número..."
                />
                {direccionSuggestions.length > 0 && !isDireccionSelected && (
                  <div className="absolute z-10 w-full bg-white mt-1 border border-gray-200 rounded-lg shadow-lg max-h-40 overflow-y-auto divide-y divide-gray-100">
                    {direccionSuggestions.map((sug, idx) => {
                      const clean = formatCleanAddress(sug, clientData.direccion);
                      return (
                        <div
                          key={idx}
                          onClick={() => {
                            setClientData({ ...clientData, direccion: clean.fullAddress });
                            setIsDireccionSelected(true);
                            setDireccionSuggestions([]);
                          }}
                          className="p-2 hover:bg-gray-50 cursor-pointer text-xs"
                        >
                          <div className="font-semibold text-gray-800">{clean.mainText}</div>
                          {clean.secondaryText && (
                            <div className="text-[11px] text-gray-500 truncate">{clean.secondaryText}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-between pt-3">
                <button
                  type="button"
                  onClick={() => setModalStep(1)}
                  className="text-gray-500 text-xs hover:underline"
                >
                  ← Volver a buscar
                </button>
                <button
                  type="submit"
                  disabled={creandoCliente}
                  className="bg-blue-600 text-white px-4 py-2 rounded-xl text-xs font-medium hover:bg-blue-700 transition-colors flex items-center space-x-1"
                >
                  {creandoCliente ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span>Guardar y Continuar →</span>}
                </button>
              </div>
            </form>
          )}

          {modalStep === 3 && (
            <div className="space-y-3">
              <div className="bg-gray-50 p-2.5 rounded-lg border border-gray-200 flex justify-between items-center text-xs">
                <div>
                  <span className="font-semibold text-gray-800">
                    {clientData.apellido === '(Empresa)'
                      ? clientData.nombre
                      : `${clientData.nombre} ${clientData.apellido}`.trim()}
                  </span>
                  {clientData.cuentaCorrienteHabilitada && (
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">
                      🏛️ Cta. Cte.
                    </span>
                  )}
                  {clientData.telefono && <span className="text-gray-500 ml-2">({clientData.telefono})</span>}
                </div>
                <button
                  type="button"
                  onClick={() => setModalStep(1)}
                  className="text-blue-600 hover:underline font-medium"
                >
                  Cambiar
                </button>
              </div>

              {(clientData.apellido === '(Empresa)' ||
                clientData.apellido === '(Institución)' ||
                (clientData.email || '').toLowerCase().endsWith('@empresa.brunoremises.com.ar')) && (
                <div>
                  <label className="block text-xs font-medium text-amber-900 mb-0.5">
                    👤 ¿Quién viaja? (Opcional — empleado / autorizado)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={pasajeroAutorizado}
                    onChange={(e) => setPasajeroAutorizado(e.target.value)}
                    placeholder="Ej: María López / Turno noche (queda registrado en el resumen de Cta. Cte.)"
                    className="w-full px-3 py-1.5 border border-amber-300 bg-amber-50/40 rounded-lg text-xs font-medium focus:ring-2 focus:ring-amber-400 focus:outline-none"
                  />
                </div>
              )}

              {/* Origen */}
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-0.5">Punto de Origen *</label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={tripData.origen}
                    onFocus={() => {
                      setFocusedAddressField('nv-origen');
                      setHighlightedSuggestionIdx(-1);
                    }}
                    onBlur={() =>
                      setTimeout(() => setFocusedAddressField((prev) => (prev === 'nv-origen' ? null : prev)), 150)
                    }
                    onKeyDown={(e) =>
                      handleAddressKeyDown(
                        e,
                        focusedAddressField === 'nv-origen' && !isOrigenSelected ? origenSuggestions : [],
                        (sug) =>
                          seleccionarSugerenciaDireccion(
                            sug,
                            'nv-origen',
                            tripData.origen,
                            (dir) => setTripData((prev) => ({ ...prev, origen: dir })),
                            setOrigenCoords,
                            setIsOrigenSelected,
                            setOrigenSuggestions
                          ),
                        () => {
                          setOrigenSuggestions([]);
                          setFocusedAddressField(null);
                        }
                      )
                    }
                    onChange={(e) => {
                      setTripData({ ...tripData, origen: e.target.value });
                      setOrigenCoords(null);
                      setIsOrigenSelected(false);
                      setFocusedAddressField('nv-origen');
                      setHighlightedSuggestionIdx(-1);
                    }}
                    className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                    placeholder="Ej: Sarmiento 340, 10 y 21, Calle 21..."
                  />
                  {focusedAddressField === 'nv-origen' && origenSuggestions.length > 0 && !isOrigenSelected && (
                    <div className="absolute z-30 left-0 right-0 bg-white mt-1 border border-gray-200 rounded-lg shadow-xl max-h-44 overflow-y-auto divide-y divide-gray-100">
                      <div className="px-2.5 py-1 bg-slate-50 flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase">
                        <span>Sugerencias (↑↓ Enter • Esc)</span>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setOrigenSuggestions([]);
                            setFocusedAddressField(null);
                          }}
                          className="text-slate-400 hover:text-slate-700 px-1"
                          title="Cerrar sugerencias"
                        >
                          ✕
                        </button>
                      </div>
                      {origenSuggestions.slice(0, 4).map((sug, idx) => {
                        const clean = formatCleanAddress(sug, tripData.origen);
                        return (
                          <div
                            key={idx}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              seleccionarSugerenciaDireccion(
                                sug,
                                'nv-origen',
                                tripData.origen,
                                (dir) => setTripData((prev) => ({ ...prev, origen: dir })),
                                setOrigenCoords,
                                setIsOrigenSelected,
                                setOrigenSuggestions
                              );
                            }}
                            className={`p-2 cursor-pointer text-xs transition-colors ${
                              highlightedSuggestionIdx === idx ? 'bg-blue-50 text-blue-900' : 'hover:bg-gray-50'
                            }`}
                          >
                            <div className="font-semibold text-gray-800">{clean.mainText}</div>
                            {clean.secondaryText && (
                              <div className="text-[11px] text-gray-500 truncate">{clean.secondaryText}</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setTripData((prev) => ({
                        ...prev,
                        origen: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                      }));
                      setOrigenCoords({ lat: -34.9011383, lon: -60.0137782 });
                      setIsOrigenSelected(true);
                      setOrigenSuggestions([]);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-colors"
                    title="Avenida Sarmiento 271, Chivilcoy"
                  >
                    🏢 Agencia
                  </button>
                  {clientFrequentPlaces.map((lug, idx) => (
                    <button
                      key={`nv-orig-freq-${idx}`}
                      type="button"
                      onClick={() => {
                        setTripData((prev) => ({ ...prev, origen: lug.direccion }));
                        if (lug.lat && lug.lon) {
                          setOrigenCoords({ lat: Number(lug.lat), lon: Number(lug.lon) });
                        } else {
                          setOrigenCoords(null);
                        }
                        setIsOrigenSelected(true);
                        setOrigenSuggestions([]);
                      }}
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition-colors max-w-[200px] truncate"
                      title={lug.direccion}
                    >
                      ⭐ {lug.alias}
                    </button>
                  ))}
                  {frequentAddresses.origenes
                    .filter((dir) => !clientFrequentPlaces.some((l) => l.direccion === dir))
                    .slice(0, 3)
                    .map((dir, idx) => (
                      <button
                        key={`nv-orig-hab-${idx}`}
                        type="button"
                        onClick={() => {
                          setTripData((prev) => ({ ...prev, origen: dir }));
                          setOrigenCoords(null);
                          setIsOrigenSelected(true);
                          setOrigenSuggestions([]);
                        }}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 text-gray-800 border border-gray-200 transition-colors max-w-[180px] truncate"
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
                  <label className="block text-xs font-medium text-gray-700">
                    Punto de Destino {!tripData.esRecorrido ? '*' : '(Recorrido abierto)'}
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-300 cursor-pointer text-[11px] font-bold text-amber-900 hover:bg-amber-100 transition-colors">
                    <input
                      type="checkbox"
                      checked={Boolean(tripData.esRecorrido)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setTripData((prev) => ({
                          ...prev,
                          esRecorrido: checked,
                          destino: checked
                            ? 'Recorrido (destino a indicar)'
                            : prev.destino === 'Recorrido (destino a indicar)'
                              ? ''
                              : prev.destino,
                          conRetorno: checked ? false : prev.conRetorno,
                        }));
                        if (checked) {
                          setDestinoCoords(null);
                          setIsDestinoSelected(false);
                          setDestinoSuggestions([]);
                        }
                      }}
                      className="h-3.5 w-3.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                    />
                    <span>🛣️ Recorrido (sin destino fijo)</span>
                  </label>
                </div>
                {tripData.esRecorrido && (
                  <p className="mb-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    ℹ️ El cliente indicará el destino al chofer durante el viaje. Se iniciará con la tarifa base / bajada de bandera y el importe final se calculará según el recorrido real.
                  </p>
                )}
                <div className="relative">
                  <input
                    type="text"
                    required={!tripData.esRecorrido}
                    disabled={Boolean(tripData.esRecorrido)}
                    value={tripData.destino}
                    onFocus={() => {
                      if (tripData.esRecorrido) return;
                      setFocusedAddressField('nv-destino');
                      setHighlightedSuggestionIdx(-1);
                    }}
                    onBlur={() =>
                      setTimeout(() => setFocusedAddressField((prev) => (prev === 'nv-destino' ? null : prev)), 150)
                    }
                    onKeyDown={(e) =>
                      handleAddressKeyDown(
                        e,
                        focusedAddressField === 'nv-destino' && !isDestinoSelected ? destinoSuggestions : [],
                        (sug) =>
                          seleccionarSugerenciaDireccion(
                            sug,
                            'nv-destino',
                            tripData.destino,
                            (dir) => setTripData((prev) => ({ ...prev, destino: dir })),
                            setDestinoCoords,
                            setIsDestinoSelected,
                            setDestinoSuggestions
                          ),
                        () => {
                          setDestinoSuggestions([]);
                          setFocusedAddressField(null);
                        }
                      )
                    }
                    onChange={(e) => {
                      setTripData({ ...tripData, destino: e.target.value });
                      setDestinoCoords(null);
                      setIsDestinoSelected(false);
                      setFocusedAddressField('nv-destino');
                      setHighlightedSuggestionIdx(-1);
                    }}
                    className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm disabled:bg-amber-50/70 disabled:text-amber-900 disabled:font-semibold"
                    placeholder="Ej: Rivadavia 250, 10 y 21, Sarmiento y 21..."
                  />
                  {!tripData.esRecorrido && focusedAddressField === 'nv-destino' && destinoSuggestions.length > 0 && !isDestinoSelected && (
                    <div className="absolute z-30 left-0 right-0 bg-white mt-1 border border-gray-200 rounded-lg shadow-xl max-h-44 overflow-y-auto divide-y divide-gray-100">
                      <div className="px-2.5 py-1 bg-slate-50 flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase">
                        <span>Sugerencias (↑↓ Enter • Esc)</span>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setDestinoSuggestions([]);
                            setFocusedAddressField(null);
                          }}
                          className="text-slate-400 hover:text-slate-700 px-1"
                          title="Cerrar sugerencias"
                        >
                          ✕
                        </button>
                      </div>
                      {destinoSuggestions.slice(0, 4).map((sug, idx) => {
                        const clean = formatCleanAddress(sug, tripData.destino);
                        return (
                          <div
                            key={idx}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              seleccionarSugerenciaDireccion(
                                sug,
                                'nv-destino',
                                tripData.destino,
                                (dir) => setTripData((prev) => ({ ...prev, destino: dir })),
                                setDestinoCoords,
                                setIsDestinoSelected,
                                setDestinoSuggestions
                              );
                            }}
                            className={`p-2 cursor-pointer text-xs transition-colors ${
                              highlightedSuggestionIdx === idx ? 'bg-emerald-50 text-emerald-900' : 'hover:bg-gray-50'
                            }`}
                          >
                            <div className="font-semibold text-gray-800">{clean.mainText}</div>
                            {clean.secondaryText && (
                              <div className="text-[11px] text-gray-500 truncate">{clean.secondaryText}</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                {!tripData.esRecorrido && (
                <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setTripData((prev) => ({
                        ...prev,
                        destino: 'Agencia (Avenida Sarmiento 271, Chivilcoy)',
                      }));
                      setDestinoCoords({ lat: -34.9011383, lon: -60.0137782 });
                      setIsDestinoSelected(true);
                      setDestinoSuggestions([]);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-colors"
                    title="Avenida Sarmiento 271, Chivilcoy"
                  >
                    🏢 Agencia
                  </button>
                  {clientFrequentPlaces.map((lug, idx) => (
                    <button
                      key={`nv-dest-freq-${idx}`}
                      type="button"
                      onClick={() => {
                        setTripData((prev) => ({ ...prev, destino: lug.direccion }));
                        if (lug.lat && lug.lon) {
                          setDestinoCoords({ lat: Number(lug.lat), lon: Number(lug.lon) });
                        } else {
                          setDestinoCoords(null);
                        }
                        setIsDestinoSelected(true);
                        setDestinoSuggestions([]);
                      }}
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors max-w-[200px] truncate"
                      title={lug.direccion}
                    >
                      ⭐ {lug.alias}
                    </button>
                  ))}
                  {frequentAddresses.destinos
                    .filter((dir) => !clientFrequentPlaces.some((l) => l.direccion === dir))
                    .slice(0, 3)
                    .map((dir, idx) => (
                      <button
                        key={`nv-dest-hab-${idx}`}
                        type="button"
                        onClick={() => {
                          setTripData((prev) => ({ ...prev, destino: dir }));
                          setDestinoCoords(null);
                          setIsDestinoSelected(true);
                          setDestinoSuggestions([]);
                        }}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 text-gray-800 border border-gray-200 transition-colors max-w-[180px] truncate"
                        title={dir}
                      >
                        🏁 {dir}
                      </button>
                    ))}
                </div>
                )}
              </div>

              {!tripData.esRecorrido && (
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-sky-50/70 border border-sky-200 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={Boolean((tripData as any).conRetorno)}
                  onChange={(e) => {
                    setTripData((prev: any) => ({ ...prev, conRetorno: e.target.checked }));
                  }}
                  className="h-4 w-4 rounded border-sky-300 text-sky-600 focus:ring-sky-500"
                />
                <div>
                  <span className="font-bold text-sky-900">🔄 Con retorno (Ida y vuelta)</span>
                  <span className="block text-[10px] text-sky-700">
                    Cotiza el recorrido completo hasta el destino y regreso al origen.
                  </span>
                </div>
              </label>
              )}

              <div className="flex justify-between items-center pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setModalStep(1)}
                  className="text-gray-500 text-xs hover:underline"
                >
                  ← Cambiar pasajero
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!tripData.origen.trim() || (!tripData.esRecorrido && !tripData.destino.trim())) {
                      toast.error(
                        tripData.esRecorrido
                          ? 'Completá el punto de origen para continuar'
                          : 'Completá origen y destino para continuar'
                      );
                      return;
                    }
                    setModalStep(4);
                  }}
                  className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-xl text-xs font-bold transition-colors"
                >
                  Siguiente →
                </button>
              </div>
            </div>
          )}

          {modalStep === 4 && (
            <form onSubmit={modalMode === 'reserva' ? handleCrearReserva : handleCrearViaje} className="space-y-3">
              {/* Resumen compacto del recorrido */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-slate-800">
                    {clientData.nombre} {clientData.apellido}
                    {clientData.telefono ? ` (${clientData.telefono})` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setModalStep(3)}
                    className="text-blue-600 hover:underline font-medium"
                  >
                    Editar ruta
                  </button>
                </div>
                <p className="text-slate-600 truncate">
                  📍 <strong>Origen:</strong> {tripData.origen}
                </p>
                <p className="text-slate-600 truncate">
                  🏁 <strong>Destino:</strong> {tripData.destino}
                </p>
              </div>

              {modalMode === 'viaje' ? (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <label className="block text-xs font-medium text-gray-700 flex items-center gap-2">
                        <span>Precio Estimado ($)</span>
                        {calculandoPrecioNuevoViaje && (
                          <span className="inline-flex items-center text-[11px] text-blue-600 font-semibold">
                            <Loader2 className="w-3 h-3 animate-spin mr-1" /> Calculando...
                          </span>
                        )}
                      </label>
                      {ejecutarCalculoPrecioNuevoViaje && !tripData.esRecorrido && (
                        <button
                          type="button"
                          onClick={ejecutarCalculoPrecioNuevoViaje}
                          disabled={calculandoPrecioNuevoViaje || !tripData.origen.trim() || !tripData.destino.trim()}
                          className="text-[11px] text-blue-700 hover:text-blue-900 font-bold underline cursor-pointer disabled:opacity-40"
                          title="Recalcular tarifa con el origen y destino actuales"
                        >
                          {calculandoPrecioNuevoViaje ? 'Calculando...' : '⚡ Recalcular'}
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      min="0"
                      value={tripData.precio}
                      onChange={(e) => setTripData({ ...tripData, precio: e.target.value })}
                      placeholder={
                        tripData.esRecorrido
                          ? 'Opcional (toma bajada de bandera al crear)'
                          : 'Se calcula automáticamente...'
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-base font-bold text-emerald-700"
                    />
                    {distanciaEstimada !== null && !tripData.esRecorrido && (
                      <p className="text-[11px] text-emerald-700 font-medium mt-1">
                        🛣️ Distancia estimada: {distanciaEstimada} km
                      </p>
                    )}
                    <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1.5">
                      {tripData.esRecorrido
                        ? '🛣️ Modo Recorrido: si dejás el importe vacío, se asigna la bajada de bandera como base y el chofer cobra según el recorrido real.'
                        : 'ℹ️ Valor estimativo: el importe final puede variar por desvíos, paradas adicionales o tiempo de espera.'}
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      🚖 Asignar Chofer (Opcional)
                    </label>
                    <select
                      value={tripData.choferId}
                      onChange={(e) => setTripData({ ...tripData, choferId: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                    >
                      <option value="">Asignación automática del sistema</option>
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
                    <p className="text-[11px] text-gray-500 mt-1">
                      Si no elegís ningún chofer, el sistema lo asignará automáticamente al móvil óptimo.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">Tipo de Reserva</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setReservaData((prev) => ({ ...prev, tipo: 'UNICA' }))}
                        className={`py-1.5 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                          reservaData.tipo === 'UNICA'
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                        }`}
                      >
                        Reserva Única
                      </button>
                      <button
                        type="button"
                        onClick={() => setReservaData((prev) => ({ ...prev, tipo: 'PERIODICA' }))}
                        className={`py-1.5 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                          reservaData.tipo === 'PERIODICA'
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                        }`}
                      >
                        Reserva Periódica
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-0.5">Fecha de Inicio *</label>
                      <input
                        type="date"
                        required
                        value={reservaData.fechaInicio}
                        onChange={(e) => setReservaData((prev) => ({ ...prev, fechaInicio: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-0.5">Hora de Inicio *</label>
                      <input
                        type="time"
                        required
                        value={reservaData.horaInicio}
                        onChange={(e) => setReservaData((prev) => ({ ...prev, horaInicio: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                      />
                    </div>
                  </div>

                  {reservaData.tipo === 'PERIODICA' && (
                    <div className="p-3 bg-blue-50/70 rounded-xl border border-blue-100 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-0.5">Fecha de Fin</label>
                          <input
                            type="date"
                            value={reservaData.fechaFin}
                            onChange={(e) => setReservaData((prev) => ({ ...prev, fechaFin: e.target.value }))}
                            className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-0.5">Hora Fin (opc.)</label>
                          <input
                            type="time"
                            value={reservaData.horaFin}
                            onChange={(e) => setReservaData((prev) => ({ ...prev, horaFin: e.target.value }))}
                            className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs bg-white"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1">Días de la Semana</label>
                        <div className="flex flex-wrap gap-1.5">
                          {DIAS_SEMANA_OPCIONES.map((d) => {
                            const selected = reservaData.diasSemana.includes(d.value);
                            return (
                              <button
                                key={d.value}
                                type="button"
                                onClick={() =>
                                  setReservaData((prev) => ({
                                    ...prev,
                                    diasSemana: selected
                                      ? prev.diasSemana.filter((x) => x !== d.value)
                                      : [...prev.diasSemana, d.value],
                                  }))
                                }
                                className={`px-2 py-1 rounded text-[11px] font-semibold border transition-colors ${
                                  selected
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'
                                }`}
                              >
                                {d.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-0.5">Observaciones</label>
                <textarea
                  value={tripData.observaciones}
                  onChange={(e) => setTripData({ ...tripData, observaciones: e.target.value })}
                  placeholder="Ej: Tocar timbre 2B, tiene equipaje..."
                  rows={2}
                  className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                />
              </div>

              <div className="flex justify-between items-center space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalStep(3)}
                  className="px-4 py-2 border border-gray-300 rounded-xl text-gray-700 text-xs font-medium hover:bg-gray-50"
                >
                  ← Atrás
                </button>
                <button
                  type="submit"
                  disabled={creandoViaje}
                  className={`${
                    modalMode === 'reserva' ? 'bg-blue-600 hover:bg-blue-700' : 'bg-green-600 hover:bg-green-700'
                  } text-white px-5 py-2 rounded-xl text-xs font-bold transition-colors flex items-center space-x-1`}
                >
                  {creandoViaje ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <span>
                      {modalMode === 'reserva'
                        ? editingReservaId
                          ? 'Guardar Cambios'
                          : 'Guardar Reserva'
                        : 'Confirmar y Despachar'}
                    </span>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
