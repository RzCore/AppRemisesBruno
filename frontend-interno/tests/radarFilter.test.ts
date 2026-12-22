import test from 'node:test';
import assert from 'node:assert/strict';
import {
  actualizarVentanaVelocidad,
  convertirMsAKmh,
  diferenciaAngular,
  evaluarRadarEnVivo,
  parsearHeadingValido,
  RadarFiltrable,
  SpeedSample,
} from '../lib/radarFilter';

const RADAR_BASE: RadarFiltrable = {
  id: 'r1',
  nombre: 'Radar Autopista Norte',
  latitud: -34.597, // ~333m al norte de -34.600
  longitud: -58.4,
  velocidadMaxima: 100,
  headings: [0], // sentido Norte
  highwayType: 'motorway',
};

test('cruce de ángulo 359° -> 0° en diferencia angular y en cono', () => {
  assert.equal(diferenciaAngular(359, 0), 1);
  assert.equal(diferenciaAngular(0, 359), 1);
  assert.equal(diferenciaAngular(350, 10), 20);

  const res = evaluarRadarEnVivo({
    radar: RADAR_BASE,
    autoLat: -34.6,
    autoLon: -58.4,
    autoHeading: 359,
    autoVelocidadKmh: 90,
    velocidadSostenidaKmh: 90,
  });
  assert.equal(res.pasa, true);
});

test('radar en mano contraria (~180° de diferencia) es descartado', () => {
  const res = evaluarRadarEnVivo({
    radar: { ...RADAR_BASE, headings: [180] }, // mano Sur
    autoLat: -34.6,
    autoLon: -58.4,
    autoHeading: 0, // auto hacia el Norte
    autoVelocidadKmh: 80,
    velocidadSostenidaKmh: 80,
  });
  assert.equal(res.pasa, false);
  assert.equal(res.motivoDescarte, 'RUMBO_CONTRARIO');
});

test('radar en calle perpendicular bajo puente (~90°) es descartado', () => {
  const res = evaluarRadarEnVivo({
    radar: {
      ...RADAR_BASE,
      latitud: -34.599, // ~111m adelante
      longitud: -58.3985, // ~137m al este (perpendicular)
      headings: [90], // calle transversal Este
      velocidadMaxima: 60,
      highwayType: 'secondary',
    },
    autoLat: -34.6,
    autoLon: -58.4,
    autoHeading: 0, // auto circulando hacia el Norte por puente
    autoVelocidadKmh: 70,
    velocidadSostenidaKmh: 70,
  });
  assert.equal(res.pasa, false);
});

test('radar ya sobrepasado (detrás del vehículo) es descartado', () => {
  const res = evaluarRadarEnVivo({
    radar: {
      ...RADAR_BASE,
      latitud: -34.602, // ~222m al SUR (detrás del auto que va al Norte)
    },
    autoLat: -34.6,
    autoLon: -58.4,
    autoHeading: 0,
    autoVelocidadKmh: 60,
    velocidadSostenidaKmh: 60,
  });
  assert.equal(res.pasa, false);
  assert.equal(res.motivoDescarte, 'FUERA_CONO');
});

test('radar en autopista en mismo sentido dentro del cono es alertado', () => {
  const res = evaluarRadarEnVivo({
    radar: RADAR_BASE,
    autoLat: -34.6,
    autoLon: -58.4,
    autoHeading: 5,
    autoVelocidadKmh: 95,
    velocidadSostenidaKmh: 95,
  });
  assert.equal(res.pasa, true);
  assert.ok(res.distanciaM > 250 && res.distanciaM < 400);
});

test('autopista 90 km/h vs radar con maxspeed <= 40 es descartado', () => {
  const res = evaluarRadarEnVivo({
    radar: {
      ...RADAR_BASE,
      velocidadMaxima: 40,
      highwayType: 'secondary',
    },
    autoLat: -34.6,
    autoLon: -58.4,
    autoHeading: 0,
    autoVelocidadKmh: 90,
    velocidadSostenidaKmh: 90,
  });
  assert.equal(res.pasa, false);
  assert.equal(res.motivoDescarte, 'AUTOPISTA_CALLE_BAJA');
});

test('radar huérfano (headings: []) y vehículo detenido / sin heading válido hace fallback sin silenciar', () => {
  const radarHuerfano: RadarFiltrable = {
    ...RADAR_BASE,
    headings: [],
    highwayType: null,
  };

  // Vehículo detenido con heading ruidoso opuesto -> no descarta
  const detenido = evaluarRadarEnVivo({
    radar: radarHuerfano,
    autoLat: -34.6,
    autoLon: -58.4,
    autoHeading: 180,
    autoVelocidadKmh: 2,
    velocidadSostenidaKmh: 2,
  });
  assert.equal(detenido.pasa, true);

  // Sin heading válido -> no descarta
  const sinHeading = evaluarRadarEnVivo({
    radar: RADAR_BASE,
    autoLat: -34.6,
    autoLon: -58.4,
    autoHeading: null,
    autoVelocidadKmh: null,
    velocidadSostenidaKmh: null,
  });
  assert.equal(sinHeading.pasa, true);
});

test('guarda de proximidad < 35m con ligero desvío lateral no silencia radar real', () => {
  // Radar a ~22m con ligero desvío lateral (ej. 50° respecto al auto en curva) pero mismo rumbo
  const res = evaluarRadarEnVivo({
    radar: {
      ...RADAR_BASE,
      latitud: -34.59985,
      longitud: -58.39982,
      headings: [0],
    },
    autoLat: -34.6,
    autoLon: -58.4,
    autoHeading: 0,
    autoVelocidadKmh: 50,
    velocidadSostenidaKmh: 50,
  });
  assert.equal(res.pasa, true);
  assert.ok(res.distanciaM < 35);
});

test('conversión m/s -> km/h y fallback de speed/heading nulos o NaN', () => {
  assert.equal(convertirMsAKmh(25), 90);
  assert.equal(convertirMsAKmh(0), 0);
  assert.equal(convertirMsAKmh(null), null);
  assert.equal(convertirMsAKmh(Number.NaN), null);
  assert.equal(convertirMsAKmh(-1), null);

  assert.equal(parsearHeadingValido(360), 0);
  assert.equal(parsearHeadingValido(185.5), 185.5);
  assert.equal(parsearHeadingValido(null), null);
  assert.equal(parsearHeadingValido(Number.NaN), null);
  assert.equal(parsearHeadingValido(-10), null);
});

test('ventana móvil descarta lecturas viejas tras > 12 segundos sin GPS (no arrastra velocidad de autopista)', () => {
  const t0 = 1_000_000;
  let ventana: SpeedSample[] = [];
  let res = actualizarVentanaVelocidad(ventana, 95, t0);
  res = actualizarVentanaVelocidad(res.ventana, 90, t0 + 2000);
  assert.equal(res.ventana.length, 2);
  assert.equal(res.promedioKmh, 92.5);

  // Pasan 15 segundos sin señal (t0 + 17000) y el auto baja a avenida a 40 km/h
  res = actualizarVentanaVelocidad(res.ventana, 40, t0 + 17000);
  assert.equal(res.ventana.length, 1);
  assert.equal(res.promedioKmh, 40);
});
