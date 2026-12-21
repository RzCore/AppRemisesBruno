'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

export type LogoBrunoVariant = 'default' | 'chofer' | 'duenio';

interface LogoBrunoProps {
  size?: number;
  className?: string;
  variant?: LogoBrunoVariant;
}

const LOGO_SRC_BY_VARIANT: Record<LogoBrunoVariant, string> = {
  default: '/Logo-Bruno.svg',
  chofer: '/Logo-Bruno-chofer.svg',
  duenio: '/Logo-Bruno-duenio.svg',
};

function detectVariantFromPath(pathname: string | null): LogoBrunoVariant | null {
  if (!pathname) return null;
  if (pathname.startsWith('/chofer')) return 'chofer';
  if (pathname.startsWith('/duenio') || pathname.startsWith('/admin')) return 'duenio';
  return null;
}

function detectVariantFromHost(hostname: string): LogoBrunoVariant | null {
  const host = hostname.toLowerCase();
  if (host.startsWith('choferes.') || host.startsWith('chofer.')) return 'chofer';
  if (host.startsWith('admin.') || host.startsWith('duenio.')) return 'duenio';
  return null;
}

/**
 * Renderiza el logo oficial de Remises Bruno en SVG según el portal:
 * - default (rojo): uso general / coordinación
 * - chofer (verde): app y portal de choferes
 * - duenio (violeta): panel de dueño / administración
 */
export default function LogoBruno({ size = 40, className = '', variant }: LogoBrunoProps) {
  const pathname = usePathname();
  const pathVariant = detectVariantFromPath(pathname);
  const [hostVariant, setHostVariant] = useState<LogoBrunoVariant | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setHostVariant(detectVariantFromHost(window.location.hostname));
    }
  }, []);

  const resolvedVariant: LogoBrunoVariant = variant ?? pathVariant ?? hostVariant ?? 'default';
  const src = LOGO_SRC_BY_VARIANT[resolvedVariant];

  return (
    <div
      style={{ width: size, height: size }}
      className={`relative rounded-full overflow-hidden shrink-0 shadow-md ring-2 ring-white/20 inline-flex items-center justify-center select-none ${className}`}
    >
      <img
        src={src}
        alt="Remises Bruno Logo"
        className="w-full h-full object-contain"
        draggable={false}
      />
    </div>
  );
}
