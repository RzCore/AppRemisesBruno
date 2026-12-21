import React from 'react';

interface LogoBrunoProps {
  size?: number;
  className?: string;
}

/**
 * Renderiza el logo oficial de Remises Bruno (/Logo-Bruno.svg)
 * en color rojo con letras blancas.
 */
export default function LogoBruno({ size = 40, className = '' }: LogoBrunoProps) {
  return (
    <div
      style={{ width: size, height: size }}
      className={`relative rounded-full overflow-hidden shrink-0 shadow-md ring-2 ring-white/20 inline-flex items-center justify-center select-none ${className}`}
    >
      <img
        src="/Logo-Bruno.svg"
        alt="Remises Bruno Logo"
        className="w-full h-full object-contain"
        draggable={false}
      />
    </div>
  );
}
