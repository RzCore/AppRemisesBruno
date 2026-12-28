'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { io, Socket } from 'socket.io-client';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { choferService, getApiBaseUrl, getSocketUrl, pushService } from '@/lib/api';
import { choferExtraService } from '@/lib/choferApi';
import { extractCoordsFromLocation } from '@/lib/mapsLinkUtils';
import { anunciarRecorridoViajeAceptado } from '@/lib/choferVoz';
import {
  getNotificationPermissionState,
  isPushNotificationSupported,
  subscribeToPushNotifications,
} from '@/lib/pushNotifications';
import { getNativePermissionState, isNativeApp } from '@/lib/nativePush';
import {
  detenerRastreoNativo,
  escucharUbicacionNativa,
  iniciarRastreoNativo,
  isRastreoNativoDisponible,
} from '@/lib/rastreoNativo';
import { ResumenDocumentacion } from '@/types';
import {
  ReservaPropiaItem,
  ViajeActualChofer,
  ViajeAsignadoChofer,
  ViajeDisponibleChofer,
} from '@/types/chofer';

export const WAKE_LOCK_STORAGE_KEY = 'chofer_wakelock_enabled';

export function calcularDistanciaKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

interface ChoferContextValue {
  choferData: any;
  loadingEstado: boolean;
  estadoInicializado: boolean;
  isActive: boolean;
  setIsActiveState: (val: boolean) => void;
  isOffline: boolean;
  viajeActual: ViajeActualChofer | null;
  setViajeActualState: React.Dispatch<React.SetStateAction<ViajeActualChofer | null>>;
  alertaViaje: ViajeDisponibleChofer | null;
  setAlertaViaje: React.Dispatch<React.SetStateAction<ViajeDisponibleChofer | null>>;
  viajesProgramados: any[];
  setViajesProgramados: React.Dispatch<React.SetStateAction<any[]>>;
  // Viajes asignados por la central: en cola esperando respuesta + programados ya aceptados
  viajesAsignados: ViajeAsignadoChofer[];
  responderViajeAsignado: (viajeId: string, accion: 'aceptar' | 'rechazar') => Promise<boolean>;
  respondiendoViajeAsignadoId: string | null;
  reservasPropias: ReservaPropiaItem[];
  setReservasPropias: React.Dispatch<React.SetStateAction<ReservaPropiaItem[]>>;
  alertaViajeArtProgramado: any | null;
  setAlertaViajeArtProgramado: React.Dispatch<React.SetStateAction<any | null>>;
  alertaRecordatorioSalidaArt: any | null;
  setAlertaRecordatorioSalidaArt: React.Dispatch<React.SetStateAction<any | null>>;
  mensajeCentral: { id: string; mensaje: string; remitenteNombre?: string; fecha: string } | null;
  cerrarMensajeCentral: () => void;
  documentacionResumen: ResumenDocumentacion | null;
  turnoActivo: any;
  kmConPasajero: number;
  kmSinPasajero: number;
  kmTotalConectado: number;
  enPausa: boolean;
  setEnPausa: React.Dispatch<React.SetStateAction<boolean>>;
  motivoPausa: string;
  setMotivoPausa: React.Dispatch<React.SetStateAction<string>>;
  rechazosConsecutivos: number;
  setRechazosConsecutivos: React.Dispatch<React.SetStateAction<number>>;
  modalConfirmarRechazoOpen: boolean;
  setModalConfirmarRechazoOpen: React.Dispatch<React.SetStateAction<boolean>>;
  paradaVirtualEstado: {
    enParadaVirtual: boolean;
    puesto: number | null;
    totalEnCola: number;
    cola: any[];
  };
  setParadaVirtualEstado: React.Dispatch<
    React.SetStateAction<{
      enParadaVirtual: boolean;
      puesto: number | null;
      totalEnCola: number;
      cola: any[];
    }>
  >;
  viajeEnColaTabla: {
    viajeId: string;
    puestoOfertado: number;
    choferOfertadoNombre: string;
    segundosRestantes: number;
  } | null;
  setViajeEnColaTabla: React.Dispatch<
    React.SetStateAction<{
      viajeId: string;
      puestoOfertado: number;
      choferOfertadoNombre: string;
      segundosRestantes: number;
    } | null>
  >;
  viajeEnColaEncadenado: any;
  setViajeEnColaEncadenado: React.Dispatch<React.SetStateAction<any>>;
  avisoLlegandoEnviado: boolean;
  setAvisoLlegandoEnviado: React.Dispatch<React.SetStateAction<boolean>>;
  alertaEsperaMovimiento: { distanciaMetros: number; velocidadKmh: number | null } | null;
  setAlertaEsperaMovimiento: React.Dispatch<
    React.SetStateAction<{ distanciaMetros: number; velocidadKmh: number | null } | null>
  >;
  actionLoading: boolean;
  setActionLoading: React.Dispatch<React.SetStateAction<boolean>>;
  actionLoadingRef: React.MutableRefObject<boolean>;
  acceptedAtRef: React.MutableRefObject<number>;
  previousViajeIdRef: React.MutableRefObject<string | null>;
  choferIdRef: React.MutableRefObject<string | undefined>;
  lastCoordsRef: React.MutableRefObject<[number, number] | null>;
  latestCoords: { lat: number; lon: number; speedMs?: number | null; heading?: number | null } | null;
  pendingDeltaRef: React.MutableRefObject<{ con: number; sin: number }>;
  tripDistanceRef: React.MutableRefObject<{ con: number; sin: number }>;
  tripDistanceInterruptedRef: React.MutableRefObject<boolean>;
  viajeActualRef: React.MutableRefObject<ViajeActualChofer | null>;
  recordatoriosSalidaNotificadosRef: React.MutableRefObject<{ [viajeId: string]: number }>;
  wakeLockEnabled: boolean;
  wakeLockActive: boolean;
  toggleWakeLockEnabled: (next?: boolean) => void;
  pushStatus: 'granted' | 'default' | 'denied' | 'unsupported';
  isPushSubscribed: boolean;
  subscribingPush: boolean;
  handleActivarNotificaciones: () => Promise<void>;
  sincronizarEstado: (forzarActivo?: boolean) => Promise<void>;
  emitirUbicacionGps: (lat: number, lon: number, estadoOverride?: string) => void;
  cargarEstadoParadaVirtual: () => Promise<void>;
  aceptarViaje: () => Promise<void>;
  rechazarViaje: (confirmadoSancion?: boolean) => Promise<void>;
  iniciarViajeArt: (viaje: any) => Promise<void>;
  disconnectSocketAndCleanup: () => void;
}

const ChoferContext = createContext<ChoferContextValue | undefined>(undefined);

export const useChofer = (): ChoferContextValue => {
  const ctx = useContext(ChoferContext);
  if (!ctx) {
    throw new Error('useChofer debe usarse dentro de ChoferProvider');
  }
  return ctx;
};

