'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import LogoutButton from '@/components/LogoutButton';
import ChoferBottomNav from '@/components/ChoferBottomNav';
import MobileBackGuard from '@/components/MobileBackGuard';
import ProtectedRoute from '@/components/ProtectedRoute';
import ThemeToggle from '@/components/ThemeToggle';
import HelpGuideButton from '@/components/HelpGuideButton';
import LogoBruno from '@/components/LogoBruno';
import ChoferIncomingTripModal from '@/components/chofer/ChoferIncomingTripModal';
import { ThemeModuleProvider } from '@/contexts/ThemeContext';
import { useAuth } from '@/contexts/AuthContext';
import { ChoferProvider, useChofer } from '@/contexts/ChoferContext';
import { choferService } from '@/lib/api';
import {
  Clock,
  XCircle,
  AlertTriangle,
  RefreshCw,
  User,
  Building2,
  FileText,
  ShieldAlert,
  MessageSquare,
  Send,
  Loader2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { getVozViajesHabilitada, hablarTextoChofer } from '@/lib/choferVoz';
import { reproducirSonidoChofer } from '@/lib/choferSonido';
import {
  EVENTO_ACCESIBILIDAD_CHOFER,
  getLetraExtraClara,
} from '@/lib/choferPermisos';
import {
  verificarActualizacionApk,
  type EstadoActualizacionApk,
} from '@/lib/versionApp';

function ChoferLayoutInner({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const {
    choferData,
    loadingEstado,
    isActive,
    viajeActual,
    sincronizarEstado,
    mensajeCentral,
    cerrarMensajeCentral,
  } = useChofer();

  const [refreshing, setRefreshing] = useState(false);
  const [respuestaTexto, setRespuestaTexto] = useState('');
  const [enviandoRespuesta, setEnviandoRespuesta] = useState(false);
  const [letraExtraClara, setLetraExtraClaraState] = useState(false);
  const [actualizacionApk, setActualizacionApk] = useState<EstadoActualizacionApk | null>(null);
  const [bannerApkCerrado, setBannerApkCerrado] = useState(false);
  const ultimoMensajeHabladoRef = useRef<string | null>(null);

  useEffect(() => {
    setLetraExtraClaraState(getLetraExtraClara());
    const onCambio = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') {
        setLetraExtraClaraState(detail);
      } else {
        setLetraExtraClaraState(getLetraExtraClara());
      }
    };
    window.addEventListener(EVENTO_ACCESIBILIDAD_CHOFER, onCambio);
    return () => window.removeEventListener(EVENTO_ACCESIBILIDAD_CHOFER, onCambio);
  }, []);

  useEffect(() => {
    let activo = true;
    verificarActualizacionApk()
      .then((estado) => {
        if (activo && estado.hayActualizacion) {
          setActualizacionApk(estado);
        }
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, []);

  useEffect(() => {
    if (!mensajeCentral?.id || !mensajeCentral?.mensaje) return;
    if (ultimoMensajeHabladoRef.current === mensajeCentral.id) return;
    ultimoMensajeHabladoRef.current = mensajeCentral.id;
    reproducirSonidoChofer();
    if (!getVozViajesHabilitada()) return;
    setTimeout(() => {
      hablarTextoChofer(`Mensaje de la central: ${mensajeCentral.mensaje}`);
    }, 550);
  }, [mensajeCentral?.id, mensajeCentral?.mensaje]);

  const enviarRespuestaCentral = async (textoCustom?: string) => {
    const texto = (textoCustom ?? respuestaTexto).trim();
    if (!texto || !mensajeCentral || enviandoRespuesta) return;
    setEnviandoRespuesta(true);
    try {
      const res = await choferService.responderMensajeCentral({
        mensajeId: mensajeCentral.id,
        respuesta: texto,
      });
      if (res.success) {
        toast.success('Respuesta enviada a la central');
        setRespuestaTexto('');
        cerrarMensajeCentral();
      } else {
        toast.error(res.message || 'No se pudo enviar la respuesta');
      }
    } catch {
      toast.error('Error de conexión al responder');
    } finally {
      setEnviandoRespuesta(false);
    }
  };

  const consultarEstado = useCallback(async () => {
    try {
      setRefreshing(true);
      await sincronizarEstado();
      const estado = choferData?.estado || user?.chofer?.estado;
      if (estado === 'ACTIVO') {
        toast.success('¡Tu cuenta ha sido aprobada!');
      } else {
        toast('Estado actualizado', { icon: 'ℹ️' });
      }
    } catch (err) {
      console.error('Error al verificar estado del chofer:', err);
    } finally {
      setRefreshing(false);
    }
  }, [sincronizarEstado, choferData?.estado, user?.chofer?.estado]);

  const isOnlineNavbar = isActive || Boolean(choferData?.isOnline);
  const estadoChofer = choferData?.estado || (user as any)?.chofer?.estado || 'ACTIVO';
  const motivoRechazo = choferData?.motivoRechazo || (user as any)?.chofer?.motivoRechazo;
  const remiseriaNombre = choferData?.remiseria?.nombreFantasia || 'Tu agencia de remises';

  return (
    <div
      className={`chofer-module ${
        letraExtraClara ? 'chofer-extra-clara' : ''
      } min-h-screen bg-slate-50 dark:bg-[#060b16] text-slate-900 dark:text-slate-100 flex flex-col overflow-x-hidden transition-colors duration-200`}
    >
      <header className="fixed top-0 inset-x-0 z-40 bg-white/95 dark:bg-[#060b16]/95 backdrop-blur-md text-slate-900 dark:text-slate-100 px-3 py-2.5 flex justify-between items-center gap-2 border-b border-slate-200 dark:border-white/10 transition-colors">
        <LogoBruno size={30} variant="chofer" />
        {/* Contenedor dinámico para el estado en el navbar */}
        <div id="chofer-navbar-status" className="flex-1 min-w-0">
          {pathname !== '/chofer/app' && pathname !== '/app' && pathname !== '/' && (
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-white/10 min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isOnlineNavbar ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-slate-400 dark:bg-slate-500'
                  }`}
                />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {viajeActual ? 'En viaje' : isOnlineNavbar ? 'En línea' : 'Fuera de línea'}
                </span>
              </div>
              {viajeActual && (
                <Link
                  href="/chofer/app"
                  className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold shrink-0 transition-colors"
                >
                  Ir al viaje
                </Link>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center space-x-1 shrink-0">
          <HelpGuideButton
            role="CHOFER"
            variant="header-dark"
            className="!text-slate-600 hover:!text-slate-900 hover:!bg-slate-100 dark:!text-slate-400 dark:hover:!text-slate-100 dark:hover:!bg-white/15"
          />
          <ThemeToggle className="text-slate-600 dark:text-slate-400" />
        </div>
      </header>

      <main
        className={`flex-1 overflow-y-auto overflow-x-hidden no-scrollbar pt-14 ${
          estadoChofer === 'ACTIVO' ? 'pb-24' : ''
        }`}
      >
        {actualizacionApk?.hayActualizacion && !bannerApkCerrado && (
          <div className="mx-3 mt-2 mb-1 px-3 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 flex items-center justify-between gap-2 shadow-sm">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                Nueva versión disponible (v{actualizacionApk.versionDisponible})
              </p>
              <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
                {actualizacionApk.notas || 'Actualizá la app para tener las últimas mejoras.'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {actualizacionApk.urlDescarga ? (
                <button
                  type="button"
                  onClick={() => {
                    window.open(actualizacionApk.urlDescarga!, '_blank', 'noopener,noreferrer');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold transition-colors cursor-pointer"
                >
                  Actualizar
                </button>
              ) : (
                <Link
                  href="/chofer/perfil"
                  className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold transition-colors"
                >
                  Ver info
                </Link>
              )}
              <button
                type="button"
                onClick={() => setBannerApkCerrado(true)}
                className="p-1 text-amber-700 dark:text-amber-300 hover:bg-amber-200/50 dark:hover:bg-amber-900/50 rounded-lg text-xs font-bold"
                aria-label="Cerrar aviso de actualización"
              >
                ✕
              </button>
            </div>
          </div>
        )}
        {loadingEstado ? (
          <div className="flex flex-col items-center justify-center min-h-[60vh] p-6 text-center">
            <div className="w-10 h-10 border-4 border-primary-200 dark:border-primary-900 border-t-primary-600 dark:border-t-primary-400 rounded-full animate-spin mb-4" />
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Cargando estado de la cuenta...
            </p>
          </div>
        ) : estadoChofer === 'PENDIENTE_APROBACION' ? (
          <div className="max-w-md mx-auto p-6 my-10">
            <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-xl p-8 border border-amber-200 dark:border-amber-900/40 text-center animate-in fade-in zoom-in-95">
              <div className="w-20 h-20 bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 rounded-3xl mx-auto flex items-center justify-center mb-6 shadow-xs">
                <Clock className="w-10 h-10 animate-pulse" />
              </div>

              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 mb-3">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                Cuenta en Revisión
              </div>

              <h2 className="text-2xl font-black text-slate-800 dark:text-white">
                Solicitud en Proceso
              </h2>
              <p className="text-slate-600 dark:text-slate-300 text-sm mt-2">
                Hola <strong>{choferData?.nombre || user?.email}</strong>, tu solicitud de ingreso
                como chofer está siendo revisada por el dueño de la remisería.
              </p>

              <div className="my-6 p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 text-left text-xs space-y-2">
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Building2 className="w-4 h-4 text-slate-400" />
                  <span>
                    <strong>Remisería:</strong> {remiseriaNombre}
                  </span>
                </div>
                {choferData?.numeroChofer && (
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <FileText className="w-4 h-4 text-slate-400" />
                    <span>
                      <strong>N° Chofer:</strong> {choferData.numeroChofer}
                    </span>
                  </div>
                )}
                {choferData?.categoriaLicencia && (
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <User className="w-4 h-4 text-slate-400" />
                    <span>
                      <strong>Licencia:</strong> {choferData.categoriaLicencia}
                    </span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                  Una vez que el dueño apruebe tu registro, se te habilitará la consola de turnos y
                  recepción de viajes de forma inmediata.
                </div>
              </div>

              <div className="space-y-3">
                <button
                  onClick={consultarEstado}
                  disabled={refreshing}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-6 rounded-2xl font-bold text-sm bg-primary-600 hover:bg-primary-700 text-white shadow-md transition-all disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                  {refreshing ? 'Verificando...' : 'Consultar si ya fui aprobado'}
                </button>

                <div className="pt-2">
                  <LogoutButton className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white underline" />
                </div>
              </div>
            </div>
          </div>
        ) : estadoChofer === 'RECHAZADO' ? (
          <div className="max-w-md mx-auto p-6 my-10">
            <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-xl p-8 border border-rose-200 dark:border-rose-900/50 text-center animate-in fade-in zoom-in-95">
              <div className="w-20 h-20 bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 rounded-3xl mx-auto flex items-center justify-center mb-6 shadow-xs">
                <XCircle className="w-10 h-10" />
              </div>

              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800 mb-3">
                Solicitud no Aprobada
              </div>

              <h2 className="text-2xl font-black text-slate-800 dark:text-white">
                Solicitud Rechazada
              </h2>
              <p className="text-slate-600 dark:text-slate-300 text-sm mt-2">
                Lamentablemente, el dueño de <strong>{remiseriaNombre}</strong> ha desestimado tu
                postulación como chofer.
              </p>

              {motivoRechazo && (
                <div className="my-6 p-4 bg-rose-50 dark:bg-rose-950/40 rounded-2xl border border-rose-200 dark:border-rose-800 text-left text-xs text-rose-900 dark:text-rose-200 space-y-1">
                  <div className="font-bold flex items-center gap-1.5 text-rose-800 dark:text-rose-300">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    Motivo especificado:
                  </div>
                  <p className="italic pl-5 font-medium">&quot;{motivoRechazo}&quot;</p>
                </div>
              )}

              <div className="mt-6 space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Si considerás que se trata de un error o querés volver a enviar tu documentación,
                  comunicate directamente con la administración de la remisería.
                </p>
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                  <LogoutButton className="w-full py-3 px-6 rounded-2xl font-bold text-sm bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-all" />
                </div>
              </div>
            </div>
          </div>
        ) : estadoChofer === 'SUSPENDIDO' ? (
          <div className="max-w-md mx-auto p-6 my-10">
            <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-xl p-8 border border-amber-200 dark:border-amber-900/50 text-center animate-in fade-in zoom-in-95">
              <div className="w-20 h-20 bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 rounded-3xl mx-auto flex items-center justify-center mb-6 shadow-xs">
                <ShieldAlert className="w-10 h-10" />
              </div>

              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 mb-3">
                Cuenta Suspendida
              </div>

              <h2 className="text-2xl font-black text-slate-800 dark:text-white">
                Servicio Pausado
              </h2>
              <p className="text-slate-600 dark:text-slate-300 text-sm mt-2">
                Tu usuario ha sido suspendido temporalmente por la administración de la remisería.
              </p>

              <p className="text-xs text-slate-500 dark:text-slate-400 mt-4">
                Por favor contactá al coordinador o dueño de la agencia para regularizar tu
                situación.
              </p>

              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
                <LogoutButton className="w-full py-3 px-6 rounded-2xl font-bold text-sm bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-all" />
              </div>
            </div>
          </div>
        ) : (
          children
        )}
      </main>

      {/* Modal global de viaje entrante (visible desde cualquier pantalla del chofer) */}
      {estadoChofer === 'ACTIVO' && <ChoferIncomingTripModal />}

      {/* Modal global de mensaje directo enviado por la central */}
      {mensajeCentral && (
        <div
          className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          role="dialog"
          aria-modal="true"
          aria-label="Mensaje de la Central"
        >
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-sky-500/40 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-sky-500/15 border-b border-sky-500/20 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-sky-400">
                  Mensaje de la Central
                </p>
                <p className="text-sm font-semibold text-white truncate">
                  {mensajeCentral.remitenteNombre || 'Coordinador'} ·{' '}
                  {new Date(mensajeCentral.fecha).toLocaleTimeString('es-AR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </div>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-base text-slate-100 leading-relaxed whitespace-pre-line">
                {mensajeCentral.mensaje}
              </p>

              {/* Respuestas rápidas */}
              <div className="flex flex-wrap gap-1.5">
                {['OK, entendido', 'Estoy en viaje', 'Ya me conecto', 'Voy para base'].map((rapida) => (
                  <button
                    key={rapida}
                    type="button"
                    disabled={enviandoRespuesta}
                    onClick={() => enviarRespuestaCentral(rapida)}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-sky-900/60 border border-slate-700 hover:border-sky-500/50 text-xs font-semibold text-slate-200 transition-colors disabled:opacity-50"
                  >
                    {rapida}
                  </button>
                ))}
              </div>

              {/* Respuesta personalizada */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  enviarRespuestaCentral();
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  maxLength={300}
                  value={respuestaTexto}
                  onChange={(e) => setRespuestaTexto(e.target.value)}
                  placeholder="Escribí una respuesta..."
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <button
                  type="submit"
                  disabled={enviandoRespuesta || !respuestaTexto.trim()}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-sm flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  {enviandoRespuesta ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>Responder</span>
                </button>
              </form>
            </div>
            <div className="px-5 pb-5">
              <button
                type="button"
                disabled={enviandoRespuesta}
                onClick={() => {
                  setRespuestaTexto('');
                  cerrarMensajeCentral();
                }}
                className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-[0.99] text-slate-200 font-bold text-sm transition-all border border-slate-700"
              >
                Entendido (cerrar sin responder)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* El SOS ya no es un botón visible: es un botón de pánico oculto en el ícono "Perfil"
          de la barra inferior (mantener presionado 3 s). Ver hooks/useSosSilencioso.ts */}

      {/* Solo mostrar la barra de navegación inferior si el chofer está activo */}
      {estadoChofer === 'ACTIVO' && <ChoferBottomNav />}
      <MobileBackGuard homeHref="/chofer/app" />
    </div>
  );
}

const CHOFER_ALLOWED_ROLES = ['CHOFER'];

export default function ChoferLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ProtectedRoute allowedRoles={CHOFER_ALLOWED_ROLES}>
      <ThemeModuleProvider>
        <ChoferProvider>
          <ChoferLayoutInner>{children}</ChoferLayoutInner>
        </ChoferProvider>
      </ThemeModuleProvider>
    </ProtectedRoute>
  );
}
