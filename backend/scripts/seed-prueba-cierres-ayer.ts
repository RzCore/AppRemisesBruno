import path from 'path';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import { MetodoPago, PrismaClient, ViajeEstado } from '@prisma/client';
import { calcularLiquidacionViajes } from '../src/controllers/liquidacionController';

const prisma = new PrismaClient();

// Fecha objetivo: ayer (2026-12-17 en hora Argentina UTC-3).
// Usamos horarios entre 09:00Z (06:00 ART) y 23:45Z (20:45 ART) para que coincida tanto en UTC como en ART.
const TARGET_DATE_STR = '2026-12-17';

const CALLES_CHIVILCOY = [
  'Av. Villarino 145',
  'Av. Soárez 320',
  'Av. Sarmiento 580',
  'Av. Mitre 210',
  'Av. Ceballos 410',
  'Calle 9 de Julio 190',
  'Calle Pellegrini 75',
  'Calle Belgrano 340',
  'Calle Moreno 260',
  'Calle Rivadavia 512',
  'Calle San Martín 88',
  'Calle Lavalle 430',
  'Hospital Municipal de Chivilcoy',
  'Terminal de Ómnibus Chivilcoy',
  'Plaza Principal 25 de Mayo',
  'Parque Industrial Chivilcoy',
  'Clínica del Carmen',
  'Sanatorio Chivilcoy',
  'Estación de Trenes Chivilcoy',
  'Supermercado La Anónima (Av. Suárez)'
];

const DESTINOS_LARGA_DISTANCIA = [
  { destino: 'Alberti (Centro)', km: 32, precio: 32000 },
  { destino: 'Suipacha (Centro)', km: 36, precio: 36000 },
  { destino: 'Bragado (Centro)', km: 52, precio: 50000 },
  { destino: 'Mercedes (Centro)', km: 65, precio: 62000 },
  { destino: 'Luján (Terminal)', km: 95, precio: 88000 },
  { destino: 'Junín (Hospital Interzonal)', km: 105, precio: 96000 },
  { destino: 'Chacabuco (Centro)', km: 72, precio: 68000 },
  { destino: '25 de Mayo (Centro)', km: 80, precio: 75000 },
  { destino: 'CABA (Obelisco / Centro)', km: 162, precio: 148000 },
  { destino: 'CABA (Aeroparque Jorge Newbery)', km: 168, precio: 155000 },
  { destino: 'Ezeiza (Aeropuerto Internacional)', km: 175, precio: 162000 },
  { destino: 'La Plata (Centro Médico)', km: 190, precio: 172000 }
];

const NOMBRES_PASAJEROS = [
  'Lucas Gómez', 'Sofía Martínez', 'Martín Rodríguez', 'Valentina López',
  'Mateo Fernández', 'Camila Díaz', 'Santiago Pérez', 'Lucía Sánchez',
  'Nicolás Romero', 'Paula Álvarez', 'Tomás Torres', 'Florencia Ruiz',
  'Joaquín Ramírez', 'Agustina Flores', 'Facundo Acosta', 'Micaela Benítez'
];

function pick<T>(arr: T[], idx: number): T {
  return arr[idx % arr.length];
}

function round100(n: number): number {
  return Math.round(n / 100) * 100;
}

function makeDateUTC(hourUTC: number, minuteUTC: number): Date {
  const hh = String(hourUTC).padStart(2, '0');
  const mm = String(minuteUTC).padStart(2, '0');
  return new Date(`${TARGET_DATE_STR}T${hh}:${mm}:00.000Z`);
}

