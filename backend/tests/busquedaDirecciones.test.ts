// Regla de búsqueda: OpenStreetMap solo cuenta como "encontrada" si es exacta; si no, se consulta Google.
import test from 'node:test';
import assert from 'node:assert/strict';
import { esResultadoOsmExacto, interpolarAlturaEnCalleChivilcoy } from '../src/controllers/coordinatorDashboardController';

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
