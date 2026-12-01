'use client';

import CoordinadorSosOverlay from '@/components/coordinador/CoordinadorSosOverlay';

export default function CoordinadorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {children}
      <CoordinadorSosOverlay />
    </>
  );
}
