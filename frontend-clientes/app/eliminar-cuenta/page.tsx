import Link from 'next/link';
import { ArrowLeft, Phone, Trash2, UserX } from 'lucide-react';
import { TELEFONOS_FIJOS, WHATSAPP_REMISERIA } from '@/lib/constants/telefonos';

export const metadata = {
  title: 'Eliminación de Cuenta y Datos — Remises Bruno',
  description:
    'Cómo solicitar la eliminación de tu cuenta y datos personales en Remises Bruno - Clientes.',
};

export default function EliminarCuentaPage() {
  const whatsappUrl = `https://wa.me/${WHATSAPP_REMISERIA}?text=${encodeURIComponent(
    'Hola, quiero solicitar la baja de mi cuenta y eliminación de mis datos en Remises Bruno.'
  )}`;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 py-8 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400 flex items-center justify-center shrink-0">
              <UserX className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-black text-slate-900 dark:text-white">
                Eliminación de cuenta y datos
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Remises Bruno - Clientes (com.brunoremises.cliente)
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

        <div className="space-y-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              1. Cómo eliminar tu cuenta desde la aplicación (inmediato)
            </h2>
            <p>
              Podés dar de baja tu cuenta y eliminar tus datos personales de forma autónoma e inmediata siguiendo estos pasos:
            </p>
            <ol className="list-decimal pl-5 space-y-1">
              <li>Abrí la app <strong>Remises Bruno - Clientes</strong> (o ingresá en <Link href="/login" className="text-emerald-600 dark:text-emerald-400 underline font-medium">clientes.brunoremises.com.ar</Link>) con tu DNI y PIN.</li>
              <li>Entrá a la sección <strong>Mi Perfil</strong>.</li>
              <li>Tocá el botón <strong>Dar de baja mi cuenta</strong>.</li>
              <li>Ingresá tu PIN, confirmá la acción y la baja se ejecutará en el momento.</li>
            </ol>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              2. Cómo solicitar la baja si no podés acceder a la app
            </h2>
            <p>
              Si olvidaste tu PIN o ya desinstalaste la aplicación, podés solicitar la eliminación de tu cuenta comunicándote directamente con la central de <strong>Remises Bruno</strong> e indicando tu número de DNI:
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                Solicitar baja por WhatsApp
              </a>
              {TELEFONOS_FIJOS.map((t) => (
                <a
                  key={t.tel}
                  href={`tel:${t.tel}`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
                >
                  <Phone className="w-3.5 h-3.5" />
                  {t.display}
                </a>
              ))}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Las solicitudes recibidas por la central se procesan en un plazo máximo de 72 horas hábiles previa verificación de identidad.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              3. Qué datos se eliminan y cuáles se conservan
            </h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>Datos eliminados de forma permanente:</strong> nombre, apellido, DNI, número de teléfono, correo electrónico, foto de perfil, direcciones guardadas, credenciales de acceso (PIN y biometría) y reservas pendientes (que se cancelan automáticamente).
              </li>
              <li>
                <strong>Datos conservados:</strong> los registros históricos de viajes ya realizados permanecen en los registros operativos de la remisería por motivos contables, impositivos y de seguridad legal, desvinculados de tu cuenta de acceso.
              </li>
            </ul>
          </section>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span>Remises Bruno — Chivilcoy, Provincia de Buenos Aires</span>
            <Link href="/privacidad" className="text-emerald-600 dark:text-emerald-400 underline font-medium">
              Ver Política de Privacidad
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
