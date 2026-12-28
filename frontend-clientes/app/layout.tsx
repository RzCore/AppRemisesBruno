import type { Metadata, Viewport } from 'next'
import { Plus_Jakarta_Sans } from 'next/font/google'
import './globals.css'
import 'leaflet/dist/leaflet.css'
import '../styles/leaflet.css'
import { AuthProvider } from '@/contexts/AuthContext'
import { Toaster } from 'react-hot-toast'
import EmergencyPhoneFallback from '@/components/EmergencyPhoneFallback'
import ServiceWorkerRegister from '@/components/ServiceWorkerRegister'

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
})

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Se permite hacer zoom con los dedos (accesibilidad). El zoom automático de iOS
  // al tocar un campo se evita en globals.css con letra de 16px en los inputs.
  themeColor: '#059669',
  // Permite usar el espacio de la barra de gestos del iPhone (se respeta con safe-area en la app)
  viewportFit: 'cover',
}

export const metadata: Metadata = {
  title: 'Remises Bruno - Pedí tu Remís',
  description: 'Solicitá tu remís online y seguí tu viaje en tiempo real',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Remises Bruno',
  },
  other: {
    'mobile-web-app-capable': 'yes',
  },
  icons: {
    icon: '/Logo-Bruno.svg',
    apple: '/apple-touch-icon.png',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="es">
      <body className={plusJakarta.className}>
        <AuthProvider>
          <ServiceWorkerRegister />
          {children}
          <EmergencyPhoneFallback />
          <Toaster
            position="top-center"
            containerStyle={{ top: 'max(12px, env(safe-area-inset-top))' }}
            toastOptions={{
              duration: 4000,
              style: {
                background: '#0f172a',
                color: '#f8fafc',
                borderRadius: '14px',
                padding: '12px 14px',
                fontSize: '14px',
                fontWeight: 500,
                maxWidth: '92vw',
                boxShadow: '0 10px 30px -10px rgba(15, 23, 42, 0.45)',
              },
              success: { iconTheme: { primary: '#10b981', secondary: '#fff' } },
              error: { iconTheme: { primary: '#f43f5e', secondary: '#fff' } },
            }}
          />
        </AuthProvider>
      </body>
    </html>
  )
}
