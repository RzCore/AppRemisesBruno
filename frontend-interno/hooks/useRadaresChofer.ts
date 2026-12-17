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

export function reproducirTonoRadar() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(660, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.22, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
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
          reproducirTonoRadar();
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
