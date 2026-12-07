// Resumen mensual de facturación: meses en hora de Argentina y 1% redondeado al centavo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rangoMesArgentina, comisionDe } from '../src/controllers/adminFacturacionController';

test('el mes empieza y termina a las 00:00 de Argentina', () => {
  const r = rangoMesArgentina('2026-12');
  assert.equal(r?.desde.toISOString(), '2026-12-01T03:00:00.000Z');
  assert.equal(r?.hasta.toISOString(), '2027-01-01T03:00:00.000Z');
  // Un viaje del 30/11 a las 23:30 en Argentina (02:30 UTC del 1/12) es de noviembre
  const viaje = new Date('2026-12-01T02:30:00.000Z');
  assert.ok(viaje < (r as any).desde);
});

test('rechaza meses mal escritos', () => {
  assert.equal(rangoMesArgentina('2026-13'), null);
  assert.equal(rangoMesArgentina('diciembre'), null);
  assert.equal(rangoMesArgentina(''), null);
});

test('el 1% se redondea al centavo', () => {
  assert.equal(comisionDe(1_234_567.89), 12345.68);
  assert.equal(comisionDe(0), 0);
  assert.equal(comisionDe(3500), 35);
});
