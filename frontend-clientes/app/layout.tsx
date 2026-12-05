import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import 'leaflet/dist/leaflet.css'
import '../styles/leaflet.css'
import { AuthProvider } from '@/contexts/AuthContext'
import { Toaster } from 'react-hot-toast'
import EmergencyPhoneFallback from '@/components/EmergencyPhoneFallback'
import ServiceWorkerRegister from '@/components/ServiceWorkerRegister'

const inter = Inter({ subsets: ['latin'] })

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Se permite hacer zoom con los dedos (accesibilidad). El zoom automático de iOS
  // al tocar un campo se evita en globals.css con letra de 16px en los inputs.
  themeColor: '#059669',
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
  icons: {
    icon: '/LogoBruno.jpg',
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
      <body className={inter.className}>
        <AuthProvider>
          <ServiceWorkerRegister />
          {children}
          <EmergencyPhoneFallback />
          <Toaster
            position="top-right"
            toastOptions={{
              duration: 4000,
              style: {
                background: '#363636',
                color: '#fff',
              },
            }}
          />
        </AuthProvider>
      </body>
    </html>
  )
}
