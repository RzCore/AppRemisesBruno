'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { radarService } from '@/lib/api';
import { configurarRadaresNativos, registrarAlertaRadarNativa } from '@/lib/rastreoNativo';
import {
  actualizarVentanaVelocidad,
  calcularBearing,
  convertirMsAKmh,
  distanciaMetros,
  evaluarRadarEnVivo,
  parsearHeadingValido,
  RADAR_FILTER_CONFIG,
  RadarFiltrable,
  SpeedSample,
} from '@/lib/radarFilter';

export type ModoAlertaRadar = 'ambos' | 'voz' | 'sonido' | 'silencio';

export type RadarChofer = RadarFiltrable;

const STORAGE_MODO_KEY = 'chofer_radares_modo';
const STORAGE_CACHE_KEY = 'chofer_radares_cache_v2';
const RADIO_ALERTA_M = RADAR_FILTER_CONFIG.RADIO_ALERTA_M;
const RADIO_SALIDA_M = RADAR_FILTER_CONFIG.RADIO_SALIDA_M;
const COOLDOWN_RADAR_MS = 90_000;

export let activeAudioCtx: AudioContext | null = null;

export function detenerTonoRadar() {
  if (activeAudioCtx) {
    try {
      activeAudioCtx.close();
    } catch {}
    activeAudioCtx = null;
  }
}

export function reproducirTonoRadar(secuenciaLarga = true) {
  if (typeof window === 'undefined') return;
  try {
    detenerTonoRadar();
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    activeAudioCtx = ctx;

    // Secuencia acelerada (~6.5 s) para "Solo Sonido", o 2 pitidos cortos antes de la voz
    const offsets = secuenciaLarga
      ? [0, 0.75, 1.4, 1.98, 2.5, 2.95, 3.35, 3.7, 4.0, 4.27, 4.51, 4.72, 4.91, 5.08, 5.23, 5.37, 5.5, 5.62, 5.73, 5.83]
      : [0, 0.22];

    offsets.forEach((offset, idx) => {
      const start = ctx.currentTime + offset;
      const dur = secuenciaLarga ? (idx > 12 ? 0.08 : 0.12) : 0.12;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx % 2 === 0 ? 1175 : 1397, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.55, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.01);
    });
  } catch {}
}

function obtenerPluginRastreo(): any | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as any).Capacitor;
  if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
  return (
    cap.Plugins?.RastreoChofer ||
    (typeof cap.registerPlugin === 'function' ? cap.registerPlugin('RastreoChofer') : null)
  );
}

export async function reproducirVozRadar(
  distanciaM: number,
  velocidadMaxima?: number | null,
  conRespaldoSonoro = true
) {
  if (typeof window === 'undefined') return;
  const dist = Math.max(50, Math.round(distanciaM / 50) * 50);
  const vel = velocidadMaxima ? `, máxima ${velocidadMaxima}` : '';
  const mensaje = `Atención, radar a ${dist} metros${vel}`;

  // 1. Si corre en la APK Android con TTS nativo, hablar por Android TextToSpeech
  const plugin = obtenerPluginRastreo();
  if (plugin && typeof plugin.hablar === 'function') {
    try {
      const res = await plugin.hablar({ texto: mensaje });
      if (res?.ok) return;
    } catch {
      // APK vieja sin método hablar(): sigue con WebView / respaldo sonoro
    }
  }

  // 2. Navegador web o WebView con speechSynthesis
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(mensaje);
      u.lang = 'es-AR';
      u.rate = 1.05;
      let empezo = false;
      u.onstart = () => {
        empezo = true;
      };
      window.speechSynthesis.speak(u);
      // En WebView Android muchas veces speechSynthesis no dispara ni error ni audio:
      // si en 450 ms no empezó, disparamos el tono sonoro para que nunca quede mudo.
      if (conRespaldoSonoro) {
        setTimeout(() => {
          if (!empezo && !window.speechSynthesis.speaking) {
            reproducirTonoRadar(true);
          }
        }, 450);
      }
      return;
    } catch {}
  }

  if (conRespaldoSonoro) {
    reproducirTonoRadar(true);
  }
}

export interface LatestCoordsRadarInput {
  lat: number;
  lon: number;
  speedMs?: number | null;
  heading?: number | null;
}

