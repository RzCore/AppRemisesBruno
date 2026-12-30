'use client';

import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  AlertOctagon,
  Car,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Phone,
  ShieldAlert,
  User,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { getSocketUrl } from '@/lib/api';
import { AlertaSosPayload } from '@/types';

interface Props {
  socket?: Socket | null;
  connectOwnSocket?: boolean;
}

function playSosSiren() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(780, now);
    osc.frequency.linearRampToValueAtTime(1240, now + 0.25);
    osc.frequency.linearRampToValueAtTime(780, now + 0.5);
    osc.frequency.linearRampToValueAtTime(1240, now + 0.75);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.9);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.92);
  } catch {
    // Ignorar si el navegador bloquea autoplay de AudioContext antes de interacción
  }
}

function playAveriaChime() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(523.25, now); // C5
    osc.frequency.setValueAtTime(659.25, now + 0.16); // E5
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.46);
  } catch {
    // Ignorar si el navegador bloquea autoplay de AudioContext antes de interacción
  }
}

function isAveriaAlert(alerta: Pick<AlertaSosPayload, 'tipoAlerta' | 'mensaje'>): boolean {
  return (
    alerta.tipoAlerta === 'AVERIA' ||
    (typeof alerta.mensaje === 'string' && alerta.mensaje.includes('AVERÍA EN VIAJE'))
  );
}

