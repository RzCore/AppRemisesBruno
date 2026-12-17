/**
 * Formatea una sugerencia de dirección de Nominatim/Photon/Google de forma limpia y concisa.
 * Preserva la altura/número que el usuario haya escrito si la base cartográfica solo tiene la calle.
 */
export function formatCleanAddress(
  sug: any,
  userInput?: string
): { mainText: string; secondaryText: string; fullAddress: string } {
  if (!sug) return { mainText: '', secondaryText: '', fullAddress: '' };

  if (
    (sug.place_id || sug.provider === 'google' || sug.confirmada || sug.lugar || sug.address?.amenity || !sug.address) &&
    sug.display_name
  ) {
    const partes = String(sug.display_name)
      .split(',')
      .map((p: string) => p.trim())
      .filter(Boolean);
    const mainText = partes[0] || String(sug.display_name);
    const secondaryText = partes.slice(1).join(', ');
    return {
      mainText,
      secondaryText,
      fullAddress: String(sug.display_name),
    };
  }

  const addr = sug.address || {};

  // 1. Nombre de la calle principal
  let street = addr.road || addr.pedestrian || addr.street || sug.name || '';
  if (!street && sug.display_name) {
    street = sug.display_name.split(',')[0].trim();
  }

  // 2. Extraer número de puerta: primero de Nominatim, si no del texto que escribió el usuario
  let number = addr.house_number || '';
  const userTrim = (userInput || '').trim();
  const isIntersection =
    Boolean(sug.isIntersection) ||
    /\s+(?:y|e|esq\.?|esquina)\s+|\s*[\/&]\s*/i.test(street) ||
    /\s+(?:y|e|esq\.?|esquina)\s+|\s*[\/&]\s*/i.test(userTrim);
  const isNumberedStreetOnly = /^(?:calle|c\.?|av\.?|avenida|ruta|rn|rp)\s+\d{1,4}(?:\s*,.*)?$/i.test(userTrim);
  if (!number && userTrim && !isIntersection && !isNumberedStreetOnly) {
    const numMatch = userTrim.match(/\s+(?:al\s+)?(\d{1,5})(?:\s*,.*)?$/i);
    if (numMatch) {
      number = numMatch[1];
    }
  }

  // Verificar si la calle ya incluye el número para no duplicar
  const streetHasNumber = /\b\d{1,5}\b/.test(street);
  const streetWithNumber = streetHasNumber || !number ? street : `${street} ${number}`;

  // 3. Barrio y Ciudad
  const barrio = addr.neighbourhood || addr.suburb || addr.quarter || addr.residential || '';
  const city = addr.city || addr.town || addr.village || addr.municipality || 'Chivilcoy';

  const secondaryParts: string[] = [];
  if (barrio && barrio.toLowerCase() !== city.toLowerCase()) {
    secondaryParts.push(barrio);
  }
  if (city) {
    secondaryParts.push(city);
  }
  const secondaryText = secondaryParts.join(', ');

  const fullAddress = city ? `${streetWithNumber}, ${city}` : streetWithNumber;

  return {
    mainText: streetWithNumber,
    secondaryText,
    fullAddress,
  };
}

export const soloNumeros = (val: string) => val.replace(/\D/g, '');

export const soloLetras = (val: string) =>
  val.replace(/[^a-zA-ZáéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛãõÃÕçÇñÑ\s'´¨-]/g, '');
