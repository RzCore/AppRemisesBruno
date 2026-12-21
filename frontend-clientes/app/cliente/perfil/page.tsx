'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useAppTracking } from '@/hooks/useAppTracking';
import { useForm } from 'react-hook-form';
import { toast } from 'react-hot-toast';
import ThemeToggle from '@/components/ThemeToggle';
import { clienteService, clienteAuthService, coordinadorDashboardService } from '@/lib/api';
import { tieneAlturaDireccion } from '@/lib/ubicacion';
import { DireccionFrecuente } from '@/types';
import {
  User,
  Mail,
  Phone,
  MapPin,
  Calendar,
  Edit,
  Save,
  X,
  ArrowLeft,
  Moon,
  Camera,
  Plus,
  Trash2,
  Home,
  Briefcase,
  Dumbbell,
  Heart,
  GraduationCap,
  Upload,
  Bookmark,
  Check,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  Loader2,
  FileText,
  UserX,
  AlertTriangle,
  ChevronRight,
  LogOut,
  MessageSquare,
  Fingerprint,
  ScanFace,
  Settings,
  Smartphone,
  Volume2,
  BellRing,
  Wifi,
  RefreshCw,
  Info,
  PhoneCall,
} from 'lucide-react';
import {
  esDispositivoApple,
  estadoBiometriaNativa,
  activarBiometriaNativa,
  quitarBiometriaNativa,
} from '@/lib/biometria';
import LogoBruno from '@/components/LogoBruno';
import { triggerEmergencyPhoneFallback } from '@/components/EmergencyPhoneFallback';
import { obtenerVersionApp, type InfoVersionApp } from '@/lib/versionApp';
import { getVozClienteHabilitada, setVozClienteHabilitada, hablarTextoCliente } from '@/lib/clienteVoz';
import {
  verificarSaludDispositivoCliente,
  solicitarPermisoGpsCliente,
  solicitarPermisoNotificacionesCliente,
  abrirAjustesAppCliente,
  type SaludDispositivoCliente,
} from '@/lib/clientePermisos';
import ReportarProblema from '@/components/ReportarProblema';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

interface ProfileFormData {
  nombre: string;
  apellido: string;
  email: string;
  telefono: string;
  direccion: string;
  fechaNacimiento: string;
  genero: string;
}

const esEmailAutogenerado = (email?: string | null): boolean => {
  if (!email) return true;
  const e = email.toLowerCase().trim();
  return (
    /^cliente_\d+.*@remisesbruno\.com\.ar$/.test(e) ||
    e.endsWith('@cliente.brunoremises.com.ar') ||
    e.endsWith('@bruno.local') ||
    e.endsWith('@appremises.com')
  );
};

const esFechaAutogenerada = (fechaIso?: string | null): boolean => {
  if (!fechaIso) return true;
  const d = new Date(fechaIso);
  if (isNaN(d.getTime())) return true;
  return (
    d.getUTCFullYear() === 1990 &&
    d.getUTCMonth() === 0 &&
    d.getUTCDate() === 1 &&
    d.getUTCHours() === 0
  );
};

