'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { clienteAuthService } from '@/lib/api';
import LogoBruno from '@/components/LogoBruno';
import ThemeToggle from '@/components/ThemeToggle';
import InstallAppButton from '@/components/InstallAppButton';
import { TELEFONOS_FIJOS, WHATSAPP_REMISERIA } from '@/lib/constants/telefonos';
import { toast } from 'react-hot-toast';
import { ArrowRight, ArrowLeft, Sparkles, Mail, RotateCcw, MessageCircle, Phone, Eye, EyeOff, CheckCircle2, Fingerprint, ScanFace } from 'lucide-react';
import {
  esDispositivoApple,
  esBiometriaNativaDisponible,
  estadoBiometriaNativa,
  autenticarBiometriaNativa,
  quitarBiometriaNativa,
} from '@/lib/biometria';
import { tieneAlturaDireccion } from '@/lib/ubicacion';
import DniBarcodeScanner from '@/components/DniBarcodeScanner';
import type { DniEscaneado } from '@/lib/dniBarcodeParser';

const soloNumeros = (val: string) => val.replace(/\D/g, '');
const soloLetras = (val: string) =>
  val.replace(/[^a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]/g, '');
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// DNI → PIN (cuenta con PIN) | ACTIVAR (cuenta cargada sin PIN) | REGISTRO (DNI nuevo)
// PIN → RECUPERAR (código por correo + PIN nuevo)
type Paso = 'DNI' | 'PIN' | 'ACTIVAR' | 'REGISTRO' | 'RECUPERAR';

const inputBase =
  'w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-medium text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all placeholder:text-slate-400 placeholder:font-normal';
const inputGrande =
  'w-full text-center py-3.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-2xl text-slate-900 dark:text-white font-black focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all placeholder:tracking-normal placeholder:text-sm placeholder:font-normal placeholder:text-slate-400';

function Etiqueta({ children }: { children: React.ReactNode }) {
  return <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">{children}</label>;
}

function AceptoTerminos({ acepta, setAcepta }: { acepta: boolean; setAcepta: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 cursor-pointer">
      <input
        type="checkbox"
        checked={acepta}
        onChange={(e) => setAcepta(e.target.checked)}
        className="mt-0.5 w-4 h-4 shrink-0 accent-emerald-600 cursor-pointer"
      />
      <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
        Leí y acepto los{' '}
        <a
          href="/cliente/terminos"
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="font-bold text-emerald-700 dark:text-emerald-400 underline"
        >
          Términos y Condiciones
        </a>
        , incluido que la remisería no se hace cargo de objetos perdidos u olvidados en los vehículos.
      </span>
    </label>
  );
}

function BotonPrincipal({ loading, disabled, children }: { loading: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="submit"
      disabled={loading || disabled}
      className="w-full mt-1 py-3.5 px-4 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-sm rounded-2xl shadow-lg shadow-emerald-600/25 disabled:opacity-50 transition-all flex items-center justify-center gap-2 cursor-pointer"
    >
      {loading ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : children}
    </button>
  );
}

function Encabezado({ onVolver, textoVolver, etiqueta }: { onVolver: () => void; textoVolver: string; etiqueta: string }) {
  return (
    <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
      <button
        type="button"
        onClick={onVolver}
        className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 flex items-center gap-1 font-semibold"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>{textoVolver}</span>
      </button>
      <span className="text-xs font-bold font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-lg">
        {etiqueta}
      </span>
    </div>
  );
}

