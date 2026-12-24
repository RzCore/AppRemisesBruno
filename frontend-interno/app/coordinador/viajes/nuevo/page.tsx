'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useAppTracking } from '@/hooks/useAppTracking';
import {
  ArrowLeft,
  Save,
  Phone,
  MapPin,
  Clock,
  User,
  Car,
  AlertCircle,
  Search,
  Loader2,
  CheckCircle2
} from 'lucide-react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { clienteAuthService, coordinadorDashboardService } from '@/lib/api';
import { compararPorNumeroChofer, estadoOperativoChofer, infoEstadoChofer, prefijoMovil } from '@/lib/choferEstadoUtils';

interface ViajeFormData {
  dniCliente: string;
  nombreCliente: string;
  telefonoCliente: string;
  direccionOrigen: string;
  direccionDestino: string;
  fechaHora: string;
  tipoViaje: 'inmediato' | 'programado';
  observaciones: string;
  prioridad: 'normal' | 'alta' | 'urgente';
  metodoContacto: 'app' | 'telefono' | 'personal';
  choferId: string;
}

export default function NuevoViaje() {
  const router = useRouter();
  const { user } = useAuth();
  useAppTracking('COORDINADOR_NUEVO_VIAJE');

  const [formData, setFormData] = useState<ViajeFormData>({
    dniCliente: '',
    nombreCliente: '',
    telefonoCliente: '',
    direccionOrigen: '',
    direccionDestino: '',
    fechaHora: new Date().toISOString().slice(0, 16),
    tipoViaje: 'inmediato',
    observaciones: '',
    prioridad: 'normal',
    metodoContacto: 'telefono',
    choferId: ''
  });

  const [isLoading, setIsLoading] = useState(false);
  const [buscandoCliente, setBuscandoCliente] = useState(false);
  const [clienteEncontrado, setClienteEncontrado] = useState(false);
  const [clienteIdEncontrado, setClienteIdEncontrado] = useState<string | null>(null);
  const [choferesDisponibles, setChoferesDisponibles] = useState<any[]>([]);
  const [origenSuggestions, setOrigenSuggestions] = useState<any[]>([]);
  const [destinoSuggestions, setDestinoSuggestions] = useState<any[]>([]);
  const [isOrigenSelected, setIsOrigenSelected] = useState(false);
  const [isDestinoSelected, setIsDestinoSelected] = useState(false);
  const [origenCoords, setOrigenCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [destinoCoords, setDestinoCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [focusedField, setFocusedField] = useState<'origen' | 'destino' | null>(null);
  const [precio, setPrecio] = useState('');
  const [calculandoPrecio, setCalculandoPrecio] = useState(false);
  const [distanciaEstimada, setDistanciaEstimada] = useState<number | null>(null);
  const [conRetorno, setConRetorno] = useState(false);

  const calcularPrecioViaje = async (silencioso = false) => {
    const origenTrim = formData.direccionOrigen.trim();
    const destinoTrim = formData.direccionDestino.trim();
    if (origenTrim.length < 3 || destinoTrim.length < 3) {
      if (!silencioso) toast.error('Ingresá origen y destino para calcular la tarifa');
      return;
    }
    setCalculandoPrecio(true);
    try {
      const res = await coordinadorDashboardService.calcularPrecio(origenTrim, destinoTrim, {
        latOrigen: origenCoords?.lat,
        lonOrigen: origenCoords?.lon,
        latDestino: destinoCoords?.lat,
        lonDestino: destinoCoords?.lon,
        clienteId: clienteIdEncontrado || undefined,
        conRetorno,
      });
      if (res.success && res.data) {
        const nuevoPrecio = res.data.precio ?? res.data.precioEstimado ?? res.data.precioSugerido;
        if (nuevoPrecio !== undefined && nuevoPrecio !== null) {
          setPrecio(String(nuevoPrecio));
        }
        if (res.data.distanciaKm !== undefined) {
          setDistanciaEstimada(Number(res.data.distanciaKm));
        }
        if (res.data.coords?.origen && !origenCoords) {
          setOrigenCoords(res.data.coords.origen);
          setIsOrigenSelected(true);
        }
        if (res.data.coords?.destino && !destinoCoords) {
          setDestinoCoords(res.data.coords.destino);
          setIsDestinoSelected(true);
        }
      } else if (!silencioso) {
        toast.error(res.message || 'No se pudo calcular la tarifa');
      }
    } catch {
      if (!silencioso) toast.error('Error al calcular la tarifa');
    } finally {
      setCalculandoPrecio(false);
    }
  };

  useEffect(() => {
    const origenTrim = formData.direccionOrigen.trim();
    const destinoTrim = formData.direccionDestino.trim();
    const ambosSel = isOrigenSelected && isDestinoSelected;
    const ambosEscritos = origenTrim.length >= 4 && destinoTrim.length >= 4;
    if (origenTrim.length < 3 || destinoTrim.length < 3 || (!ambosSel && !ambosEscritos)) {
      setDistanciaEstimada(null);
      return;
    }
    const timer = setTimeout(() => {
      calcularPrecioViaje(true);
    }, ambosSel ? 300 : 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData.direccionOrigen, formData.direccionDestino, isOrigenSelected, isDestinoSelected, origenCoords, destinoCoords, clienteIdEncontrado, conRetorno]);

  useEffect(() => {
    if (isOrigenSelected || !formData.direccionOrigen || formData.direccionOrigen.trim().length < 3) {
      setOrigenSuggestions([]);
      return;
    }
    let cancelado = false;
    const t = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.buscarSugerencias(formData.direccionOrigen.trim(), 'nuevo-origen');
        if (!cancelado && res.success && Array.isArray(res.data)) {
          setOrigenSuggestions(res.data);
        }
      } catch {
        // Ignorar errores transitorios de autocompletado
      }
    }, 300);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [formData.direccionOrigen, isOrigenSelected]);

  useEffect(() => {
    if (isDestinoSelected || !formData.direccionDestino || formData.direccionDestino.trim().length < 3) {
      setDestinoSuggestions([]);
      return;
    }
    let cancelado = false;
    const t = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.buscarSugerencias(formData.direccionDestino.trim(), 'nuevo-destino');
        if (!cancelado && res.success && Array.isArray(res.data)) {
          setDestinoSuggestions(res.data);
        }
      } catch {
        // Ignorar errores transitorios de autocompletado
      }
    }, 300);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [formData.direccionDestino, isDestinoSelected]);

  useEffect(() => {
    let mounted = true;
    coordinadorDashboardService
      .getChoferesTiempoReal()
      .then((res) => {
        if (mounted && res.success && Array.isArray(res.data)) {
          setChoferesDisponibles(res.data);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const soloNumeros = (val: string) => val.replace(/\D/g, '');
  const soloLetras = (val: string) =>
    val.replace(/[^a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]/g, '');

  const buscarClientePorDni = async () => {
    const cleanDni = soloNumeros(formData.dniCliente);
    if (!cleanDni || cleanDni.length < 7 || cleanDni.length > 8) {
      toast.error('Ingrese un DNI numérico válido (7 u 8 dígitos)');
      return;
    }

    setBuscandoCliente(true);
    try {
      const response = await clienteAuthService.buscarClientePorDni(cleanDni);

      if (response.success && response.data) {
        setFormData(prev => ({
          ...prev,
          nombreCliente: `${response.data.nombre} ${response.data.apellido}`.trim(),
          telefonoCliente: soloNumeros(response.data.telefono || '')
        }));
        setClienteEncontrado(true);
        setClienteIdEncontrado(response.data.id || null);
        toast.success('Cliente encontrado');
      } else {
        setClienteEncontrado(false);
        setClienteIdEncontrado(null);
        toast.error('Cliente no encontrado. Puede ingresar los datos manualmente');
      }
    } catch (error) {
      setClienteEncontrado(false);
      setClienteIdEncontrado(null);
      toast.error('Error al buscar cliente');
    } finally {
      setBuscandoCliente(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      formData.dniCliente.length > 0 &&
      (formData.dniCliente.length < 7 || formData.dniCliente.length > 8)
    ) {
      toast.error('El DNI debe tener 7 u 8 dígitos numéricos');
      return;
    }
    if (!formData.nombreCliente.trim() || /\d/.test(formData.nombreCliente)) {
      toast.error('El nombre del cliente solo puede contener letras');
      return;
    }
    if (formData.telefonoCliente.trim().length > 0 && formData.telefonoCliente.trim().length < 8) {
      toast.error('Ingrese un teléfono válido (al menos 8 dígitos numéricos)');
      return;
    }

    if (!isOrigenSelected || !origenCoords || !Number.isFinite(origenCoords.lat) || !Number.isFinite(origenCoords.lon)) {
      toast.error('Seleccioná el origen desde la lista de sugerencias.');
      return;
    }
    if (!isDestinoSelected || !destinoCoords || !Number.isFinite(destinoCoords.lat) || !Number.isFinite(destinoCoords.lon)) {
      toast.error('Seleccioná el destino desde la lista de sugerencias.');
      return;
    }

    setIsLoading(true);

    try {
      const coordsOrigenFinal = origenCoords;
      const coordsDestinoFinal = destinoCoords;

      const payload = {
        origen: formData.direccionOrigen,
        destino: formData.direccionDestino,
        origenDetallado: coordsOrigenFinal ? `${coordsOrigenFinal.lat},${coordsOrigenFinal.lon}` : undefined,
        destinoDetallado: coordsDestinoFinal ? `${coordsDestinoFinal.lat},${coordsDestinoFinal.lon}` : undefined,
        precio: precio || '0',
        fecha:
          formData.tipoViaje === 'inmediato'
            ? new Date().toISOString()
            : new Date(formData.fechaHora).toISOString(),
        clienteNombre: formData.nombreCliente.trim(),
        clienteTelefono: formData.telefonoCliente.trim() || '',
        clienteId: clienteIdEncontrado || null,
        prioridad: formData.prioridad.toUpperCase(),
        observaciones: formData.observaciones,
        choferId: formData.choferId || undefined,
        conRetorno,
      };

      let res = await coordinadorDashboardService.createViaje(payload);

      if (res && !res.success && res.code === 'BLOQUEO_MUTUO_EXISTENTE') {
        const confirmar = window.confirm(
          `${res.message || 'Existe un bloqueo mutuo entre este chofer y el pasajero.'}\n\n¿Querés forzar la asignación de todas formas?`
        );
        if (confirmar) {
          res = await coordinadorDashboardService.createViaje({
            ...payload,
            forzarBloqueo: true
          });
        }
      }

      if (res.success) {
        toast.success(
          formData.choferId
            ? 'Viaje creado y despachado al chofer seleccionado'
            : 'Viaje creado — asignación automática del sistema en curso'
        );
        router.push('/coordinador/dashboard');
      } else {
        toast.error(res.message || 'Error al crear el viaje');
      }
    } catch (error) {
      toast.error('Error al crear el viaje');
      console.error('Error:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (field: keyof ViajeFormData, value: string) => {
    let cleanValue = value;
    if (field === 'dniCliente') {
      cleanValue = soloNumeros(value).slice(0, 8);
    } else if (field === 'nombreCliente') {
      cleanValue = soloLetras(value);
    } else if (field === 'telefonoCliente') {
      cleanValue = soloNumeros(value).slice(0, 15);
    }

    setFormData(prev => ({
      ...prev,
      [field]: cleanValue
    }));

    // Reset cliente encontrado si cambia el DNI
    if (field === 'dniCliente') {
      setClienteEncontrado(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white shadow-sm border-b">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center py-4">
            <Link
              href="/coordinador/dashboard"
              className="mr-4 p-2 text-gray-600 hover:text-gray-900 rounded-lg hover:bg-gray-100"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>

            <div>
              <h1 className="text-2xl font-bold text-gray-900">Nuevo Viaje</h1>
              <p className="text-sm text-gray-600">Crear un nuevo viaje manualmente</p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Información del Cliente */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
              <User className="h-5 w-5 mr-2" />
              Información del Cliente
            </h2>

            <div className="space-y-4">
              {/* DNI del Cliente */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  DNI del Cliente (opcional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={formData.dniCliente}
                    onChange={(e) => handleInputChange('dniCliente', e.target.value)}
                    className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder="12345678"
                    maxLength={8}
                  />
                  <button
                    type="button"
                    onClick={buscarClientePorDni}
                    disabled={buscandoCliente || !formData.dniCliente}
                    className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                  >
                    {buscandoCliente ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Buscando...
                      </>
                    ) : clienteEncontrado ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        Encontrado
                      </>
                    ) : (
                      <>
                        <Search className="h-4 w-4" />
                        Buscar
                      </>
                    )}
                  </button>
                </div>
                {clienteEncontrado && (
                  <p className="mt-1 text-sm text-green-600 flex items-center gap-1">
                    <CheckCircle2 className="h-4 w-4" />
                    Cliente encontrado en el sistema
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Nombre del Cliente *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={formData.nombreCliente}
                    onChange={(e) => handleInputChange('nombreCliente', e.target.value)}
                    disabled={clienteEncontrado}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-gray-100 disabled:cursor-not-allowed"
                    placeholder="Nombre completo"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Teléfono (opcional)
                  </label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
                    <input
                      type="tel"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={15}
                      value={formData.telefonoCliente}
                      onChange={(e) => handleInputChange('telefonoCliente', e.target.value)}
                      disabled={clienteEncontrado}
                      className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-gray-100 disabled:cursor-not-allowed"
                      placeholder="2346551234"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Detalles del Viaje */}
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
              <Car className="h-5 w-5 mr-2" />
              Detalles del Viaje
            </h2>

            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Dirección de Origen *
                  </label>
                  <div className="relative">
                    <MapPin className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
                    <input
                      type="text"
                      required
                      value={formData.direccionOrigen}
                      onFocus={() => setFocusedField('origen')}
                      onBlur={() => setTimeout(() => setFocusedField((prev) => (prev === 'origen' ? null : prev)), 150)}
                      onChange={(e) => {
                        handleInputChange('direccionOrigen', e.target.value);
                        setOrigenCoords(null);
                        setIsOrigenSelected(false);
                        setFocusedField('origen');
                      }}
                      className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder="Calle y número o intersección (ej: 10 y 21)"
                    />
                    {focusedField === 'origen' && origenSuggestions.length > 0 && !isOrigenSelected && (
                      <div className="absolute z-30 left-0 right-0 bg-white mt-1 border border-gray-200 rounded-lg shadow-xl max-h-44 overflow-y-auto divide-y divide-gray-100">
                        {origenSuggestions.slice(0, 4).map((sug, idx) => (
                          <div
                            key={idx}
                            onMouseDown={async (e) => {
                              e.preventDefault();
                              handleInputChange('direccionOrigen', sug.display_name || formData.direccionOrigen);
                              setIsOrigenSelected(true);
                              setOrigenSuggestions([]);
                              setFocusedField(null);
                              if (sug.lat && sug.lon) {
                                setOrigenCoords({ lat: parseFloat(sug.lat), lon: parseFloat(sug.lon) });
                              } else {
                                const completa = await coordinadorDashboardService.completarSugerencia(sug, 'nuevo-origen');
                                if (completa?.lat && completa?.lon) {
                                  setOrigenCoords({ lat: parseFloat(completa.lat), lon: parseFloat(completa.lon) });
                                }
                              }
                            }}
                            className="p-2 cursor-pointer text-xs hover:bg-blue-50 transition-colors"
                          >
                            <div className="font-semibold text-gray-800">{sug.display_name}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Dirección de Destino *
                  </label>
                  <div className="relative">
                    <MapPin className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
                    <input
                      type="text"
                      required
                      value={formData.direccionDestino}
                      onFocus={() => setFocusedField('destino')}
                      onBlur={() => setTimeout(() => setFocusedField((prev) => (prev === 'destino' ? null : prev)), 150)}
                      onChange={(e) => {
                        handleInputChange('direccionDestino', e.target.value);
                        setDestinoCoords(null);
                        setIsDestinoSelected(false);
                        setFocusedField('destino');
                      }}
                      className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder="Calle y número o intersección (ej: Sarmiento y 21)"
                    />
                    {focusedField === 'destino' && destinoSuggestions.length > 0 && !isDestinoSelected && (
                      <div className="absolute z-30 left-0 right-0 bg-white mt-1 border border-gray-200 rounded-lg shadow-xl max-h-44 overflow-y-auto divide-y divide-gray-100">
                        {destinoSuggestions.slice(0, 4).map((sug, idx) => (
                          <div
                            key={idx}
                            onMouseDown={async (e) => {
                              e.preventDefault();
                              handleInputChange('direccionDestino', sug.display_name || formData.direccionDestino);
                              setIsDestinoSelected(true);
                              setDestinoSuggestions([]);
                              setFocusedField(null);
                              if (sug.lat && sug.lon) {
                                setDestinoCoords({ lat: parseFloat(sug.lat), lon: parseFloat(sug.lon) });
                              } else {
                                const completa = await coordinadorDashboardService.completarSugerencia(sug, 'nuevo-destino');
                                if (completa?.lat && completa?.lon) {
                                  setDestinoCoords({ lat: parseFloat(completa.lat), lon: parseFloat(completa.lon) });
                                }
                              }
                            }}
                            className="p-2 cursor-pointer text-xs hover:bg-emerald-50 transition-colors"
                          >
                            <div className="font-semibold text-gray-800">{sug.display_name}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-lg border border-sky-200 bg-sky-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={conRetorno}
                  onChange={(e) => setConRetorno(e.target.checked)}
                  className="h-4 w-4 rounded border-sky-300 text-sky-600 focus:ring-sky-500"
                />
                <div>
                  <span className="text-sm font-semibold text-sky-900">🔄 Con retorno (Ida y vuelta)</span>
                  <span className="block text-xs text-sky-700">
                    Calcula el recorrido completo de ida hasta el destino y regreso al origen.
                  </span>
                </div>
              </label>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Tipo de Viaje
                  </label>
                  <select
                    value={formData.tipoViaje}
                    onChange={(e) => handleInputChange('tipoViaje', e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="inmediato">Inmediato</option>
                    <option value="programado">Programado</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Fecha y Hora *
                  </label>
                  <div className="relative">
                    <Clock className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
                    <input
                      type="datetime-local"
                      required
                      value={formData.fechaHora}
                      onChange={(e) => handleInputChange('fechaHora', e.target.value)}
                      className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Prioridad
                  </label>
                  <select
                    value={formData.prioridad}
                    onChange={(e) => handleInputChange('prioridad', e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="normal">Normal</option>
                    <option value="alta">Alta</option>
                    <option value="urgente">Urgente</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Método de Contacto
                </label>
                <div className="flex space-x-4">
                  <label className="flex items-center">
                    <input
                      type="radio"
                      name="metodoContacto"
                      value="app"
                      checked={formData.metodoContacto === 'app'}
                      onChange={(e) => handleInputChange('metodoContacto', e.target.value)}
                      className="mr-2"
                    />
                    <span className="text-sm">App</span>
                  </label>
                  <label className="flex items-center">
                    <input
                      type="radio"
                      name="metodoContacto"
                      value="telefono"
                      checked={formData.metodoContacto === 'telefono'}
                      onChange={(e) => handleInputChange('metodoContacto', e.target.value)}
                      className="mr-2"
                    />
                    <span className="text-sm">Teléfono</span>
                  </label>
                  <label className="flex items-center">
                    <input
                      type="radio"
                      name="metodoContacto"
                      value="personal"
                      checked={formData.metodoContacto === 'personal'}
                      onChange={(e) => handleInputChange('metodoContacto', e.target.value)}
                      className="mr-2"
                    />
                    <span className="text-sm">Personal</span>
                  </label>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-medium text-gray-700">
                    Importe Estimado ($)
                  </label>
                  <button
                    type="button"
                    onClick={() => calcularPrecioViaje(false)}
                    disabled={calculandoPrecio || !formData.direccionOrigen.trim() || !formData.direccionDestino.trim()}
                    className="text-xs text-blue-600 hover:text-blue-800 font-semibold underline disabled:opacity-40"
                  >
                    {calculandoPrecio ? 'Calculando...' : '⚡ Recalcular'}
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  value={precio}
                  onChange={(e) => setPrecio(e.target.value)}
                  placeholder="Se calcula automáticamente al ingresar origen y destino..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg font-bold text-emerald-700 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
                {distanciaEstimada !== null && (
                  <p className="mt-1 text-xs text-emerald-700 font-medium">
                    🛣️ Distancia estimada: {distanciaEstimada} km
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  🚖 Asignar Chofer (Opcional)
                </label>
                <select
                  value={formData.choferId}
                  onChange={(e) => handleInputChange('choferId', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                >
                  <option value="">Asignación automática del sistema</option>
                  {[...choferesDisponibles]
                    .filter((c) => c.isOnline !== false)
                    .sort(compararPorNumeroChofer)
                    .map((c) => {
                    const info = infoEstadoChofer(estadoOperativoChofer(c.id, choferesDisponibles));
                    return (
                      <option key={c.id} value={c.id} style={info.style}>
                        {info.icono} {prefijoMovil(c)}{c.nombre} {c.apellido} — {c.vehiculo?.patente || 'Auto'} ({info.texto})
                        {c.enParadaVirtual ? ' [En Base]' : ''}
                      </option>
                    );
                  })}
                </select>
                <p className="mt-1 text-xs text-gray-500">
                  Si no seleccionás ningún chofer, el sistema lo asignará automáticamente al mejor móvil disponible.
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Observaciones
                </label>
                <textarea
                  value={formData.observaciones}
                  onChange={(e) => handleInputChange('observaciones', e.target.value)}
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="Información adicional, instrucciones especiales..."
                />
              </div>
            </div>
          </div>

          {/* Botones de acción */}
          <div className="flex justify-end space-x-4">
            <Link
              href="/coordinador/dashboard"
              className="px-6 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
            >
              Cancelar
            </Link>

            <button
              type="submit"
              disabled={isLoading}
              className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center space-x-2"
            >
              <Save className="h-4 w-4" />
              <span>{isLoading ? 'Creando...' : 'Crear Viaje'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}