export const ChoferProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, updateUser } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const [choferData, setChoferData] = useState<any>(null);
  const [loadingEstado, setLoadingEstado] = useState(true);
  const [isActive, setIsActive] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const saved = localStorage.getItem('chofer_isActive');
      return saved ? Boolean(JSON.parse(saved)) : false;
    } catch {
      return false;
    }
  });
  const [estadoInicializado, setEstadoInicializado] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('chofer_isActive') !== null;
    } catch {
      return false;
    }
  });
  const [isOffline, setIsOffline] = useState(false);

  const [viajeActual, setViajeActual] = useState<ViajeActualChofer | null>(null);
  const [alertaViaje, setAlertaViaje] = useState<ViajeDisponibleChofer | null>(null);
  const [viajesProgramados, setViajesProgramados] = useState<any[]>([]);
  const [viajesAsignados, setViajesAsignados] = useState<ViajeAsignadoChofer[]>([]);
  const [respondiendoViajeAsignadoId, setRespondiendoViajeAsignadoId] = useState<string | null>(null);
  const [reservasPropias, setReservasPropias] = useState<ReservaPropiaItem[]>([]);
  const [alertaViajeArtProgramado, setAlertaViajeArtProgramado] = useState<any | null>(null);
  const [alertaRecordatorioSalidaArt, setAlertaRecordatorioSalidaArt] = useState<any | null>(null);
  const [mensajeCentral, setMensajeCentral] = useState<{
    id: string;
    mensaje: string;
    remitenteNombre?: string;
    fecha: string;
  } | null>(null);
  const cerrarMensajeCentral = useCallback(() => setMensajeCentral(null), []);
  const [documentacionResumen, setDocumentacionResumen] = useState<ResumenDocumentacion | null>(null);

  const [turnoActivo, setTurnoActivo] = useState<any>(null);
  const [kmConPasajero, setKmConPasajero] = useState(0);
  const [kmSinPasajero, setKmSinPasajero] = useState(0);
  const [kmTotalConectado, setKmTotalConectado] = useState(0);

  const [enPausa, setEnPausa] = useState(false);
  const [motivoPausa, setMotivoPausa] = useState('Descanso');
  const [rechazosConsecutivos, setRechazosConsecutivos] = useState(0);
  const [modalConfirmarRechazoOpen, setModalConfirmarRechazoOpen] = useState(false);
  const [viajesRechazados, setViajesRechazados] = useState<string[]>([]);

  const [paradaVirtualEstado, setParadaVirtualEstado] = useState<{
    enParadaVirtual: boolean;
    puesto: number | null;
    totalEnCola: number;
    cola: any[];
  }>({
    enParadaVirtual: false,
    puesto: null,
    totalEnCola: 0,
    cola: [],
  });
  const [viajeEnColaTabla, setViajeEnColaTabla] = useState<{
    viajeId: string;
    puestoOfertado: number;
    choferOfertadoNombre: string;
    segundosRestantes: number;
  } | null>(null);
  const [viajeEnColaEncadenado, setViajeEnColaEncadenado] = useState<any>(null);

  const [avisoLlegandoEnviado, setAvisoLlegandoEnviado] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [latestCoords, setLatestCoords] = useState<{
    lat: number;
    lon: number;
    speedMs?: number | null;
    heading?: number | null;
  } | null>(null);
  const lastSpeedKmhRef = useRef<number | null>(null);

  // WakeLock preference (persisted in localStorage, defaults to true)
  const [wakeLockEnabled, setWakeLockEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const raw = localStorage.getItem(WAKE_LOCK_STORAGE_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockSentinelRef = useRef<any>(null);

  // Push notifications state
  const [pushStatus, setPushStatus] = useState<'granted' | 'default' | 'denied' | 'unsupported'>('default');
  const [isPushSubscribed, setIsPushSubscribed] = useState(false);
  const [subscribingPush, setSubscribingPush] = useState(false);

  // Refs
  const lastAlertedIdRef = useRef<string | null>(null);
  const previousViajeIdRef = useRef<string | null>(null);
  const choferIdRef = useRef<string | undefined>(user?.chofer?.id);
  const actionLoadingRef = useRef<boolean>(false);
  const acceptedAtRef = useRef<number>(0);

  const lastCoordsRef = useRef<[number, number] | null>(null);
  const lastOdometerCoordsRef = useRef<{ lat: number; lon: number; time: number } | null>(null);
  const pendingDeltaRef = useRef<{ con: number; sin: number }>({ con: 0, sin: 0 });
  const tripDistanceRef = useRef<{ con: number; sin: number }>({ con: 0, sin: 0 });
  const tripDistanceInterruptedRef = useRef<boolean>(false);
  const hiddenAtRef = useRef<number | null>(null);
  const backgroundTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offlineKmBufferRef = useRef<{ con: number; sin: number }>({ con: 0, sin: 0 });
  const choferDataRef = useRef<any>(choferData);
  const viajeActualRef = useRef<ViajeActualChofer | null>(null);
  const isActiveRef = useRef<boolean>(isActive);
  const wakeLockEnabledRef = useRef<boolean>(wakeLockEnabled);
  const avisoLlegandoEnviadoRef = useRef<boolean>(false);

  // Auto-arrival ~400m & ~100m tracking refs
  const autoLlegandoSentIdsRef = useRef<Set<string>>(new Set());
  const autoEnPuertaSentIdsRef = useRef<Set<string>>(new Set());

  // Wait-in-motion alert/auto-pause refs
  const esperaAnchorCoordsRef = useRef<[number, number] | null>(null);
  const esperaLastAlertAtRef = useRef<number>(0);
  const esperaMovingStartAtRef = useRef<number | null>(null);
  const esperaAutoPausingRef = useRef<boolean>(false);
  const [alertaEsperaMovimiento, setAlertaEsperaMovimiento] = useState<{
    distanciaMetros: number;
    velocidadKmh: number | null;
  } | null>(null);

  const paradaVirtualRef = useRef<{ enParadaVirtual: boolean }>({ enParadaVirtual: false });
  const enPausaRef = useRef<boolean>(false);
  const recordatoriosSalidaNotificadosRef = useRef<{ [viajeId: string]: number }>({});

  const socketRef = useRef<Socket | null>(null);
  const lastGpsEmitRef = useRef<number>(0);
  const lastHttpGpsEmitRef = useRef<number>(0);
  const bgWatcherIdRef = useRef<string | null>(null);
  const bgWatcherActiveRef = useRef<boolean>(false);
  const sincronizarEstadoRef = useRef<((forzarActivo?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    if (user?.chofer?.id) {
      choferIdRef.current = user.chofer.id;
    }
  }, [user?.chofer?.id]);

  useEffect(() => {
    actionLoadingRef.current = actionLoading;
  }, [actionLoading]);

  useEffect(() => {
    choferDataRef.current = choferData;
  }, [choferData]);

  useEffect(() => {
    viajeActualRef.current = viajeActual;
  }, [viajeActual]);

  useEffect(() => {
    isActiveRef.current = isActive;
  }, [isActive]);

  useEffect(() => {
    wakeLockEnabledRef.current = wakeLockEnabled;
  }, [wakeLockEnabled]);

  useEffect(() => {
    avisoLlegandoEnviadoRef.current = avisoLlegandoEnviado;
  }, [avisoLlegandoEnviado]);

  useEffect(() => {
    paradaVirtualRef.current.enParadaVirtual = paradaVirtualEstado.enParadaVirtual;
  }, [paradaVirtualEstado.enParadaVirtual]);

  useEffect(() => {
    enPausaRef.current = enPausa;
  }, [enPausa]);

  useEffect(() => {
    if (viajeActual?.id) {
      setAvisoLlegandoEnviado(Boolean(viajeActual.avisoLlegandoEnviado));
    } else {
      setAvisoLlegandoEnviado(false);
    }
  }, [viajeActual?.id, viajeActual?.avisoLlegandoEnviado]);

  const setIsActiveState = useCallback((val: boolean) => {
    setIsActive(val);
    isActiveRef.current = val;
    try {
      localStorage.setItem('chofer_isActive', JSON.stringify(val));
      window.dispatchEvent(new CustomEvent('chofer_online_changed', { detail: { isOnline: val } }));
    } catch {}
  }, []);

  const navigateToTripScreenIfNeeded = useCallback(() => {
    const current = pathnameRef.current;
    if (current && current !== '/chofer/app') {
      router.push('/chofer/app');
    }
  }, [router]);

  // ==========================================
  // WAKE LOCK MANAGER
  // ==========================================
  const solicitarWakeLock = useCallback(async () => {
    if (typeof window === 'undefined' || !('wakeLock' in navigator)) return;
    if (!wakeLockEnabledRef.current) return;
    try {
      if (!wakeLockSentinelRef.current) {
        const sentinel = await (navigator as any).wakeLock.request('screen');
        sentinel.addEventListener('release', () => {
          wakeLockSentinelRef.current = null;
          setWakeLockActive(false);
        });
        wakeLockSentinelRef.current = sentinel;
        setWakeLockActive(true);
      }
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const liberarWakeLock = useCallback(() => {
    if (wakeLockSentinelRef.current) {
      try {
        wakeLockSentinelRef.current.release();
      } catch {}
      wakeLockSentinelRef.current = null;
    }
    setWakeLockActive(false);
  }, []);

  const toggleWakeLockEnabled = useCallback(
    (next?: boolean) => {
      const target = typeof next === 'boolean' ? next : !wakeLockEnabledRef.current;
      setWakeLockEnabled(target);
      wakeLockEnabledRef.current = target;
      try {
        localStorage.setItem(WAKE_LOCK_STORAGE_KEY, String(target));
      } catch {}
      if (target && isActiveRef.current) {
        solicitarWakeLock();
      } else if (!target) {
        liberarWakeLock();
      }
    },
    [solicitarWakeLock, liberarWakeLock]
  );

  useEffect(() => {
    if (isActive && wakeLockEnabled) {
      solicitarWakeLock();
    } else {
      liberarWakeLock();
    }
  }, [isActive, wakeLockEnabled, solicitarWakeLock, liberarWakeLock]);

  // ==========================================
  // PUSH NOTIFICATIONS SETUP
  // ==========================================
  useEffect(() => {
    if (user?.rol !== 'CHOFER') return;
    const checkPush = async () => {
      // APK: avisos por Firebase. Una APK vieja sin el plugin queda como 'unsupported'
      // y la pantalla le pide actualizar la app.
      if (isNativeApp()) {
        const permNativo = await getNativePermissionState();
        setPushStatus(permNativo);
        if (permNativo === 'granted') {
          const res = await subscribeToPushNotifications();
          setIsPushSubscribed(res.success);
          if (!res.success) console.warn('Push nativo no activado:', res.message);
        } else {
          setIsPushSubscribed(false);
        }
        return;
      }
      if (!isPushNotificationSupported()) {
        setPushStatus('unsupported');
        return;
      }
      const perm = getNotificationPermissionState();
      setPushStatus(perm === 'unsupported' ? 'unsupported' : perm);

      // Con permiso otorgado se re-sincroniza la suscripción con el servidor en cada ingreso
      // (renueva la clave VAPID si cambió). Solo cuenta como suscripto si el servidor la guardó.
      if (perm === 'granted') {
        const res = await subscribeToPushNotifications();
        setIsPushSubscribed(res.success);
        if (!res.success) console.warn('Push no activado:', res.message);
      } else {
        setIsPushSubscribed(false);
      }
    };
    checkPush();
  }, [user?.id, user?.rol]);

  const handleActivarNotificaciones = useCallback(async () => {
    setSubscribingPush(true);
    try {
      const res = await subscribeToPushNotifications();
      const perm = isNativeApp() ? await getNativePermissionState() : getNotificationPermissionState();
      if (perm === 'granted') {
        setPushStatus('granted');
      } else if (perm !== 'unsupported') {
        setPushStatus(perm);
      }
      if (res.success) {
        setIsPushSubscribed(true);
        setPushStatus('granted');
        toast.success(
          'Alertas activadas: recibirás avisos de viajes aunque tengas el celular bloqueado.',
          { duration: 5000 }
        );
      } else {
        toast.error(res.message || 'No se pudieron activar las notificaciones');
      }
    } catch {
      toast.error('Error al solicitar permiso de notificaciones');
    } finally {
      setSubscribingPush(false);
    }
  }, []);

  // ==========================================
  // AUDIO & ALERTS HELPERS
  // ==========================================
  const reproducirAlertaViajeEntranteRef = useRef<(() => void) | null>(null);
  const reproducirAlertaViajeEntrante = useCallback(() => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        const ctx = new AudioContextClass();
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.setValueAtTime(1174.66, now + 0.14);
        osc.frequency.setValueAtTime(880, now + 0.28);
        osc.frequency.setValueAtTime(1174.66, now + 0.42);
        gain.gain.setValueAtTime(0.45, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.65);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.65);
      }
    } catch {}

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([300, 150, 300, 150, 400]);
      } catch {}
    }
  }, []);
  reproducirAlertaViajeEntranteRef.current = reproducirAlertaViajeEntrante;

  const reproducirAlertaEsperaMovimiento = useCallback((autoPausada = false) => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        const ctx = new AudioContextClass();
        const now = ctx.currentTime;
        const tonos = autoPausada ? [880, 520] : [980, 740, 980];
        tonos.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = autoPausada ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(freq, now + idx * 0.2);
          gain.gain.setValueAtTime(0.32, now + idx * 0.2);
          gain.gain.exponentialRampToValueAtTime(0.01, now + idx * 0.2 + 0.17);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.2);
          osc.stop(now + idx * 0.2 + 0.18);
        });
      }
    } catch {}

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(autoPausada ? [400, 150, 400] : [250, 100, 250, 100, 350]);
      } catch {}
    }

    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted' &&
      document.hidden
    ) {
      try {
        new Notification(
          autoPausada ? '⏸️ Espera pausada automáticamente' : '⚠️ Espera activa en movimiento',
          {
            body: autoPausada
              ? 'Se pausó el reloj de espera porque el vehículo está circulando.'
              : 'Tenés la espera activada y el auto está avanzando. Apagala para no cobrar de más.',
            tag: autoPausada ? 'espera-auto-pausa' : 'espera-en-movimiento',
          }
        );
      } catch {}
    }
  }, []);

  const reproducirAlarmaSalidaArt = useCallback(() => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        const ctx = new AudioContextClass();
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(659.25, now);
        osc.frequency.setValueAtTime(880, now + 0.15);
        osc.frequency.setValueAtTime(659.25, now + 0.3);
        osc.frequency.setValueAtTime(880, now + 0.45);
        osc.frequency.setValueAtTime(1046.5, now + 0.6);

        gain.gain.setValueAtTime(0.5, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.85);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.85);
      }
    } catch {}

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([400, 200, 400, 200, 400]);
      } catch {}
    }
  }, []);

  const dispararAlertaSalidaArt = useCallback(
    (viaje: any) => {
      if (!viaje) return;
      reproducirAlarmaSalidaArt();

      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('⏰ ¡HORA DE SALIR! - Traslado ART', {
            body: `Salida acordada (${viaje.horaSalidaChofer || ''} hs). Pasajero: ${viaje.clienteNombre || 'Paciente'} hacia ${viaje.origen || ''}.`,
            icon: '/favicon.ico',
            tag: `art-salida-${viaje.id}`,
          });
        } catch {}
      }

      setAlertaRecordatorioSalidaArt(viaje);
      toast(
        `⏰ ¡HORA DE SALIR! (Traslado ART)\n🚗 Salida: ${viaje.horaSalidaChofer || ''} hs | 🏥 Turno: ${viaje.horaTurno || ''} hs\nPasajero: ${viaje.clienteNombre || ''}`,
        {
          duration: 9000,
          icon: '⏰',
          style: { background: '#78350f', color: '#fef3c7', fontWeight: 'bold', border: '2px solid #f59e0b' },
        }
      );
    },
    [reproducirAlarmaSalidaArt]
  );

  // ==========================================
  // PARADA VIRTUAL & GPS EMITTER
  // ==========================================
  const cargarEstadoParadaVirtual = useCallback(async () => {
    const cid = userRef.current?.chofer?.id || choferIdRef.current;
    if (!cid) return;
    try {
      const res = await choferService.getEstadoParadaVirtual(cid);
      if (res.success && res.data) {
        setParadaVirtualEstado(res.data);
      }
    } catch {}
  }, []);

  const getCapacitorRuntime = useCallback(() => {
    if (typeof window === 'undefined') return null;
    const cap = (window as any).Capacitor;
    if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) {
      return null;
    }
    return cap;
  }, []);

  const enviarUbicacionHttpNativa = useCallback(
    async (lat: number, lon: number, estado: string, velocidadKmh?: number | null) => {
      if (typeof window === 'undefined') return;
      const token =
        sessionStorage.getItem('interno_accessToken') ||
        localStorage.getItem('interno_accessToken');
      if (!token) return;

      const url = `${getApiBaseUrl()}/choferes/ubicacion`;
      const payload = {
        lat,
        lng: lon,
        estado,
        ...(typeof velocidadKmh === 'number' ? { velocidadKmh } : {}),
      };
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      try {
        const cap = getCapacitorRuntime();
        const capHttp = cap?.Plugins?.CapacitorHttp;
        if (capHttp && typeof capHttp.post === 'function') {
          await capHttp.post({ url, headers, data: payload });
          return;
        }
        await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          keepalive: true,
        });
      } catch {
        // Silencioso en microcortes de 4G en segundo plano
      }
    },
    [getCapacitorRuntime]
  );

  // true mientras el servicio nativo de la APK (1.0.4+) envía la ubicación por su cuenta
  const rastreoNativoActivoRef = useRef(false);

  const emitirUbicacionGps = useCallback(
    (lat: number, lon: number, estadoOverride?: string) => {
      const chofer = choferDataRef.current || userRef.current?.chofer;
      if (!chofer) return;

      const estadoFinal =
        estadoOverride ||
        (viajeActualRef.current
          ? 'en_viaje'
          : isActiveRef.current
          ? 'disponible'
          : 'fuera_servicio');

      const socketConectado = Boolean(socketRef.current?.connected);
      if (socketConectado && socketRef.current) {
        socketRef.current.emit('actualizar_gps', {
          choferId: chofer.id,
          vehiculoId: chofer.vehiculoId || null,
          remiseriaId: chofer.remiseriaId,
          choferNombre: `${chofer.nombre || ''} ${chofer.apellido || ''}`.trim(),
          lat,
          lng: lon,
          estado: estadoFinal,
          ...(typeof lastSpeedKmhRef.current === 'number' ? { velocidadKmh: lastSpeedKmhRef.current } : {}),
        });
      }

      // En APK nativo o cuando el socket duerme en segundo plano, respaldar por HTTP nativo
      const cap = getCapacitorRuntime();
      const ahora = Date.now();
      const enSegundoPlano = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const necesitaHttp =
        Boolean(cap) &&
        !rastreoNativoActivoRef.current &&
        isActiveRef.current &&
        (!socketConectado || enSegundoPlano || ahora - lastHttpGpsEmitRef.current >= 15000);

      if (necesitaHttp && ahora - lastHttpGpsEmitRef.current >= 3000) {
        lastHttpGpsEmitRef.current = ahora;
        void enviarUbicacionHttpNativa(lat, lon, estadoFinal, lastSpeedKmhRef.current);
      }
    },
    [getCapacitorRuntime, enviarUbicacionHttpNativa]
  );

  const refrescarYEnviarGpsActual = useCallback(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) return;
    if (!isActiveRef.current) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setLatestCoords({ lat, lon });
        lastCoordsRef.current = [lat, lon];
        lastGpsEmitRef.current = Date.now();
        emitirUbicacionGps(lat, lon);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
    );
  }, [emitirUbicacionGps]);

  // ==========================================
  // SYNCHRONIZE STATE FROM BACKEND
  // ==========================================
  useEffect(() => {
    try {
      const savedRejected = sessionStorage.getItem('chofer_viajes_rechazados');
      if (savedRejected) {
        setViajesRechazados(JSON.parse(savedRejected));
      }
    } catch {}
  }, []);

  const viajesRechazadosRef = useRef<string[]>(viajesRechazados);
  useEffect(() => {
    viajesRechazadosRef.current = viajesRechazados;
  }, [viajesRechazados]);

  const remiseriaBaseCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  const sincronizarEstado = useCallback(
    async (forzarActivo?: boolean) => {
      const currentUser = userRef.current;
      if (!currentUser || currentUser.rol !== 'CHOFER') return;
      if (actionLoadingRef.current) return;

      const res = await choferExtraService.getMiEstado(currentUser.chofer?.id || choferIdRef.current);
      if (!res.success || !res.data) {
        setLoadingEstado(false);
        return;
      }
      if (actionLoadingRef.current) return;

      const dataEstado = res.data;
      const {
        chofer,
        viajeActual: viajeEnCurso,
        viajesDisponibles,
        turnoActivo: turno,
        viajesProgramados: prog,
        viajesAsignados: asignados,
        reservasPropias: resPropias,
        documentacion,
      } = dataEstado;

      if (chofer) {
        choferDataRef.current = chofer;
        setChoferData(chofer);
        if (chofer.id) {
          choferIdRef.current = chofer.id;
        }
        // Sync key profile fields into AuthContext without creating a loop
        if (
          currentUser.chofer &&
          (currentUser.chofer.estado !== chofer.estado ||
            currentUser.chofer.aceptaMascotas !== chofer.aceptaMascotas ||
            currentUser.chofer.aceptaSillaRuedas !== chofer.aceptaSillaRuedas ||
            currentUser.chofer.aceptaBaul !== chofer.aceptaBaul ||
            currentUser.chofer.vehiculoId !== chofer.vehiculoId)
        ) {
          updateUser({
            ...currentUser,
            chofer: {
              ...currentUser.chofer,
              estado: chofer.estado,
              aceptaMascotas: chofer.aceptaMascotas,
              aceptaSillaRuedas: chofer.aceptaSillaRuedas,
              aceptaBaul: chofer.aceptaBaul,
              vehiculoId: chofer.vehiculoId,
              vehiculo: chofer.vehiculo || currentUser.chofer.vehiculo,
            },
          });
        }
      }

      if (documentacion) {
        setDocumentacionResumen(documentacion);
      }
      if (Array.isArray(prog)) {
        setViajesProgramados(prog);
      }
      setViajesAsignados(Array.isArray(asignados) ? asignados : []);
      if (Array.isArray(resPropias)) {
        setReservasPropias(resPropias);
      }
      if (chofer?.rechazosConsecutivos !== undefined) {
        setRechazosConsecutivos(Number(chofer.rechazosConsecutivos || 0));
      }

      const activoActual = forzarActivo !== undefined ? forzarActivo : Boolean(chofer?.isOnline);
      if (forzarActivo === undefined && chofer && typeof chofer.isOnline === 'boolean') {
        if (chofer.isOnline !== isActiveRef.current) {
          setIsActiveState(Boolean(chofer.isOnline));
        }
      }

      if (chofer?.remiseria?.latitud && chofer?.remiseria?.longitud) {
        remiseriaBaseCoordsRef.current = {
          lat: Number(chofer.remiseria.latitud),
          lng: Number(chofer.remiseria.longitud),
        };
      }

      setViajeEnColaTabla(dataEstado?.viajeEnColaTabla || null);
      setViajeEnColaEncadenado(dataEstado?.viajeEnColaEncadenado || null);
      if (chofer?.enParadaVirtual !== undefined || dataEstado?.puestoEnTabla !== undefined) {
        setParadaVirtualEstado((prev) => ({
          ...prev,
          enParadaVirtual: Boolean(chofer?.enParadaVirtual ?? true),
          puesto: dataEstado?.puestoEnTabla ?? prev.puesto,
          totalEnCola: dataEstado?.totalEnTabla ?? prev.totalEnCola,
        }));
      }

      if (turno) {
        setTurnoActivo(turno);
        setKmConPasajero(Number((turno.kmConPasajero || 0).toFixed(1)));
        setKmSinPasajero(Number((turno.kmSinPasajero || 0).toFixed(1)));
        setKmTotalConectado(Number((turno.kmTotalConectado || 0).toFixed(1)));
      }

      if (dataEstado.enPausa !== undefined) {
        setEnPausa(Boolean(dataEstado.enPausa));
        if (dataEstado.motivoPausa) setMotivoPausa(dataEstado.motivoPausa);
      }

      setLoadingEstado(false);

      // Avoid downgrading active trip state from stale in-flight poll
      if (viajeActualRef.current) {
        const jerarquia: Record<string, number> = {
          SOLICITADO: 1,
          ACEPTADO: 2,
          EN_CAMINO: 3,
          EN_CURSO: 4,
          COMPLETADO: 5,
          CANCELADO: 5,
        };
        const estadoActual = viajeActualRef.current.estado;
        const estadoEntrante = viajeEnCurso?.estado;

        if (!viajeEnCurso && Date.now() - acceptedAtRef.current < 5000) {
          return;
        }
        if (
          viajeEnCurso?.id === viajeActualRef.current.id &&
          (jerarquia[estadoActual] || 0) > (jerarquia[estadoEntrante || ''] || 0)
        ) {
          return;
        }
      }

      if (previousViajeIdRef.current && !viajeEnCurso) {
        toast('El viaje actual fue finalizado o cancelado.', { icon: 'ℹ️' });
        try {
          localStorage.removeItem(`chofer_trip_dist_${previousViajeIdRef.current}`);
        } catch {}
        tripDistanceRef.current = { con: 0, sin: 0 };
        tripDistanceInterruptedRef.current = false;
      }
      if (!previousViajeIdRef.current && viajeEnCurso) {
        if (lastAlertedIdRef.current !== viajeEnCurso.id) {
          toast.success(
            viajeEnCurso.asignadoPorRol === 'DUENIO'
              ? 'Tenés un viaje asignado por el Dueño'
              : 'Tienes un viaje asignado'
          );
        }
        try {
          const savedDistRaw = localStorage.getItem(`chofer_trip_dist_${viajeEnCurso.id}`);
          if (savedDistRaw) {
            const parsed = JSON.parse(savedDistRaw);
            tripDistanceRef.current = {
              con: Number(parsed?.con) || 0,
              sin: Number(parsed?.sin) || 0,
            };
            tripDistanceInterruptedRef.current = true;
          } else {
            tripDistanceRef.current = { con: 0, sin: 0 };
            tripDistanceInterruptedRef.current = false;
          }
        } catch {
          tripDistanceRef.current = { con: 0, sin: 0 };
          tripDistanceInterruptedRef.current = false;
        }
      }

      const nextId = viajeEnCurso?.id || null;
      if (previousViajeIdRef.current !== nextId) {
        const nextAviso = Boolean(viajeEnCurso?.avisoLlegandoEnviado);
        avisoLlegandoEnviadoRef.current = nextAviso;
        setAvisoLlegandoEnviado(nextAviso);
      } else if (viajeEnCurso?.avisoLlegandoEnviado) {
        avisoLlegandoEnviadoRef.current = true;
        setAvisoLlegandoEnviado(true);
      }

      previousViajeIdRef.current = nextId;
      viajeActualRef.current = viajeEnCurso || null;
      setViajeActual(viajeEnCurso || null);

      const puedeMostrarOfertaEncadenada = Boolean(
        viajeEnCurso && viajeEnCurso.estado === 'EN_CURSO' && !dataEstado?.viajeEnColaEncadenado
      );

      if (viajeEnCurso && !puedeMostrarOfertaEncadenada) {
        setAlertaViaje(null);
        return;
      }

      if (Array.isArray(viajesDisponibles)) {
        let rechazadosActuales = viajesRechazadosRef.current;
        try {
          const saved = sessionStorage.getItem('chofer_viajes_rechazados');
          if (saved) rechazadosActuales = JSON.parse(saved);
        } catch {}

        // Show incoming trips if driver is online OR if trip was directly assigned (even while offline!)
        const elegibles = viajesDisponibles.filter((v) => {
          if (rechazadosActuales.includes(v.id)) return false;
          const esAsignadoDirecto =
            v.motivoOferta === 'ASIGNADO_DIRECTO' || Boolean(v.asignadoPorRol);
          return activoActual || esAsignadoDirecto;
        });

        const siguienteViaje = elegibles[0] || null;
        if (siguienteViaje) {
          setAlertaViaje(siguienteViaje);
          if (lastAlertedIdRef.current !== siguienteViaje.id) {
            lastAlertedIdRef.current = siguienteViaje.id;
            const esDuenio = siguienteViaje.asignadoPorRol === 'DUENIO';
            toast(
              siguienteViaje.motivoOferta === 'ENCADENADO' || siguienteViaje.esEncadenado
                ? '🔗 ¡Próximo viaje cercano en cola disponible!'
                : esDuenio
                ? '👑 ¡Viaje asignado por el Dueño!'
                : siguienteViaje.motivoOferta === 'ASIGNADO_DIRECTO'
                ? '🎯 ¡Viaje asignado por Coordinación!'
                : '¡Nueva solicitud de viaje disponible!',
              { icon: esDuenio ? '👑' : '🚕', duration: 6000 }
            );
            reproducirAlertaViajeEntrante();

            if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
              try {
                new Notification(
                  esDuenio ? '👑 ¡Viaje asignado por el Dueño!' : '🚕 ¡Nuevo viaje disponible!',
                  {
                    body: esDuenio
                      ? 'Tocá para aceptar el viaje asignado por el dueño.'
                      : `Turno #${siguienteViaje.puestoTabla || 1} en la Tabla. Tocá para aceptar el viaje.`,
                    icon: '/pwa-chofer-192x192.png',
                    tag: `oferta-viaje-${siguienteViaje.id}`,
                  }
                );
              } catch {}
            }
          }
        } else {
          setAlertaViaje(null);
        }
      } else {
        setAlertaViaje(null);
      }
    },
    [updateUser, setIsActiveState, reproducirAlertaViajeEntrante]
  );

  useEffect(() => {
    sincronizarEstadoRef.current = sincronizarEstado;
  }, [sincronizarEstado]);

  // Initial load on mount (always syncs regardless of online status so offline-assigned trips appear)
  useEffect(() => {
    if (!user || user.rol !== 'CHOFER') {
      setLoadingEstado(false);
      return;
    }

    const init = async () => {
      try {
        const savedLocal = localStorage.getItem('chofer_isActive');
        const res = await choferExtraService.getMiEstado(user.chofer?.id);

        if (res.success && res.data) {
          if (res.data.chofer) {
            choferDataRef.current = res.data.chofer;
            setChoferData(res.data.chofer);
          }
          const dbOnline = Boolean(res.data.chofer?.isOnline);
          const localOnline = savedLocal !== null ? Boolean(JSON.parse(savedLocal)) : dbOnline;

          if (localOnline && !dbOnline) {
            await choferService.updateOnlineStatus(true, user.chofer?.id);
          }

          const effectiveOnline = localOnline || dbOnline;
          setIsActiveState(effectiveOnline);

          if (res.data.documentacion) {
            setDocumentacionResumen(res.data.documentacion);
          }

          await sincronizarEstado(effectiveOnline);
        } else {
          setLoadingEstado(false);
        }
      } finally {
        setEstadoInicializado(true);
        setLoadingEstado(false);
      }
    };

    init();
  }, [user?.id, user?.rol, setIsActiveState]);

  // Continuous 8s backup polling EVEN WHEN OFFLINE so direct-assigned trips surface on any /chofer/* screen
  useEffect(() => {
    if (!user || user.rol !== 'CHOFER') return;

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      sincronizarEstadoRef.current?.();
    }, 8000);

    return () => clearInterval(interval);
  }, [user?.id, user?.rol]);

  // Visibility, background/close audit & focus resume
  useEffect(() => {
    const sendAppEventKeepalive = (action: string, extra?: Record<string, any>) => {
      try {
        const chofer = choferDataRef.current || userRef.current?.chofer;
        if (!chofer || !isActiveRef.current) return;
        const token =
          sessionStorage.getItem('interno_accessToken') ||
          localStorage.getItem('interno_accessToken');
        if (!token) return;
        const trip = viajeActualRef.current;
        const payload = {
          action,
          details: {
            choferId: chofer.id,
            numeroChofer: chofer.numeroChofer || '',
            choferNombre: `${chofer.nombre || ''} ${chofer.apellido || ''}`.trim(),
            remiseriaId: chofer.remiseriaId,
            enViaje: Boolean(trip),
            viajeId: trip?.id || null,
            viajeEstado: trip?.estado || null,
            lat: lastCoordsRef.current?.[0] ?? null,
            lng: lastCoordsRef.current?.[1] ?? null,
            timestamp: new Date().toISOString(),
            ...extra,
          },
        };
        fetch(`${getApiBaseUrl()}/app-usage/track`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
          keepalive: true,
        }).catch(() => {});
      } catch {}
    };

    const handleResume = () => {
      if (document.visibilityState === 'hidden') {
        if (isActiveRef.current) {
          hiddenAtRef.current = Date.now();
          if (backgroundTimerRef.current) clearTimeout(backgroundTimerRef.current);
          backgroundTimerRef.current = setTimeout(() => {
            if (document.visibilityState === 'hidden' && isActiveRef.current) {
              if (!bgWatcherActiveRef.current && viajeActualRef.current?.estado === 'EN_CURSO') {
                tripDistanceInterruptedRef.current = true;
              }
              sendAppEventKeepalive('CHOFER_APP_SEGUNDO_PLANO_EN_TURNO');
            }
          }, 15000);
        }
        return;
      }

      if (document.visibilityState === 'visible') {
        if (backgroundTimerRef.current) {
          clearTimeout(backgroundTimerRef.current);
          backgroundTimerRef.current = null;
        }
        if (hiddenAtRef.current && isActiveRef.current) {
          const secs = Math.round((Date.now() - hiddenAtRef.current) / 1000);
          hiddenAtRef.current = null;
          if (secs >= 10) {
            if (!bgWatcherActiveRef.current && viajeActualRef.current?.estado === 'EN_CURSO') {
              tripDistanceInterruptedRef.current = true;
            }
            sendAppEventKeepalive('CHOFER_APP_REABIERTA_EN_TURNO', { duracionSegundos: secs });
          }
        } else {
          hiddenAtRef.current = null;
        }
        if (isActiveRef.current && wakeLockEnabledRef.current) {
          solicitarWakeLock();
        }
        sincronizarEstadoRef.current?.();
        refrescarYEnviarGpsActual();
      }
    };
    const handleFocus = () => {
      sincronizarEstadoRef.current?.();
      refrescarYEnviarGpsActual();
    };
    const handlePageHide = () => {
      if (!isActiveRef.current) return;
      if (viajeActualRef.current?.estado === 'EN_CURSO') {
        tripDistanceInterruptedRef.current = true;
        try {
          localStorage.setItem(
            `chofer_trip_dist_${viajeActualRef.current.id}`,
            JSON.stringify({
              con: tripDistanceRef.current.con,
              sin: tripDistanceRef.current.sin,
              interrupted: true,
            })
          );
        } catch {}
      }
      sendAppEventKeepalive('CHOFER_APP_CERRADA_EN_TURNO', { reason: 'pagehide' });
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handleFocus);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      if (backgroundTimerRef.current) clearTimeout(backgroundTimerRef.current);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handleFocus);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [solicitarWakeLock, refrescarYEnviarGpsActual]);

  // Network online/offline resilience
  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      toast.success('Conexión a internet restablecida.');
      const bCon = offlineKmBufferRef.current.con;
      const bSin = offlineKmBufferRef.current.sin;
      if (bCon > 0 || bSin > 0) {
        choferService
          .actualizarKmTurno({
            kmConPasajeroDelta: bCon,
            kmSinPasajeroDelta: bSin,
            choferId: choferIdRef.current,
          })
          .then(() => {
            offlineKmBufferRef.current = { con: 0, sin: 0 };
          })
          .catch(() => {});
      }
      sincronizarEstadoRef.current?.();
    };
    const handleOffline = () => {
      setIsOffline(true);
      toast.error('Sin conexión a internet. Guardando recorrido en búfer local...', {
        id: 'offline-toast',
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    if (typeof window !== 'undefined') {
      setIsOffline(!navigator.onLine);
    }
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // ==========================================
  // SOCKET.IO PERSISTENT CONNECTION ACROSS ALL /chofer/* SCREENS
  // ==========================================
  const resolvedRemiseriaId = choferData?.remiseriaId || user?.chofer?.remiseriaId;

  useEffect(() => {
    if (!resolvedRemiseriaId || user?.rol !== 'CHOFER') return;

    const socketUrl = getSocketUrl();
    const socket = io(socketUrl, {
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 10000,
      timeout: 15000,
    });
    socketRef.current = socket;

    const joinAndSync = () => {
      socket.emit('join_room', { remiseriaId: resolvedRemiseriaId });
      const choferSesion = choferDataRef.current || userRef.current?.chofer;
      if (choferSesion?.id) {
        socket.emit('registrar_chofer_sesion', {
          choferId: choferSesion.id,
          remiseriaId: resolvedRemiseriaId,
          vehiculoId: choferSesion.vehiculoId || null,
        });
      }
      // Re-emit latest GPS on socket connect/reconnect when online, then force a fresh GPS fix
      if (isActiveRef.current && lastCoordsRef.current) {
        const [lat, lon] = lastCoordsRef.current;
        const chofer = choferDataRef.current || userRef.current?.chofer;
        if (chofer) {
          socket.emit('actualizar_gps', {
            choferId: chofer.id,
            vehiculoId: chofer.vehiculoId || null,
            remiseriaId: resolvedRemiseriaId,
            choferNombre: `${chofer.nombre || ''} ${chofer.apellido || ''}`.trim(),
            lat,
            lng: lon,
            estado: viajeActualRef.current ? 'en_viaje' : 'disponible',
          });
        }
      }
      refrescarYEnviarGpsActual();
      sincronizarEstadoRef.current?.();
    };

    socket.on('connect', joinAndSync);
    if (socket.connected) {
      joinAndSync();
    }

    const handleNetworkOnline = () => {
      if (!socket.connected) {
        socket.connect();
      }
      sincronizarEstadoRef.current?.();
    };
    window.addEventListener('online', handleNetworkOnline);

    // Instant trip offer / assignment listeners
    socket.on('nuevo_viaje_recibido', () => {
      if (!viajeActualRef.current) {
        sincronizarEstadoRef.current?.();
      }
    });

    // Recordatorio de un viaje asignado por la central que el chofer todavía no respondió
    // (o aviso de que un programado ya aceptado entró en su horario)
    socket.on('oferta_directa_recordatorio', (data: any) => {
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;
      if (!data?.choferId || !myChoferId || data.choferId !== myChoferId) return;
      reproducirAlertaViajeEntranteRef.current?.();
      try {
        navigator.vibrate?.([400, 150, 400]);
      } catch {}
      toast(
        data?.esActivacion
          ? '🚕 Es hora de tu viaje programado: ya figura como tu viaje actual.'
          : '⏰ Tenés un viaje asignado sin responder. Aceptalo o rechazalo.',
        { icon: data?.esActivacion ? '🚕' : '⏰', duration: 7000 }
      );
      sincronizarEstadoRef.current?.();
    });

    // Cobro de una cancelación entre choferes: otro chofer cobró plata mía, o confirmaron una entrega
    socket.on('deuda_cancelacion_actualizada', (data: any) => {
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;
      if (!myChoferId || (data?.choferAcreedorId !== myChoferId && data?.choferCobradorId !== myChoferId)) return;
      if (data.estado === 'COBRADA' && data.choferAcreedorId === myChoferId) {
        try {
          navigator.vibrate?.([300, 120, 300]);
        } catch {}
        toast(
          data.cobradaEnAgencia
            ? '💵 El pasajero pagó en la agencia una cancelación a tu favor. Retirala en la central.'
            : '💵 Otro chofer cobró una cancelación a tu favor. Confirmá cuando te la entregue.',
          { duration: 7000 }
        );
      } else if (data.estado === 'ENTREGADA' && data.choferCobradorId === myChoferId) {
        toast.success('El otro chofer confirmó que le entregaste la plata.', { duration: 5000 });
      }
      window.dispatchEvent(new CustomEvent('deudas_cancelacion_actualizadas'));
    });

    socket.on('viaje_asignado', (data: any) => {
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;
      if (!data?.choferId || (myChoferId && data.choferId === myChoferId)) {
        sincronizarEstadoRef.current?.();
      }
    });

    socket.on('viaje_asignado_directo', (data: any) => {
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;
      if (!data?.choferId || (myChoferId && data.choferId === myChoferId)) {
        sincronizarEstadoRef.current?.();
      }
    });

    socket.on('viaje_cancelado', (data: any) => {
      const cancelledId = data?.viajeId || data?.viaje?.id;
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;

      if (cancelledId) {
        setAlertaViaje((prev) => (prev?.id === cancelledId ? null : prev));
        setViajesProgramados((prev) => prev.filter((v) => v.id !== cancelledId));
      }

      const eraMiViajeActual =
        (viajeActualRef.current && cancelledId && viajeActualRef.current.id === cancelledId) ||
        (myChoferId && data?.viaje?.choferId === myChoferId);

      if (!eraMiViajeActual) return;

      try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextClass) {
          const ctx = new AudioContextClass();
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(440, now);
          osc.frequency.setValueAtTime(880, now + 0.15);
          osc.frequency.setValueAtTime(440, now + 0.3);
          gain.gain.setValueAtTime(0.5, now);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.5);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.5);
        }
      } catch {}

      toast(
        `🚨 ¡VIAJE CANCELADO POR EL CLIENTE!\nMotivo: ${data.motivo || 'No especificado'}.\n${
          data.debeAbonarMinimo
            ? `⚠️ Cliente a menos de 10 cuadras: Corresponde cobrar viaje mínimo de $${data.costoCancelacion}`
            : ''
        }`,
        {
          duration: 10000,
          style: { background: '#991b1b', color: '#fff', fontWeight: 'bold' },
        }
      );
      setViajeActual(null);
      viajeActualRef.current = null;
      previousViajeIdRef.current = null;
      avisoLlegandoEnviadoRef.current = false;
      setAvisoLlegandoEnviado(false);
      tripDistanceRef.current = { con: 0, sin: 0 };
    });

    socket.on('espera_actualizada', (data: any) => {
      if (viajeActualRef.current && data.viajeId === viajeActualRef.current.id) {
        setViajeActual((prev) =>
          prev
            ? {
                ...prev,
                enEspera: data.enEspera,
                inicioEsperaActual: data.inicioEsperaActual,
                tiempoEsperaSegundos: data.tiempoEsperaSegundos,
                costoEspera: data.costoEspera,
                precio: data.nuevoPrecio || prev.precio,
              }
            : prev
        );
      }
    });

    socket.on('parada_agregada', (data: any) => {
      if (viajeActualRef.current && data.viajeId === viajeActualRef.current.id) {
        setViajeActual((prev) =>
          prev
            ? {
                ...prev,
                paradas: data.paradas,
                precio: data.nuevoPrecio || prev.precio,
              }
            : prev
        );
        toast(`📍 Parada intermedia añadida: ${data.nuevaParada?.direccion || ''}`, {
          icon: '📍',
          duration: 5000,
        });
      }
    });

    socket.on('parada_virtual_actualizada', () => {
      cargarEstadoParadaVirtual();
    });

    socket.on('viaje_estado_actualizado', (data: any) => {
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;
      if (data?.viaje && myChoferId && data.viaje.choferId === myChoferId) {
        if ((data.viaje.artEmpresaId || data.esProgramadoArt) && (data.estado === 'ACEPTADO' || data.estado === 'PENDIENTE')) {
          setViajesProgramados((prev) => {
            const yaExiste = prev.some((v) => v.id === data.viaje.id);
            if (yaExiste) {
              return prev.map((v) => (v.id === data.viaje.id ? data.viaje : v));
            }
            return [data.viaje, ...prev];
          });
          return;
        }

        if (['ACEPTADO', 'EN_CAMINO', 'EN_CURSO'].includes(data.estado)) {
          acceptedAtRef.current = Date.now();
          if (previousViajeIdRef.current !== data.viaje.id) {
            const nextAviso = Boolean(data.viaje.avisoLlegandoEnviado);
            avisoLlegandoEnviadoRef.current = nextAviso;
            setAvisoLlegandoEnviado(nextAviso);
          } else if (data.viaje.avisoLlegandoEnviado) {
            avisoLlegandoEnviadoRef.current = true;
            setAvisoLlegandoEnviado(true);
          }
          previousViajeIdRef.current = data.viaje.id;
          viajeActualRef.current = data.viaje;
          setViajeActual(data.viaje);
          setAlertaViaje(null);
        }
      }
    });

    socket.on('viaje_retirado_chofer', (data: any) => {
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;
      if (!myChoferId || data?.choferId !== myChoferId) return;

      if (data?.viajeId) {
        setAlertaViaje((prev) => (prev?.id === data.viajeId ? null : prev));
      }

      if (viajeActualRef.current && (!data?.viajeId || viajeActualRef.current.id === data.viajeId)) {
        setViajeActual(null);
        viajeActualRef.current = null;
        previousViajeIdRef.current = null;
        avisoLlegandoEnviadoRef.current = false;
        setAvisoLlegandoEnviado(false);
        tripDistanceRef.current = { con: 0, sin: 0 };
      }

      toast(`🔄 ${data?.motivo || 'El viaje fue reasignado por la central.'}`, {
        duration: 6000,
      });
    });

    socket.on('chofer_desconectado_por_central', (data: any) => {
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;
      if (myChoferId && data?.choferId === myChoferId) {
        setIsActiveState(false);
        setAlertaViaje(null);
        setRechazosConsecutivos(0);
        setParadaVirtualEstado((prev) => ({
          ...prev,
          enParadaVirtual: false,
          puesto: null,
        }));
        toast.error(
          `⛔ ${data?.motivo || 'Fuiste desconectado por la central (fuera de tu turno).'}` ,
          { duration: 8000 }
        );
      }
    });

    socket.on('viaje_programado_art_asignado', (data: any) => {
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;
      if (myChoferId && data.choferId === myChoferId) {
        reproducirAlarmaSalidaArt();
        setAlertaViajeArtProgramado(data);
        const viajeData = data.viaje || {
          id: data.viajeId,
          ...data,
          fecha: data.fecha || data.fechaStr,
        };
        setViajesProgramados((prev) => {
          const yaExiste = prev.some((v) => v.id === viajeData.id);
          if (yaExiste) {
            return prev.map((v) => (v.id === viajeData.id ? viajeData : v));
          }
          return [viajeData, ...prev];
        });
        toast(
          `🏢 ¡NUEVO VIAJE ART EN COLA DE ESPERA!\n🚗 Salida: ${data.horaSalidaChofer} hs | 🏥 Turno: ${data.horaTurno} hs\nPasajero: ${data.clienteNombre}`,
          {
            duration: 9000,
            icon: '🏢',
            style: { background: '#065f46', color: '#fff', fontWeight: 'bold' },
          }
        );
      }
    });

    socket.on('alerta_hora_salida_art', (data: any) => {
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;
      if (myChoferId && data.choferId === myChoferId) {
        const viajeData = data.viaje || data;
        const ultimoAviso = recordatoriosSalidaNotificadosRef.current[viajeData.id] || 0;
        const ahoraMs = Date.now();
        if (ahoraMs >= ultimoAviso) {
          recordatoriosSalidaNotificadosRef.current[viajeData.id] = ahoraMs + 5 * 60 * 1000;
          dispararAlertaSalidaArt(viajeData);
        }
      }
    });

    socket.on('alerta_vencimiento_documentacion', (data: any) => {
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;
      if (myChoferId && data.choferId === myChoferId && data.resumen) {
        setDocumentacionResumen(data.resumen);
        if (data.resumen.tieneAlertas) {
          toast(
            () => (
              <div className="flex items-start gap-2.5">
                <span className="text-xl shrink-0">⚠️</span>
                <div>
                  <p className="font-bold text-xs">Aviso de Documentación</p>
                  <p className="text-[11px] opacity-90">
                    {data.resumen.alertas[0]?.mensaje || 'Tenés documentación próxima a vencer o vencida.'}
                  </p>
                </div>
              </div>
            ),
            { duration: 7000, style: { background: '#0f172a', color: '#fff', border: '1px solid #f59e0b' } }
          );
        }
      }
    });

    socket.on('mensaje_central_chofer', (data: any) => {
      const myChoferId = choferIdRef.current || userRef.current?.chofer?.id;
      const esParaMi =
        Boolean(data?.todos) ||
        (Boolean(myChoferId) && Array.isArray(data?.choferIds) && data.choferIds.includes(myChoferId));
      if (!esParaMi || !data?.mensaje) return;

      reproducirAlarmaSalidaArt();
      setMensajeCentral({
        id: String(data.id || Date.now()),
        mensaje: String(data.mensaje),
        remitenteNombre: data.remitenteNombre || 'Central',
        fecha: data.fecha || new Date().toISOString(),
      });
      toast(`📢 ${data.remitenteNombre || 'Central'}: ${data.mensaje}`, {
        duration: 8000,
        style: { background: '#1e293b', color: '#fff', border: '1px solid #38bdf8' },
      });
    });

    return () => {
      window.removeEventListener('online', handleNetworkOnline);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [
    resolvedRemiseriaId,
    user?.rol,
    cargarEstadoParadaVirtual,
    dispararAlertaSalidaArt,
    reproducirAlarmaSalidaArt,
    setIsActiveState,
    refrescarYEnviarGpsActual,
  ]);

  // ==========================================
  // GPS WATCHPOSITION + BACKGROUND GEOLOCATION + ODOMETRY + AUTO-ARRIVAL + WAIT-IN-MOTION
  // ==========================================
  const procesarCoordenadaGps = useCallback(
    (
      lat: number,
      lon: number,
      accuracy?: number | null,
      speedMsInput?: number | null,
      headingDegInput?: number | null
    ) => {
      setLatestCoords({
        lat,
        lon,
        speedMs: speedMsInput ?? null,
        heading: headingDegInput ?? null,
      });

      const gpsPrecisionOdometro = accuracy == null || accuracy <= 65;
      const nowMs = Date.now();

      if (isActiveRef.current && gpsPrecisionOdometro) {
        const prevOdo = lastOdometerCoordsRef.current;
        if (!prevOdo || nowMs - prevOdo.time > 60000) {
          // Primer punto confiable o reanudación tras >60s sin señal: fijar ancla sin sumar salto
          lastOdometerCoordsRef.current = { lat, lon, time: nowMs };
        } else {
          const deltaKm = calcularDistanciaKm(prevOdo.lat, prevOdo.lon, lat, lon);
          const elapsedSec = Math.max(0.5, (nowMs - prevOdo.time) / 1000);
          const impliedSpeedKmh = (deltaKm / elapsedSec) * 3600;
          const estaQuietoSegunGps =
            speedMsInput != null && Number.isFinite(speedMsInput) && speedMsInput >= 0 && speedMsInput < 0.7;

          // Filtrar deriva estacionaria (<35m cuando velocidad GPS <2.5 km/h) y saltos irreales (>160 km/h o >2.5 km)
          const esMovimientoReal =
            deltaKm >= 0.02 &&
            deltaKm <= 2.5 &&
            impliedSpeedKmh <= 160 &&
            !(estaQuietoSegunGps && deltaKm < 0.035);

          if (esMovimientoReal) {
            lastOdometerCoordsRef.current = { lat, lon, time: nowMs };
            const viaje = viajeActualRef.current;
            const esConPasajero = viaje && viaje.estado === 'EN_CURSO';

            if (esConPasajero) {
              setKmConPasajero((prev) => Number((prev + deltaKm).toFixed(2)));
              pendingDeltaRef.current.con += deltaKm;
              tripDistanceRef.current.con += deltaKm;
              if (viaje?.id) {
                try {
                  localStorage.setItem(
                    `chofer_trip_dist_${viaje.id}`,
                    JSON.stringify({
                      con: tripDistanceRef.current.con,
                      sin: tripDistanceRef.current.sin,
                      interrupted: tripDistanceInterruptedRef.current,
                    })
                  );
                } catch {}
              }
            } else {
              setKmSinPasajero((prev) => Number((prev + deltaKm).toFixed(2)));
              pendingDeltaRef.current.sin += deltaKm;
              tripDistanceRef.current.sin += deltaKm;
            }

            setKmTotalConectado((prev) => Number((prev + deltaKm).toFixed(2)));
          }
        }
      }

      lastCoordsRef.current = [lat, lon];

      const gpsConfiable = accuracy == null || accuracy <= 100;
      const activeTrip = viajeActualRef.current;

      // === AUTO-ARRIVAL PROXIMITY ALERTS (~400m & ~100m) ===
      if (activeTrip && activeTrip.estado === 'ACEPTADO' && gpsConfiable) {
        const origCoords = extractCoordsFromLocation(activeTrip.origen, activeTrip.origenDetallado);
        if (origCoords) {
          const distKm = calcularDistanciaKm(lat, lon, origCoords.lat, origCoords.lng);
          const tripId = activeTrip.id;

          if (distKm <= 0.1) {
            if (!autoEnPuertaSentIdsRef.current.has(tripId)) {
              autoEnPuertaSentIdsRef.current.add(tripId);
              autoLlegandoSentIdsRef.current.add(tripId);
              choferService
                .actualizarEstadoViaje(tripId, 'EN_CAMINO')
                .then((res) => {
                  if (res.success && res.data) {
                    acceptedAtRef.current = Date.now();
                    previousViajeIdRef.current = res.data.id;
                    viajeActualRef.current = res.data;
                    setViajeActual(res.data);
                    setAvisoLlegandoEnviado(true);
                    toast.success(
                      '📍 Llegaste a la puerta (~100m): avisamos automáticamente al pasajero.',
                      { duration: 5000 }
                    );
                  } else {
                    autoEnPuertaSentIdsRef.current.delete(tripId);
                  }
                })
                .catch(() => {
                  autoEnPuertaSentIdsRef.current.delete(tripId);
                });
            }
          } else if (distKm <= 0.4) {
            if (
              !autoLlegandoSentIdsRef.current.has(tripId) &&
              !activeTrip.avisoLlegandoEnviado &&
              !avisoLlegandoEnviadoRef.current
            ) {
              autoLlegandoSentIdsRef.current.add(tripId);
              choferService
                .avisarLlegando(tripId)
                .then((res) => {
                  if (res.success) {
                    setAvisoLlegandoEnviado(true);
                    avisoLlegandoEnviadoRef.current = true;
                    toast.success(
                      '🚕 A ~400m del origen: avisamos automáticamente que estás llegando.',
                      { duration: 5000 }
                    );
                  } else {
                    autoLlegandoSentIdsRef.current.delete(tripId);
                  }
                })
                .catch(() => {
                  autoLlegandoSentIdsRef.current.delete(tripId);
                });
            }
          }
        }
      }

      // Guardar última velocidad GPS en km/h (solo si la lectura es confiable; si no hay dato, limpiar para no arrastrar valor viejo)
      const rawSpeedMs =
        gpsConfiable &&
        typeof speedMsInput === 'number' &&
        !Number.isNaN(speedMsInput) &&
        speedMsInput >= 0
          ? speedMsInput
          : null;
      if (rawSpeedMs !== null) {
        const kmh = Math.round(rawSpeedMs * 3.6);
        lastSpeedKmhRef.current = kmh < 3 ? 0 : Math.min(160, kmh);
      } else {
        lastSpeedKmhRef.current = null;
      }

      // === WAIT IN MOTION ALERT + AUTO-PAUSE ===
      const viajeEnEspera = viajeActualRef.current;
      if (viajeEnEspera && viajeEnEspera.enEspera && gpsConfiable) {
        if (!esperaAnchorCoordsRef.current) {
          esperaAnchorCoordsRef.current = [lat, lon];
        } else {
          const [anchorLat, anchorLon] = esperaAnchorCoordsRef.current;
          const distDesdeEsperaM = Math.round(
            calcularDistanciaKm(anchorLat, anchorLon, lat, lon) * 1000
          );
          const speedMs =
            typeof speedMsInput === 'number' && !Number.isNaN(speedMsInput) && speedMsInput >= 0
              ? speedMsInput
              : null;
          const speedKmh = speedMs !== null ? Math.round(speedMs * 3.6) : null;
          const ahoraMs = Date.now();

          if (distDesdeEsperaM < 5000) {
            if (speedKmh !== null && speedKmh >= 12 && distDesdeEsperaM >= 30) {
              if (!esperaMovingStartAtRef.current) esperaMovingStartAtRef.current = ahoraMs;
            } else {
              esperaMovingStartAtRef.current = null;
            }
            const velocidadSostenida =
              esperaMovingStartAtRef.current !== null &&
              ahoraMs - esperaMovingStartAtRef.current >= 5000;

            if (distDesdeEsperaM >= 200 && !esperaAutoPausingRef.current) {
              esperaAutoPausingRef.current = true;
              reproducirAlertaEsperaMovimiento(true);
              choferService
                .controlarEspera(viajeEnEspera.id, 'PAUSAR')
                .then((res) => {
                  if (res.success && res.data) {
                    setViajeActual((prev) =>
                      prev && prev.id === viajeEnEspera.id
                        ? {
                            ...prev,
                            enEspera: res.data.enEspera,
                            inicioEsperaActual: res.data.inicioEsperaActual,
                            tiempoEsperaSegundos: res.data.tiempoEsperaSegundos,
                            costoEspera: res.data.costoEspera,
                            precio: res.data.precioTotal || prev.precio,
                          }
                        : prev
                    );
                    setAlertaEsperaMovimiento(null);
                    esperaAnchorCoordsRef.current = null;
                    toast(
                      `Espera pausada automáticamente: el auto avanzó ${distDesdeEsperaM} m.`,
                      { icon: '⏸️', duration: 8000, id: 'espera-auto-pausa' }
                    );
                  } else {
                    esperaAutoPausingRef.current = false;
                  }
                })
                .catch(() => {
                  esperaAutoPausingRef.current = false;
                });
            } else if (distDesdeEsperaM >= 80 || velocidadSostenida) {
              setAlertaEsperaMovimiento({
                distanciaMetros: distDesdeEsperaM,
                velocidadKmh: speedKmh,
              });
              if (ahoraMs - esperaLastAlertAtRef.current >= 15000) {
                esperaLastAlertAtRef.current = ahoraMs;
                reproducirAlertaEsperaMovimiento(false);
                toast(
                  `¡Tenés la ESPERA activa y el auto está circulando (${distDesdeEsperaM} m)!`,
                  { icon: '⚠️', duration: 6000, id: 'espera-en-movimiento' }
                );
              }
            }
          }
        }
      }

      // === PARADA VIRTUAL AUTO-ENROLL ===
      if (
        isActiveRef.current &&
        !viajeActualRef.current &&
        !enPausaRef.current &&
        !actionLoadingRef.current &&
        Date.now() - acceptedAtRef.current > 10000
      ) {
        if (!paradaVirtualRef.current.enParadaVirtual) {
          paradaVirtualRef.current.enParadaVirtual = true;
          choferService.anotarseParadaVirtual(choferIdRef.current).catch(() => {});
        }
      }

      // === EMIT LIVE GPS TO COORDINATOR ===
      const ahora = Date.now();
      if (isActiveRef.current && ahora - lastGpsEmitRef.current >= 3000) {
        lastGpsEmitRef.current = ahora;
        emitirUbicacionGps(lat, lon);
      }
    },
    [emitirUbicacionGps, reproducirAlertaEsperaMovimiento]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) return;
    if (!user || user.rol !== 'CHOFER' || !isActive || isRastreoNativoDisponible()) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (bgWatcherActiveRef.current) return;
        procesarCoordenadaGps(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          pos.coords.speed,
          pos.coords.heading
        );
      },
      (err) => {
        if (bgWatcherActiveRef.current) return;
        console.warn('GPS chofer aviso:', err.message);
        if (err.code === 1) {
          toast.error(
            'Por favor habilitá el permiso de ubicación en tu navegador para reportar tu posición en el mapa.',
            { id: 'gps-perm-error' }
          );
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [user?.id, user?.rol, isActive, procesarCoordenadaGps]);

  // APK 1.0.4+: rastreo con servicio nativo propio. Envía la ubicación al servidor aunque
  // el chofer cierre la app, y se apaga al desconectarse.
  useEffect(() => {
    if (!isRastreoNativoDisponible() || user?.rol !== 'CHOFER' || !estadoInicializado) return;
    if (isActive) {
      iniciarRastreoNativo().then((ok) => {
        rastreoNativoActivoRef.current = ok;
      });
    } else {
      rastreoNativoActivoRef.current = false;
      detenerRastreoNativo();
    }
  }, [user?.id, user?.rol, isActive, estadoInicializado]);

  // Mientras la app está abierta, las ubicaciones del servicio alimentan la lógica del viaje
  useEffect(() => {
    if (!isRastreoNativoDisponible() || user?.rol !== 'CHOFER' || !isActive) return;
    let cancelado = false;
    let dejarDeEscuchar = () => {};
    escucharUbicacionNativa((loc) => {
      if (Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)) {
        procesarCoordenadaGps(
          loc.latitude,
          loc.longitude,
          loc.accuracy ?? null,
          loc.speed ?? null,
          (loc as any).heading ?? (loc as any).bearing ?? null
        );
      }
    }).then((quitar) => {
      if (cancelado) quitar();
      else dejarDeEscuchar = quitar;
    });
    return () => {
      cancelado = true;
      dejarDeEscuchar();
    };
  }, [user?.id, user?.rol, isActive, procesarCoordenadaGps]);

  // APK anteriores a 1.0.4: plugin BackgroundGeolocation (se corta al cerrar la app)
  useEffect(() => {
    const cap = getCapacitorRuntime();
    if (!cap || !user || user.rol !== 'CHOFER' || !isActive || isRastreoNativoDisponible()) {
      return;
    }

    const bgPlugin =
      cap.Plugins?.BackgroundGeolocation ||
      (typeof cap.registerPlugin === 'function'
        ? cap.registerPlugin('BackgroundGeolocation')
        : null);

    if (!bgPlugin || typeof bgPlugin.addWatcher !== 'function') {
      return;
    }

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const removeWatcherById = (id: string | null) => {
      if (!id) return;
      bgWatcherActiveRef.current = false;
      if (bgWatcherIdRef.current === id) {
        bgWatcherIdRef.current = null;
      }
      try {
        Promise.resolve(bgPlugin.removeWatcher({ id })).catch(() => {});
      } catch {}
    };

    const startNativeWatcher = (attempt = 0) => {
      if (cancelled) return;
      try {
        // Nota: en Android via window.Capacitor.Plugins, addWatcher usa nativeCallback
        // y retorna el callbackId (string) en lugar de Promise. Promise.resolve normaliza ambos casos.
        const rawResult = bgPlugin.addWatcher(
          {
            backgroundTitle: 'Remises Bruno · Turno activo',
            backgroundMessage: 'Ubicación activa en segundo plano para viajes y mapa.',
            requestPermissions: true,
            stale: false,
            distanceFilter: 5,
          },
          (location: any, error: any) => {
            if (cancelled) return;
            if (error) {
              if (error.code === 'NOT_AUTHORIZED') {
                toast.error(
                  'Habilitá el permiso de ubicación "Permitir todo el tiempo" para mantener el mapa activo en segundo plano.',
                  { id: 'cap-bg-gps-perm', duration: 8000 }
                );
                return;
              }
              if (
                attempt < 2 &&
                typeof error.message === 'string' &&
                error.message.toLowerCase().includes('service not running')
              ) {
                if (bgWatcherIdRef.current) {
                  removeWatcherById(bgWatcherIdRef.current);
                }
                retryTimer = setTimeout(() => startNativeWatcher(attempt + 1), 1500);
              }
              return;
            }
            if (
              location &&
              Number.isFinite(location.latitude) &&
              Number.isFinite(location.longitude)
            ) {
              procesarCoordenadaGps(
                location.latitude,
                location.longitude,
                location.accuracy ?? null,
                location.speed ?? null,
                location.bearing ?? location.heading ?? null
              );
            }
          }
        );

        Promise.resolve(rawResult)
          .then((watcherId: any) => {
            if (typeof watcherId !== 'string' || !watcherId) return;
            if (cancelled) {
              removeWatcherById(watcherId);
              return;
            }
            bgWatcherIdRef.current = watcherId;
            bgWatcherActiveRef.current = true;
          })
          .catch((err: any) => {
            console.warn('No se pudo iniciar BackgroundGeolocation nativo:', err);
          });
      } catch (err) {
        console.warn('Error al invocar BackgroundGeolocation.addWatcher:', err);
      }
    };

    startNativeWatcher(0);

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      removeWatcherById(bgWatcherIdRef.current);
    };
  }, [getCapacitorRuntime, user?.id, user?.rol, isActive, procesarCoordenadaGps]);

  // Reset wait anchor when wait toggles off
  useEffect(() => {
    if (viajeActual?.enEspera) {
      if (!esperaAnchorCoordsRef.current && lastCoordsRef.current) {
        esperaAnchorCoordsRef.current = [...lastCoordsRef.current];
      }
      esperaAutoPausingRef.current = false;
    } else {
      esperaAnchorCoordsRef.current = null;
      esperaLastAlertAtRef.current = 0;
      esperaMovingStartAtRef.current = null;
      esperaAutoPausingRef.current = false;
      setAlertaEsperaMovimiento(null);
    }
  }, [viajeActual?.id, viajeActual?.enEspera]);

  // Sync accumulated odometry deltas every 25s
  useEffect(() => {
    if (!isActive || !user || user.rol !== 'CHOFER') return;

    const syncInterval = setInterval(async () => {
      const deltaCon = pendingDeltaRef.current.con;
      const deltaSin = pendingDeltaRef.current.sin;

      if (deltaCon > 0 || deltaSin > 0) {
        pendingDeltaRef.current = { con: 0, sin: 0 };
        try {
          await choferService.actualizarKmTurno({
            kmConPasajeroDelta: deltaCon,
            kmSinPasajeroDelta: deltaSin,
            choferId: choferIdRef.current,
          });
        } catch {
          pendingDeltaRef.current.con += deltaCon;
          pendingDeltaRef.current.sin += deltaSin;
        }
      }
    }, 25000);

    return () => clearInterval(syncInterval);
  }, [isActive, user?.id, user?.rol]);

  // ==========================================
  // TRIP ACCEPT / REJECT / START ART ACTIONS
  // ==========================================
  const aceptarViaje = useCallback(async () => {
    if (!alertaViaje || actionLoadingRef.current) return;

    if (String(alertaViaje.id).startsWith('viaje-test')) {
      const testTrip = { ...(alertaViaje as any), estado: 'ACEPTADO' };
      previousViajeIdRef.current = testTrip.id;
      viajeActualRef.current = testTrip;
      avisoLlegandoEnviadoRef.current = false;
      setAvisoLlegandoEnviado(false);
      setViajeActual(testTrip);
      setAlertaViaje(null);
      tripDistanceRef.current = { con: 0, sin: 0 };
      toast.success('¡Viaje aceptado!');
      void anunciarRecorridoViajeAceptado(testTrip, 'normal');
      navigateToTripScreenIfNeeded();
      return;
    }

    setActionLoading(true);
    actionLoadingRef.current = true;
    try {
      const res = await choferService.aceptarViaje(alertaViaje.id, choferIdRef.current);
      if (res.success && res.data && ((res as any).esProgramado || res.data?.esProgramado)) {
        // Viaje programado: queda confirmado en "Viajes asignados"; el chofer sigue disponible
        setAlertaViaje(null);
        setRechazosConsecutivos(0);
        toast.success(res.message || 'Viaje programado confirmado.', { duration: 6000 });
        void anunciarRecorridoViajeAceptado(res.data, 'programado');
        actionLoadingRef.current = false;
        await sincronizarEstado();
        return;
      }
      if (res.success && res.data) {
        const esEncadenado = Boolean((res as any).esViajeEncadenado || res.data?.esViajeEncadenado);
        setAlertaViaje(null);
        setRechazosConsecutivos(0);
        setModalConfirmarRechazoOpen(false);
        setViajeEnColaTabla(null);

        if (!isActiveRef.current) {
          setIsActiveState(true);
        }

        if (esEncadenado) {
          setViajeEnColaEncadenado(res.data);
          toast.success(
            '🔗 ¡Siguiente viaje cargado en cola! Se activará automáticamente al finalizar el actual.'
          );
          void anunciarRecorridoViajeAceptado(res.data, 'encadenado');
        } else {
          acceptedAtRef.current = Date.now();
          previousViajeIdRef.current = res.data.id;
          viajeActualRef.current = res.data;
          const nextAviso = Boolean(res.data.avisoLlegandoEnviado);
          avisoLlegandoEnviadoRef.current = nextAviso;
          setAvisoLlegandoEnviado(nextAviso);
          tripDistanceRef.current = { con: 0, sin: 0 };
          setViajeActual(res.data);
          setParadaVirtualEstado((prev) => ({
            ...prev,
            enParadaVirtual: false,
            puesto: null,
          }));
          if (lastCoordsRef.current) {
            emitirUbicacionGps(lastCoordsRef.current[0], lastCoordsRef.current[1], 'en_viaje');
          }
          toast.success('¡Viaje aceptado! Dirígete al punto de origen.');
          void anunciarRecorridoViajeAceptado(res.data, 'normal');
          navigateToTripScreenIfNeeded();
        }
      } else {
        toast.error(res.message || 'No se pudo aceptar el viaje');
        setAlertaViaje(null);
        actionLoadingRef.current = false;
        await sincronizarEstado();
      }
    } finally {
      actionLoadingRef.current = false;
      setActionLoading(false);
    }
  }, [alertaViaje, emitirUbicacionGps, navigateToTripScreenIfNeeded, setIsActiveState, sincronizarEstado]);

  const rechazarViaje = useCallback(
    async (confirmadoSancion = false) => {
      if (!alertaViaje) return;
      const esAsignacionDirecta = Boolean(alertaViaje.esAsignacionDirecta);

      if (!esAsignacionDirecta && rechazosConsecutivos >= 1 && !confirmadoSancion) {
        setModalConfirmarRechazoOpen(true);
        return;
      }

      setModalConfirmarRechazoOpen(false);
      const viajeId = alertaViaje.id;
      const nuevosRechazados = [...viajesRechazadosRef.current, viajeId];
      setViajesRechazados(nuevosRechazados);
      try {
        sessionStorage.setItem('chofer_viajes_rechazados', JSON.stringify(nuevosRechazados));
      } catch {}
      setAlertaViaje(null);

      try {
        const res: any = await choferService.rechazarViaje(viajeId);
        if (esAsignacionDirecta || res?.esAsignacionDirecta) {
          toast(res?.message || 'Viaje rechazado. Le avisamos a la central.', { icon: '↩️', duration: 5000 });
          await sincronizarEstado();
          return;
        }
        if (res?.sancionAplicada) {
          setRechazosConsecutivos(0);
          toast.error(
            '⚠️ Sanción aplicada: por rechazar 2 viajes seguidos fuiste enviado al último lugar de la lista.',
            { duration: 7000 }
          );
          await sincronizarEstado();
        } else {
          const nuevoConteo =
            typeof res?.rechazosConsecutivos === 'number'
              ? res.rechazosConsecutivos
              : rechazosConsecutivos + 1;
          setRechazosConsecutivos(nuevoConteo);
          toast(
            'Viaje rechazado (1/2). Atención: si rechazás el próximo pasarás al último lugar de la lista.',
            { icon: '⚠️', duration: 5500 }
          );
        }
      } catch {
        toast('Solicitud rechazada. Seguimos buscando viajes...');
      }
    },
    [alertaViaje, rechazosConsecutivos, sincronizarEstado]
  );

  // Aceptar / rechazar un viaje asignado por la central desde la lista "Viajes asignados"
  // (sirve también estando en otro viaje: así el chofer decide sin esperar a quedar libre)
  const responderViajeAsignado = useCallback(
    async (viajeId: string, accion: 'aceptar' | 'rechazar'): Promise<boolean> => {
      if (respondiendoViajeAsignadoId) return false;
      setRespondiendoViajeAsignadoId(viajeId);
      try {
        const res: any =
          accion === 'aceptar'
            ? await choferService.aceptarViaje(viajeId, choferIdRef.current)
            : await choferService.rechazarViaje(viajeId);
        if (!res?.success) {
          toast.error(res?.message || 'No se pudo responder el viaje. Probá de nuevo.');
          await sincronizarEstado();
          return false;
        }
        setAlertaViaje((prev) => (prev?.id === viajeId ? null : prev));
        if (accion === 'aceptar') {
          setRechazosConsecutivos(0);
          toast.success(res.message || 'Viaje aceptado.', { duration: 6000 });
          const viajeVoz =
            res.data || viajesAsignados.find((v) => v.id === viajeId) || null;
          const tipoVoz = res.esProgramado
            ? 'programado'
            : res.esViajeEncadenado
            ? 'encadenado'
            : 'normal';
          void anunciarRecorridoViajeAceptado(viajeVoz, tipoVoz);
        } else {
          toast(res.message || 'Viaje rechazado. Le avisamos a la central.', { icon: '↩️', duration: 5000 });
        }
        await sincronizarEstado();
        if (accion === 'aceptar' && !res.esProgramado && !res.esViajeEncadenado) {
          navigateToTripScreenIfNeeded();
        }
        return true;
      } catch {
        toast.error('No se pudo responder el viaje. Revisá la conexión.');
        return false;
      } finally {
        setRespondiendoViajeAsignadoId(null);
      }
    },
    [respondiendoViajeAsignadoId, viajesAsignados, sincronizarEstado, navigateToTripScreenIfNeeded]
  );

  const iniciarViajeArt = useCallback(
    async (viaje: any) => {
      setActionLoading(true);
      actionLoadingRef.current = true;
      try {
        const res = await choferService.actualizarEstadoViaje(viaje.id, 'EN_CAMINO');
        if (res.success) {
          toast.success('¡Iniciando viaje hacia el origen del pasajero!');
          const nextTrip = res.data?.viaje || res.data || { ...viaje, estado: 'EN_CAMINO' };
          acceptedAtRef.current = Date.now();
          previousViajeIdRef.current = nextTrip.id;
          viajeActualRef.current = nextTrip;
          const nextAviso = Boolean(nextTrip?.avisoLlegandoEnviado);
          avisoLlegandoEnviadoRef.current = nextAviso;
          setAvisoLlegandoEnviado(nextAviso);
          setViajeActual(nextTrip);
          setViajesProgramados((prev) => prev.filter((v) => v.id !== viaje.id));
          navigateToTripScreenIfNeeded();
          await sincronizarEstado(true);
        } else {
          toast.error(res.message || 'Error al iniciar viaje');
        }
      } catch {
        toast.error('Error al conectar con la central');
      } finally {
        actionLoadingRef.current = false;
        setActionLoading(false);
      }
    },
    [navigateToTripScreenIfNeeded, sincronizarEstado]
  );

  const disconnectSocketAndCleanup = useCallback(() => {
    liberarWakeLock();
    if (socketRef.current) {
      try {
        socketRef.current.disconnect();
      } catch {}
      socketRef.current = null;
    }
    setAlertaViaje(null);
    setViajeActual(null);
    viajeActualRef.current = null;
    previousViajeIdRef.current = null;
    avisoLlegandoEnviadoRef.current = false;
    setAvisoLlegandoEnviado(false);
  }, [liberarWakeLock]);

  return (
    <ChoferContext.Provider
      value={{
        choferData,
        loadingEstado,
        estadoInicializado,
        isActive,
        setIsActiveState,
        isOffline,
        viajeActual,
        setViajeActualState: setViajeActual,
        alertaViaje,
        setAlertaViaje,
        viajesProgramados,
        setViajesProgramados,
        viajesAsignados,
        responderViajeAsignado,
        respondiendoViajeAsignadoId,
        reservasPropias,
        setReservasPropias,
        alertaViajeArtProgramado,
        setAlertaViajeArtProgramado,
        alertaRecordatorioSalidaArt,
        setAlertaRecordatorioSalidaArt,
        mensajeCentral,
        cerrarMensajeCentral,
        documentacionResumen,
        turnoActivo,
        kmConPasajero,
        kmSinPasajero,
        kmTotalConectado,
        enPausa,
        setEnPausa,
        motivoPausa,
        setMotivoPausa,
        rechazosConsecutivos,
        setRechazosConsecutivos,
        modalConfirmarRechazoOpen,
        setModalConfirmarRechazoOpen,
        paradaVirtualEstado,
        setParadaVirtualEstado,
        viajeEnColaTabla,
        setViajeEnColaTabla,
        viajeEnColaEncadenado,
        setViajeEnColaEncadenado,
        avisoLlegandoEnviado,
        setAvisoLlegandoEnviado,
        alertaEsperaMovimiento,
        setAlertaEsperaMovimiento,
        actionLoading,
        setActionLoading,
        actionLoadingRef,
        acceptedAtRef,
        previousViajeIdRef,
        choferIdRef,
        lastCoordsRef,
        latestCoords,
        pendingDeltaRef,
        tripDistanceRef,
        tripDistanceInterruptedRef,
        viajeActualRef,
        recordatoriosSalidaNotificadosRef,
        wakeLockEnabled,
        wakeLockActive,
        toggleWakeLockEnabled,
        pushStatus,
        isPushSubscribed,
        subscribingPush,
        handleActivarNotificaciones,
        sincronizarEstado,
        emitirUbicacionGps,
        cargarEstadoParadaVirtual,
        aceptarViaje,
        rechazarViaje,
        iniciarViajeArt,
        disconnectSocketAndCleanup,
      }}
    >
      {children}
    </ChoferContext.Provider>
  );
};
