'use client';

import { useState, useEffect } from 'react';
import HelpGuideButton from '@/components/HelpGuideButton';
import ClienteNotificacionesBell from '@/components/ClienteNotificacionesBell';
import LogoBruno from '@/components/LogoBruno';
import { ThemeModuleProvider } from '@/contexts/ThemeContext';
import { triggerEmergencyPhoneFallback } from '@/components/EmergencyPhoneFallback';
import { PhoneCall, BellRing, X, Car, ClipboardList, User } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import {
  subscribeToPushNotifications,
  isPushNotificationSupported,
  getNotificationPermissionState,
} from '@/lib/pushNotifications';
import toast from 'react-hot-toast';

export default function ClienteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { isAuthenticated, loading: authLoading } = useAuth();
  const [mostrarBannerPush, setMostrarBannerPush] = useState(false);
  const [activandoPush, setActivandoPush] = useState(false);

  // Normalizar rutas reescritas por middleware.ts para que SSR e hidratación coincidan
  const rutaNormalizada = (() => {
    if (!pathname) return '';
    if (pathname === '/' || pathname === '/app') return '/cliente/app';
    if (pathname === '/login' || pathname === '/registro' || pathname === '/register') return '/cliente/login';
    if (['/viajes', '/reserva', '/perfil', '/terminos'].includes(pathname)) return `/cliente${pathname}`;
    return pathname;
  })();

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      setMostrarBannerPush(false);
      return;
    }
    if (!isPushNotificationSupported()) return;

    const perm = getNotificationPermissionState();
    if (perm === 'granted') {
      // Si ya tiene permiso concedido, sincronizamos la suscripción en segundo plano
      subscribeToPushNotifications().catch(() => {});
    } else if (perm === 'default') {
      // El permiso se pide en contexto: recién cuando el pasajero ya pidió un viaje
      // (antes no se entiende para qué sirve y la mayoría lo rechaza).
      const ofrecerAviso = () => {
        if (sessionStorage.getItem('push_banner_cliente_descartado')) return;
        if (getNotificationPermissionState() !== 'default') return;
        setMostrarBannerPush(true);
      };
      if (localStorage.getItem('cliente_ya_pidio_viaje')) ofrecerAviso();
      window.addEventListener('cliente:viaje-pedido', ofrecerAviso);
      return () => window.removeEventListener('cliente:viaje-pedido', ofrecerAviso);
    }
  }, [authLoading, isAuthenticated]);

  const handleActivarNotificaciones = async () => {
    setActivandoPush(true);
    try {
      const res = await subscribeToPushNotifications();
      if (res.success) {
        setMostrarBannerPush(false);
        toast.success('¡Listo! Tu teléfono te avisará cuando el chofer llegue a tu puerta.', {
          icon: '🔔',
          duration: 4500,
        });
      } else {
        toast.error(res.message || 'No se pudieron activar las notificaciones');
      }
    } catch {
      toast.error('Error al solicitar permiso de notificaciones');
    } finally {
      setActivandoPush(false);
    }
  };

  const handleDescartarBanner = () => {
    setMostrarBannerPush(false);
    sessionStorage.setItem('push_banner_cliente_descartado', 'true');
  };

  const isPedirActive = rutaNormalizada === '/cliente/app' || rutaNormalizada === '/cliente/reserva';
  const isViajesActive = rutaNormalizada === '/cliente/viajes';
  const isPerfilActive = rutaNormalizada === '/cliente/perfil';

  // Login y Términos (se abren también sin sesión): renderizar limpio sin header ni nav de app
  if (rutaNormalizada === '/cliente/login' || rutaNormalizada === '/cliente/terminos') {
    return <ThemeModuleProvider>{children}</ThemeModuleProvider>;
  }

  return (
    <ThemeModuleProvider>
      <div className="cliente-module h-app-shell overflow-hidden bg-[#F5F6F5] dark:bg-[#0B1117] text-zinc-900 dark:text-zinc-100 flex flex-col transition-colors duration-200">
        <header className="bg-white/95 dark:bg-[#131B24]/95 backdrop-blur-md px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] shrink-0 z-30 flex justify-between items-center border-b border-zinc-200/80 dark:border-zinc-800 transition-colors">
          <div className="flex items-center gap-2.5">
            <LogoBruno size={32} />
            <h1 className="text-[17px] font-bold text-zinc-950 dark:text-white tracking-tight">
              Remises Bruno
            </h1>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => triggerEmergencyPhoneFallback({ mode: 'contact' })}
              className="flex items-center gap-1.5 h-9 px-3 rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-[13px] font-semibold transition-colors"
              title="Teléfonos de la central"
              aria-label="Llamar a la central"
            >
              <PhoneCall className="w-3.5 h-3.5 text-primary-600 dark:text-primary-400" />
              <span>Central</span>
            </button>
            {/* Campanita de notificaciones y cotizaciones */}
            <ClienteNotificacionesBell />
            {/* Botón de Ayuda */}
            <HelpGuideButton />
          </div>
        </header>

        {/* Banner discreto para activar alertas cuando el chofer llega a la puerta */}
        {mostrarBannerPush && (
          <div className="bg-primary-700 text-white px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs shadow-sm animate-fade-in">
            <div className="flex items-center gap-2.5 min-w-0">
              <BellRing className="w-4 h-4 shrink-0" />
              <p className="text-sm font-medium leading-snug">
                ¿Te avisamos cuando el remís esté en tu puerta?
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleActivarNotificaciones}
                disabled={activandoPush}
                className="px-3 py-1.5 bg-white text-primary-700 hover:bg-primary-50 rounded-lg font-bold text-sm transition-all shadow-xs cursor-pointer active:scale-95 disabled:opacity-50"
              >
                {activandoPush ? 'Activando…' : 'Sí, avisame'}
              </button>
              <button
                type="button"
                onClick={handleDescartarBanner}
                className="p-1.5 hover:bg-white/20 rounded-md transition-colors cursor-pointer text-white/80 hover:text-white"
                title="Ahora no"
                aria-label="Ahora no"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col">
          {children}
        </main>

        <nav
          className="bg-white/95 dark:bg-[#131B24]/95 backdrop-blur-md border-t border-zinc-200/80 dark:border-zinc-800 shrink-0 z-20 transition-colors"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="flex justify-around items-center h-16 max-w-md mx-auto">
            {[
              { href: '/cliente/app', label: 'Pedir', icon: Car, active: isPedirActive },
              { href: '/cliente/viajes', label: 'Mis viajes', icon: ClipboardList, active: isViajesActive },
              { href: '/cliente/perfil', label: 'Perfil', icon: User, active: isPerfilActive },
            ].map(({ href, label, icon: Icon, active }) => (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center w-full h-full gap-1 transition-colors ${
                  active
                    ? 'text-primary-600 dark:text-primary-400 font-semibold'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 font-medium'
                }`}
              >
                {active && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-primary-600 dark:bg-primary-400" />}
                <Icon className="h-5 w-5" strokeWidth={active ? 2.3 : 1.8} />
                <span className="text-[12px] leading-none">{label}</span>
              </Link>
            ))}
          </div>
        </nav>
      </div>
    </ThemeModuleProvider>
  );
}
