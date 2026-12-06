'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { ArrowLeft, Crosshair, Loader2 } from 'lucide-react';
import { MAP_CONFIG } from '@/lib/mapConfig';
import { direccionDesdeCoords, obtenerPosicionPrecisa, type DireccionGps } from '@/lib/ubicacion';

/**
 * Pantalla completa para marcar el punto exacto: el pin queda fijo en el centro
 * y el pasajero mueve el mapa por debajo. Al soltar se busca la dirección de ese punto.
 */

type Punto = { lat: number; lon: number };

function Seguimiento({ onMover, onSoltar }: { onMover: () => void; onSoltar: (p: Punto) => void }) {
  const map = useMapEvents({
    movestart: onMover,
    moveend: () => {
      const c = map.getCenter();
      onSoltar({ lat: c.lat, lon: c.lng });
    },
  });
  return null;
}

function Recentrar({ destino }: { destino: Punto | null }) {
  const map = useMap();
  useEffect(() => {
    if (destino) map.setView([destino.lat, destino.lon], Math.max(map.getZoom(), 17), { animate: true });
  }, [destino, map]);
  return null;
}

export default function AjustarPuntoMapa({
  inicial,
  titulo,
  color = '#10b981',
  onConfirmar,
  onCerrar,
}: {
  inicial: Punto | null;
  titulo: string;
  color?: string;
  onConfirmar: (r: { punto: Punto; dir: DireccionGps | null; texto: string }) => void;
  onCerrar: () => void;
}) {
  const centroInicial: Punto = inicial || { lat: MAP_CONFIG.DEFAULT_CENTER[0], lon: MAP_CONFIG.DEFAULT_CENTER[1] };
  const [punto, setPunto] = useState<Punto>(centroInicial);
  const [moviendo, setMoviendo] = useState(false);
  const [buscando, setBuscando] = useState(true);
  const [dir, setDir] = useState<DireccionGps | null>(null);
  const [irA, setIrA] = useState<Punto | null>(null);
  const [buscandoGps, setBuscandoGps] = useState(false);
  const consulta = useRef(0);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  const capa = MAP_CONFIG.TILE_LAYERS.OPENSTREETMAP;

  const buscarDireccion = (p: Punto) => {
    if (espera.current) clearTimeout(espera.current);
    setBuscando(true);
    const id = ++consulta.current;
    // Pequeña espera: si sigue moviendo el mapa no se consulta en cada movimiento
    espera.current = setTimeout(async () => {
      const d = await direccionDesdeCoords(p.lat, p.lon);
      if (id !== consulta.current) return;
      setDir(d);
      setBuscando(false);
    }, 450);
  };

  useEffect(() => {
    buscarDireccion(centroInicial);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
      if (espera.current) clearTimeout(espera.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const irAMiUbicacion = async () => {
    setBuscandoGps(true);
    try {
      const pos = await obtenerPosicionPrecisa();
      setIrA({ lat: pos.lat, lon: pos.lon });
    } catch {
      // Sin permiso o sin señal: el pasajero sigue moviendo el mapa a mano
    } finally {
      setBuscandoGps(false);
    }
  };

  const texto = dir ? `${dir.calle}${dir.altura ? ` ${dir.altura}` : ''}, ${dir.ciudad}` : '';
  const listo = !moviendo && !buscando && Boolean(dir?.calle) && Boolean(dir?.altura);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[1000] bg-white dark:bg-slate-950 flex flex-col animate-fade-in" role="dialog" aria-modal="true" aria-label={titulo}>
      {/* Encabezado */}
      <div className="flex items-center gap-2 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] border-b border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <button
          type="button"
          onClick={onCerrar}
          className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-700 dark:text-slate-200"
          aria-label="Volver"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <p className="text-base font-bold text-gray-900 dark:text-white leading-tight">{titulo}</p>
          <p className="text-xs text-gray-500 dark:text-slate-400">Mové el mapa hasta que el pin quede en tu puerta</p>
        </div>
      </div>

      {/* Mapa con el pin fijo en el centro */}
      <div className="relative flex-1">
        <MapContainer
          center={[centroInicial.lat, centroInicial.lon]}
          zoom={inicial ? 18 : 15}
          maxZoom={19}
          zoomControl={false}
          attributionControl={false}
          className="w-full h-full"
          style={{ zIndex: 0 }}
        >
          <TileLayer url={capa.url} attribution={capa.attribution} maxZoom={19} maxNativeZoom={19} />
          <Seguimiento
            onMover={() => setMoviendo(true)}
            onSoltar={(p) => {
              setMoviendo(false);
              setPunto(p);
              buscarDireccion(p);
            }}
          />
          <Recentrar destino={irA} />
        </MapContainer>

        {/* Pin: la punta marca el centro exacto del mapa */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-[500] -translate-x-1/2 -translate-y-full">
          <div className={`flex flex-col items-center transition-transform duration-150 ${moviendo ? '-translate-y-2' : ''}`}>
            <div
              className="w-9 h-9 rounded-full border-4 border-white shadow-lg flex items-center justify-center"
              style={{ background: color }}
            >
              <div className="w-2.5 h-2.5 rounded-full bg-white" />
            </div>
            <div className="w-1 h-4 rounded-b" style={{ background: color }} />
          </div>
        </div>
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-[499] -translate-x-1/2 -translate-y-1/2 w-3 h-1.5 rounded-full bg-black/30" />

        <button
          type="button"
          onClick={irAMiUbicacion}
          disabled={buscandoGps}
          className="absolute right-3 bottom-3 z-[500] w-11 h-11 rounded-full bg-white dark:bg-slate-900 shadow-lg border border-gray-200 dark:border-slate-700 flex items-center justify-center text-primary-600 dark:text-primary-400"
          aria-label="Ir a mi ubicación"
          title="Ir a mi ubicación"
        >
          {buscandoGps ? <Loader2 className="w-5 h-5 animate-spin" /> : <Crosshair className="w-5 h-5" />}
        </button>
      </div>

      {/* Dirección del punto y confirmación */}
      <div className="bg-white dark:bg-slate-900 border-t border-gray-200 dark:border-slate-800 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3">
        <div className="min-h-[3.25rem]">
          {moviendo || buscando ? (
            <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-slate-400 py-3">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{moviendo ? 'Soltá el mapa en tu puerta…' : 'Buscando la dirección…'}</span>
            </div>
          ) : dir ? (
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-base font-bold text-gray-900 dark:text-white truncate">{dir.calle}</p>
                <p className="text-xs text-gray-500 dark:text-slate-400">{dir.ciudad}</p>
              </div>
              <label className="flex flex-col items-end gap-0.5 shrink-0">
                <span className="text-xs font-semibold text-gray-500 dark:text-slate-400">Altura</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  value={dir.altura}
                  onChange={(e) => setDir({ ...dir, altura: e.target.value.replace(/\D/g, '').slice(0, 5) })}
                  placeholder="Ej: 277"
                  className={`w-24 px-2.5 py-2 rounded-lg border bg-white dark:bg-slate-800 text-base font-bold text-gray-900 dark:text-white text-center focus:outline-none focus:ring-2 focus:ring-primary-500 ${
                    dir.altura ? 'border-gray-300 dark:border-slate-700' : 'border-amber-400 dark:border-amber-600'
                  }`}
                />
              </label>
            </div>
          ) : (
            <p className="text-sm text-amber-700 dark:text-amber-400 py-3">
              No encontramos una calle en ese punto. Acercá el pin a la calle.
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={!listo}
          onClick={() => dir && onConfirmar({ punto, dir, texto })}
          className="w-full py-3.5 rounded-2xl bg-primary-600 hover:bg-primary-700 disabled:bg-gray-300 dark:disabled:bg-slate-700 text-white text-base font-bold transition-colors"
        >
          {!moviendo && !buscando && dir && !dir.altura ? 'Completá la altura' : 'Confirmar punto'}
        </button>
      </div>
    </div>,
    document.body
  );
}
