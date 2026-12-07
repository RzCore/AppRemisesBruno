// Lugares de Chivilcoy: búsqueda por nombre y lectura del listado de comercios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buscarLugaresChivilcoy, cargarLugaresChivilcoy } from '../src/lib/lugaresChivilcoy';
import { leerCsv, filasALugares, decodificarArchivo } from '../src/lib/importarLugares';

cargarLugaresChivilcoy([
  { nombre: 'Farmacia Rossi', rubro: 'Farmacias', direccion: 'Av. Soarez 294', lat: -34.9, lon: -60.02 },
  { nombre: 'Farmacia Feijoo', rubro: 'Farmacias', direccion: 'Av. Villarino 252', lat: -34.89, lon: -60.01 },
  { nombre: 'Panadería La Rosa', direccion: 'Moreno 80', lat: -34.91, lon: -60.03 },
]);

test('busca por el comienzo de cada palabra del nombre', () => {
  const r = buscarLugaresChivilcoy('farm ross');
  assert.equal(r.length, 1);
  assert.equal(r[0].display_name, 'Farmacia Rossi, Av. Soarez 294');
  assert.equal(r[0].lat, '-34.9');
  assert.equal(buscarLugaresChivilcoy('Rossi, Chivilcoy')[0]?.name, 'Farmacia Rossi');
  assert.equal(buscarLugaresChivilcoy('panaderia').length, 1);
});

test('no confunde una dirección con un comercio', () => {
  assert.equal(buscarLugaresChivilcoy('Soarez 294').length, 0);
  assert.equal(buscarLugaresChivilcoy('Moreno 80').length, 0);
  assert.equal(buscarLugaresChivilcoy('fa').length, 0);
});

test('lee un CSV de Excel en español (punto y coma, comillas, coordenadas con coma)', () => {
  const csv = 'Nombre;Categoría;Dirección;Latitud;Longitud\r\n"Farmacia ""Central""";Farmacias;Colón 50, Chivilcoy, Buenos Aires 6620;-34,8961;-60,0187\r\nSin dirección;Varios;;;\r\n';
  const { lugares, error } = filasALugares(leerCsv(csv));
  assert.equal(error, undefined);
  assert.equal(lugares.length, 1);
  assert.deepEqual(lugares[0], { nombre: 'Farmacia "Central"', rubro: 'Farmacias', direccion: 'Colón 50', lat: -34.8961, lon: -60.0187 });
});

test('une calle y altura en columnas separadas y avisa si faltan columnas', () => {
  const { lugares } = filasALugares(leerCsv('nombre,calle,numero\nHotel Uno,Pellegrini,300\n'));
  assert.equal(lugares[0].direccion, 'Pellegrini 300');
  assert.match(filasALugares(leerCsv('titulo;telefono\nA;1\n')).error || '', /Faltan columnas/);
});

test('acepta archivos guardados por Excel en Latin-1', () => {
  const texto = decodificarArchivo(Buffer.from('nombre;direccion\nPanadería;Colón 50\n', 'latin1'));
  assert.ok(texto.includes('Panadería'));
});
