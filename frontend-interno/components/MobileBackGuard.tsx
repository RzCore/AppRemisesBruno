'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import toast from 'react-hot-toast';

interface MobileBackGuardProps {
  homeHref: string;
}

/**
 * Evita que el botón físico/gesto "Atrás" en móvil cierre accidentalmente la PWA o app
 * cuando el usuario está en la pantalla principal del módulo.
 * Primer toque en la pantalla principal muestra un aviso; segundo toque dentro de 2.5s sale.
 */
export default function MobileBackGuard({ homeHref }: MobileBackGuardProps) {
  const pathname = usePathname();
  const lastBackPressRef = useRef<number>(0);
  const guardActiveRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isMobileOrStandalone =
      window.matchMedia('(max-width: 1023px)').matches ||
      window.matchMedia('(display-mode: standalone)').matches;

    if (!isMobileOrStandalone) return;
    if (pathname !== homeHref) {
      guardActiveRef.current = false;
      return;
    }

    // Asegurar un estado centinela en el historial cuando estamos en la ruta raíz del módulo
    if (!window.history.state?.__mobileBackGuard) {
      window.history.pushState(
        { ...(window.history.state || {}), __mobileBackGuard: true },
        '',
        window.location.href
      );
    }
    guardActiveRef.current = true;

    const handlePopState = () => {
      // Si hay un sheet/drawer abierto manejando su propio popstate, no interferir
      if (window.history.state?.__duenioSheet) return;
      if (window.location.pathname !== homeHref) return;

      const now = Date.now();
      if (now - lastBackPressRef.current < 2500) {
        // Segundo toque rápido: permitir salir de la app
        guardActiveRef.current = false;
        return;
      }

      lastBackPressRef.current = now;
      toast('Tocá atrás de nuevo para salir', {
        id: 'mobile-back-exit',
        duration: 2000,
      });

      window.history.pushState(
        { ...(window.history.state || {}), __mobileBackGuard: true },
        '',
        window.location.href
      );
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [pathname, homeHref]);

  return null;
}
