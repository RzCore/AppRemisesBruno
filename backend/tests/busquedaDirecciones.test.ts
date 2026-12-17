// Regla de búsqueda: OpenStreetMap solo cuenta como "encontrada" si es exacta; si no, se consulta Google.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buscarDireccionesOsm,
  esResultadoOsmExacto,
  interpolarAlturaEnCalleChivilcoy,
} from '../src/controllers/coordinatorDashboardController';

const osm = (road: string, alturaOsm: string, name?: string) => ({
  lat: '-34.89',
  lon: '-60.01',
  name,
  alturaOsm,
  address: { road, house_number: alturaOsm, city: 'Chivilcoy' },
  display_name: `${name ? `${name}, ` : ''}${road} ${alturaOsm}, Chivilcoy`,
});

test('con altura: exacta solo si OSM tiene esa misma altura en esa calle', () => {
  assert.ok(esResultadoOsmExacto(osm('Avenida Federico Soárez', '150'), 'Soarez 150'));
  assert.ok(esResultadoOsmExacto(osm('General Frías', '845'), 'frias 845, Chivilcoy'));
  // OSM conoce la calle pero no la altura: el pin caería en cualquier punto de la calle
  assert.ok(!esResultadoOsmExacto(osm('Rivadavia', ''), 'Rivadavia 3500'));
  // Otra altura u otra calle
  assert.ok(!esResultadoOsmExacto(osm('Rivadavia', '350'), 'Rivadavia 3500'));
  assert.ok(!esResultadoOsmExacto(osm('Moreno', '150'), 'Soarez 150'));
});

test('la altura que escribió el usuario no cuenta como altura de OSM', () => {
  const pegada = { ...osm('Moreno', ''), address: { road: 'Moreno', house_number: '1250' } };
  assert.ok(!esResultadoOsmExacto(pegada, 'Moreno 1250'));
});

test('sin altura: lugares con nombre y calles que coincidan con todas las palabras', () => {
  assert.ok(esResultadoOsmExacto(osm('San Martín', '24', 'Club Social de Chivilcoy'), 'Club Social'));
  assert.ok(esResultadoOsmExacto(osm('Pueyrredón', '', 'Terminal de Ómnibus'), 'terminal de omnibus'));
  assert.ok(esResultadoOsmExacto(osm('Moreno', ''), 'Moreno'));
  // "Club Atlético" no resuelve "Club Social"
  assert.ok(!esResultadoOsmExacto(osm('Lavalle', '', 'Club Atlético Chivilcoy'), 'Club Social'));
  // Nada que ver con lo buscado
  assert.ok(!esResultadoOsmExacto(osm('Chivilcoy', ''), 'Coto'));
});

test('interpolarAlturaEnCalleChivilcoy desplaza la altura a lo largo de la traza de la calle', () => {
  // Tramo de Rivadavia desde el centro (-34.8955, -60.0191) hacia el NO (-34.8851, -60.0325)
  const calleSinAltura = {
    lat: '-34.8955',
    lon: '-60.0191',
    alturaOsm: '',
    address: { road: 'Rivadavia', city: 'Chivilcoy' },
    geojson: {
      type: 'LineString',
      coordinates: [
        [-60.0191, -34.8955],
        [-60.0258, -34.8903],
        [-60.0325, -34.8851],
      ],
    },
  };

  const interpolado = interpolarAlturaEnCalleChivilcoy(calleSinAltura, '1500');
  const lat = parseFloat(interpolado.lat);
  const lon = parseFloat(interpolado.lon);
  // 1500 debe quedar alejado del centro (~1.8 km al NO), nunca pegado a -34.8955, -60.0191
  assert.ok(lat > -34.89, `esperaba lat más al norte que -34.89, obtuvo ${lat}`);
  assert.ok(lon < -60.028, `esperaba lon más al oeste que -60.028, obtuvo ${lon}`);

  // Si OSM ya tenía la altura exacta, no se modifica
  const conAlturaExacta = { ...calleSinAltura, lat: '-34.8920', lon: '-60.0230', alturaOsm: '300' };
  const sinCambios = interpolarAlturaEnCalleChivilcoy(conAlturaExacta, '300');
  assert.equal(sinCambios.lat, '-34.8920');
  assert.equal(sinCambios.lon, '-60.0230');
});

test('intersecciones: solo cuentan como exactas si tienen isIntersection', () => {
  assert.ok(esResultadoOsmExacto({ isIntersection: true, address: { road: 'San Martín y 25 de Mayo' } }, 'san martin y 25 de mayo'));
  assert.ok(!esResultadoOsmExacto(osm('25 de Mayo', '', 'CAPS sur'), 'san martin y 25 de mayo'));
  assert.ok(!esResultadoOsmExacto(osm('basso dastugue y calle 86', ''), 'calle 8 y tomaso'));
});

