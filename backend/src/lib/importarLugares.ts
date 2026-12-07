// Lectura del listado de comercios (CSV exportado de Excel) para scripts/importar-lugares.ts
import { normalizarLugar } from './lugaresChivilcoy';

/** Decodifica el archivo: UTF-8 o, si no lo es (Excel en Windows), Latin-1 */
export function decodificarArchivo(buffer: Buffer): string {
  let texto = buffer.toString('utf8');
  if (texto.includes('�')) texto = buffer.toString('latin1');
  return texto.replace(/^﻿/, '');
}

/** CSV con comillas; separador ; (Excel en español) o , según la primera línea */
export function leerCsv(texto: string): string[][] {
  const primera = texto.split(/\r?\n/, 1)[0] || '';
  const sep = (primera.match(/;/g) || []).length > (primera.match(/,/g) || []).length ? ';' : ',';
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) {
      fila.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(campo);
      if (fila.some((f) => f.trim())) filas.push(fila);
      fila = [];
      campo = '';
    } else campo += c;
  }
  fila.push(campo);
  if (fila.some((f) => f.trim())) filas.push(fila);
  return filas;
}

const COLUMNAS: Record<string, string[]> = {
  nombre: ['nombre', 'name', 'comercio', 'razon social', 'titulo', 'title', 'negocio'],
  rubro: ['rubro', 'categoria', 'category', 'tipo', 'actividad'],
  direccion: ['direccion', 'domicilio', 'address', 'calle', 'ubicacion'],
  altura: ['altura', 'numero', 'nro', 'number'],
  lat: ['lat', 'latitud', 'latitude'],
  lon: ['lon', 'lng', 'long', 'longitud', 'longitude'],
};

export interface FilaLugar {
  nombre: string;
  rubro?: string;
  direccion: string;
  lat?: number;
  lon?: number;
}

/** Convierte las filas (la primera son los títulos) en lugares; avisa si falta una columna */
export function filasALugares(filas: string[][]): { lugares: FilaLugar[]; error?: string } {
  if (filas.length < 2) return { lugares: [], error: 'El archivo no tiene filas.' };
  const titulos = filas[0].map((t) => normalizarLugar(t));
  const col = (clave: string) => titulos.findIndex((t) => COLUMNAS[clave].includes(t));
  const iNombre = col('nombre');
  const iDireccion = col('direccion');
  if (iNombre < 0 || iDireccion < 0) {
    return { lugares: [], error: `Faltan columnas: se necesitan "nombre" y "direccion". Títulos leídos: ${filas[0].join(' | ')}` };
  }
  const iRubro = col('rubro');
  const iAltura = col('altura');
  const iLat = col('lat');
  const iLon = col('lon');
  const numero = (v?: string) => {
    const n = parseFloat(String(v ?? '').trim().replace(',', '.'));
    return Number.isFinite(n) && n !== 0 ? n : undefined;
  };

  const lugares: FilaLugar[] = [];
  for (const f of filas.slice(1)) {
    const nombre = (f[iNombre] || '').trim().replace(/\s+/g, ' ');
    let direccion = (f[iDireccion] || '').trim().replace(/\s+/g, ' ');
    const altura = iAltura >= 0 ? (f[iAltura] || '').trim() : '';
    if (altura && !direccion.includes(altura)) direccion = `${direccion} ${altura}`;
    // Sacar el sufijo repetido de la ciudad: "Colón 50, Chivilcoy, Buenos Aires 6620"
    direccion = direccion.replace(/,?\s*chivilcoy.*$/i, '').trim();
    if (!nombre || !direccion) continue;
    lugares.push({
      nombre,
      rubro: iRubro >= 0 ? (f[iRubro] || '').trim() || undefined : undefined,
      direccion,
      lat: iLat >= 0 ? numero(f[iLat]) : undefined,
      lon: iLon >= 0 ? numero(f[iLon]) : undefined,
    });
  }
  return { lugares };
}

/** Clave para no repetir un lugar al importar de nuevo */
export const claveLugar = (l: { nombre: string; direccion: string }) =>
  `${normalizarLugar(l.nombre)}|${normalizarLugar(l.direccion)}`;
