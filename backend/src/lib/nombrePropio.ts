import { Prisma } from '@prisma/client';

const LOCALE = 'es-AR';
const minus = (s: string) => s.toLocaleLowerCase(LOCALE);
const mayus = (s: string) => s.toLocaleUpperCase(LOCALE);

// Partículas que van en minúscula salvo al inicio: "María de los Ángeles", "Juan Pérez y Gómez".
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'do', 'dos', 'van', 'von']);

// Textos que pone el propio sistema y se dejan tal cual.
const ETIQUETAS_SISTEMA = new Set(['Pasajero propio', 'Pasajero de la central']);

// Marcadores de apellido de clientes empresa: su "nombre" es una razón social y no se toca.
export const APELLIDOS_EMPRESA = new Set(['(Empresa)', '(Institución)']);

const capitalizar = (parte: string) => (parte ? mayus(parte.charAt(0)) + parte.slice(1) : parte);

/**
 * Deja un nombre de persona parejo: "juan carlos  pérez" → "Juan Carlos Pérez".
 * - Todo en minúscula o todo en MAYÚSCULA → "Nombre Propio".
 * - Mayúsculas mezcladas (McDonald) se respetan; solo se sube la primera letra de cada palabra.
 * - También después de guion o apóstrofo: "ana-maría o'connor" → "Ana-María O'Connor".
 * - Si no empieza con letra (vacío, "🧪 PRUEBA", "(Empresa)") se deja como está.
 *
 * `suave`: solo sube iniciales en minúscula y nunca baja MAYÚSCULAS. Para campos donde puede
 * venir el nombre de una empresa ("AMCOR"), como el nombre del pasajero en un viaje.
 */
export function nombrePropio(valor: string, opciones: { suave?: boolean } = {}): string {
  const limpio = valor.trim().replace(/\s+/g, ' ');
  if (!/^\p{L}/u.test(limpio) || ETIQUETAS_SISTEMA.has(limpio)) return limpio;

  const todoIgual = !opciones.suave && (limpio === minus(limpio) || limpio === mayus(limpio));

  return limpio
    .split(' ')
    .map((palabra, i) => {
      const base = todoIgual ? minus(palabra) : palabra;
      if (i > 0 && PARTICULAS.has(minus(base))) return base === minus(base) ? base : palabra;
      return base.split(/([-'’])/).map(capitalizar).join('');
    })
    .join(' ');
}

type Modo = 'completo' | 'suave';

// Campos con nombres de personas, por modelo (empresas y remiserías no se tocan).
export const CAMPOS_NOMBRE_PERSONA: Record<string, Record<string, Modo>> = {
  chofer: { nombre: 'completo', apellido: 'completo' },
  cliente: { nombre: 'completo', apellido: 'completo' },
  coordinador: { nombre: 'completo' },
  duenio: { nombre: 'completo' },
  viaje: { clienteNombre: 'suave' },
  reserva: { clienteNombre: 'suave' },
  deudaCancelacion: { clienteNombre: 'suave' },
  cotizacionLargaDistancia: { clienteNombre: 'suave' },
};

const valorDe = (v: any): string | undefined =>
  typeof v === 'string' ? v : v && typeof v === 'object' && typeof v.set === 'string' ? v.set : undefined;

function normalizarData(data: any, modelo: string, campos: Record<string, Modo>) {
  if (!data || typeof data !== 'object') return;
  if (Array.isArray(data)) {
    data.forEach((d) => normalizarData(d, modelo, campos));
    return;
  }

  // Cliente empresa: el nombre es la razón social. Si se edita el nombre sin saber el apellido,
  // se usa el modo suave para no bajar las mayúsculas de una empresa.
  let modoNombreCliente: Modo | null = 'completo';
  if (modelo === 'cliente') {
    const apellido = valorDe(data.apellido);
    if (apellido === undefined) modoNombreCliente = 'suave';
    else if (APELLIDOS_EMPRESA.has(apellido.trim())) modoNombreCliente = null;
  }

  for (const [campo, modoBase] of Object.entries(campos)) {
    const modo = modelo === 'cliente' && campo === 'nombre' ? modoNombreCliente : modoBase;
    if (!modo) continue;
    const suave = modo === 'suave';
    const v = data[campo];
    if (typeof v === 'string') data[campo] = nombrePropio(v, { suave });
    else if (v && typeof v === 'object' && typeof v.set === 'string') v.set = nombrePropio(v.set, { suave });
  }
}

const OPERACIONES_ESCRITURA = new Set(['create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'upsert']);

/** Extensión de Prisma: normaliza los nombres de personas en toda escritura, venga de donde venga. */
export const extensionNombrePropio = Prisma.defineExtension({
  name: 'nombre-propio',
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const modelo = model.charAt(0).toLowerCase() + model.slice(1);
        const campos = CAMPOS_NOMBRE_PERSONA[modelo];
        if (campos && OPERACIONES_ESCRITURA.has(operation)) {
          const a = args as any;
          normalizarData(a.data, modelo, campos);
          normalizarData(a.create, modelo, campos);
          normalizarData(a.update, modelo, campos);
        }
        return query(args);
      },
    },
  },
});
