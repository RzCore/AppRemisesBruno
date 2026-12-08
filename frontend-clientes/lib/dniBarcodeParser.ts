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
    apellidoRaw = partes[1] ?? '';
    nombreRaw = partes[2] ?? '';
    dniRaw = partes[4] ?? '';
  }

  const dni = dniRaw.replace(/\D/g, '').replace(/^0+/, '');
  const nombre = capitalizar(nombreRaw);
  const apellido = capitalizar(apellidoRaw);

  if (!/^\d{7,8}$/.test(dni)) return null;
  if (nombre.length < 2 || !SOLO_LETRAS_REGEX.test(nombre)) return null;
  if (apellido.length < 2 || !SOLO_LETRAS_REGEX.test(apellido)) return null;

  return { raw: cadena, dni, nombre, apellido };
}
