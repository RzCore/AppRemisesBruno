export interface DniEscaneado {
  raw: string;
  dni: string;
  nombre: string;
  apellido: string;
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

/**
 * Parsea la cadena del código de barras del frente del DNI argentino.
 * Descarta el número de trámite y devuelve solo DNI, nombre y apellido para previsualizar.
 */
export function parsearCodigoDniCliente(raw: string): DniEscaneado | null {
  const cadena = (raw || '').trim();
  if (!cadena || cadena.length < 25 || !cadena.includes('@')) return null;

  const partes = cadena.split('@');
  let dniRaw = '';
  let apellidoRaw = '';
  let nombreRaw = '';

  if (cadena.startsWith('@')) {
    if (partes.length < 10) return null;
    dniRaw = partes[1] ?? '';
    apellidoRaw = partes[4] ?? '';
    nombreRaw = partes[5] ?? '';
  } else {
    if (partes.length < 8) return null;
    const p3 = (partes[3] ?? '').trim();
    const p4 = (partes[4] ?? '').trim();
    // Nuevo DNI con QR: nroTramite@APELLIDO@NOMBRE@DNI@SEXO/EJEMPLAR@fechaNac@fechaEmision@firma
    if (/^\d{7,8}$/.test(p3.replace(/\D/g, '').replace(/^0+/, '')) && /^[A-Z]$/i.test(p4)) {
      apellidoRaw = partes[1] ?? '';
      nombreRaw = partes[2] ?? '';
      dniRaw = p3;
    } else {
      // PDF417 tradicional (2014+): nroTramite@APELLIDO@NOMBRE@SEXO@DNI@EJEMPLAR@...
      apellidoRaw = partes[1] ?? '';
      nombreRaw = partes[2] ?? '';
      dniRaw = p4;
    }
  }

  const dni = dniRaw.replace(/\D/g, '').replace(/^0+/, '');
  const nombre = capitalizar(nombreRaw);
  const apellido = capitalizar(apellidoRaw);

  if (!/^\d{7,8}$/.test(dni)) return null;
  if (nombre.length < 2 || !SOLO_LETRAS_REGEX.test(nombre)) return null;
  if (apellido.length < 2 || !SOLO_LETRAS_REGEX.test(apellido)) return null;

  return { raw: cadena, dni, nombre, apellido };
}
