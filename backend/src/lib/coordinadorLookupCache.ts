import { Coordinador, Remiseria } from '@prisma/client';
import { prisma } from './prisma';

// Caché corta en memoria para las búsquedas que casi todos los endpoints del coordinador
// repiten antes de su consulta real ("¿de qué remisería es este usuario?").
// El dashboard del coordinador consulta ~10 endpoints cada 10 s: sin caché, cada uno sumaba
// un viaje extra a la base (Ohio <-> São Paulo) antes de empezar a trabajar.
//
// Invalidación: coordinadorController (update / toggle / delete) y toda escritura de
// remiserías llaman a invalidateCoordinadorLookupCache / invalidateRemiseriaCache.

export type CoordinadorCached = Omit<Coordinador, 'passwordHash'>;

const COORD_TTL_MS = 20_000;
const REMISERIA_TTL_MS = 15_000;
const MAX_ENTRIES = 500;

interface Entry<T> {
  value: T;
  expiresAt: number;
}

const coordCache = new Map<string, Entry<CoordinadorCached | null>>();
const coordInFlight = new Map<string, Promise<CoordinadorCached | null>>();
const remiseriaCache = new Map<string, Entry<Remiseria | null>>();
const remiseriaInFlight = new Map<string, Promise<Remiseria | null>>();

function setBounded<T>(map: Map<string, Entry<T>>, key: string, value: T, ttl: number) {
  if (map.size >= MAX_ENTRIES && !map.has(key)) {
    const firstKey = map.keys().next().value;
    if (firstKey) map.delete(firstKey);
  }
  map.set(key, { value, expiresAt: Date.now() + ttl });
}

async function cached<T>(
  cache: Map<string, Entry<T>>,
  inFlight: Map<string, Promise<T>>,
  key: string,
  ttl: number,
  load: () => Promise<T>
): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  const pending = inFlight.get(key);
  if (pending) return pending;

  let promise!: Promise<T>;
  promise = (async () => {
    try {
      const value = await load();
      // Solo se guarda si nadie invalidó mientras la consulta estaba en vuelo
      if (inFlight.get(key) === promise) setBounded(cache, key, value, ttl);
      return value;
    } finally {
      if (inFlight.get(key) === promise) inFlight.delete(key);
    }
  })();
  inFlight.set(key, promise);
  return promise;
}

/** Coordinador del usuario (mismo criterio que `findFirst({ where: { userId } })`), sin passwordHash. */
export function getCoordinadorByUserId(userId?: string | null): Promise<CoordinadorCached | null> {
  if (!userId) return Promise.resolve(null);
  return cached(coordCache, coordInFlight, userId, COORD_TTL_MS, () =>
    prisma.coordinador.findFirst({ where: { userId }, omit: { passwordHash: true } })
  );
}

export function getRemiseriaCached(remiseriaId?: string | null): Promise<Remiseria | null> {
  if (!remiseriaId) return Promise.resolve(null);
  return cached(remiseriaCache, remiseriaInFlight, remiseriaId, REMISERIA_TTL_MS, () =>
    prisma.remiseria.findUnique({ where: { id: remiseriaId } })
  );
}

export function invalidateCoordinadorLookupCache() {
  coordCache.clear();
  coordInFlight.clear();
}

export function invalidateRemiseriaCache(remiseriaId?: string) {
  if (remiseriaId) {
    remiseriaCache.delete(remiseriaId);
    remiseriaInFlight.delete(remiseriaId);
  } else {
    remiseriaCache.clear();
    remiseriaInFlight.clear();
  }
}
