import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import fs from 'fs';
import path from 'path';
import {
  normalizarTelefonoBloqueo,
  telefonosBloqueoCoinciden,
  esParBloqueado,
  verificarBloqueoMutuoDb,
} from '../src/lib/blockingUtils';
import { UMBRAL_LARGA_DISTANCIA_KM } from '../src/lib/pricingUtils';
import {
  esEmailRealChofer,
  sendViajeAsignadoEmail,
  sendPasswordChangedEmail,
} from '../src/lib/mailer';
import { construirMensajesAsignacion } from '../src/services/driverAssignmentNotificationService';
import {
  getStartOfTodayArgentina,
  liquidacionController,
} from '../src/controllers/liquidacionController';
import {
  initSocket,
  getIO,
  upsertLiveGps,
  getLiveGpsSnapshot,
  limpiarGpsChofer,
  isAllowedCorsOrigin,
  corsOriginValidator,
} from '../src/lib/socket';
import {
  enviarMensajeChat as enviarMensajeChatCliente,
  getCotizacionLargaDistancia,
  bloquearChofer,
  desbloquearChofer,
  getChoferesBloqueados,
  calcularPrecio as calcularPrecioCliente,
  solicitarViaje as solicitarViajeCliente,
  crearReserva as crearReservaCliente,
  enviarAlertaSOS as enviarAlertaSOSCliente,
} from '../src/controllers/clienteController';
import { choferController } from '../src/controllers/choferController';
import { coordinatorDashboardController } from '../src/controllers/coordinatorDashboardController';
import { whatsappBotService } from '../src/services/whatsappBotService';
import { whatsappService } from '../src/services/whatsappService';
import {
  pushNotificationService,
  VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY,
  isVapidConfigured,
} from '../src/services/pushNotificationService';
import { procesarReservasProgramadas } from '../src/services/reservaSchedulerService';
import { invalidateDuenioLookupCache } from '../src/lib/duenioLookupCache';
import { invalidateCoordinadorLookupCache, invalidateRemiseriaCache } from '../src/lib/coordinadorLookupCache';
import { requireRoles } from '../src/middleware/auth';
import { prisma } from '../src/lib/prisma';

function createMockRes() {
  let statusCode = 200;
  let payload: any = null;
  return {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: any) {
      payload = body;
      return this;
    },
    getStatus: () => statusCode,
    getPayload: () => payload,
  };
}

function createMockReq(overrides: Record<string, any> = {}) {
  return {
    params: {},
    query: {},
    body: {},
    headers: {},
    ip: '127.0.0.1',
    get: () => 'node-test-agent',
    ...overrides,
  } as any;
}

type RestoreFn = () => void;

function patchMethod<T extends object, K extends keyof T>(
  obj: T,
  key: K,
  replacement: T[K]
): RestoreFn {
  const original = obj[key];
  (obj as any)[key] = replacement;
  return () => {
    (obj as any)[key] = original;
  };
}

async function withPatches(
  patches: Array<[any, string, any]>,
  fn: () => Promise<void> | void
) {
  invalidateCoordinadorLookupCache();
  invalidateRemiseriaCache();
  const restores: RestoreFn[] = [];
  for (const [obj, key, replacement] of patches) {
    restores.push(patchMethod(obj, key, replacement));
  }
  try {
    await fn();
  } finally {
    for (let i = restores.length - 1; i >= 0; i--) {
      restores[i]();
    }
    invalidateCoordinadorLookupCache();
    invalidateRemiseriaCache();
  }
}

let socketServerInitialized = false;
let httpDummyServer: http.Server | null = null;

function ensureTestIO() {
  if (!socketServerInitialized) {
    httpDummyServer = http.createServer();
    initSocket(httpDummyServer);
    socketServerInitialized = true;
  }
  return getIO();
}

function captureSocketEmissions() {
  const io = ensureTestIO();
  const events: Array<{ room: string; event: string; data: any }> = [];
  const origTo = io.to.bind(io);
  (io as any).to = (room: string) => ({
    emit: (event: string, data: any) => {
      events.push({ room, event, data });
      return true;
    },
  });
  return {
    events,
    restore: () => {
      (io as any).to = origTo;
    },
  };
}

test.after(() => {
  if (socketServerInitialized) {
    try {
      getIO().close();
    } catch {}
    try {
      httpDummyServer?.close();
    } catch {}
  }
});

// ============================================================================
// EXISTING REGRESSION TESTS (Preserved)
// ============================================================================

test('R1/R2 blockingUtils normaliza teléfonos y detecta bloqueos bidireccionales', () => {
  assert.equal(normalizarTelefonoBloqueo('+54 9 2346-123456'), '5492346123456');
  assert.equal(normalizarTelefonoBloqueo('123'), null);
  assert.equal(telefonosBloqueoCoinciden('+54 9 2346 456789', '2346456789'), true);
  assert.equal(telefonosBloqueoCoinciden('2346456789', '2346999999'), false);

  const bloqueos = [
    {
      id: 'b1',
      choferId: 'ch-1',
      clienteId: 'cl-1',
      clienteTelefono: '2346112233',
      bloqueadoPor: 'CLIENTE',
      activo: true,
    },
    {
      id: 'b2',
      choferId: 'ch-2',
      clienteId: null,
      clienteTelefono: '5492346445566',
      bloqueadoPor: 'CHOFER',
      activo: true,
    },
    {
      id: 'b3',
      choferId: 'ch-3',
      clienteId: 'cl-3',
      clienteTelefono: '2346778899',
      bloqueadoPor: 'CLIENTE',
      activo: false,
    },
  ];

  assert.equal(esParBloqueado(bloqueos, 'ch-1', 'cl-1', null), true);
  assert.equal(esParBloqueado(bloqueos, 'ch-1', null, '+54 9 2346 112233'), true);
  assert.equal(esParBloqueado(bloqueos, 'ch-2', null, '2346445566'), true);
  assert.equal(esParBloqueado(bloqueos, 'ch-3', 'cl-3', '2346778899'), false);
  assert.equal(esParBloqueado(bloqueos, 'ch-9', 'cl-1', '2346112233'), false);
});

test('R1 chat interno devuelve HTTP 410 Gone tanto en cliente como en chofer', async () => {
  const resCliente = createMockRes();
  await enviarMensajeChatCliente({ params: { id: 'v1' }, body: { texto: 'hola' } } as any, resCliente as any);
  assert.equal(resCliente.getStatus(), 410);
  assert.equal(resCliente.getPayload()?.success, false);

  const resChofer = createMockRes();
  await choferController.enviarMensajeChat({ params: { viajeId: 'v1' }, body: { texto: 'hola' } } as any, resChofer as any);
  assert.equal(resChofer.getStatus(), 410);
  assert.equal(resChofer.getPayload()?.success, false);
});

test('R3 esEmailRealChofer filtra correos sintéticos y acepta reales', () => {
  assert.equal(esEmailRealChofer('01@brunoremises.com.ar'), false);
  assert.equal(esEmailRealChofer('chofer@bruno.local'), false);
  assert.equal(esEmailRealChofer(''), false);
  assert.equal(esEmailRealChofer('carlos.chofer@gmail.com'), true);
});

test('R3 construirMensajesAsignacion usa "asignado por el dueño" para DUENIO', () => {
  const msgDuenio = construirMensajesAsignacion({
    asignadoPorRol: 'DUENIO',
    choferNombre: 'Juan Pérez',
    pasajeroNombre: 'María Gómez',
    origen: 'Rivadavia 100',
    destino: 'Hospital Municipal',
    precio: 4500,
  });
  assert.equal(msgDuenio.esDuenio, true);
  assert.equal(msgDuenio.etiquetaOrigen, 'asignado por el dueño');
  assert.ok(msgDuenio.whatsappTexto.includes('asignado por el dueño'));
  assert.ok(!msgDuenio.whatsappTexto.toLowerCase().includes('coordinación'));

  const msgCoord = construirMensajesAsignacion({
    asignadoPorRol: 'COORDINADOR',
    choferNombre: 'Juan Pérez',
    origen: 'Rivadavia 100',
    destino: 'Terminal',
  });
  assert.equal(msgCoord.esDuenio, false);
  assert.ok(msgCoord.whatsappTexto.includes('asignado por la coordinación'));
});

test('R3 getStartOfTodayArgentina calcula medianoche UTC-3 sin deriva por zona del servidor', () => {
  const antesMedianocheAr = new Date('2026-12-01T02:30:00.000Z');
  assert.equal(getStartOfTodayArgentina(antesMedianocheAr).toISOString(), '2026-11-30T03:00:00.000Z');

  const despuesMedianocheAr = new Date('2026-12-01T03:05:00.000Z');
  assert.equal(getStartOfTodayArgentina(despuesMedianocheAr).toISOString(), '2026-12-01T03:00:00.000Z');
});

test('R4 snapshot de GPS en vivo guarda, consulta y limpia coordenadas (incluyendo Auto Propio)', () => {
  upsertLiveGps({
    choferId: 'ch-auto-propio',
    remiseriaId: 'rem-1',
    lat: -34.8961,
    lng: -60.0191,
    estado: 'disponible',
    ultimaActualizacion: '2026-12-01T10:00:00.000Z',
  });

  const snap1 = getLiveGpsSnapshot();
  assert.equal(snap1.byChofer['ch-auto-propio']?.lat, -34.8961);
  assert.equal(snap1.byChofer['ch-auto-propio']?.lng, -60.0191);

  limpiarGpsChofer('ch-auto-propio', null);
  const snap2 = getLiveGpsSnapshot();
  assert.equal(snap2.byChofer['ch-auto-propio'], undefined);
});

test('R5 umbral de larga distancia es 20 km y getCotizacionLargaDistancia protege acceso cruzado', async () => {
  assert.equal(UMBRAL_LARGA_DISTANCIA_KM, 20);

  const origFindUnique = prisma.cotizacionLargaDistancia.findUnique;
  (prisma.cotizacionLargaDistancia as any).findUnique = async () => ({
    id: 'cot-1',
    clienteId: 'cl-otro',
    estado: 'COTIZADA',
    precioAsignado: 35000,
    notasCoordinador: null,
    distanciaKm: 32,
    origen: 'Chivilcoy',
    destino: 'Alberti',
    cotizadaEn: new Date(),
  });

  try {
    const res403 = createMockRes();
    await getCotizacionLargaDistancia(
      { params: { id: 'cot-1' }, user: { id: 'u1', rol: 'CLIENTE', cliente: { id: 'cl-mio' } } } as any,
      res403 as any
    );
    assert.equal(res403.getStatus(), 403);

    const res200 = createMockRes();
    await getCotizacionLargaDistancia(
      { params: { id: 'cot-1' }, user: { id: 'u2', rol: 'CLIENTE', cliente: { id: 'cl-otro' } } } as any,
      res200 as any
    );
    assert.equal(res200.getStatus(), 200);
    assert.equal(res200.getPayload()?.data?.precioAsignado, 35000);
  } finally {
    (prisma.cotizacionLargaDistancia as any).findUnique = origFindUnique;
  }
});

