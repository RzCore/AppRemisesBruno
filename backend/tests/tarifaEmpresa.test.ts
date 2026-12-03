// Tarifa pactada con clientes empresa: el chofer cobra su tarifa, la empresa paga lo pactado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aplicaTarifaEmpresa,
  costoEsperaEmpresa,
  precioEmpresaParaDistancia,
  tarifasChofer,
} from '../src/lib/tarifaEmpresa';

const empresa = {
  cuentaCorrienteHabilitada: true,
  tipoTarifa: 'PERSONALIZADA',
  tarifaPrecioTramo: 4000,
  tarifaValorKm: 1500,
  tarifaValorHoraEspera: 12000,
  pagaChoferTipo: 'LISTA_NORMAL',
  choferPrecioTramo: 3500,
  choferValorKm: 1200,
  choferValorHoraEspera: null,
};
const def = { bajadaBanderaDefault: 3500, valorKmDefault: 1200 };

test('solo aplica en cuenta corriente con tarifa personalizada', () => {
  assert.equal(aplicaTarifaEmpresa(empresa, 'CUENTA_CORRIENTE'), true);
  assert.equal(aplicaTarifaEmpresa(empresa, undefined), true);
  assert.equal(aplicaTarifaEmpresa(empresa, 'EFECTIVO'), false);
  assert.equal(aplicaTarifaEmpresa({ ...empresa, tipoTarifa: 'LISTA_NORMAL' }, 'CUENTA_CORRIENTE'), false);
  assert.equal(aplicaTarifaEmpresa({ ...empresa, cuentaCorrienteHabilitada: false }, 'CUENTA_CORRIENTE'), false);
});

test('chofer a lista normal: nunca recibe la tarifa de la empresa', () => {
  assert.equal(tarifasChofer(empresa), undefined);
  assert.deepEqual(tarifasChofer({ ...empresa, pagaChoferTipo: 'PERSONALIZADO' }), { bajadaBandera: 3500, valorKm: 1200 });
});

test('precio de la empresa con su tarifa pactada', () => {
  // 4000 + (5 - 1) * 1500 = 10000
  assert.equal(precioEmpresaParaDistancia(empresa, 5, def), 10000);
  // largo: sigue la tarifa por km pactada, no la de ruta
  assert.equal(precioEmpresaParaDistancia(empresa, 21, def), 34000);
  // sin tarifa cargada usa la de la remisería
  assert.equal(precioEmpresaParaDistancia({ ...empresa, tarifaPrecioTramo: null, tarifaValorKm: null }, 5, def), 8300);
});

test('espera para la empresa con su valor hora', () => {
  assert.equal(costoEsperaEmpresa(empresa, 1800, 10000), 6000);
  assert.equal(costoEsperaEmpresa(empresa, 0, 10000), 0);
});
