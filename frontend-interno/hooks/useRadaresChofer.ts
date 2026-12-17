'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { radarService } from '@/lib/api';

export type ModoAlertaRadar = 'ambos' | 'voz' | 'sonido' | 'silencio';

export interface RadarChofer {
  id: string;
  nombre: string;
  ruta?: string | null;
  latitud: number;
  longitud: number;
  velocidadMaxima?: number | null;
}

const STORAGE_MODO_KEY = 'chofer_radares_modo';
const STORAGE_CACHE_KEY = 'chofer_radares_cache';
const RADIO_ALERTA_M = 600;
const RADIO_SALIDA_M = 720;
const COOLDOWN_RADAR_MS = 90_000;

function distanciaMetros(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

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

export function reproducirVozRadar(distanciaM: number, velocidadMaxima?: number | null) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const dist = Math.max(50, Math.round(distanciaM / 50) * 50);
    const vel = velocidadMaxima ? `, máxima ${velocidadMaxima}` : '';
    const u = new SpeechSynthesisUtterance(`Atención, radar a ${dist} metros${vel}`);
    u.lang = 'es-AR';
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch {}
}

export function useRadaresChofer(latestCoords: { lat: number; lon: number } | null) {
  const [habilitado, setHabilitado] = useState(false);
  const [radares, setRadares] = useState<RadarChofer[]>([]);
  const [radarCercano, setRadarCercano] = useState<{ radar: RadarChofer; distanciaM: number } | null>(null);
  const [modo, setModoState] = useState<ModoAlertaRadar>('ambos');

  const ultimoAvisoRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = localStorage.getItem(STORAGE_MODO_KEY) as ModoAlertaRadar | null;
    if (saved && ['ambos', 'voz', 'sonido', 'silencio'].includes(saved)) {
      setModoState(saved);
    }
  }, []);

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

    let mejor: { radar: RadarChofer; distanciaM: number } | null = null;
    for (const r of radares) {
      const d = distanciaMetros(latestCoords.lat, latestCoords.lon, r.latitud, r.longitud);
      if (d <= RADIO_SALIDA_M && (!mejor || d < mejor.distanciaM)) {
        mejor = { radar: r, distanciaM: d };
      }
    }

    if (!mejor) {
      setRadarCercano(null);
      return;
    }

    setRadarCercano(mejor);

    if (mejor.distanciaM <= RADIO_ALERTA_M && modo !== 'silencio') {
      const ahora = Date.now();
      const ultimo = ultimoAvisoRef.current.get(mejor.radar.id) || 0;
      if (ahora - ultimo >= COOLDOWN_RADAR_MS) {
        ultimoAvisoRef.current.set(mejor.radar.id, ahora);
        if (modo === 'sonido' || modo === 'ambos') {
          reproducirTonoRadar(modo === 'sonido');
        }
        if (modo === 'voz' || modo === 'ambos') {
          reproducirVozRadar(mejor.distanciaM, mejor.radar.velocidadMaxima);
        }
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
