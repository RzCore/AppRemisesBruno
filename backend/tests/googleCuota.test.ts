// Tope de Google Maps: al agotarse la cuota, el sistema deja de consultar a Google y sigue con OpenStreetMap.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.GOOGLE_MAPS_API_KEY = 'clave-de-prueba-123456';

import {
  esErrorDeCuotaGoogle,
  hasGoogleMapsKey,
  reverseGeocodeGoogle,
  autocompletarGoogle,
  textoDeSugerenciaGoogle,
} from '../src/lib/googleMapsUtils';

const fetchOriginal = globalThis.fetch;
const responder = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })) as any;

test('reconoce los errores de cuota, tope y permiso', () => {
  assert.ok(esErrorDeCuotaGoogle('429 {"error":{"status":"RESOURCE_EXHAUSTED"}}'));
  assert.ok(esErrorDeCuotaGoogle('OVER_QUERY_LIMIT'));
  assert.ok(esErrorDeCuotaGoogle('OVER_DAILY_LIMIT'));
  assert.ok(esErrorDeCuotaGoogle('REQUEST_DENIED'));
  assert.ok(esErrorDeCuotaGoogle(403));
  assert.ok(!esErrorDeCuotaGoogle('500 Internal error'));
  assert.ok(!esErrorDeCuotaGoogle('The operation was aborted due to timeout'));
});

test('autocompletar guarda el texto de cada sugerencia para buscarla en OSM si Google se corta', async () => {
  globalThis.fetch = responder({
    suggestions: [{ placePrediction: { placeId: 'ChIJ_prueba_123456', text: { text: 'Av. Soarez 100, Chivilcoy, Argentina' } } }],
  });
  try {
    const r = await autocompletarGoogle('soarez 100', 'sesion-1');
    assert.equal(r?.length, 1);
    assert.equal(textoDeSugerenciaGoogle('ChIJ_prueba_123456'), 'Av. Soarez 100, Chivilcoy');
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test('Geocoding con OVER_QUERY_LIMIT pausa Google y no se vuelve a consultar', async () => {
  let llamadas = 0;
  globalThis.fetch = (async () => {
    llamadas++;
    return new Response(JSON.stringify({ status: 'OVER_QUERY_LIMIT', results: [] }), { status: 200 });
  }) as any;
  try {
    assert.ok(hasGoogleMapsKey());
    assert.equal(await reverseGeocodeGoogle(-34.9, -60.02), null);
    assert.equal(llamadas, 1);
    // Ya en pausa: se responde null (el que llama usa OSM) sin gastar otra consulta
    assert.ok(!hasGoogleMapsKey());
    assert.equal(await reverseGeocodeGoogle(-34.9, -60.02), null);
    assert.equal(await autocompletarGoogle('otra calle', 'sesion-2'), null);
    assert.equal(llamadas, 1);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});