test('R3 alertas-pendientes requiere rol DUENIO o ADMIN (bloquea COORDINADOR con 403)', () => {
  const mw = requireRoles('DUENIO', 'ADMIN');
  const res403 = createMockRes();
  let nextCalled = false;
  mw({ user: { id: 'u-coord', rol: 'COORDINADOR' } } as any, res403 as any, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(res403.getStatus(), 403);
});

// ============================================================================
// R1: APP CLIENTE (BLOQUEO CHOFER + LARGA DISTANCIA >= 20 KM + SOLICITAR)
// ============================================================================

test('R1 verificarBloqueoMutuoDb detecta bloqueo bidireccional en BD por clienteId o teléfono', async () => {
  await withPatches(
    [
      [
        prisma.bloqueoClienteChofer,
        'findMany',
        async () => [
          {
            id: 'blk-1',
            choferId: 'ch-99',
            clienteId: null,
            clienteTelefono: '2346556677',
            bloqueadoPor: 'CHOFER',
            activo: true,
          },
        ],
      ],
    ],
    async () => {
      const hit = await verificarBloqueoMutuoDb({
        remiseriaId: 'rem-1',
        choferId: 'ch-99',
        clienteTelefono: '+54 9 2346 556677',
      });
      assert.ok(hit);
      assert.equal(hit?.id, 'blk-1');

      const miss = await verificarBloqueoMutuoDb({
        remiseriaId: 'rem-1',
        choferId: 'ch-99',
        clienteTelefono: '2346000000',
      });
      assert.equal(miss, null);
    }
  );
});

test('R1 clienteController bloquearChofer, getChoferesBloqueados y desbloquearChofer gestionan exclusión de chofer', async () => {
  let createdData: any = null;
  let updatedManyArgs: any = null;

  await withPatches(
    [
      [
        prisma.chofer,
        'findUnique',
        async () => ({
          id: 'ch-10',
          remiseriaId: 'rem-1',
          nombre: 'Carlos',
          apellido: 'Gómez',
          numeroChofer: '10',
        }),
      ],
      [prisma.bloqueoClienteChofer, 'findFirst', async () => null],
      [
        prisma.bloqueoClienteChofer,
        'create',
        async (args: any) => {
          createdData = args.data;
          return {
            id: 'blk-new',
            ...args.data,
            chofer: { id: 'ch-10', nombre: 'Carlos', apellido: 'Gómez', numeroChofer: '10' },
          };
        },
      ],
      [
        prisma.bloqueoClienteChofer,
        'findMany',
        async () => [
          {
            id: 'blk-new',
            choferId: 'ch-10',
            bloqueadoPor: 'CLIENTE',
            motivo: 'Mala experiencia',
            viajeOrigenId: 'v-10',
            createdAt: new Date(),
            chofer: { id: 'ch-10', nombre: 'Carlos', apellido: 'Gómez', numeroChofer: '10' },
          },
        ],
      ],
      [
        prisma.bloqueoClienteChofer,
        'updateMany',
        async (args: any) => {
          updatedManyArgs = args;
          return { count: 1 };
        },
      ],
    ],
    async () => {
      const reqUser = {
        id: 'u-cli-1',
        rol: 'CLIENTE',
        cliente: { id: 'cl-1', telefono: '+54 9 2346 111222' },
      };

      const resBlock = createMockRes();
      await bloquearChofer(
        createMockReq({
          user: reqUser,
          body: { choferId: 'ch-10', viajeOrigenId: 'v-10', motivo: 'Mala experiencia' },
        }),
        resBlock as any
      );
      assert.equal(resBlock.getStatus(), 201);
      assert.equal(resBlock.getPayload()?.success, true);
      assert.equal(createdData.bloqueadoPor, 'CLIENTE');
      assert.equal(createdData.clienteTelefono, '5492346111222');

      const resList = createMockRes();
      await getChoferesBloqueados(createMockReq({ user: reqUser }), resList as any);
      assert.equal(resList.getStatus(), 200);
      assert.equal(resList.getPayload()?.data?.length, 1);
      assert.equal(resList.getPayload()?.data?.[0]?.choferId, 'ch-10');

      const resUnblock = createMockRes();
      await desbloquearChofer(
        createMockReq({ user: reqUser, params: { choferId: 'ch-10' } }),
        resUnblock as any
      );
      assert.equal(resUnblock.getStatus(), 200);
      assert.equal(resUnblock.getPayload()?.data?.removed, true);
      assert.equal(updatedManyArgs?.data?.activo, false);
    }
  );
});

test('R1/R5 calcularPrecio oculta precio >= 20 km y emitir alerta al coordinador; solicitarViaje exige cotización', async () => {
  const sock = captureSocketEmissions();
  let createdCotizacionData: any = null;
  let createdViajeData: any = null;
  let cotizacionUpdatedData: any = null;

  const remiseriaMock = {
    id: 'rem-1',
    estado: true,
    agenciaAbierta: true,
    cierreAutomaticoFiestas: false,
    latitud: -34.9011,
    longitud: -60.0138,
    bajadaBandera: 3500,
    valorKm: 1200,
    valorKmRuta: 900,
  };

  try {
    await withPatches(
      [
        [globalThis, 'fetch', async () => ({ ok: false })],
        [prisma.remiseria, 'findFirst', async () => remiseriaMock],
        [prisma.remiseria, 'findUnique', async () => remiseriaMock],
        [
          prisma.cliente,
          'findUnique',
          async () => ({
            id: 'cl-1',
            nombre: 'Ana',
            apellido: 'López',
            telefono: '2346998877',
            email: 'ana@test.com',
            cuentaCorrienteHabilitada: false,
            preferenciaSexoChofer: 'INDISTINTO',
            remiseriaId: 'rem-1',
          }),
        ],
        [prisma.cotizacionLargaDistancia, 'findFirst', async () => null],
        [
          prisma.cotizacionLargaDistancia,
          'create',
          async (args: any) => {
            createdCotizacionData = args.data;
            return { id: 'cot-r5-1', ...args.data };
          },
        ],
        [
          prisma.cotizacionLargaDistancia,
          'findUnique',
          async () => ({
            id: 'cot-r5-1',
            clienteId: 'cl-1',
            estado: 'COTIZADA',
            precioAsignado: 42500,
            distanciaKm: 33.4,
          }),
        ],
        [
          prisma.cotizacionLargaDistancia,
          'update',
          async (args: any) => {
            cotizacionUpdatedData = args.data;
            return { id: 'cot-r5-1', ...args.data };
          },
        ],
        [
          prisma,
          '$transaction',
          async (ops: any[]) => Promise.all(ops),
        ],
        [
          prisma.viaje,
          'create',
          async (args: any) => {
            createdViajeData = args.data;
            return { id: 'v-r5-1', ...args.data };
          },
        ],
        [prisma.viaje, 'findMany', async () => []],
        [prisma.chofer, 'findMany', async () => []],
        [pushNotificationService, 'enviarAChoferesDeRemiseria', async () => true],
        [whatsappBotService, 'enviarSaludoCumpleaniosPasajero', async () => false],
      ],
      async () => {
        // 1. Calcular precio Chivilcoy -> Alberti (~30 km)
        const resCalc = createMockRes();
        await calcularPrecioCliente(
          createMockReq({
            body: {
              origen: 'Plaza 25 de Mayo, Chivilcoy',
              destino: 'Alberti Centro',
              latitudOrigen: -34.8968,
              longitudOrigen: -60.019,
              latitudDestino: -35.0318,
              longitudDestino: -60.2804,
              clienteId: 'cl-1',
            },
          }),
          resCalc as any
        );
        assert.equal(resCalc.getStatus(), 200);
        const calcData = resCalc.getPayload()?.data;
        assert.equal(calcData.precioEstimado, null);
        assert.equal(calcData.requiereCotizacionCoordinador, true);
        assert.equal(calcData.esLargaDistancia, true);
        assert.equal(calcData.cotizacionId, 'cot-r5-1');
        assert.equal(createdCotizacionData.canal, 'APP');
        assert.equal(createdCotizacionData.estado, 'PENDIENTE_PRECIO');
        assert.ok(
          sock.events.some(
            (e) => e.room === 'rem-1' && e.event === 'cotizacion_larga_distancia_solicitada'
          )
        );

        // 2. Intentar solicitar viaje >= 20 km SIN cotizacionId -> 400 REQUIERE_COTIZACION_COORDINADOR
        const resReject = createMockRes();
        await solicitarViajeCliente(
          createMockReq({
            user: {
              id: 'u-cli-1',
              rol: 'CLIENTE',
              cliente: {
                id: 'cl-1',
                nombre: 'Ana',
                apellido: 'López',
                telefono: '2346998877',
                email: 'ana@test.com',
              },
            },
            body: {
              origen: 'Plaza 25 de Mayo, Chivilcoy',
              destino: 'Alberti Centro',
              latitudOrigen: -34.8968,
              longitudOrigen: -60.019,
              latitudDestino: -35.0318,
              longitudDestino: -60.2804,
            },
          }),
          resReject as any
        );
        assert.equal(resReject.getStatus(), 400);
        assert.equal(resReject.getPayload()?.code, 'REQUIERE_COTIZACION_COORDINADOR');

        // 3. Solicitar viaje CON cotizacionId ya COTIZADA -> 200 usa precioAsignado y marca ACEPTADA
        const resAccept = createMockRes();
        await solicitarViajeCliente(
          createMockReq({
            user: {
              id: 'u-cli-1',
              rol: 'CLIENTE',
              cliente: {
                id: 'cl-1',
                nombre: 'Ana',
                apellido: 'López',
                telefono: '2346998877',
                email: 'ana@test.com',
              },
            },
            body: {
              origen: 'Plaza 25 de Mayo, Chivilcoy',
              destino: 'Alberti Centro',
              latitudOrigen: -34.8968,
              longitudOrigen: -60.019,
              latitudDestino: -35.0318,
              longitudDestino: -60.2804,
              cotizacionId: 'cot-r5-1',
            },
          }),
          resAccept as any
        );
        assert.equal(resAccept.getStatus(), 200);
        assert.equal(createdViajeData.precio, 42500);
        assert.equal(cotizacionUpdatedData.estado, 'ACEPTADA');
        assert.equal(cotizacionUpdatedData.viajeId, 'v-r5-1');
      }
    );
  } finally {
    sock.restore();
  }
});

test('R5 getCotizacionLargaDistancia rechaza con 403 cotizaciones anónimas (clienteId null)', async () => {
  await withPatches(
    [
      [
        prisma.cotizacionLargaDistancia,
        'findUnique',
        async () => ({
          id: 'cot-anon',
          clienteId: null,
          estado: 'COTIZADA',
          precioAsignado: 30000,
          notasCoordinador: null,
          distanciaKm: 28,
          origen: 'A',
          destino: 'B',
          cotizadaEn: new Date(),
        }),
      ],
    ],
    async () => {
      const res = createMockRes();
      await getCotizacionLargaDistancia(
        createMockReq({
          params: { id: 'cot-anon' },
          user: { id: 'u1', rol: 'CLIENTE', cliente: { id: 'cl-1' } },
        }),
        res as any
      );
      assert.equal(res.getStatus(), 403);
    }
  );
});

// ============================================================================
// R2: APP CHOFERES
// ============================================================================

test('R2 updateMiPerfil persiste aceptaMascotas, aceptaSillaRuedas y aceptaBaul', async () => {
  let updatedData: any = null;
  await withPatches(
    [
      [
        prisma.chofer,
        'findUnique',
        async () => ({ id: 'ch-1', remiseriaId: 'rem-1', vehiculoId: null, vehiculo: null }),
      ],
      [
        prisma.chofer,
        'update',
        async (args: any) => {
          updatedData = args.data;
          return {
            id: 'ch-1',
            nombre: 'Luis',
            apellido: 'Díaz',
            ...args.data,
            vehiculo: null,
            remiseria: { id: 'rem-1', nombreFantasia: 'Bruno' },
          };
        },
      ],
    ],
    async () => {
      const res = createMockRes();
      await choferController.updateMiPerfil(
        createMockReq({
          user: { id: 'u-ch-1', rol: 'CHOFER', chofer: { id: 'ch-1' } },
          body: { aceptaMascotas: true, aceptaSillaRuedas: false, aceptaBaul: false },
        }),
        res as any
      );
      assert.equal(res.getStatus(), 200);
      assert.equal(updatedData.aceptaMascotas, true);
      assert.equal(updatedData.aceptaSillaRuedas, false);
      assert.equal(updatedData.aceptaBaul, false);
      assert.equal(res.getPayload()?.data?.aceptaMascotas, true);
      assert.equal(res.getPayload()?.data?.aceptaSillaRuedas, false);
      assert.equal(res.getPayload()?.data?.aceptaBaul, false);
    }
  );
});

test('R2 getMiEstado entrega viaje PENDIENTE asignado directamente aunque el chofer esté desconectado', async () => {
  await withPatches(
    [
      [
        prisma.chofer,
        'findUnique',
        async () => ({
          id: 'ch-off-1',
          numeroChofer: '22',
          nombre: 'Mario',
          apellido: 'Sosa',
          dni: '30111222',
          sexo: 'MASCULINO',
          telefono: '2346123123',
          email: 'mario@gmail.com',
          estado: 'ACTIVO',
          motivoRechazo: null,
          observaciones: null,
          esPropietario: true,
          esFranquero: false,
          aceptaMascotas: true,
          aceptaSillaRuedas: true,
          comisionPorcentaje: 30,
          isOnline: false,
          enParadaVirtual: false,
          paradaVirtualIngreso: null,
          rechazosConsecutivos: 0,
          remiseriaId: 'rem-1',
          vehiculoId: 'veh-22',
          categoriaLicencia: 'D1',
          vtoLicencia: new Date(Date.now() + 86400000 * 100),
          updatedAt: new Date(),
          vehiculo: {
            id: 'veh-22',
            patente: 'AA123BB',
            marca: 'Fiat',
            modelo: 'Cronos',
            color: 'Blanco',
            vtoVtv: new Date(Date.now() + 86400000 * 100),
            vtoMatafuego: new Date(Date.now() + 86400000 * 100),
            vtoSeguro: new Date(Date.now() + 86400000 * 100),
          },
          remiseria: {
            id: 'rem-1',
            nombreFantasia: 'Remises Bruno',
            direccion: 'Sarmiento 271',
            latitud: -34.9011,
            longitud: -60.0138,
          },
        }),
      ],
      [
        prisma.viaje,
        'findMany',
        async (args: any) => {
          // 1st call: viajesActivosChofer -> [], 2nd: viajesEnCursoRemiseria -> [], 3rd: candidatosViajes -> direct trip, 4th: viajesProgramados -> []
          if (args?.where?.estado === 'PENDIENTE') {
            return [
              {
                id: 'v-direct-1',
                estado: 'PENDIENTE',
                prioridad: 'ALTA',
                fecha: new Date(),
                createdAt: new Date(),
                artEmpresaId: null,
                choferId: 'ch-off-1',
                asignadoPorRol: 'DUENIO',
                conMascota: false,
                conSillaRuedas: false,
                cantidadPasajeros: 1,
                cantidadVehiculos: 1,
                vehiculoNumero: 1,
                grupoViajeId: null,
                cliente: null,
              },
            ];
          }
          return [];
        },
      ],
      [prisma.chofer, 'findMany', async () => []],
      [prisma.turnoChofer, 'findFirst', async () => null],
      [prisma.bloqueoClienteChofer, 'findMany', async () => []],
      [prisma.reserva, 'findMany', async () => []],
    ],
    async () => {
      const res = createMockRes();
      await choferController.getMiEstado(
        createMockReq({ user: { id: 'u-ch-off', rol: 'CHOFER', chofer: { id: 'ch-off-1' } } }),
        res as any
      );
      assert.equal(res.getStatus(), 200);
      const data = res.getPayload()?.data;
      assert.equal(data.viajesDisponibles.length, 1);
      assert.equal(data.viajesDisponibles[0].id, 'v-direct-1');
      assert.equal(data.viajesDisponibles[0].motivoOferta, 'ASIGNADO_DIRECTO');
      assert.equal(data.viajesDisponibles[0].asignadoPorRol, 'DUENIO');
    }
  );
});

test('R2 aceptarViaje permite aceptar asignación directa offline (activa isOnline y TurnoChofer) y rechaza bloqueados con 403', async () => {
  const sock = captureSocketEmissions();
  let choferUpdatedOnline = false;
  let turnoCreated = false;

  try {
    // Caso 1: Aceptación directa estando offline
    await withPatches(
      [
        [
          prisma.chofer,
          'findUnique',
          async () => ({
            id: 'ch-off-2',
            nombre: 'Pedro',
            apellido: 'Ruiz',
            sexo: 'MASCULINO',
            isOnline: false,
            vehiculoId: 'veh-2',
            aceptaMascotas: true,
            aceptaSillaRuedas: true,
          }),
        ],
        [
          prisma.viaje,
          'findUnique',
          async (args: any) => {
            if (args?.include) {
              return {
                id: 'v-dir-2',
                remiseriaId: 'rem-1',
                choferId: 'ch-off-2',
                vehiculoId: 'veh-2',
                clienteId: 'cl-2',
                clienteTelefono: null,
                estado: 'ACEPTADO',
                asignadoPorRol: 'DUENIO',
                origen: 'Sarmiento 100',
                destino: 'Terminal',
                cliente: null,
                chofer: { id: 'ch-off-2', nombre: 'Pedro', apellido: 'Ruiz', vehiculo: null },
                vehiculo: { id: 'veh-2', marca: 'VW', modelo: 'Voyage', color: 'Gris', patente: 'AC999ZZ' },
                remiseria: { latitud: -34.9011, longitud: -60.0138 },
              };
            }
            return {
              id: 'v-dir-2',
              remiseriaId: 'rem-1',
              choferId: 'ch-off-2',
              vehiculoId: null,
              clienteId: 'cl-2',
              clienteTelefono: null,
              estado: 'PENDIENTE',
              preferenciaSexoChofer: 'INDISTINTO',
              conMascota: false,
              conSillaRuedas: false,
            };
          },
        ],
        [prisma.viaje, 'findMany', async () => []],
        [prisma.viaje, 'updateMany', async () => ({ count: 1 })],
        [
          prisma.chofer,
          'update',
          async (args: any) => {
            if (args?.data?.isOnline === true) choferUpdatedOnline = true;
            return { id: 'ch-off-2', ...args.data };
          },
        ],
        [prisma.turnoChofer, 'findFirst', async () => null],
        [
          prisma.turnoChofer,
          'create',
          async () => {
            turnoCreated = true;
            return { id: 'turno-1', activo: true };
          },
        ],
        [prisma.deudaCancelacion, 'findMany', async () => []],
      ],
      async () => {
        const res = createMockRes();
        await choferController.aceptarViaje(
          createMockReq({
            params: { viajeId: 'v-dir-2' },
            user: { id: 'u-ch-off-2', rol: 'CHOFER', chofer: { id: 'ch-off-2' } },
          }),
          res as any
        );
        assert.equal(res.getStatus(), 200);
        assert.equal(choferUpdatedOnline, true);
        assert.equal(turnoCreated, true);
      }
    );

    // Caso 2: Viaje libre (choferId: null) con bloqueo activo -> 403
    await withPatches(
      [
        [
          prisma.chofer,
          'findUnique',
          async () => ({
            id: 'ch-blk',
            nombre: 'Pedro',
            apellido: 'Ruiz',
            sexo: 'MASCULINO',
            isOnline: true,
            vehiculoId: 'veh-2',
            aceptaMascotas: true,
            aceptaSillaRuedas: true,
          }),
        ],
        [
          prisma.viaje,
          'findUnique',
          async () => ({
            id: 'v-blk',
            remiseriaId: 'rem-1',
            choferId: null,
            clienteId: 'cl-blk',
            clienteTelefono: '2346888999',
            estado: 'PENDIENTE',
            preferenciaSexoChofer: 'INDISTINTO',
            conMascota: false,
            conSillaRuedas: false,
          }),
        ],
        [
          prisma.bloqueoClienteChofer,
          'findMany',
          async () => [
            {
              id: 'b-99',
              choferId: 'ch-blk',
              clienteId: 'cl-blk',
              clienteTelefono: '2346888999',
              bloqueadoPor: 'CLIENTE',
              activo: true,
            },
          ],
        ],
      ],
      async () => {
        const res403 = createMockRes();
        await choferController.aceptarViaje(
          createMockReq({
            params: { viajeId: 'v-blk' },
            user: { id: 'u-ch-blk', rol: 'CHOFER', chofer: { id: 'ch-blk' } },
          }),
          res403 as any
        );
        assert.equal(res403.getStatus(), 403);
        assert.ok(String(res403.getPayload()?.message || '').toLowerCase().includes('bloqueo'));
      }
    );
  } finally {
    sock.restore();
  }
});

test('R2 calcularPrecioChofer devuelve precio estimado incluso para >= 20 km (sin retención R5)', async () => {
  const remiseriaMock = {
    id: 'rem-1',
    estado: true,
    latitud: -34.9011,
    longitud: -60.0138,
    bajadaBandera: 3500,
    valorKm: 1200,
    valorKmRuta: 900,
  };
  await withPatches(
    [
      [globalThis, 'fetch', async () => ({ ok: false })],
      [prisma.remiseria, 'findFirst', async () => remiseriaMock],
    ],
    async () => {
      const res = createMockRes();
      await choferController.calcularPrecioChofer(
        createMockReq({
          user: { id: 'u-ch', rol: 'CHOFER', chofer: { id: 'ch-1' } },
          body: {
            origen: 'Chivilcoy',
            destino: 'Alberti',
            latitudOrigen: -34.8968,
            longitudOrigen: -60.019,
            latitudDestino: -35.0318,
            longitudDestino: -60.2804,
          },
        }),
        res as any
      );
      assert.equal(res.getStatus(), 200);
      const data = res.getPayload()?.data;
      assert.equal(typeof data.precioEstimado, 'number');
      assert.ok(data.precioEstimado > 0);
      assert.ok(data.distancia >= 20);
    }
  );
});

test('R2/R4 enviarAlertaSosChofer y enviarAlertaSOS cliente emiten alerta_sos_recibida con esquema unificado', async () => {
  const sock = captureSocketEmissions();
  try {
    await withPatches(
      [
        [
          prisma.chofer,
          'findUnique',
          async () => ({
            id: 'ch-sos-1',
            userId: 'u-ch-sos',
            remiseriaId: 'rem-1',
            nombre: 'Jorge',
            apellido: 'Méndez',
            numeroChofer: '07',
            telefono: '2346500100',
            email: 'jorge@test.com',
            vehiculo: {
              id: 'v-7',
              marca: 'Chevrolet',
              modelo: 'Prisma',
              patente: 'AD007XX',
              latitud: -34.9,
              longitud: -60.01,
            },
          }),
        ],
        [
          prisma.viaje,
          'findFirst',
          async () => ({
            id: 'viaje-sos-1',
            clienteNombre: 'Lucía Paz',
            clienteTelefono: '2346700800',
          }),
        ],
        [
          prisma.viaje,
          'findUnique',
          async () => ({
            id: 'viaje-sos-1',
            remiseriaId: 'rem-1',
            choferId: 'ch-sos-1',
            clienteNombre: 'Lucía Paz',
            clienteTelefono: '2346700800',
            remiseria: { telefono: '2346427637' },
            chofer: { nombre: 'Jorge', apellido: 'Méndez', numeroChofer: '07' },
            vehiculo: { marca: 'Chevrolet', modelo: 'Prisma', patente: 'AD007XX' },
          }),
        ],
        [prisma.appUsage, 'create', async () => ({ id: 'log-1' })],
      ],
      async () => {
        const resChoferSos = createMockRes();
        await choferController.enviarAlertaSosChofer(
          createMockReq({
            user: { id: 'u-ch-sos', rol: 'CHOFER', chofer: { id: 'ch-sos-1' } },
            body: { lat: -34.91, lon: -60.02, mensaje: 'Emergencia en ruta 5' },
          }),
          resChoferSos as any
        );
        assert.equal(resChoferSos.getStatus(), 200);
        assert.equal(resChoferSos.getPayload()?.data?.emitido, true);

        const evChofer = sock.events.find(
          (e) => e.event === 'alerta_sos_recibida' && e.data?.tipoEmisor === 'CHOFER'
        );
        assert.ok(evChofer);
        assert.equal(evChofer.room, 'rem-1');
        assert.equal(evChofer.data.choferId, 'ch-sos-1');
        assert.equal(evChofer.data.numeroChofer, '07');
        assert.equal(evChofer.data.patente, 'AD007XX');
        assert.deepEqual(evChofer.data.coords, { lat: -34.91, lon: -60.02 });

        const resClienteSos = createMockRes();
        await enviarAlertaSOSCliente(
          createMockReq({
            params: { id: 'viaje-sos-1' },
            user: {
              id: 'u-cli-sos',
              rol: 'CLIENTE',
              cliente: { nombre: 'Lucía', apellido: 'Paz', telefono: '2346700800' },
            },
            body: { lat: '-34.92', lon: '-60.03' },
          }),
          resClienteSos as any
        );
        assert.equal(resClienteSos.getStatus(), 200);
        const evCliente = sock.events.find(
          (e) => e.event === 'alerta_sos_recibida' && e.data?.tipoEmisor === 'CLIENTE'
        );
        assert.ok(evCliente);
        assert.equal(evCliente.data.viajeId, 'viaje-sos-1');
        assert.equal(evCliente.data.clienteNombre, 'Lucía Paz');
        assert.deepEqual(evCliente.data.coords, { lat: -34.92, lon: -60.03 });
      }
    );
  } finally {
    sock.restore();
  }
});

test('R2 crearPedidoPropio crea viajes INMEDIATO (ACEPTADO o EN_CURSO con yaAbordo) y bloquea duplicado con 409', async () => {
  const sock = captureSocketEmissions();
  let createdPayloads: any[] = [];
  let hasActive = false;

  try {
    await withPatches(
      [
        [
          prisma.chofer,
          'findUnique',
          async () => ({
            id: 'ch-prop-1',
            remiseriaId: 'rem-1',
            vehiculoId: 'veh-1',
            nombre: 'Martín',
            apellido: 'Silva',
            vehiculo: { id: 'veh-1', patente: 'AE111AA' },
            remiseria: { bajadaBandera: 3500 },
          }),
        ],
        [
          prisma.viaje,
          'findFirst',
          async () => (hasActive ? { id: 'v-activo' } : null),
        ],
        [
          prisma.viaje,
          'create',
          async (args: any) => {
            createdPayloads.push(args.data);
            return { id: `vp-${createdPayloads.length}`, ...args.data };
          },
        ],
        [prisma.chofer, 'update', async () => ({ id: 'ch-prop-1', isOnline: true })],
        [prisma.turnoChofer, 'findFirst', async () => ({ id: 't-1', activo: true })],
      ],
      async () => {
        // 1. yaAbordo = false -> ACEPTADO
        const resAceptado = createMockRes();
        await choferController.crearPedidoPropio(
          createMockReq({
            user: { id: 'u-ch-prop', rol: 'CHOFER', chofer: { id: 'ch-prop-1' } },
            body: {
              origen: 'Av. Villarino 200',
              destino: 'Terminal Chivilcoy',
              precio: 4200,
              metodoPago: 'EFECTIVO',
              yaAbordo: false,
            },
          }),
          resAceptado as any
        );
        assert.equal(resAceptado.getStatus(), 201);
        assert.equal(createdPayloads[0].estado, 'ACEPTADO');
        assert.equal(createdPayloads[0].asignadoPorRol, 'CHOFER');
        assert.equal(createdPayloads[0].precio, 4000);

        // 2. yaAbordo = true -> EN_CURSO
        const resEnCurso = createMockRes();
        await choferController.crearPedidoPropio(
          createMockReq({
            user: { id: 'u-ch-prop', rol: 'CHOFER', chofer: { id: 'ch-prop-1' } },
            body: {
              origen: 'Plaza España',
              yaAbordo: true,
              metodoPago: 'TRANSFERENCIA',
            },
          }),
          resEnCurso as any
        );
        assert.equal(resEnCurso.getStatus(), 201);
        assert.equal(createdPayloads[1].estado, 'EN_CURSO');
        assert.equal(createdPayloads[1].esViajeCalle, true);
        assert.equal(createdPayloads[1].metodoPago, 'TRANSFERENCIA');

        // 3. Con viaje activo -> 409
        hasActive = true;
        const res409 = createMockRes();
        await choferController.crearPedidoPropio(
          createMockReq({
            user: { id: 'u-ch-prop', rol: 'CHOFER', chofer: { id: 'ch-prop-1' } },
            body: { origen: 'Otro lugar' },
          }),
          res409 as any
        );
        assert.equal(res409.getStatus(), 409);
      }
    );
  } finally {
    sock.restore();
  }
});

test('R2 crearReservaPropia, iniciarReservaPropia y cancelarReservaPropia gestionan reservas propias del chofer', async () => {
  const sock = captureSocketEmissions();
  let reservaStore: any = null;
  let viajeCreatedFromReserva: any = null;

  try {
    await withPatches(
      [
        [
          prisma.chofer,
          'findUnique',
          async () => ({
            id: 'ch-res-1',
            remiseriaId: 'rem-1',
            vehiculoId: 'veh-5',
            nombre: 'Pablo',
            apellido: 'Núñez',
            vehiculo: { id: 'veh-5', patente: 'AF555FF' },
            remiseria: { bajadaBandera: 3500 },
          }),
        ],
        [
          prisma.reserva,
          'create',
          async (args: any) => {
            reservaStore = { id: 'res-prop-1', ...args.data };
            return reservaStore;
          },
        ],
        [prisma.reserva, 'findUnique', async () => reservaStore],
        [
          prisma.reserva,
          'update',
          async (args: any) => {
            reservaStore = { ...reservaStore, ...args.data };
            return reservaStore;
          },
        ],
        [prisma.viaje, 'findFirst', async () => null],
        [
          prisma.viaje,
          'create',
          async (args: any) => {
            viajeCreatedFromReserva = { id: 'v-from-res', ...args.data };
            return viajeCreatedFromReserva;
          },
        ],
        [
          prisma,
          '$transaction',
          async (fn: any) => fn(prisma),
        ],
        [prisma.chofer, 'update', async () => ({ id: 'ch-res-1', isOnline: true })],
      ],
      async () => {
        const userChofer = { id: 'u-ch-res', rol: 'CHOFER', chofer: { id: 'ch-res-1' } };

        const resCrear = createMockRes();
        await choferController.crearReservaPropia(
          createMockReq({
            user: userChofer,
            body: {
              origen: 'Rivadavia 300',
              destino: 'Estación Sud',
              fechaInicio: '2026-12-10',
              horaInicio: '14:30',
              clienteNombre: 'Marta',
              precioEstimado: 6800,
            },
          }),
          resCrear as any
        );
        assert.equal(resCrear.getStatus(), 201);
        assert.equal(reservaStore.choferId, 'ch-res-1');
        assert.equal(reservaStore.precioEstimado, 6800);
        assert.equal(reservaStore.estado, 'ACTIVA');

        const resIniciar = createMockRes();
        await choferController.iniciarReservaPropia(
          createMockReq({ user: userChofer, params: { id: 'res-prop-1' } }),
          resIniciar as any
        );
        assert.equal(resIniciar.getStatus(), 201);
        assert.equal(viajeCreatedFromReserva.precio, 6800);
        assert.equal(viajeCreatedFromReserva.estado, 'ACEPTADO');
        assert.equal(reservaStore.estado, 'COMPLETADA');

        // Re-activar para probar cancelar
        reservaStore.estado = 'ACTIVA';
        const resCancelar = createMockRes();
        await choferController.cancelarReservaPropia(
          createMockReq({ user: userChofer, params: { id: 'res-prop-1' } }),
          resCancelar as any
        );
        assert.equal(resCancelar.getStatus(), 200);
        assert.equal(reservaStore.estado, 'CANCELADA');
      }
    );
  } finally {
    sock.restore();
  }
});

// ============================================================================
// R3: PANEL DEL DUEÑO
// ============================================================================

test('R3 createViaje con rol DUENIO y clienteTelefono vacío asigna asignadoPorRol=DUENIO, notifica offline "asignado por el dueño" y rechaza bloqueados con 409 salvo forzarBloqueo', async () => {
  const sock = captureSocketEmissions();
  const waSent: Array<{ tel: string; text: string }> = [];
  const pushSent: Array<{ choferId: string; payload: any }> = [];
  let createdViajeData: any = null;
  let bloqueadoActivo = false;

  try {
    await withPatches(
      [
        [prisma.coordinador, 'findFirst', async () => null],
        [
          prisma.duenio,
          'findUnique',
          async () => ({
            id: 'du-1',
            remiserias: [{ remiseriaId: 'rem-du-1' }],
          }),
        ],
        [
          prisma.chofer,
          'findFirst',
          async () => ({ id: 'ch-du-1' }),
        ],
        [
          prisma.chofer,
          'findUnique',
          async () => ({
            id: 'ch-du-1',
            nombre: 'Roberto',
            apellido: 'Funes',
            telefono: '2346600700',
            email: '05@brunoremises.com.ar',
            isOnline: false,
            vehiculoId: 'veh-du-1',
          }),
        ],
        [
          prisma.bloqueoClienteChofer,
          'findMany',
          async () =>
            bloqueadoActivo
              ? [
                  {
                    id: 'b-du',
                    choferId: 'ch-du-1',
                    clienteId: 'cl-du-1',
                    clienteTelefono: null,
                    bloqueadoPor: 'CLIENTE',
                    activo: true,
                  },
                ]
              : [],
        ],
        [
          prisma.cliente,
          'findUnique',
          async () => ({ cuentaCorrienteHabilitada: false, preferenciaSexoChofer: 'INDISTINTO' }),
        ],
        [
          prisma.viaje,
          'create',
          async (args: any) => {
            createdViajeData = args.data;
            return { id: 'v-du-1', ...args.data };
          },
        ],
        [prisma.appUsage, 'create', async () => ({ id: 'usage-1' })],
        [
          pushNotificationService,
          'enviarAChofer',
          async (choferId: string, payload: any) => {
            pushSent.push({ choferId, payload });
            return true;
          },
        ],
        [
          whatsappService,
          'enviarTexto',
          async (tel: string, text: string) => {
            waSent.push({ tel, text });
            return { success: true };
          },
        ],
      ],
      async () => {
        const userDuenio = { id: 'u-duenio-1', rol: 'DUENIO', email: 'duenio@remises.com' };

        // 1. Teléfono vacío + chofer offline + rol DUENIO
        const resOk = createMockRes();
        await coordinatorDashboardController.createViaje(
          createMockReq({
            user: userDuenio,
            body: {
              origen: 'San Martín 450',
              destino: 'Hospital',
              precio: 3800,
              fecha: new Date().toISOString(),
              clienteNombre: 'Vecino sin tel',
              clienteTelefono: '',
              choferId: 'ch-du-1',
            },
          }),
          resOk as any
        );
        assert.equal(resOk.getStatus(), 201);
        assert.equal(createdViajeData.clienteTelefono, null);
        assert.equal(createdViajeData.asignadoPorRol, 'DUENIO');
        assert.equal(resOk.getPayload()?.notificacionChofer?.isOnline, false);
        assert.equal(resOk.getPayload()?.notificacionChofer?.canales?.push, true);
        assert.equal(resOk.getPayload()?.notificacionChofer?.canales?.whatsapp, true);
        assert.equal(resOk.getPayload()?.notificacionChofer?.canales?.email, false);

        assert.ok(pushSent[0]?.payload?.title?.includes('Dueño'));
        assert.ok(waSent[0]?.text?.includes('asignado por el dueño'));
        assert.ok(!waSent[0]?.text?.toLowerCase().includes('coordinación'));

        const evAsignado = sock.events.find((e) => e.event === 'viaje_asignado');
        assert.equal(evAsignado?.data?.asignadoPorRol, 'DUENIO');

        // 2. Bloqueo mutuo existente -> 409 BLOQUEO_MUTUO_EXISTENTE
        bloqueadoActivo = true;
        const res409 = createMockRes();
        await coordinatorDashboardController.createViaje(
          createMockReq({
            user: userDuenio,
            body: {
              origen: 'A',
              destino: 'B',
              precio: 3500,
              fecha: new Date().toISOString(),
              clienteNombre: 'Bloqueado',
              clienteId: 'cl-du-1',
              choferId: 'ch-du-1',
            },
          }),
          res409 as any
        );
        assert.equal(res409.getStatus(), 409);
        assert.equal(res409.getPayload()?.code, 'BLOQUEO_MUTUO_EXISTENTE');

        // 3. Con forzarBloqueo: true -> 201
        const resForced = createMockRes();
        await coordinatorDashboardController.createViaje(
          createMockReq({
            user: userDuenio,
            body: {
              origen: 'A',
              destino: 'B',
              precio: 3500,
              fecha: new Date().toISOString(),
              clienteNombre: 'Bloqueado',
              clienteId: 'cl-du-1',
              choferId: 'ch-du-1',
              forzarBloqueo: true,
            },
          }),
          resForced as any
        );
        assert.equal(resForced.getStatus(), 201);
      }
    );
  } finally {
    sock.restore();
  }
});

test('R3 getAlertasPendientesDuenio detecta choferes con viajes anteriores a hoy AR (UTC-3) y suma comisiones pendientes', async () => {
  invalidateDuenioLookupCache();
  const startTodayAr = getStartOfTodayArgentina();
  const viajeAyer = new Date(startTodayAr.getTime() - 2 * 60 * 60 * 1000); // 2h antes de medianoche AR
  const viajeHoy = new Date(startTodayAr.getTime() + 60 * 60 * 1000); // 1h después de medianoche AR

  await withPatches(
    [
      [
        prisma.duenio,
        'findFirst',
        async () => ({
          id: 'du-1',
          remiserias: [
            { remiseriaId: 'rem-1', remiseria: { id: 'rem-1', nombreFantasia: 'Bruno' } },
          ],
        }),
      ],
      [
        prisma.viaje,
        'findMany',
        async () => [
          {
            id: 'v-ayer',
            choferId: 'ch-moroso',
            fecha: viajeAyer,
            precio: 12000,
            chofer: { id: 'ch-moroso', nombre: 'Raúl', apellido: 'Gómez', numeroChofer: '04' },
          },
          {
            id: 'v-hoy-moroso',
            choferId: 'ch-moroso',
            fecha: viajeHoy,
            precio: 4000,
            chofer: { id: 'ch-moroso', nombre: 'Raúl', apellido: 'Gómez', numeroChofer: '04' },
          },
          {
            id: 'v-hoy-al-dia',
            choferId: 'ch-aldia',
            fecha: viajeHoy,
            precio: 5000,
            chofer: { id: 'ch-aldia', nombre: 'Sofía', apellido: 'Paz', numeroChofer: '08' },
          },
        ],
      ],
      [
        prisma.liquidacion,
        'findMany',
        async () => [
          { id: 'liq-1', comisionAgencia: 3400 },
          { id: 'liq-2', comisionAgencia: 6600.5 },
        ],
      ],
    ],
    async () => {
      const res = createMockRes();
      await liquidacionController.getAlertasPendientesDuenio(
        createMockReq({ user: { id: 'u-du-alert', rol: 'DUENIO' } }),
        res as any
      );
      assert.equal(res.getStatus(), 200);
      const data = res.getPayload()?.data;
      assert.equal(data.choferesSinCerrar.length, 1);
      assert.equal(data.choferesSinCerrar[0].choferId, 'ch-moroso');
      assert.equal(data.choferesSinCerrar[0].viajesAnterioresCount, 1);
      assert.equal(data.choferesSinCerrar[0].viajesSinCerrarCount, 2);
      assert.equal(data.choferesSinCerrar[0].totalPendiente, 16000);
      assert.equal(data.totalComisionesPendientesCobrar, 10000.5);
      assert.equal(data.cantidadCierresPendientesRendicion, 2);
    }
  );
  invalidateDuenioLookupCache();
});

// ============================================================================
// R4: PANEL DEL COORDINADOR (MAPA EN VIVO CON AUTO PROPIO Y REGULARES)
// ============================================================================

test('R4 getVehiculosTiempoReal fusiona coordenadas live GPS para vehículos regulares y Auto Propio', async () => {
  upsertLiveGps({
    choferId: 'ch-reg',
    vehiculoId: 'veh-reg',
    remiseriaId: 'rem-1',
    lat: -34.9123,
    lng: -60.0234,
    estado: 'disponible',
    ultimaActualizacion: '2026-12-01T10:15:00.000Z',
  });
  upsertLiveGps({
    choferId: 'ch-propio',
    remiseriaId: 'rem-1',
    lat: -34.8855,
    lng: -60.0099,
    estado: 'en_viaje',
    ultimaActualizacion: '2026-12-01T10:16:00.000Z',
  });

  try {
    await withPatches(
      [
        [
          prisma.coordinador,
          'findFirst',
          async () => ({
            id: 'coord-1',
            remiseriaId: 'rem-1',
            email: 'coord@test.com',
            remiseria: {
              id: 'rem-1',
              nombreFantasia: 'Bruno',
              razonSocial: 'Bruno SRL',
              cuit: '30-11111111-1',
              direccion: 'Sarmiento 271',
              telefono: '2346427637',
              latitud: -34.9011,
              longitud: -60.0138,
            },
          }),
        ],
        [
          prisma.remiseria,
          'findUnique',
          async () => ({
            id: 'rem-1',
            nombreFantasia: 'Bruno',
            razonSocial: 'Bruno SRL',
            cuit: '30-11111111-1',
            direccion: 'Sarmiento 271',
            telefono: '2346427637',
            latitud: -34.9011,
            longitud: -60.0138,
          }),
        ],
        [
          prisma.vehiculo,
          'findMany',
          async () => [
            {
              id: 'veh-reg',
              patente: 'AB123CD',
              marca: 'Renault',
              modelo: 'Logan',
              latitud: -34.9, // stale DB coord
              longitud: -60.0,
              ultimaUbicacion: '2026-12-01T08:00:00.000Z',
              choferes: [
                {
                  id: 'ch-reg',
                  numeroChofer: '01',
                  nombre: 'Juan',
                  apellido: 'Pérez',
                  telefono: '2346111111',
                  isOnline: true,
                  esFranquero: false,
                  observaciones: null,
                  turnos: [{ id: 'tr-1' }],
                },
              ],
            },
          ],
        ],
        [
          prisma.chofer,
          'findMany',
          async () => [
            {
              id: 'ch-propio',
              nombre: 'Diego',
              apellido: 'Morales',
              telefono: '2346222222',
              isOnline: true,
              observaciones: null,
              turnos: [{ id: 'tr-2' }],
            },
          ],
        ],
        [
          prisma.viaje,
          'findMany',
          async () => [{ choferId: 'ch-propio', vehiculoId: null }],
        ],
      ],
      async () => {
        const res = createMockRes();
        await coordinatorDashboardController.getVehiculosTiempoReal(
          createMockReq({ user: { id: 'u-coord-1', rol: 'COORDINADOR' } }),
          res as any
        );
        assert.equal(res.getStatus(), 200);
        const list = res.getPayload()?.data as any[];
        assert.equal(list.length, 2);

        const reg = list.find((v) => v.id === 'veh-reg');
        assert.equal(reg.latitud, -34.9123);
        assert.equal(reg.longitud, -60.0234);

        const autoPropio = list.find((v) => v.id === 'ch-propio');
        assert.equal(autoPropio.patente, 'Auto Propio');
        assert.equal(autoPropio.latitud, -34.8855);
        assert.equal(autoPropio.longitud, -60.0099);
        assert.equal(autoPropio.enViaje, true);
      }
    );
  } finally {
    limpiarGpsChofer('ch-reg', 'veh-reg');
    limpiarGpsChofer('ch-propio', null);
  }
});

// ============================================================================
// R5: WHATSAPP BOT + COORDINADOR + RESERVA SCHEDULER (>= 20 KM & RESERVAS)
// ============================================================================

test('R5 WhatsApp bot >= 20 km retiene precio automático, entra en ESPERANDO_COTIZACION_COORDINADOR y notificarPrecioCotizacionLargaDistancia envía cotización', async () => {
  const sock = captureSocketEmissions();
  const sentButtons: Array<{ to: string; body: string; buttons: any[] }> = [];
  const phone = '5492346771122';
  let cotizacionCreated: any = null;

  try {
    await withPatches(
      [
        [globalThis, 'fetch', async () => ({ ok: false })],
        [whatsappService, 'marcarComoLeido', async () => true],
        [
          whatsappService,
          'enviarTexto',
          async () => ({ success: true }),
        ],
        [
          whatsappService,
          'enviarBotones',
          async (to: string, body: string, buttons: any[]) => {
            sentButtons.push({ to, body, buttons });
            return { success: true };
          },
        ],
        [
          prisma.cliente,
          'findFirst',
          async () => ({
            id: 'cl-wa-1',
            nombre: 'Laura',
            apellido: 'Mendoza',
            telefono: phone,
            preferenciaSexoChofer: 'INDISTINTO',
            remiseriaId: 'rem-wa-1',
            remiseria: {
              id: 'rem-wa-1',
              agenciaAbierta: true,
              cierreAutomaticoFiestas: false,
              bajadaBandera: 3500,
              valorKm: 1200,
              latitud: -34.9011,
              longitud: -60.0138,
            },
          }),
        ],
        [
          prisma.cotizacionLargaDistancia,
          'create',
          async (args: any) => {
            cotizacionCreated = { id: 'cot-wa-1', ...args.data };
            return cotizacionCreated;
          },
        ],
        [
          prisma.cotizacionLargaDistancia,
          'updateMany',
          async (args: any) => {
            if (cotizacionCreated && args?.data?.estado) {
              cotizacionCreated.estado = args.data.estado;
            }
            return { count: 1 };
          },
        ],
      ],
      async () => {
        // 1. Iniciar pedido
        await whatsappBotService.procesarMensaje({
          from: phone,
          messageId: 'm1',
          tipo: 'interactive',
          botonId: 'BTN_PEDIR_AHORA',
        });

        // 2. Enviar ubicación GPS de origen en Chivilcoy
        await whatsappBotService.procesarMensaje({
          from: phone,
          messageId: 'm2',
          tipo: 'location',
          location: { latitude: -34.8968, longitude: -60.019, address: 'Plaza 25 de Mayo, Chivilcoy' },
        });

        // 3. Enviar destino de larga distancia (Alberti ~30 km, punto de interés reconocido)
        await whatsappBotService.procesarMensaje({
          from: phone,
          messageId: 'm3',
          tipo: 'text',
          texto: 'Alberti',
        });

        assert.ok(cotizacionCreated);
        assert.equal(cotizacionCreated.canal, 'WHATSAPP');
        assert.equal(cotizacionCreated.estado, 'PENDIENTE_PRECIO');
        assert.ok(cotizacionCreated.distanciaKm >= 20);

        // Verificar emisión al panel coordinador
        assert.ok(
          sock.events.some(
            (e) => e.room === 'rem-wa-1' && e.event === 'cotizacion_larga_distancia_solicitada'
          )
        );

        // Verificar que NO se envió precio automático y sí mensaje de espera
        const waitMsg = sentButtons[sentButtons.length - 1];
        assert.ok(waitMsg.body.includes('Estamos cotizando tu viaje'));
        assert.ok(!waitMsg.body.includes('Precio estimado'));

        // 4. Si cliente escribe de nuevo mientras espera, sigue en ESPERANDO_COTIZACION_COORDINADOR
        await whatsappBotService.procesarMensaje({
          from: phone,
          messageId: 'm4',
          tipo: 'text',
          texto: 'cuánto falta?',
        });
        const stillWaitingMsg = sentButtons[sentButtons.length - 1];
        assert.ok(stillWaitingMsg.body.includes('coordinador está cotizando'));

        // 5. Coordinador responde con precio -> notificarPrecioCotizacionLargaDistancia
        const okNotif = await whatsappBotService.notificarPrecioCotizacionLargaDistancia({
          id: 'cot-wa-1',
          clienteTelefono: phone,
          clienteNombre: 'Laura',
          origen: 'Plaza 25 de Mayo, Chivilcoy',
          destino: 'Alberti (Centro - Ruta 5)',
          distanciaKm: 31.2,
          precioAsignado: 48000,
          notasCoordinador: 'Incluye peaje ida',
        });
        assert.equal(okNotif, true);
        const quoteMsg = sentButtons[sentButtons.length - 1];
        assert.ok(quoteMsg.body.includes('48.000'));
        assert.ok(quoteMsg.body.includes('Incluye peaje ida'));
        assert.ok(quoteMsg.buttons.some((b) => b.id === 'BTN_CONFIRMAR'));

        // Limpiar sesión cancelando y verificar que la cotización pasa a CANCELADA
        await whatsappBotService.procesarMensaje({
          from: phone,
          messageId: 'm5',
          tipo: 'interactive',
          botonId: 'BTN_CANCELAR',
        });
        assert.equal(cotizacionCreated.estado, 'CANCELADA');
      }
    );
  } finally {
    sock.restore();
  }
});

test('R5 coordinatorDashboardController.responderCotizacionLargaDistancia guarda precio y notifica al cliente', async () => {
  const sock = captureSocketEmissions();
  const pushSent: any[] = [];

  try {
    await withPatches(
      [
        [
          prisma.coordinador,
          'findFirst',
          async () => ({
            id: 'coord-1',
            remiseriaId: 'rem-1',
            email: 'coord@test.com',
            remiseria: { id: 'rem-1' },
          }),
        ],
        [prisma.remiseria, 'findUnique', async () => ({ id: 'rem-1' })],
        [
          prisma.cotizacionLargaDistancia,
          'findUnique',
          async () => ({
            id: 'cot-app-99',
            remiseriaId: 'rem-1',
            canal: 'APP',
            clienteId: 'cl-app-99',
            clienteTelefono: null,
            origen: 'Chivilcoy',
            destino: 'Bragado',
            distanciaKm: 52,
            estado: 'PENDIENTE_PRECIO',
          }),
        ],
        [
          prisma.cotizacionLargaDistancia,
          'update',
          async (args: any) => ({
            id: 'cot-app-99',
            remiseriaId: 'rem-1',
            canal: 'APP',
            clienteId: 'cl-app-99',
            clienteTelefono: null,
            origen: 'Chivilcoy',
            destino: 'Bragado',
            distanciaKm: 52,
            ...args.data,
          }),
        ],
        [
          pushNotificationService,
          'enviarACliente',
          async (clienteId: string, payload: any) => {
            pushSent.push({ clienteId, payload });
            return true;
          },
        ],
      ],
      async () => {
        const res = createMockRes();
        await coordinatorDashboardController.responderCotizacionLargaDistancia(
          createMockReq({
            params: { id: 'cot-app-99' },
            user: { id: 'u-coord-1', rol: 'COORDINADOR' },
            body: { precio: 65000, notasCoordinador: 'Tarifa directa' },
          }),
          res as any
        );
        assert.equal(res.getStatus(), 200);
        assert.equal(res.getPayload()?.data?.estado, 'COTIZADA');
        assert.equal(res.getPayload()?.data?.precioAsignado, 65000);

        const evResp = sock.events.find(
          (e) => e.event === 'cotizacion_larga_distancia_respondida'
        );
        assert.ok(evResp);
        assert.equal(evResp.data.precioAsignado, 65000);
        assert.equal(pushSent.length, 1);
        assert.equal(pushSent[0].clienteId, 'cl-app-99');
      }
    );
  } finally {
    sock.restore();
  }
});

test('R2/R5 reservaSchedulerService preserva precioEstimado / cotización >= 20 km y emite viaje_asignado con chofer preasignado', async () => {
  const sock = captureSocketEmissions();
  const createdViajes: any[] = [];

  // Fecha/hora exacta dentro de +10 min en hora Argentina (UTC-3)
  const targetUtc = new Date(Date.now() + 10 * 60 * 1000);
  const targetArg = new Date(targetUtc.getTime() - 3 * 60 * 60 * 1000);
  const yyyy = targetArg.getUTCFullYear();
  const mm = String(targetArg.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(targetArg.getUTCDate()).padStart(2, '0');
  const hh = String(targetArg.getUTCHours()).padStart(2, '0');
  const mi = String(targetArg.getUTCMinutes()).padStart(2, '0');
  const fechaMidnightUtc = new Date(`${yyyy}-${mm}-${dd}T00:00:00.000Z`);

  try {
    await withPatches(
      [
        [
          prisma.reserva,
          'findMany',
          async () => [
            {
              id: 'res-sched-1',
              remiseriaId: 'rem-1',
              tipo: 'UNICA',
              estado: 'ACTIVA',
              fechaInicio: fechaMidnightUtc,
              fechaFin: null,
              horaInicio: `${hh}:${mi}`,
              diasSemana: null,
              origen: 'Chivilcoy',
              destino: 'Bragado',
              clienteNombre: 'Pasajero Reserva',
              clienteTelefono: '2346123456',
              clienteEmail: null,
              clienteId: 'cl-1',
              choferId: 'ch-pre-1',
              vehiculoId: 'veh-pre-1',
              preferenciaSexoChofer: 'INDISTINTO',
              conMascota: false,
              conSillaRuedas: false,
              cantidadPasajeros: 1,
              observaciones: '[Reserva propia chofer]',
              precioEstimado: null,
            },
          ],
        ],
        [prisma.viaje, 'findFirst', async () => null],
        [prisma.bloqueoClienteChofer, 'findMany', async () => []],
        [
          prisma.cotizacionLargaDistancia,
          'findFirst',
          async () => ({
            precioAsignado: 58000,
            distanciaKm: 51.4,
            origenDetallado: '-34.9011,-60.0138',
            destinoDetallado: '-35.1155,-60.4897',
          }),
        ],
        [prisma, '$transaction', async (ops: any[]) => Promise.all(ops)],
        [
          prisma.viaje,
          'create',
          async (args: any) => {
            const v = { id: 'v-sched-1', ...args.data };
            createdViajes.push(v);
            return v;
          },
        ],
        [prisma.reserva, 'update', async () => ({ id: 'res-sched-1', estado: 'COMPLETADA' })],
      ],
      async () => {
        await procesarReservasProgramadas();
        assert.equal(createdViajes.length, 1);
        assert.equal(createdViajes[0].precio, 58000);
        assert.equal(createdViajes[0].distanciaKmConPasajero, 51.4);
        assert.equal(createdViajes[0].choferId, 'ch-pre-1');
        assert.equal(createdViajes[0].asignadoPorRol, 'SISTEMA');

        const evNuevo = sock.events.find((e) => e.event === 'nuevo_viaje_recibido');
        const evAsignado = sock.events.find((e) => e.event === 'viaje_asignado');
        assert.ok(evNuevo);
        assert.ok(evAsignado);
        assert.equal(evAsignado.data.choferId, 'ch-pre-1');
        assert.equal(evAsignado.data.viaje.id, 'v-sched-1');
      }
    );
  } finally {
    sock.restore();
  }
});

test('R3/2.4 reservaSchedulerService omite chofer preasignado si existe bloqueo mutuo activo y despacha al pool', async () => {
  const sock = captureSocketEmissions();
  const createdViajes: any[] = [];

  const targetUtc = new Date(Date.now() + 10 * 60 * 1000);
  const targetArg = new Date(targetUtc.getTime() - 3 * 60 * 60 * 1000);
  const yyyy = targetArg.getUTCFullYear();
  const mm = String(targetArg.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(targetArg.getUTCDate()).padStart(2, '0');
  const hh = String(targetArg.getUTCHours()).padStart(2, '0');
  const mi = String(targetArg.getUTCMinutes()).padStart(2, '0');
  const fechaMidnightUtc = new Date(`${yyyy}-${mm}-${dd}T00:00:00.000Z`);

  try {
    await withPatches(
      [
        [
          prisma.reserva,
          'findMany',
          async () => [
            {
              id: 'res-sched-blk-1',
              remiseriaId: 'rem-1',
              tipo: 'UNICA',
              estado: 'ACTIVA',
              fechaInicio: fechaMidnightUtc,
              fechaFin: null,
              horaInicio: `${hh}:${mi}`,
              diasSemana: null,
              origen: 'Plaza Centro',
              destino: 'Terminal',
              clienteNombre: 'Pasajero Bloqueado',
              clienteTelefono: '2346888999',
              clienteEmail: null,
              clienteId: 'cl-blk-1',
              choferId: 'ch-blk-sched',
              vehiculoId: 'veh-blk-sched',
              preferenciaSexoChofer: 'INDISTINTO',
              conMascota: false,
              conSillaRuedas: false,
              cantidadPasajeros: 1,
              observaciones: 'Reserva preasignada',
              precioEstimado: 4500,
            },
          ],
        ],
        [prisma.viaje, 'findFirst', async () => null],
        [
          prisma.bloqueoClienteChofer,
          'findMany',
          async () => [
            {
              id: 'blk-sched-1',
              choferId: 'ch-blk-sched',
              clienteId: 'cl-blk-1',
              clienteTelefono: '2346888999',
              bloqueadoPor: 'CLIENTE',
              activo: true,
            },
          ],
        ],
        [prisma.cotizacionLargaDistancia, 'findFirst', async () => null],
        [prisma, '$transaction', async (ops: any[]) => Promise.all(ops)],
        [
          prisma.viaje,
          'create',
          async (args: any) => {
            const v = { id: 'v-sched-blk-1', ...args.data };
            createdViajes.push(v);
            return v;
          },
        ],
        [prisma.reserva, 'update', async () => ({ id: 'res-sched-blk-1', estado: 'COMPLETADA' })],
        [prisma.chofer, 'findMany', async () => []],
        [prisma.viaje, 'findMany', async () => []],
      ],
      async () => {
        await procesarReservasProgramadas();
        assert.equal(createdViajes.length, 1);
        assert.equal(createdViajes[0].choferId, null);
        assert.equal(createdViajes[0].vehiculoId, null);
        assert.equal(createdViajes[0].asignadoPorRol, null);
        assert.ok(String(createdViajes[0].observaciones).includes('Preasignación omitida por bloqueo mutuo activo'));

        const evAsignado = sock.events.find((e) => e.event === 'viaje_asignado');
        assert.equal(evAsignado, undefined, 'No debe emitir viaje_asignado al chofer bloqueado');
        const evNuevo = sock.events.find((e) => e.event === 'nuevo_viaje_recibido');
        assert.ok(evNuevo);
      }
    );
  } finally {
    sock.restore();
  }
});

test('R3/2.4 clienteController.crearReserva valida >= 20 km, cotizacionId y fallback local sin coordenadas', async () => {
  const fakeRemiseria = {
    id: 'rem-res-cli',
    nombreFantasia: 'Remises Bruno',
    estado: true,
    agenciaAbierta: true,
    cierreAutomaticoFiestas: false,
    bajadaBandera: 3500,
    valorKm: 1200,
    valorKmRuta: 900,
    latitud: -34.8957,
    longitud: -60.0189,
  };

  let createdReservaPayload: any = null;
  let updatedCotPayload: any = null;
  let valhallaLengthKm = 32.0;

  await withPatches(
    [
      [
        globalThis,
        'fetch',
        async (url: any) => {
          if (String(url).includes('valhalla')) {
            return {
              ok: true,
              json: async () => ({
                trip: {
                  summary: { length: valhallaLengthKm, time: 1800, has_toll: false },
                  legs: [{ summary: { length: valhallaLengthKm, time: 1800 } }],
                },
              }),
            } as any;
          }
          return { ok: true, json: async () => [] } as any;
        },
      ],
      [prisma.remiseria, 'findFirst', async () => fakeRemiseria],
      [prisma.remiseria, 'findUnique', async () => fakeRemiseria],
      [
        prisma.cliente,
        'findUnique',
        async () => ({
          preferenciaSexoChofer: 'INDISTINTO',
          cuentaCorrienteHabilitada: false,
          tipoTarifa: 'LISTA_NORMAL',
          tarifaPrecioTramo: 0,
          tarifaValorKm: 0,
        }),
      ],
      [
        prisma.cotizacionLargaDistancia,
        'findUnique',
        async ({ where }: any) => {
          if (where.id === 'cot-ok-res') {
            return {
              id: 'cot-ok-res',
              clienteId: 'cl-res-1',
              origen: 'Plaza Centro, Chivilcoy',
              destino: 'Alberti Centro',
              distanciaKm: 32,
              estado: 'COTIZADA',
              precioAsignado: 42000,
            };
          }
          return null;
        },
      ],
      [
        prisma.cotizacionLargaDistancia,
        'update',
        async (args: any) => {
          updatedCotPayload = args;
          return { id: args.where.id, ...args.data };
        },
      ],
      [
        prisma.reserva,
        'create',
        async (args: any) => {
          createdReservaPayload = args.data;
          return { id: 'res-cli-1', ...args.data };
        },
      ],
    ],
    async () => {
      const baseUser = {
        id: 'u-cl-res-1',
        rol: 'CLIENTE',
        cliente: {
          id: 'cl-res-1',
          nombre: 'Lucia',
          apellido: 'Gomez',
          telefono: '2346554433',
          email: 'lucia@test.com',
        },
      };

      // 1. >= 20 km sin cotizacionId -> 400 REQUIERE_COTIZACION_COORDINADOR
      valhallaLengthKm = 32.0;
      const resNoQuote = createMockRes();
      await crearReservaCliente(
        createMockReq({
          user: baseUser,
          body: {
            origen: 'Plaza Centro, Chivilcoy',
            destino: 'Alberti Centro',
            fechaInicio: '2026-12-10',
            horaInicio: '10:00',
            tipoReserva: 'unica',
            latitudOrigen: -34.8957,
            longitudOrigen: -60.0189,
            latitudDestino: -35.0318,
            longitudDestino: -60.2804,
          },
        }),
        resNoQuote as any
      );
      assert.equal(resNoQuote.getStatus(), 400);
      assert.equal(resNoQuote.getPayload()?.code, 'REQUIERE_COTIZACION_COORDINADOR');

      // 2. Ruta distinta usando cotizacionId aprobada -> 400 COTIZACION_RUTA_NO_COINCIDE
      const resMismatch = createMockRes();
      await crearReservaCliente(
        createMockReq({
          user: baseUser,
          body: {
            origen: 'Plaza Centro, Chivilcoy',
            destino: 'Bragado Terminal',
            fechaInicio: '2026-12-10',
            horaInicio: '10:00',
            tipoReserva: 'unica',
            latitudOrigen: -34.8957,
            longitudOrigen: -60.0189,
            latitudDestino: -35.1200,
            longitudDestino: -60.4900,
            cotizacionId: 'cot-ok-res',
          },
        }),
        resMismatch as any
      );
      assert.equal(resMismatch.getStatus(), 400);
      assert.equal(resMismatch.getPayload()?.code, 'COTIZACION_RUTA_NO_COINCIDE');

      // 3. >= 20 km con cotizacionId válida -> 200, precioEstimado = 42000, cotizacion ACEPTADA + reservaId
      const resOk = createMockRes();
      await crearReservaCliente(
        createMockReq({
          user: baseUser,
          body: {
            origen: 'Plaza Centro, Chivilcoy',
            destino: 'Alberti Centro',
            fechaInicio: '2026-12-10',
            horaInicio: '10:00',
            tipoReserva: 'unica',
            latitudOrigen: -34.8957,
            longitudOrigen: -60.0189,
            latitudDestino: -35.0318,
            longitudDestino: -60.2804,
            cotizacionId: 'cot-ok-res',
          },
        }),
        resOk as any
      );
      assert.equal(resOk.getStatus(), 200);
      assert.equal(createdReservaPayload?.precioEstimado, 42000);
      assert.equal(updatedCotPayload?.data?.estado, 'ACEPTADA');
      assert.equal(updatedCotPayload?.data?.reservaId, 'res-cli-1');

      // 4. Texto libre sin coordenadas (< 20 km / DireccionNoEncontradaError) sin cotizacionId -> fallback precioEstimado: null
      createdReservaPayload = null;
      const resFreeText = createMockRes();
      await crearReservaCliente(
        createMockReq({
          user: baseUser,
          body: {
            origen: 'Casa de Juan',
            destino: 'Lo de Marta',
            fechaInicio: '2026-12-10',
            horaInicio: '11:00',
            tipoReserva: 'unica',
          },
        }),
        resFreeText as any
      );
      assert.equal(resFreeText.getStatus(), 200);
      assert.equal(createdReservaPayload?.precioEstimado, null);
    }
  );
});

test('R3/2.4 coordinatorDashboardController createReserva y updateReserva usan resolveRemiseriaScope y exigen bloqueo/forzarBloqueo', async () => {
  invalidateDuenioLookupCache('u-duenio-res');
  let reservaExistenteMock: any = {
    id: 'res-coord-1',
    remiseriaId: 'rem-duenio-1',
    clienteId: 'cl-res-blk',
    clienteTelefono: '2346112233',
    choferId: 'ch-blk-res',
    vehiculoId: 'veh-blk-res',
    preferenciaSexoChofer: 'INDISTINTO',
    conMascota: false,
    conSillaRuedas: false,
  };

  await withPatches(
    [
      [prisma.coordinador, 'findFirst', async () => null],
      [
        prisma.duenio,
        'findFirst',
        async () => ({
          id: 'duenio-res-1',
          remiserias: [
            {
              remiseriaId: 'rem-duenio-1',
              remiseria: { id: 'rem-duenio-1', nombreFantasia: 'Remises Bruno' },
            },
          ],
        }),
      ],
      [
        prisma.remiseria,
        'findUnique',
        async () => ({ id: 'rem-duenio-1', nombreFantasia: 'Remises Bruno' }),
      ],
      [
        prisma.chofer,
        'findUnique',
        async () => ({ id: 'ch-blk-res', vehiculoId: 'veh-blk-res' }),
      ],
      [
        prisma.bloqueoClienteChofer,
        'findMany',
        async () => [
          {
            id: 'blk-res-1',
            choferId: 'ch-blk-res',
            clienteId: 'cl-res-blk',
            clienteTelefono: '2346990011',
            bloqueadoPor: 'CHOFER',
            activo: true,
          },
        ],
      ],
      [
        prisma.reserva,
        'create',
        async ({ data }: any) => ({ id: 'res-created-duenio', ...data }),
      ],
      [prisma.reserva, 'findFirst', async () => reservaExistenteMock],
      [
        prisma.reserva,
        'update',
        async ({ data }: any) => ({ ...reservaExistenteMock, ...data }),
      ],
      [prisma.appUsage, 'create', async () => ({})],
    ],
    async () => {
      const duenioUser = { id: 'u-duenio-res', rol: 'DUENIO', email: 'duenio@test.com' };

      // 1. createReserva por DUENIO con chofer bloqueado -> 409 BLOQUEO_MUTUO_EXISTENTE
      const resCreateBlk = createMockRes();
      await coordinatorDashboardController.createReserva(
        createMockReq({
          user: duenioUser,
          body: {
            clienteNombre: 'Pasajero Test',
            clienteTelefono: '2346990011',
            origen: 'Plaza',
            destino: 'Terminal',
            fechaInicio: '2026-12-10',
            horaInicio: '09:00',
            choferId: 'ch-blk-res',
          },
        }),
        resCreateBlk as any
      );
      assert.equal(resCreateBlk.getStatus(), 409);
      assert.equal(resCreateBlk.getPayload()?.code, 'BLOQUEO_MUTUO_EXISTENTE');

      // 2. createReserva con forzarBloqueo: true -> 201
      const resCreateForce = createMockRes();
      await coordinatorDashboardController.createReserva(
        createMockReq({
          user: duenioUser,
          body: {
            clienteNombre: 'Pasajero Test',
            clienteTelefono: '2346990011',
            origen: 'Plaza',
            destino: 'Terminal',
            fechaInicio: '2026-12-10',
            horaInicio: '09:00',
            choferId: 'ch-blk-res',
            forzarBloqueo: true,
          },
        }),
        resCreateForce as any
      );
      assert.equal(resCreateForce.getStatus(), 201);
      assert.equal(resCreateForce.getPayload()?.data?.choferId, 'ch-blk-res');

      // 3. updateReserva cambiando solo clienteTelefono (sin enviar choferId) contra existente.choferId -> 409
      reservaExistenteMock = {
        ...reservaExistenteMock,
        clienteId: null,
        clienteTelefono: '2346000000',
      };
      const resUpdateBypass = createMockRes();
      await coordinatorDashboardController.updateReserva(
        createMockReq({
          params: { id: 'res-coord-1' },
          user: duenioUser,
          body: {
            clienteTelefono: '2346990011',
            preferenciaSexoChofer: 'FEMENINO',
            conMascota: true,
            conSillaRuedas: true,
          },
        }),
        resUpdateBypass as any
      );
      assert.equal(resUpdateBypass.getStatus(), 409);
      assert.equal(resUpdateBypass.getPayload()?.code, 'BLOQUEO_MUTUO_EXISTENTE');

      // 4. updateReserva con forzarBloqueo: true -> 200 y persiste preferencias
      const resUpdateForce = createMockRes();
      await coordinatorDashboardController.updateReserva(
        createMockReq({
          params: { id: 'res-coord-1' },
          user: duenioUser,
          body: {
            clienteTelefono: '2346990011',
            preferenciaSexoChofer: 'FEMENINO',
            conMascota: true,
            conSillaRuedas: true,
            forzarBloqueo: true,
          },
        }),
        resUpdateForce as any
      );
      assert.equal(resUpdateForce.getStatus(), 200);
      assert.equal(resUpdateForce.getPayload()?.data?.preferenciaSexoChofer, 'FEMENINO');
      assert.equal(resUpdateForce.getPayload()?.data?.conMascota, true);
      assert.equal(resUpdateForce.getPayload()?.data?.conSillaRuedas, true);
    }
  );
});

test('R1/BLOCKING-BUG-2 crearViajeExpress con DUENIO: 409 sin huérfanos User/Cliente y forzarBloqueo=true emite asignadoPorRol + notificacionChofer', async () => {
  invalidateDuenioLookupCache('u-duenio-exp');
  const sock = captureSocketEmissions();
  let userCreateCalls = 0;
  let clienteCreateCalls = 0;
  let viajeCreateCalls = 0;

  try {
    await withPatches(
      [
        [prisma.coordinador, 'findFirst', async () => null],
        [
          prisma.duenio,
          'findFirst',
          async () => ({
            id: 'duenio-exp-1',
            remiserias: [
              {
                remiseriaId: 'rem-exp-1',
                remiseria: { id: 'rem-exp-1', nombreFantasia: 'Remises Bruno' },
              },
            ],
          }),
        ],
        [
          prisma.remiseria,
          'findUnique',
          async () => ({ id: 'rem-exp-1', bajadaBandera: 3500, valorKm: 1200 }),
        ],
        [prisma.cliente, 'findFirst', async () => null],
        [
          prisma.user,
          'create',
          async ({ data }: any) => {
            userCreateCalls++;
            return { id: 'u-quick-1', ...data };
          },
        ],
        [
          prisma.cliente,
          'create',
          async ({ data }: any) => {
            clienteCreateCalls++;
            return { id: 'cl-quick-1', ...data };
          },
        ],
        [
          prisma.chofer,
          'findUnique',
          async () => ({
            id: 'ch-exp-off',
            nombre: 'Mario',
            apellido: 'Diaz',
            telefono: '2346000011',
            email: 'mario@chofer.local',
            isOnline: false,
            vehiculoId: 'veh-exp-1',
          }),
        ],
        [
          prisma.bloqueoClienteChofer,
          'findMany',
          async () => [
            {
              id: 'blk-exp-2',
              choferId: 'ch-exp-off',
              clienteId: null,
              clienteTelefono: '2346778899',
              bloqueadoPor: 'CHOFER',
              activo: true,
            },
          ],
        ],
        [
          prisma.viaje,
          'create',
          async ({ data }: any) => {
            viajeCreateCalls++;
            return { id: 'v-exp-duenio-1', ...data, chofer: null, vehiculo: null };
          },
        ],
        [prisma.appUsage, 'create', async () => ({})],
        [pushNotificationService, 'enviarAChofer', async () => true],
        [whatsappService, 'enviarTexto', async () => ({ success: true })],
      ],
      async () => {
        const duenioUser = { id: 'u-duenio-exp', rol: 'DUENIO', email: 'duenio@test.com' };

        // 1. Sin forzarBloqueo -> 409 y cero creaciones User/Cliente/Viaje
        const resBlocked = createMockRes();
        await coordinatorDashboardController.crearViajeExpress(
          createMockReq({
            user: duenioUser,
            body: {
              telefono: '2346778899',
              nombre: 'Nuevo',
              apellido: 'Pasajero',
              origen: 'Plaza',
              destino: 'Terminal',
              precio: 4000,
              choferId: 'ch-exp-off',
            },
          }),
          resBlocked as any
        );
        assert.equal(resBlocked.getStatus(), 409);
        assert.equal(resBlocked.getPayload()?.code, 'BLOQUEO_MUTUO_EXISTENTE');
        assert.equal(userCreateCalls, 0);
        assert.equal(clienteCreateCalls, 0);
        assert.equal(viajeCreateCalls, 0);

        // 2. Con forzarBloqueo: true -> 201, asignadoPorRol: 'DUENIO', notificacionChofer y ambos eventos socket
        const resForced = createMockRes();
        await coordinatorDashboardController.crearViajeExpress(
          createMockReq({
            user: duenioUser,
            body: {
              telefono: '2346778899',
              nombre: 'Nuevo',
              apellido: 'Pasajero',
              origen: 'Plaza',
              destino: 'Terminal',
              precio: 4000,
              choferId: 'ch-exp-off',
              forzarBloqueo: true,
            },
          }),
          resForced as any
        );
        assert.equal(resForced.getStatus(), 201);
        assert.equal(resForced.getPayload()?.data?.asignadoPorRol, 'DUENIO');
        assert.ok(resForced.getPayload()?.notificacionChofer);
        assert.equal(resForced.getPayload()?.notificacionChofer?.isOnline, false);
        assert.equal(resForced.getPayload()?.notificacionChofer?.canales?.push, true);
        assert.equal(resForced.getPayload()?.notificacionChofer?.canales?.whatsapp, true);
        assert.ok(sock.events.some((e) => e.event === 'viaje_asignado_directo'));
        assert.ok(sock.events.some((e) => e.event === 'viaje_asignado' && e.data?.asignadoPorRol === 'DUENIO'));
      }
    );
  } finally {
    sock.restore();
  }
});

// ============================================================================
// R2 & R3.2.7: CORS, VAPID, MAILER Y LIQUIDACION MEDIANOCHE ARGENTINA (M2)
// ============================================================================

test('R2/M2 isAllowedCorsOrigin y corsOriginValidator restringen orígenes en producción y permiten locales en dev', () => {
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    FRONTEND_URL: process.env.FRONTEND_URL,
    FRONTEND_INTERNO_URL: process.env.FRONTEND_INTERNO_URL,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  };

  try {
    process.env.NODE_ENV = 'production';
    process.env.FRONTEND_URL = 'https://clientes.brunoremises.test/';
    process.env.FRONTEND_INTERNO_URL = 'https://interno.brunoremises.test';
    process.env.ALLOWED_ORIGINS = 'https://preview-aprobado.vercel.app, https://extra.brunoremises.test/';

    // Orígenes permitidos en producción
    assert.equal(isAllowedCorsOrigin(undefined), true);
    assert.equal(isAllowedCorsOrigin('https://choferes.brunoremises.com.ar'), true);
    assert.equal(isAllowedCorsOrigin('https://brunoremises.com.ar'), true);
    assert.equal(isAllowedCorsOrigin('https://clientes.brunoremises.test'), true);
    assert.equal(isAllowedCorsOrigin('https://interno.brunoremises.test'), true);
    assert.equal(isAllowedCorsOrigin('https://preview-aprobado.vercel.app'), true);
    assert.equal(isAllowedCorsOrigin('https://extra.brunoremises.test'), true);

    // Orígenes rechazados en producción (wildcard *.vercel.app y arbitrarios/localhost)
    assert.equal(isAllowedCorsOrigin('https://evil.com'), false);
    assert.equal(isAllowedCorsOrigin('https://cualquier-cosa.vercel.app'), false);
    assert.equal(isAllowedCorsOrigin('http://localhost:3000'), false);
    assert.equal(isAllowedCorsOrigin('http://192.168.1.50:3000'), false);

    let errRejected: unknown = null;
    let allowRejected: boolean | undefined;
    corsOriginValidator('https://cualquier-cosa.vercel.app', (err, allow) => {
      errRejected = err;
      allowRejected = allow;
    });
    assert.ok(errRejected instanceof Error);
    assert.match(errRejected.message, /Bloqueado por CORS/);
    assert.equal(allowRejected, undefined);

    let errAllowed: unknown = null;
    let allowAllowed: boolean | undefined;
    corsOriginValidator('https://choferes.brunoremises.com.ar', (err, allow) => {
      errAllowed = err;
      allowAllowed = allow;
    });
    assert.equal(errAllowed, null);
    assert.equal(allowAllowed, true);

    // En desarrollo permite localhost y LAN pero sigue rechazando orígenes externos no configurados
    process.env.NODE_ENV = 'development';
    process.env.ALLOWED_ORIGINS = '';
    assert.equal(isAllowedCorsOrigin('http://localhost:3000'), true);
    assert.equal(isAllowedCorsOrigin('http://127.0.0.1:3002'), true);
    assert.equal(isAllowedCorsOrigin('http://192.168.1.50:3000'), true);
    assert.equal(isAllowedCorsOrigin('https://evil.com'), false);
  } finally {
    if (prevEnv.NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv.NODE_ENV;
    if (prevEnv.FRONTEND_URL === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = prevEnv.FRONTEND_URL;
    if (prevEnv.FRONTEND_INTERNO_URL === undefined) delete process.env.FRONTEND_INTERNO_URL;
    else process.env.FRONTEND_INTERNO_URL = prevEnv.FRONTEND_INTERNO_URL;
    if (prevEnv.ALLOWED_ORIGINS === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = prevEnv.ALLOWED_ORIGINS;
  }
});

test('R2/M2 pushNotificationService no tiene claves VAPID hardcodeadas y desactiva push sin lanzar errores cuando faltan env vars', async () => {
  const sourcePath = path.resolve(__dirname, '../src/services/pushNotificationService.ts');
  const source = fs.readFileSync(sourcePath, 'utf8');

  // No debe existir ningún fallback literal no vacío para VAPID_PUBLIC_KEY o VAPID_PRIVATE_KEY
  assert.doesNotMatch(
    source,
    /process\.env\.VAPID_PUBLIC_KEY\s*\|\|\s*['"][^'"]+['"]/
  );
  assert.doesNotMatch(
    source,
    /process\.env\.VAPID_PRIVATE_KEY\s*\|\|\s*['"][^'"]+['"]/
  );

  // Verificar carga limpia sin variables VAPID en el entorno
  const prevPublic = process.env.VAPID_PUBLIC_KEY;
  const prevPrivate = process.env.VAPID_PRIVATE_KEY;
  const modulePath = require.resolve('../src/services/pushNotificationService');
  const cachedModule = require.cache[modulePath];

  try {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete require.cache[modulePath];

    const freshPush = require('../src/services/pushNotificationService');
    assert.equal(freshPush.VAPID_PUBLIC_KEY, '');
    assert.equal(freshPush.VAPID_PRIVATE_KEY, '');
    assert.equal(freshPush.isVapidConfigured, false);
    assert.equal(freshPush.pushNotificationService.getPublicKey(), '');

    if (!prevPublic && !prevPrivate) {
      assert.equal(VAPID_PUBLIC_KEY, '');
      assert.equal(VAPID_PRIVATE_KEY, '');
      assert.equal(isVapidConfigured, false);
    }

    let dbQueries = 0;
    await withPatches(
      [
        [
          prisma as any,
          'pushSubscription',
          {
            findMany: async () => {
              dbQueries++;
              return [];
            },
          },
        ],
      ],
      async () => {
        const sentChofer = await freshPush.pushNotificationService.enviarAChofer('ch-vapid-1', {
          title: 'Prueba',
          body: 'Mensaje',
        });
        assert.equal(sentChofer, false);

        await assert.doesNotReject(async () => {
          await freshPush.pushNotificationService.enviarAUsuario('u-vapid-1', {
            title: 'Prueba',
            body: 'Mensaje',
          });
        });
        assert.equal(dbQueries, 0);
      }
    );
  } finally {
    if (prevPublic === undefined) delete process.env.VAPID_PUBLIC_KEY;
    else process.env.VAPID_PUBLIC_KEY = prevPublic;
    if (prevPrivate === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = prevPrivate;

    if (cachedModule) {
      require.cache[modulePath] = cachedModule;
    } else {
      delete require.cache[modulePath];
    }
  }
});

test('R3/2.7 mailer filtra dominios sintéticos y sendViajeAsignadoEmail apunta a choferes.brunoremises.com.ar/chofer/app', async () => {
  // Validación de esEmailRealChofer
  assert.equal(esEmailRealChofer('01@bruno.local'), false);
  assert.equal(esEmailRealChofer('chofer@brunoremises.com.ar'), false);
  assert.equal(esEmailRealChofer('cliente@cliente.brunoremises.local'), false);
  assert.equal(esEmailRealChofer('anon@cliente.brunoremises.com.ar'), false);
  assert.equal(esEmailRealChofer('  CHOFER@BRUNOREMISES.COM.AR  '), false);
  assert.equal(esEmailRealChofer(''), false);
  assert.equal(esEmailRealChofer(null), false);
  assert.equal(esEmailRealChofer('carlos.chofer@gmail.com'), true);

  const prevResendKey = process.env.RESEND_API_KEY;
  const capturedPayloads: any[] = [];

  try {
    process.env.RESEND_API_KEY = 're_test_dummy_key';

    await withPatches(
      [
        [
          globalThis,
          'fetch',
          async (_url: any, init: any) => {
            if (init?.body) {
              capturedPayloads.push(JSON.parse(String(init.body)));
            }
            return {
              ok: true,
              status: 200,
              headers: new Headers(),
              json: async () => ({ id: 'email-mock-1' }),
            } as any;
          },
        ],
      ],
      async () => {
        // sendPasswordChangedEmail debe omitir correos sintéticos sin llamar a Resend
        await sendPasswordChangedEmail('01@bruno.local');
        await sendPasswordChangedEmail('chofer@brunoremises.com.ar');
        await sendPasswordChangedEmail('pasajero@cliente.brunoremises.local');
        await sendPasswordChangedEmail('pasajero@cliente.brunoremises.com.ar');
        assert.equal(capturedPayloads.length, 0);

        // sendViajeAsignadoEmail debe incluir el enlace actualizado de la app de choferes
        const ok = await sendViajeAsignadoEmail('carlos.chofer@gmail.com', {
          choferNombre: 'Carlos',
          asignadoPorRol: 'COORDINADOR',
          origen: 'Av. Sarmiento 271',
          destino: 'Terminal de Ómnibus',
          clienteNombre: 'María',
          precio: 4500,
        });
        assert.equal(ok, true);
        assert.equal(capturedPayloads.length, 1);
        const sentHtml = String(capturedPayloads[0].html || '');
        assert.ok(sentHtml.includes('https://choferes.brunoremises.com.ar/chofer/app'));
        assert.ok(!sentHtml.includes('admin.brunoremises.com.ar/chofer/app'));
      }
    );
  } finally {
    if (prevResendKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevResendKey;
  }
});

test('R3/2.7 liquidacionController.getResumenCoordinador filtra desde getStartOfTodayArgentina (medianoche UTC-3)', async () => {
  let capturedWhere: any = null;

  await withPatches(
    [
      [
        prisma.liquidacion,
        'findMany',
        async (args: any) => {
          capturedWhere = args?.where;
          return [];
        },
      ],
    ],
    async () => {
      const before = getStartOfTodayArgentina();
      const res = createMockRes();
      await liquidacionController.getResumenCoordinador(
        createMockReq({
          user: { id: 'u-coord-hoy', rol: 'COORDINADOR' },
        }),
        res as any
      );
      const after = getStartOfTodayArgentina();

      assert.equal(res.getStatus(), 200);
      assert.equal(res.getPayload()?.success, true);
      assert.equal(capturedWhere?.coordinadorId, 'u-coord-hoy');
      assert.ok(capturedWhere?.fecha?.gte instanceof Date);

      const gte: Date = capturedWhere.fecha.gte;
      assert.ok(gte.getTime() >= before.getTime() && gte.getTime() <= after.getTime());
      assert.equal(gte.getUTCHours(), 3);
      assert.equal(gte.getUTCMinutes(), 0);
      assert.equal(gte.getUTCSeconds(), 0);
      assert.equal(gte.getUTCMilliseconds(), 0);
    }
  );
});

test('APK/GPS choferController.actualizarUbicacion valida coordenadas y actualiza el snapshot GPS en tiempo real', async () => {
  const choferTestId = 'chofer-bg-gps-test';
  const vehiculoTestId = 'veh-bg-gps-test';
  const remiTestId = 'remiseria-bg-test';

  limpiarGpsChofer(choferTestId, vehiculoTestId);

  try {
    // 1. Coordenadas inválidas deben devolver 400
    const resInvalid = createMockRes();
    await withPatches(
      [
        [
          prisma.chofer,
          'findUnique',
          async () => ({
            id: choferTestId,
            remiseriaId: remiTestId,
            vehiculoId: vehiculoTestId,
            nombre: 'Carlos',
            apellido: 'Gómez',
            esFranquero: false,
            isOnline: true,
            observaciones: null,
            vehiculo: { id: vehiculoTestId, patente: 'AB123CD' },
            remiseria: { latitud: -34.9, longitud: -60.01 },
            turnos: [{ id: 'turno-1' }],
          }),
        ],
      ],
      async () => {
        await choferController.actualizarUbicacion(
          createMockReq({
            user: { id: 'u-bg', rol: 'CHOFER', chofer: { id: choferTestId } },
            body: { lat: 0, lng: 0 },
          }),
          resInvalid as any
        );
      }
    );
    assert.equal(resInvalid.getStatus(), 400);

    // 2. Coordenadas válidas con chofer online actualizan snapshot sin requerir socket activo
    const resValid = createMockRes();
    await withPatches(
      [
        [
          prisma.chofer,
          'findUnique',
          async () => ({
            id: choferTestId,
            remiseriaId: remiTestId,
            vehiculoId: vehiculoTestId,
            nombre: 'Carlos',
            apellido: 'Gómez',
            esFranquero: false,
            isOnline: true,
            enParadaVirtual: false,
            observaciones: null,
            vehiculo: { id: vehiculoTestId, patente: 'AB123CD' },
            remiseria: { latitud: -34.9, longitud: -60.01 },
            turnos: [{ id: 'turno-1' }],
          }),
        ],
        [prisma.viaje, 'findFirst', async () => null],
        [prisma.chofer, 'update', async () => ({ id: choferTestId })],
        [prisma.vehiculo, 'update', async () => ({ id: vehiculoTestId })],
      ],
      async () => {
        await choferController.actualizarUbicacion(
          createMockReq({
            user: { id: 'u-bg', rol: 'CHOFER', chofer: { id: choferTestId } },
            body: { lat: -34.9012, lng: -60.0138 },
          }),
          resValid as any
        );
      }
    );

    assert.equal(resValid.getStatus(), 200);
    const payload = resValid.getPayload();
    assert.equal(payload?.success, true);
    assert.equal(payload?.skipped, false);

    const snapshot = getLiveGpsSnapshot();
    const entry = snapshot.byChofer[choferTestId];
    assert.ok(entry);
    assert.equal(entry.lat, -34.9012);
    assert.equal(entry.lng, -60.0138);
    assert.equal(entry.vehiculoId, vehiculoTestId);
  } finally {
    limpiarGpsChofer(choferTestId, vehiculoTestId);
  }
});

test('ESPERA/GRACIA choferController.controlarEspera bloquea espera antes de 3 minutos en EN_CAMINO y la habilita luego', async () => {
  const { viajeEnCaminoAtMap } = await import('../src/controllers/choferController');
  const viajeGraciaId = 'viaje-gracia-test-1';

  try {
    // 1. Llegó hace 45 segundos -> debe rechazar INICIAR espera por regla de 3 minutos (180s)
    viajeEnCaminoAtMap.set(viajeGraciaId, Date.now() - 45_000);
    const resEarly = createMockRes();
    let updateCalled = false;

    await withPatches(
      [
        [
          prisma.viaje,
          'findUnique',
          async () => ({
            id: viajeGraciaId,
            remiseriaId: 'remi-1',
            estado: 'EN_CAMINO',
            enEspera: false,
            tiempoEsperaSegundos: 0,
            costoEspera: 0,
            precio: 5000,
            inicioEsperaActual: null,
            updatedAt: new Date(),
            remiseria: { valorHoraEspera: 12000 },
          }),
        ],
        [
          prisma.viaje,
          'update',
          async () => {
            updateCalled = true;
            return {};
          },
        ],
      ],
      async () => {
        await choferController.controlarEspera(
          createMockReq({
            params: { viajeId: viajeGraciaId },
            body: { accion: 'INICIAR' },
          }),
          resEarly as any
        );
      }
    );

    assert.equal(resEarly.getStatus(), 400);
    assert.equal(updateCalled, false);
    assert.equal(resEarly.getPayload()?.esperaBloqueadaPorGracia, true);
    assert.ok(Number(resEarly.getPayload()?.segundosRestantesGracia) > 0);

    // 2. Llegó hace 185 segundos (> 3 minutos) -> debe permitir INICIAR espera
    viajeEnCaminoAtMap.set(viajeGraciaId, Date.now() - 185_000);
    const resOk = createMockRes();

    await withPatches(
      [
        [
          prisma.viaje,
          'findUnique',
          async () => ({
            id: viajeGraciaId,
            remiseriaId: 'remi-1',
            estado: 'EN_CAMINO',
            enEspera: false,
            tiempoEsperaSegundos: 0,
            costoEspera: 0,
            precio: 5000,
            inicioEsperaActual: null,
            updatedAt: new Date(Date.now() - 185_000),
            remiseria: { valorHoraEspera: 12000 },
          }),
        ],
        [
          prisma.viaje,
          'update',
          async ({ data }: any) => ({
            id: viajeGraciaId,
            enEspera: data.enEspera,
            inicioEsperaActual: data.inicioEsperaActual,
            tiempoEsperaSegundos: data.tiempoEsperaSegundos,
            costoEspera: data.costoEspera,
            precio: data.precio,
          }),
        ],
      ],
      async () => {
        await choferController.controlarEspera(
          createMockReq({
            params: { viajeId: viajeGraciaId },
            body: { accion: 'INICIAR' },
          }),
          resOk as any
        );
      }
    );

    assert.equal(resOk.getStatus(), 200);
    assert.equal(resOk.getPayload()?.success, true);
    assert.equal(resOk.getPayload()?.data?.enEspera, true);
  } finally {
    viajeEnCaminoAtMap.delete(viajeGraciaId);
  }
});

test('TABLA/FIFO getMiEstado incluye todos los choferes libres conectados y ordena por paradaVirtualIngreso aunque falte heartbeat reciente', async () => {
  const { choferHeartbeatMap } = await import('../src/controllers/choferController');
  const facundoId = 'ch-tabla-facundo';
  const mariaId = 'ch-tabla-maria';
  const now = Date.now();
  const facundoIngreso = new Date(now - 10 * 60_000);
  const mariaIngreso = new Date(now - 30_000);

  // Facundo sin heartbeat reciente; Maria acaba de abrir la app / completar viaje
  choferHeartbeatMap.delete(facundoId);
  choferHeartbeatMap.delete(mariaId);

  try {
    const res = createMockRes();
    await withPatches(
      [
        [
          prisma.chofer,
          'findUnique',
          async () => ({
            id: mariaId,
            remiseriaId: 'remi-tabla-1',
            estado: 'ACTIVO',
            isOnline: true,
            enParadaVirtual: true,
            paradaVirtualIngreso: mariaIngreso,
            observaciones: null,
            rechazosConsecutivos: 0,
            vehiculoId: 'veh-maria',
            vehiculo: { id: 'veh-maria', patente: 'AA111AA' },
            remiseria: { id: 'remi-tabla-1', latitud: -34.9, longitud: -60.01 },
          }),
        ],
        [
          prisma.chofer,
          'findMany',
          async () => [
            {
              id: mariaId,
              nombre: 'Maria',
              apellido: 'Lopez',
              sexo: 'FEMENINO',
              aceptaMascotas: true,
              aceptaSillaRuedas: true,
              isOnline: true,
              enParadaVirtual: true,
              paradaVirtualIngreso: mariaIngreso,
              updatedAt: mariaIngreso,
              observaciones: null,
              vehiculo: { id: 'veh-maria', patente: 'AA111AA', latitud: -34.9, longitud: -60.01 },
            },
            {
              id: facundoId,
              nombre: 'Facundo',
              apellido: 'Perez',
              sexo: 'MASCULINO',
              aceptaMascotas: true,
              aceptaSillaRuedas: true,
              isOnline: true,
              enParadaVirtual: true,
              paradaVirtualIngreso: facundoIngreso,
              updatedAt: facundoIngreso,
              observaciones: null,
              vehiculo: { id: 'veh-facundo', patente: 'BB222BB', latitud: -34.9, longitud: -60.01 },
            },
          ],
        ],
        [prisma.viaje, 'findMany', async () => []],
        [prisma.turnoChofer, 'findFirst', async () => null],
        [prisma.bloqueoClienteChofer, 'findMany', async () => []],
        [prisma.reserva, 'findMany', async () => []],
      ],
      async () => {
        await choferController.getMiEstado(
          createMockReq({ user: { id: 'u-maria', rol: 'CHOFER', chofer: { id: mariaId } } }),
          res as any
        );
      }
    );

    assert.equal(res.getStatus(), 200);
    const payload = res.getPayload();
    assert.equal(payload?.success, true);
    assert.equal(payload?.data?.totalEnTabla, 2);
    assert.equal(payload?.data?.puestoEnTabla, 2);
  } finally {
    choferHeartbeatMap.delete(facundoId);
    choferHeartbeatMap.delete(mariaId);
  }
});

test('ESPERA/REDONDEO espera se redondea en múltiplos de 100 (8500 + 300 = 8800) y finalizar con precioFinal no duplica espera', async () => {
  const { choferController } = await import('../src/controllers/choferController');

  // 1. Pausar espera de 90s a $12.000/h ($300) sobre viaje base $8.500 -> $8.800
    const resPausa = createMockRes();
    await withPatches(
      [
        [
          prisma.viaje,
          'findUnique',
          async () => ({
            id: 'v-espera-100',
            remiseriaId: 'remi-1',
            artEmpresaId: null,
            estado: 'EN_CURSO',
            enEspera: true,
            inicioEsperaActual: new Date(Date.now() - 90_000),
            tiempoEsperaSegundos: 0,
            costoEspera: 0,
            precio: 8500,
            remiseria: { valorHoraEspera: 12000 },
          }),
        ],
        [
          prisma.viaje,
          'update',
          async ({ data }: any) => ({
            id: 'v-espera-100',
            ...data,
          }),
        ],
      ],
      async () => {
        await choferController.controlarEspera(
          createMockReq({
            params: { viajeId: 'v-espera-100' },
            body: { accion: 'PAUSAR' },
          }),
          resPausa as any
        );
      }
    );

    assert.equal(resPausa.getStatus(), 200);
    assert.equal(resPausa.getPayload()?.data?.costoEspera, 300);
    assert.equal(resPausa.getPayload()?.data?.precioTotal, 8800);

    // 2. Finalizar con precioFinal=8800 y espera aún activa (90s) -> guarda 8800 y costoEspera=300 sin duplicar ni redondear a 9000
    const resFin = createMockRes();
    let updatedPayload: any = null;
    await withPatches(
      [
        [
          prisma.chofer,
          'findUnique',
          async () => ({
            id: 'ch-esp-1',
            remiseriaId: 'remi-1',
            vehiculoId: 'veh-1',
            nombre: 'Juan',
            apellido: 'Test',
          }),
        ],
        [
          prisma.viaje,
          'findUnique',
          async () => ({
            id: 'v-espera-100-fin',
            remiseriaId: 'remi-1',
            choferId: 'ch-esp-1',
            vehiculoId: 'veh-1',
            artEmpresaId: null,
            estado: 'EN_CURSO',
            enEspera: true,
            inicioEsperaActual: new Date(Date.now() - 90_000),
            tiempoEsperaSegundos: 0,
            costoEspera: 0,
            precio: 8500,
            distanciaKmConPasajero: 5,
            metodoPago: 'EFECTIVO',
            cliente: null,
            chofer: null,
            vehiculo: null,
          }),
        ],
        [
          prisma.viaje,
          'findFirst',
          async () => null,
        ],
        [
          prisma.remiseria,
          'findUnique',
          async () => ({ id: 'remi-1', valorHoraEspera: 12000 }),
        ],
        [
          prisma.viaje,
          'update',
          async ({ data }: any) => {
            updatedPayload = data;
            return {
              id: 'v-espera-100-fin',
              remiseriaId: 'remi-1',
              choferId: 'ch-esp-1',
              ...data,
              cliente: null,
              chofer: null,
              vehiculo: null,
            };
          },
        ],
        [prisma.chofer, 'update', async () => ({ id: 'ch-esp-1' })],
      ],
      async () => {
        await choferController.actualizarEstadoViaje(
          createMockReq({
            user: { id: 'u-ch-1', rol: 'CHOFER', chofer: { id: 'ch-esp-1' } },
            params: { viajeId: 'v-espera-100-fin' },
            body: { estado: 'COMPLETADO', precioFinal: 8800, metodoPago: 'EFECTIVO' },
          }),
          resFin as any
        );
      }
    );

    assert.equal(resFin.getStatus(), 200);
    assert.equal(updatedPayload?.costoEspera, 300);
    assert.equal(updatedPayload?.precio, 8800);
});
