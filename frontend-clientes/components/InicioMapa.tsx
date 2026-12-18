'use client';

import { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, useMap } from 'react-leaflet';
import L from 'leaflet';
import { MAP_CONFIG } from '@/lib/mapConfig';

/**
 * Mapa de fondo de la pantalla de inicio del pasajero.
 * Es solo decorativo/informativo (no se puede arrastrar): muestra dónde está el origen
 * y, si ya eligió destino, encuadra los dos puntos.
 */

type Punto = { lat: number; lon: number } | null;

const esPuntoValido = (p: Punto): p is { lat: number; lon: number } =>
  Boolean(p && Number.isFinite(p.lat) && Number.isFinite(p.lon));

const crearPin = (color: string) =>
  L.divIcon({
    className: 'inicio-mapa-pin',
    html: `<div style="width:18px;height:18px;border-radius:9999px;background:${color};border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35)"></div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });

const PIN_ORIGEN = crearPin('#10b981');
const PIN_DESTINO = crearPin('#f43f5e');

function Encuadre({ origen, destino }: { origen: Punto; destino: Punto }) {
  const map = useMap();
  useEffect(() => {
    if (origen && destino) {
      map.fitBounds(
        L.latLngBounds([
          [origen.lat, origen.lon],
          [destino.lat, destino.lon],
        ]),
        { padding: [60, 60], maxZoom: 16, animate: true }
      );
    } else if (origen) {
      map.setView([origen.lat, origen.lon], 16, { animate: true });
    } else if (destino) {
      map.setView([destino.lat, destino.lon], 15, { animate: true });
    }
  }, [origen?.lat, origen?.lon, destino?.lat, destino?.lon, map]);
  return null;
}

export default function InicioMapa({ origen, destino }: { origen: Punto; destino: Punto }) {
  const origenValido = esPuntoValido(origen) ? origen : null;
  const destinoValido = esPuntoValido(destino) ? destino : null;
  const centro: [number, number] = origenValido ? [origenValido.lat, origenValido.lon] : MAP_CONFIG.DEFAULT_CENTER;
  const capa = MAP_CONFIG.TILE_LAYERS.OPENSTREETMAP;

  return (
    <MapContainer
      center={centro}
      zoom={origenValido ? 16 : 14}
      zoomControl={false}
      dragging={false}
      scrollWheelZoom={false}
      doubleClickZoom={false}
      touchZoom={false}
      boxZoom={false}
      keyboard={false}
      attributionControl={false}
      className="w-full h-full"
      style={{ zIndex: 0 }}
    >
      <TileLayer url={capa.url} attribution={capa.attribution} />
      <Encuadre origen={origenValido} destino={destinoValido} />
      {origenValido && <Marker position={[origenValido.lat, origenValido.lon]} icon={PIN_ORIGEN} interactive={false} />}
      {destinoValido && <Marker position={[destinoValido.lat, destinoValido.lon]} icon={PIN_DESTINO} interactive={false} />}
    </MapContainer>
  );
}
