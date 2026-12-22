import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enriquecerRadaresOsm,
  enriquecerHuerfanoConWaysCercanos,
  parsearVelocidadMaxima,
  OsmElement,
} from '../src/lib/radarOsmEnrichment';

test('parsearVelocidadMaxima maneja numéricos, texto km/h y etiquetas no numéricas', () => {
  assert.equal(parsearVelocidadMaxima(60), 60);
  assert.equal(parsearVelocidadMaxima('80 km/h'), 80);
  assert.equal(parsearVelocidadMaxima('100kmh'), 100);
  assert.equal(parsearVelocidadMaxima('signals'), null);
  assert.equal(parsearVelocidadMaxima('AR:urban'), null);
  assert.equal(parsearVelocidadMaxima(null), null);
});

test('nodo perteneciente a dos ways distintos y extracción de oneway=-1', () => {
  // Way 1: va hacia el Norte (lat -34.61 -> -34.60), pero tiene oneway=-1 => sentido real Sur (~180°)
  // Way 2: continuación del mismo corte, también oneway=-1 => ambos suman wayIds y sentido ~180°
  const elements: OsmElement[] = [
    {
      type: 'node',
      id: 1001,
      lat: -34.605,
      lon: -58.4,
      tags: { highway: 'speed_camera', maxspeed: '60' },
    },
    {
      type: 'way',
      id: 9000000001,
      tags: { highway: 'primary', oneway: '-1', name: 'Av. Ejemplo' },
      nodes: [1000, 1001],
      geometry: [
        { lat: -34.61, lon: -58.4 },
        { lat: -34.605, lon: -58.4 },
      ],
    },
    {
      type: 'way',
      id: 9000000002,
      tags: { highway: 'primary', oneway: '-1', name: 'Av. Ejemplo' },
      nodes: [1001, 1002],
      geometry: [
        { lat: -34.605, lon: -58.4 },
        { lat: -34.6, lon: -58.4 },
      ],
    },
  ];

  const res = enriquecerRadaresOsm(elements);
  assert.equal(res.length, 1);
  assert.deepEqual(res[0].wayIds, ['9000000001', '9000000002']);
  assert.equal(res[0].highwayType, 'primary');
  assert.equal(res[0].velocidadMaxima, 60);
  // oneway=-1 invierte el bearing Norte (0°) a Sur (180°)
  assert.deepEqual(res[0].headings, [180]);
});

test('relación type=enforcement calcula rumbo from -> to cuando el way es doble mano', () => {
  const elements: OsmElement[] = [
    { type: 'node', id: 10, lat: -34.601, lon: -58.4 }, // from (sur)
    { type: 'node', id: 11, lat: -34.6, lon: -58.4, tags: { highway: 'speed_camera' } }, // device
    { type: 'node', id: 12, lat: -34.599, lon: -58.4 }, // to (norte)
    {
      type: 'way',
      id: 500,
      tags: { highway: 'secondary' },
      nodes: [10, 11, 12],
      geometry: [
        { lat: -34.601, lon: -58.4 },
        { lat: -34.6, lon: -58.4 },
        { lat: -34.599, lon: -58.4 },
      ],
    },
    {
      type: 'relation',
      id: 700,
      tags: { type: 'enforcement' },
      members: [
        { type: 'node', ref: 10, role: 'from' },
        { type: 'node', ref: 11, role: 'device' },
        { type: 'node', ref: 12, role: 'to' },
      ],
    },
  ];

  const res = enriquecerRadaresOsm(elements);
  assert.equal(res.length, 1);
  assert.deepEqual(res[0].headings, [0]);
});

test('nodo huérfano en esquina ambigua conserva headings: [] y filtra vías peatonales', () => {
  const elements: OsmElement[] = [
    { type: 'node', id: 2001, lat: -34.6, lon: -58.4, tags: { highway: 'speed_camera' } },
  ];
  const [huerfano] = enriquecerRadaresOsm(elements);
  assert.deepEqual(huerfano.wayIds, []);
  assert.deepEqual(huerfano.headings, []);

  // Vía peatonal sola es ignorada -> sigue con headings: []
  const conPeatonal = enriquecerHuerfanoConWaysCercanos(huerfano, [
    {
      type: 'way',
      id: 1,
      tags: { highway: 'footway' },
      geometry: [
        { lat: -34.6, lon: -58.4001 },
        { lat: -34.6, lon: -58.3999 },
      ],
    },
  ]);
  assert.deepEqual(conPeatonal.headings, []);

  // Esquina con dos calles perpendiculares a <= 15m -> ambiguo -> headings: []
  const conEsquina = enriquecerHuerfanoConWaysCercanos(huerfano, [
    {
      type: 'way',
      id: 2,
      tags: { highway: 'secondary' },
      geometry: [
        { lat: -34.60005, lon: -58.4 },
        { lat: -34.59995, lon: -58.4 },
      ],
    },
    {
      type: 'way',
      id: 3,
      tags: { highway: 'secondary' },
      geometry: [
        { lat: -34.6, lon: -58.40005 },
        { lat: -34.6, lon: -58.39995 },
      ],
    },
  ]);
  assert.deepEqual(conEsquina.headings, []);
});