export function useRadaresChofer(latestCoords: LatestCoordsRadarInput | null) {
  const [habilitado, setHabilitado] = useState(false);
  const [radares, setRadares] = useState<RadarChofer[]>([]);
  const [radarCercano, setRadarCercano] = useState<{ radar: RadarChofer; distanciaM: number } | null>(null);
  const [modo, setModoState] = useState<ModoAlertaRadar>('ambos');

  const ultimoAvisoRef = useRef<Map<string, number>>(new Map());
  const prevGeoRef = useRef<{ lat: number; lon: number; time: number } | null>(null);
  const fallbackHeadingRef = useRef<number | null>(null);
  const speedWindowRef = useRef<SpeedSample[]>([]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = localStorage.getItem(STORAGE_MODO_KEY) as ModoAlertaRadar | null;
    if (saved && ['ambos', 'voz', 'sonido', 'silencio'].includes(saved)) {
      setModoState(saved);
    }
  }, []);

  useEffect(() => {
    void configurarRadaresNativos({ habilitado, modo, radares });
  }, [habilitado, modo, radares]);

  const setModo = useCallback((nuevo: ModoAlertaRadar) => {
    setModoState(nuevo);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_MODO_KEY, nuevo);
    }
  }, []);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const res = await radarService.getRadaresChofer();
      if (cancelado) return;
      if (res.success && res.data) {
        if (!res.data.habilitado) {
          setHabilitado(false);
          setRadares([]);
          if (typeof window !== 'undefined') localStorage.removeItem(STORAGE_CACHE_KEY);
          return;
        }
        setHabilitado(true);
        const lista = res.data.radares || [];
        setRadares(lista);
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(lista));
          } catch {}
        }
      } else if (typeof window !== 'undefined') {
        // Respaldo offline si ya tenía radares cacheados
        try {
          const cached = localStorage.getItem(STORAGE_CACHE_KEY);
          if (cached) {
            const lista = JSON.parse(cached);
            if (Array.isArray(lista) && lista.length > 0) {
              setHabilitado(true);
              setRadares(lista);
            }
          }
        } catch {}
      }
    })();
    return () => {
      cancelado = true;
    };
  }, []);

  useEffect(() => {
    if (!habilitado || radares.length === 0 || !latestCoords) {
      setRadarCercano(null);
      return;
    }

    const ahoraMs = Date.now();
    let headingResuelto = parsearHeadingValido(latestCoords.heading);
    let velKmhResuelta = convertirMsAKmh(latestCoords.speedMs);

    // Fallback por delta >= 15 m cuando falten datos nativos de heading o speed
    const prev = prevGeoRef.current;
    if (!prev || ahoraMs - prev.time > 60000) {
      prevGeoRef.current = { lat: latestCoords.lat, lon: latestCoords.lon, time: ahoraMs };
    } else {
      const distDeltaM = distanciaMetros(prev.lat, prev.lon, latestCoords.lat, latestCoords.lon);
      if (distDeltaM >= RADAR_FILTER_CONFIG.FALLBACK_MIN_DELTA_M) {
        const dtSec = Math.max(0.5, (ahoraMs - prev.time) / 1000);
        const calcBearing = calcularBearing(prev.lat, prev.lon, latestCoords.lat, latestCoords.lon);
        const calcVelKmh = (distDeltaM / 1000 / dtSec) * 3600;
        fallbackHeadingRef.current = calcBearing;
        if (headingResuelto === null) {
          headingResuelto = calcBearing;
        }
        if (velKmhResuelta === null && calcVelKmh <= 200) {
          velKmhResuelta = calcVelKmh;
        }
        prevGeoRef.current = { lat: latestCoords.lat, lon: latestCoords.lon, time: ahoraMs };
      } else if (headingResuelto === null) {
        headingResuelto = fallbackHeadingRef.current;
      }
    }

    const { ventana, promedioKmh } = actualizarVentanaVelocidad(
      speedWindowRef.current,
      velKmhResuelta,
      ahoraMs
    );
    speedWindowRef.current = ventana;

    let mejor: { radar: RadarChofer; distanciaM: number } | null = null;
    for (const r of radares) {
      const evalRes = evaluarRadarEnVivo({
        radar: r,
        autoLat: latestCoords.lat,
        autoLon: latestCoords.lon,
        autoHeading: headingResuelto,
        autoVelocidadKmh: velKmhResuelta,
        velocidadSostenidaKmh: promedioKmh,
        radioSalidaM: RADIO_SALIDA_M,
      });
      if (evalRes.pasa && (!mejor || evalRes.distanciaM < mejor.distanciaM)) {
        mejor = { radar: r, distanciaM: evalRes.distanciaM };
      }
    }

    if (!mejor) {
      setRadarCercano(null);
      return;
    }

    setRadarCercano(mejor);

    if (mejor.distanciaM <= RADIO_ALERTA_M) {
      const ahora = Date.now();
      const ultimo = ultimoAvisoRef.current.get(mejor.radar.id) || 0;
      if (ahora - ultimo >= COOLDOWN_RADAR_MS) {
        ultimoAvisoRef.current.set(mejor.radar.id, ahora);
        void registrarAlertaRadarNativa(mejor.radar.id);
        if (modo !== 'silencio') {
          if (modo === 'sonido' || modo === 'ambos') {
            reproducirTonoRadar(modo === 'sonido');
          }
          if (modo === 'voz' || modo === 'ambos') {
            reproducirVozRadar(mejor.distanciaM, mejor.radar.velocidadMaxima);
          }
        }
        // Reportar al backend en segundo plano para registro automático en el panel Admin
        void radarService.registrarAlertaChofer({
          radarId: mejor.radar.id,
          radarNombre: mejor.radar.nombre,
          radarRuta: mejor.radar.ruta ?? null,
          velocidadMaxima: mejor.radar.velocidadMaxima ?? null,
          distanciaMetros: Math.round(mejor.distanciaM),
          modoAlerta: modo,
          latitudChofer: latestCoords.lat,
          longitudChofer: latestCoords.lon,
        });
      }
    }
  }, [habilitado, radares, latestCoords, modo]);

  return {
    habilitado,
    totalRadares: radares.length,
    radarCercano,
    modo,
    setModo,
  };
}
