'use client';

import { useCallback, useEffect, useRef } from 'react';
import type React from 'react';
import { useChofer } from '@/contexts/ChoferContext';
import { choferExtraService } from '@/lib/choferApi';

// Botón de pánico oculto: mantener presionado el ícono de Perfil dispara una alerta SOS al
// coordinador SIN mostrar nada en pantalla (ni mensajes ni progreso; solo una vibración mínima), para que
// alguien que esté mirando el celular del chofer (por ejemplo, durante un robo) no lo note.
// Al soltar, el ícono se comporta normal (abre el perfil), así el gesto pasa desapercibido.

const HOLD_DURATION_MS = 3000;
const MOVE_TOLERANCE_PX = 18; // si el dedo se desplaza más, se toma como un gesto normal
const COOLDOWN_MS = 60_000; // evita alertas duplicadas por mantener presionado varias veces
const RETRY_DELAYS_MS = [3_000, 7_000, 15_000, 30_000, 60_000, 120_000]; // reintentos sin señal

export function useSosSilencioso() {
  const { viajeActual, lastCoordsRef, latestCoords } = useChofer();

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const ultimoEnvioRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Mantener los datos más recientes accesibles desde los reintentos
  const viajeIdRef = useRef<string | undefined>(viajeActual?.id);
  const latestCoordsRef = useRef(latestCoords);
  viajeIdRef.current = viajeActual?.id;
  latestCoordsRef.current = latestCoords;

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      // Los reintentos pendientes NO se cancelan al desmontar: la alerta debe llegar igual.
    };
  }, []);

  const obtenerCoordenadas = useCallback(async (): Promise<{ lat?: number; lon?: number }> => {
    if (lastCoordsRef.current) {
      return { lat: lastCoordsRef.current[0], lon: lastCoordsRef.current[1] };
    }
    if (latestCoordsRef.current) {
      return { lat: latestCoordsRef.current.lat, lon: latestCoordsRef.current.lon };
    }
    if (typeof window !== 'undefined' && 'geolocation' in navigator) {
      return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
          () => resolve({}),
          { enableHighAccuracy: true, timeout: 3000, maximumAge: 10000 }
        );
      });
    }
    return {};
  }, [lastCoordsRef]);

  const enviar = useCallback(
    async (intento: number) => {
      try {
        const coords = await obtenerCoordenadas();
        const res = await choferExtraService.enviarSos({
          viajeId: viajeIdRef.current,
          lat: coords.lat,
          lon: coords.lon,
          silenciosa: true,
          mensaje: 'Alerta SILENCIOSA activada por el chofer (botón de pánico oculto)',
        });
        if (res.success) return;
      } catch {
        // sin señal / error de red: se reintenta abajo
      }
      const espera = RETRY_DELAYS_MS[intento];
      if (espera !== undefined) {
        retryTimerRef.current = setTimeout(() => void enviar(intento + 1), espera);
      }
    },
    [obtenerCoordenadas]
  );

  const disparar = useCallback(() => {
    const ahora = Date.now();
    if (ahora - ultimoEnvioRef.current < COOLDOWN_MS) return;
    ultimoEnvioRef.current = ahora;
    // Única confirmación para el chofer: una vibración muy corta, igual a la de cualquier botón
    // del celular, en el momento en que se registra el gesto (sigue con el dedo apoyado).
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(50);
      } catch {
        // algunos navegadores (iOS) no soportan vibración: se ignora
      }
    }
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    void enviar(0);
  }, [enviar]);

  const cancelar = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  }, []);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      cancelar();
      startPosRef.current = { x: e.clientX, y: e.clientY };
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        disparar();
      }, HOLD_DURATION_MS);
    },
    [cancelar, disparar]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const start = startPosRef.current;
      if (!start) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_TOLERANCE_PX) cancelar();
    },
    [cancelar]
  );

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: cancelar,
    onPointerCancel: cancelar,
    // Evita el menú contextual del navegador al mantener presionado (lo delataría)
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
}
