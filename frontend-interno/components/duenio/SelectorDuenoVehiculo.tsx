'use client';

import { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { Vehiculo } from '@/types';

/**
 * Dueños de vehículos (terceros) ya cargados, sin duplicar: mismo nombre con distinta
 * mayúscula/espacios cuenta como uno. Excluye "Agencia", "Chofer" y los choferes dueños de su auto.
 */
export function listarDuenosVehiculos(vehiculos: Vehiculo[]): string[] {
  const mapa = new Map<string, string>();
  for (const v of vehiculos) {
    const raw = v.propietario?.trim().replace(/\s+/g, ' ');
    if (!raw) continue;
    const norm = raw.toLowerCase();
    if (norm === 'agencia' || norm === 'chofer' || norm === 'tercero' || norm === 'empresa') continue;
    const esChoferDueno = v.choferes?.some(
      (c) => c.esPropietario && `${c.nombre} ${c.apellido}`.trim().toLowerCase() === norm
    );
    if (esChoferDueno) continue;
    if (!mapa.has(norm)) mapa.set(norm, raw);
  }
  return Array.from(mapa.values()).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}

interface Props {
  vehiculos: Vehiculo[];
  value: string;
  onChange: (nombre: string) => void;
  required?: boolean;
  compacto?: boolean;
}

/** Desplegable con los dueños ya cargados + botón "+" para cargar uno nuevo. */
export default function SelectorDuenoVehiculo({ vehiculos, value, onChange, required, compacto }: Props) {
  const duenos = useMemo(() => listarDuenosVehiculos(vehiculos), [vehiculos]);
  const match = duenos.find((d) => d.toLowerCase() === value.trim().toLowerCase());
  const [modoNuevo, setModoNuevo] = useState(false);
  const escribiendo = duenos.length === 0 || modoNuevo || (Boolean(value.trim()) && !match);
  const texto = compacto ? 'text-xs sm:text-sm' : 'text-sm';
  const campo = `flex-1 min-w-0 px-3 py-2 border border-slate-200 rounded-xl ${texto} focus:ring-2 focus:ring-primary-500`;

  return (
    <div className="flex items-center gap-1.5 mt-2">
      {escribiendo ? (
        <input
          type="text"
          required={required}
          autoFocus={modoNuevo}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Nombre del nuevo dueño del auto"
          className={campo}
        />
      ) : (
        <select
          required={required}
          value={match || ''}
          onChange={(e) => onChange(e.target.value)}
          className={`${campo} bg-white`}
        >
          <option value="">Elegí el dueño...</option>
          {duenos.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      )}
      {duenos.length > 0 &&
        (escribiendo ? (
          <button
            type="button"
            onClick={() => {
              setModoNuevo(false);
              onChange('');
            }}
            title="Elegir un dueño ya cargado"
            className="shrink-0 p-2 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setModoNuevo(true);
              onChange('');
            }}
            title="Agregar un dueño nuevo"
            className="shrink-0 p-2 rounded-xl bg-primary-600 text-white hover:bg-primary-700"
          >
            <Plus className="w-4 h-4" />
          </button>
        ))}
    </div>
  );
}