/** Campos de PIN nuevo (dos veces) con opción de mostrarlo */
function CamposPinNuevo({
  pin,
  setPin,
  pin2,
  setPin2,
}: {
  pin: string;
  setPin: (v: string) => void;
  pin2: string;
  setPin2: (v: string) => void;
}) {
  const [ver, setVer] = useState(false);
  return (
    <div className="grid grid-cols-2 gap-2">
      <div>
        <Etiqueta>Elegí tu PIN *</Etiqueta>
        <div className="relative">
          <input
            type={ver ? 'text' : 'password'}
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            required
            value={pin}
            onChange={(e) => setPin(soloNumeros(e.target.value).slice(0, 6))}
            placeholder="4 a 6 números"
            className={`${inputBase} font-bold pr-9`}
          />
          <button
            type="button"
            onClick={() => setVer(!ver)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
            aria-label={ver ? 'Ocultar PIN' : 'Mostrar PIN'}
          >
            {ver ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>
      <div>
        <Etiqueta>Repetí el PIN *</Etiqueta>
        <input
          type={ver ? 'text' : 'password'}
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          required
          value={pin2}
          onChange={(e) => setPin2(soloNumeros(e.target.value).slice(0, 6))}
          placeholder="Otra vez"
          className={`${inputBase} font-bold`}
        />
      </div>
    </div>
  );
}

/** Correo ingresado dos veces, para asegurarnos de que sea el que usa */
function CamposEmail({
  email,
  setEmail,
  email2,
  setEmail2,
}: {
  email: string;
  setEmail: (v: string) => void;
  email2: string;
  setEmail2: (v: string) => void;
}) {
  return (
    <>
      <div>
        <Etiqueta>Correo electrónico *</Etiqueta>
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          required
          maxLength={120}
          value={email}
          onChange={(e) => setEmail(e.target.value.trim())}
          placeholder="tucorreo@gmail.com"
          className={inputBase}
        />
      </div>
      <div>
        <Etiqueta>Repetí tu correo *</Etiqueta>
        <input
          type="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          required
          maxLength={120}
          value={email2}
          onChange={(e) => setEmail2(e.target.value.trim())}
          placeholder="Escribilo de nuevo"
          className={inputBase}
        />
        <p className="text-xs text-slate-400 dark:text-slate-500 mt-1 leading-relaxed">
          Lo usamos solo si algún día olvidás tu PIN.
        </p>
      </div>
    </>
  );
}

function AyudaRemiseria({ dni }: { dni: string }) {
  const texto = encodeURIComponent(`Hola, no puedo entrar a la app de pasajeros. Mi DNI es ${dni}.`);
  return (
    <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl text-center space-y-2">
      <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
        ¿No te llega el correo o ya no usás ese correo? Escribinos y lo corregimos.
      </p>
      {WHATSAPP_REMISERIA ? (
        <a
          href={`https://wa.me/${WHATSAPP_REMISERIA}?text=${texto}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:underline"
        >
          <MessageCircle className="w-4 h-4" />
          Escribir a la remisería por WhatsApp
        </a>
      ) : (
        <div className="flex justify-center gap-3">
          {TELEFONOS_FIJOS.map((t) => (
            <a
              key={t.tel}
              href={`tel:${t.tel}`}
              className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:underline"
            >
              <Phone className="w-3.5 h-3.5" />
              {t.display}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ClienteLoginPage() {
  const router = useRouter();
  const { user, login } = useAuth();

  const [paso, setPaso] = useState<Paso>('DNI');
  const [loading, setLoading] = useState(false);

  const [dni, setDni] = useState('');
  const [nombreCuenta, setNombreCuenta] = useState('');
  const [tieneHuella, setTieneHuella] = useState(false);
  const [soportaHuella, setSoportaHuella] = useState(false);
  const [tieneBiometriaNativa, setTieneBiometriaNativa] = useState(false);
  const [esApple, setEsApple] = useState(false);
  const [pin, setPin] = useState('');

  // PIN nuevo (registro, activación o recuperación)
  const [pinNuevo, setPinNuevo] = useState('');
  const [pinNuevo2, setPinNuevo2] = useState('');

  // Correo (registro o activación)
  const [email, setEmail] = useState('');
  const [email2, setEmail2] = useState('');

  // Registro
  const [codigoDni, setCodigoDni] = useState('');
  const [nombre, setNombre] = useState('');
  const [apellido, setApellido] = useState('');
  const [telefono, setTelefono] = useState('');
  const [direccion, setDireccion] = useState('');

  // Términos y Condiciones (registro y activación)
  const [aceptaTerminos, setAceptaTerminos] = useState(false);
  // El registro se divide en dos pasos cortos: 1) tus datos, 2) correo y PIN
  const [registroPaso, setRegistroPaso] = useState<1 | 2>(1);

  // Recuperación
  const [codigo, setCodigo] = useState('');
  const [emailEnmascarado, setEmailEnmascarado] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [mostrarAyuda, setMostrarAyuda] = useState(false);

  useEffect(() => {
    if (user && user.rol === 'CLIENTE') router.replace('/cliente/app');
  }, [user, router]);

  useEffect(() => {
    setEsApple(esDispositivoApple());
    import('@simplewebauthn/browser')
      .then((m) => setSoportaHuella(m.browserSupportsWebAuthn()))
      .catch(() => setSoportaHuella(false));
  }, []);

  const verificarBiometriaNativa = async (dniConsulta: string) => {
    try {
      const disponible = await esBiometriaNativaDisponible();
      if (!disponible) {
        setTieneBiometriaNativa(false);
        return;
      }
      const estado = await estadoBiometriaNativa(dniConsulta);
      setTieneBiometriaNativa(estado.activa);
    } catch {
      setTieneBiometriaNativa(false);
    }
  };

  // Si ya ingresó antes en este dispositivo, precargar su DNI para entrar directo con huella o PIN
  useEffect(() => {
    if (user || typeof window === 'undefined') return;
    const ultimoDni = localStorage.getItem('cliente_ultimo_dni')?.replace(/\D/g, '') || '';
    if (!/^\d{7,8}$/.test(ultimoDni)) return;

    setDni(ultimoDni);
    setLoading(true);
    Promise.all([
      clienteAuthService.estadoCuenta(ultimoDni),
      verificarBiometriaNativa(ultimoDni),
    ])
      .then(([res]) => {
        if (!res.success) return;
        const estado = res.data?.estado;
        setNombreCuenta(res.data?.nombre || '');
        setTieneHuella(Boolean(res.data?.tieneHuella));
        if (estado === 'CON_PIN') setPaso('PIN');
        else if (estado === 'SIN_PIN') setPaso('ACTIVAR');
      })
      .finally(() => setLoading(false));
  }, [user]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const ingresar = (res: any, mensaje: string) => {
    const payload: any = res.data || res;
    const userObj = payload?.user;
    const token = payload?.accessToken || payload?.token;
    if (res.success && userObj && token) {
      toast.success(res.message || mensaje, { icon: '🚗' });
      login(userObj, token, payload?.refreshToken);
      router.replace('/cliente/app');
      return true;
    }
    return false;
  };

  const limpiarPinesNuevos = () => {
    setPinNuevo('');
    setPinNuevo2('');
  };

  const validarPinesNuevos = (): boolean => {
    if (pinNuevo.length < 4) {
      toast.error('El PIN debe tener entre 4 y 6 números');
      return false;
    }
    if (pinNuevo !== pinNuevo2) {
      toast.error('Los dos PIN no coinciden');
      return false;
    }
    if (pinNuevo === '123456') {
      toast.error('Elegí un PIN distinto de 123456');
      return false;
    }
    return true;
  };

  const validarEmails = (): boolean => {
    const e1 = email.toLowerCase();
    if (!EMAIL_REGEX.test(e1)) {
      toast.error('Revisá el correo: parece incompleto');
      return false;
    }
    if (e1 !== email2.toLowerCase()) {
      toast.error('Los dos correos no coinciden');
      return false;
    }
    return true;
  };

  // ---------------------------------------------------------------------------
  // Paso 1: DNI
  // ---------------------------------------------------------------------------
  const handleDni = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dni.length < 7 || dni.length > 8) {
      toast.error('Ingresá tu DNI (7 u 8 números, sin puntos)');
      return;
    }
    setLoading(true);
    try {
      const [res] = await Promise.all([
        clienteAuthService.estadoCuenta(dni),
        verificarBiometriaNativa(dni),
      ]);
      if (!res.success) {
        toast.error(res.message || 'No pudimos consultar tu DNI');
        return;
      }
      const estado = res.data?.estado;
      setNombreCuenta(res.data?.nombre || '');
      setTieneHuella(Boolean(res.data?.tieneHuella));
      setPin('');
      limpiarPinesNuevos();
      setMostrarAyuda(false);
      if (estado === 'CON_PIN') setPaso('PIN');
      else if (estado === 'SIN_PIN') setPaso('ACTIVAR');
      else {
        setCodigoDni('');
        setNombre('');
        setApellido('');
        setRegistroPaso(1);
        setPaso('REGISTRO');
      }
    } finally {
      setLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Paso 2a: PIN
  // ---------------------------------------------------------------------------
  const handlePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length < 4) {
      toast.error('Ingresá tu PIN');
      return;
    }
    setLoading(true);
    try {
      const res = await clienteAuthService.loginCliente(dni, pin);
      if (ingresar(res, '¡Bienvenido!')) return;
      const code = res.data?.code;
      if (code === 'SIN_PIN') {
        setPaso('ACTIVAR');
        return;
      }
      setPin('');
      toast.error(res.message || 'PIN incorrecto');
    } finally {
      setLoading(false);
    }
  };

  const handleHuellaLogin = async () => {
    if (loading) return;
    setLoading(true);
    const nombreBiometria = esApple ? 'Face ID' : 'huella';
    try {
      if (tieneBiometriaNativa) {
        const cred = await autenticarBiometriaNativa(dni);
        if (!cred) return;
        const res = await clienteAuthService.loginCliente(cred.dni, cred.pin);
        if (ingresar(res, '¡Bienvenido!')) return;
        await quitarBiometriaNativa(dni);
        setTieneBiometriaNativa(false);
        toast.error('Tu PIN cambió. Ingresá con tu PIN actual y volvé a activar la huella.');
        return;
      }

      const optRes = await clienteAuthService.webauthnLoginOpciones(dni);
      if (!optRes.success || !optRes.data) {
        toast.error(optRes.message || `No se pudo iniciar el ingreso con ${nombreBiometria}`);
        return;
      }
      const { startAuthentication } = await import('@simplewebauthn/browser');
      const assertion = await startAuthentication({ optionsJSON: optRes.data });
      const verRes = await clienteAuthService.webauthnLoginVerificar(dni, assertion);
      if (ingresar(verRes, '¡Bienvenido!')) return;
      toast.error(verRes.message || `No pudimos verificar tu ${nombreBiometria}`);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (
        err?.name !== 'NotAllowedError' &&
        !/cancel|us[ea]r|pin/i.test(msg)
      ) {
        toast.error(`No se pudo verificar con ${nombreBiometria}. Podés ingresar con tu PIN.`);
      }
    } finally {
      setLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Paso 2b: cuenta existente sin PIN → correo + PIN
  // ---------------------------------------------------------------------------
  const handleActivar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validarEmails() || !validarPinesNuevos()) return;
    if (!aceptaTerminos) return void toast.error('Para continuar tenés que aceptar los Términos y Condiciones');
    setLoading(true);
    try {
      const res = await clienteAuthService.activarCuenta(dni, email.toLowerCase(), pinNuevo);
      if (ingresar(res, '¡Cuenta activada!')) return;
      if (res.data?.code === 'YA_TIENE_PIN') setPaso('PIN');
      toast.error(res.message || 'No pudimos activar la cuenta');
    } finally {
      setLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Paso 2c: registro de DNI nuevo
  // ---------------------------------------------------------------------------
  const handleDniEscaneado = (datos: DniEscaneado) => {
    setCodigoDni(datos.raw);
    setNombre(datos.nombre);
    setApellido(datos.apellido);
    toast.success(`DNI verificado: ${datos.nombre} ${datos.apellido}`);
  };

  const validarDatosRegistro = (): boolean => {
    if (!codigoDni) return void toast.error('Primero escaneá el código de barras que trae tu DNI'), false;
    if (telefono.length < 8) return void toast.error('Ingresá tu celular con código de área (ej: 2346551234)'), false;
    if (direccion.trim() && !tieneAlturaDireccion(direccion)) {
      toast.error('Si ingresás tu domicilio, debe incluir la altura (calle y número)');
      return false;
    }
    return true;
  };

  const handleRegistroDatos = (e: React.FormEvent) => {
    e.preventDefault();
    if (validarDatosRegistro()) setRegistroPaso(2);
  };

  const handleRegistro = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validarDatosRegistro()) return void setRegistroPaso(1);
    if (!validarEmails() || !validarPinesNuevos()) return;
    if (!aceptaTerminos) return void toast.error('Para continuar tenés que aceptar los Términos y Condiciones');

    setLoading(true);
    try {
      const res = await clienteAuthService.registro({
        dni,
        codigoDni,
        nombre: nombre.trim(),
        apellido: apellido.trim(),
        telefono,
        email: email.toLowerCase(),
        pin: pinNuevo,
        direccion: direccion.trim() || undefined,
      });
      if (ingresar(res, '¡Cuenta creada!')) return;
      if (res.data?.code === 'DNI_EXISTENTE') setPaso('PIN');
      toast.error(res.message || 'No pudimos crear la cuenta');
    } finally {
      setLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Recuperar PIN por correo
  // ---------------------------------------------------------------------------
  const pedirCodigo = async () => {
    if (loading || cooldown > 0) return;
    setLoading(true);
    try {
      const res = await clienteAuthService.recuperarPin(dni);
      if (res.success) {
        setEmailEnmascarado(res.data?.emailEnmascarado || '');
        setCodigo('');
        limpiarPinesNuevos();
        setCooldown(60);
        setMostrarAyuda(false);
        setPaso('RECUPERAR');
        toast.success(res.message || 'Te enviamos un código por correo', { icon: '📧', duration: 5000 });
      } else {
        toast.error(res.message || 'No pudimos enviar el código');
        if (res.data?.code === 'SIN_EMAIL' || res.data?.code === 'EMAIL_NO_ENVIADO') setMostrarAyuda(true);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRestablecer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (codigo.length !== 6) return void toast.error('El código tiene 6 números');
    if (!validarPinesNuevos()) return;
    setLoading(true);
    try {
      const res = await clienteAuthService.restablecerPin(dni, codigo, pinNuevo);
      if (ingresar(res, '¡PIN actualizado!')) return;
      toast.error(res.message || 'No pudimos crear el PIN nuevo');
    } finally {
      setLoading(false);
    }
  };

  const volverADni = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('cliente_ultimo_dni');
    }
    setDni('');
    setTieneHuella(false);
    setPaso('DNI');
    setPin('');
    limpiarPinesNuevos();
    setMostrarAyuda(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-between items-center p-4 selection:bg-emerald-500 selection:text-white transition-colors duration-200">
      <div className="absolute top-4 right-4 z-20">
        <ThemeToggle />
      </div>

      <div className="hidden sm:block" aria-hidden="true" />

      <div className="w-full max-w-md my-auto bg-white dark:bg-slate-900 rounded-3xl shadow-xl shadow-slate-200/60 dark:shadow-none border border-slate-100 dark:border-slate-800 p-6 sm:p-8 animate-scale-up">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="mb-3 transform hover:scale-105 transition-transform">
            <LogoBruno size={80} />
          </div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">Remises Bruno</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium">Pedí tu remís desde la app</p>
        </div>

        {/* PASO 1: DNI */}
        {paso === 'DNI' && (
          <form onSubmit={handleDni} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-2">
                Ingresá tu DNI
              </label>
              <input
                type="tel"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={8}
                autoFocus
                required
                value={dni}
                onChange={(e) => setDni(soloNumeros(e.target.value).slice(0, 8))}
                placeholder="Ej: 35123456 (sin puntos)"
                className={`${inputGrande} text-lg tracking-wider`}
              />
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1.5 leading-relaxed">
                Si es tu primera vez, te pedimos tus datos una sola vez.
              </p>
            </div>
            <BotonPrincipal loading={loading} disabled={dni.length < 7}>
              <span>Continuar</span>
              <ArrowRight className="w-4 h-4" />
            </BotonPrincipal>
          </form>
        )}

        {/* PASO 2a: PIN */}
        {paso === 'PIN' && (
          <div className="space-y-5 animate-fade-in">
            <Encabezado onVolver={volverADni} textoVolver="Cambiar de cuenta" etiqueta={dni} />
            <form onSubmit={handlePin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-2">
                  {nombreCuenta ? `Hola ${nombreCuenta}, ingresá tu PIN` : 'Ingresá tu PIN'}
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  autoFocus
                  required
                  value={pin}
                  onChange={(e) => setPin(soloNumeros(e.target.value).slice(0, 6))}
                  placeholder="••••"
                  className={`${inputGrande} text-2xl tracking-[0.5em]`}
                />
              </div>
              <BotonPrincipal loading={loading} disabled={pin.length < 4}>
                <span>Ingresar</span>
                <ArrowRight className="w-4 h-4" />
              </BotonPrincipal>
            </form>

            {((tieneHuella && soportaHuella) || tieneBiometriaNativa) && (
              <button
                type="button"
                onClick={handleHuellaLogin}
                disabled={loading}
                className="w-full py-3 px-4 bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600/20 dark:hover:bg-emerald-600/30 text-white dark:text-emerald-300 border border-slate-800 dark:border-emerald-700/50 font-bold text-sm rounded-2xl transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {esApple ? <ScanFace className="w-5 h-5" /> : <Fingerprint className="w-5 h-5" />}
                <span>{esApple ? 'Ingresar con Face ID' : 'Ingresar con huella'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={pedirCodigo}
              disabled={loading || cooldown > 0}
              className="w-full py-3 px-4 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-300/40 dark:border-emerald-700/40 font-bold text-xs rounded-2xl transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Mail className="w-4 h-4" />
              <span>{cooldown > 0 ? `Olvidé mi PIN (esperá ${cooldown}s)` : 'Olvidé mi PIN'}</span>
            </button>

            {mostrarAyuda && <AyudaRemiseria dni={dni} />}
          </div>
        )}

        {/* PASO 2b: cuenta existente sin PIN */}
        {paso === 'ACTIVAR' && (
          <div className="space-y-4 animate-fade-in">
            <Encabezado onVolver={volverADni} textoVolver="Cambiar DNI" etiqueta={dni} />
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/60 rounded-2xl">
              <p className="text-xs text-amber-900 dark:text-amber-200 font-semibold flex items-start gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  {nombreCuenta ? `¡Hola ${nombreCuenta}! ` : '¡Hola! '}
                  Ya viajaste con nosotros. Para usar la app, completá tu correo y elegí un PIN.
                </span>
              </p>
            </div>
            <form onSubmit={handleActivar} className="space-y-3">
              <CamposEmail email={email} setEmail={setEmail} email2={email2} setEmail2={setEmail2} />
              <CamposPinNuevo pin={pinNuevo} setPin={setPinNuevo} pin2={pinNuevo2} setPin2={setPinNuevo2} />
              <AceptoTerminos acepta={aceptaTerminos} setAcepta={setAceptaTerminos} />
              <BotonPrincipal loading={loading} disabled={!aceptaTerminos}>
                <span>Activar y pedir remís</span>
                <ArrowRight className="w-4 h-4" />
              </BotonPrincipal>
            </form>
          </div>
        )}

        {/* PASO 2c: registro */}
        {paso === 'REGISTRO' && (
          <div className="space-y-4 animate-fade-in">
            <Encabezado
              onVolver={registroPaso === 2 ? () => setRegistroPaso(1) : volverADni}
              textoVolver={registroPaso === 2 ? 'Volver' : 'Cambiar DNI'}
              etiqueta={`Paso ${registroPaso} de 2`}
            />
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/60 rounded-2xl">
              <p className="text-sm text-amber-900 dark:text-amber-200 font-semibold flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                {registroPaso === 1
                  ? '¡Es tu primera vez! Contanos quién sos.'
                  : 'Último paso: tu correo y un PIN para entrar.'}
              </p>
            </div>
            {registroPaso === 1 ? (
              !codigoDni ? (
                <div className="space-y-3 animate-fade-in">
                  <DniBarcodeScanner expectedDni={dni} onSuccess={handleDniEscaneado} />
                  <p className="text-[11px] text-center text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                    ¿No tenés DNI tarjeta o no podés escanearlo? Comunicate con la central para que el coordinador de turno te dé de alta.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleRegistroDatos} className="space-y-3 animate-fade-in">
                  <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 uppercase">
                          DNI verificado
                        </p>
                        <p className="text-sm font-black text-slate-900 dark:text-white truncate">
                          {nombre} {apellido}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCodigoDni('');
                        setNombre('');
                        setApellido('');
                      }}
                      className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
                    >
                      Re-escanear
                    </button>
                  </div>
                  <div>
                    <Etiqueta>Celular *</Etiqueta>
                    <input
                      type="tel"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={15}
                      autoFocus
                      required
                      value={telefono}
                      onChange={(e) => setTelefono(soloNumeros(e.target.value).slice(0, 15))}
                      autoComplete="tel-national"
                      placeholder="Ej: 2346551234"
                      className={`${inputBase} font-bold`}
                    />
                  </div>
                  <div>
                    <Etiqueta>Domicilio (opcional)</Etiqueta>
                    <input
                      type="text"
                      maxLength={150}
                      autoComplete="street-address"
                      value={direccion}
                      onChange={(e) => setDireccion(e.target.value)}
                      placeholder="Ej: Av. Soárez 150, Chivilcoy"
                      className={inputBase}
                    />
                  </div>
                  <BotonPrincipal loading={false}>
                    <span>Continuar</span>
                    <ArrowRight className="w-4 h-4" />
                  </BotonPrincipal>
                </form>
              )
            ) : (
            <form onSubmit={handleRegistro} className="space-y-3 animate-fade-in">
              <CamposEmail email={email} setEmail={setEmail} email2={email2} setEmail2={setEmail2} />
              <CamposPinNuevo pin={pinNuevo} setPin={setPinNuevo} pin2={pinNuevo2} setPin2={setPinNuevo2} />
              <AceptoTerminos acepta={aceptaTerminos} setAcepta={setAceptaTerminos} />
              <BotonPrincipal loading={loading} disabled={!aceptaTerminos}>
                <span>Crear cuenta y pedir remís</span>
                <ArrowRight className="w-4 h-4" />
              </BotonPrincipal>
            </form>
            )}
          </div>
        )}

        {/* RECUPERAR PIN */}
        {paso === 'RECUPERAR' && (
          <div className="space-y-4 animate-fade-in">
            <Encabezado onVolver={() => setPaso('PIN')} textoVolver="Volver" etiqueta={dni} />
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-800/60 rounded-2xl text-center">
              <p className="text-xs text-emerald-800 dark:text-emerald-200 font-medium">
                📧 Te enviamos un código de 6 números a <strong>{emailEnmascarado || 'tu correo'}</strong>.
                <br />
                Si no lo ves, revisá <strong>Spam</strong> o <strong>Promociones</strong>.
              </p>
            </div>
            <form onSubmit={handleRestablecer} className="space-y-3">
              <div>
                <Etiqueta>Código del correo *</Etiqueta>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  required
                  value={codigo}
                  onChange={(e) => setCodigo(soloNumeros(e.target.value).slice(0, 6))}
                  placeholder="000000"
                  className={`${inputGrande} text-2xl tracking-[0.4em]`}
                />
              </div>
              <CamposPinNuevo pin={pinNuevo} setPin={setPinNuevo} pin2={pinNuevo2} setPin2={setPinNuevo2} />
              <BotonPrincipal loading={loading} disabled={codigo.length !== 6}>
                <span>Guardar PIN nuevo e ingresar</span>
                <ArrowRight className="w-4 h-4" />
              </BotonPrincipal>
            </form>

            <div className="text-center">
              {cooldown > 0 ? (
                <p className="text-xs text-slate-400">
                  Podés pedir otro código en <span className="font-bold text-slate-600 dark:text-slate-300">{cooldown}s</span>
                </p>
              ) : (
                <button
                  type="button"
                  onClick={pedirCodigo}
                  className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reenviar código</span>
                </button>
              )}
            </div>

            <AyudaRemiseria dni={dni} />
          </div>
        )}

        <div className="pt-2 flex justify-center">
          <InstallAppButton />
        </div>

        <p className="pt-3 text-center text-xs text-slate-400 dark:text-slate-500">
          Al usar la app aceptás los{' '}
          <a
            href="/cliente/terminos"
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-slate-500 dark:text-slate-400 underline hover:text-emerald-600"
          >
            Términos y Condiciones
          </a>
        </p>
      </div>

      {/* Footer Desarrollador - RzCore */}
      <footer className="w-full pt-6 pb-2 flex justify-center">
        <a
          href="https://rzcore.dev"
          target="_blank"
          rel="noopener noreferrer"
          title="Visitar rzcore.dev"
          className="group inline-flex items-center gap-2.5 px-4 py-2 rounded-2xl bg-white/80 dark:bg-slate-900/80 hover:bg-white dark:hover:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-sky-400/60 dark:hover:border-sky-500/50 shadow-sm hover:shadow-md transition-all duration-200"
        >
          <span className="w-7 h-7 overflow-hidden flex items-center justify-center shrink-0">
            <img
              src="/Rz-Core-Isologo.png"
              alt="RzCore Logo"
              className="w-12 h-12 max-w-none object-contain pointer-events-none select-none group-hover:scale-110 transition-transform duration-200"
            />
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            Desarrollado por{' '}
            <span className="font-extrabold text-slate-800 dark:text-slate-100 group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
              RzCore
            </span>
          </span>
        </a>
      </footer>
    </div>
  );
}