export default function CoordinadorSosOverlay({ socket, connectOwnSocket = true }: Props) {
  const { user } = useAuth();
  const [alertas, setAlertas] = useState<AlertaSosPayload[]>([]);
  const [silenciado, setSilenciado] = useState(false);
  const ownSocketRef = useRef<Socket | null>(null);

  const remiseriaId =
    user?.coordinador?.remiseriaId ||
    user?.duenio?.remiserias?.[0]?.remiseriaId ||
    (user as any)?.remiseriaId ||
    null;

  const handleIncomingSos = (raw: any) => {
    if (!raw) return;
    const tipoEmisor: 'CHOFER' | 'CLIENTE' =
      raw.tipoEmisor === 'CHOFER' || (!raw.tipoEmisor && (raw.choferId || raw.choferNombre))
        ? 'CHOFER'
        : 'CLIENTE';

    const payload: AlertaSosPayload = {
      id: raw.id || `sos-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      tipoEmisor,
      tipoAlerta: raw.tipoAlerta === 'AVERIA' ? 'AVERIA' : 'SOS',
      viajeId: raw.viajeId ?? null,
      choferId: raw.choferId ?? null,
      choferNombre: raw.choferNombre,
      numeroChofer: raw.numeroChofer,
      telefono: raw.telefono || raw.choferTelefono,
      clienteNombre: raw.clienteNombre,
      clienteTelefono: raw.clienteTelefono,
      vehiculo: raw.vehiculo,
      patente: raw.patente,
      coords:
        raw.coords && typeof raw.coords.lat === 'number' && typeof raw.coords.lon === 'number'
          ? { lat: raw.coords.lat, lon: raw.coords.lon }
          : undefined,
      mensaje: raw.mensaje,
      silenciosa: raw.silenciosa === true,
      timestamp: raw.timestamp || new Date().toISOString(),
    };

    setSilenciado(false);
    setAlertas((prev) => {
      if (payload.id && prev.some((a) => a.id === payload.id)) {
        return prev;
      }
      return [payload, ...prev];
    });
    if (isAveriaAlert(payload)) {
      playAveriaChime();
    } else {
      playSosSiren();
    }
  };

  // Suscripción a socket externo si fue provisto
  useEffect(() => {
    if (!socket) return;
    const listener = (data: any) => handleIncomingSos(data);
    socket.on('alerta_sos_recibida', listener);
    return () => {
      socket.off('alerta_sos_recibida', listener);
    };
  }, [socket]);

  // Conexión propia cuando no se pasa socket externo (ej. mapa / cierre)
  useEffect(() => {
    if (!connectOwnSocket || socket) return;
    if (!remiseriaId) return;

    const s = io(getSocketUrl(), {
      transports: ['websocket', 'polling'],
      withCredentials: true,
    });
    ownSocketRef.current = s;

    const joinRoom = () => {
      s.emit('join_room', { remiseriaId });
    };

    s.on('connect', joinRoom);
    if (s.connected) {
      joinRoom();
    }

    s.on('alerta_sos_recibida', handleIncomingSos);

    return () => {
      ownSocketRef.current = null;
      s.off('alerta_sos_recibida', handleIncomingSos);
      s.disconnect();
    };
  }, [connectOwnSocket, socket, remiseriaId]);

  const haySosActivo = alertas.some((a) => !isAveriaAlert(a));

  // Repetición de sirena solo mientras haya alertas SOS de pánico activas sin atender
  useEffect(() => {
    if (!haySosActivo || silenciado) return;
    const interval = setInterval(() => {
      playSosSiren();
    }, 3500);
    return () => clearInterval(interval);
  }, [haySosActivo, silenciado]);

  if (alertas.length === 0) return null;

  const actual = alertas[0];
  const esAveria = isAveriaAlert(actual);
  const esChofer = actual.tipoEmisor === 'CHOFER';
  const esAlertaSilenciosa = !esAveria && esChofer && actual.silenciosa === true;
  const telefonoPrincipal = esChofer
    ? actual.telefono || actual.clienteTelefono
    : actual.clienteTelefono || actual.telefono;
  const telefonoLimpio = telefonoPrincipal ? String(telefonoPrincipal).replace(/[^\d+]/g, '') : '';
  const hasCoords =
    actual.coords &&
    typeof actual.coords.lat === 'number' &&
    typeof actual.coords.lon === 'number' &&
    !Number.isNaN(actual.coords.lat) &&
    !Number.isNaN(actual.coords.lon);
  const mapsUrl = hasCoords
    ? `https://www.google.com/maps?q=${actual.coords!.lat},${actual.coords!.lon}`
    : null;

  const dismissCurrent = () => {
    setAlertas((prev) => prev.slice(1));
  };

  const dismissAll = () => {
    setAlertas([]);
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="sos-overlay-title"
      className={`fixed inset-0 z-[9999] backdrop-blur-sm flex items-center justify-center p-4 ${
        esAveria ? 'bg-slate-950/75' : 'bg-red-950/85'
      }`}
    >
      <div
        className={`bg-white w-full max-w-lg rounded-3xl shadow-2xl border-4 overflow-hidden animate-in zoom-in-95 duration-200 ${
          esAveria ? 'border-amber-500' : 'border-red-600'
        }`}
      >
        {/* Cabecera */}
        <div
          className={`text-white px-5 py-4 flex items-center justify-between gap-3 ${
            esAveria
              ? 'bg-gradient-to-r from-amber-600 via-orange-500 to-amber-600'
              : 'bg-gradient-to-r from-red-700 via-rose-600 to-red-700'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center shrink-0 ${
                esAveria ? '' : 'animate-pulse'
              }`}
            >
              {esAveria ? (
                <Wrench className="w-7 h-7 text-white" />
              ) : (
                <AlertOctagon className="w-7 h-7 text-white" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2.5 py-0.5 rounded-full bg-white text-[11px] font-black uppercase tracking-wider ${
                    esAveria ? 'text-amber-700' : 'text-red-700'
                  }`}
                >
                  {esAveria
                    ? '🔧 AVERÍA / REASIGNACIÓN'
                    : esChofer
                    ? '🚖 SOS CHOFER'
                    : '🙋 SOS PASAJERO'}
                </span>
                {alertas.length > 1 && (
                  <span className="px-2 py-0.5 rounded-full bg-black/35 text-white text-[11px] font-bold">
                    +{alertas.length - 1} más en espera
                  </span>
                )}
              </div>
              <h2 id="sos-overlay-title" className="text-lg sm:text-xl font-black tracking-tight mt-1">
                {esAveria ? 'Problema Mecánico en Viaje' : '¡ALERTA SOS DE EMERGENCIA!'}
              </h2>
            </div>
          </div>

          {!esAveria && (
            <button
              type="button"
              onClick={() => setSilenciado((s) => !s)}
              className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white shrink-0 transition-colors"
              title={silenciado ? 'Reactivar sonido' : 'Silenciar sirena'}
            >
              {silenciado ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
          )}
        </div>

        {/* Detalle de la Emergencia */}
        <div className="p-5 space-y-4">
          {esAlertaSilenciosa && (
            <div className="bg-amber-100 border-2 border-amber-500 rounded-2xl p-4 text-amber-950">
              <p className="font-black text-sm uppercase tracking-wide">⚠️ Alerta silenciosa: NO llames al chofer</p>
              <p className="text-xs font-medium mt-1 leading-relaxed">
                El chofer usó el botón de pánico oculto y en su celular no se ve nada. Puede estar con el
                agresor: una llamada o un mensaje podrían delatarlo. Seguí su ubicación y, si corresponde,
                avisá al 911.
              </p>
            </div>
          )}

          <div
            className={`rounded-2xl p-4 space-y-2.5 border ${
              esAveria ? 'bg-amber-50 border-amber-200' : 'bg-red-50 border-red-200'
            }`}
          >
            {esChofer ? (
              <div className="flex items-start gap-2.5">
                <User className={`w-4 h-4 mt-0.5 shrink-0 ${esAveria ? 'text-amber-700' : 'text-red-700'}`} />
                <div className="text-sm">
                  <span className={`text-xs font-bold uppercase block ${esAveria ? 'text-amber-700' : 'text-red-700'}`}>
                    Chofer emisor
                  </span>
                  <span className="font-black text-slate-900 text-base">
                    {actual.choferNombre || 'Chofer'}
                    {actual.numeroChofer ? ` (#${actual.numeroChofer})` : ''}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2.5">
                <User className="w-4 h-4 text-red-700 mt-0.5 shrink-0" />
                <div className="text-sm">
                  <span className="text-xs font-bold uppercase text-red-700 block">Pasajero emisor</span>
                  <span className="font-black text-slate-900 text-base">
                    {actual.clienteNombre || 'Pasajero'}
                  </span>
                </div>
              </div>
            )}

            {(actual.vehiculo || actual.patente) && (
              <div className="flex items-center gap-2.5 text-sm text-slate-800">
                <Car className="w-4 h-4 text-red-600 shrink-0" />
                <span>
                  <strong>Móvil / Patente:</strong>{' '}
                  {[actual.vehiculo, actual.patente].filter(Boolean).join(' • ')}
                </span>
              </div>
            )}

            {!esChofer && actual.choferNombre && (
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <ShieldAlert className="w-4 h-4 text-red-500 shrink-0" />
                <span>
                  <strong>Chofer asignado:</strong> {actual.choferNombre}
                  {actual.numeroChofer ? ` (#${actual.numeroChofer})` : ''}
                </span>
              </div>
            )}

            {esChofer && actual.clienteNombre && (
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <User className="w-4 h-4 text-red-500 shrink-0" />
                <span>
                  <strong>Pasajero en viaje:</strong> {actual.clienteNombre}
                  {actual.clienteTelefono ? ` (${actual.clienteTelefono})` : ''}
                </span>
              </div>
            )}

            {telefonoPrincipal && esAlertaSilenciosa && (
              <div className="flex items-center gap-2.5 text-sm text-slate-700">
                <Phone className="w-4 h-4 text-slate-500 shrink-0" />
                <span>
                  <strong>Teléfono del chofer:</strong> {telefonoPrincipal} <em>(no llamar)</em>
                </span>
              </div>
            )}

            {telefonoPrincipal && !esAlertaSilenciosa && (
              <div className="flex items-center gap-2.5 text-sm">
                <Phone className="w-4 h-4 text-red-600 shrink-0" />
                <a
                  href={`tel:${telefonoLimpio}`}
                  className="font-extrabold text-red-700 underline hover:text-red-900"
                >
                  Llamar ahora: {telefonoPrincipal}
                </a>
              </div>
            )}

            <div className="flex items-center gap-2.5 text-xs text-slate-600">
              <Clock className="w-4 h-4 text-red-500 shrink-0" />
              <span>
                <strong>Hora de disparo:</strong>{' '}
                {new Date(actual.timestamp).toLocaleString('es-AR')}
                {actual.viajeId ? ` • Viaje #${actual.viajeId.slice(-6)}` : ''}
              </span>
            </div>

            {actual.mensaje && (
              <div className="text-xs bg-white border border-red-200 rounded-xl p-2.5 text-slate-800 font-medium">
                {actual.mensaje}
              </div>
            )}
          </div>

          {/* Ubicación GPS / Enlace Google Maps */}
          {mapsUrl && actual.coords ? (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white shadow-md transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <MapPin className="w-5 h-5 shrink-0" />
                <div className="text-left">
                  <span className="text-xs font-black uppercase block">Ver Ubicación Exacta en Google Maps</span>
                  <span className="text-[11px] text-blue-100 font-mono">
                    {actual.coords.lat.toFixed(5)}, {actual.coords.lon.toFixed(5)}
                  </span>
                </div>
              </div>
              <ExternalLink className="w-4 h-4 shrink-0" />
            </a>
          ) : (
            <div className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-600 text-xs flex items-center gap-2">
              <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
              <span>El dispositivo no reportó coordenadas GPS en el disparo.</span>
            </div>
          )}

          {/* Acciones */}
          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            {alertas.length > 1 && (
              <button
                type="button"
                onClick={dismissAll}
                className="px-4 py-3 rounded-2xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors"
              >
                Cerrar Todas ({alertas.length})
              </button>
            )}
            <button
              type="button"
              onClick={dismissCurrent}
              className="flex-1 py-3.5 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-lg flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
            >
              <CheckCircle2 className="w-5 h-5" />
              {esAveria ? 'Entendido / Cerrar Aviso' : 'Atendida / Cerrar Alerta'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
