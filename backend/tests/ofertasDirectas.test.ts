// Cola de viajes asignados por la central: recordatorios al chofer, aviso al dueño y activación
// de programados. Sin base de datos: se reemplazan prisma, push y sockets por dobles en memoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import { pushNotificationService } from '../src/services/pushNotificationService';
import {
  revisarOfertasDirectas,
  avisarAceptacionOfertaDirecta,
  avisarRechazoOfertaDirecta,
} from '../src/services/ofertasDirectasService';
import { esViajeProgramado, limiteViajeVigente } from '../src/lib/viajesAsignados';

const MIN = 60 * 1000;

type Patch = [any, string, any];
async function withPatches(patches: Patch[], fn: () => Promise<void>) {
  const originals = patches.map(([obj, key]) => [obj, key, obj[key]] as Patch);
  for (const [obj, key, fnRep] of patches) obj[key] = fnRep;
  try {
    await fn();
  } finally {
    for (const [obj, key, orig] of originals) obj[key] = orig;
  }
}

function viajePendiente(over: Partial<any>) {
  const ahora = Date.now();
  return {
    id: 'v1',
    fecha: new Date(ahora),
    origen: 'San Martín 100',
    destino: 'Hospital',
    remiseriaId: 'r1',
    asignadoPorRol: 'DUENIO',
    choferId: 'c1',
    ofertaDirectaEn: new Date(ahora),
    ofertaRecordatorioEn: null,
    ofertaAvisoDuenioEn: null,
    chofer: { id: 'c1', nombre: 'Carlos', apellido: 'Cavadini', numeroChofer: '07' },
    ...over,
  };
}

/** Corre un ciclo con los viajes dados y devuelve qué se envió. */
async function correrCiclo(pendientes: any[], porActivarse: any[] = []) {
  const pushChofer: any[] = [];
  const pushUsuario: any[] = [];
  const updates: any[] = [];
  await withPatches(
    [
      [
        prisma.viaje,
        'findMany',
        async (args: any) => (args?.where?.estado === 'PENDIENTE' ? pendientes : porActivarse),
      ],
      [
        prisma.viaje,
        'updateMany',
        async (args: any) => {
          updates.push(args);
          return { count: 1 };
        },
      ],
      [prisma.remiseriaDuenio, 'findMany', async () => [{ duenio: { userId: 'u-duenio' } }]],
      [pushNotificationService, 'enviarAChofer', async (id: string, p: any) => (pushChofer.push({ id, ...p }), true)],
      [pushNotificationService, 'enviarAUsuario', async (id: string, p: any) => (pushUsuario.push({ id, ...p }), true)],
    ],
    () => revisarOfertasDirectas()
  );
  return { pushChofer, pushUsuario, updates };
}

test('ventana de programados: 30 min', () => {
  const ahora = Date.now();
  assert.equal(esViajeProgramado(new Date(ahora + 10 * MIN), ahora), false);
  assert.equal(esViajeProgramado(new Date(ahora + 45 * MIN), ahora), true);
  assert.equal(limiteViajeVigente(ahora).getTime(), ahora + 30 * MIN);
});

test('viaje para ahora recién asignado: ni recordatorio ni aviso al dueño todavía', async () => {
  const r = await correrCiclo([viajePendiente({ ofertaDirectaEn: new Date(Date.now() - 20 * 1000) })]);
  assert.equal(r.pushChofer.length, 0);
  assert.equal(r.pushUsuario.length, 0);
});

test('viaje para ahora: recordatorio al chofer a partir del minuto', async () => {
  const r = await correrCiclo([viajePendiente({ ofertaDirectaEn: new Date(Date.now() - 70 * 1000) })]);
  assert.equal(r.pushChofer.length, 1);
  assert.equal(r.pushChofer[0].id, 'c1');
  assert.equal(r.pushUsuario.length, 0, 'todavía no corresponde avisar al dueño');
});

