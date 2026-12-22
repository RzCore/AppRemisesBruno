'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'react-hot-toast';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BellRing,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  MapPin,
  MessageCircle,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import ProtectedRoute from '@/components/ProtectedRoute';
import { getSocketUrl, radarService } from '@/lib/api';
import {
  detenerTonoRadar,
  reproducirTonoRadar,
  reproducirVozRadar,
  type ModoAlertaRadar,
} from '@/hooks/useRadaresChofer';

interface ChoferRadar {
  id: string;
  numeroChofer: string;
  nombre: string;
  apellido: string;
  dni: string;
  telefono: string;
  isOnline: boolean;
  alertaRadaresActiva: boolean;
  ultimaRevisionMultasAt?: string | null;
  ultimaRevisionMultasEstado?: string | null;
  ultimaRevisionMultasNota?: string | null;
  vehiculo?: {
    id: string;
    patente: string;
    marca: string;
    modelo: string;
  } | null;
  remiseria?: { id: string; nombreFantasia: string };
}

const URL_MULTAS_CABA =
  'https://buenosaires.gob.ar/licenciasdeconducir/consulta-de-infracciones/?actas=transito';
const URL_MULTAS_PBA = 'https://infraccionesba.gba.gob.ar/consulta-infraccion';

function normalizarWhatsappDigits(tel?: string): string {
  const digits = String(tel || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('549') && digits.length >= 12) return digits;
  if (digits.startsWith('54') && digits.length >= 11) return `549${digits.slice(2)}`;
  const sinCero = digits.startsWith('0') ? digits.slice(1) : digits;
  const sin15 =
    sinCero.length === 12 && sinCero.slice(4, 6) === '15'
      ? `${sinCero.slice(0, 4)}${sinCero.slice(6)}`
      : sinCero;
  return `549${sin15}`;
}

function esRevisadoEsteMes(fechaIso?: string | null): boolean {
  if (!fechaIso) return false;
  const fecha = new Date(fechaIso);
  if (Number.isNaN(fecha.getTime())) return false;
  const ahora = new Date();
  return fecha.getMonth() === ahora.getMonth() && fecha.getFullYear() === ahora.getFullYear();
}

interface RadarItem {
  id: string;
  nombre: string;
  ruta?: string | null;
  provincia?: string | null;
  latitud: number;
  longitud: number;
  velocidadMaxima?: number | null;
  sentido?: string | null;
  wayIds?: string[];
  headings?: number[];
  highwayType?: string | null;
  osmId?: string | null;
  origen: string;
  activo: boolean;
}

interface RadarAlertaItem {
  id: string;
  choferId: string;
  radarId?: string | null;
  radarNombre: string;
  radarRuta?: string | null;
  velocidadMaxima?: number | null;
  distanciaMetros: number;
  modoAlerta: string;
  latitudChofer: number;
  longitudChofer: number;
  createdAt: string;
  chofer: {
    id: string;
    numeroChofer: string;
    nombre: string;
    apellido: string;
    telefono: string;
    isOnline: boolean;
    remiseria?: { id: string; nombreFantasia: string };
  };
  radar?: {
    id: string;
    provincia?: string | null;
    sentido?: string | null;
    latitud: number;
    longitud: number;
  } | null;
}

const MODO_ALERTA_LABELS: Record<string, string> = {
  ambos: 'Voz + Sonido',
  voz: 'Solo Voz',
  sonido: 'Solo Sonido',
  silencio: 'Silencio (cartel)',
};

