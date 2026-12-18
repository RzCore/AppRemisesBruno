import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';

export const metadata = {
  title: 'Política de Privacidad — Remises Bruno',
  description: 'Política de privacidad y tratamiento de datos personales de Remises Bruno.',
};

export default function PrivacidadPage() {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 py-8 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-black text-slate-900 dark:text-white">
                Política de Privacidad
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Remises Bruno — Última actualización: 2026
              </p>
            </div>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver
          </Link>
        </div>

        <div className="space-y-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <section className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">1. Datos que recopilamos</h2>
            <p>
              Para brindarte el servicio de solicitud y seguimiento de viajes, recopilamos tu nombre, apellido, número de teléfono, correo electrónico (opcional), direcciones de origen/destino y el historial de viajes solicitados.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">2. Uso de la ubicación</h2>
            <p>
              La aplicación puede solicitar acceso a tu ubicación aproximada o precisa únicamente mientras la estás utilizando, con el fin de autocompletar tu punto de partida en el mapa y facilitar la asignación del móvil más cercano. No rastreamos tu ubicación en segundo plano cuando la app está cerrada.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">3. Uso de la información</h2>
            <p>
              Tus datos se utilizan exclusivamente para gestionar tus pedidos de remís, mostrarte el estado del viaje en tiempo real, emitir comprobantes y brindarte soporte desde la central de Remises Bruno. No vendemos ni compartimos tus datos personales con terceros con fines publicitarios.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">4. Seguridad y retención</h2>
            <p>
              Las comunicaciones entre la aplicación y nuestros servidores se realizan mediante conexiones cifradas (HTTPS/TLS). Conservamos tus datos mientras mantengas una cuenta activa o según lo exijan obligaciones legales y contables vigentes.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">5. Eliminación de cuenta y datos</h2>
            <p>
              Podés solicitar la baja permanente de tu cuenta y la eliminación de tus datos personales en cualquier momento desde la aplicación ingresando a <strong>Mi Perfil → Dar de baja mi cuenta</strong>, o comunicándote con nuestra central de atención.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
