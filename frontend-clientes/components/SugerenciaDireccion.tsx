'use client';

/**
 * Muestra una dirección sugerida en dos líneas: "Av. Soárez 150" arriba y "Chivilcoy" abajo.
 * El servidor la manda como "Lugar, Calle 123, Ciudad" o con el texto completo del mapa.
 */
export default function SugerenciaTexto({ nombre }: { nombre: string }) {
  const partes = String(nombre || '')
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !/^argentina$/i.test(p) && !/^[A-Z]?\d{4}[A-Z]{0,3}$/i.test(p));
  let principal = partes.join(', ');
  let secundaria = '';
  if (partes.length === 2 || partes.length === 3) {
    principal = partes.slice(0, -1).join(', ');
    secundaria = partes[partes.length - 1];
  } else if (partes.length > 3) {
    principal = partes.slice(0, 2).join(', ');
    secundaria = partes.slice(2, 4).join(', ');
  }
  return (
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-semibold text-gray-900 dark:text-slate-100 truncate">{principal}</span>
      {secundaria && (
        <span className="block text-xs text-gray-500 dark:text-slate-400 truncate">{secundaria}</span>
      )}
    </span>
  );
}
