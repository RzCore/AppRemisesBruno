"use client";

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useChofer } from '@/contexts/ChoferContext';
import { choferService, radarService } from '@/lib/api';
import { choferExtraService } from '@/lib/choferApi';
import ThemeToggle from '@/components/ThemeToggle';
import ChoferWakeLockControl from '@/components/chofer/ChoferWakeLockControl';
import ChoferDatosTransferencia from '@/components/chofer/ChoferDatosTransferencia';
import Link from 'next/link';
import {
  Car,
  Gauge,
  Fuel,
  ChevronRight,
  ShieldCheck,
  Moon,
  Camera,
  RefreshCw,
  X,
  Check,
  Upload,
  AlertCircle,
  ShieldAlert,
  Edit3,
  LogOut,
  Accessibility,
  PawPrint,
  Briefcase,
  Info,
  Smartphone,
  Radio,
  Volume2,
  Eye,
  Wrench,
  Phone,
  Music,
  Trash2,
} from 'lucide-react';
import { openExternalNavigationUrl } from '@/lib/mapsLinkUtils';
import { isNativeApp } from '@/lib/nativePush';
import {
  OPCIONES_SONIDO_CHOFER,
  getSonidoChofer,
  setSonidoChofer,
  getNombreSonidoPersonalizadoChofer,
  guardarSonidoPersonalizadoChofer,
  eliminarSonidoPersonalizadoChofer,
  reproducirSonidoChofer,
  type SonidoChoferId,
} from '@/lib/choferSonido';
import {
  detenerTonoRadar,
  reproducirTonoRadar,
  reproducirVozRadar,
  useRadaresChofer,
  type ModoAlertaRadar,
} from '@/hooks/useRadaresChofer';
import toast from 'react-hot-toast';
import { Vehiculo } from '@/types';
import {
  obtenerVersionApp,
  verificarActualizacionApk,
  type InfoVersionApp,
  type EstadoActualizacionApk,
} from '@/lib/versionApp';
import {
  getVozViajesHabilitada,
  setVozViajesHabilitada,
  hablarTextoChofer,
} from '@/lib/choferVoz';
import {
  getLetraExtraClara,
  setLetraExtraClara,
  verificarSaludDispositivoChofer,
  type SaludDispositivoChofer,
} from '@/lib/choferPermisos';
import { evaluarDocumentacionClient, getDocumentoBadgeClasses } from '@/lib/documentacionUtils';

let perfilResumenCache: { choferId?: string; resumen: any } | null = null;

