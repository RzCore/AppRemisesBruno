import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularCostoAsignacion,
  calcularRecaudacionesEquivalentes,
} from '../src/services/batchDispatchService';

test('encadenado cercano ahorra combustible y gana frente a libre lejano con espera normal', () => {
  const costoLibreLejano = calcularCostoAsignacion({
    cumpleRequisitos: true,
    esEncadenado: false,
    etaMinutos: 8, // ~3 km
    distanciaVacioKm: 3.0,
    minutosEsperandoCliente: 1,
    minutosEsperandoTurno: 10,
    recaudadoTurno: 15000,
    maxRecaudacionTurno: 20000,
    enParadaVirtual: false,
    minutosEnParada: 0,
  });

  const costoEncadenadoCercano = calcularCostoAsignacion({
    cumpleRequisitos: true,
    esEncadenado: true,
    etaMinutos: 4, // 1.2 km restante + 0.2 km a origen
    distanciaVacioKm: 0.2,
    minutosEsperandoCliente: 1,
    minutosEsperandoTurno: 0,
    recaudadoTurno: 18000,
    maxRecaudacionTurno: 20000,
    enParadaVirtual: false,
    minutosEnParada: 0,
  });

  assert.ok(
    costoEncadenadoCercano < costoLibreLejano,
    `Esperado encadenado (${costoEncadenadoCercano}) < libre lejano (${costoLibreLejano})`
  );
});

test('libre con espera prolongada (>= 25 min) tiene prioridad sobre encadenado', () => {
  const costoLibreEsperaLarga = calcularCostoAsignacion({
    cumpleRequisitos: true,
    esEncadenado: false,
    etaMinutos: 8,
    distanciaVacioKm: 3.0,
    minutosEsperandoCliente: 1,
    minutosEsperandoTurno: 25,
    recaudadoTurno: 15000,
    maxRecaudacionTurno: 20000,
    enParadaVirtual: false,
    minutosEnParada: 0,
  });

  const costoEncadenadoCercano = calcularCostoAsignacion({
    cumpleRequisitos: true,
    esEncadenado: true,
    etaMinutos: 3,
    distanciaVacioKm: 0.1,
    minutosEsperandoCliente: 1,
    minutosEsperandoTurno: 0,
    recaudadoTurno: 15000,
    maxRecaudacionTurno: 20000,
    enParadaVirtual: false,
    minutosEnParada: 0,
  });

  assert.ok(
    costoLibreEsperaLarga < costoEncadenadoCercano,
    `Esperado libre espera larga (${costoLibreEsperaLarga}) < encadenado (${costoEncadenadoCercano})`
  );
});

test('equidad de turno favorece al chofer que recaudó menos a igual distancia', () => {
  const costoMenorRecaudacion = calcularCostoAsignacion({
    cumpleRequisitos: true,
    esEncadenado: false,
    etaMinutos: 4,
    distanciaVacioKm: 1.0,
    minutosEsperandoCliente: 0,
    minutosEsperandoTurno: 10,
    recaudadoTurno: 5000,
    maxRecaudacionTurno: 30000,
    enParadaVirtual: false,
    minutosEnParada: 0,
  });

  const costoMayorRecaudacion = calcularCostoAsignacion({
    cumpleRequisitos: true,
    esEncadenado: false,
    etaMinutos: 4,
    distanciaVacioKm: 1.0,
    minutosEsperandoCliente: 0,
    minutosEsperandoTurno: 10,
    recaudadoTurno: 30000,
    maxRecaudacionTurno: 30000,
    enParadaVirtual: false,
    minutosEnParada: 0,
  });

  assert.ok(costoMenorRecaudacion < costoMayorRecaudacion);
});

test('si no cumple requisitos del viaje devuelve costo prohibitivo 1e9', () => {
  const costo = calcularCostoAsignacion({
    cumpleRequisitos: false,
    esEncadenado: false,
    etaMinutos: 2,
    distanciaVacioKm: 0.1,
    minutosEsperandoCliente: 5,
    minutosEsperandoTurno: 40,
    recaudadoTurno: 0,
    maxRecaudacionTurno: 20000,
    enParadaVirtual: true,
    minutosEnParada: 20,
  });
  assert.equal(costo, 1e9);
});

test('chofer que entra 2 hs tarde no recibe ventaja de equidad sobre quien entró a horario', () => {
  const stats = new Map([
    ['puntual', { recaudadoTurno: 30000, minutosConectado: 120 }],
    ['tarde', { recaudadoTurno: 0, minutosConectado: 1 }],
  ]);
  const { equivalentes, maxEquivalente } = calcularRecaudacionesEquivalentes(stats);

  const equivPuntual = equivalentes.get('puntual')!;
  const equivTarde = equivalentes.get('tarde')!;

  assert.equal(equivPuntual, 30000);
  // Quien llegó 2 hs tarde arranca prácticamente empatado con el ritmo de la flota (~29.500 vs 30.000),
  // en lugar de figurar en $0 con máxima prioridad.
  assert.ok(equivTarde > 29000 && equivTarde <= maxEquivalente);
});
