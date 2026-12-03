// Nombres de personas parejos en todo el sistema.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nombrePropio } from '../src/lib/nombrePropio';

test('minúscula y MAYÚSCULA pasan a Nombre Propio', () => {
  assert.equal(nombrePropio('juan carlos'), 'Juan Carlos');
  assert.equal(nombrePropio('PÉREZ'), 'Pérez');
  assert.equal(nombrePropio('  maría   josé '), 'María José');
  assert.equal(nombrePropio('ñandú'), 'Ñandú');
});

test('partículas en minúscula salvo al inicio', () => {
  assert.equal(nombrePropio('maría de los ángeles'), 'María de los Ángeles');
  assert.equal(nombrePropio('DE LA FUENTE'), 'De la Fuente');
});

test('mayúsculas mezcladas se respetan', () => {
  assert.equal(nombrePropio('McDonald'), 'McDonald');
  assert.equal(nombrePropio('juan McDonald'), 'Juan McDonald');
  assert.equal(nombrePropio('Juan perez'), 'Juan Perez');
});

test('guion y apóstrofo', () => {
  assert.equal(nombrePropio("ana-maría o'connor"), "Ana-María O'Connor");
});

test('vacío o sin letras queda igual', () => {
  assert.equal(nombrePropio(''), '');
  assert.equal(nombrePropio('🧪 PRUEBA'), '🧪 PRUEBA');
});

test('modo suave: sube iniciales pero no baja MAYÚSCULAS (empresas)', () => {
  assert.equal(nombrePropio('AMCOR', { suave: true }), 'AMCOR');
  assert.equal(nombrePropio('juan perez', { suave: true }), 'Juan Perez');
  assert.equal(nombrePropio('Jorge dionisio', { suave: true }), 'Jorge Dionisio');
});

test('etiquetas del sistema y marcadores de empresa no se tocan', () => {
  assert.equal(nombrePropio('Pasajero propio'), 'Pasajero propio');
  assert.equal(nombrePropio('(Empresa)'), '(Empresa)');
});
