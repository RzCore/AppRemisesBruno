/**
 * Parser del código de barras (PDF417) del frente del DNI tarjeta argentino.
 *
 * Soporta los dos formatos históricos emitidos por RENAPER:
 *  - Formato actual (2014+):
 *      nroTramite@APELLIDO@NOMBRE@SEXO@DNI@EJEMPLAR@DD/MM/YYYY(nac)@DD/MM/YYYY(emision)[@...]
 *  - Formato anterior (2012-2014, empieza con "@"):
 *      @DNI@EJEMPLAR@...@APELLIDO@NOMBRE@NACIONALIDAD@DD/MM/YYYY(nac)@SEXO@DD/MM/YYYY(emision)@...
 *
 * Por privacidad, el número de trámite se valida internamente pero NO se devuelve ni se almacena.
 */

export interface DniBarcodeData {
  dni: string;
  nombre: string;
  apellido: string;
  fechaNacimiento: Date;
  genero: 'M' | 'F' | 'X';
}

const SOLO_LETRAS_REGEX = /^[a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]+$/;

function capitalizar(texto: string): string {
  return texto
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .split(' ')
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

function parsearFechaDni(raw: string): Date | null {
  const match = /^(\d{2})[/-](\d{2})[/-](\d{2}|\d{4})$/.exec(raw.trim());
  if (!match) return null;
  const dia = parseInt(match[1], 10);
  const mes = parseInt(match[2], 10);
  const anioNum = parseInt(match[3], 10);
  const anioActual = new Date().getFullYear();
  let anio = anioNum;
  if (match[3].length === 2) {
    anio = 2000 + anioNum <= anioActual ? 2000 + anioNum : 1900 + anioNum;
  }
  if (anio < 1900 || anio > anioActual || mes < 1 || mes > 12 || dia < 1 || dia > 31) {
    return null;
  }
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (
    fecha.getUTCFullYear() !== anio ||
    fecha.getUTCMonth() !== mes - 1 ||
    fecha.getUTCDate() !== dia
  ) {
    return null;
  }
  return fecha;
}

function normalizarGenero(raw: string): 'M' | 'F' | 'X' | null {
  const g = raw.trim().toUpperCase();
  if (g === 'M' || g === 'F' || g === 'X') return g;
  return null;
}

function normalizarDni(raw: string): string | null {
  const limpio = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (!/^\d{7,8}$/.test(limpio)) return null;
  return limpio;
}

export function parsearCodigoDni(raw: unknown): DniBarcodeData | null {
  if (typeof raw !== 'string') return null;
  const cadena = raw.trim();
  if (!cadena || cadena.length < 25 || cadena.length > 1000 || !cadena.includes('@')) {
    return null;
  }

  const partes = cadena.split('@');

  let dniRaw = '';
  let apellidoRaw = '';
  let nombreRaw = '';
  let sexoRaw = '';
  let fechaNacRaw = '';
  let requiereEjemplar = true;
  let ejemplarRaw = '';

  if (cadena.startsWith('@')) {
    // Formato anterior (~17 campos): @DNI@EJEMPLAR@...@APELLIDO@NOMBRE@NACIONALIDAD@DD/MM/YYYY@SEXO@...
    if (partes.length < 10) return null;
    dniRaw = partes[1] ?? '';
    ejemplarRaw = partes[2] ?? '';
    apellidoRaw = partes[4] ?? '';
    nombreRaw = partes[5] ?? '';
    fechaNacRaw = partes[7] ?? '';
    sexoRaw = partes[8] ?? '';
  } else {
    if (partes.length < 8) return null;
    const tramite = (partes[0] ?? '').replace(/\D/g, '');
    if (tramite.length < 8 || tramite.length > 15) return null;
    apellidoRaw = partes[1] ?? '';
    nombreRaw = partes[2] ?? '';

    const p3 = (partes[3] ?? '').trim();
    const p4 = (partes[4] ?? '').trim();
    if (normalizarDni(p3) && /^[A-Z]$/i.test(p4)) {
      // Formato nuevo DNI con QR (8 campos): nroTramite@APELLIDO@NOMBRE@DNI@SEXO/EJEMPLAR@fechaNac@fechaEmision@firma
      dniRaw = p3;
      sexoRaw = normalizarGenero(p4) ?? 'X';
      fechaNacRaw = partes[5] ?? '';
      requiereEjemplar = false;
    } else {
      // Formato PDF417 (2014+): nroTramite@APELLIDO@NOMBRE@SEXO@DNI@EJEMPLAR@DD/MM/YYYY@...
      sexoRaw = p3;
      dniRaw = p4;
      ejemplarRaw = partes[5] ?? '';
      fechaNacRaw = partes[6] ?? '';
    }
  }

  const dni = normalizarDni(dniRaw);
  const genero = normalizarGenero(sexoRaw);
  const fechaNacimiento = parsearFechaDni(fechaNacRaw);
  const nombre = capitalizar(nombreRaw);
  const apellido = capitalizar(apellidoRaw);
  const ejemplar = ejemplarRaw.trim().toUpperCase();

  if (!dni || !genero || !fechaNacimiento) return null;
  if (requiereEjemplar && !/^[A-Z]{1,2}$/.test(ejemplar)) return null;
  if (nombre.length < 2 || !SOLO_LETRAS_REGEX.test(nombre)) return null;
  if (apellido.length < 2 || !SOLO_LETRAS_REGEX.test(apellido)) return null;

  return {
    dni,
    nombre,
    apellido,
    fechaNacimiento,
    genero,
  };
}
