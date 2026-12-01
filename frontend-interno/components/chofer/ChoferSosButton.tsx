'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import { useChofer } from '@/contexts/ChoferContext';
import { choferExtraService } from '@/lib/choferApi';

const HOLD_DURATION_MS = 2000;

export default function ChoferSosButton({ className = '' }: { className?: string }) {
  const { viajeActual, lastCoordsRef, latestCoords } = useChofer();
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [sending, setSending] = useState(false);
  const [sentCooldown, setSentCooldown] = useState(false);

  const holdStartRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const triggeredRef = useRef(false);

  const clearHoldTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    holdStartRef.current = null;
    setHolding(false);
    setProgress(0);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const obtenerCoordenadasActuales = useCallback(async (): Promise<{
    lat?: number;
    lon?: number;
  }> => {
    if (lastCoordsRef.current) {
      return { lat: lastCoordsRef.current[0], lon: lastCoordsRef.current[1] };
    }
    if (latestCoords) {
      return { lat: latestCoords.lat, lon: latestCoords.lon };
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
  }, [lastCoordsRef, latestCoords]);

  const dispararSos = useCallback(async () => {
    if (sending) return;
    setSending(true);

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([400, 150, 400, 150, 500]);
      } catch {}
    }

    try {
      const coords = await obtenerCoordenadasActuales();
      const res = await choferExtraService.enviarSos({
        viajeId: viajeActual?.id,
        lat: coords.lat,
        lon: coords.lon,
        mensaje: 'Alerta SOS activada desde la App del Chofer',
      });

      if (res.success) {
        toast.success('🚨 ¡ALERTA SOS ENVIADA AL COORDINADOR!', {
          duration: 7000,
          style: {
            background: '#991b1b',
            color: '#fff',
            fontWeight: 'bold',
            border: '2px solid #fca5a5',
          },
        });
        setSentCooldown(true);
        setTimeout(() => setSentCooldown(false), 5000);
      } else {
        toast.error(res.message || 'No se pudo enviar la alerta SOS. Llamá a la central.');
      }
    } catch {
      toast.error('Error de red al enviar SOS. Llamá a la central.');
    } finally {
      setSending(false);
    }
  }, [obtenerCoordenadasActuales, sending, viajeActual?.id]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (sending || sentCooldown) return;
    e.preventDefault();
    triggeredRef.current = false;
    holdStartRef.current = Date.now();
    setHolding(true);
    setProgress(2);

    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      if (!holdStartRef.current) return;
      const elapsed = Date.now() - holdStartRef.current;
      const pct = Math.min(100, Math.round((elapsed / HOLD_DURATION_MS) * 100));
      setProgress(pct);

      if (elapsed >= HOLD_DURATION_MS && !triggeredRef.current) {
        triggeredRef.current = true;
        clearHoldTimer();
        dispararSos();
      }
    }, 30);
  };

  const handlePointerCancelOrUp = () => {
    if (!triggeredRef.current) {
      clearHoldTimer();
    }
  };

  return (
    <button
      type="button"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerCancelOrUp}
      onPointerLeave={handlePointerCancelOrUp}
      onPointerCancel={handlePointerCancelOrUp}
      onContextMenu={(e) => e.preventDefault()}
      disabled={sending}
      aria-label="Botón SOS: mantener presionado 2 segundos para enviar alerta al coordinador"
      className={`relative overflow-hidden select-none touch-none rounded-2xl border-2 transition-all shadow-lg active:scale-95 ${
        sentCooldown
          ? 'bg-emerald-700 border-emerald-300 text-white'
          : holding
          ? 'bg-red-700 border-amber-300 text-white ring-4 ring-red-500/40 scale-[1.03]'
          : 'bg-gradient-to-r from-red-600 to-rose-700 hover:from-red-700 hover:to-rose-800 border-red-300/70 text-white'
      } ${className}`}
    >
      {/* Progress fill bar */}
      {holding && (
        <span
          className="absolute inset-y-0 left-0 bg-amber-400/35 transition-[width] duration-75 ease-linear pointer-events-none"
          style={{ width: `${progress}%` }}
        />
      )}

      <span className="relative z-10 flex items-center justify-center gap-2 px-3.5 py-2.5">
        <ShieldAlert className={`w-5 h-5 shrink-0 ${holding ? 'animate-bounce' : ''}`} />
        <span className="flex flex-col text-left leading-tight">
          <span className="text-xs font-black tracking-wide uppercase">
            {sending
              ? 'Enviando SOS...'
              : sentCooldown
              ? 'SOS Enviado ✓'
              : holding
              ? `Mantener... ${Math.ceil(((100 - progress) / 100) * 2)}s`
              : 'SOS Emergencia'}
          </span>
          <span className="text-[10px] font-semibold text-red-100">
            {holding ? 'No sueltes hasta completar' : 'Mantener 2s para alertar'}
          </span>
        </span>
      </span>
    </button>
  );
}