test('viaje para ahora sin respuesta a los 3 min: aviso al dueño una sola vez', async () => {
  const r = await correrCiclo([
    viajePendiente({ ofertaDirectaEn: new Date(Date.now() - 3.5 * MIN), ofertaRecordatorioEn: new Date() }),
  ]);
  assert.equal(r.pushUsuario.length, 1);
  assert.equal(r.pushUsuario[0].id, 'u-duenio');
  assert.match(r.pushUsuario[0].body, /Carlos Cavadini/);
  const marcaAviso = r.updates.find((u) => u.data?.ofertaAvisoDuenioEn);
  assert.ok(marcaAviso, 'marca el aviso para no repetirlo');
  assert.equal(marcaAviso.where.ofertaAvisoDuenioEn, null);

  const yaAvisado = await correrCiclo([
    viajePendiente({
      ofertaDirectaEn: new Date(Date.now() - 10 * MIN),
      ofertaRecordatorioEn: new Date(),
      ofertaAvisoDuenioEn: new Date(),
    }),
  ]);
  assert.equal(yaAvisado.pushUsuario.length, 0);
});

test('programado para mañana: aviso al dueño recién a los 30 min sin respuesta', async () => {
  const manana = new Date(Date.now() + 24 * 60 * MIN);
  const a10 = await correrCiclo([viajePendiente({ fecha: manana, ofertaDirectaEn: new Date(Date.now() - 10 * MIN) })]);
  assert.equal(a10.pushUsuario.length, 0);
  assert.equal(a10.pushChofer.length, 0, 'recordatorio de programados cada 15 min');

  const a20 = await correrCiclo([viajePendiente({ fecha: manana, ofertaDirectaEn: new Date(Date.now() - 20 * MIN) })]);
  assert.equal(a20.pushChofer.length, 1);
  assert.equal(a20.pushUsuario.length, 0);

  const a31 = await correrCiclo([
    viajePendiente({ fecha: manana, ofertaDirectaEn: new Date(Date.now() - 31 * MIN), ofertaRecordatorioEn: new Date() }),
  ]);
  assert.equal(a31.pushUsuario.length, 1);
});

test('programado que falta menos de 1 h: aviso al dueño aunque se haya asignado hace poco', async () => {
  const r = await correrCiclo([
    viajePendiente({ fecha: new Date(Date.now() + 50 * MIN), ofertaDirectaEn: new Date(Date.now() - 2 * MIN) }),
  ]);
  assert.equal(r.pushUsuario.length, 1);
});

test('viaje viejo (hace más de 2 h): no se le sigue recordando al chofer', async () => {
  const r = await correrCiclo([
    viajePendiente({
      fecha: new Date(Date.now() - 12 * 60 * MIN),
      ofertaDirectaEn: new Date(Date.now() - 12 * 60 * MIN),
      ofertaAvisoDuenioEn: new Date(),
    }),
  ]);
  assert.equal(r.pushChofer.length, 0);
});

test('programado aceptado que entra en su ventana: aviso al chofer de que es hora', async () => {
  const r = await correrCiclo(
    [],
    [{ id: 'v9', fecha: new Date(Date.now() + 25 * MIN), origen: 'Plaza', destino: 'Terminal', remiseriaId: 'r1', choferId: 'c1' }]
  );
  assert.equal(r.pushChofer.length, 1);
  assert.match(r.pushChofer[0].title, /hora/i);
});

test('aviso al dueño cuando el chofer acepta o rechaza un viaje normal o ART', async () => {
  const pushUsuario: any[] = [];
  const chofer = { id: 'c1', nombre: 'Carlos', apellido: 'Cavadini', numeroChofer: '07' };
  await withPatches(
    [
      [prisma.remiseriaDuenio, 'findMany', async () => [{ duenio: { userId: 'u-duenio' } }]],
      [pushNotificationService, 'enviarAUsuario', async (id: string, p: any) => (pushUsuario.push({ id, ...p }), true)],
    ],
    async () => {
      await avisarAceptacionOfertaDirecta(viajePendiente({ artEmpresaId: null }), chofer);
      await avisarAceptacionOfertaDirecta(viajePendiente({ id: 'v-art', artEmpresaId: 'art-1' }), chofer);
      await avisarRechazoOfertaDirecta(viajePendiente({ id: 'v-art-2', artEmpresaId: 'art-1' }), chofer);
    }
  );
  assert.equal(pushUsuario.length, 3);
  assert.match(pushUsuario[0].title, /Viaje aceptado/);
  assert.match(pushUsuario[0].body, /Carlos Cavadini/);
  assert.match(pushUsuario[1].title, /Viaje ART aceptado/);
  assert.match(pushUsuario[2].title, /Viaje ART rechazado/);
});