async function main() {
  const remiseria = await prisma.remiseria.findFirst({
    where: { nombreFantasia: 'Remises Bruno' }
  });
  if (!remiseria) throw new Error('No se encontró la remisería Remises Bruno');

  // Coordinadores solicitados: Ivan, Maria y Nico
  const coords = await prisma.coordinador.findMany({
    where: {
      remiseriaId: remiseria.id,
      activo: true,
      nombre: { in: ['Ivan', 'Maria', 'Nico'] }
    }
  });
  if (coords.length < 3) {
    throw new Error(`Se esperaban 3 coordinadores (Ivan, Maria, Nico), encontrados: ${coords.map(c => c.nombre).join(', ')}`);
  }
  const coordByName = new Map(coords.map(c => [c.nombre, c]));
  const coordList = [
    coordByName.get('Ivan')!,
    coordByName.get('Maria')!,
    coordByName.get('Nico')!
  ];

  // Choferes activos con vehículo asignado
  const allChoferes = await prisma.chofer.findMany({
    where: { remiseriaId: remiseria.id, estado: 'ACTIVO' },
    include: { vehiculo: true },
    orderBy: { numeroChofer: 'asc' }
  });
  const choferesConVehiculo = allChoferes.filter(c => c.vehiculo !== null);
  // Usar la mayoría de los choferes (24 de 29)
  const choferes = choferesConVehiculo.slice(0, 24);
  if (choferes.length < 15) {
    throw new Error(`Pocos choferes activos con vehículo: ${choferes.length}`);
  }

  // ARTs activas
  const arts = await prisma.artEmpresa.findMany({
    where: { remiseriaId: remiseria.id, activo: true }
  });
  if (arts.length === 0) throw new Error('No hay ART activas');

  // Empresas (clientes con cuenta corriente habilitada, excluyendo "Cuenta Dada de Baja")
  const empresas = await prisma.cliente.findMany({
    where: {
      remiseriaId: remiseria.id,
      cuentaCorrienteHabilitada: true,
      activo: true,
      NOT: { nombre: 'Cuenta' }
    }
  });
  if (empresas.length === 0) throw new Error('No hay clientes empresa con cuenta corriente');

  // Construimos exactamente 200 especificaciones de viajes variados
  // Distribución:
  // - 115 Locales (EFECTIVO, TRANSFERENCIA CUENTA_AGENCIA, TRANSFERENCIA CUENTA_PROPIA)
  // - 35 Larga Distancia (EFECTIVO, TRANSFERENCIA CUENTA_AGENCIA, TRANSFERENCIA CUENTA_PROPIA)
  // - 25 ART (CUENTA_CORRIENTE, mix local y larga distancia)
  // - 25 Empresas (CUENTA_CORRIENTE, mix local y larga distancia)
  type TripCategory = 'LOCAL' | 'LARGA_DISTANCIA' | 'ART' | 'EMPRESA';
  const categories: TripCategory[] = [
    ...Array<TripCategory>(115).fill('LOCAL'),
    ...Array<TripCategory>(35).fill('LARGA_DISTANCIA'),
    ...Array<TripCategory>(25).fill('ART'),
    ...Array<TripCategory>(25).fill('EMPRESA')
  ];

  // Mezcla determinista para repartir categorías entre todos los choferes
  for (let i = categories.length - 1; i > 0; i--) {
    const j = (i * 73 + 19) % (i + 1);
    [categories[i], categories[j]] = [categories[j], categories[i]];
  }

  const TOTAL_VIAJES = categories.length; // 200
  const viajesPorChofer = new Map<string, string[]>(); // choferId -> array of created viaje ids

  console.log(`Generando ${TOTAL_VIAJES} viajes para ${choferes.length} choferes con fecha ${TARGET_DATE_STR}...`);

  let artCounter = 1;
  let empCounter = 1;
  let localCounter = 1;
  let ldCounter = 1;

  const createdViajesByChofer = new Map<string, Array<{
    id: string;
    precio: number;
    metodoPago: MetodoPago;
    destinoTransferencia: string | null;
    distanciaKmConPasajero: number;
    tiempoEsperaSegundos: number;
    cliente: {
      pagaChoferTipo: string | null;
      choferPrecioTramo: number | null;
      choferValorKm: number | null;
      choferValorHoraEspera: number | null;
    } | null;
  }>>();

  for (let i = 0; i < TOTAL_VIAJES; i++) {
    const chofer = choferes[i % choferes.length];
    const cat = categories[i];

    // Hora escalonada entre 09:00Z (06:00 ART) y 22:30Z (19:30 ART)
    const slot = Math.floor(i / choferes.length); // 0..8
    const baseHourUTC = 9 + Math.min(12, slot * 1 + (i % 3));
    const baseMinUTC = (i * 7) % 50;
    const fechaViaje = makeDateUTC(baseHourUTC, baseMinUTC);
    const aceptadoEn = new Date(fechaViaje.getTime() + 2 * 60 * 1000);
    const enCaminoEn = new Date(fechaViaje.getTime() + 4 * 60 * 1000);
    const enCursoEn = new Date(fechaViaje.getTime() + 9 * 60 * 1000);

    let origen = pick(CALLES_CHIVILCOY, i);
    let destino = pick(CALLES_CHIVILCOY, i + 5);
    if (origen === destino) destino = pick(CALLES_CHIVILCOY, i + 7);

    let distanciaKmConPasajero = 3.5;
    let distanciaKmSinPasajero = 1.2 + (i % 4) * 0.4;
    let precio = 4500;
    let metodoPago: MetodoPago = 'EFECTIVO';
    let destinoTransferencia: string | null = null;
    let artEmpresaId: string | null = null;
    let numeroSiniestro: string | null = null;
    let precioArt: number | null = null;
    let clienteId: string | null = null;
    let precioEmpresa: number | null = null;
    let clienteObjForCalc: {
      pagaChoferTipo: string | null;
      choferPrecioTramo: number | null;
      choferValorKm: number | null;
      choferValorHoraEspera: number | null;
    } | null = null;
    let observaciones = '[PRUEBA CIERRE] ';
    let estadoCoordinacion: string | null = null;

    if (cat === 'LOCAL') {
      const idx = localCounter++;
      distanciaKmConPasajero = Number((1.8 + (idx % 14) * 0.95).toFixed(1));
      precio = round100(3500 + distanciaKmConPasajero * 950);
      // Todos los medios de pago no-CC: Efectivo, Transf Agencia, Transf Propia
      const mod = idx % 5;
      if (mod === 0 || mod === 1) {
        metodoPago = 'EFECTIVO';
      } else if (mod === 2 || mod === 3) {
        metodoPago = 'TRANSFERENCIA';
        destinoTransferencia = 'CUENTA_AGENCIA';
      } else {
        metodoPago = 'TRANSFERENCIA';
        destinoTransferencia = 'CUENTA_PROPIA';
      }
      observaciones += 'Viaje local de prueba';
    } else if (cat === 'LARGA_DISTANCIA') {
      const idx = ldCounter++;
      const destInfo = pick(DESTINOS_LARGA_DISTANCIA, idx);
      destino = destInfo.destino;
      distanciaKmConPasajero = destInfo.km;
      precio = destInfo.precio;
      const mod = idx % 4;
      if (mod === 0 || mod === 1) {
        metodoPago = 'EFECTIVO';
      } else if (mod === 2) {
        metodoPago = 'TRANSFERENCIA';
        destinoTransferencia = 'CUENTA_AGENCIA';
      } else {
        metodoPago = 'TRANSFERENCIA';
        destinoTransferencia = 'CUENTA_PROPIA';
      }
      observaciones += 'Viaje larga distancia de prueba';
    } else if (cat === 'ART') {
      const idx = artCounter++;
      const art = pick(arts, idx);
      artEmpresaId = art.id;
      numeroSiniestro = `SIN-2026-${String(1000 + idx)}`;
      metodoPago = 'CUENTA_CORRIENTE';
      estadoCoordinacion = 'CONFIRMADO';
      if (idx % 3 === 0) {
        const destInfo = pick(DESTINOS_LARGA_DISTANCIA, idx);
        destino = destInfo.destino;
        distanciaKmConPasajero = destInfo.km;
        precio = destInfo.precio;
      } else {
        distanciaKmConPasajero = Number((3.0 + (idx % 10) * 1.1).toFixed(1));
        precio = round100(4000 + distanciaKmConPasajero * 1000);
      }
      precioArt = round100(precio * 1.25);
      observaciones += `Viaje ART (${art.nombre}) de prueba`;
    } else {
      // EMPRESA
      const idx = empCounter++;
      const emp = pick(empresas, idx);
      clienteId = emp.id;
      metodoPago = 'CUENTA_CORRIENTE';
      if (idx % 4 === 0) {
        const destInfo = pick(DESTINOS_LARGA_DISTANCIA, idx);
        destino = destInfo.destino;
        distanciaKmConPasajero = destInfo.km;
        precio = destInfo.precio;
      } else {
        distanciaKmConPasajero = Number((2.5 + (idx % 12) * 1.0).toFixed(1));
        precio = round100(3800 + distanciaKmConPasajero * 980);
      }
      if (emp.tipoTarifa === 'PERSONALIZADA') {
        precioEmpresa = round100(precio * 1.18);
      }
      clienteObjForCalc = {
        pagaChoferTipo: emp.pagaChoferTipo,
        choferPrecioTramo: emp.choferPrecioTramo,
        choferValorKm: emp.choferValorKm,
        choferValorHoraEspera: emp.choferValorHoraEspera
      };
      observaciones += `Viaje Empresa (${emp.nombre}) de prueba`;
    }

    const duracionMin = Math.max(8, Math.round(distanciaKmConPasajero * 1.4));
    const finalizadoEn = new Date(enCursoEn.getTime() + duracionMin * 60 * 1000);

    const created = await prisma.viaje.create({
      data: {
        remiseriaId: remiseria.id,
        choferId: chofer.id,
        vehiculoId: chofer.vehiculo!.id,
        clienteId,
        artEmpresaId,
        numeroSiniestro,
        precioArt,
        precioEmpresa,
        estadoCoordinacion,
        origen,
        destino,
        precio,
        fecha: fechaViaje,
        estado: ViajeEstado.COMPLETADO,
        observaciones,
        clienteNombre: cat === 'EMPRESA' ? null : pick(NOMBRES_PASAJEROS, i),
        distanciaKmConPasajero,
        distanciaKmSinPasajero,
        metodoPago,
        destinoTransferencia,
        asignadoPorRol: 'COORDINADOR',
        aceptadoEn,
        enCaminoEn,
        enCursoEn,
        finalizadoEn,
        createdAt: fechaViaje,
        updatedAt: finalizadoEn
      }
    });

    if (!createdViajesByChofer.has(chofer.id)) {
      createdViajesByChofer.set(chofer.id, []);
      viajesPorChofer.set(chofer.id, []);
    }
    createdViajesByChofer.get(chofer.id)!.push({
      id: created.id,
      precio,
      metodoPago,
      destinoTransferencia,
      distanciaKmConPasajero,
      tiempoEsperaSegundos: 0,
      cliente: clienteObjForCalc
    });
    viajesPorChofer.get(chofer.id)!.push(created.id);
  }

  // Ahora cerramos los viajes de cada chofer creando Liquidacion asignadas a Ivan, Maria y Nico
  const comisionLargaPct = Number(remiseria.comisionLargaDistancia ?? 15);
  const comisionCortaPct = Number(remiseria.comisionDuenioAuto ?? 20);

  let liquidacionesCreadas = 0;
  const resumenPorCoord: Record<string, number> = { Ivan: 0, Maria: 0, Nico: 0 };

  let choferIdx = 0;
  for (const chofer of choferes) {
    const viajesChofer = createdViajesByChofer.get(chofer.id);
    if (!viajesChofer || viajesChofer.length === 0) continue;

    const coord = coordList[choferIdx % coordList.length];
    if (!coord.userId) throw new Error(`Coordinador ${coord.nombre} no tiene userId`);

    const comisionChoferNoPropPct = Number(chofer.comisionPorcentaje ?? remiseria.comisionPorcentaje ?? 30);
    const combustibleVal = chofer.esPropietario ? 0 : (choferIdx % 3 === 0 ? 12000 : choferIdx % 3 === 1 ? 8000 : 0);

    const calc = calcularLiquidacionViajes(
      viajesChofer,
      chofer.esPropietario,
      combustibleVal,
      comisionLargaPct,
      comisionCortaPct,
      comisionChoferNoPropPct
    );

    let metodoPagoChofer: string | null = null;
    let montoEfectivo = 0;
    let montoTransferencia = 0;
    let quienPagaSaldoAFavor: string | null = null;

    if (calc.montoARendirChofer > 0) {
      const m = choferIdx % 3;
      if (m === 0) {
        metodoPagoChofer = 'EFECTIVO';
        montoEfectivo = calc.montoARendirChofer;
      } else if (m === 1) {
        metodoPagoChofer = 'TRANSFERENCIA';
        montoTransferencia = calc.montoARendirChofer;
      } else {
        metodoPagoChofer = 'AMBOS';
        montoEfectivo = Math.round((calc.montoARendirChofer * 0.6) * 100) / 100;
        montoTransferencia = Math.round((calc.montoARendirChofer - montoEfectivo) * 100) / 100;
      }
    } else if (calc.saldoAFavorChofer > 0) {
      if (choferIdx % 2 === 0) {
        quienPagaSaldoAFavor = 'PENDIENTE_DUENIO';
      } else {
        quienPagaSaldoAFavor = 'COORDINADOR';
        metodoPagoChofer = 'EFECTIVO';
        montoEfectivo = calc.saldoAFavorChofer;
      }
    }

    // Fecha de cierre: ayer por la tarde/noche (18:00 a 20:45 ART = 21:00Z a 23:45Z)
    const fechaCierre = makeDateUTC(21 + (choferIdx % 3), (choferIdx * 5) % 50);

    await prisma.$transaction(async (tx) => {
      const liq = await tx.liquidacion.create({
        data: {
          fecha: fechaCierre,
          createdAt: fechaCierre,
          choferId: chofer.id,
          coordinadorId: coord.userId!,
          totalRecaudado: calc.totalRecaudado,
          combustible: combustibleVal,
          comisionChofer: calc.comisionChofer,
          comisionAgencia: calc.comisionAgencia,
          gananciaPropietario: calc.gananciaPropietario,
          totalEfectivoViajes: calc.totalEfectivoViajes,
          totalTransferenciaViajes: calc.totalTransferenciaViajes,
          totalTransferenciaAgencia: calc.totalTransferenciaAgencia,
          totalTransferenciaPropia: calc.totalTransferenciaPropia,
          totalCuentaCorrienteViajes: calc.totalCuentaCorrienteViajes,
          saldoNeto: calc.saldoNeto,
          saldoAFavorChofer: calc.saldoAFavorChofer,
          quienPagaSaldoAFavor,
          metodoPagoChofer,
          montoEfectivo,
          montoTransferencia,
          observaciones: `[PRUEBA CIERRE ${TARGET_DATE_STR}] Cierre realizado por ${coord.nombre}`,
          dineroRecibido: false
        }
      });

      await tx.viaje.updateMany({
        where: { id: { in: viajesChofer.map(v => v.id) } },
        data: { liquidacionId: liq.id }
      });
    });

    liquidacionesCreadas++;
    resumenPorCoord[coord.nombre] = (resumenPorCoord[coord.nombre] || 0) + 1;
    choferIdx++;
  }

  console.log('Seed completado con éxito:');
  console.log({
    fecha: TARGET_DATE_STR,
    totalViajes: TOTAL_VIAJES,
    desgloseViajes: {
      locales: localCounter - 1,
      largaDistancia: ldCounter - 1,
      art: artCounter - 1,
      empresas: empCounter - 1
    },
    choferesUsados: createdViajesByChofer.size,
    liquidacionesCreadas,
    liquidacionesPorCoordinador: resumenPorCoord
  });
}

main()
  .catch((err) => {
    console.error('Error ejecutando seed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
