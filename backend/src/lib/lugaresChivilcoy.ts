// Lugares de Chivilcoy (comercios, instituciones) cargados desde un listado.
// Se buscan por nombre antes que OpenStreetMap y Google: "farmacia rossi" → Av. Soarez 294, gratis.
import datos from '../data/lugaresChivilcoy.json';

export interface LugarChivilcoy {
  nombre: string;
  alias?: string;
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
  palabrasAlias: string[];
  nombreNorm: string;
}

let indice: LugarIndexado[] = [];

const lugaresBase = ((datos as any)?.lugares || []) as LugarChivilcoy[];

function indexarLista(lista: LugarChivilcoy[]): LugarIndexado[] {
  return (lista || [])
    .filter((l) => l && l.nombre && Number.isFinite(l.lat) && Number.isFinite(l.lon))
    .map((l) => ({
      ...l,
      palabrasNombre: palabras(l.nombre),
      palabrasAlias: palabras(l.alias || ''),
      nombreNorm: normalizarLugar(l.nombre),
    }));
}

/** Carga (o reemplaza, en los tests) la lista de lugares */
export function cargarLugaresChivilcoy(lista: LugarChivilcoy[]): void {
  indice = indexarLista(lista);
}

cargarLugaresChivilcoy(lugaresBase);

/** Combina los lugares base del JSON con los guardados en la base de datos. */
export async function recargarLugaresDesdeBD(): Promise<number> {
  try {
    const { prisma } = await import('./prisma');
    const dbLugares = await prisma.lugarReferencia.findMany({
      where: { activo: true },
      orderBy: { createdAt: 'desc' },
      select: { nombre: true, alias: true, rubro: true, direccion: true, latitud: true, longitud: true },
    });
    const combinados = new Map<string, LugarChivilcoy>();
    for (const l of lugaresBase) {
      if (l?.nombre) combinados.set(normalizarLugar(l.nombre), l);
    }
    for (const l of dbLugares) {
      combinados.set(normalizarLugar(l.nombre), {
        nombre: l.nombre,
        alias: l.alias || undefined,
        rubro: l.rubro || undefined,
        direccion: l.direccion,
        lat: l.latitud,
        lon: l.longitud,
      });
    }
    cargarLugaresChivilcoy(Array.from(combinados.values()));
    return indice.length;
  } catch {
    // Si la tabla aún no existe o en tests sin BD, conserva los lugares del JSON
    return indice.length;
  }
}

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

  const encontrados = indice.filter((l) => {
    const todas = [...l.palabrasNombre, ...l.palabrasAlias];
    return buscadas.every((b) => todas.some((p) => p.startsWith(b)));
  });

  // Primero los que empiezan igual que lo escrito y los de nombre más corto
  encontrados.sort((a, b) => {
    const ea =
      a.palabrasNombre.join(' ').startsWith(consultaNorm) || a.palabrasAlias.join(' ').startsWith(consultaNorm)
        ? 0
        : 1;
    const eb =
      b.palabrasNombre.join(' ').startsWith(consultaNorm) || b.palabrasAlias.join(' ').startsWith(consultaNorm)
        ? 0
        : 1;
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
