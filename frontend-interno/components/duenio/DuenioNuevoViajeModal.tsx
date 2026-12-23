'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Loader2, MapPin, Car, User, Phone, Calculator, Send, Building2, CreditCard, AlertTriangle, UserPlus, Check } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { coordinadorDashboardService } from '@/lib/api';

interface Coords {
  lat: number;
  lon: number;
}

interface RemiseriaLite {
  id: string;
  nombreFantasia?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
  choferes: any[];
  remiserias?: RemiseriaLite[];
  remiseriaId?: string;
}

const soloNumeros = (val: string) => val.replace(/\D/g, '');

function useGeocodeSuggestions(query: string, enabled: boolean, campo: string) {
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const trimmed = query.trim();
    if (!enabled || trimmed.length < 3) {
      setSuggestions([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await coordinadorDashboardService.buscarSugerencias(trimmed, campo);
        if (!cancelled && res.success && Array.isArray(res.data)) {
          setSuggestions(res.data.slice(0, 6));
        } else if (!cancelled) {
          setSuggestions([]);
        }
      } catch {
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, enabled, campo]);
  return [suggestions, setSuggestions, loading] as const;
}

export default function DuenioNuevoViajeModal({
  open,
  onClose,
  onCreated,
  choferes,
  remiserias = [],
  remiseriaId,
}: Props) {
  const [selectedRemiseriaId, setSelectedRemiseriaId] = useState(remiseriaId || remiserias[0]?.id || '');
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [clienteCuentaCorriente, setClienteCuentaCorriente] = useState(false);
  const [clienteSug, setClienteSug] = useState<any[]>([]);
  const [clienteFocus, setClienteFocus] = useState<'nombre' | 'telefono' | null>(null);
  const [mostrarAltaCliente, setMostrarAltaCliente] = useState(false);
  const [altaNombre, setAltaNombre] = useState('');
  const [altaApellido, setAltaApellido] = useState('');
  const [altaDni, setAltaDni] = useState('');
  const [altaTelefono, setAltaTelefono] = useState('');
  const [altaDireccion, setAltaDireccion] = useState('');
  const [altaCuentaCorriente, setAltaCuentaCorriente] = useState(false);
  const [creandoCliente, setCreandoCliente] = useState(false);
  const [metodoPago, setMetodoPago] = useState<'EFECTIVO' | 'TRANSFERENCIA' | 'CUENTA_CORRIENTE'>('EFECTIVO');
  const [origen, setOrigen] = useState('');
  const [destino, setDestino] = useState('');
  const [origenCoords, setOrigenCoords] = useState<Coords | null>(null);
  const [destinoCoords, setDestinoCoords] = useState<Coords | null>(null);
  const [origenSel, setOrigenSel] = useState(false);
  const [destinoSel, setDestinoSel] = useState(false);
  const [focus, setFocus] = useState<'origen' | 'destino' | null>(null);
  const [precio, setPrecio] = useState('');
  // Precio pactado con el cliente empresa (solo lo ve el dueño; el viaje lleva la tarifa del chofer)
  const [precioEmpresaEstimado, setPrecioEmpresaEstimado] = useState<number | null>(null);
  const [distanciaKm, setDistanciaKm] = useState<number | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [tipoViaje, setTipoViaje] = useState<'inmediato' | 'programado'>('inmediato');
  const [fecha, setFecha] = useState(() => new Date().toISOString().split('T')[0]);
  const [hora, setHora] = useState(() => new Date().toTimeString().slice(0, 5));
  const [choferId, setChoferId] = useState('');
  const [conRetorno, setConRetorno] = useState(false);
  const [observaciones, setObservaciones] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [bloqueoWarning, setBloqueoWarning] = useState<string | null>(null);
  const precioEditadoManualRef = useRef(false);
  const wasOpenRef = useRef(false);

  const activeRemiseriaId = selectedRemiseriaId || remiseriaId || remiserias[0]?.id || undefined;

  const [origenSug, setOrigenSug, buscandoOrigen] = useGeocodeSuggestions(origen, open && !origenSel, 'duenio-origen');
  const [destinoSug, setDestinoSug, buscandoDestino] = useGeocodeSuggestions(destino, open && !destinoSel, 'duenio-destino');

  // Búsqueda predictiva de clientes frecuentes / cuenta corriente
  useEffect(() => {
    if (!open || !clienteFocus) {
      setClienteSug([]);
      return;
    }
    const query = clienteFocus === 'nombre' ? clienteNombre.trim() : clienteTelefono.trim();
    if (query.length < 2) {
      setClienteSug([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await coordinadorDashboardService.searchClientesPredictivo(query);
      if (!cancelled && res.success && Array.isArray(res.data)) {
        setClienteSug(res.data.slice(0, 5));
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, clienteFocus, clienteNombre, clienteTelefono]);

  // Choferes activos de la remisería seleccionada: primero los conectados, luego el resto
  const choferesOrdenados = useMemo(() => {
    return [...(choferes || [])]
      .filter((c) => c.estado === 'ACTIVO')
      .filter((c) => !activeRemiseriaId || !c.remiseriaId || c.remiseriaId === activeRemiseriaId)
      .sort((a, b) => Number(Boolean(b.isOnline)) - Number(Boolean(a.isOnline)) ||
        `${a.nombre} ${a.apellido}`.localeCompare(`${b.nombre} ${b.apellido}`));
  }, [choferes, activeRemiseriaId]);

  useEffect(() => {
    if (choferId && !choferesOrdenados.some((c) => c.id === choferId)) {
      setChoferId('');
    }
  }, [choferId, choferesOrdenados]);

  const resetForm = () => {
    setClienteNombre('');
    setClienteTelefono('');
    setClienteId(null);
    setClienteCuentaCorriente(false);
    setClienteSug([]);
    setClienteFocus(null);
    setMostrarAltaCliente(false);
    setAltaNombre('');
    setAltaApellido('');
    setAltaDni('');
    setAltaTelefono('');
    setAltaDireccion('');
    setAltaCuentaCorriente(false);
    setMetodoPago('EFECTIVO');
    setOrigen('');
    setDestino('');
    setOrigenCoords(null);
    setDestinoCoords(null);
    setOrigenSel(false);
    setDestinoSel(false);
    setFocus(null);
    setOrigenSug([]);
    setDestinoSug([]);
    setPrecio('');
    setPrecioEmpresaEstimado(null);
    setDistanciaKm(null);
    setTipoViaje('inmediato');
    setFecha(new Date().toISOString().split('T')[0]);
    setHora(new Date().toTimeString().slice(0, 5));
    setChoferId('');
    setConRetorno(false);
    setObservaciones('');
    setBloqueoWarning(null);
    precioEditadoManualRef.current = false;
  };

  useEffect(() => {
    if (open) {
      setSelectedRemiseriaId(remiseriaId || remiserias[0]?.id || '');
      if (!wasOpenRef.current) {
        setFecha(new Date().toISOString().split('T')[0]);
        setHora(new Date().toTimeString().slice(0, 5));
        setBloqueoWarning(null);
      }
      wasOpenRef.current = true;
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      resetForm();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, remiseriaId, remiserias]);

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const calcularPrecio = async (silencioso = false) => {
    if (!origen.trim() || !destino.trim()) {
      if (!silencioso) toast.error('Completá origen y destino para calcular la tarifa');
      return;
    }
    setCalculando(true);
    try {
      const res = await coordinadorDashboardService.calcularPrecio(origen.trim(), destino.trim(), {
        latOrigen: origenCoords?.lat,
        lonOrigen: origenCoords?.lon,
        latDestino: destinoCoords?.lat,
        lonDestino: destinoCoords?.lon,
        clienteId: clienteId || undefined,
        remiseriaId: activeRemiseriaId,
        conRetorno,
      });
      if (res.success && res.data) {
        const nuevo = res.data.precio ?? res.data.precioEstimado ?? res.data.precioSugerido;
        if (nuevo !== undefined && nuevo !== null) setPrecio(String(nuevo));
        if (res.data.distanciaKm !== undefined) setDistanciaKm(Number(res.data.distanciaKm));
        if (res.data.coords?.origen && !origenCoords) {
          setOrigenCoords(res.data.coords.origen);
        }
        if (res.data.coords?.destino && !destinoCoords) {
          setDestinoCoords(res.data.coords.destino);
        }
        const empresa = (res.data as any).precioEmpresaEstimado;
        setPrecioEmpresaEstimado(empresa !== undefined && empresa !== null ? Number(empresa) : null);
      } else if (!silencioso) {
        toast.error(res.message || 'No se pudo calcular la tarifa');
      }
    } finally {
      setCalculando(false);
    }
  };

  // Recalcular automáticamente cuando se seleccionan o escriben ambas direcciones
  useEffect(() => {
    if (!open || precioEditadoManualRef.current) return;
    const oTrim = origen.trim();
    const dTrim = destino.trim();
    const ambosSel = origenSel && destinoSel;
    const ambosEscritos = oTrim.length >= 4 && dTrim.length >= 4;
    if (oTrim.length < 3 || dTrim.length < 3 || (!ambosSel && !ambosEscritos)) return;
    const timer = setTimeout(() => {
      calcularPrecio(true);
    }, ambosSel ? 250 : 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origen, destino, origenSel, destinoSel, origenCoords, destinoCoords, open, clienteId, activeRemiseriaId, conRetorno]);

  if (!open) return null;

  const enviarCreacionViaje = async (forzarBloqueo = false) => {
    if (!clienteNombre.trim()) {
      toast.error('Ingresá el nombre del pasajero');
      return;
    }
    const telefonoLimpio = soloNumeros(clienteTelefono);
    if (telefonoLimpio.length > 0 && telefonoLimpio.length < 8) {
      toast.error('Si ingresás un teléfono, debe tener al menos 8 dígitos');
      return;
    }
    if (!origen.trim() || !destino.trim()) {
      toast.error('Completá origen y destino');
      return;
    }
    const precioNum = Number(precio);
    if (!Number.isFinite(precioNum) || precioNum <= 0) {
      toast.error('Calculá o ingresá un importe mayor a $0 antes de crear el viaje');
      return;
    }

    let fechaIso = new Date().toISOString();
    if (tipoViaje === 'programado') {
      if (!fecha || !hora) {
        toast.error('Completá fecha y hora para el viaje programado');
        return;
      }
      const parsedDate = new Date(`${fecha}T${hora}:00`);
      if (Number.isNaN(parsedDate.getTime())) {
        toast.error('La fecha u hora ingresada no es válida');
        return;
      }
      fechaIso = parsedDate.toISOString();
    }

    setEnviando(true);
    setBloqueoWarning(null);
    try {
      const res = await coordinadorDashboardService.createViaje({
        origen: origen.trim(),
        destino: destino.trim(),
        precio: precio || '0',
        fecha: fechaIso,
        clienteNombre: clienteNombre.trim(),
        clienteTelefono: telefonoLimpio || undefined,
        clienteId: clienteId || undefined,
        metodoPago,
        prioridad: 'NORMAL',
        observaciones: observaciones.trim() || undefined,
        choferId: choferId || undefined,
        forzarBloqueo: forzarBloqueo || undefined,
        remiseriaId: activeRemiseriaId,
        origenDetallado: origenCoords ? `${origenCoords.lat},${origenCoords.lon}` : undefined,
        destinoDetallado: destinoCoords ? `${destinoCoords.lat},${destinoCoords.lon}` : undefined,
        distanciaKm: distanciaKm ?? undefined,
        conRetorno,
      });

      if (res.success) {
        const notif = res.notificacionChofer || (res.data as any)?.notificacionChofer;
        const canalesActivos: string[] = [];
        if (notif?.canales?.push) canalesActivos.push('Push');
        if (notif?.canales?.whatsapp) canalesActivos.push('WhatsApp');
        if (notif?.canales?.email) canalesActivos.push('Email');

        if (choferId) {
          const suffix =
            canalesActivos.length > 0
              ? ` · Aviso "asignado por el dueño" enviado por ${canalesActivos.join(', ')}`
              : notif?.isOnline === false
              ? ' · Aviso automático disparado al chofer desconectado'
              : '';
          toast.success(`🚖 Viaje creado y asignado por el dueño${suffix}`, { duration: 6000 });
        } else {
          toast.success('✅ Viaje creado — el sistema lo asignará automáticamente', { duration: 5000 });
        }
        resetForm();
        onCreated?.();
        onClose();
      } else if (res.code === 'BLOQUEO_MUTUO_EXISTENTE') {
        const msg =
          res.message ||
          'Existe un bloqueo mutuo entre el pasajero y el chofer seleccionado.';
        setBloqueoWarning(msg);
        toast.error(msg, { duration: 6000 });
      } else {
        toast.error(res.message || 'No se pudo crear el viaje');
      }
    } catch {
      toast.error('Error de conexión al crear el viaje');
    } finally {
      setEnviando(false);
    }
  };

  const abrirAltaClienteRapida = () => {
    const partes = clienteNombre.trim().split(/\s+/).filter(Boolean);
    setAltaNombre(partes[0] || '');
    setAltaApellido(partes.slice(1).join(' ') || '');
    setAltaTelefono(soloNumeros(clienteTelefono).slice(0, 15));
    setAltaDni('');
    setAltaDireccion(origen.trim());
    setAltaCuentaCorriente(false);
    setMostrarAltaCliente(true);
    setClienteFocus(null);
  };

  const handleCrearClienteRapido = async () => {
    const nom = altaNombre.trim();
    const ape = altaApellido.trim();
    const dniLimpio = soloNumeros(altaDni);
    const telLimpio = soloNumeros(altaTelefono);

    if (nom.length < 2 || ape.length < 2) {
      toast.error('Ingresá nombre y apellido del cliente (mínimo 2 letras cada uno)');
      return;
    }
    if (!/^\d{7,8}$/.test(dniLimpio)) {
      toast.error('El DNI debe tener 7 u 8 dígitos');
      return;
    }
    if (!/^\d{8,15}$/.test(telLimpio)) {
      toast.error('El teléfono debe tener al menos 8 dígitos');
      return;
    }

    setCreandoCliente(true);
    try {
      const res = await coordinadorDashboardService.createCliente({
        nombre: nom,
        apellido: ape,
        dni: dniLimpio,
        telefono: telLimpio,
        direccion: altaDireccion.trim() || 'Sin especificar',
        cuentaCorrienteHabilitada: altaCuentaCorriente,
        remiseriaId: activeRemiseriaId,
      });
      if (res.success && res.data) {
        const nuevo = res.data;
        setClienteId(nuevo.id);
        setClienteNombre(`${nuevo.nombre} ${nuevo.apellido}`.trim());
        setClienteTelefono(soloNumeros(nuevo.telefono || telLimpio).slice(0, 15));
        const ctaHabilitada = Boolean(nuevo.cuentaCorrienteHabilitada);
        setClienteCuentaCorriente(ctaHabilitada);
        if (ctaHabilitada) {
          setMetodoPago('CUENTA_CORRIENTE');
        } else if (metodoPago === 'CUENTA_CORRIENTE') {
          setMetodoPago('EFECTIVO');
        }
        setMostrarAltaCliente(false);
        toast.success('Cliente dado de alta. Ya podés asignar el viaje.');
      } else {
        toast.error(res.message || 'No se pudo dar de alta al cliente');
      }
    } catch {
      toast.error('Error de conexión al dar de alta al cliente');
    } finally {
      setCreandoCliente(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await enviarCreacionViaje(false);
  };

  const renderSugerencias = (
    lista: any[],
    onPick: (s: any) => void,
    onCloseSug?: () => void
  ) =>
    lista.length > 0 && (
      <div className="absolute z-40 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-slate-100">
        {onCloseSug && (
          <div className="px-3 py-1 bg-slate-50 flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase">
            <span>Sugerencias</span>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onCloseSug();
              }}
              onClick={onCloseSug}
              className="text-slate-400 hover:text-slate-700 px-1"
              title="Cerrar sugerencias"
            >
              ✕
            </button>
          </div>
        )}
        {lista.map((s, idx) => (
          <button
            key={idx}
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onPick(s);
            }}
            onClick={() => onPick(s)}
            className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 text-slate-700 flex items-start gap-2"
          >
            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
            <span>{s.display_name || s.nombre || s.label}</span>
          </button>
        ))}
      </div>
    );

  const renderClienteSugerencias = () =>
    clienteSug.length > 0 && (
      <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-slate-100">
        {clienteSug.map((cl: any) => (
          <button
            key={cl.id}
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              const nombre = [cl.nombre, cl.apellido].filter(Boolean).join(' ').trim();
              setClienteNombre(nombre || cl.razonSocial || '');
              setClienteTelefono(soloNumeros(cl.telefono || '').slice(0, 15));
              setClienteId(cl.id);
              const tieneCta = Boolean(cl.cuentaCorrienteHabilitada);
              setClienteCuentaCorriente(tieneCta);
              if (tieneCta) {
                setMetodoPago('CUENTA_CORRIENTE');
              } else if (metodoPago === 'CUENTA_CORRIENTE') {
                setMetodoPago('EFECTIVO');
              }
              setMostrarAltaCliente(false);
              setClienteSug([]);
              setClienteFocus(null);
            }}
            className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 text-slate-700 flex items-center justify-between gap-2"
          >
            <span className="truncate font-semibold">
              {[cl.nombre, cl.apellido].filter(Boolean).join(' ') || cl.razonSocial}
              {cl.telefono ? ` · ${cl.telefono}` : ''}
            </span>
            {cl.cuentaCorrienteHabilitada && (
              <span className="shrink-0 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                Cta. Cte.
              </span>
            )}
          </button>
        ))}
      </div>
    );

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto">
        <div className="sticky top-0 bg-white z-10 flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-primary-50 text-primary-600 flex items-center justify-center">
              <Car className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-slate-900">Nuevo Viaje</h3>
              <p className="text-[11px] text-slate-500">Cargá un viaje y asignalo a un chofer (opcional)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-500"
            title="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {remiserias.length > 1 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Remisería</label>
              <div className="relative">
                <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <select
                  value={activeRemiseriaId || ''}
                  onChange={(e) => setSelectedRemiseriaId(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                >
                  {remiserias.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nombreFantasia || r.id}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Pasajero */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Pasajero *</label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={clienteNombre}
                  onFocus={() => setClienteFocus('nombre')}
                  onBlur={() => setTimeout(() => setClienteFocus((f) => (f === 'nombre' ? null : f)), 150)}
                  onChange={(e) => {
                    setClienteNombre(e.target.value);
                    setClienteId(null);
                    setClienteCuentaCorriente(false);
                    if (metodoPago === 'CUENTA_CORRIENTE') setMetodoPago('EFECTIVO');
                  }}
                  maxLength={80}
                  placeholder="Nombre y apellido"
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm"
                />
                {clienteFocus === 'nombre' && renderClienteSugerencias()}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Teléfono <span className="text-[11px] font-normal text-slate-400">(opcional)</span>
              </label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="tel"
                  inputMode="numeric"
                  value={clienteTelefono}
                  onFocus={() => setClienteFocus('telefono')}
                  onBlur={() => setTimeout(() => setClienteFocus((f) => (f === 'telefono' ? null : f)), 150)}
                  onChange={(e) => {
                    setClienteTelefono(soloNumeros(e.target.value).slice(0, 15));
                    setClienteId(null);
                    setClienteCuentaCorriente(false);
                    if (metodoPago === 'CUENTA_CORRIENTE') setMetodoPago('EFECTIVO');
                    setBloqueoWarning(null);
                  }}
                  placeholder="Opcional (ej. 2346551234)"
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm"
                />
                {clienteFocus === 'telefono' && renderClienteSugerencias()}
              </div>
            </div>
          </div>

          {/* Estado de cliente registrado / Alta rápida si no está en la lista */}
          {clienteId ? (
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              <span className="font-semibold flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                Cliente registrado seleccionado
                {clienteCuentaCorriente ? ' · Cuenta Corriente habilitada' : ''}
              </span>
            </div>
          ) : clienteNombre.trim().length >= 2 && !mostrarAltaCliente ? (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs">
              <span className="text-amber-900">
                ¿<strong>{clienteNombre.trim()}</strong> no está en la lista de clientes?
              </span>
              <button
                type="button"
                onClick={abrirAltaClienteRapida}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px]"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Dar de alta cliente
              </button>
            </div>
          ) : null}

          {mostrarAltaCliente && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4 text-primary-600" />
                  Alta rápida de cliente
                </span>
                <button
                  type="button"
                  onClick={() => setMostrarAltaCliente(false)}
                  className="text-xs text-slate-500 hover:text-slate-700"
                >
                  Cancelar
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={altaNombre}
                  onChange={(e) => setAltaNombre(e.target.value)}
                  placeholder="Nombre *"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
                />
                <input
                  type="text"
                  value={altaApellido}
                  onChange={(e) => setAltaApellido(e.target.value)}
                  placeholder="Apellido *"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
                />
                <input
                  type="tel"
                  inputMode="numeric"
                  value={altaDni}
                  onChange={(e) => setAltaDni(soloNumeros(e.target.value).slice(0, 8))}
                  placeholder="DNI * (7 u 8 dígitos)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
                />
                <input
                  type="tel"
                  inputMode="numeric"
                  value={altaTelefono}
                  onChange={(e) => setAltaTelefono(soloNumeros(e.target.value).slice(0, 15))}
                  placeholder="Teléfono * (mín. 8 dígitos)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
                />
              </div>
              <input
                type="text"
                value={altaDireccion}
                onChange={(e) => setAltaDireccion(e.target.value)}
                placeholder="Dirección (opcional)"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
              />
              <div className="flex items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={altaCuentaCorriente}
                    onChange={(e) => setAltaCuentaCorriente(e.target.checked)}
                    className="rounded border-slate-300 text-primary-600"
                  />
                  Habilitar Cuenta Corriente
                </label>
                <button
                  type="button"
                  disabled={creandoCliente}
                  onClick={handleCrearClienteRapido}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  {creandoCliente ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  {creandoCliente ? 'Guardando...' : 'Guardar Cliente'}
                </button>
              </div>
            </div>
          )}

          {/* Origen */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">Origen *</label>
              <button
                type="button"
                onClick={() => {
                  setOrigen('Agencia (Avenida Sarmiento 271, Chivilcoy)');
                  setOrigenCoords({ lat: -34.9011383, lon: -60.0137782 });
                  setOrigenSel(true);
                  setOrigenSug([]);
                  setFocus(null);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-colors"
                title="Avenida Sarmiento 271, Chivilcoy"
              >
                🏢 Agencia
              </button>
            </div>
            <div className="relative">
              <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-500" />
              <input
                type="text"
                autoComplete="off"
                value={origen}
                onFocus={() => setFocus('origen')}
                onBlur={() => setTimeout(() => setFocus((f) => (f === 'origen' ? null : f)), 200)}
                onChange={(e) => {
                  setOrigen(e.target.value);
                  setOrigenSel(false);
                  setOrigenCoords(null);
                  setFocus('origen');
                }}
                placeholder="Calle y número, localidad"
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm"
              />
              {focus === 'origen' && !origenSel && buscandoOrigen && origenSug.length === 0 && (
                <div className="absolute z-40 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary-600" />
                  <span>Buscando direcciones...</span>
                </div>
              )}
              {focus === 'origen' && !origenSel &&
                renderSugerencias(
                  origenSug,
                  async (s) => {
                    setOrigen(s.display_name || s.nombre || s.label || origen);
                    setOrigenSel(true);
                    setOrigenSug([]);
                    setFocus(null);
                    if (s.lat && s.lon) {
                      setOrigenCoords({ lat: parseFloat(s.lat), lon: parseFloat(s.lon) });
                    } else {
                      const completa = await coordinadorDashboardService.completarSugerencia(s, 'duenio-origen');
                      if (completa?.lat && completa?.lon) {
                        setOrigenCoords({ lat: parseFloat(completa.lat), lon: parseFloat(completa.lon) });
                      }
                    }
                  },
                  () => {
                    setOrigenSug([]);
                    setFocus(null);
                  }
                )}
            </div>
          </div>

          {/* Destino */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Destino *</label>
            <div className="relative">
              <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-rose-500" />
              <input
                type="text"
                autoComplete="off"
                value={destino}
                onFocus={() => setFocus('destino')}
                onBlur={() => setTimeout(() => setFocus((f) => (f === 'destino' ? null : f)), 200)}
                onChange={(e) => {
                  setDestino(e.target.value);
                  setDestinoSel(false);
                  setDestinoCoords(null);
                  setFocus('destino');
                }}
                placeholder="Calle y número, localidad"
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm"
              />
              {focus === 'destino' && !destinoSel && buscandoDestino && destinoSug.length === 0 && (
                <div className="absolute z-40 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary-600" />
                  <span>Buscando direcciones...</span>
                </div>
              )}
              {focus === 'destino' && !destinoSel &&
                renderSugerencias(
                  destinoSug,
                  async (s) => {
                    setDestino(s.display_name || s.nombre || s.label || destino);
                    setDestinoSel(true);
                    setDestinoSug([]);
                    setFocus(null);
                    if (s.lat && s.lon) {
                      setDestinoCoords({ lat: parseFloat(s.lat), lon: parseFloat(s.lon) });
                    } else {
                      const completa = await coordinadorDashboardService.completarSugerencia(s, 'duenio-destino');
                      if (completa?.lat && completa?.lon) {
                        setDestinoCoords({ lat: parseFloat(completa.lat), lon: parseFloat(completa.lon) });
                      }
                    }
                  },
                  () => {
                    setDestinoSug([]);
                    setFocus(null);
                  }
                )}
            </div>
          </div>

          {/* Tipo y horario */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTipoViaje('inmediato')}
              className={`py-2 rounded-xl text-xs font-bold border transition-colors ${
                tipoViaje === 'inmediato'
                  ? 'bg-primary-600 text-white border-primary-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              ⚡ Inmediato
            </button>
            <button
              type="button"
              onClick={() => setTipoViaje('programado')}
              className={`py-2 rounded-xl text-xs font-bold border transition-colors ${
                tipoViaje === 'programado'
                  ? 'bg-primary-600 text-white border-primary-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              🗓️ Programado
            </button>
          </div>
          {tipoViaje === 'programado' && (
            <div className="grid grid-cols-2 gap-3">
              <input
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
              />
              <input
                type="time"
                value={hora}
                onChange={(e) => setHora(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
              />
            </div>
          )}

          {/* Con retorno */}
          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-sky-50/70 border border-sky-200 cursor-pointer text-xs">
            <input
              type="checkbox"
              checked={conRetorno}
              onChange={(e) => {
                precioEditadoManualRef.current = false;
                setConRetorno(e.target.checked);
              }}
              className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500"
            />
            <div>
              <p className="font-bold text-sky-900">🔄 Con retorno (Ida y vuelta)</p>
              <p className="text-[10px] text-sky-700">
                Calcula el recorrido completo de ida hasta el destino y regreso al origen.
              </p>
            </div>
          </label>

          {/* Tarifa y Método de Pago */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">Tarifa estimada ($)</label>
                <button
                  type="button"
                  onClick={() => {
                    precioEditadoManualRef.current = false;
                    calcularPrecio(false);
                  }}
                  disabled={calculando || !origen.trim() || !destino.trim()}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-primary-600 hover:text-primary-800 disabled:opacity-40"
                >
                  {calculando ? <Loader2 className="w-3 h-3 animate-spin" /> : <Calculator className="w-3 h-3" />}
                  {calculando ? 'Calculando...' : 'Calcular'}
                </button>
              </div>
              <input
                type="number"
                min="0"
                value={precio}
                onChange={(e) => {
                  precioEditadoManualRef.current = true;
                  setPrecio(e.target.value);
                }}
                placeholder="Se calcula automáticamente"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-base font-bold text-emerald-700"
              />
              {distanciaKm !== null && (
                <p className="text-[11px] text-emerald-700 mt-1">🛣️ Distancia estimada: {distanciaKm} km</p>
              )}
              {precioEmpresaEstimado !== null && metodoPago === 'CUENTA_CORRIENTE' && (
                <p className="text-[11px] text-indigo-700 mt-1 font-semibold">
                  🏢 A la empresa (cuenta corriente): ${precioEmpresaEstimado.toLocaleString('es-AR')} · el chofer ve la tarifa de arriba
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Método de pago</label>
              <div className="relative">
                <CreditCard className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <select
                  value={metodoPago}
                  onChange={(e) => setMetodoPago(e.target.value as 'EFECTIVO' | 'TRANSFERENCIA' | 'CUENTA_CORRIENTE')}
                  className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
                >
                  <option value="EFECTIVO">Efectivo</option>
                  <option value="TRANSFERENCIA">Transferencia</option>
                  {clienteId && clienteCuentaCorriente && (
                    <option value="CUENTA_CORRIENTE">Cuenta Corriente</option>
                  )}
                </select>
              </div>
              {(!clienteId || !clienteCuentaCorriente) && (
                <p className="text-[11px] text-slate-500 mt-1">
                  {!clienteId
                    ? 'Para usar Cuenta Corriente, seleccioná o dá de alta un cliente.'
                    : 'Este cliente no tiene Cuenta Corriente habilitada.'}
                </p>
              )}
            </div>
          </div>

          {/* Chofer */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">🚖 Asignar Chofer (Opcional)</label>
            <select
              value={choferId}
              onChange={(e) => {
                setChoferId(e.target.value);
                setBloqueoWarning(null);
              }}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
            >
              <option value="">Asignación automática del sistema</option>
              {choferesOrdenados.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.isOnline ? '🟢' : '⚪'} {c.nombre} {c.apellido}
                  {c.numeroChofer ? ` (#${c.numeroChofer})` : ''} — {c.vehiculo?.patente || 'Sin móvil'}
                  {c.isOnline ? '' : ' · desconectado'}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 mt-1">
              Si no elegís ningún chofer, el sistema lo asigna automáticamente al móvil óptimo (Tabla / Cercanía).
            </p>
            {choferId && !choferesOrdenados.find((c) => c.id === choferId)?.isOnline && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1.5 font-medium">
                📢 Este chofer está desconectado: se le enviará un aviso automático (Push / WhatsApp / Email) del viaje &ldquo;asignado por el dueño&rdquo;.
              </p>
            )}
            {bloqueoWarning && (
              <div className="mt-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-2">
                <div className="flex items-start gap-2 text-xs font-semibold">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{bloqueoWarning}</span>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setChoferId('');
                      setBloqueoWarning(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                  >
                    Elegir otro chofer
                  </button>
                  <button
                    type="button"
                    disabled={enviando}
                    onClick={() => enviarCreacionViaje(true)}
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold disabled:opacity-50"
                  >
                    Forzar asignación igualmente
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Observaciones */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Observaciones</label>
            <textarea
              rows={2}
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Indicaciones para el chofer..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
            />
          </div>

          <div className="flex gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleClose}
              className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={enviando}
              className="flex-1 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {enviando ? 'Creando...' : choferId ? 'Crear y Asignar' : 'Crear Viaje'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