test('intersecciones: resuelve en autocompletado (soloPhoton), usa aliases de Chivilcoy y no devuelve calles al azar si falla', async () => {
  const originalFetch = globalThis.fetch;
  const calledUrls: string[] = [];

  globalThis.fetch = (async (input: any) => {
    const url = String(input);
    calledUrls.push(url);
    const jsonResponse = (body: any) =>
      ({
        ok: true,
        status: 200,
        json: async () => body,
      } as any);

    if (url.includes('nominatim.openstreetmap.org')) {
      const q = decodeURIComponent(url.match(/[?&]q=([^&]+)/)?.[1] || '');
      if (q === 'Calle 8, Chivilcoy') {
        // Simula Calle 8 en Emilio Ayarza (~17 km al norte)
        return jsonResponse([
          {
            osm_id: 1,
            lat: '-34.7457',
            lon: '-60.0371',
            address: { road: 'Calle 8', village: 'Emilio Ayarza' },
            geojson: {
              type: 'LineString',
              coordinates: [
                [-60.038, -34.746],
                [-60.036, -34.745],
              ],
            },
          },
        ]);
      }
      if (q === 'Avenida Alfonso Bonduel, Chivilcoy') {
        return jsonResponse([
          {
            osm_id: 2,
            lat: '-34.8832',
            lon: '-60.0366',
            address: { road: 'Avenida Alfonso Bonduel', city: 'Chivilcoy' },
            geojson: {
              type: 'LineString',
              coordinates: [
                [-60.038, -34.884],
                [-60.035, -34.882],
              ],
            },
          },
        ]);
      }
      if (q === 'tomaso, Chivilcoy') {
        return jsonResponse([
          {
            osm_id: 3,
            lat: '-34.8832',
            lon: '-60.0366',
            address: { road: 'Avenida Antonio de Tomaso', city: 'Chivilcoy' },
            geojson: {
              type: 'LineString',
              coordinates: [
                [-60.038, -34.882],
                [-60.035, -34.884],
              ],
            },
          },
        ]);
      }
      return jsonResponse([]);
    }

    if (url.includes('photon.komoot.io')) {
      return jsonResponse({
        features: [
          {
            properties: { street: 'basso dastugue y calle 86', city: 'Chivilcoy', countrycode: 'AR' },
            geometry: { coordinates: [-60.011, -34.916] },
          },
        ],
      });
    }

    return jsonResponse([]);
  }) as any;

  try {
    // 1. Incluso con soloPhoton: true (autocompletado), debe resolver la intersección usando el alias
    const res = await buscarDireccionesOsm('calle 8 y tomaso', 5, { soloPhoton: true });
    assert.equal(res.exacta, true);
    assert.equal(res.data.length, 1);
    assert.equal(res.data[0].isIntersection, true);
    assert.ok(res.data[0].display_name.includes('Avenida Alfonso Bonduel'));
    assert.ok(res.data[0].display_name.includes('Avenida Antonio de Tomaso'));
    assert.ok(calledUrls.some((u) => u.includes('dedupe=0')));

    // 2. Si una calle no existe en OSM, no debe devolver resultados al azar de Photon
    const noExiste = await buscarDireccionesOsm('calle inexistente y tomaso', 5, { soloPhoton: true });
    assert.equal(noExiste.exacta, false);
    assert.equal(noExiste.data.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('calles numeradas con sentido derecha/izquierda saliendo del centro (ej: Calle 508)', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any) => {
    const url = String(input);
    const jsonResponse = (body: any) =>
      ({
        ok: true,
        status: 200,
        json: async () => body,
      } as any);

    if (url.includes('nominatim.openstreetmap.org')) {
      const q = decodeURIComponent(url.match(/[?&]q=([^&]+)/)?.[1] || '');
      if (q === 'Calle 508, Chivilcoy') {
        return jsonResponse([
          {
            osm_id: 5081,
            lat: '-34.8652447',
            lon: '-60.0294181',
            address: { road: 'Calle 508', city: 'Chivilcoy' },
            geojson: {
              type: 'LineString',
              coordinates: [
                [-60.032, -34.867],
                [-60.027, -34.863],
              ],
            },
          },
          {
            osm_id: 5082,
            lat: '-34.8932548',
            lon: '-60.0599584',
            address: { road: 'Calle 508', city: 'Chivilcoy' },
            geojson: {
              type: 'LineString',
              coordinates: [
                [-60.062, -34.895],
                [-60.057, -34.891],
              ],
            },
          },
        ]);
      }
    }
    return jsonResponse([]);
  }) as any;

  try {
    const der = await buscarDireccionesOsm('calle 508 derecha', 5, { soloPhoton: true });
    assert.equal(der.exacta, true);
    assert.equal(der.data.length, 1);
    assert.ok(der.data[0].display_name.includes('Derecha saliendo del centro'));
    assert.ok(parseFloat(der.data[0].lat) > -34.87);

    const izq = await buscarDireccionesOsm('508 izq', 5);
    assert.equal(izq.exacta, true);
    assert.equal(izq.data.length, 1);
    assert.ok(izq.data[0].display_name.includes('Izquierda saliendo del centro'));
    assert.ok(parseFloat(izq.data[0].lat) < -34.89);

    const ambos = await buscarDireccionesOsm('calle 508', 5, { soloPhoton: true });
    assert.equal(ambos.exacta, true);
    assert.equal(ambos.data.length, 2);
    assert.ok(ambos.data.some((d: any) => d.display_name.includes('Derecha saliendo del centro')));
    assert.ok(ambos.data.some((d: any) => d.display_name.includes('Izquierda saliendo del centro')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('grilla de Av. Antonio de Tomaso (30..2 y 500..580 pares) completa lados faltantes como Calle 510', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any) => {
    const url = String(input);
    const jsonResponse = (body: any) =>
      ({
        ok: true,
        status: 200,
        json: async () => body,
      } as any);

    if (url.includes('nominatim.openstreetmap.org')) {
      const q = decodeURIComponent(url.match(/[?&]q=([^&]+)/)?.[1] || '');
      if (q === 'Calle 510, Chivilcoy') {
        // OSM solo tiene el tramo izquierdo (SO)
        return jsonResponse([
          {
            osm_id: 5101,
            lat: '-34.8779105',
            lon: '-60.0447649',
            address: { road: 'Calle 510', city: 'Chivilcoy' },
            geojson: {
              type: 'LineString',
              coordinates: [
                [-60.046, -34.879],
                [-60.044, -34.877],
              ],
            },
          },
        ]);
      }
    }
    return jsonResponse([]);
  }) as any;

  try {
    const res510 = await buscarDireccionesOsm('calle 510', 5, { soloPhoton: true });
    assert.equal(res510.exacta, true);
    assert.equal(res510.data.length, 2);
    assert.ok(res510.data.some((d: any) => d.display_name.includes('Derecha saliendo del centro')));
    assert.ok(res510.data.some((d: any) => d.display_name.includes('Izquierda saliendo del centro')));

    const der510 = await buscarDireccionesOsm('calle 510 derecha', 5, { soloPhoton: true });
    assert.equal(der510.exacta, true);
    assert.equal(der510.data.length, 1);
    assert.ok(parseFloat(der510.data[0].lat) > -34.877);
    assert.ok(parseFloat(der510.data[0].lon) > -60.044);

    // Calle 560 y Tomaso (sin traza en OSM, resuelta por la grilla 500..580)
    const inter560 = await buscarDireccionesOsm('calle 560 y tomaso', 5, { soloPhoton: true });
    assert.equal(inter560.exacta, true);
    assert.equal(inter560.data[0].isIntersection, true);
    assert.ok(inter560.data[0].display_name.includes('Calle 560 y Avenida Antonio de Tomaso'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('calle numerada con altura y sentido (ej: "calle 105 64 derecha" -> Eustaquia Sánchez 64)', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any) => {
    const url = String(input);
    const jsonResponse = (body: any) =>
      ({
        ok: true,
        status: 200,
        json: async () => body,
      } as any);

    if (url.includes('nominatim.openstreetmap.org')) {
      const q = decodeURIComponent(url.match(/[?&]q=([^&]+)/)?.[1] || '');
      if (q === 'Eustaquia Sánchez, Chivilcoy') {
        return jsonResponse([
          {
            osm_id: 1051,
            lat: '-34.9143918',
            lon: '-60.0421172',
            address: { road: 'Eustaquia Sánchez', city: 'Chivilcoy' },
            geojson: {
              type: 'LineString',
              coordinates: [
                [-60.04053, -34.91559],
                [-60.0435, -34.913],
              ],
            },
          },
        ]);
      }
    }
    return jsonResponse([]);
  }) as any;

  try {
    const res = await buscarDireccionesOsm('calle 105 64 derecha', 5, { soloPhoton: true });
    assert.equal(res.exacta, true);
    assert.equal(res.data.length, 1);
    assert.ok(res.data[0].display_name.includes('Eustaquia Sánchez 64'));
    assert.ok(res.data[0].display_name.includes('Derecha saliendo del centro'));
    // La altura 64 (~80m) debe desplazar el pin desde el cruce en -60.04053 hacia el NO
    assert.ok(parseFloat(res.data[0].lon) < -60.0406);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