export default function ChoferPerfilPage() {
  const { user, updateUser, logout } = useAuth();
  const { choferData, disconnectSocketAndCleanup, sincronizarEstado, isActive, kmConPasajero, kmSinPasajero, kmTotalConectado, latestCoords } = useChofer();
  const [servicioTipo, setServicioTipo] = useState<'gnc' | 'gomeria' | 'auxilio'>('gnc');
  const [serviciosLista, setServiciosLista] = useState<
    Array<{
      osmId: string;
      tipo: 'gnc' | 'gomeria' | 'auxilio';
      nombre: string;
      direccion?: string | null;
      telefono?: string | null;
      horario?: string | null;
      latitud: number;
      longitud: number;
      distanciaKm: number;
    }>
  >([]);
  const [buscandoServicios, setBuscandoServicios] = useState(false);
  const [serviciosBuscadoUnaVez, setServiciosBuscadoUnaVez] = useState(false);

  const buscarServiciosCercanos = async (tipoOverride?: 'gnc' | 'gomeria' | 'auxilio') => {
    const tipoObjetivo = tipoOverride || servicioTipo;
    if (tipoOverride) setServicioTipo(tipoOverride);
    setBuscandoServicios(true);
    let coords = latestCoords;
    if (!coords && typeof window !== 'undefined' && 'geolocation' in navigator) {
      coords = await new Promise<{ lat: number; lon: number } | null>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
          () => resolve(null),
          { enableHighAccuracy: true, timeout: 6000 }
        );
      });
    }
    if (!coords) {
      setBuscandoServicios(false);
      toast.error('Activá el GPS para buscar servicios cercanos');
      return;
    }
    const res = await radarService.getServiciosCercanos(coords.lat, coords.lon, tipoObjetivo, 6);
    setBuscandoServicios(false);
    setServiciosBuscadoUnaVez(true);
    if (!res.success || !res.data) {
      toast.error(res.message || 'No pudimos buscar lugares cercanos');
      return;
    }
    setServiciosLista(res.data);
  };
  const {
    habilitado: radaresHabilitados,
    totalRadares,
    modo: modoAlertaRadar,
    setModo: setModoAlertaRadar,
  } = useRadaresChofer(null);
  const router = useRouter();
  const cacheHit = Boolean(perfilResumenCache && perfilResumenCache.choferId === user?.chofer?.id);
  const [resumen, setResumen] = useState<any>(() => (cacheHit ? perfilResumenCache!.resumen : null));
  const [loading, setLoading] = useState(!cacheHit);

  // Preferencias del servicio: Mascotas, Silla de Ruedas y Baúl
  const [aceptaMascotas, setAceptaMascotas] = useState<boolean>(() =>
    Boolean(choferData?.aceptaMascotas ?? user?.chofer?.aceptaMascotas)
  );
  const [aceptaSillaRuedas, setAceptaSillaRuedas] = useState<boolean>(() =>
    Boolean(choferData?.aceptaSillaRuedas ?? user?.chofer?.aceptaSillaRuedas)
  );
  const [aceptaBaul, setAceptaBaul] = useState<boolean>(() =>
    (choferData?.aceptaBaul ?? user?.chofer?.aceptaBaul) !== false
  );
  const [guardandoPreferencia, setGuardandoPreferencia] = useState<'mascotas' | 'silla' | 'baul' | null>(null);

  // Sección "Sobre la app": versión de la APK instalada
  const [versionApp, setVersionApp] = useState<InfoVersionApp | null>(null);
  const [actualizacionApk, setActualizacionApk] = useState<EstadoActualizacionApk | null>(null);
  const [vozViajes, setVozViajes] = useState<boolean>(true);
  const [sonidoNotif, setSonidoNotif] = useState<SonidoChoferId>('timbre');
  const [nombreSonidoCustom, setNombreSonidoCustom] = useState<string | null>(null);
  const sonidoInputRef = useRef<HTMLInputElement | null>(null);
  const [letraExtraClara, setLetraExtraClaraState] = useState<boolean>(false);
  const [saludDispositivo, setSaludDispositivo] = useState<SaludDispositivoChofer | null>(null);
  const [chequeandoSalud, setChequeandoSalud] = useState(false);

  useEffect(() => {
    setVozViajes(getVozViajesHabilitada());
    setSonidoNotif(getSonidoChofer());
    setNombreSonidoCustom(getNombreSonidoPersonalizadoChofer());
    setLetraExtraClaraState(getLetraExtraClara());
    verificarSaludDispositivoChofer()
      .then(setSaludDispositivo)
      .catch(() => {});
  }, []);

  useEffect(() => {
    let activo = true;
    obtenerVersionApp()
      .then((info) => {
        if (activo) setVersionApp(info);
      })
      .catch(() => {});
    verificarActualizacionApk()
      .then((estado) => {
        if (activo) setActualizacionApk(estado);
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, []);

  useEffect(() => {
    if (choferData) {
      if (typeof choferData.aceptaMascotas === 'boolean') {
        setAceptaMascotas(choferData.aceptaMascotas);
      }
      if (typeof choferData.aceptaSillaRuedas === 'boolean') {
        setAceptaSillaRuedas(choferData.aceptaSillaRuedas);
      }
      if (typeof choferData.aceptaBaul === 'boolean') {
        setAceptaBaul(choferData.aceptaBaul);
      }
    } else if (user?.chofer) {
      setAceptaMascotas(Boolean(user.chofer.aceptaMascotas));
      setAceptaSillaRuedas(Boolean(user.chofer.aceptaSillaRuedas));
      setAceptaBaul(user.chofer.aceptaBaul !== false);
    }
  }, [choferData?.aceptaMascotas, choferData?.aceptaSillaRuedas, choferData?.aceptaBaul, user?.chofer?.aceptaMascotas, user?.chofer?.aceptaSillaRuedas, user?.chofer?.aceptaBaul]);

  const handleToggleServicioEspecial = async (tipo: 'mascotas' | 'silla' | 'baul') => {
    const nextMascotas = tipo === 'mascotas' ? !aceptaMascotas : aceptaMascotas;
    const nextSilla = tipo === 'silla' ? !aceptaSillaRuedas : aceptaSillaRuedas;
    const nextBaul = tipo === 'baul' ? !aceptaBaul : aceptaBaul;

    setGuardandoPreferencia(tipo);
    try {
      const res = await choferExtraService.updateMiPerfilExtended({
        aceptaMascotas: nextMascotas,
        aceptaSillaRuedas: nextSilla,
        aceptaBaul: nextBaul,
      });

      if (res.success) {
        setAceptaMascotas(nextMascotas);
        setAceptaSillaRuedas(nextSilla);
        setAceptaBaul(nextBaul);
        if (user && user.chofer) {
          updateUser({
            ...user,
            chofer: {
              ...user.chofer,
              aceptaMascotas: nextMascotas,
              aceptaSillaRuedas: nextSilla,
              aceptaBaul: nextBaul,
            },
          });
        }
        await sincronizarEstado();
        toast.success(
          tipo === 'mascotas'
            ? nextMascotas
              ? '🐾 Activaste aceptación de viajes con mascotas'
              : 'Desactivaste aceptación de viajes con mascotas'
            : tipo === 'silla'
            ? nextSilla
              ? '♿ Activaste aceptación de pasajeros con silla de ruedas'
              : 'Desactivaste aceptación de silla de ruedas'
            : nextBaul
            ? '🧳 Activaste viajes con baúl disponible'
            : 'Desactivaste viajes con baúl'
        );
      } else {
        toast.error(res.message || 'No se pudo actualizar la preferencia');
      }
    } catch {
      toast.error('Error al guardar preferencia');
    } finally {
      setGuardandoPreferencia(null);
    }
  };

  const handleSalir = () => {
    disconnectSocketAndCleanup();
    logout();
    router.replace('/login');
  };

  // Modal para Cambiar Vehículo
  const [modalVehiculo, setModalVehiculo] = useState(false);
  const [vehiculos, setVehiculos] = useState<Vehiculo[]>([]);
  const [loadingVehiculos, setLoadingVehiculos] = useState(false);
  const [selectedVehiculoId, setSelectedVehiculoId] = useState<string>('');
  const [guardandoVehiculo, setGuardandoVehiculo] = useState(false);

  // Modal para Foto de Perfil
  const [modalFoto, setModalFoto] = useState(false);
  const [fotoPreview, setFotoPreview] = useState<string>('');
  const [fotoUrlInput, setFotoUrlInput] = useState<string>('');
  const [guardandoFoto, setGuardandoFoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Modal para Cargar / Actualizar Vencimientos de Documentación
  const [modalDocumentacion, setModalDocumentacion] = useState(false);
  const [docForm, setDocForm] = useState({
    vtoLicencia: '',
    vtoSeguro: '',
    vtoVtv: '',
    vtoMatafuego: '',
  });
  const [guardandoDoc, setGuardandoDoc] = useState(false);

  const toInputDate = (dateVal?: string | Date | null) => {
    if (!dateVal) return '';
    if (typeof dateVal === 'string') {
      const m = dateVal.match(/^(\d{4}-\d{2}-\d{2})/);
      if (m) return m[1];
    }
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '';
    return d.toISOString().split('T')[0];
  };

  const abrirModalDocumentacion = () => {
    setDocForm({
      vtoLicencia: toInputDate(user?.chofer?.vtoLicencia),
      vtoSeguro: toInputDate(user?.chofer?.vehiculo?.vtoSeguro),
      vtoVtv: toInputDate(user?.chofer?.vehiculo?.vtoVtv),
      vtoMatafuego: toInputDate(user?.chofer?.vehiculo?.vtoMatafuego),
    });
    setModalDocumentacion(true);
  };

  const handleGuardarDocumentacion = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setGuardandoDoc(true);
      const res = await choferService.updateMiPerfil({
        vtoLicencia: docForm.vtoLicencia || null,
        vtoSeguro: docForm.vtoSeguro || null,
        vtoVtv: docForm.vtoVtv || null,
        vtoMatafuego: docForm.vtoMatafuego || null,
      });

      if (res.success && res.data) {
        if (user && user.chofer) {
          updateUser({
            ...user,
            chofer: {
              ...user.chofer,
              ...res.data,
              vehiculo: res.data.vehiculo || user.chofer.vehiculo,
            },
          });
        }
        setModalDocumentacion(false);
        toast.success('¡Fechas de documentación actualizadas con éxito!');
      } else {
        toast.error(res.message || 'Error al actualizar documentación');
      }
    } catch (err) {
      console.error('Error al guardar documentación:', err);
      toast.error('Error al actualizar documentación');
    } finally {
      setGuardandoDoc(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    const choferId = user?.chofer?.id;
    const tieneCache = Boolean(perfilResumenCache && perfilResumenCache.choferId === choferId);
    const load = async () => {
      try {
        if (!tieneCache) setLoading(true);
        const res = await choferService.getResumenFinanciero({ choferId });
        if (res.success && res.data) {
          setResumen(res.data);
          perfilResumenCache = { choferId, resumen: res.data };
        }
      } catch (err) {
        console.error('Error cargando resumen en perfil:', err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [user?.id, user?.chofer?.id]);

  // Cargar lista de vehículos disponibles de la agencia
  const abrirModalVehiculo = async () => {
    setSelectedVehiculoId(user?.chofer?.vehiculoId || '');
    setModalVehiculo(true);
    try {
      setLoadingVehiculos(true);
      const res = await choferService.getVehiculosDisponibles();
      if (res.success && res.data) {
        setVehiculos(res.data);
      } else {
        toast.error('Error al cargar la flota de vehículos');
      }
    } catch (err) {
      console.error('Error cargando vehículos:', err);
      toast.error('Error al cargar vehículos');
    } finally {
      setLoadingVehiculos(false);
    }
  };

  const handleGuardarVehiculo = async () => {
    try {
      setGuardandoVehiculo(true);
      const res = await choferService.updateMiPerfil({
        vehiculoId: selectedVehiculoId || null,
      });

      if (res.success && res.data) {
        // Actualizar el estado global del usuario autenticado
        if (user && user.chofer) {
          const vehiculoActualizado =
            vehiculos.find((v) => v.id === selectedVehiculoId) || res.data.vehiculo || null;

          updateUser({
            ...user,
            chofer: {
              ...user.chofer,
              vehiculoId: selectedVehiculoId || undefined,
              vehiculo: vehiculoActualizado || undefined,
            },
          });
        }

        setModalVehiculo(false);
        const auto = vehiculos.find((v) => v.id === selectedVehiculoId);
        toast.success(
          auto
            ? `¡Unidad actualizada! Ahora manejas: ${auto.marca} ${auto.modelo} (${auto.patente})`
            : 'Unidad desvinculada exitosamente.'
        );
      } else {
        toast.error(res.message || 'No se pudo cambiar el vehículo');
      }
    } catch (err) {
      console.error('Error al guardar vehículo:', err);
      toast.error('Error de servidor al guardar vehículo');
    } finally {
      setGuardandoVehiculo(false);
    }
  };

  // Manejo de archivo de imagen local
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error('La imagen no debe superar los 5MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFotoPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGuardarFoto = async () => {
    const finalFoto = fotoPreview || fotoUrlInput.trim();
    if (!finalFoto) {
      toast.error('Por favor selecciona una foto o introduce un enlace.');
      return;
    }

    try {
      setGuardandoFoto(true);
      const res = await choferService.updateMiPerfil({ fotoUrl: finalFoto });

      if (res.success) {
        if (user && user.chofer) {
          updateUser({
            ...user,
            chofer: {
              ...user.chofer,
              fotoUrl: finalFoto,
            },
          });
        }
        setModalFoto(false);
        toast.success('¡Foto de perfil actualizada exitosamente!');
      } else {
        toast.error(res.message || 'Error al actualizar la foto');
      }
    } catch (err) {
      console.error('Error al guardar foto:', err);
      toast.error('Error al actualizar la foto');
    } finally {
      setGuardandoFoto(false);
    }
  };

  return (
    <div className="p-4 space-y-4 max-w-lg mx-auto pb-28">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-gray-900 dark:text-white">Mi Perfil</h2>
      </div>

      {/* Tarjeta de Perfil con Foto */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 flex items-center space-x-4 transition-colors">
        <div className="relative group shrink-0">
          {user?.chofer?.fotoUrl ? (
            <img
              src={user.chofer.fotoUrl}
              alt={user.chofer.nombre || 'Chofer'}
              className="w-16 h-16 rounded-2xl object-cover border-2 border-primary-500 shadow-sm"
            />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-primary-100 dark:bg-slate-800 flex items-center justify-center text-primary-600 dark:text-primary-400 text-2xl font-bold shadow-xs">
              {user?.chofer?.nombre?.charAt(0) || 'C'}
            </div>
          )}
          <button
            onClick={() => {
              setFotoPreview(user?.chofer?.fotoUrl || '');
              setFotoUrlInput('');
              setModalFoto(true);
            }}
            className="absolute -bottom-1 -right-1 bg-primary-600 hover:bg-primary-700 text-white p-1.5 rounded-full shadow-md transition-transform hover:scale-110"
            title="Cambiar foto de perfil"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-gray-900 dark:text-white text-base truncate">
              {user?.chofer?.nombre || 'Chofer'} {user?.chofer?.apellido || ''}
            </h3>
            <button
              onClick={() => {
                setFotoPreview(user?.chofer?.fotoUrl || '');
                setFotoUrlInput('');
                setModalFoto(true);
              }}
              className="text-xs text-primary-600 dark:text-primary-400 font-semibold hover:underline"
            >
              Editar foto
            </button>
          </div>
          <p className="text-xs text-gray-500 dark:text-slate-400 truncate">
            {user?.email || 'chofer@ejemplo.com'}
          </p>
          <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-emerald-700 dark:text-emerald-300 font-medium bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full inline-flex border border-transparent dark:border-emerald-800">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Licencia: {user?.chofer?.categoriaLicencia || 'Profesional'}</span>
          </div>
        </div>
      </div>

      {/* Pantalla Activa (WakeLock) */}
      <ChoferWakeLockControl />

      {/* Lectura por Voz (viajes entrantes y mensajes de la central) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
        <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2.5">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-sky-500 dark:text-sky-400" />
            <h3 className="text-sm font-bold text-gray-800 dark:text-slate-100">
              Lectura por Voz
            </h3>
          </div>
          <button
            type="button"
            onClick={() =>
              hablarTextoChofer('Lectura por voz activa. Nuevo viaje disponible.')
            }
            className="px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold border border-sky-200 dark:border-sky-800"
          >
            Probar voz
          </button>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-gray-800 dark:text-slate-100">
              Leer viajes entrantes y mensajes de la central
            </p>
            <p className="text-[11px] text-gray-500 dark:text-slate-400 leading-snug mt-0.5">
              Desactivalo si preferís escuchar solo el timbre de aviso sin voz.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={vozViajes}
            onClick={() => {
              const next = !vozViajes;
              setVozViajes(next);
              setVozViajesHabilitada(next);
              toast.success(next ? 'Lectura por voz activada' : 'Lectura por voz desactivada');
            }}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
              vozViajes ? 'bg-emerald-600' : 'bg-gray-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow transition ${
                vozViajes ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Sonido de Notificación (incluye audio descargado por el chofer) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
        <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2.5">
          <div className="flex items-center gap-2">
            <Music className="w-4 h-4 text-primary-600 dark:text-primary-400" />
            <h3 className="text-sm font-bold text-gray-800 dark:text-slate-100">Sonido de notificación</h3>
          </div>
          <button
            type="button"
            onClick={() => reproducirSonidoChofer(sonidoNotif)}
            className="text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline"
          >
            Probar
          </button>
        </div>
        <p className="text-xs text-gray-500 dark:text-slate-400">
          Elegí el tono para viajes nuevos y mensajes de la central, o subí un audio descargado en tu celular.
        </p>

        <div className="divide-y divide-gray-100 dark:divide-slate-800">
          {OPCIONES_SONIDO_CHOFER.map((op) => {
            const selected = sonidoNotif === op.id;
            return (
              <button
                key={op.id}
                type="button"
                onClick={() => {
                  setSonidoNotif(op.id);
                  setSonidoChofer(op.id);
                  reproducirSonidoChofer(op.id);
                  toast.success(`Sonido: ${op.nombre}`);
                }}
                className="w-full flex items-center justify-between py-2.5 text-left"
              >
                <div className="min-w-0 pr-3">
                  <span className={`block text-xs font-bold ${selected ? 'text-primary-600 dark:text-primary-400' : 'text-gray-800 dark:text-slate-200'}`}>
                    {op.nombre}
                  </span>
                  <span className="block text-[11px] text-gray-500 dark:text-slate-400">
                    {op.descripcion}
                  </span>
                </div>
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                    selected
                      ? 'bg-primary-600 border-primary-600 text-white'
                      : 'border-gray-300 dark:border-slate-600'
                  }`}
                >
                  {selected && <Check className="w-3 h-3" />}
                </span>
              </button>
            );
          })}
        </div>

        {/* Audio descargado por el chofer */}
        <div className="pt-2 border-t border-gray-100 dark:border-slate-800 space-y-2">
          <input
            ref={sonidoInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              const res = await guardarSonidoPersonalizadoChofer(file);
              if (res.ok) {
                setSonidoNotif('personalizado');
                setNombreSonidoCustom(file.name);
                reproducirSonidoChofer('personalizado');
                toast.success(`Sonido guardado: ${file.name}`);
              } else {
                toast.error(res.error || 'No se pudo cargar el audio');
              }
            }}
          />

          {nombreSonidoCustom ? (
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-primary-50/70 dark:bg-primary-950/30 border border-primary-200/80 dark:border-primary-800/50">
              <button
                type="button"
                onClick={() => {
                  setSonidoNotif('personalizado');
                  setSonidoChofer('personalizado');
                  reproducirSonidoChofer('personalizado');
                }}
                className="flex items-center gap-2 min-w-0 flex-1 text-left"
              >
                <span
                  className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 border ${
                    sonidoNotif === 'personalizado'
                      ? 'bg-primary-600 border-primary-600 text-white'
                      : 'border-gray-400'
                  }`}
                >
                  {sonidoNotif === 'personalizado' && <Check className="w-2.5 h-2.5" />}
                </span>
                <div className="min-w-0">
                  <span className="block text-xs font-bold text-gray-900 dark:text-white truncate">
                    {nombreSonidoCustom}
                  </span>
                  <span className="block text-[11px] text-primary-700 dark:text-primary-400">
                    Audio personalizado · Tocá para usar
                  </span>
                </div>
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => sonidoInputRef.current?.click()}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-[11px] font-bold text-gray-700 dark:text-slate-200"
                >
                  Cambiar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await eliminarSonidoPersonalizadoChofer();
                    setNombreSonidoCustom(null);
                    setSonidoNotif(getSonidoChofer());
                    toast.success('Sonido personalizado quitado');
                  }}
                  aria-label="Quitar sonido personalizado"
                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => sonidoInputRef.current?.click()}
              className="w-full py-2.5 px-3 rounded-xl border border-dashed border-gray-300 dark:border-slate-700 hover:border-primary-500 text-xs font-bold text-gray-700 dark:text-slate-200 flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4 text-primary-600 dark:text-primary-400" />
              <span>Elegir sonido descargado (.mp3, .wav, .ogg)</span>
            </button>
          )}
        </div>
      </div>

      {/* Aviso de Radares (solo visible si el admin lo habilitó) */}
      {radaresHabilitados && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
          <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2.5">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-rose-500" />
              <h3 className="text-sm font-bold text-gray-800 dark:text-slate-100">Aviso de Radares</h3>
            </div>
            <span className="text-[11px] font-semibold text-gray-500 dark:text-slate-400">
              {totalRadares} cargados
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-slate-400">
            Elegí cómo querés recibir la alerta cuando te acerques a un radar:
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: 'ambos', label: 'Voz + Sonido' },
                { id: 'voz', label: 'Solo Voz' },
                { id: 'sonido', label: 'Solo Sonido' },
                { id: 'silencio', label: 'Silencio' },
              ] as Array<{ id: ModoAlertaRadar; label: string }>
            ).map((op) => (
              <button
                key={op.id}
                type="button"
                onClick={() => {
                  detenerTonoRadar();
                  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                    window.speechSynthesis.cancel();
                  }
                  setModoAlertaRadar(op.id);
                  if (op.id === 'sonido' || op.id === 'ambos') {
                    reproducirTonoRadar(op.id === 'sonido');
                  }
                  if (op.id === 'voz' || op.id === 'ambos') {
                    reproducirVozRadar(400, 60);
                  }
                  toast.success(`Aviso de radares: ${op.label}`);
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition-colors ${
                  modoAlertaRadar === op.id
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-slate-300 border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-700'
                }`}
              >
                {op.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Asistencia en ruta: GNC, Gomerías y Auxilios cercanos */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {servicioTipo === 'gnc' ? (
              <Fuel className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Wrench className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            )}
            <div>
              <h3 className="text-sm font-bold text-gray-800 dark:text-slate-100">
                Asistencia en Ruta
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-slate-400">
                GNC, gomerías y auxilios más cercanos
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={buscandoServicios}
            onClick={() => buscarServiciosCercanos()}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
          >
            {buscandoServicios ? 'Buscando...' : 'Buscar'}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 bg-gray-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold">
          {(
            [
              { id: 'gnc', label: '⛽ GNC' },
              { id: 'gomeria', label: '🛞 Gomerías' },
              { id: 'auxilio', label: '🚨 Auxilios' },
            ] as const
          ).map((op) => (
            <button
              key={op.id}
              type="button"
              disabled={buscandoServicios}
              onClick={() => buscarServiciosCercanos(op.id)}
              className={`py-2 rounded-lg transition-all cursor-pointer ${
                servicioTipo === op.id
                  ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                  : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {op.label}
            </button>
          ))}
        </div>

        {serviciosLista.length > 0 ? (
          <div className="divide-y divide-gray-100 dark:divide-slate-800 border border-gray-100 dark:border-slate-800 rounded-xl overflow-hidden">
            {serviciosLista.map((s) => (
              <div key={s.osmId} className="p-2.5 flex items-center justify-between gap-2 bg-gray-50/50 dark:bg-slate-800/40">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-gray-900 dark:text-slate-100 truncate">
                    {s.nombre}{' '}
                    <span className="text-emerald-600 dark:text-emerald-400 font-extrabold">
                      · {s.distanciaKm} km
                    </span>
                  </p>
                  {s.direccion && (
                    <p className="text-[11px] text-gray-500 dark:text-slate-400 truncate">{s.direccion}</p>
                  )}
                  {s.horario && (
                    <p className="text-[10px] text-gray-400 dark:text-slate-500 truncate">Horario: {s.horario}</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {s.telefono && (
                    <a
                      href={`tel:${s.telefono.replace(/\s+/g, '')}`}
                      className="px-2 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Phone className="w-3 h-3" />
                      <span>Llamar</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      openExternalNavigationUrl(
                        `https://www.google.com/maps/dir/?api=1&destination=${s.latitud},${s.longitud}&travelmode=driving`,
                        isNativeApp()
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-primary-600 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Ir
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : serviciosBuscadoUnaVez && !buscandoServicios ? (
          <p className="text-[11px] text-gray-500 dark:text-slate-400 text-center py-2">
            No se encontraron {servicioTipo === 'gnc' ? 'estaciones de GNC' : servicioTipo === 'gomeria' ? 'gomerías' : 'auxilios / talleres'} cargados en un radio de 25 km.
          </p>
        ) : null}
      </div>

      {/* Preferencias de Viajes Especiales: Mascotas y Silla de Ruedas */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
        <div className="flex items-center gap-2 border-b border-gray-100 dark:border-slate-800 pb-2.5">
          <Car className="w-4 h-4 text-primary-500 dark:text-primary-400" />
          <h4 className="font-semibold text-xs text-gray-700 dark:text-slate-300 uppercase tracking-wider">
            Servicios Especiales que Acepto
          </h4>
        </div>

        {/* Toggle Mascotas */}
        <div className="flex items-center justify-between gap-3 py-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <PawPrint className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-gray-900 dark:text-white">
                🐾 Llevo / acepto mascotas
              </p>
              <p className="text-[11px] text-gray-500 dark:text-slate-400">
                Recibir solicitudes de pasajeros que viajan con mascotas
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={aceptaMascotas}
            disabled={guardandoPreferencia === 'mascotas'}
            onClick={() => handleToggleServicioEspecial('mascotas')}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out disabled:opacity-50 ${
              aceptaMascotas ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition duration-200 ease-in-out ${
                aceptaMascotas ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Toggle Silla de Ruedas */}
        <div className="flex items-center justify-between gap-3 py-1 border-t border-gray-100 dark:border-slate-800 pt-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Accessibility className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-gray-900 dark:text-white">
                ♿ Llevo / acepto silla de ruedas
              </p>
              <p className="text-[11px] text-gray-500 dark:text-slate-400">
                Mi baúl/vehículo permite trasladar silla de ruedas
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={aceptaSillaRuedas}
            disabled={guardandoPreferencia === 'silla'}
            onClick={() => handleToggleServicioEspecial('silla')}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out disabled:opacity-50 ${
              aceptaSillaRuedas ? 'bg-indigo-500' : 'bg-gray-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition duration-200 ease-in-out ${
                aceptaSillaRuedas ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Toggle Baúl */}
        <div className="flex items-center justify-between gap-3 py-1 border-t border-gray-100 dark:border-slate-800 pt-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Briefcase className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-gray-900 dark:text-white">
                🧳 Tengo baúl disponible
              </p>
              <p className="text-[11px] text-gray-500 dark:text-slate-400">
                Mi vehículo tiene espacio en el baúl para valijas o bultos
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={aceptaBaul}
            disabled={guardandoPreferencia === 'baul'}
            onClick={() => handleToggleServicioEspecial('baul')}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out disabled:opacity-50 ${
              aceptaBaul ? 'bg-sky-500' : 'bg-gray-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition duration-200 ease-in-out ${
                aceptaBaul ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Cuenta propia para que el pasajero transfiera (opcional) */}
      <ChoferDatosTransferencia />

      {/* Preferencia de Modo Oscuro / Sistema */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
        <div className="flex items-center gap-2 border-b border-gray-100 dark:border-slate-800 pb-2.5">
          <Moon className="w-4 h-4 text-primary-500 dark:text-primary-400" />
          <h4 className="font-semibold text-xs text-gray-700 dark:text-slate-300 uppercase tracking-wider">
            Apariencia y Modo Oscuro
          </h4>
        </div>
        <p className="text-xs text-gray-500 dark:text-slate-400">
          Podés usar la app en modo oscuro para descansar la vista en viajes nocturnos, o adaptarla a la configuración de tu teléfono.
        </p>
        <ThemeToggle variant="inline" />

        {/* Letra Extra Clara (Alto Contraste) */}
        <div className="pt-2 border-t border-gray-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Eye className="w-4 h-4 text-primary-500 dark:text-primary-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-gray-800 dark:text-slate-100">
                Letra Extra Clara (Alto Contraste)
              </p>
              <p className="text-[11px] text-gray-500 dark:text-slate-400 leading-snug">
                Agranda y resalta direcciones y montos a cobrar sin desbordar los botones.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={letraExtraClara}
            onClick={() => {
              const next = !letraExtraClara;
              setLetraExtraClaraState(next);
              setLetraExtraClara(next);
              toast.success(next ? 'Letra Extra Clara activada' : 'Letra estándar restaurada');
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
              letraExtraClara ? 'bg-emerald-600' : 'bg-gray-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                letraExtraClara ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Salud del celular (GPS, Notificaciones, Red) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
        <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
            <h4 className="font-semibold text-xs text-gray-700 dark:text-slate-300 uppercase tracking-wider">
              Estado del Celular y Permisos
            </h4>
          </div>
          <button
            type="button"
            disabled={chequeandoSalud}
            onClick={async () => {
              setChequeandoSalud(true);
              try {
                const res = await verificarSaludDispositivoChofer();
                setSaludDispositivo(res);
                if (res.advertencias.length === 0) {
                  toast.success('GPS, notificaciones e internet están listos');
                } else {
                  toast.error(res.advertencias[0]);
                }
              } finally {
                setChequeandoSalud(false);
              }
            }}
            className="text-[11px] font-bold text-primary-600 dark:text-primary-400 hover:underline"
          >
            {chequeandoSalud ? 'Verificando...' : 'Verificar'}
          </button>
        </div>

        {saludDispositivo && (
          <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
            <div className="rounded-xl p-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="text-slate-500 dark:text-slate-400 font-semibold">GPS</p>
              <p
                className={`font-bold mt-0.5 ${
                  saludDispositivo.gpsEstado === 'denied'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {saludDispositivo.gpsEstado === 'denied'
                  ? 'Bloqueado'
                  : saludDispositivo.gpsEstado === 'granted'
                  ? 'Activo'
                  : 'Listo'}
              </p>
            </div>
            <div className="rounded-xl p-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="text-slate-500 dark:text-slate-400 font-semibold">Avisos</p>
              <p
                className={`font-bold mt-0.5 ${
                  saludDispositivo.notificacionesEstado === 'denied'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {saludDispositivo.notificacionesEstado === 'denied'
                  ? 'Bloqueados'
                  : saludDispositivo.notificacionesEstado === 'granted'
                  ? 'Activos'
                  : 'Pendiente'}
              </p>
            </div>
            <div className="rounded-xl p-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <p className="text-slate-500 dark:text-slate-400 font-semibold">Red</p>
              <p
                className={`font-bold mt-0.5 ${
                  saludDispositivo.online
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {saludDispositivo.online ? 'En línea' : 'Sin red'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Información del Vehículo y Botón de Cambio de Unidad */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
        <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2.5">
          <div className="flex items-center gap-2">
            <Car className="w-4 h-4 text-primary-500 dark:text-primary-400" />
            <h4 className="font-semibold text-xs text-gray-700 dark:text-slate-300 uppercase tracking-wider">
              Vehículo Asignado
            </h4>
          </div>
          <button
            onClick={abrirModalVehiculo}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-primary-600 dark:text-primary-400 hover:text-primary-700 bg-primary-50 dark:bg-primary-950/60 px-2.5 py-1.5 rounded-xl border border-primary-200 dark:border-primary-800 transition-colors shadow-xs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Cambiar Unidad
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="text-gray-500 dark:text-slate-400">Patente</div>
          <div className="text-right font-bold text-gray-800 dark:text-slate-200">
            {user?.chofer?.vehiculo?.patente ? (
              <span className="bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded font-mono text-xs">
                {user.chofer.vehiculo.patente}
              </span>
            ) : (
              'No asignada'
            )}
          </div>
          <div className="text-gray-500 dark:text-slate-400">Marca / Modelo</div>
          <div className="text-right font-medium text-gray-800 dark:text-slate-200">
            {user?.chofer?.vehiculo
              ? `${user.chofer.vehiculo.marca} ${user.chofer.vehiculo.modelo}`
              : 'No asignado'}
          </div>
          {user?.chofer?.vehiculo?.color && (
            <>
              <div className="text-gray-500 dark:text-slate-400">Color</div>
              <div className="text-right font-medium text-gray-800 dark:text-slate-200">
                {user.chofer.vehiculo.color}
              </div>
            </>
          )}
          <div className="text-gray-500 dark:text-slate-400">Comisión Chofer</div>
          <div className="text-right font-medium text-gray-800 dark:text-slate-200">
            {100 - (user?.chofer?.comisionPorcentaje || 30)}%
          </div>
        </div>

        <div className="pt-2 border-t border-gray-100 dark:border-slate-800 text-[11px] text-gray-400 dark:text-slate-500 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 text-gray-400 shrink-0" />
          <span>
            Si cambias de vehículo hoy, el cliente y el coordinador verán automáticamente la patente y el modelo de la nueva unidad.
          </span>
        </div>
      </div>

      {/* Documentación y Estado de Vencimientos */}
      {(() => {
        const evaluacion = evaluarDocumentacionClient(user?.chofer, user?.chofer?.vehiculo);

        return (
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <ShieldAlert
                  className={`w-4 h-4 ${
                    evaluacion.tieneAlertas
                      ? evaluacion.tieneCriticas
                        ? 'text-red-500'
                        : 'text-amber-500'
                      : 'text-emerald-500'
                  }`}
                />
                <h4 className="font-semibold text-xs text-gray-700 dark:text-slate-300 uppercase tracking-wider">
                  Documentación y Vencimientos
                </h4>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={abrirModalDocumentacion}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-primary-600 dark:text-primary-400 hover:text-primary-700 bg-primary-50 dark:bg-primary-950/60 px-2.5 py-1.5 rounded-xl border border-primary-200 dark:border-primary-800 transition-colors shadow-xs"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Cargar / Actualizar Fechas
                </button>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    evaluacion.tieneAlertas
                      ? evaluacion.tieneCriticas
                        ? 'bg-red-500/10 text-red-500 border border-red-500/20'
                        : 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                      : 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                  }`}
                >
                  {evaluacion.tieneAlertas ? `${evaluacion.cantidadAlertas} por regularizar` : 'Todo al día'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {/* Licencia de Conducir */}
              <div
                className={`p-3 rounded-xl border flex items-center justify-between ${
                  getDocumentoBadgeClasses(evaluacion.items.licencia.estado).bgLight
                } ${getDocumentoBadgeClasses(evaluacion.items.licencia.estado).border}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-xl shrink-0">🪪</span>
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 dark:text-white truncate">Licencia de Conducir</p>
                    <p className="text-[11px] text-gray-500 dark:text-slate-400">
                      {evaluacion.items.licencia.fecha
                        ? `Vto: ${evaluacion.items.licencia.fecha}`
                        : 'Sin fecha registrada'}
                    </p>
                  </div>
                </div>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                    getDocumentoBadgeClasses(evaluacion.items.licencia.estado).badge
                  }`}
                >
                  {evaluacion.items.licencia.label || (evaluacion.items.licencia.estado === 'VENCIDO'
                    ? `Vencida (-${Math.abs(evaluacion.items.licencia.diasRestantes || 0)}d)`
                    : evaluacion.items.licencia.estado === 'VENCE_HOY'
                    ? 'Vence hoy'
                    : evaluacion.items.licencia.estado === 'PROXIMO_A_VENCER'
                    ? `En ${evaluacion.items.licencia.diasRestantes}d`
                    : evaluacion.items.licencia.estado === 'AL_DIA'
                    ? 'Al día'
                    : 'Sin cargar')}
                </span>
              </div>

              {/* Seguro Automotor */}
              <div
                className={`p-3 rounded-xl border flex items-center justify-between ${
                  getDocumentoBadgeClasses(evaluacion.items.seguro.estado).bgLight
                } ${getDocumentoBadgeClasses(evaluacion.items.seguro.estado).border}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-xl shrink-0">🛡️</span>
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 dark:text-white truncate">Seguro Automotor</p>
                    <p className="text-[11px] text-gray-500 dark:text-slate-400">
                      {evaluacion.items.seguro.fecha
                        ? `Vto: ${evaluacion.items.seguro.fecha}`
                        : 'Sin fecha registrada'}
                    </p>
                  </div>
                </div>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                    getDocumentoBadgeClasses(evaluacion.items.seguro.estado).badge
                  }`}
                >
                  {evaluacion.items.seguro.label || (evaluacion.items.seguro.estado === 'VENCIDO'
                    ? `Vencido (-${Math.abs(evaluacion.items.seguro.diasRestantes || 0)}d)`
                    : evaluacion.items.seguro.estado === 'VENCE_HOY'
                    ? 'Vence hoy'
                    : evaluacion.items.seguro.estado === 'PROXIMO_A_VENCER'
                    ? `En ${evaluacion.items.seguro.diasRestantes}d`
                    : evaluacion.items.seguro.estado === 'AL_DIA'
                    ? 'Al día'
                    : 'Sin cargar')}
                </span>
              </div>

              {/* VTV */}
              <div
                className={`p-3 rounded-xl border flex items-center justify-between ${
                  getDocumentoBadgeClasses(evaluacion.items.vtv.estado).bgLight
                } ${getDocumentoBadgeClasses(evaluacion.items.vtv.estado).border}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-xl shrink-0">📋</span>
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 dark:text-white truncate">VTV / RTO</p>
                    <p className="text-[11px] text-gray-500 dark:text-slate-400">
                      {evaluacion.items.vtv.fecha ? `Vto: ${evaluacion.items.vtv.fecha}` : 'Sin fecha registrada'}
                    </p>
                  </div>
                </div>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                    getDocumentoBadgeClasses(evaluacion.items.vtv.estado).badge
                  }`}
                >
                  {evaluacion.items.vtv.label || (evaluacion.items.vtv.estado === 'VENCIDO'
                    ? `Vencida (-${Math.abs(evaluacion.items.vtv.diasRestantes || 0)}d)`
                    : evaluacion.items.vtv.estado === 'VENCE_HOY'
                    ? 'Vence hoy'
                    : evaluacion.items.vtv.estado === 'PROXIMO_A_VENCER'
                    ? `En ${evaluacion.items.vtv.diasRestantes}d`
                    : evaluacion.items.vtv.estado === 'AL_DIA'
                    ? 'Al día'
                    : 'Sin cargar')}
                </span>
              </div>

              {/* Matafuego */}
              <div
                className={`p-3 rounded-xl border flex items-center justify-between ${
                  getDocumentoBadgeClasses(evaluacion.items.matafuego.estado).bgLight
                } ${getDocumentoBadgeClasses(evaluacion.items.matafuego.estado).border}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-xl shrink-0">🧯</span>
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 dark:text-white truncate">Carga de Matafuego</p>
                    <p className="text-[11px] text-gray-500 dark:text-slate-400">
                      {evaluacion.items.matafuego.fecha
                        ? `Vto: ${evaluacion.items.matafuego.fecha}`
                        : 'Sin fecha registrada'}
                    </p>
                  </div>
                </div>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                    getDocumentoBadgeClasses(evaluacion.items.matafuego.estado).badge
                  }`}
                >
                  {evaluacion.items.matafuego.label || (evaluacion.items.matafuego.estado === 'VENCIDO'
                    ? `Vencido (-${Math.abs(evaluacion.items.matafuego.diasRestantes || 0)}d)`
                    : evaluacion.items.matafuego.estado === 'VENCE_HOY'
                    ? 'Vence hoy'
                    : evaluacion.items.matafuego.estado === 'PROXIMO_A_VENCER'
                    ? `En ${evaluacion.items.matafuego.diasRestantes}d`
                    : evaluacion.items.matafuego.estado === 'AL_DIA'
                    ? 'Al día'
                    : 'Sin cargar')}
                </span>
              </div>
            </div>

            {evaluacion.tieneAlertas && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 p-2.5 rounded-xl border border-amber-200 dark:border-amber-900/40">
                ⚠️ Para mantener tu móvil habilitado y operar con normalidad, presentá la documentación renovada en la agencia antes del vencimiento.
              </p>
            )}
          </div>
        );
      })()}

      {/* Odómetro de Jornada (en tiempo real del turno actual) */}
      <div className="bg-slate-900 text-white rounded-2xl p-4 shadow-md">
        <div className="flex items-center justify-between mb-3 border-b border-white/10 pb-2">
          <div className="flex items-center gap-1.5 text-xs text-slate-300 font-semibold uppercase tracking-wider">
            <Gauge className="w-4 h-4 text-emerald-400" />
            <span>Odómetro de Jornada</span>
          </div>
          <div className="flex items-center gap-2">
            {isActive ? (
              <span className="text-[11px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
                <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse"></span>
                GPS Activo
              </span>
            ) : (
              <span className="text-[11px] bg-slate-700/70 text-slate-300 px-2 py-0.5 rounded-full font-medium">
                Desconectado
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="p-2 rounded-xl transition-all bg-white/5">
            <p className="text-[10px] text-slate-400 uppercase font-semibold">C/ Pasajeros</p>
            <p className="text-lg font-black text-emerald-400">{kmConPasajero}</p>
            <span className="text-[10px] text-slate-400">km ocupado</span>
          </div>

          <div className="p-2 rounded-xl transition-all bg-white/5">
            <p className="text-[10px] text-slate-400 uppercase font-semibold">S/ Pasajeros</p>
            <p className="text-lg font-black text-amber-400">{kmSinPasajero}</p>
            <span className="text-[10px] text-slate-400">km vacío/espera</span>
          </div>

          <div className="bg-white/5 p-2 rounded-xl">
            <p className="text-[10px] text-slate-400 uppercase font-semibold">Total Turno</p>
            <p className="text-lg font-black text-white">{kmTotalConectado}</p>
            <span className="text-[10px] text-slate-400">km totales</span>
          </div>
        </div>
      </div>

      {/* Rendimiento y Kilometraje del Mes */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
        <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2.5">
          <div className="flex items-center gap-2">
            <Gauge className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
            <h4 className="font-semibold text-xs text-gray-700 dark:text-slate-300 uppercase tracking-wider">
              Kilometraje del Mes
            </h4>
          </div>
          <span className="text-[11px] text-gray-400 dark:text-slate-400">
            {resumen?.ingresos?.totalViajes || 0} viajes completados
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center pt-1">
          <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-800/40 rounded-xl p-2.5">
            <p className="text-[10px] text-emerald-700 dark:text-emerald-400 uppercase font-semibold">C/ Pasajeros</p>
            <p className="text-base font-black text-emerald-900 dark:text-emerald-200">
              {resumen?.kilometraje?.kmConPasajero || 0}
            </p>
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400">km</span>
          </div>
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-100 dark:border-amber-800/40 rounded-xl p-2.5">
            <p className="text-[10px] text-amber-700 dark:text-amber-400 uppercase font-semibold">S/ Pasajeros</p>
            <p className="text-base font-black text-amber-900 dark:text-amber-200">
              {resumen?.kilometraje?.kmSinPasajero || 0}
            </p>
            <span className="text-[10px] text-amber-600 dark:text-amber-400">km</span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5">
            <p className="text-[10px] text-slate-600 dark:text-slate-400 uppercase font-semibold">Total</p>
            <p className="text-base font-black text-slate-900 dark:text-white">
              {resumen?.kilometraje?.kmTotalConectado || 0}
            </p>
            <span className="text-[10px] text-slate-500 dark:text-slate-400">km</span>
          </div>
        </div>
      </div>

      {/* Acceso Rápido a Gastos */}
      <Link
        href="/chofer/gastos"
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 flex items-center justify-between hover:border-primary-300 dark:hover:border-primary-700 transition-all group"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-100 dark:border-amber-800/40 flex items-center justify-center">
            <Fuel className="w-5 h-5" />
          </div>
          <div>
            <h4 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
              Gastos de Combustible y Mecánica
            </h4>
            <p className="text-xs text-gray-400 dark:text-slate-400">
              Total: ${Number(resumen?.gastos?.totalGastos || 0).toLocaleString('es-AR')} • Nafta/Gasoil: ${Number(resumen?.gastos?.totalNaftaGasoil || 0).toLocaleString('es-AR')} • GNC: ${Number(resumen?.gastos?.totalGNC || 0).toLocaleString('es-AR')}
            </p>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors" />
      </Link>

      {/* Sobre la app */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 p-4 space-y-3 transition-colors">
        <div className="flex items-center gap-2 border-b border-gray-100 dark:border-slate-800 pb-2.5">
          <Info className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
          <h4 className="font-semibold text-xs text-gray-700 dark:text-slate-300 uppercase tracking-wider">
            Sobre la app
          </h4>
        </div>

        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-800/40 flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="font-bold text-sm text-gray-900 dark:text-white">Remises Bruno Choferes</p>
            <p className="text-xs text-gray-400 dark:text-slate-400">
              {versionApp === null
                ? 'Leyendo versión…'
                : versionApp.tipo === 'web'
                  ? 'Usando la versión web (navegador)'
                  : 'App para Android'}
            </p>
          </div>
        </div>

        {versionApp?.tipo === 'apk' && (
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5">
              <p className="text-[10px] text-slate-600 dark:text-slate-400 uppercase font-semibold">Versión instalada</p>
              <p className="text-base font-black text-slate-900 dark:text-white">
                {versionApp.exacta ? versionApp.version : `${versionApp.version} o anterior`}
              </p>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5">
              <p className="text-[10px] text-slate-600 dark:text-slate-400 uppercase font-semibold">Compilación</p>
              <p className="text-base font-black text-slate-900 dark:text-white">{versionApp.build ?? '—'}</p>
            </div>
          </div>
        )}

        {actualizacionApk?.hayActualizacion && (
          <div className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl p-3 flex items-center justify-between gap-2">
            <div>
              <p className="font-bold">Nueva versión disponible: v{actualizacionApk.versionDisponible}</p>
              {actualizacionApk.notas && <p className="text-[11px] mt-0.5">{actualizacionApk.notas}</p>}
            </div>
            {actualizacionApk.urlDescarga && (
              <button
                type="button"
                onClick={() => {
                  window.open(actualizacionApk.urlDescarga!, '_blank', 'noopener,noreferrer');
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold shrink-0 cursor-pointer"
              >
                Descargar
              </button>
            )}
          </div>
        )}

        {versionApp?.tipo === 'apk' && !versionApp.exacta && (
          <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-100 dark:border-amber-800/40 rounded-xl p-2.5">
            Tu app está desactualizada: pedile a la central la última versión para recibir avisos de viajes y que el GPS siga funcionando con la app cerrada.
          </p>
        )}
      </div>

      {/* Botón Salir de la Cuenta */}
      <button
        type="button"
        onClick={handleSalir}
        className="w-full py-3.5 px-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 font-black text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
      >
        <LogOut className="w-4 h-4" />
        <span>Salir de mi cuenta</span>
      </button>

      {/* ==================================================== */}
      {/* MODAL: CAMBIAR VEHÍCULO / UNIDAD                     */}
      {/* ==================================================== */}
      {modalVehiculo && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-md shadow-2xl border border-gray-100 dark:border-slate-800 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-primary-400 flex items-center justify-center">
                  <Car className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-gray-900 dark:text-white">Cambiar de Unidad</h3>
                  <p className="text-xs text-gray-500 dark:text-slate-400">Seleccioná tu vehículo para hoy</p>
                </div>
              </div>
              <button
                onClick={() => setModalVehiculo(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-gray-600 dark:text-slate-300">
              Si cambiaste de unidad o realizas un relevo, elegí el vehículo correspondiente. El cliente sabrá con certeza qué auto va a buscarlo.
            </p>

            <div className="flex-1 overflow-y-auto space-y-2 py-1">
              {loadingVehiculos ? (
                <div className="text-center py-8">
                  <div className="loading-spinner border-primary-500 mx-auto"></div>
                  <p className="mt-2 text-xs text-gray-400">Cargando flota de la remisería...</p>
                </div>
              ) : vehiculos.length === 0 ? (
                <div className="text-center py-8 text-gray-400 text-xs">
                  No hay vehículos activos registrados en tu remisería.
                </div>
              ) : (
                vehiculos.map((v) => {
                  const isSelected = selectedVehiculoId === v.id;
                  return (
                    <div
                      key={v.id}
                      onClick={() => setSelectedVehiculoId(v.id)}
                      className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center justify-between ${
                        isSelected
                          ? 'border-primary-500 bg-primary-50/70 dark:bg-primary-950/40 text-primary-900 dark:text-primary-100 ring-2 ring-primary-500/20'
                          : 'border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center font-mono font-bold text-xs ${
                            isSelected
                              ? 'bg-primary-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <Car className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-gray-900 dark:text-white">
                              {v.marca} {v.modelo}
                            </span>
                            <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                              {v.patente}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-500 dark:text-slate-400">
                            Color: {v.color || 'N/A'} • Año: {v.anio || 'N/A'}
                          </p>
                        </div>
                      </div>

                      {isSelected && (
                        <div className="w-6 h-6 rounded-full bg-primary-600 text-white flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex gap-2 pt-2 border-t border-gray-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setModalVehiculo(false)}
                className="flex-1 py-3 text-xs font-semibold text-gray-600 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleGuardarVehiculo}
                disabled={guardandoVehiculo}
                className="flex-2 py-3 px-4 bg-primary-600 hover:bg-primary-700 text-white font-bold text-xs rounded-xl shadow-md shadow-primary-600/20 disabled:opacity-50 transition-all flex items-center justify-center gap-1.5"
              >
                {guardandoVehiculo ? 'Guardando...' : 'Confirmar Unidad'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* MODAL: SUBIR / ACTUALIZAR FOTO DE PERFIL             */}
      {/* ==================================================== */}
      {modalFoto && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-md shadow-2xl border border-gray-100 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-primary-400 flex items-center justify-center">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-gray-900 dark:text-white">Foto de Perfil</h3>
                  <p className="text-xs text-gray-500 dark:text-slate-400">Para que tus pasajeros te reconozcan</p>
                </div>
              </div>
              <button
                onClick={() => setModalFoto(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Vista Previa de la Foto */}
            <div className="flex flex-col items-center justify-center py-2">
              {fotoPreview || fotoUrlInput ? (
                <div className="relative">
                  <img
                    src={fotoPreview || fotoUrlInput}
                    alt="Preview"
                    className="w-24 h-24 rounded-3xl object-cover border-4 border-primary-500 shadow-md"
                  />
                  <button
                    onClick={() => {
                      setFotoPreview('');
                      setFotoUrlInput('');
                    }}
                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 shadow hover:bg-red-600"
                    title="Eliminar selección"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="w-24 h-24 rounded-3xl bg-slate-100 dark:bg-slate-800 border-2 border-dashed border-gray-300 dark:border-slate-700 flex flex-col items-center justify-center text-gray-400">
                  <Camera className="w-8 h-8 mb-1" />
                  <span className="text-[10px]">Sin foto</span>
                </div>
              )}
            </div>

            {/* Botón para seleccionar archivo */}
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-200 font-bold text-xs rounded-xl flex items-center justify-center gap-2 transition-colors border border-gray-200 dark:border-slate-700"
              >
                <Upload className="w-4 h-4 text-primary-500" />
                Subir foto desde este dispositivo
              </button>

              <div className="relative flex items-center justify-center">
                <span className="border-t border-gray-200 dark:border-slate-800 w-full"></span>
                <span className="bg-white dark:bg-slate-900 px-2 text-[11px] text-gray-400 uppercase tracking-wider absolute">
                  O por enlace
                </span>
              </div>

              <div>
                <label className="text-xs text-gray-500 dark:text-slate-400 block mb-1">
                  Enlace directo a imagen (URL):
                </label>
                <input
                  type="url"
                  placeholder="https://ejemplo.com/mifoto.jpg"
                  value={fotoUrlInput}
                  onChange={(e) => setFotoUrlInput(e.target.value)}
                  className="w-full px-3 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2 border-t border-gray-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setModalFoto(false)}
                className="flex-1 py-3 text-xs font-semibold text-gray-600 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleGuardarFoto}
                disabled={guardandoFoto || (!fotoPreview && !fotoUrlInput.trim())}
                className="flex-2 py-3 px-4 bg-primary-600 hover:bg-primary-700 text-white font-bold text-xs rounded-xl shadow-md shadow-primary-600/20 disabled:opacity-50 transition-all flex items-center justify-center gap-1.5"
              >
                {guardandoFoto ? 'Guardando...' : 'Guardar Foto de Perfil'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* MODAL: CARGAR / ACTUALIZAR DOCUMENTACIÓN             */}
      {/* ==================================================== */}
      {modalDocumentacion && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-md shadow-2xl border border-gray-100 dark:border-slate-800 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-primary-400 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-gray-900 dark:text-white">Actualizar Documentación</h3>
                  <p className="text-xs text-gray-500 dark:text-slate-400">Registrá tus nuevos vencimientos</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalDocumentacion(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGuardarDocumentacion} className="space-y-4">
              {!user?.chofer?.vehiculoId && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/40 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Actualmente no tenés un vehículo asignado. Podés actualizar tu carnet de conducir; los datos del móvil se habilitarán al asignarte una unidad.</span>
                </div>
              )}

              <div className="space-y-3">
                {/* Licencia de Conducir */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-lg">🪪</span>
                    <label className="text-xs font-bold text-gray-800 dark:text-slate-200">
                      Licencia de Conducir (Carnet)
                    </label>
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-slate-400">
                    Documento personal del chofer.
                  </p>
                  <input
                    type="date"
                    value={docForm.vtoLicencia}
                    onChange={(e) => setDocForm({ ...docForm, vtoLicencia: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                {/* Seguro Automotor */}
                <div className={`p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 space-y-1.5 ${!user?.chofer?.vehiculoId ? 'opacity-60' : ''}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-lg">🛡️</span>
                    <label className="text-xs font-bold text-gray-800 dark:text-slate-200">
                      Póliza de Seguro Automotor
                    </label>
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-slate-400">
                    {user?.chofer?.vehiculo ? `Asociado al móvil ${user.chofer.vehiculo.patente}` : 'Requiere vehículo asignado'}
                  </p>
                  <input
                    type="date"
                    disabled={!user?.chofer?.vehiculoId}
                    value={docForm.vtoSeguro}
                    onChange={(e) => setDocForm({ ...docForm, vtoSeguro: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:opacity-50"
                  />
                </div>

                {/* VTV / RTO */}
                <div className={`p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 space-y-1.5 ${!user?.chofer?.vehiculoId ? 'opacity-60' : ''}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-lg">📋</span>
                    <label className="text-xs font-bold text-gray-800 dark:text-slate-200">
                      VTV / RTO (Revisión Técnica)
                    </label>
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-slate-400">
                    {user?.chofer?.vehiculo ? `Asociado al móvil ${user.chofer.vehiculo.patente}` : 'Requiere vehículo asignado'}
                  </p>
                  <input
                    type="date"
                    disabled={!user?.chofer?.vehiculoId}
                    value={docForm.vtoVtv}
                    onChange={(e) => setDocForm({ ...docForm, vtoVtv: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:opacity-50"
                  />
                </div>

                {/* Matafuego */}
                <div className={`p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 space-y-1.5 ${!user?.chofer?.vehiculoId ? 'opacity-60' : ''}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-lg">🧯</span>
                    <label className="text-xs font-bold text-gray-800 dark:text-slate-200">
                      Carga de Matafuego
                    </label>
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-slate-400">
                    {user?.chofer?.vehiculo ? `Asociado al móvil ${user.chofer.vehiculo.patente}` : 'Requiere vehículo asignado'}
                  </p>
                  <input
                    type="date"
                    disabled={!user?.chofer?.vehiculoId}
                    value={docForm.vtoMatafuego}
                    onChange={(e) => setDocForm({ ...docForm, vtoMatafuego: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2 border-t border-gray-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalDocumentacion(false)}
                  className="flex-1 py-3 text-xs font-semibold text-gray-600 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoDoc}
                  className="flex-2 py-3 px-4 bg-primary-600 hover:bg-primary-700 text-white font-bold text-xs rounded-xl shadow-md shadow-primary-600/20 disabled:opacity-50 transition-all flex items-center justify-center gap-1.5"
                >
                  {guardandoDoc ? 'Guardando...' : 'Guardar Vencimientos'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
