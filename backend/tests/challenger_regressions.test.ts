import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { prisma } from '../src/lib/prisma';
import { invalidateCoordinadorLookupCache, invalidateRemiseriaCache } from '../src/lib/coordinadorLookupCache';
import {
  normalizarTelefonoBloqueo,
  telefonosBloqueoCoinciden,
} from '../src/lib/blockingUtils';
import {
  calcularPrecio,
  solicitarViaje,
} from '../src/controllers/clienteController';
import { coordinatorDashboardController } from '../src/controllers/coordinatorDashboardController';
import { whatsappBotService } from '../src/services/whatsappBotService';
import { whatsappService } from '../src/services/whatsappService';
import { pushNotificationService } from '../src/services/pushNotificationService';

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

describe('Gate 2 Challenger Regression Tests', () => {
  test('R5-BUG-1: calcularPrecio 2-min dedup for logged-in client must distinguish origen/destino routes', async () => {
    const origFetch = globalThis.fetch;
    const origRemFindFirst = prisma.remiseria.findFirst;
    const origRemFindUnique = prisma.remiseria.findUnique;
    const origCotFindFirst = prisma.cotizacionLargaDistancia.findFirst;
    const origCotCreate = prisma.cotizacionLargaDistancia.create;
    const origCliFindUnique = prisma.cliente.findUnique;

    const cotizaciones = new Map<string, any>();
    let seq = 1;

    const fakeRemiseria = {
      id: 'rem-reg-1',
      nombreFantasia: 'Remises Bruno',
      estado: true,
      agenciaAbierta: true,
      cierreAutomaticoFiestas: false,
      bajadaBandera: 3500,
      valorKm: 1200,
      valorKmRuta: 900,
      latitud: -34.8957,
      longitud: -60.0189,
      anillo2RadioKm: 2.5,
      anillo2RecargoPorcentaje: 30,
      anillo3RadioKm: 5.0,
      anillo3RecargoPorcentaje: 85,
    };

    try {
      globalThis.fetch = (async (url: any) => {
        const sUrl = String(url);
        if (sUrl.includes('valhalla')) {
          return {
            ok: true,
            json: async () => ({
              trip: {
                summary: { length: 25.0, time: 1800, has_toll: false },
                legs: [{ summary: { length: 25.0, time: 1800 } }],
              },
            }),
          } as any;
        }
        return { ok: true, json: async () => [] } as any;
      }) as any;

      (prisma.remiseria as any).findFirst = async () => fakeRemiseria;
      (prisma.remiseria as any).findUnique = async () => fakeRemiseria;
      (prisma.cliente as any).findUnique = async () => ({
        id: 'cl-reg-1',
        nombre: 'Ana',
        apellido: 'Lopez',
        telefono: '2346111222',
      });
      (prisma.cotizacionLargaDistancia as any).findFirst = async ({ where }: any) => {
        for (const c of cotizaciones.values()) {
          if (where.remiseriaId && c.remiseriaId !== where.remiseriaId) continue;
          if (where.canal && c.canal !== where.canal) continue;
          if (where.estado && c.estado !== where.estado) continue;
          if (where.clienteId !== undefined && c.clienteId !== where.clienteId) continue;
          if (where.origen && c.origen !== where.origen) continue;
          if (where.destino && c.destino !== where.destino) continue;
          return c;
        }
        return null;
      };
      (prisma.cotizacionLargaDistancia as any).create = async ({ data }: any) => {
        const rec = { id: `cot-reg-${seq++}`, createdAt: new Date(), ...data };
        cotizaciones.set(rec.id, rec);
        return rec;
      };

      const res1 = createMockRes();
      await calcularPrecio(
        {
          body: {
            origen: 'Plaza Centro',
            destino: 'Ruta 5 Km 180',
            latitudOrigen: -34.8957,
            longitudOrigen: -60.0189,
            latitudDestino: -34.9602,
            longitudDestino: -60.1602,
            clienteId: 'cl-reg-1',
          },
          headers: {},
        } as any,
        res1 as any
      );
      assert.equal(res1.getStatus(), 200);
      const cotId1 = res1.getPayload()?.data?.cotizacionId;
      assert.ok(cotId1);

      const res2 = createMockRes();
      await calcularPrecio(
        {
          body: {
            origen: 'Alberti Centro',
            destino: 'Bragado Terminal',
            latitudOrigen: -35.0318,
            longitudOrigen: -60.2804,
            latitudDestino: -35.1200,
            longitudDestino: -60.4900,
            clienteId: 'cl-reg-1',
          },
          headers: {},
        } as any,
        res2 as any
      );
      assert.equal(res2.getStatus(), 200);
      const cotId2 = res2.getPayload()?.data?.cotizacionId;
      assert.notEqual(
        cotId2,
        cotId1,
        'Different >=20km route requested by same logged-in client within 2 min must create a new quote instead of reusing stale cotizacionId'
      );
    } finally {
      globalThis.fetch = origFetch;
      (prisma.remiseria as any).findFirst = origRemFindFirst;
      (prisma.remiseria as any).findUnique = origRemFindUnique;
      (prisma.cotizacionLargaDistancia as any).findFirst = origCotFindFirst;
      (prisma.cotizacionLargaDistancia as any).create = origCotCreate;
      (prisma.cliente as any).findUnique = origCliFindUnique;
    }
  });

  test('R5-BUG-2: solicitarViaje must reject route-substitution reuse of an approved COTIZADA cotizacionId', async () => {
    const origFetch = globalThis.fetch;
    const origRemFindFirst = prisma.remiseria.findFirst;
    const origRemFindUnique = prisma.remiseria.findUnique;
    const origCliFindUnique = prisma.cliente.findUnique;
    const origCotFindUnique = prisma.cotizacionLargaDistancia.findUnique;
    const origCotUpdate = prisma.cotizacionLargaDistancia.update;
    const origViajeCreate = prisma.viaje.create;
    const origTransaction = prisma.$transaction;
    const origPushRem = pushNotificationService.enviarAChoferesDeRemiseria;

    const fakeRemiseria = {
      id: 'rem-reg-2',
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

    try {
      globalThis.fetch = (async (url: any) => {
        if (String(url).includes('valhalla')) {
          return {
            ok: true,
            json: async () => ({
              trip: {
                summary: { length: 160.0, time: 7200, has_toll: true },
                legs: [{ summary: { length: 160.0, time: 7200 } }],
              },
            }),
          } as any;
        }
        return { ok: true, json: async () => [] } as any;
      }) as any;

      (prisma.remiseria as any).findFirst = async () => fakeRemiseria;
      (prisma.remiseria as any).findUnique = async () => fakeRemiseria;
      (prisma.cliente as any).findUnique = async () => ({
        id: 'cl-reg-2',
        nombre: 'Ana',
        apellido: 'Lopez',
        telefono: '2346111222',
        remiseriaId: 'rem-reg-2',
        cuentaCorrienteHabilitada: false,
      });
      (prisma.cotizacionLargaDistancia as any).findUnique = async () => ({
        id: 'cot-alberti-reg',
        remiseriaId: 'rem-reg-2',
        canal: 'APP',
        clienteId: 'cl-reg-2',
        origen: 'Plaza Centro, Chivilcoy',
        destino: 'Alberti Centro',
        distanciaKm: 28,
        estado: 'COTIZADA',
        precioAsignado: 25000,
      });
      (prisma.cotizacionLargaDistancia as any).update = async ({ data }: any) => ({
        id: 'cot-alberti-reg',
        ...data,
      });
      (prisma.viaje as any).create = async ({ data }: any) => ({
        id: 'v-sub-reg',
        ...data,
      });
      (prisma.$transaction as any) = async (ops: any[]) => Promise.all(ops);
      (pushNotificationService as any).enviarAChoferesDeRemiseria = async () => {};

      const res = createMockRes();
      await solicitarViaje(
        {
          user: {
            id: 'u-reg-2',
            rol: 'CLIENTE',
            cliente: {
              id: 'cl-reg-2',
              nombre: 'Ana',
              apellido: 'Lopez',
              telefono: '2346111222',
              email: 'ana@test.com',
            },
          },
          body: {
            origen: 'Plaza Centro, Chivilcoy',
            destino: 'Obelisco, CABA',
            latitudOrigen: -34.8957,
            longitudOrigen: -60.0189,
            latitudDestino: -34.6037,
            longitudDestino: -58.3816,
            cotizacionId: 'cot-alberti-reg',
          },
        } as any,
        res as any
      );

      assert.equal(
        res.getStatus(),
        400,
        `solicitarViaje must reject a COTIZADA quote for "Alberti Centro" (28km) when reused for "Obelisco, CABA" (160km), got status=${res.getStatus()}`
      );
    } finally {
      globalThis.fetch = origFetch;
      (prisma.remiseria as any).findFirst = origRemFindFirst;
      (prisma.remiseria as any).findUnique = origRemFindUnique;
      (prisma.cliente as any).findUnique = origCliFindUnique;
      (prisma.cotizacionLargaDistancia as any).findUnique = origCotFindUnique;
      (prisma.cotizacionLargaDistancia as any).update = origCotUpdate;
      (prisma.viaje as any).create = origViajeCreate;
      (prisma.$transaction as any) = origTransaction;
      (pushNotificationService as any).enviarAChoferesDeRemiseria = origPushRem;
    }
  });

  test('R5-BUG-3: WhatsApp BTN_CANCELAR after session expiry/restart must cancel active COTIZADA quote', async () => {
    const origCliFindFirst = prisma.cliente.findFirst;
    const origRemFindFirst = prisma.remiseria.findFirst;
    const origViajeFindFirst = prisma.viaje.findFirst;
    const origCotFindFirst = prisma.cotizacionLargaDistancia.findFirst;
    const origCotUpdate = prisma.cotizacionLargaDistancia.update;
    const origCotUpdateMany = prisma.cotizacionLargaDistancia.updateMany;
    const origEnviarTexto = whatsappService.enviarTexto;
    const origEnviarBotones = whatsappService.enviarBotones;
    const origMarcarLeido = whatsappService.marcarComoLeido;

    const cotWiped = {
      id: 'cot-wa-wiped-reg',
      remiseriaId: 'rem-wa-reg',
      canal: 'WHATSAPP',
      clienteId: 'cl-wa-reg',
      clienteTelefono: whatsappService.formatearNumero('5492346771122'),
      clienteNombre: 'Carlos',
      origen: 'Terminal',
      destino: 'Bragado',
      distanciaKm: 31.2,
      estado: 'COTIZADA',
      precioAsignado: 48000,
      cotizadaEn: new Date(),
      esReserva: false,
    };

    try {
      (whatsappService as any).marcarComoLeido = async () => {};
      (whatsappService as any).enviarTexto = async () => ({ success: true });
      (whatsappService as any).enviarBotones = async () => ({ success: true });
      (prisma.cliente as any).findFirst = async () => ({
        id: 'cl-wa-reg',
        nombre: 'Carlos',
        apellido: 'Gomez',
        telefono: cotWiped.clienteTelefono,
        remiseria: { id: 'rem-wa-reg', agenciaAbierta: true, cierreAutomaticoFiestas: false },
      });
      (prisma.remiseria as any).findFirst = async () => ({
        id: 'rem-wa-reg',
        agenciaAbierta: true,
        cierreAutomaticoFiestas: false,
      });
      (prisma.viaje as any).findFirst = async () => null;
      (prisma.cotizacionLargaDistancia as any).findFirst = async ({ where }: any) => {
        if (where.canal && cotWiped.canal !== where.canal) return null;
        if (where.estado && cotWiped.estado !== where.estado) return null;
        return cotWiped;
      };
      (prisma.cotizacionLargaDistancia as any).update = async ({ where, data }: any) => {
        if (where.id === cotWiped.id) Object.assign(cotWiped, data);
        return cotWiped;
      };
      (prisma.cotizacionLargaDistancia as any).updateMany = async ({ where, data }: any) => {
        if (where.id && where.id !== cotWiped.id) return { count: 0 };
        if (where.estado?.in && !where.estado.in.includes(cotWiped.estado)) return { count: 0 };
        Object.assign(cotWiped, data);
        return { count: 1 };
      };

      await whatsappBotService.procesarMensaje({
        from: '5492346771122',
        messageId: 'msg-cancel-reg-1',
        tipo: 'interactive',
        botonId: 'BTN_CANCELAR',
      });

      assert.equal(
        cotWiped.estado,
        'CANCELADA',
        'Clicking BTN_CANCELAR on a COTIZADA WhatsApp quote after session expiry/restart must transition it to CANCELADA'
      );
    } finally {
      (prisma.cliente as any).findFirst = origCliFindFirst;
      (prisma.remiseria as any).findFirst = origRemFindFirst;
      (prisma.viaje as any).findFirst = origViajeFindFirst;
      (prisma.cotizacionLargaDistancia as any).findFirst = origCotFindFirst;
      (prisma.cotizacionLargaDistancia as any).update = origCotUpdate;
      (prisma.cotizacionLargaDistancia as any).updateMany = origCotUpdateMany;
      (whatsappService as any).enviarTexto = origEnviarTexto;
      (whatsappService as any).enviarBotones = origEnviarBotones;
      (whatsappService as any).marcarComoLeido = origMarcarLeido;
    }
  });

  test('BLOCKING-BUG-1: telefonosBloqueoCoinciden must match Argentine 0<area>-15<num> with +54 9 and bare local formats', () => {
    assert.equal(
      telefonosBloqueoCoinciden('+54 9 341 5123456', '0341-155123456'),
      true,
      `Expected +54 9 341 5123456 to match 0341-155123456 (norm=${normalizarTelefonoBloqueo('+54 9 341 5123456')} vs ${normalizarTelefonoBloqueo('0341-155123456')})`
    );
    assert.equal(
      telefonosBloqueoCoinciden('0341-155123456', '3415123456'),
      true,
      'Expected 0341-155123456 to match 3415123456'
    );
    assert.equal(
      telefonosBloqueoCoinciden('+54 9 2346 123456', '02346-15123456'),
      true,
      'Expected +54 9 2346 123456 to match 02346-15123456'
    );
  });

  test('BLOCKING-BUG-2: crearViajeExpress must reject mutual block with 409 unless forzarBloqueo=true', async () => {
    const origCoordFindFirst = prisma.coordinador.findFirst;
    const origRemFindUniqueExpress = prisma.remiseria.findUnique;
    const origChoferFindUnique = prisma.chofer.findUnique;
    const origCliFindFirst = prisma.cliente.findFirst;
    const origCliCreate = prisma.cliente.create;
    const origBloqueoFindMany = prisma.bloqueoClienteChofer.findMany;
    const origViajeCreate = prisma.viaje.create;
    const origAppUsageCreate = prisma.appUsage.create;
    const origPushAChofer = pushNotificationService.enviarAChofer;
    const origWaTexto = whatsappService.enviarTexto;

    try {
      (prisma.coordinador as any).findFirst = async () => ({
        id: 'coord-reg-1',
        remiseriaId: 'rem-reg-3',
        email: 'coord@test.com',
        remiseria: { id: 'rem-reg-3' },
      });
      // La remisería del coordinador se busca aparte (caché de coordinadorLookupCache)
      invalidateCoordinadorLookupCache();
      invalidateRemiseriaCache();
      (prisma.remiseria as any).findUnique = async () => ({ id: 'rem-reg-3' });
      (prisma.chofer as any).findUnique = async () => ({
        id: 'ch-blk-reg',
        remiseriaId: 'rem-reg-3',
        nombre: 'Pedro',
        apellido: 'Paz',
        telefono: '2346000001',
        email: 'pedro@gmail.com',
        isOnline: true,
        estado: 'ACTIVO',
        vehiculoId: 'veh-reg-1',
        vehiculo: { id: 'veh-reg-1', patente: 'AAA111' },
      });
      (prisma.cliente as any).findFirst = async () => null;
      (prisma.cliente as any).create = async ({ data }: any) => ({ id: 'cl-exp-reg', ...data });
      (prisma.bloqueoClienteChofer as any).findMany = async () => [
        {
          id: 'blk-exp-1',
          choferId: 'ch-blk-reg',
          clienteId: null,
          clienteTelefono: '3415123456',
          bloqueadoPor: 'CHOFER',
          activo: true,
        },
      ];
      (prisma.viaje as any).create = async ({ data }: any) => ({
        id: 'v-exp-reg',
        ...data,
        chofer: null,
        vehiculo: null,
      });
      (prisma.appUsage as any).create = async () => ({});
      (pushNotificationService as any).enviarAChofer = async () => true;
      (whatsappService as any).enviarTexto = async () => ({ success: true });

      const res = createMockRes();
      await coordinatorDashboardController.crearViajeExpress(
        {
          user: { id: 'u-coord-reg', rol: 'COORDINADOR', email: 'coord@test.com' },
          body: {
            origen: 'Plaza',
            origenDireccion: 'Plaza',
            destino: 'Terminal',
            destinoDireccion: 'Terminal',
            precio: 4000,
            clienteNombre: 'Bloqueado',
            telefono: '5493415123456',
            clienteTelefono: '5493415123456',
            choferId: 'ch-blk-reg',
          },
          get: () => 'test-ua',
          ip: '127.0.0.1',
        } as any,
        res as any
      );

      assert.equal(
        res.getStatus(),
        409,
        `crearViajeExpress must enforce mutual block (409) when assigning blocked driver without forzarBloqueo, got status=${res.getStatus()}`
      );
    } finally {
      (prisma.coordinador as any).findFirst = origCoordFindFirst;
      (prisma.remiseria as any).findUnique = origRemFindUniqueExpress;
      invalidateCoordinadorLookupCache();
      invalidateRemiseriaCache();
      (prisma.chofer as any).findUnique = origChoferFindUnique;
      (prisma.cliente as any).findFirst = origCliFindFirst;
      (prisma.cliente as any).create = origCliCreate;
      (prisma.bloqueoClienteChofer as any).findMany = origBloqueoFindMany;
      (prisma.viaje as any).create = origViajeCreate;
      (prisma.appUsage as any).create = origAppUsageCreate;
      (pushNotificationService as any).enviarAChofer = origPushAChofer;
      (whatsappService as any).enviarTexto = origWaTexto;
    }
  });
});
