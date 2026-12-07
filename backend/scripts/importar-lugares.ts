/**
 * Importa el listado de comercios de Chivilcoy a src/data/lugaresChivilcoy.json.
 *
 *   npx ts-node scripts/importar-lugares.ts <archivo.csv> [--google] [--simular]
 *
 * - El archivo es un CSV (en Excel: Guardar como → CSV). Columnas: nombre, direccion y,
 *   si las tiene, rubro, altura, latitud y longitud (los títulos pueden variar).
 * - Si trae coordenadas cerca de Chivilcoy, se usan tal cual.
 * - Si no, se ubica la dirección en OpenStreetMap (gratis, 1 por segundo) y solo se acepta si es exacta.
 * - Con --google, las que OSM no tenga exactas se buscan en Google (costo único, una vez por dirección).
 * - Las que no se pudieron ubicar quedan en <archivo>.pendientes.csv para revisarlas a mano.
 * - --simular muestra el resultado sin guardar.
 * Al terminar: revisar el JSON, hacer commit y deploy (el servidor lo lee al arrancar).
 */
import fs from 'fs';
import path from 'path';
import { decodificarArchivo, leerCsv, filasALugares, claveLugar, FilaLugar } from '../src/lib/importarLugares';
import type { LugarChivilcoy } from '../src/lib/lugaresChivilcoy';
import { buscarDireccionesOsm } from '../src/controllers/coordinatorDashboardController';
import { searchGooglePlaces, hasGoogleMapsKey } from '../src/lib/googleMapsUtils';
import { DEFAULT_BASE_LAT, DEFAULT_BASE_LON } from '../src/lib/pricingUtils';

const RUTA_JSON = path.join(__dirname, '..', 'src', 'data', 'lugaresChivilcoy.json');
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

function distanciaKm(lat: number, lon: number): number {
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(lat - DEFAULT_BASE_LAT);
  const dLon = rad(lon - DEFAULT_BASE_LON);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(DEFAULT_BASE_LAT)) * Math.cos(rad(lat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
const enChivilcoy = (lat?: number, lon?: number) =>
  Number.isFinite(lat) && Number.isFinite(lon) && distanciaKm(lat as number, lon as number) <= 35;

async function ubicar(l: FilaLugar, usarGoogle: boolean): Promise<{ lat: number; lon: number; fuente: string } | null> {
  // Esquinas o direcciones sin número: OSM no las da exactas; se prueban igual con Google
  const osm = await buscarDireccionesOsm(l.direccion, 1);
  await esperar(1100); // Política de uso de OpenStreetMap: 1 consulta por segundo
  const primero = osm.data[0];
  if (osm.exacta && primero && !primero.lugar) {
    const lat = parseFloat(primero.lat);
    const lon = parseFloat(primero.lon);
    if (enChivilcoy(lat, lon)) return { lat, lon, fuente: 'osm' };
  }
  if (usarGoogle && hasGoogleMapsKey()) {
    const google = await searchGooglePlaces(`${l.direccion}, Chivilcoy, Buenos Aires, Argentina`, 1, true);
    const g = google?.[0];
    if (g) {
      const lat = parseFloat(g.lat);
      const lon = parseFloat(g.lon);
      if (enChivilcoy(lat, lon)) return { lat, lon, fuente: 'google' };
    }
  }
  return null;
}

async function main() {
  const args = process.argv.slice(2);
  const archivo = args.find((a) => !a.startsWith('--'));
  const usarGoogle = args.includes('--google');
  const simular = args.includes('--simular');
  if (!archivo || !fs.existsSync(archivo)) {
    console.error('Uso: npx ts-node scripts/importar-lugares.ts <archivo.csv> [--google] [--simular]');
    process.exit(1);
  }
  if (usarGoogle && !hasGoogleMapsKey()) {
    console.error('--google necesita GOOGLE_MAPS_API_KEY en el entorno.');
    process.exit(1);
  }

  const { lugares, error } = filasALugares(leerCsv(decodificarArchivo(fs.readFileSync(archivo))));
  if (error) {
    console.error(error);
    process.exit(1);
  }

  const actual = JSON.parse(fs.readFileSync(RUTA_JSON, 'utf8'));
  const existentes = new Map<string, LugarChivilcoy>(
    (actual.lugares || []).map((l: LugarChivilcoy) => [claveLugar(l), l])
  );

  const cuenta = { delArchivo: 0, yaEstaban: 0, osm: 0, google: 0, pendientes: 0 };
  const pendientes: FilaLugar[] = [];
  const vistas = new Set<string>();

  for (const [i, l] of lugares.entries()) {
    const clave = claveLugar(l);
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    const previo = existentes.get(clave);
    let ubicacion: { lat: number; lon: number } | null = null;

    if (enChivilcoy(l.lat, l.lon)) {
      ubicacion = { lat: l.lat as number, lon: l.lon as number };
      cuenta.delArchivo++;
    } else if (previo) {
      ubicacion = { lat: previo.lat, lon: previo.lon };
      cuenta.yaEstaban++;
    } else {
      const r = await ubicar(l, usarGoogle);
      if (r) {
        ubicacion = r;
        cuenta[r.fuente as 'osm' | 'google']++;
      }
    }

    if (ubicacion) {
      existentes.set(clave, {
        nombre: l.nombre,
        ...(l.rubro ? { rubro: l.rubro } : {}),
        direccion: l.direccion,
        lat: Math.round(ubicacion.lat * 1e6) / 1e6,
        lon: Math.round(ubicacion.lon * 1e6) / 1e6,
      });
    } else {
      pendientes.push(l);
      cuenta.pendientes++;
    }
    if ((i + 1) % 25 === 0) console.log(`  ${i + 1}/${lugares.length}…`);
  }

  console.log(
    `Leídos: ${lugares.length} | con coordenadas del archivo: ${cuenta.delArchivo} | ya cargados: ${cuenta.yaEstaban} | ` +
      `ubicados por OSM: ${cuenta.osm} | por Google: ${cuenta.google} | sin ubicar: ${cuenta.pendientes}`
  );

  if (pendientes.length > 0) {
    const rutaPend = `${archivo}.pendientes.csv`;
    const csv = ['nombre;rubro;direccion;latitud;longitud', ...pendientes.map((p) => [p.nombre, p.rubro || '', p.direccion, '', ''].map((v) => `"${v.replace(/"/g, '""')}"`).join(';'))].join('\r\n');
    if (!simular) fs.writeFileSync(rutaPend, '﻿' + csv, 'utf8');
    console.log(`Sin ubicar ${simular ? '(simulación, no se guardó)' : `→ ${rutaPend}`}: completar latitud/longitud y volver a importar ese archivo.`);
  }

  if (simular) {
    console.log('Simulación: no se guardó nada.');
  } else {
    const lista = [...existentes.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    fs.writeFileSync(
      RUTA_JSON,
      JSON.stringify({ ...actual, actualizado: new Date().toISOString().slice(0, 10), lugares: lista }, null, 2) + '\n',
      'utf8'
    );
    console.log(`Guardado: ${lista.length} lugares en src/data/lugaresChivilcoy.json`);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
