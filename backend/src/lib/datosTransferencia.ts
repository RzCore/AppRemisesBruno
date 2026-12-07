// Datos de una cuenta para recibir transferencias (agencia o chofer).
// Se guardan en las columnas transferenciaAlias / Cbu / Titular / Banco de remiserias y choferes.

export interface DatosTransferencia {
  transferenciaAlias: string | null;
  transferenciaCbu: string | null;
  transferenciaTitular: string | null;
  transferenciaBanco: string | null;
}

export const CAMPOS_TRANSFERENCIA = [
  'transferenciaAlias',
  'transferenciaCbu',
  'transferenciaTitular',
  'transferenciaBanco',
] as const;

const limpiar = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim().replace(/\s+/g, ' ');
  return s.length > 0 ? s : null;
};

/**
 * Valida y normaliza los datos de transferencia que vienen en el body.
 * Devuelve null si el body no trae ningún campo de transferencia (no hay nada que actualizar).
 * Si todos vienen vacíos, la cuenta se borra (el chofer puede no tener cuenta).
 */
export function normalizarDatosTransferencia(
  body: Record<string, unknown>
): { data: DatosTransferencia } | { error: string } | null {
  if (!CAMPOS_TRANSFERENCIA.some((c) => body[c] !== undefined)) return null;

  const alias = limpiar(body.transferenciaAlias);
  const cbuCrudo = limpiar(body.transferenciaCbu);
  const cbu = cbuCrudo ? cbuCrudo.replace(/[\s-]/g, '') : null;
  const titular = limpiar(body.transferenciaTitular);
  const banco = limpiar(body.transferenciaBanco);

  if (!alias && !cbu) {
    if (titular || banco) {
      return { error: 'Cargá el alias o el CBU/CVU de la cuenta.' };
    }
    return {
      data: { transferenciaAlias: null, transferenciaCbu: null, transferenciaTitular: null, transferenciaBanco: null },
    };
  }

  // Alias bancario: 6 a 20 caracteres, letras, números, punto y guion
  if (alias && !/^[A-Za-z0-9.\-]{6,20}$/.test(alias)) {
    return { error: 'El alias debe tener entre 6 y 20 caracteres (letras, números, punto o guion), sin espacios.' };
  }
  if (cbu && !/^\d{22}$/.test(cbu)) {
    return { error: 'El CBU/CVU debe tener 22 números.' };
  }
  if (!titular) {
    return { error: 'Cargá el nombre del titular de la cuenta, así el pasajero confirma a quién le transfiere.' };
  }
  if (titular.length > 80 || (banco && banco.length > 60)) {
    return { error: 'El titular o el banco son demasiado largos.' };
  }

  return {
    data: {
      transferenciaAlias: alias,
      transferenciaCbu: cbu,
      transferenciaTitular: titular,
      transferenciaBanco: banco,
    },
  };
}

export function tieneCuentaTransferencia(d: Partial<DatosTransferencia> | null | undefined): boolean {
  return Boolean(d && (d.transferenciaAlias || d.transferenciaCbu));
}
