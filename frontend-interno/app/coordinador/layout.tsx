'use client';

import CoordinadorSosOverlay from '@/components/coordinador/CoordinadorSosOverlay';
import ProtectedRoute from '@/components/ProtectedRoute';
import MobileBackGuard from '@/components/MobileBackGuard';

// Mismos roles que habilita el backend en /coordinator-dashboard
const COORDINADOR_ROLES = ['COORDINADOR', 'DUENIO', 'ADMIN'];

export default function CoordinadorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ProtectedRoute allowedRoles={COORDINADOR_ROLES}>
      {children}
      <CoordinadorSosOverlay />
      <MobileBackGuard homeHref="/coordinador/dashboard" />
    </ProtectedRoute>
  );
}