const formatDateInputUTC = (fechaIso?: string | null): string => {
  if (!fechaIso) return '';
  const d = new Date(fechaIso);
  if (isNaN(d.getTime())) return '';
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatDisplayDateUTC = (fechaIso?: string | null): string => {
  if (!fechaIso) return 'Sin especificar';
  if (esFechaAutogenerada(fechaIso)) return 'Sin configurar (tocá Editar Datos)';
  const d = new Date(fechaIso);
  if (isNaN(d.getTime())) return 'Sin especificar';
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${day}/${m}/${y}`;
};

const PRESET_ALIASES = [
  { label: 'Casa', icon: 'home' },
  { label: 'Trabajo', icon: 'briefcase' },
  { label: 'Gimnasio', icon: 'dumbbell' },
  { label: 'Estudio / Facultad', icon: 'graduation' },
  { label: 'Pareja / Familia', icon: 'heart' },
  { label: 'Otro', icon: 'map-pin' },
];

const SOLO_LETRAS_REGEX = /^[a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]+$/;
const soloLetras = (val: string) =>
  val.replace(/[^a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]/g, '');
const soloNumeros = (val: string) => val.replace(/\D/g, '');

export default function ClientePerfilPage() {
  const { user, updateUser, logout } = useAuth();
  const router = useRouter();
  useAppTracking('CLIENTE_PROFILE_ACCESS');

  // Vista principal del perfil vs sub-vistas
  const [vista, setVista] = useState<'perfil' | 'configuracion' | 'sobre'>('perfil');

  // Baja de la cuenta
  const [modalBaja, setModalBaja] = useState(false);
  const [pinBaja, setPinBaja] = useState('');
  const [motivoBaja, setMotivoBaja] = useState('');
  const [confirmaBaja, setConfirmaBaja] = useState(false);
  const [dandoDeBaja, setDandoDeBaja] = useState(false);

  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Modal Foto de Perfil
  const [modalFoto, setModalFoto] = useState(false);
  const [fotoPreview, setFotoPreview] = useState<string>('');
  const [fotoUrlInput, setFotoUrlInput] = useState<string>('');
  const [guardandoFoto, setGuardandoFoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Configuración de PIN de ingreso de 4 dígitos
  const [tienePinPersonalizado, setTienePinPersonalizado] = useState<boolean | null>(null);
  const [nuevoPin, setNuevoPin] = useState('');
  const [confirmarPin, setConfirmarPin] = useState('');
  const [pinActual, setPinActual] = useState('');
  // PIN actual para confirmar un cambio de correo
  const [pinCambioEmail, setPinCambioEmail] = useState('');
  const [mostrarPin, setMostrarPin] = useState(false);
  const [guardandoPin, setGuardandoPin] = useState(false);
  const [versionApp, setVersionApp] = useState<InfoVersionApp | null>(null);
  const [vozLlegada, setVozLlegada] = useState(true);
  const [saludDispositivo, setSaludDispositivo] = useState<SaludDispositivoCliente | null>(null);
  const [revisandoSalud, setRevisandoSalud] = useState(false);
  const [activandoNotif, setActivandoNotif] = useState(false);
  const [activandoGps, setActivandoGps] = useState(false);

  const refrescarSaludDispositivo = async () => {
    setRevisandoSalud(true);
    try {
      const s = await verificarSaludDispositivoCliente();
      setSaludDispositivo(s);
    } finally {
      setRevisandoSalud(false);
    }
  };

  useEffect(() => {
    let activo = true;
    setVozLlegada(getVozClienteHabilitada());
    refrescarSaludDispositivo();
    obtenerVersionApp()
      .then((info) => {
        if (activo) setVersionApp(info);
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, []);

  // Huella / Face ID / biometría WebAuthn o nativa (Android)
  const [soportaHuella, setSoportaHuella] = useState(false);
  const [soportaBiometriaNativa, setSoportaBiometriaNativa] = useState(false);
  const [biometriaNativaActiva, setBiometriaNativaActiva] = useState(false);
  const [modalPinHuella, setModalPinHuella] = useState(false);
  const [pinParaHuella, setPinParaHuella] = useState('');
  const [esApple, setEsApple] = useState(false);
  const [credencialesHuella, setCredencialesHuella] = useState<Array<{ id: string; nombreDispositivo?: string; createdAt: string }>>([]);
  const [cargandoHuella, setCargandoHuella] = useState(false);

  // Preferencia de sexo de chofer
  const [preferenciaSexoChofer, setPreferenciaSexoChofer] = useState<'INDISTINTO' | 'FEMENINO' | 'MASCULINO'>('INDISTINTO');
  const [guardandoPreferenciaSexo, setGuardandoPreferenciaSexo] = useState(false);

  // Direcciones Frecuentes
  const [direcciones, setDirecciones] = useState<DireccionFrecuente[]>([]);
  const [modalDireccion, setModalDireccion] = useState(false);
  const [direccionEditando, setDireccionEditando] = useState<DireccionFrecuente | null>(null);
  const [aliasForm, setAliasForm] = useState('Casa');
  const [iconoForm, setIconoForm] = useState('home');
  const [direccionForm, setDireccionForm] = useState('');
  const [pisoDeptoForm, setPisoDeptoForm] = useState('');
  const [referenciaForm, setReferenciaForm] = useState('');
  const [guardandoDireccion, setGuardandoDireccion] = useState(false);
  const [sugerenciasDireccion, setSugerenciasDireccion] = useState<any[]>([]);
  const [buscandoDireccionModal, setBuscandoDireccionModal] = useState(false);
  const [isDireccionModalSelected, setIsDireccionModalSelected] = useState(false);
  const [reportandoProblema, setReportandoProblema] = useState(false);
  const [coordsDireccionModal, setCoordsDireccionModal] = useState<{ texto: string; lat: number; lon: number } | null>(null);

  // Autocompletado para Dirección Principal en Información Personal
  const [sugerenciasDomicilio, setSugerenciasDomicilio] = useState<any[]>([]);
  const [buscandoDomicilio, setBuscandoDomicilio] = useState(false);
  const [isDomicilioSelected, setIsDomicilioSelected] = useState(true);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<ProfileFormData>();

  const direccionPrincipalWatch = watch('direccion');
  const emailWatch = watch('email');
  const emailRealActual =
    user?.cliente && !esEmailAutogenerado(user.cliente.email) ? user.cliente.email.trim().toLowerCase() : '';
  const cambiaEmail =
    isEditing && !!emailRealActual && !!emailWatch && emailWatch.trim().toLowerCase() !== emailRealActual;

  useEffect(() => {
    if (user?.cliente) {
      reset({
        nombre: user.cliente.nombre,
        apellido: user.cliente.apellido,
        email: esEmailAutogenerado(user.cliente.email) ? '' : user.cliente.email,
        telefono: user.cliente.telefono,
        direccion: user.cliente.direccion,
        fechaNacimiento: esFechaAutogenerada(user.cliente.fechaNacimiento)
          ? ''
          : formatDateInputUTC(user.cliente.fechaNacimiento),
        genero: user.cliente.genero || '',
      });
      setIsDomicilioSelected(true);
      setSugerenciasDomicilio([]);
      setPreferenciaSexoChofer(
        (user.cliente.preferenciaSexoChofer as 'INDISTINTO' | 'FEMENINO' | 'MASCULINO') || 'INDISTINTO'
      );

      // Parsear direcciones frecuentes si existen
      if (user.cliente.direccionesFrecuentes) {
        try {
          if (Array.isArray(user.cliente.direccionesFrecuentes)) {
            setDirecciones(user.cliente.direccionesFrecuentes);
          } else if (typeof user.cliente.direccionesFrecuentes === 'string') {
            const parsed = JSON.parse(user.cliente.direccionesFrecuentes);
            if (Array.isArray(parsed)) {
              setDirecciones(parsed);
            }
          }
        } catch {
          setDirecciones([]);
        }
      }

      // Consultar si ya tiene un PIN propio configurado
      clienteService.getPinEstado().then((res) => {
        if (res.success && res.data !== undefined) {
          setTienePinPersonalizado(res.data.tienePinPersonalizado);
        }
      }).catch(() => {});

      setEsApple(esDispositivoApple());
      import('@simplewebauthn/browser')
        .then((m) => {
          if (m.browserSupportsWebAuthn()) {
            setSoportaHuella(true);
            clienteAuthService.webauthnEstado().then((res) => {
              if (res.success && res.data?.credenciales) {
                setCredencialesHuella(res.data.credenciales);
              }
            });
          }
        })
        .catch(() => setSoportaHuella(false));

      if (user.cliente?.dni) {
        estadoBiometriaNativa(user.cliente.dni)
          .then((est) => {
            setSoportaBiometriaNativa(est.disponible);
            setBiometriaNativaActiva(est.activa);
          })
          .catch(() => {
            setSoportaBiometriaNativa(false);
            setBiometriaNativaActiva(false);
          });
      }
    }
  }, [user, reset]);

  // Autocompletado de dirección al agregar o editar dirección frecuente
  useEffect(() => {
    if (!modalDireccion || isDireccionModalSelected || !direccionForm || direccionForm.trim().length < 3) {
      setSugerenciasDireccion([]);
      setBuscandoDireccionModal(false);
      return;
    }
    setBuscandoDireccionModal(true);
    const timer = setTimeout(async () => {
      try {
        const res = await clienteService.buscarSugerencias(direccionForm.trim(), 'perfil');
        if (res.success && Array.isArray(res.data)) {
          setSugerenciasDireccion(res.data.slice(0, 5));
        } else {
          setSugerenciasDireccion([]);
        }
      } catch (e) {
        console.error('Error buscando dirección:', e);
        setSugerenciasDireccion([]);
      } finally {
        setBuscandoDireccionModal(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [direccionForm, isDireccionModalSelected, modalDireccion]);

  // Autocompletado de Dirección Principal (Domicilio) cuando está editando el perfil
  useEffect(() => {
    if (
      !isEditing ||
      isDomicilioSelected ||
      !direccionPrincipalWatch ||
      direccionPrincipalWatch.trim().length < 3
    ) {
      setSugerenciasDomicilio([]);
      setBuscandoDomicilio(false);
      return;
    }
    setBuscandoDomicilio(true);
    const timer = setTimeout(async () => {
      try {
        const res = await clienteService.geocode(direccionPrincipalWatch.trim());
        if (res.success && Array.isArray(res.data)) {
          setSugerenciasDomicilio(res.data.slice(0, 5));
        } else {
          setSugerenciasDomicilio([]);
        }
      } catch {
        setSugerenciasDomicilio([]);
      } finally {
        setBuscandoDomicilio(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [direccionPrincipalWatch, isDomicilioSelected, isEditing]);

  const onSubmit = async (data: ProfileFormData) => {
    const cleanEmail = (data.email || '').trim().toLowerCase();
    const cleanFechaNac = (data.fechaNacimiento || '').trim();

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast.error('Ingresá un correo electrónico válido');
      return;
    }

    const cleanNombre = soloLetras(data.nombre).trim();
    const cleanApellido = soloLetras(data.apellido).trim();
    const cleanTelefono = soloNumeros(data.telefono).slice(0, 15);
    const cleanDireccion = data.direccion.trim();

    if (cleanNombre.length < 2 || !SOLO_LETRAS_REGEX.test(cleanNombre)) {
      toast.error('El nombre solo puede contener letras');
      return;
    }
    if (cleanApellido.length < 2 || !SOLO_LETRAS_REGEX.test(cleanApellido)) {
      toast.error('El apellido solo puede contener letras');
      return;
    }
    if (cleanTelefono.length < 8) {
      toast.error('Ingresá un teléfono válido (al menos 8 dígitos numéricos)');
      return;
    }
    if (!tieneAlturaDireccion(cleanDireccion)) {
      toast.error('La dirección debe incluir la altura (calle y número)');
      return;
    }

    const payload: any = {
      nombre: cleanNombre,
      apellido: cleanApellido,
      telefono: cleanTelefono,
      direccion: cleanDireccion,
      genero: data.genero,
    };

    if (cleanEmail) {
      payload.email = cleanEmail;
    }
    if (cambiaEmail) {
      if (pinCambioEmail.length < 4) {
        toast.error('Para cambiar el correo ingresá tu PIN actual');
        return;
      }
      payload.pinActual = pinCambioEmail;
    }
    if (cleanFechaNac) {
      payload.fechaNacimiento = cleanFechaNac;
    }

    setIsLoading(true);

    try {
      const res = await clienteService.updateProfile(payload);

      if (res.success && res.data) {
        toast.success('Perfil actualizado exitosamente');
        setIsEditing(false);
        setPinCambioEmail('');
        setIsDomicilioSelected(true);
        setSugerenciasDomicilio([]);
        if (user && user.cliente) {
          updateUser({
            ...user,
            email: res.data.email || user.email,
            cliente: {
              ...user.cliente,
              ...res.data,
            },
          });
        }
      } else {
        toast.error(res.message || 'Error al actualizar el perfil');
      }
    } catch (error) {
      console.error('Error actualizando perfil:', error);
      toast.error('Error de conexión');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancel = () => {
    setPinCambioEmail('');
    reset();
    setSugerenciasDomicilio([]);
    setIsDomicilioSelected(true);
    setIsEditing(false);
  };

  const handleCambiarPreferenciaSexo = async (nuevaPref: 'INDISTINTO' | 'FEMENINO' | 'MASCULINO') => {
    if (guardandoPreferenciaSexo || nuevaPref === preferenciaSexoChofer) return;
    const anterior = preferenciaSexoChofer;
    setPreferenciaSexoChofer(nuevaPref);
    setGuardandoPreferenciaSexo(true);
    try {
      const res = await clienteService.updateProfile({ preferenciaSexoChofer: nuevaPref } as any);
      if (res.success && res.data) {
        toast.success(
          nuevaPref === 'FEMENINO'
            ? 'Preferencia guardada: Chofer mujer'
            : nuevaPref === 'MASCULINO'
            ? 'Preferencia guardada: Chofer hombre'
            : 'Preferencia guardada: Indistinto'
        );
        if (user && user.cliente) {
          updateUser({
            ...user,
            cliente: {
              ...user.cliente,
              ...res.data,
              preferenciaSexoChofer: nuevaPref,
            },
          });
        }
      } else {
        setPreferenciaSexoChofer(anterior);
        toast.error(res.message || 'No se pudo guardar tu preferencia');
      }
    } catch {
      setPreferenciaSexoChofer(anterior);
      toast.error('Error de conexión al guardar preferencia');
    } finally {
      setGuardandoPreferenciaSexo(false);
    }
  };

  const handleGuardarPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanP = soloNumeros(nuevoPin);
    const cleanC = soloNumeros(confirmarPin);

    if (cleanP.length < 4 || cleanP.length > 6) {
      toast.error('El PIN debe tener entre 4 y 6 números');
      return;
    }
    if (cleanP === '123456') {
      toast.error('Elegí un PIN distinto de 123456');
      return;
    }
    if (tienePinPersonalizado && pinActual.length < 4) {
      toast.error('Ingresá tu PIN actual');
      return;
    }
    if (cleanP !== cleanC) {
      toast.error('Los PIN ingresados no coinciden');
      return;
    }

    setGuardandoPin(true);
    try {
      const res = await clienteService.updatePin(cleanP, cleanC, pinActual || undefined);
      if (res.success) {
        toast.success(res.message || '¡Tu PIN de ingreso fue guardado exitosamente!');
        setTienePinPersonalizado(true);
        setNuevoPin('');
        setConfirmarPin('');
        setPinActual('');
        setMostrarPin(false);
        if (biometriaNativaActiva && user?.cliente?.dni) {
          await quitarBiometriaNativa(user.cliente.dni);
          setBiometriaNativaActiva(false);
        }
      } else {
        toast.error(res.message || 'Error al guardar tu PIN');
      }
    } catch {
      toast.error('Error de conexión al guardar el PIN');
    } finally {
      setGuardandoPin(false);
    }
  };

  const handleActivarHuella = async () => {
    if (soportaBiometriaNativa) {
      if (tienePinPersonalizado === false) {
        toast.error('Primero configurá tu PIN de ingreso arriba para poder activar la huella.');
        return;
      }
      setPinParaHuella('');
      setModalPinHuella(true);
      return;
    }

    setCargandoHuella(true);
    const nombreBiometria = esApple ? 'Face ID' : 'huella';
    try {
      const optRes = await clienteAuthService.webauthnRegistroOpciones();
      if (!optRes.success || !optRes.data) {
        toast.error(optRes.message || `No se pudo iniciar la configuración de ${nombreBiometria}`);
        return;
      }
      const { startRegistration } = await import('@simplewebauthn/browser');
      const attResp = await startRegistration({ optionsJSON: optRes.data });
      const nombreDispositivo =
        typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
          ? 'Celular Android'
          : esDispositivoApple()
          ? 'iPhone / iPad'
          : 'Este dispositivo';
      const verRes = await clienteAuthService.webauthnRegistroVerificar(attResp, nombreDispositivo);
      if (verRes.success) {
        toast.success(esApple ? '¡Ingreso con Face ID activado!' : '¡Ingreso con huella activado!');
        const estado = await clienteAuthService.webauthnEstado();
        if (estado.success && estado.data?.credenciales) {
          setCredencialesHuella(estado.data.credenciales);
        }
      } else {
        toast.error(verRes.message || `No se pudo activar ${nombreBiometria}`);
      }
    } catch (err: any) {
      if (err?.name === 'NotAllowedError') {
        // Usuario canceló o cerró el diálogo
      } else if (err?.name === 'InvalidStateError') {
        toast.error(`Este dispositivo ya tiene ${esApple ? 'Face ID activado' : 'la huella activada'}.`);
      } else if (err?.name === 'NotSupportedError') {
        toast.error(`Este navegador o dispositivo no soporta ${nombreBiometria}.`);
      } else if (err?.name === 'SecurityError') {
        toast.error(`${esApple ? 'Face ID' : 'La huella'} requiere HTTPS y un dominio válido.`);
      } else {
        toast.error(`No se pudo registrar ${nombreBiometria} (${err?.name || 'Error'}: ${err?.message || 'reintentá'})`);
      }
    } finally {
      setCargandoHuella(false);
    }
  };

  const handleConfirmarHuellaNativa = async (e: React.FormEvent) => {
    e.preventDefault();
    const dniCliente = user?.cliente?.dni;
    const cleanPin = soloNumeros(pinParaHuella);
    if (!dniCliente || cleanPin.length < 4) {
      toast.error('Ingresá tu PIN actual (4 a 6 números)');
      return;
    }
    setCargandoHuella(true);
    try {
      const loginRes = await clienteAuthService.loginCliente(dniCliente, cleanPin);
      if (!loginRes.success) {
        toast.error('El PIN ingresado no es correcto');
        return;
      }
      const ok = await activarBiometriaNativa(dniCliente, cleanPin);
      if (ok) {
        setBiometriaNativaActiva(true);
        setModalPinHuella(false);
        setPinParaHuella('');
        toast.success('¡Ingreso con huella activado en este celular!');
      } else {
        toast.error('No se pudo activar la huella');
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (!/cancel/i.test(msg)) {
        toast.error(msg || 'No se pudo activar la huella');
      }
    } finally {
      setCargandoHuella(false);
    }
  };

  const handleQuitarHuellaNativa = async () => {
    if (!user?.cliente?.dni) return;
    setCargandoHuella(true);
    try {
      await quitarBiometriaNativa(user.cliente.dni);
      setBiometriaNativaActiva(false);
      toast.success('Huella desactivada en este celular');
    } finally {
      setCargandoHuella(false);
    }
  };

  const handleQuitarHuella = async (id: string) => {
    setCargandoHuella(true);
    try {
      const res = await clienteAuthService.webauthnEliminar(id);
      if (res.success) {
        setCredencialesHuella((prev) => prev.filter((c) => c.id !== id));
        toast.success(esApple ? 'Face ID desactivado en ese dispositivo' : 'Huella desactivada en ese dispositivo');
      } else {
        toast.error(res.message || 'No se pudo desactivar');
      }
    } finally {
      setCargandoHuella(false);
    }
  };

  const cerrarModalBaja = () => {
    if (dandoDeBaja) return;
    setModalBaja(false);
    setPinBaja('');
    setMotivoBaja('');
    setConfirmaBaja(false);
  };

  const handleDarDeBaja = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinBaja.length < 4) return void toast.error('Ingresá tu PIN');
    if (!confirmaBaja) return void toast.error('Confirmá que entendés que la baja no se puede deshacer');
    setDandoDeBaja(true);
    try {
      const res = await clienteService.darDeBajaCuenta(pinBaja, motivoBaja.trim() || undefined);
      if (!res.success) {
        toast.error(res.message || 'No pudimos dar de baja la cuenta', { duration: 6000 });
        if (res.data?.code === 'PIN_INCORRECTO') setPinBaja('');
        return;
      }
      toast.success('Tu cuenta fue dada de baja. ¡Gracias por viajar con nosotros!', { duration: 6000 });
      logout();
      router.replace('/cliente/login');
    } finally {
      setDandoDeBaja(false);
    }
  };

  // Manejo de archivo de imagen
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
      toast.error('Elegí una foto o pegá un enlace.');
      return;
    }

    try {
      setGuardandoFoto(true);
      const res = await clienteService.updateProfile({ fotoUrl: finalFoto });

      if (res.success) {
        if (user && user.cliente) {
          updateUser({
            ...user,
            cliente: {
              ...user.cliente,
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

  const handleEliminarFoto = async () => {
    try {
      setGuardandoFoto(true);
      const res = await clienteService.updateProfile({ fotoUrl: null });

      if (res.success) {
        if (user && user.cliente) {
          updateUser({
            ...user,
            cliente: {
              ...user.cliente,
              fotoUrl: null,
            },
          });
        }
        setFotoPreview('');
        setFotoUrlInput('');
        setModalFoto(false);
        toast.success('Foto de perfil eliminada');
      } else {
        toast.error(res.message || 'Error al eliminar la foto');
      }
    } catch (err) {
      console.error('Error al eliminar foto:', err);
      toast.error('Error al eliminar foto');
    } finally {
      setGuardandoFoto(false);
    }
  };

  // Guardar Direcciones Frecuentes
  const abrirModalNuevaDireccion = (aliasInicial = 'Casa', iconoInicial = 'home') => {
    setDireccionEditando(null);
    setAliasForm(aliasInicial);
    setIconoForm(iconoInicial);
    setDireccionForm('');
    setPisoDeptoForm('');
    setReferenciaForm('');
    setSugerenciasDireccion([]);
    setIsDireccionModalSelected(false);
    setModalDireccion(true);
  };

  const abrirModalEditarDireccion = (dir: DireccionFrecuente) => {
    setDireccionEditando(dir);
    setAliasForm(dir.alias);
    setIconoForm(dir.icono || 'map-pin');
    setDireccionForm(dir.direccion);
    setPisoDeptoForm(dir.pisoDepto || '');
    setReferenciaForm(dir.referencia || '');
    setSugerenciasDireccion([]);
    setIsDireccionModalSelected(true);
    setModalDireccion(true);
  };

  const handleGuardarDireccionFrecuente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!direccionForm.trim()) {
      toast.error('La dirección es obligatoria');
      return;
    }
    const coordsElegidas =
      coordsDireccionModal && coordsDireccionModal.texto === direccionForm
        ? { latitud: coordsDireccionModal.lat, longitud: coordsDireccionModal.lon }
        : null;
    if (
      !tieneAlturaDireccion(
        direccionForm,
        coordsElegidas ? { lat: coordsElegidas.latitud, lon: coordsElegidas.longitud } : null
      )
    ) {
      toast.error('La dirección debe incluir la altura (calle y número)');
      return;
    }
    if (!aliasForm.trim()) {
      toast.error('El nombre/alias es obligatorio');
      return;
    }

    setGuardandoDireccion(true);
    try {
      let updatedList: DireccionFrecuente[] = [];

      if (direccionEditando) {
        // Editar existente: si cambió la dirección, las coordenadas viejas ya no sirven
        const cambioDireccion = direccionEditando.direccion.trim() !== direccionForm.trim();
        updatedList = direcciones.map((d) =>
          d.id === direccionEditando.id
            ? {
                ...d,
                ...(cambioDireccion ? { latitud: coordsElegidas?.latitud, longitud: coordsElegidas?.longitud } : {}),
                alias: aliasForm.trim(),
                icono: iconoForm,
                direccion: direccionForm.trim(),
                pisoDepto: pisoDeptoForm.trim() || undefined,
                referencia: referenciaForm.trim() || undefined,
              }
            : d
        );
      } else {
        // Crear nueva
        const nuevaDir: DireccionFrecuente = {
          id: Date.now().toString(),
          ...(coordsElegidas || {}),
          alias: aliasForm.trim(),
          icono: iconoForm,
          direccion: direccionForm.trim(),
          pisoDepto: pisoDeptoForm.trim() || undefined,
          referencia: referenciaForm.trim() || undefined,
        };
        updatedList = [...direcciones, nuevaDir];
      }

      const res = await clienteService.updateProfile({
        direccionesFrecuentes: updatedList,
      });

      if (res.success) {
        setDirecciones(updatedList);
        if (user && user.cliente) {
          updateUser({
            ...user,
            cliente: {
              ...user.cliente,
              direccionesFrecuentes: updatedList,
            },
          });
        }
        setModalDireccion(false);
        toast.success(
          direccionEditando
            ? 'Dirección actualizada con éxito'
            : '¡Dirección frecuente guardada con éxito!'
        );
      } else {
        toast.error(res.message || 'Error al guardar la dirección');
      }
    } catch (err) {
      console.error('Error guardando dirección frecuente:', err);
      toast.error('Error al guardar la dirección');
    } finally {
      setGuardandoDireccion(false);
    }
  };

  const handleEliminarDireccion = async (id: string) => {
    const updatedList = direcciones.filter((d) => d.id !== id);

    try {
      const res = await clienteService.updateProfile({
        direccionesFrecuentes: updatedList,
      });

      if (res.success) {
        setDirecciones(updatedList);
        if (user && user.cliente) {
          updateUser({
            ...user,
            cliente: {
              ...user.cliente,
              direccionesFrecuentes: updatedList,
            },
          });
        }
        toast.success('Dirección eliminada');
      } else {
        toast.error('Error al eliminar la dirección');
      }
    } catch (e) {
      toast.error('Error de conexión');
    }
  };

  const renderIcono = (icono?: string) => {
    switch (icono) {
      case 'home':
        return <Home className="w-5 h-5 text-emerald-500" />;
      case 'briefcase':
        return <Briefcase className="w-5 h-5 text-blue-500" />;
      case 'dumbbell':
        return <Dumbbell className="w-5 h-5 text-purple-500" />;
      case 'heart':
        return <Heart className="w-5 h-5 text-rose-500" />;
      case 'graduation':
        return <GraduationCap className="w-5 h-5 text-amber-500" />;
      default:
        return <MapPin className="w-5 h-5 text-primary-500" />;
    }
  };

  const getGeneroText = (genero?: string) => {
    switch (genero) {
      case 'M':
        return 'Masculino';
      case 'F':
        return 'Femenino';
      case 'O':
        return 'Otro';
      default:
        return 'No especificado';
    }
  };

  if (!user?.cliente) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-600 dark:text-slate-400">Cargando perfil...</p>
        </div>
      </div>
    );
  }

  const fotoActual = user.cliente.fotoUrl;

  useEffect(() => {
    const onPopState = () => {
      setVista('perfil');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const abrirSubVista = (sub: 'configuracion' | 'sobre') => {
    if (typeof window !== 'undefined' && vista === 'perfil') {
      window.history.pushState({ perfilVista: sub }, '');
    }
    setVista(sub);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const abrirConfiguracion = () => abrirSubVista('configuracion');
  const abrirSobreApp = () => abrirSubVista('sobre');

  const volverAPerfil = () => {
    if (typeof window !== 'undefined' && window.history.state?.perfilVista) {
      window.history.back();
      return;
    }
    setVista('perfil');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="flex-1 bg-gray-50 dark:bg-slate-950 text-gray-900 dark:text-slate-100 transition-colors pb-8">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 shadow-2xs border-b border-gray-200 dark:border-slate-800 transition-colors sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center space-x-3">
              {vista !== 'perfil' ? (
                <button
                  type="button"
                  onClick={volverAPerfil}
                  className="p-2 text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
                  aria-label="Volver al perfil"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
              ) : (
                <Link
                  href="/cliente/app"
                  className="p-2 text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <ArrowLeft className="h-5 w-5" />
                </Link>
              )}
              <div>
                <h1 className="text-xl font-bold text-gray-900 dark:text-white">
                  {vista === 'configuracion'
                    ? 'Configuración'
                    : vista === 'sobre'
                    ? 'Sobre la app'
                    : 'Mi Perfil'}
                </h1>
                <p className="text-xs text-gray-500 dark:text-slate-400">
                  {vista === 'configuracion'
                    ? 'Preferencias de viaje, seguridad, apariencia y cuenta'
                    : vista === 'sobre'
                    ? 'Información de la aplicación, versión y contacto'
                    : 'Gestiona tu foto, direcciones y datos personales'}
                </p>
              </div>
            </div>

            {vista === 'perfil' && (
              <button
                type="button"
                onClick={abrirConfiguracion}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 text-xs font-bold transition-colors shrink-0"
              >
                <Settings className="w-4 h-4" />
                <span>Configuración</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Contenido principal */}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {vista === 'perfil' && (
          <>
        {/* TARJETA 1: FOTO DE PERFIL DEL CLIENTE */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 p-5 transition-colors">
          <div className="flex flex-col sm:flex-row items-center gap-5">
            {/* Avatar / Imagen */}
            <div className="relative group shrink-0">
              {fotoActual ? (
                <img
                  src={fotoActual}
                  alt={`${user.cliente.nombre} ${user.cliente.apellido}`}
                  className="w-24 h-24 rounded-full object-cover border-4 border-primary-500 shadow-md"
                />
              ) : (
                <div className="w-24 h-24 rounded-full bg-gradient-to-tr from-primary-600 to-primary-400 text-white flex items-center justify-center font-black text-2xl shadow-md border-4 border-white dark:border-slate-800">
                  {user.cliente.nombre?.[0]?.toUpperCase()}
                  {user.cliente.apellido?.[0]?.toUpperCase()}
                </div>
              )}
              <button
                onClick={() => {
                  setFotoPreview(fotoActual || '');
                  setFotoUrlInput('');
                  setModalFoto(true);
                }}
                className="absolute bottom-0 right-0 p-2 bg-primary-600 text-white rounded-full shadow-lg hover:bg-primary-700 transition-transform active:scale-95 border-2 border-white dark:border-slate-900"
                title="Cambiar foto de perfil"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>

            {/* Datos del Cliente y Explicación */}
            <div className="flex-1 text-center sm:text-left space-y-1.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <h2 className="text-lg font-black text-gray-900 dark:text-white">
                  {user.cliente.nombre} {user.cliente.apellido}
                </h2>
                <span className="inline-block text-xs font-bold px-2 py-0.5 rounded-full bg-primary-50 dark:bg-primary-950/60 text-primary-700 dark:text-primary-300 border border-primary-200 dark:border-primary-800/60 w-fit mx-auto sm:mx-0">
                  Pasajero Verificado
                </span>
              </div>
              <p className="text-xs text-gray-500 dark:text-slate-400 leading-relaxed">
                {fotoActual ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                    ✓ Tu foto está activa. Los choferes podrán reconocerte fácilmente cuando lleguen a buscarte.
                  </span>
                ) : (
                  <span className="text-amber-600 dark:text-amber-400 font-medium">
                    ⚠️ Aún no has cargado tu foto. Te recomendamos subir una para que el chofer sepa a quién va a buscar y agilice tu viaje.
                  </span>
                )}
              </p>
              <div>
                <button
                  onClick={() => {
                    setFotoPreview(fotoActual || '');
                    setFotoUrlInput('');
                    setModalFoto(true);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-primary-600 dark:text-primary-400 hover:underline pt-1"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {fotoActual ? 'Cambiar o actualizar foto' : 'Subir mi foto de perfil'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* TARJETA 2: DIRECCIONES FRECUENTES / FAVORITAS (3 O MÁS) */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 p-5 transition-colors space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-primary-50 dark:bg-slate-800 text-primary-600 dark:text-primary-400">
                <Bookmark className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-gray-900 dark:text-white">
                  Mis Direcciones Frecuentes
                </h2>
                <p className="text-xs text-gray-500 dark:text-slate-400">
                  Guardá tus lugares habituales (Casa, Trabajo, Gimnasio) para pedir auto con un toque
                </p>
              </div>
            </div>

            <button
              onClick={() => abrirModalNuevaDireccion('Casa', 'home')}
              className="flex items-center gap-1 px-3 py-1.5 bg-primary-50 dark:bg-primary-950 text-primary-700 dark:text-primary-300 border border-primary-200 dark:border-primary-800 rounded-xl text-xs font-bold hover:bg-primary-100 transition-colors shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Agregar</span>
            </button>
          </div>

          {/* Lista de direcciones guardadas */}
          {direcciones.length === 0 ? (
            <div className="bg-slate-50 dark:bg-slate-800/40 border border-dashed border-gray-200 dark:border-slate-700/80 rounded-2xl p-6 text-center space-y-3">
              <MapPin className="w-8 h-8 text-gray-400 mx-auto" />
              <div>
                <p className="text-sm font-bold text-gray-700 dark:text-slate-300">
                  No tenés direcciones frecuentes guardadas
                </p>
                <p className="text-xs text-gray-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                  Agregá al menos 3 direcciones donde sueles pedir el auto para ahorrar tiempo al viajar.
                </p>
              </div>
              {/* Botones de sugerencias rápidas */}
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  onClick={() => abrirModalNuevaDireccion('Casa', 'home')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-gray-700 dark:text-slate-200 hover:border-primary-500 shadow-2xs"
                >
                  <Home className="w-3.5 h-3.5 text-emerald-500" />
                  + Agregar Casa
                </button>
                <button
                  onClick={() => abrirModalNuevaDireccion('Trabajo', 'briefcase')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-gray-700 dark:text-slate-200 hover:border-primary-500 shadow-2xs"
                >
                  <Briefcase className="w-3.5 h-3.5 text-blue-500" />
                  + Agregar Trabajo
                </button>
                <button
                  onClick={() => abrirModalNuevaDireccion('Gimnasio', 'dumbbell')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-gray-700 dark:text-slate-200 hover:border-primary-500 shadow-2xs"
                >
                  <Dumbbell className="w-3.5 h-3.5 text-purple-500" />
                  + Agregar Gimnasio
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {direcciones.map((dir) => (
                <div
                  key={dir.id}
                  className="bg-slate-50/70 dark:bg-slate-800/60 border border-gray-200/80 dark:border-slate-700/60 rounded-xl p-3.5 flex items-start justify-between gap-3 hover:border-gray-300 dark:hover:border-slate-600 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-700 shrink-0 shadow-2xs">
                      {renderIcono(dir.icono)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-sm text-gray-900 dark:text-white truncate">
                          {dir.alias}
                        </p>
                      </div>
                      <p className="text-xs text-gray-700 dark:text-slate-300 font-medium truncate mt-0.5">
                        {dir.direccion}
                      </p>
                      {dir.pisoDepto && (
                        <p className="text-xs text-gray-500 dark:text-slate-400">
                          {dir.pisoDepto}
                        </p>
                      )}
                      {dir.referencia && (
                        <p className="text-xs text-gray-400 dark:text-slate-500 italic truncate">
                          Ref: {dir.referencia}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => abrirModalEditarDireccion(dir)}
                      className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 rounded-lg hover:bg-gray-200/60 dark:hover:bg-slate-700 transition-colors"
                      title="Editar dirección"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleEliminarDireccion(dir.id)}
                      className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                      title="Eliminar dirección"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* TARJETA 4: INFORMACIÓN PERSONAL */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 transition-colors">
          <div className="px-6 py-4 border-b border-gray-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-gray-900 dark:text-white">Información Personal</h2>
            {!isEditing ? (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="flex items-center space-x-1.5 px-3.5 py-2 bg-primary-600 text-white rounded-xl hover:bg-primary-700 transition-all font-semibold text-xs shadow-xs"
              >
                <Edit className="h-3.5 w-3.5" />
                <span>Editar datos</span>
              </button>
            ) : (
              <span className="text-xs font-semibold text-primary-600 dark:text-primary-400">
                Editando
              </span>
            )}
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-5">
            {/* Nombre y Apellido */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                  Nombre
                </label>
                <div className="relative">
                  <input
                    {...register('nombre', {
                      required: 'El nombre es requerido',
                      minLength: { value: 2, message: 'El nombre debe tener al menos 2 letras' },
                      pattern: { value: SOLO_LETRAS_REGEX, message: 'El nombre solo puede contener letras' },
                      onChange: (e) => {
                        const clean = soloLetras(e.target.value);
                        e.target.value = clean;
                        setValue('nombre', clean, { shouldValidate: true });
                      },
                    })}
                    type="text"
                    maxLength={50}
                    disabled={!isEditing}
                    className={`w-full pl-9 pr-3 py-2.5 border rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary-500 transition-colors ${
                      !isEditing
                        ? 'bg-gray-50 dark:bg-slate-800/60 text-gray-600 dark:text-slate-400 border-gray-200 dark:border-slate-700'
                        : 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white border-gray-300 dark:border-slate-600'
                    }`}
                  />
                  <User className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                </div>
                {errors.nombre && (
                  <p className="mt-1 text-xs text-red-600">{errors.nombre.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                  Apellido
                </label>
                <div className="relative">
                  <input
                    {...register('apellido', {
                      required: 'El apellido es requerido',
                      minLength: { value: 2, message: 'El apellido debe tener al menos 2 letras' },
                      pattern: { value: SOLO_LETRAS_REGEX, message: 'El apellido solo puede contener letras' },
                      onChange: (e) => {
                        const clean = soloLetras(e.target.value);
                        e.target.value = clean;
                        setValue('apellido', clean, { shouldValidate: true });
                      },
                    })}
                    type="text"
                    maxLength={50}
                    disabled={!isEditing}
                    className={`w-full pl-9 pr-3 py-2.5 border rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary-500 transition-colors ${
                      !isEditing
                        ? 'bg-gray-50 dark:bg-slate-800/60 text-gray-600 dark:text-slate-400 border-gray-200 dark:border-slate-700'
                        : 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white border-gray-300 dark:border-slate-600'
                    }`}
                  />
                  <User className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                </div>
                {errors.apellido && (
                  <p className="mt-1 text-xs text-red-600">{errors.apellido.message}</p>
                )}
              </div>
            </div>

            {/* Email y Teléfono */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                  Email
                </label>
                {isEditing ? (
                  <>
                    <div className="relative">
                      <input
                        {...register('email', {
                          pattern: {
                            value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                            message: 'Ingresá un correo electrónico válido',
                          },
                        })}
                        type="email"
                        placeholder="tu-correo@ejemplo.com (opcional)"
                        className="w-full pl-9 pr-3 py-2.5 border rounded-xl text-xs font-medium bg-white dark:bg-slate-800 text-gray-900 dark:text-white border-gray-300 dark:border-slate-600 focus:ring-2 focus:ring-primary-500 transition-colors"
                      />
                      <Mail className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                    </div>
                    {errors.email && (
                      <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
                    )}
                    {cambiaEmail && (
                      <div className="mt-2">
                        <label className="block text-xs font-bold text-amber-700 dark:text-amber-400 mb-1">
                          Para cambiar el correo, ingresá tu PIN actual
                        </label>
                        <input
                          type="password"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={6}
                          autoComplete="current-password"
                          value={pinCambioEmail}
                          onChange={(e) => setPinCambioEmail(soloNumeros(e.target.value).slice(0, 6))}
                          placeholder="Tu PIN"
                          className="w-full px-3 py-2.5 border rounded-xl text-sm font-bold tracking-[0.3em] placeholder:tracking-normal placeholder:font-normal bg-white dark:bg-slate-800 text-gray-900 dark:text-white border-amber-300 dark:border-amber-700 focus:ring-2 focus:ring-amber-500"
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <div className="relative">
                    <input
                      type="text"
                      value={
                        esEmailAutogenerado(user.cliente.email)
                          ? 'Sin correo registrado (tocá Editar Datos)'
                          : user.cliente.email
                      }
                      disabled
                      className="w-full pl-9 pr-3 py-2.5 border border-gray-200 dark:border-slate-700 rounded-xl bg-gray-50 dark:bg-slate-800/60 text-gray-600 dark:text-slate-400 text-xs font-medium"
                    />
                    <Mail className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                  Teléfono
                </label>
                <div className="relative">
                  <input
                    {...register('telefono', {
                      required: 'El teléfono es requerido',
                      minLength: { value: 8, message: 'El teléfono debe tener al menos 8 dígitos' },
                      maxLength: { value: 15, message: 'Máximo 15 dígitos' },
                      pattern: { value: /^\d{8,15}$/, message: 'El teléfono solo puede contener números' },
                      onChange: (e) => {
                        const clean = soloNumeros(e.target.value).slice(0, 15);
                        e.target.value = clean;
                        setValue('telefono', clean, { shouldValidate: true });
                      },
                    })}
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={15}
                    disabled={!isEditing}
                    className={`w-full pl-9 pr-3 py-2.5 border rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary-500 transition-colors ${
                      !isEditing
                        ? 'bg-gray-50 dark:bg-slate-800/60 text-gray-600 dark:text-slate-400 border-gray-200 dark:border-slate-700'
                        : 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white border-gray-300 dark:border-slate-600'
                    }`}
                  />
                  <Phone className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                </div>
                {errors.telefono && (
                  <p className="mt-1 text-xs text-red-600">{errors.telefono.message}</p>
                )}
              </div>
            </div>

            {/* Dirección Predeterminada con Autocompletado */}
            <div className="relative">
              <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                <span>Dirección Principal (Domicilio)</span>
                {isEditing && buscandoDomicilio && (
                  <span className="inline-flex items-center gap-1 text-xs font-normal text-primary-600 dark:text-primary-400">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Buscando direcciones...
                  </span>
                )}
              </label>
              <div className="relative">
                <input
                  {...register('direccion', {
                    required: 'La dirección es requerida',
                    onChange: () => {
                      setIsDomicilioSelected(false);
                    },
                  })}
                  type="text"
                  autoComplete="off"
                  disabled={!isEditing}
                  placeholder="Ej: Av. Sarmiento 340, Chivilcoy"
                  className={`w-full pl-9 pr-3 py-2.5 border rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary-500 transition-colors ${
                    !isEditing
                      ? 'bg-gray-50 dark:bg-slate-800/60 text-gray-600 dark:text-slate-400 border-gray-200 dark:border-slate-700'
                      : 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white border-gray-300 dark:border-slate-600'
                  }`}
                />
                <MapPin className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
              </div>

              {isEditing && sugerenciasDomicilio.length > 0 && !isDomicilioSelected && (
                <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl shadow-xl z-30 max-h-52 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-700">
                  {sugerenciasDomicilio.map((sug, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setValue('direccion', sug.display_name, { shouldValidate: true });
                        setIsDomicilioSelected(true);
                        setSugerenciasDomicilio([]);
                      }}
                      className="w-full px-3 py-2.5 text-left text-xs text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-700 flex items-start gap-2 transition-colors"
                    >
                      <MapPin className="w-3.5 h-3.5 text-primary-500 shrink-0 mt-0.5" />
                      <span className="truncate font-medium">{sug.display_name}</span>
                    </button>
                  ))}
                </div>
              )}

              {errors.direccion && (
                <p className="mt-1 text-xs text-red-600">{errors.direccion.message}</p>
              )}
            </div>

            {/* DNI y Fecha Nacimiento */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                  DNI
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={user.cliente.dni}
                    disabled
                    className="w-full pl-9 pr-3 py-2.5 border border-gray-200 dark:border-slate-700 rounded-xl bg-gray-50 dark:bg-slate-800/60 text-gray-500 dark:text-slate-400 text-xs font-medium"
                  />
                  <User className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                  Fecha de Nacimiento
                </label>
                {isEditing ? (
                  <>
                    <div className="relative">
                      <input
                        {...register('fechaNacimiento')}
                        type="date"
                        max={new Date().toISOString().split('T')[0]}
                        className="w-full pl-9 pr-3 py-2.5 border rounded-xl text-xs font-medium bg-white dark:bg-slate-800 text-gray-900 dark:text-white border-gray-300 dark:border-slate-600 focus:ring-2 focus:ring-primary-500 transition-colors"
                      />
                      <Calendar className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                    </div>
                    {errors.fechaNacimiento && (
                      <p className="mt-1 text-xs text-red-600">{errors.fechaNacimiento.message}</p>
                    )}
                  </>
                ) : (
                  <div className="relative">
                    <input
                      type="text"
                      value={formatDisplayDateUTC(user.cliente.fechaNacimiento)}
                      disabled
                      className="w-full pl-9 pr-3 py-2.5 border border-gray-200 dark:border-slate-700 rounded-xl bg-gray-50 dark:bg-slate-800/60 text-gray-600 dark:text-slate-400 text-xs font-medium"
                    />
                    <Calendar className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                  </div>
                )}
              </div>
            </div>

            {/* Género */}
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                Género
              </label>
              {isEditing ? (
                <select
                  {...register('genero')}
                  className="w-full px-3 py-2.5 border border-gray-300 dark:border-slate-600 rounded-xl text-xs font-medium bg-white dark:bg-slate-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-primary-500"
                >
                  <option value="">Seleccionar</option>
                  <option value="M">Masculino</option>
                  <option value="F">Femenino</option>
                  <option value="O">Otro</option>
                </select>
              ) : (
                <div className="relative">
                  <input
                    type="text"
                    value={getGeneroText(user.cliente.genero)}
                    disabled
                    className="w-full pl-9 pr-3 py-2.5 border border-gray-200 dark:border-slate-700 rounded-xl bg-gray-50 dark:bg-slate-800/60 text-gray-500 dark:text-slate-400 text-xs font-medium"
                  />
                  <User className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                </div>
              )}
            </div>

            {/* Botones de acción al editar */}
            {isEditing && (
              <div className="flex gap-3 pt-4 border-t border-gray-100 dark:border-slate-800">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex-1 bg-primary-600 text-white py-2.5 rounded-xl font-bold text-xs hover:bg-primary-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <Save className="h-4 w-4" />
                  <span>{isLoading ? 'Guardando...' : 'Guardar Cambios'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="flex-1 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 py-2.5 rounded-xl font-bold text-xs hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors flex items-center justify-center gap-1.5"
                >
                  <X className="h-4 w-4" />
                  <span>Cancelar</span>
                </button>
              </div>
            )}
          </form>
        </div>

        {/* TARJETA 5: CONFIGURACIÓN, AYUDA Y SESIÓN */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 transition-colors divide-y divide-gray-100 dark:divide-slate-800">
          <button
            type="button"
            onClick={abrirConfiguracion}
            className="w-full flex items-center gap-3 p-4 text-left hover:bg-gray-50 dark:hover:bg-slate-800/60 rounded-t-2xl transition-colors"
          >
            <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              <Settings className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-gray-900 dark:text-white">Configuración</p>
              <p className="text-xs text-gray-500 dark:text-slate-400">
                Preferencia de chofer, PIN, huella, modo oscuro y baja de cuenta
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-400" />
          </button>
          <Link
            href="/cliente/terminos"
            className="flex items-center gap-3 p-4 hover:bg-gray-50 dark:hover:bg-slate-800/60 transition-colors"
          >
            <div className="p-2 rounded-xl bg-primary-50 dark:bg-slate-800 text-primary-600 dark:text-primary-400">
              <FileText className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-gray-900 dark:text-white">Términos y Condiciones</p>
              <p className="text-xs text-gray-500 dark:text-slate-400">
                Uso de la app, objetos olvidados, responsabilidades y datos personales
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-400" />
          </Link>
          <button
            type="button"
            onClick={abrirSobreApp}
            className="w-full flex items-center gap-3 p-4 text-left hover:bg-gray-50 dark:hover:bg-slate-800/60 transition-colors"
          >
            <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
              <Info className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-gray-900 dark:text-white">Sobre la app</p>
              <p className="text-xs text-gray-500 dark:text-slate-400">
                Versión instalada, información de Remises Bruno y privacidad
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-400" />
          </button>
          <button
            type="button"
            onClick={() => setReportandoProblema(true)}
            className="w-full flex items-center gap-3 p-4 text-left hover:bg-gray-50 dark:hover:bg-slate-800/60 transition-colors"
          >
            <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-gray-900 dark:text-white">Reportar un problema</p>
              <p className="text-xs text-gray-500 dark:text-slate-400">¿Algo no funcionó bien? Contanos y lo revisamos</p>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-400" />
          </button>
          <ReportarProblema abierto={reportandoProblema} onCerrar={() => setReportandoProblema(false)} />
          <button
            type="button"
            onClick={() => {
              logout();
              router.replace('/cliente/login');
            }}
            className="w-full flex items-center gap-3 p-4 text-left hover:bg-gray-50 dark:hover:bg-slate-800/60 rounded-b-2xl transition-colors"
          >
            <div className="p-2 rounded-xl bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300">
              <LogOut className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-gray-900 dark:text-white">Cerrar sesión</p>
              <p className="text-xs text-gray-500 dark:text-slate-400">Para entrar de nuevo vas a necesitar tu DNI y tu PIN</p>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-400" />
          </button>
        </div>
          </>
        )}

        {vista === 'configuracion' && (
          <>
        {/* TARJETA: PREFERENCIA DE CHOFER */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 p-5 transition-colors space-y-3.5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-pink-50 dark:bg-pink-950/60 text-pink-600 dark:text-pink-400">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900 dark:text-white">
                Preferencia de Chofer
              </h2>
              <p className="text-xs text-gray-500 dark:text-slate-400">
                Elegí si preferís viajar con chofer mujer, chofer hombre o indistinto. Se aplica por defecto en tus viajes y podés cambiarlo cuando quieras.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[
              { value: 'INDISTINTO' as const, label: 'Indistinto', sub: 'Cualquier chofer', icon: '🚕' },
              { value: 'FEMENINO' as const, label: 'Chofer mujer', sub: 'Solo femenino', icon: '♀' },
              { value: 'MASCULINO' as const, label: 'Chofer hombre', sub: 'Solo masculino', icon: '♂' },
            ].map((opt) => {
              const active = preferenciaSexoChofer === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={guardandoPreferenciaSexo}
                  onClick={() => handleCambiarPreferenciaSexo(opt.value)}
                  className={`p-3 rounded-xl border-2 text-center transition-all flex flex-col items-center justify-center gap-1 ${
                    active
                      ? opt.value === 'FEMENINO'
                        ? 'border-pink-500 bg-pink-50 dark:bg-pink-950/40 text-pink-800 dark:text-pink-200 shadow-xs'
                        : opt.value === 'MASCULINO'
                        ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200 shadow-xs'
                        : 'border-primary-500 bg-primary-50 dark:bg-primary-950/40 text-primary-800 dark:text-primary-200 shadow-xs'
                      : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="text-lg leading-none">{opt.icon}</span>
                  <span className="text-xs font-bold leading-tight">{opt.label}</span>
                  <span className="text-xs opacity-75 leading-tight">{opt.sub}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* TARJETA: PIN DE INGRESO (4 A 6 DÍGITOS) */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 p-5 transition-colors space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-gray-900 dark:text-white">
                  Mi PIN de Ingreso
                </h2>
                <p className="text-xs text-gray-500 dark:text-slate-400">
                  Cambiá tu PIN numérico para entrar con tu DNI. No vence nunca.
                </p>
              </div>
            </div>

            {tienePinPersonalizado !== null && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border w-fit shrink-0 ${
                  tienePinPersonalizado
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {tienePinPersonalizado ? 'PIN configurado' : 'Sin PIN propio'}
              </span>
            )}
          </div>

          <form onSubmit={handleGuardarPin} className="space-y-3 pt-1">
            {tienePinPersonalizado && (
              <div className="sm:w-1/2 sm:pr-1.5">
                <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">PIN actual</label>
                <div className="relative">
                  <input
                    type={mostrarPin ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    autoComplete="current-password"
                    value={pinActual}
                    onChange={(e) => setPinActual(soloNumeros(e.target.value).slice(0, 6))}
                    placeholder="El que usás para entrar"
                    className="w-full pl-9 pr-3 py-2.5 bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 rounded-xl text-sm font-bold tracking-[0.3em] placeholder:tracking-normal placeholder:font-normal text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <Lock className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                  {tienePinPersonalizado ? 'Nuevo PIN (4 a 6 números)' : 'Elegí tu PIN (4 a 6 números)'}
                </label>
                <div className="relative">
                  <input
                    type={mostrarPin ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    required
                    value={nuevoPin}
                    onChange={(e) => setNuevoPin(soloNumeros(e.target.value).slice(0, 6))}
                    placeholder="Ej: 1234"
                    className="w-full pl-9 pr-10 py-2.5 bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 rounded-xl text-sm font-bold tracking-[0.3em] placeholder:tracking-normal placeholder:font-normal text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <Lock className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                  <button
                    type="button"
                    onClick={() => setMostrarPin(!mostrarPin)}
                    className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-slate-200"
                    title={mostrarPin ? 'Ocultar PIN' : 'Mostrar PIN'}
                  >
                    {mostrarPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                  Confirmar PIN
                </label>
                <div className="relative">
                  <input
                    type={mostrarPin ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    required
                    value={confirmarPin}
                    onChange={(e) => setConfirmarPin(soloNumeros(e.target.value).slice(0, 6))}
                    placeholder="Repetí el PIN"
                    className="w-full pl-9 pr-10 py-2.5 bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 rounded-xl text-sm font-bold tracking-[0.3em] placeholder:tracking-normal placeholder:font-normal text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <Lock className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-xs text-gray-500 dark:text-slate-400">
                Solo se permiten números (0 al 9).
              </p>
              <button
                type="submit"
                disabled={
                  guardandoPin ||
                  nuevoPin.length < 4 ||
                  confirmarPin.length < 4 ||
                  (!!tienePinPersonalizado && pinActual.length < 4)
                }
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition-colors disabled:opacity-50 flex items-center gap-1.5 shadow-xs shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {guardandoPin
                    ? 'Guardando...'
                    : tienePinPersonalizado
                    ? 'Actualizar PIN'
                    : 'Guardar mi PIN'}
                </span>
              </button>
            </div>
          </form>

          {(soportaHuella || soportaBiometriaNativa) && (
            <div className="pt-4 border-t border-gray-100 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400">
                    {esApple ? <ScanFace className="w-5 h-5" /> : <Fingerprint className="w-5 h-5" />}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                      {esApple ? 'Ingreso con Face ID' : 'Ingreso con huella'}
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-slate-400">
                      {esApple
                        ? 'Usá Face ID de tu iPhone / iPad además del PIN'
                        : 'Usá la huella o biometría de tu celular además del PIN'}
                    </p>
                  </div>
                </div>
                {(!soportaBiometriaNativa || !biometriaNativaActiva) && (
                  <button
                    type="button"
                    onClick={handleActivarHuella}
                    disabled={cargandoHuella}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition-colors disabled:opacity-50 shrink-0 flex items-center gap-1.5"
                  >
                    {esApple ? <ScanFace className="w-3.5 h-3.5" /> : <Fingerprint className="w-3.5 h-3.5" />}
                    <span>{cargandoHuella ? 'Activando...' : 'Activar en este celular'}</span>
                  </button>
                )}
              </div>

              {soportaBiometriaNativa && biometriaNativaActiva && (
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs">
                  <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                    Huella activada en este celular
                  </span>
                  <button
                    type="button"
                    onClick={handleQuitarHuellaNativa}
                    disabled={cargandoHuella}
                    className="text-red-600 dark:text-red-400 font-bold hover:underline"
                  >
                    Quitar
                  </button>
                </div>
              )}

              {credencialesHuella.length > 0 && (
                <div className="space-y-1.5">
                  {credencialesHuella.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {c.nombreDispositivo || 'Dispositivo registrado'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleQuitarHuella(c.id)}
                        disabled={cargandoHuella}
                        className="text-red-600 dark:text-red-400 font-bold hover:underline"
                      >
                        Quitar
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* TARJETA: AVISO POR VOZ AL LLEGAR EL MÓVIL */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 p-5 transition-colors space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 shrink-0">
                <Volume2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-gray-900 dark:text-white">
                  Aviso por voz al llegar
                </h2>
                <p className="text-xs text-gray-500 dark:text-slate-400">
                  Te avisa en voz alta cuando el remís ya está en tu puerta
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={vozLlegada}
              onClick={() => {
                const next = !vozLlegada;
                setVozLlegada(next);
                setVozClienteHabilitada(next);
                if (next) {
                  hablarTextoCliente('Aviso por voz activado. Tu remís ya está en la puerta.');
                }
                toast.success(next ? 'Aviso por voz activado' : 'Aviso por voz desactivado');
              }}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                vozLlegada ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                  vozLlegada ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
          {vozLlegada && (
            <button
              type="button"
              onClick={async () => {
                const ok = await hablarTextoCliente('Tu remís de Remises Bruno ya está en la puerta.');
                if (!ok) toast.error('Tu navegador o dispositivo no soporta lectura por voz');
              }}
              className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Probar aviso de voz
            </button>
          )}
        </div>

        {/* TARJETA: PERMISOS DEL CELULAR (GPS Y NOTIFICACIONES) */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 p-5 transition-colors space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
                <BellRing className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-gray-900 dark:text-white">
                  Permisos del celular
                </h2>
                <p className="text-xs text-gray-500 dark:text-slate-400">
                  Para ubicarte rápido y avisarte cuando llega el auto
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={refrescarSaludDispositivo}
              disabled={revisandoSalud}
              className="p-2 rounded-xl text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
              title="Volver a verificar"
              aria-label="Volver a verificar permisos"
            >
              <RefreshCw className={`w-4 h-4 ${revisandoSalud ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div className="flex items-center justify-between sm:flex-col sm:items-start gap-1 p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/70 border border-gray-100 dark:border-slate-800">
              <span className="flex items-center gap-1.5 font-semibold text-gray-700 dark:text-slate-300">
                <Wifi className="w-3.5 h-3.5 text-gray-400" />
                Internet
              </span>
              <span
                className={`font-bold ${
                  saludDispositivo?.online === false
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {saludDispositivo?.online === false ? 'Sin conexión' : 'Conectado'}
              </span>
            </div>

            <div className="flex items-center justify-between sm:flex-col sm:items-start gap-1 p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/70 border border-gray-100 dark:border-slate-800">
              <span className="flex items-center gap-1.5 font-semibold text-gray-700 dark:text-slate-300">
                <MapPin className="w-3.5 h-3.5 text-gray-400" />
                Ubicación (GPS)
              </span>
              <div className="flex items-center gap-2">
                <span
                  className={`font-bold ${
                    saludDispositivo?.gpsEstado === 'granted'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : saludDispositivo?.gpsEstado === 'denied'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {saludDispositivo?.gpsEstado === 'granted'
                    ? 'Activo'
                    : saludDispositivo?.gpsEstado === 'denied'
                      ? 'Bloqueado'
                      : 'Pendiente'}
                </span>
                {saludDispositivo?.gpsEstado !== 'granted' && saludDispositivo?.gpsEstado !== 'denied' && (
                  <button
                    type="button"
                    disabled={activandoGps}
                    onClick={async () => {
                      setActivandoGps(true);
                      const res = await solicitarPermisoGpsCliente();
                      setActivandoGps(false);
                      await refrescarSaludDispositivo();
                      if (res === 'granted') toast.success('Ubicación activada');
                      else toast.error('No se pudo activar la ubicación. Revisá los permisos del celular.');
                    }}
                    className="px-2 py-0.5 rounded-lg bg-primary-600 text-white font-bold text-[11px] hover:bg-primary-700 disabled:opacity-50"
                  >
                    {activandoGps ? '...' : 'Activar'}
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between sm:flex-col sm:items-start gap-1 p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/70 border border-gray-100 dark:border-slate-800">
              <span className="flex items-center gap-1.5 font-semibold text-gray-700 dark:text-slate-300">
                <BellRing className="w-3.5 h-3.5 text-gray-400" />
                Notificaciones
              </span>
              <div className="flex items-center gap-2">
                <span
                  className={`font-bold ${
                    saludDispositivo?.notificacionesEstado === 'granted'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : saludDispositivo?.notificacionesEstado === 'denied'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {saludDispositivo?.notificacionesEstado === 'granted'
                    ? 'Activas'
                    : saludDispositivo?.notificacionesEstado === 'denied'
                      ? 'Bloqueadas'
                      : 'Pendientes'}
                </span>
                {saludDispositivo?.notificacionesEstado !== 'granted' &&
                  saludDispositivo?.notificacionesEstado !== 'denied' && (
                    <button
                      type="button"
                      disabled={activandoNotif}
                      onClick={async () => {
                        setActivandoNotif(true);
                        try {
                          const res = await solicitarPermisoNotificacionesCliente();
                          if (res.success) toast.success('Notificaciones activadas');
                          else toast.error(res.message || 'No se pudieron activar las notificaciones');
                        } catch {
                          toast.error('No se pudieron activar las notificaciones');
                        } finally {
                          setActivandoNotif(false);
                          await refrescarSaludDispositivo();
                        }
                      }}
                      className="px-2 py-0.5 rounded-lg bg-primary-600 text-white font-bold text-[11px] hover:bg-primary-700 disabled:opacity-50"
                    >
                      {activandoNotif ? '...' : 'Activar'}
                    </button>
                  )}
              </div>
            </div>
          </div>

          {saludDispositivo && saludDispositivo.advertencias.length > 0 && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 rounded-xl px-3 py-2">
              <p className="min-w-0">
                Si bloqueaste un permiso sin querer, podés habilitarlo desde Ajustes → Aplicaciones → Remises Bruno → Permisos.
              </p>
              {saludDispositivo.esAppNativa && (
                <button
                  type="button"
                  onClick={() => abrirAjustesAppCliente()}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold text-[11px] hover:bg-amber-700 shrink-0"
                >
                  Abrir Ajustes
                </button>
              )}
            </div>
          )}
        </div>

        {/* TARJETA: APARIENCIA Y MODO OSCURO */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 p-5 transition-colors">
          <div className="flex items-center gap-2.5 mb-3">
            <div className="p-2 rounded-xl bg-primary-50 dark:bg-slate-800 text-primary-600 dark:text-primary-400">
              <Moon className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900 dark:text-white">
                Apariencia y Modo Oscuro
              </h2>
              <p className="text-xs text-gray-500 dark:text-slate-400">
                Elegí cómo querés ver la aplicación
              </p>
            </div>
          </div>
          <ThemeToggle variant="inline" />
        </div>

        {/* TARJETA: VERSIÓN DE LA APP Y PRIVACIDAD */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 p-5 space-y-3 transition-colors">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-gray-900 dark:text-white">
                  Remises Bruno
                </h2>
                <p className="text-xs text-gray-500 dark:text-slate-400">
                  {versionApp === null
                    ? 'Leyendo versión…'
                    : versionApp.tipo === 'web'
                      ? 'Usando la versión web (navegador)'
                      : 'App para Android'}
                </p>
              </div>
            </div>
            <Link
              href="/privacidad"
              className="text-xs font-semibold text-primary-600 dark:text-primary-400 hover:underline shrink-0"
            >
              Privacidad
            </Link>
          </div>

          {versionApp?.tipo === 'app' && (
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5">
                <p className="text-[10px] text-slate-600 dark:text-slate-400 uppercase font-semibold">Versión instalada</p>
                <p className="text-base font-black text-slate-900 dark:text-white">{versionApp.version}</p>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5">
                <p className="text-[10px] text-slate-600 dark:text-slate-400 uppercase font-semibold">Compilación</p>
                <p className="text-base font-black text-slate-900 dark:text-white">{versionApp.build ?? '—'}</p>
              </div>
            </div>
          )}
        </div>

        {/* TARJETA: ZONA DE BAJA DE CUENTA (SEPARADA DE CERRAR SESIÓN) */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-red-200/80 dark:border-red-900/50 transition-colors">
          <button
            type="button"
            onClick={() => setModalBaja(true)}
            className="w-full flex items-center gap-3 p-4 text-left hover:bg-red-50 dark:hover:bg-red-950/20 rounded-2xl transition-colors"
          >
            <div className="p-2 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400">
              <UserX className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-red-600 dark:text-red-400">Dar de baja mi cuenta</p>
              <p className="text-xs text-gray-500 dark:text-slate-400">Borra tus datos personales de la app de forma permanente</p>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-400" />
          </button>
        </div>
          </>
        )}

        {vista === 'sobre' && (
          <>
            {/* TARJETA PRINCIPAL: IDENTIDAD Y VERSIÓN */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 p-6 text-center space-y-4 transition-colors">
              <div className="flex flex-col items-center gap-3">
                <LogoBruno size={64} />
                <div>
                  <h2 className="text-xl font-black text-gray-900 dark:text-white tracking-tight">
                    Remises Bruno
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-slate-400 mt-1 max-w-sm mx-auto leading-relaxed">
                    Pedí tu remís en segundos, seguí el recorrido del móvil en tiempo real y viajá con total seguridad.
                  </p>
                </div>
              </div>

              {versionApp === null ? (
                <p className="text-xs text-gray-400 dark:text-slate-500">Leyendo información de versión…</p>
              ) : versionApp.tipo === 'app' ? (
                <div className="grid grid-cols-2 gap-2.5 max-w-xs mx-auto pt-1">
                  <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-3">
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-bold tracking-wide">
                      Versión
                    </p>
                    <p className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                      {versionApp.version}
                    </p>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-3">
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-bold tracking-wide">
                      Compilación
                    </p>
                    <p className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                      {versionApp.build ?? '—'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Versión web (navegador)</span>
                </div>
              )}
            </div>

            {/* TARJETA: CONTACTO Y CENTRAL */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 p-5 space-y-3 transition-colors">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-primary-50 dark:bg-primary-950/40 text-primary-600 dark:text-primary-400">
                  <PhoneCall className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">Atención y Central</h3>
                  <p className="text-xs text-gray-500 dark:text-slate-400">
                    ¿Necesitás hablar con la central o tenés dudas sobre un viaje?
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => triggerEmergencyPhoneFallback({ mode: 'contact' })}
                className="w-full py-2.5 px-4 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold transition-colors flex items-center justify-center gap-2"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Ver teléfonos de la central</span>
              </button>
            </div>

            {/* TARJETA: LEGALES */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-gray-200 dark:border-slate-800 divide-y divide-gray-100 dark:divide-slate-800 transition-colors">
              <Link
                href="/cliente/terminos"
                className="flex items-center gap-3 p-4 hover:bg-gray-50 dark:hover:bg-slate-800/60 rounded-t-2xl transition-colors"
              >
                <div className="p-2 rounded-xl bg-primary-50 dark:bg-slate-800 text-primary-600 dark:text-primary-400">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-gray-900 dark:text-white">Términos y Condiciones</p>
                  <p className="text-xs text-gray-500 dark:text-slate-400">
                    Reglas de uso del servicio y responsabilidades
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-gray-400" />
              </Link>
              <Link
                href="/privacidad"
                className="flex items-center gap-3 p-4 hover:bg-gray-50 dark:hover:bg-slate-800/60 rounded-b-2xl transition-colors"
              >
                <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-gray-900 dark:text-white">Política de Privacidad</p>
                  <p className="text-xs text-gray-500 dark:text-slate-400">
                    Cómo protegemos tus datos y ubicación
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-gray-400" />
              </Link>
            </div>

            <p className="text-center text-xs text-gray-400 dark:text-slate-500 pt-1">
              © {new Date().getFullYear()} Remises Bruno · Todos los derechos reservados
            </p>
          </>
        )}
      </div>

      {/* MODAL: CONFIRMAR PIN PARA ACTIVAR HUELLA EN LA APP */}
      {modalPinHuella && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <form
            onSubmit={handleConfirmarHuellaNativa}
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-xl border border-gray-100 dark:border-slate-800"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Fingerprint className="w-5 h-5 text-emerald-600 shrink-0" />
                <h3 className="text-base font-black text-gray-900 dark:text-white">Activar ingreso con huella</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (cargandoHuella) return;
                  setModalPinHuella(false);
                  setPinParaHuella('');
                }}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-slate-800"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-gray-600 dark:text-slate-300 leading-relaxed">
              Ingresá tu PIN actual para vincular tu huella de forma segura en este celular.
            </p>

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 mb-1">
                Tu PIN actual
              </label>
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                autoFocus
                value={pinParaHuella}
                onChange={(e) => setPinParaHuella(soloNumeros(e.target.value).slice(0, 6))}
                placeholder="4 a 6 números"
                className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-bold text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={cargandoHuella}
                onClick={() => {
                  setModalPinHuella(false);
                  setPinParaHuella('');
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={cargandoHuella || pinParaHuella.length < 4}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 flex items-center gap-1.5"
              >
                {cargandoHuella && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Continuar</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: BAJA DE LA CUENTA */}
      {modalBaja && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <form
            onSubmit={handleDarDeBaja}
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-xl border border-gray-100 dark:border-slate-800 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                <h3 className="text-base font-black text-gray-900 dark:text-white">Dar de baja mi cuenta</h3>
              </div>
              <button
                type="button"
                onClick={cerrarModalBaja}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-slate-800"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-xs text-red-900 dark:text-red-100 space-y-1.5 leading-relaxed">
              <p>Si das de baja tu cuenta:</p>
              <ul className="list-disc pl-4 space-y-0.5">
                <li>Se borran tu nombre, DNI, celular, correo, foto y direcciones guardadas.</li>
                <li>Se cancelan tus reservas pendientes.</li>
                <li>Se cierra tu sesión y no vas a poder volver a entrar con tu PIN.</li>
              </ul>
              <p>
                <strong>No se puede deshacer.</strong> Podés volver a registrarte con tu DNI cuando quieras, pero vas a
                empezar con una cuenta nueva, sin el historial de viajes anteriores. Los viajes ya hechos quedan en los
                registros de la remisería.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-600 dark:text-slate-400 mb-1">
                ¿Por qué te vas? (opcional)
              </label>
              <textarea
                value={motivoBaja}
                onChange={(e) => setMotivoBaja(e.target.value.slice(0, 300))}
                rows={2}
                placeholder="Nos ayuda a mejorar"
                className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-red-500 resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-600 dark:text-slate-400 mb-1">
                Ingresá tu PIN para confirmar *
              </label>
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                autoComplete="off"
                value={pinBaja}
                onChange={(e) => setPinBaja(soloNumeros(e.target.value).slice(0, 6))}
                placeholder="••••"
                className="w-full text-center py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-lg font-black tracking-[0.4em] text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-red-500"
              />
            </div>

            <label className="flex items-start gap-2 text-xs text-gray-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmaBaja}
                onChange={(e) => setConfirmaBaja(e.target.checked)}
                className="mt-0.5 w-4 h-4 shrink-0 accent-red-600"
              />
              <span>Entiendo que la baja es definitiva.</span>
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={cerrarModalBaja}
                disabled={dandoDeBaja}
                className="flex-1 py-2.5 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 rounded-xl text-xs font-bold hover:bg-gray-200 dark:hover:bg-slate-700 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={dandoDeBaja || pinBaja.length < 4 || !confirmaBaja}
                className="flex-1 py-2.5 bg-red-600 text-white rounded-xl text-xs font-bold hover:bg-red-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {dandoDeBaja ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserX className="w-4 h-4" />}
                <span>{dandoDeBaja ? 'Procesando...' : 'Dar de baja'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 1: FOTO DE PERFIL */}
      {modalFoto && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-xl border border-gray-100 dark:border-slate-800">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Camera className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                <h3 className="font-bold text-sm text-gray-900 dark:text-white">Foto de Perfil</h3>
              </div>
              <button
                onClick={() => setModalFoto(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-gray-500 dark:text-slate-400 leading-relaxed">
              Subí una foto clara de tu rostro para que el chofer sepa a quién va a buscar cuando llegue a tu ubicación.
            </p>

            {/* Vista Previa de la Foto */}
            <div className="flex flex-col items-center justify-center py-2">
              {fotoPreview || fotoUrlInput ? (
                <div className="relative">
                  <img
                    src={fotoPreview || fotoUrlInput}
                    alt="Vista previa"
                    className="w-28 h-28 rounded-full object-cover border-4 border-primary-500 shadow-md"
                  />
                  <button
                    onClick={() => {
                      setFotoPreview('');
                      setFotoUrlInput('');
                    }}
                    className="absolute -top-1 -right-1 p-1 bg-red-600 text-white rounded-full shadow"
                    title="Quitar vista previa"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="w-28 h-28 rounded-full bg-slate-100 dark:bg-slate-800 border-2 border-dashed border-gray-300 dark:border-slate-700 flex flex-col items-center justify-center text-gray-400 text-xs gap-1">
                  <User className="w-8 h-8" />
                  <span>Sin foto</span>
                </div>
              )}
            </div>

            {/* Opción 1: Subir Archivo */}
            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-2.5 px-3 bg-primary-50 dark:bg-primary-950/60 text-primary-700 dark:text-primary-300 border border-primary-200 dark:border-primary-800 rounded-xl text-xs font-bold flex items-center justify-center gap-2 hover:bg-primary-100 transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>Seleccionar de la Galería o Cámara</span>
            </button>

            {/* Opción 2: Pegar URL */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-500 dark:text-slate-400">
                O pegá el enlace de una imagen:
              </label>
              <input
                type="url"
                value={fotoUrlInput}
                onChange={(e) => setFotoUrlInput(e.target.value)}
                placeholder="https://ejemplo.com/mi-foto.jpg"
                className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-primary-500 font-medium"
              />
            </div>

            {/* Acciones */}
            <div className="flex gap-2 pt-2 border-t border-gray-100 dark:border-slate-800">
              {fotoActual && (
                <button
                  type="button"
                  onClick={handleEliminarFoto}
                  disabled={guardandoFoto}
                  className="px-3 py-2 bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 rounded-xl text-xs font-bold hover:bg-red-100 transition-colors"
                >
                  Eliminar
                </button>
              )}
              <button
                type="button"
                onClick={handleGuardarFoto}
                disabled={guardandoFoto || (!fotoPreview && !fotoUrlInput.trim())}
                className="flex-1 py-2.5 bg-primary-600 text-white rounded-xl text-xs font-bold hover:bg-primary-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-xs"
              >
                <Check className="w-4 h-4" />
                <span>{guardandoFoto ? 'Guardando...' : 'Guardar Foto'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: AGREGAR O EDITAR DIRECCIÓN FRECUENTE */}
      {modalDireccion && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl border border-gray-100 dark:border-slate-800">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Bookmark className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                <h3 className="font-bold text-sm text-gray-900 dark:text-white">
                  {direccionEditando ? 'Editar Dirección Frecuente' : 'Nueva Dirección Frecuente'}
                </h3>
              </div>
              <button
                onClick={() => setModalDireccion(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleGuardarDireccionFrecuente} className="space-y-3.5 text-xs">
              {/* Selector Rápido de Tipo / Icono */}
              <div>
                <label className="block text-xs font-bold text-gray-600 dark:text-slate-400 mb-1.5">
                  Tipo de Lugar
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {PRESET_ALIASES.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setAliasForm(p.label);
                        setIconoForm(p.icon);
                      }}
                      className={`p-2 rounded-xl border text-center flex items-center justify-center gap-1.5 font-bold transition-all ${
                        aliasForm === p.label
                          ? 'bg-primary-50 dark:bg-primary-950/60 border-primary-500 text-primary-700 dark:text-primary-300 shadow-2xs'
                          : 'bg-gray-50 dark:bg-slate-800/60 border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300 hover:bg-gray-100'
                      }`}
                    >
                      {renderIcono(p.icon)}
                      <span className="truncate">{p.label.split(' ')[0]}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Nombre / Alias personalizado */}
              <div>
                <label className="block text-xs font-bold text-gray-600 dark:text-slate-400 mb-1">
                  Nombre o Alias (ej: Casa, Oficina, Gym)
                </label>
                <input
                  type="text"
                  value={aliasForm}
                  onChange={(e) => setAliasForm(e.target.value)}
                  placeholder="Ej: Casa, Trabajo, Gimnasio"
                  required
                  className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white font-medium focus:outline-none focus:ring-1 focus:ring-primary-500"
                />
              </div>

              {/* Dirección con autocompletado */}
              <div className="relative">
                <label className="block text-xs font-bold text-gray-600 dark:text-slate-400 mb-1 flex items-center justify-between">
                  <span>Calle y Altura (Dirección)</span>
                  {buscandoDireccionModal && (
                    <span className="inline-flex items-center gap-1 text-xs font-normal text-primary-600 dark:text-primary-400">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Buscando...
                    </span>
                  )}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    autoComplete="off"
                    value={direccionForm}
                    onChange={(e) => {
                      setDireccionForm(e.target.value);
                      setIsDireccionModalSelected(false);
                    }}
                    placeholder="Ej: Av. Sarmiento 340, Chivilcoy"
                    required
                    className="w-full pl-8 pr-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white font-medium focus:outline-none focus:ring-1 focus:ring-primary-500"
                  />
                  <MapPin className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2.5" />
                </div>

                {/* Sugerencias de autocompletado */}
                {sugerenciasDireccion.length > 0 && !isDireccionModalSelected && (
                  <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-48 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-700">
                    {sugerenciasDireccion.map((sug, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={async () => {
                          setDireccionForm(sug.display_name);
                          setIsDireccionModalSelected(true);
                          setSugerenciasDireccion([]);
                          // Se guardan también las coordenadas, así el lugar queda en el punto exacto
                          const completa = await clienteService.completarSugerencia(sug, 'perfil');
                          setCoordsDireccionModal(
                            completa?.lat && completa?.lon
                              ? { texto: sug.display_name, lat: parseFloat(completa.lat), lon: parseFloat(completa.lon) }
                              : null
                          );
                        }}
                        className="w-full px-3 py-2.5 text-left text-xs text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-700 flex items-start gap-2 transition-colors"
                      >
                        <MapPin className="w-3.5 h-3.5 text-primary-500 shrink-0 mt-0.5" />
                        <span className="truncate font-medium">{sug.display_name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Piso / Depto y Referencias */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-slate-400 mb-1">
                    Piso / Depto (opcional)
                  </label>
                  <input
                    type="text"
                    value={pisoDeptoForm}
                    onChange={(e) => setPisoDeptoForm(e.target.value)}
                    placeholder="Ej: 2° B, Timbre 4"
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white font-medium focus:outline-none focus:ring-1 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-slate-400 mb-1">
                    Indicaciones (opcional)
                  </label>
                  <input
                    type="text"
                    value={referenciaForm}
                    onChange={(e) => setReferenciaForm(e.target.value)}
                    placeholder="Ej: Portón negro"
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white font-medium focus:outline-none focus:ring-1 focus:ring-primary-500"
                  />
                </div>
              </div>

              {/* Botón Guardar */}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={guardandoDireccion}
                  className="w-full py-2.5 bg-primary-600 text-white rounded-xl text-xs font-bold hover:bg-primary-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <Save className="w-4 h-4" />
                  <span>{guardandoDireccion ? 'Guardando...' : 'Guardar Dirección Frecuente'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
