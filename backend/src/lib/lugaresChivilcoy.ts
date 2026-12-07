// Lugares de Chivilcoy (comercios, instituciones) cargados desde un listado.
// Se buscan por nombre antes que OpenStreetMap y Google: "farmacia rossi" → Av. Soarez 294, gratis.
import datos from '../data/lugaresChivilcoy.json';

export interface LugarChivilcoy {
  nombre: string;
  rubro?: string;
  direccion: string;
  lat: number;
  lon: number;
}

const PALABRAS_IGNORADAS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'en', 'chivilcoy']);

export function normalizarLugar(texto: string): string {
  return (texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const palabras = (texto: string) => normalizarLugar(texto).split(' ').filter((w) => w && !PALABRAS_IGNORADAS.has(w));

interface LugarIndexado extends LugarChivilcoy {
  palabrasNombre: string[];
  nombreNorm: string;
}

let indice: LugarIndexado[] = [];

/** Carga (o reemplaza, en los tests) la lista de lugares */
export function cargarLugaresChivilcoy(lista: LugarChivilcoy[]): void {
  indice = (lista || [])
    .filter((l) => l && l.nombre && Number.isFinite(l.lat) && Number.isFinite(l.lon))
    .map((l) => ({ ...l, palabrasNombre: palabras(l.nombre), nombreNorm: normalizarLugar(l.nombre) }));
}

cargarLugaresChivilcoy(((datos as any)?.lugares || []) as LugarChivilcoy[]);

export function cantidadLugaresChivilcoy(): number {
  return indice.length;
}

/**
 * Busca por nombre: cada palabra escrita tiene que ser el comienzo de una palabra del nombre
 * ("farm ross" → "Farmacia Rossi"). Devuelve sugerencias con el formato de las demás búsquedas.
 */
export function buscarLugaresChivilcoy(consulta: string, limite = 3): any[] {
  const buscadas = palabras(consulta);
  if (buscadas.length === 0 || normalizarLugar(consulta).length < 3) return [];
  const consultaNorm = buscadas.join(' ');

  const encontrados = indice.filter((l) =>
    buscadas.every((b) => l.palabrasNombre.some((p) => p.startsWith(b)))
  );

  // Primero los que empiezan igual que lo escrito y los de nombre más corto
  encontrados.sort((a, b) => {
    const ea = a.palabrasNombre.join(' ').startsWith(consultaNorm) ? 0 : 1;
    const eb = b.palabrasNombre.join(' ').startsWith(consultaNorm) ? 0 : 1;
    return ea - eb || a.palabrasNombre.length - b.palabrasNombre.length || a.nombre.localeCompare(b.nombre);
  });

  return encontrados.slice(0, limite).map((l) => ({
    display_name: `${l.nombre}, ${l.direccion}`,
    lat: String(l.lat),
    lon: String(l.lon),
    name: l.nombre,
    address: { amenity: l.nombre, road: l.direccion, city: 'Chivilcoy', state: 'Buenos Aires' },
    lugar: true,
  }));
}
