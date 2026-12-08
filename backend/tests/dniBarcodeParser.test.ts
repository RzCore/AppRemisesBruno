import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearCodigoDni } from '../src/lib/dniBarcodeParser';

test('parsea formato actual de DNI tarjeta argentino y descarta nro de trámite', () => {
  const raw = '00512345678@PEREZ@JUAN CARLOS@M@35123456@A@15/03/1990@20/05/2018@200';
  const res = parsearCodigoDni(raw);
  assert.ok(res);
  assert.equal(res.dni, '35123456');
  assert.equal(res.apellido, 'Perez');
  assert.equal(res.nombre, 'Juan Carlos');
  assert.equal(res.genero, 'M');
  assert.equal(res.fechaNacimiento.toISOString().slice(0, 10), '1990-03-15');
  assert.equal((res as any).nroTramite, undefined);
});

test('parsea formato anterior de DNI tarjeta (empieza con @)', () => {
  const raw = '@28456789@B@1@GOMEZ@MARIA LAURA@ARGENTINA@04/11/1981@F@12/06/2013@12345678901';
  const res = parsearCodigoDni(raw);
  assert.ok(res);
  assert.equal(res.dni, '28456789');
  assert.equal(res.apellido, 'Gomez');
  assert.equal(res.nombre, 'Maria Laura');
  assert.equal(res.genero, 'F');
  assert.equal(res.fechaNacimiento.toISOString().slice(0, 10), '1981-11-04');
});

test('rechaza cadenas inválidas o incompletas', () => {
  assert.equal(parsearCodigoDni(''), null);
  assert.equal(parsearCodigoDni('35123456'), null);
  assert.equal(parsearCodigoDni('123@PEREZ@JUAN@M@35123456@A@99/99/1990@20/05/2018'), null);
});
