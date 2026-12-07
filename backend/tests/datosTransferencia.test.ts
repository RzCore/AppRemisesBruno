// Validación de la cuenta para transferencias (agencia y chofer).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarDatosTransferencia, tieneCuentaTransferencia } from '../src/lib/datosTransferencia';

test('sin campos de transferencia no hay nada que actualizar', () => {
  assert.equal(normalizarDatosTransferencia({ aceptaMascotas: true }), null);
});

test('todo vacío borra la cuenta (el chofer puede no tener)', () => {
  const r = normalizarDatosTransferencia({ transferenciaAlias: ' ', transferenciaCbu: '', transferenciaTitular: '' });
  assert.deepEqual(r, {
    data: { transferenciaAlias: null, transferenciaCbu: null, transferenciaTitular: null, transferenciaBanco: null },
  });
});

test('alias y titular válidos, CBU con espacios y guiones', () => {
  const r = normalizarDatosTransferencia({
    transferenciaAlias: 'remises.bruno',
    transferenciaCbu: '0110 5995-2000 0000 1234 56',
    transferenciaTitular: '  Remises   Bruno SRL ',
    transferenciaBanco: 'Nación',
  });
  assert.ok(r && 'data' in r);
  assert.equal(r.data.transferenciaAlias, 'remises.bruno');
  assert.equal(r.data.transferenciaCbu, '0110599520000000123456');
  assert.equal(r.data.transferenciaTitular, 'Remises Bruno SRL');
  assert.ok(tieneCuentaTransferencia(r.data));
});

test('errores: alias inválido, CBU corto, falta titular, solo titular', () => {
  const err = (b: Record<string, unknown>) => {
    const r = normalizarDatosTransferencia(b);
    return Boolean(r && 'error' in r);
  };
  assert.ok(err({ transferenciaAlias: 'con espacio', transferenciaTitular: 'Juan' }));
  assert.ok(err({ transferenciaAlias: 'abc', transferenciaTitular: 'Juan' }));
  assert.ok(err({ transferenciaCbu: '12345', transferenciaTitular: 'Juan' }));
  assert.ok(err({ transferenciaAlias: 'juan.perez.mp' }));
  assert.ok(err({ transferenciaTitular: 'Juan Pérez' }));
});