export default function AdminRadaresPage() {
  const [tab, setTab] = useState<'choferes' | 'multas' | 'radares' | 'alertas'>('choferes');

  // Choferes
  const [choferes, setChoferes] = useState<ChoferRadar[]>([]);
  const [cargandoChoferes, setCargandoChoferes] = useState(true);
  const [busquedaChofer, setBusquedaChofer] = useState('');
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Radares
  const [radares, setRadares] = useState<RadarItem[]>([]);
  const [cargandoRadares, setCargandoRadares] = useState(true);
  const [busquedaRadar, setBusquedaRadar] = useState('');
  const [filtroProvincia, setFiltroProvincia] = useState('');
  const [importando, setImportando] = useState(false);

  // Alertas disparadas en vivo
  const [alertas, setAlertas] = useState<RadarAlertaItem[]>([]);
  const [cargandoAlertas, setCargandoAlertas] = useState(true);
  const [busquedaAlerta, setBusquedaAlerta] = useState('');
  const [filtroChoferAlerta, setFiltroChoferAlerta] = useState('');
  const [socketConectado, setSocketConectado] = useState(false);

  // Multas PBA / CABA (revisión mensual manual)
  const [busquedaMultas, setBusquedaMultas] = useState('');
  const [soloActivosMultas, setSoloActivosMultas] = useState(true);
  const [filtroEstadoMultas, setFiltroEstadoMultas] = useState<
    'todos' | 'pendientes' | 'revisados' | 'con_multas'
  >('todos');
  const [guardandoMultasId, setGuardandoMultasId] = useState<string | null>(null);
  const [notaMultaModal, setNotaMultaModal] = useState<{
    chofer: ChoferRadar;
    nota: string;
  } | null>(null);
  const [whatsappModal, setWhatsappModal] = useState<{
    chofer: ChoferRadar;
    mensaje: string;
  } | null>(null);

  // Alta manual
  const [mostrarForm, setMostrarForm] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [simuladorActivo, setSimuladorActivo] = useState<{
    nombre: string;
    ruta: string;
    distanciaM: number;
    velocidadMaxima: number;
    modo: ModoAlertaRadar;
  } | null>(null);
  const [simDistancia, setSimDistancia] = useState(400);
  const [simVelocidad, setSimVelocidad] = useState(60);
  const [form, setForm] = useState({
    nombre: '',
    ruta: '',
    provincia: 'Buenos Aires',
    latitud: '',
    longitud: '',
    velocidadMaxima: '',
    sentido: '',
  });

  const cargarChoferes = async () => {
    setCargandoChoferes(true);
    const res = await radarService.listarChoferes();
    if (res.success && Array.isArray(res.data)) {
      setChoferes(res.data);
    } else {
      toast.error(res.message || 'Error al cargar choferes');
    }
    setCargandoChoferes(false);
  };

  const cargarRadares = async () => {
    setCargandoRadares(true);
    const res = await radarService.listarRadares();
    if (res.success && Array.isArray(res.data)) {
      setRadares(res.data);
    } else {
      toast.error(res.message || 'Error al cargar radares');
    }
    setCargandoRadares(false);
  };

  const cargarAlertas = async (silencioso = false) => {
    if (!silencioso) setCargandoAlertas(true);
    const res = await radarService.listarAlertasAdmin({ limite: 200 });
    if (res.success && Array.isArray(res.data)) {
      setAlertas(res.data);
    } else if (!silencioso) {
      toast.error(res.message || 'Error al cargar registro de alertas');
    }
    if (!silencioso) setCargandoAlertas(false);
  };

  useEffect(() => {
    cargarChoferes();
    cargarRadares();
    cargarAlertas();
  }, []);

  // Conexión automática en vivo vía Socket.IO + polling de respaldo
  useEffect(() => {
    let socket: Socket | null = null;
    try {
      socket = io(getSocketUrl(), {
        transports: ['websocket', 'polling'],
        withCredentials: true,
      });

      const joinSala = () => {
        setSocketConectado(true);
        socket?.emit('join_admin_radares');
      };

      socket.on('connect', joinSala);
      socket.on('disconnect', () => setSocketConectado(false));
      if (socket.connected) joinSala();

      socket.on('radar_alerta_disparada', (nuevaAlerta: RadarAlertaItem) => {
        if (!nuevaAlerta?.id) return;
        setAlertas((prev) => {
          if (prev.some((a) => a.id === nuevaAlerta.id)) return prev;
          return [nuevaAlerta, ...prev].slice(0, 300);
        });
      });
    } catch {
      setSocketConectado(false);
    }

    const interval = setInterval(() => {
      void cargarAlertas(true);
    }, 30_000);

    return () => {
      clearInterval(interval);
      if (socket) socket.disconnect();
    };
  }, []);

  const handleToggleChofer = async (c: ChoferRadar) => {
    setTogglingId(c.id);
    const nuevoEstado = !c.alertaRadaresActiva;
    const res = await radarService.toggleChofer(c.id, nuevoEstado);
    setTogglingId(null);
    if (!res.success) {
      toast.error(res.message || 'No pudimos cambiar el estado');
      return;
    }
    setChoferes((prev) =>
      prev.map((item) => (item.id === c.id ? { ...item, alertaRadaresActiva: nuevoEstado } : item))
    );
    toast.success(
      nuevoEstado
        ? `Radares activados para ${c.nombre} ${c.apellido}`
        : `Radares desactivados para ${c.nombre} ${c.apellido}`
    );
  };

  const handleImportarOsm = async () => {
    setImportando(true);
    let res = await radarService.importarDesdeOsm();

    // Si el servidor en la nube está limitado por IP en Overpass, consultamos desde el navegador del admin
    if (!res.success) {
      const q = '[out:json][timeout:25];node["highway"="speed_camera"](-41.05,-63.40,-27.95,-56.65);out body;';
      for (const ep of [
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
        'https://lz4.overpass-api.de/api/interpreter',
      ]) {
        try {
          const r = await fetch(`${ep}?data=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(25000) });
          if (!r.ok) continue;
          const text = await r.text();
          if (!text.trim().startsWith('{')) continue;
          const json = JSON.parse(text);
          if (Array.isArray(json?.elements)) {
            res = await radarService.importarLote(json.elements);
            break;
          }
        } catch {}
      }
    }

    setImportando(false);
    if (!res.success || !res.data) {
      toast.error(res.message || 'Error importando desde OpenStreetMap');
      return;
    }
    const { importados, actualizados, total } = res.data;
    toast.success(`OSM sincronizado: ${importados} nuevos, ${actualizados} actualizados (Total: ${total})`);
    cargarRadares();
  };

  const handleCrearRadar = async (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(form.latitud);
    const lon = Number(form.longitud);
    if (!form.nombre.trim() || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      toast.error('Completá nombre y coordenadas válidas');
      return;
    }
    setGuardando(true);
    const res = await radarService.crearRadar({
      nombre: form.nombre.trim(),
      ruta: form.ruta.trim() || undefined,
      provincia: form.provincia,
      latitud: lat,
      longitud: lon,
      velocidadMaxima: form.velocidadMaxima ? parseInt(form.velocidadMaxima, 10) : null,
      sentido: form.sentido.trim() || undefined,
    });
    setGuardando(false);
    if (!res.success) {
      toast.error(res.message || 'No pudimos guardar el radar');
      return;
    }
    toast.success('Radar agregado');
    setForm({
      nombre: '',
      ruta: '',
      provincia: 'Buenos Aires',
      latitud: '',
      longitud: '',
      velocidadMaxima: '',
      sentido: '',
    });
    setMostrarForm(false);
    cargarRadares();
  };

  const handleEliminarRadar = async (r: RadarItem) => {
    if (!confirm(`¿Eliminar "${r.nombre}"?`)) return;
    const res = await radarService.eliminarRadar(r.id);
    if (!res.success) {
      toast.error(res.message || 'No pudimos eliminar');
      return;
    }
    setRadares((prev) => prev.filter((item) => item.id !== r.id));
    toast.success('Radar eliminado');
  };

  const choferesFiltrados = useMemo(() => {
    const q = busquedaChofer.trim().toLowerCase();
    if (!q) return choferes;
    return choferes.filter((c) =>
      `${c.nombre} ${c.apellido} ${c.dni} ${c.numeroChofer} ${c.remiseria?.nombreFantasia || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [choferes, busquedaChofer]);

  const radaresFiltrados = useMemo(() => {
    const q = busquedaRadar.trim().toLowerCase();
    return radares.filter((r) => {
      if (filtroProvincia && r.provincia !== filtroProvincia) return false;
      if (q && !`${r.nombre} ${r.ruta || ''} ${r.provincia || ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [radares, busquedaRadar, filtroProvincia]);

  const activosCount = choferes.filter((c) => c.alertaRadaresActiva).length;

  const pendientesMultasCount = useMemo(
    () =>
      choferes.filter(
        (c) => c.alertaRadaresActiva && !esRevisadoEsteMes(c.ultimaRevisionMultasAt)
      ).length,
    [choferes]
  );

  const choferesMultasFiltrados = useMemo(() => {
    const q = busquedaMultas.trim().toLowerCase();
    return choferes.filter((c) => {
      if (soloActivosMultas && !c.alertaRadaresActiva) return false;
      const revisadoMes = esRevisadoEsteMes(c.ultimaRevisionMultasAt);
      if (filtroEstadoMultas === 'pendientes' && revisadoMes) return false;
      if (filtroEstadoMultas === 'revisados' && !revisadoMes) return false;
      if (filtroEstadoMultas === 'con_multas' && c.ultimaRevisionMultasEstado !== 'CON_MULTAS') {
        return false;
      }
      if (q) {
        const texto = `${c.nombre} ${c.apellido} ${c.dni} ${c.numeroChofer} ${
          c.vehiculo?.patente || ''
        } ${c.remiseria?.nombreFantasia || ''}`.toLowerCase();
        if (!texto.includes(q)) return false;
      }
      return true;
    });
  }, [choferes, soloActivosMultas, filtroEstadoMultas, busquedaMultas]);

  const copiarDato = async (valor: string, etiqueta: string) => {
    try {
      await navigator.clipboard.writeText(valor);
      toast.success(`${etiqueta} copiado: ${valor}`);
    } catch {
      toast.error(`No pudimos copiar ${etiqueta}`);
    }
  };

  const abrirPortalMultas = async (url: string, portal: 'CABA' | 'PBA', c?: ChoferRadar) => {
    if (c) {
      const dato = c.vehiculo?.patente || c.dni;
      const etiqueta = c.vehiculo?.patente ? 'Patente' : 'DNI';
      try {
        await navigator.clipboard.writeText(dato);
        toast.success(`${etiqueta} ${dato} copiada — pegala en ${portal}`);
      } catch {}
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const marcarRevisionMultas = async (
    c: ChoferRadar,
    estado: 'SIN_MULTAS' | 'CON_MULTAS' | null,
    nota?: string | null
  ) => {
    setGuardandoMultasId(c.id);
    const res = await radarService.registrarRevisionMultas(c.id, { estado, nota });
    setGuardandoMultasId(null);
    if (!res.success || !res.data) {
      toast.error(res.message || 'No pudimos guardar la revisión');
      return;
    }
    setChoferes((prev) =>
      prev.map((item) =>
        item.id === c.id
          ? {
              ...item,
              ultimaRevisionMultasAt: res.data.ultimaRevisionMultasAt,
              ultimaRevisionMultasEstado: res.data.ultimaRevisionMultasEstado,
              ultimaRevisionMultasNota: res.data.ultimaRevisionMultasNota,
            }
          : item
      )
    );
    if (estado === 'SIN_MULTAS') {
      toast.success(`${c.nombre} ${c.apellido}: marcado sin multas este mes`);
    } else if (estado === 'CON_MULTAS') {
      toast.success(`${c.nombre} ${c.apellido}: multa registrada`);
    } else {
      toast.success('Revisión reiniciada');
    }
  };

  const construirMensajeWhatsapp = (
    c: ChoferRadar,
    tipo: 'CON_MULTA' | 'SIN_MULTA',
    notaOverride?: string | null
  ) => {
    const identificador = c.vehiculo?.patente
      ? `tu vehículo patente ${c.vehiculo.patente}`
      : `tu DNI ${c.dni}`;
    if (tipo === 'CON_MULTA') {
      const detalle = (notaOverride ?? c.ultimaRevisionMultasNota)?.trim();
      return `Hola ${c.nombre}, realizamos la revisión mensual de multas (PBA / CABA) para ${identificador} y encontramos una infracción pendiente.${detalle ? ` Detalle: ${detalle}.` : ''} Por favor revisalo para regularizarla.`;
    }
    return `Hola ${c.nombre}, te confirmamos que en la revisión mensual de multas (PBA / CABA) para ${identificador} no registrás infracciones pendientes.`;
  };

  const abrirWhatsappMultas = (c: ChoferRadar, tipo?: 'CON_MULTA' | 'SIN_MULTA') => {
    const modo =
      tipo || (c.ultimaRevisionMultasEstado === 'CON_MULTAS' ? 'CON_MULTA' : 'SIN_MULTA');
    setWhatsappModal({
      chofer: c,
      mensaje: construirMensajeWhatsapp(c, modo),
    });
  };

  const alertasFiltradas = useMemo(() => {
    const q = busquedaAlerta.trim().toLowerCase();
    return alertas.filter((a) => {
      if (filtroChoferAlerta && a.choferId !== filtroChoferAlerta) return false;
      if (q) {
        const texto = `${a.chofer?.nombre || ''} ${a.chofer?.apellido || ''} ${a.chofer?.numeroChofer || ''} ${a.chofer?.remiseria?.nombreFantasia || ''} ${a.radarNombre} ${a.radarRuta || ''} ${a.radar?.provincia || ''}`.toLowerCase();
        if (!texto.includes(q)) return false;
      }
      return true;
    });
  }, [alertas, busquedaAlerta, filtroChoferAlerta]);

  const dispararSimulacion = (modo: ModoAlertaRadar) => {
    detenerTonoRadar();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSimuladorActivo({
      nombre: 'Radar Ruta 5 Km 155',
      ruta: 'Ruta Nacional 5',
      distanciaM: simDistancia,
      velocidadMaxima: simVelocidad,
      modo,
    });
    if (modo === 'sonido' || modo === 'ambos') {
      reproducirTonoRadar(modo === 'sonido');
    }
    if (modo === 'voz' || modo === 'ambos') {
      reproducirVozRadar(simDistancia, simVelocidad);
    }
  };

  return (
    <ProtectedRoute allowedRoles={['ADMIN']}>
      <div className="min-h-screen bg-gray-50 p-4 sm:p-6">
        <div className="max-w-6xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Link
                href="/admin/dashboard"
                className="p-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-100"
              >
                <ArrowLeft className="w-5 h-5" />
              </Link>
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-gray-900 flex items-center gap-2">
                  <Radio className="w-6 h-6 text-rose-600" />
                  Radares, Multas y Habilitación a Choferes
                </h1>
                <p className="text-xs sm:text-sm text-gray-500">
                  Activá el servicio mensual por chofer, revisá multas en PBA/CABA y administrá los radares.
                </p>
              </div>
            </div>
          </div>

          {/* Simulador de alerta para probar cómo lo ve y escucha el chofer */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <Radio className="w-4 h-4 text-rose-600" />
                  Simulador de alerta al chofer
                </h2>
                <p className="text-xs text-gray-500">
                  Probá cómo se ve el cartel y cómo suena cada modo de aviso en el celular del chofer.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <label className="text-gray-600 font-semibold">
                  Distancia:
                  <select
                    value={simDistancia}
                    onChange={(e) => setSimDistancia(Number(e.target.value))}
                    className="ml-1.5 px-2 py-1 rounded-lg border border-gray-300 bg-white font-bold"
                  >
                    <option value={500}>500 m</option>
                    <option value={400}>400 m</option>
                    <option value={250}>250 m</option>
                    <option value={100}>100 m</option>
                  </select>
                </label>
                <label className="text-gray-600 font-semibold">
                  Máxima:
                  <select
                    value={simVelocidad}
                    onChange={(e) => setSimVelocidad(Number(e.target.value))}
                    className="ml-1.5 px-2 py-1 rounded-lg border border-gray-300 bg-white font-bold"
                  >
                    <option value={40}>40 km/h</option>
                    <option value={60}>60 km/h</option>
                    <option value={80}>80 km/h</option>
                    <option value={110}>110 km/h</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'ambos', label: 'Probar Voz + Sonido' },
                  { id: 'voz', label: 'Probar Solo Voz' },
                  { id: 'sonido', label: 'Probar Solo Sonido' },
                  { id: 'silencio', label: 'Probar Silencio (solo cartel)' },
                ] as Array<{ id: ModoAlertaRadar; label: string }>
              ).map((op) => (
                <button
                  key={op.id}
                  type="button"
                  onClick={() => dispararSimulacion(op.id)}
                  className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-colors"
                >
                  {op.label}
                </button>
              ))}
              {simuladorActivo && (
                <button
                  type="button"
                  onClick={() => {
                    detenerTonoRadar();
                    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                      window.speechSynthesis.cancel();
                    }
                    setSimuladorActivo(null);
                  }}
                  className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 text-xs font-semibold"
                >
                  Ocultar cartel
                </button>
              )}
            </div>

            {simuladorActivo && (
              <div className="pt-1">
                <div className="max-w-md rounded-xl px-3.5 py-2.5 bg-rose-600/95 border border-rose-400 text-white shadow-lg flex items-center justify-between gap-3 animate-pulse">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                      <Radio className="w-5 h-5 text-white" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-black leading-tight truncate">
                        Radar a {simuladorActivo.distanciaM} m
                      </p>
                      <p className="text-xs text-rose-100 leading-tight truncate">
                        {simuladorActivo.nombre} · {simuladorActivo.ruta}
                      </p>
                    </div>
                  </div>
                  <div className="w-11 h-11 rounded-full bg-white text-rose-700 border-2 border-rose-300 flex flex-col items-center justify-center shrink-0 leading-none">
                    <span className="text-[9px] font-bold uppercase">Máx</span>
                    <span className="text-sm font-black">{simuladorActivo.velocidadMaxima}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Tabs */}
          <div className="flex flex-wrap gap-2 bg-white p-1.5 rounded-xl border border-gray-200 w-fit">
            <button
              type="button"
              onClick={() => setTab('choferes')}
              className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-colors ${
                tab === 'choferes' ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Choferes ({activosCount} activos)</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('multas')}
              className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-colors ${
                tab === 'multas' ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
              <span>Multas PBA / CABA</span>
              {pendientesMultasCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                    tab === 'multas' ? 'bg-amber-400 text-gray-900' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {pendientesMultasCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('alertas')}
              className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-colors ${
                tab === 'alertas' ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <BellRing className="w-4 h-4" />
              <span>Alertas disparadas ({alertas.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('radares')}
              className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-colors ${
                tab === 'radares' ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Radio className="w-4 h-4" />
              <span>Catálogo de Radares ({radares.length})</span>
            </button>
          </div>

          {/* TAB 1: CHOFERES */}
          {tab === 'choferes' && (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-sm text-gray-600">
                  Solo los choferes habilitados reciben alertas de radar en su app.
                </p>
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={busquedaChofer}
                    onChange={(e) => setBusquedaChofer(e.target.value)}
                    placeholder="Buscar chofer, DNI o remisería..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
              </div>

              {cargandoChoferes ? (
                <div className="py-10 text-center text-gray-500 text-sm">Cargando choferes...</div>
              ) : (
                <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                  {choferesFiltrados.map((c) => (
                    <div key={c.id} className="p-3.5 flex items-center justify-between gap-3 bg-white">
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-gray-900">
                          {c.nombre} {c.apellido}{' '}
                          <span className="text-xs font-normal text-gray-500">#{c.numeroChofer}</span>
                        </p>
                        <p className="text-xs text-gray-500">
                          {c.remiseria?.nombreFantasia || 'Sin remisería'} · DNI {c.dni} · {c.telefono}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={togglingId === c.id}
                        onClick={() => handleToggleChofer(c)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors shrink-0 ${
                          c.alertaRadaresActiva
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                        }`}
                      >
                        {togglingId === c.id
                          ? 'Guardando...'
                          : c.alertaRadaresActiva
                          ? 'Activo (Desactivar)'
                          : 'Inactivo (Activar)'}
                      </button>
                    </div>
                  ))}
                  {choferesFiltrados.length === 0 && (
                    <div className="p-6 text-center text-sm text-gray-400">No hay choferes con ese filtro.</div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 1B: MULTAS PBA / CABA */}
          {tab === 'multas' && (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-gray-900 text-base flex items-center gap-2">
                    <AlertTriangle className="w-5 h-5 text-amber-600" />
                    <span>Control mensual de multas (PBA y CABA)</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-gray-500">
                    Consultá manualmente 1 vez al mes por Patente o DNI en los portales oficiales y notificá por WhatsApp a los choferes con servicio activo.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => abrirPortalMultas(URL_MULTAS_CABA, 'CABA')}
                    className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Abrir Portal CABA</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => abrirPortalMultas(URL_MULTAS_PBA, 'PBA')}
                    className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Abrir Portal PBA</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-gray-50 p-3 rounded-xl border border-gray-200">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={busquedaMultas}
                    onChange={(e) => setBusquedaMultas(e.target.value)}
                    placeholder="Buscar por chofer, patente, DNI o remisería..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 bg-white px-3 py-2 rounded-xl border border-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={soloActivosMultas}
                      onChange={(e) => setSoloActivosMultas(e.target.checked)}
                      className="rounded border-gray-300 text-emerald-600"
                    />
                    <span>Solo servicio activo ({activosCount})</span>
                  </label>
                  <select
                    value={filtroEstadoMultas}
                    onChange={(e) => setFiltroEstadoMultas(e.target.value as any)}
                    className="px-3 py-2 rounded-xl border border-gray-300 text-xs font-semibold bg-white text-gray-700"
                  >
                    <option value="todos">Todos los estados</option>
                    <option value="pendientes">Pendientes este mes</option>
                    <option value="revisados">Revisados este mes</option>
                    <option value="con_multas">Con multas registradas</option>
                  </select>
                </div>
              </div>

              {cargandoChoferes ? (
                <div className="py-10 text-center text-gray-500 text-sm">Cargando choferes...</div>
              ) : (
                <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                  {choferesMultasFiltrados.map((c) => {
                    const revisadoMes = esRevisadoEsteMes(c.ultimaRevisionMultasAt);
                    const fechaRev = c.ultimaRevisionMultasAt
                      ? new Date(c.ultimaRevisionMultasAt).toLocaleDateString('es-AR', {
                          day: '2-digit',
                          month: '2-digit',
                          year: '2-digit',
                        })
                      : null;
                    const digitsWa = normalizarWhatsappDigits(c.telefono);

                    return (
                      <div
                        key={c.id}
                        className="p-4 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-sm text-gray-900">
                              {c.nombre} {c.apellido}{' '}
                              <span className="text-xs font-normal text-gray-500">
                                #{c.numeroChofer}
                              </span>
                            </p>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                c.alertaRadaresActiva
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-gray-100 text-gray-600'
                              }`}
                            >
                              {c.alertaRadaresActiva ? 'Servicio Activo' : 'Inactivo'}
                            </span>
                            {revisadoMes ? (
                              c.ultimaRevisionMultasEstado === 'CON_MULTAS' ? (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                  Con multa ({fechaRev})
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  Sin multas ({fechaRev})
                                </span>
                              )
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                Pendiente este mes{fechaRev ? ` (últ: ${fechaRev})` : ''}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
                            <span>{c.remiseria?.nombreFantasia || 'Sin remisería'}</span>
                            <button
                              type="button"
                              onClick={() => copiarDato(c.dni, 'DNI')}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gray-100 hover:bg-gray-200 font-semibold text-gray-800"
                              title="Copiar DNI"
                            >
                              <span>DNI {c.dni}</span>
                              <Copy className="w-3 h-3 text-gray-500" />
                            </button>
                            {c.vehiculo?.patente ? (
                              <button
                                type="button"
                                onClick={() => copiarDato(c.vehiculo!.patente, 'Patente')}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 font-bold text-indigo-800 border border-indigo-200"
                                title="Copiar patente"
                              >
                                <span>
                                  Patente {c.vehiculo.patente} ({c.vehiculo.marca}{' '}
                                  {c.vehiculo.modelo})
                                </span>
                                <Copy className="w-3 h-3 text-indigo-600" />
                              </button>
                            ) : (
                              <span className="text-gray-400 italic">Sin vehículo asignado</span>
                            )}
                          </div>

                          {c.ultimaRevisionMultasNota && (
                            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-100 rounded-lg px-2.5 py-1 inline-block">
                              Nota: {c.ultimaRevisionMultasNota}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => abrirPortalMultas(URL_MULTAS_CABA, 'CABA', c)}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold inline-flex items-center gap-1"
                            title="Copia patente/DNI y abre CABA"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>CABA</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => abrirPortalMultas(URL_MULTAS_PBA, 'PBA', c)}
                            className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 text-xs font-bold inline-flex items-center gap-1"
                            title="Copia patente/DNI y abre PBA"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>PBA</span>
                          </button>
                          <button
                            type="button"
                            disabled={guardandoMultasId === c.id}
                            onClick={() => marcarRevisionMultas(c, 'SIN_MULTAS', null)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Sin multas</span>
                          </button>
                          <button
                            type="button"
                            disabled={guardandoMultasId === c.id}
                            onClick={() =>
                              setNotaMultaModal({
                                chofer: c,
                                nota: c.ultimaRevisionMultasNota || '',
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Con multa</span>
                          </button>
                          <button
                            type="button"
                            disabled={!digitsWa}
                            onClick={() => abrirWhatsappMultas(c)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
                              digitsWa
                                ? 'bg-green-600 hover:bg-green-700 text-white'
                                : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                            }`}
                            title={digitsWa ? `Enviar WhatsApp a ${c.telefono}` : 'Sin teléfono válido'}
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {choferesMultasFiltrados.length === 0 && (
                    <div className="p-6 text-center text-sm text-gray-400">
                      No hay choferes que coincidan con los filtros seleccionados.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ALERTAS DISPARADAS */}
          {tab === 'alertas' && (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-gray-900 text-sm sm:text-base flex items-center gap-2">
                    <span>Registro automático de alertas</span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        socketConectado
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}
                    >
                      <Activity className="w-3 h-3" />
                      {socketConectado ? 'En vivo' : 'Auto cada 30s'}
                    </span>
                  </h2>
                  <p className="text-xs text-gray-500">
                    Cada vez que a un chofer habilitado le salta un radar (dentro de 600 m), se registra automáticamente aquí.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => cargarAlertas(false)}
                  className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Actualizar</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 justify-between">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={busquedaAlerta}
                    onChange={(e) => setBusquedaAlerta(e.target.value)}
                    placeholder="Buscar por chofer, radar o ruta..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
                <select
                  value={filtroChoferAlerta}
                  onChange={(e) => setFiltroChoferAlerta(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-gray-300 text-sm"
                >
                  <option value="">Todos los choferes</option>
                  {choferes
                    .filter((c) => c.alertaRadaresActiva)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre} {c.apellido} (#{c.numeroChofer})
                      </option>
                    ))}
                </select>
              </div>

              {cargandoAlertas ? (
                <div className="py-10 text-center text-gray-500 text-sm">Cargando registro de alertas...</div>
              ) : (
                <div className="overflow-x-auto border border-gray-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500">
                        <th className="py-3 px-3 font-bold">Fecha / Hora</th>
                        <th className="py-3 px-3 font-bold">Chofer</th>
                        <th className="py-3 px-3 font-bold">Radar / Ruta</th>
                        <th className="py-3 px-3 font-bold">Distancia</th>
                        <th className="py-3 px-3 font-bold">Vel. Máx</th>
                        <th className="py-3 px-3 font-bold">Modo</th>
                        <th className="py-3 px-3 font-bold text-right">Mapa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {alertasFiltradas.map((a) => (
                        <tr key={a.id} className="hover:bg-gray-50/70">
                          <td className="py-2.5 px-3 whitespace-nowrap text-xs text-gray-700 font-medium">
                            {new Date(a.createdAt).toLocaleString('es-AR', {
                              day: '2-digit',
                              month: '2-digit',
                              year: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </td>
                          <td className="py-2.5 px-3">
                            <p className="font-bold text-gray-900 text-xs sm:text-sm">
                              {a.chofer?.nombre} {a.chofer?.apellido}{' '}
                              <span className="text-xs font-normal text-gray-500">#{a.chofer?.numeroChofer}</span>
                            </p>
                            <p className="text-[11px] text-gray-500">
                              {a.chofer?.remiseria?.nombreFantasia || 'Sin remisería'}
                            </p>
                          </td>
                          <td className="py-2.5 px-3">
                            <p className="font-semibold text-gray-900 text-xs sm:text-sm">{a.radarNombre}</p>
                            <p className="text-[11px] text-gray-500">
                              {[a.radarRuta, a.radar?.provincia].filter(Boolean).join(' · ') || 'Sin ruta'}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-xs font-bold text-gray-800">
                            {a.distanciaMetros} m
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {a.velocidadMaxima ? (
                              <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-xs font-extrabold">
                                {a.velocidadMaxima} km/h
                              </span>
                            ) : (
                              <span className="text-xs text-gray-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 text-xs font-semibold">
                              {MODO_ALERTA_LABELS[a.modoAlerta] || a.modoAlerta}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <a
                              href={`https://www.google.com/maps/search/?api=1&query=${a.latitudChofer},${a.longitudChofer}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800"
                              title="Ver ubicación del chofer al momento de la alerta"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {alertasFiltradas.length === 0 && (
                    <div className="p-8 text-center text-sm text-gray-400">
                      Todavía no hay alertas de radar registradas con ese filtro.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CATALOGO DE RADARES */}
          {tab === 'radares' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-gray-900 text-sm sm:text-base">
                    Radares de OpenStreetMap (BA, CABA y Santa Fe)
                  </h2>
                  <p className="text-xs text-gray-500">
                    Importa radares fijos cargados en Street Maps (`highway=speed_camera`) y sumá propios manualmente.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={importando}
                    onClick={handleImportarOsm}
                    className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    {importando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    <span>{importando ? 'Importando de OSM...' : 'Importar / Actualizar de OSM'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMostrarForm((v) => !v)}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Agregar manual</span>
                  </button>
                </div>
              </div>

              {mostrarForm && (
                <form
                  onSubmit={handleCrearRadar}
                  className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-3"
                >
                  <h3 className="font-bold text-sm text-gray-900">Nuevo radar manual</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      required
                      placeholder="Nombre (ej: Radar Ruta 5 Km 155)"
                      value={form.nombre}
                      onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-gray-300 text-sm"
                    />
                    <input
                      type="text"
                      placeholder="Ruta / Calle"
                      value={form.ruta}
                      onChange={(e) => setForm({ ...form, ruta: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-gray-300 text-sm"
                    />
                    <select
                      value={form.provincia}
                      onChange={(e) => setForm({ ...form, provincia: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-gray-300 text-sm"
                    >
                      <option value="Buenos Aires">Buenos Aires</option>
                      <option value="CABA">CABA</option>
                      <option value="Santa Fe">Santa Fe</option>
                    </select>
                    <input
                      type="text"
                      required
                      placeholder="Latitud (ej: -34.9154)"
                      value={form.latitud}
                      onChange={(e) => setForm({ ...form, latitud: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-gray-300 text-sm font-mono"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Longitud (ej: -59.9799)"
                      value={form.longitud}
                      onChange={(e) => setForm({ ...form, longitud: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-gray-300 text-sm font-mono"
                    />
                    <input
                      type="number"
                      placeholder="Velocidad máx (km/h)"
                      value={form.velocidadMaxima}
                      onChange={(e) => setForm({ ...form, velocidadMaxima: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-gray-300 text-sm"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setMostrarForm(false)}
                      className="px-3 py-2 rounded-lg bg-gray-100 text-gray-700 text-xs font-semibold"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={guardando}
                      className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Check className="w-4 h-4" /> Guardar
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
                <div className="flex flex-col sm:flex-row gap-2 justify-between">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={busquedaRadar}
                      onChange={(e) => setBusquedaRadar(e.target.value)}
                      placeholder="Buscar por nombre o ruta..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-300 text-sm"
                    />
                  </div>
                  <select
                    value={filtroProvincia}
                    onChange={(e) => setFiltroProvincia(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-gray-300 text-sm"
                  >
                    <option value="">Todas las provincias</option>
                    <option value="Buenos Aires">Buenos Aires</option>
                    <option value="CABA">CABA</option>
                    <option value="Santa Fe">Santa Fe</option>
                  </select>
                </div>

                {cargandoRadares ? (
                  <div className="py-10 text-center text-gray-500 text-sm">Cargando radares...</div>
                ) : (
                  <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden max-h-[540px] overflow-y-auto">
                    {radaresFiltrados.slice(0, 200).map((r) => (
                      <div key={r.id} className="p-3 flex items-center justify-between gap-2 bg-white">
                        <div className="min-w-0 space-y-1">
                          <p className="font-bold text-sm text-gray-900 truncate">
                            {r.nombre}{' '}
                            {r.velocidadMaxima ? (
                              <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-xs font-extrabold">
                                Máx {r.velocidadMaxima} km/h
                              </span>
                            ) : null}
                            {r.highwayType ? (
                              <span className="ml-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                                {r.highwayType}
                              </span>
                            ) : null}
                          </p>
                          <p className="text-xs text-gray-500 flex items-center gap-1.5 flex-wrap">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span>{r.ruta || 'Sin ruta'}</span>
                            <span>·</span>
                            <span>{r.provincia || '-'}</span>
                            <span>·</span>
                            <span className="px-1.5 py-0.2 rounded bg-gray-100 text-[10px] font-bold">
                              {r.origen}
                            </span>
                            {r.osmId ? (
                              <>
                                <span>·</span>
                                <span className="font-mono text-[10px] text-gray-400">{r.osmId}</span>
                              </>
                            ) : null}
                          </p>
                          <p className="text-[11px] text-gray-500 flex items-center gap-1.5 flex-wrap">
                            {Array.isArray(r.headings) && r.headings.length > 0 ? (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                                Rumbo: {r.headings.map((h) => `${h}°`).join(' / ')}
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-medium">
                                Bidireccional (sin rumbo)
                              </span>
                            )}
                            {r.sentido ? (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                                Sentido OSM: {r.sentido}
                              </span>
                            ) : null}
                            {Array.isArray(r.wayIds) && r.wayIds.length > 0 ? (
                              <span className="font-mono text-[10px] text-gray-400">
                                Ways: {r.wayIds.join(', ')}
                              </span>
                            ) : null}
                            <span className="font-mono text-[10px] text-gray-400">
                              ({r.latitud.toFixed(5)}, {r.longitud.toFixed(5)})
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${r.latitud},${r.longitud}`}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
                            title="Ver en Google Maps"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleEliminarRadar(r)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                            title="Eliminar"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                    {radaresFiltrados.length === 0 && (
                      <div className="p-6 text-center text-sm text-gray-400">
                        Todavía no hay radares cargados. Tocá &ldquo;Importar / Actualizar de OSM&rdquo; para traer los de Buenos Aires, CABA y Santa Fe.
                      </div>
                    )}
                    {radaresFiltrados.length > 200 && (
                      <div className="p-3 text-center text-xs text-gray-500 bg-gray-50">
                        Mostrando 200 de {radaresFiltrados.length} radares. Usá el buscador para filtrar.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Modal registrar multa con nota */}
          {notaMultaModal && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-gray-900 text-base">
                    Registrar multa · {notaMultaModal.chofer.nombre} {notaMultaModal.chofer.apellido}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setNotaMultaModal(null)}
                    className="p-1 rounded-lg text-gray-400 hover:bg-gray-100"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <p className="text-xs text-gray-500">
                  Anotá opcionalmente qué multa encontraste (ej: &ldquo;1 multa PBA Ruta 5 $45.000&rdquo; o &ldquo;CABA exceso velocidad&rdquo;) para incluirlo en el WhatsApp.
                </p>
                <textarea
                  rows={3}
                  value={notaMultaModal.nota}
                  onChange={(e) =>
                    setNotaMultaModal((prev) => (prev ? { ...prev, nota: e.target.value } : null))
                  }
                  placeholder="Detalle de la multa (opcional)..."
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setNotaMultaModal(null)}
                    className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={guardandoMultasId === notaMultaModal.chofer.id}
                    onClick={async () => {
                      const { chofer, nota } = notaMultaModal;
                      await marcarRevisionMultas(chofer, 'CON_MULTAS', nota);
                      setNotaMultaModal(null);
                      setWhatsappModal({
                        chofer: { ...chofer, ultimaRevisionMultasNota: nota },
                        mensaje: construirMensajeWhatsapp(chofer, 'CON_MULTA', nota),
                      });
                    }}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                  >
                    Guardar y preparar WhatsApp
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Modal enviar WhatsApp por multas */}
          {whatsappModal && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                    <MessageCircle className="w-5 h-5 text-green-600" />
                    <span>
                      Notificar por WhatsApp · {whatsappModal.chofer.nombre}{' '}
                      {whatsappModal.chofer.apellido}
                    </span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setWhatsappModal(null)}
                    className="p-1 rounded-lg text-gray-400 hover:bg-gray-100"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setWhatsappModal((prev) =>
                        prev
                          ? {
                              ...prev,
                              mensaje: construirMensajeWhatsapp(prev.chofer, 'CON_MULTA'),
                            }
                          : null
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold"
                  >
                    Plantilla: Tiene multa
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setWhatsappModal((prev) =>
                        prev
                          ? {
                              ...prev,
                              mensaje: construirMensajeWhatsapp(prev.chofer, 'SIN_MULTA'),
                            }
                          : null
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold"
                  >
                    Plantilla: Sin multas
                  </button>
                </div>

                <textarea
                  rows={4}
                  value={whatsappModal.mensaje}
                  onChange={(e) =>
                    setWhatsappModal((prev) =>
                      prev ? { ...prev, mensaje: e.target.value } : null
                    )
                  }
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                />

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setWhatsappModal(null)}
                    className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold"
                  >
                    Cerrar
                  </button>
                  <a
                    href={`https://wa.me/${normalizarWhatsappDigits(
                      whatsappModal.chofer.telefono
                    )}?text=${encodeURIComponent(whatsappModal.mensaje)}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setWhatsappModal(null)}
                    className="px-4 py-2 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Abrir WhatsApp</span>
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </ProtectedRoute>
  );
}
