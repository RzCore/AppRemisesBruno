'use client';

import React, { useEffect, useState } from 'react';
import { PhoneCall, AlertTriangle, X, MessageCircle } from 'lucide-react';
import LogoBruno from './LogoBruno';
import { TELEFONOS_FIJOS, MENSAJE_TELEFONOS_FALLBACK, WHATSAPP_REMISERIA } from '@/lib/constants/telefonos';
import { buildWhatsAppUrl } from '@/lib/clientePermisos';

export { TELEFONOS_FIJOS, MENSAJE_TELEFONOS_FALLBACK };

export interface SystemErrorEventDetail {
  status?: number;
  message?: string;
  action?: string;
  mode?: 'error' | 'contact';
}

export function triggerEmergencyPhoneFallback(detail?: SystemErrorEventDetail) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('remiseria-system-error', { detail: detail || {} }));
  }
}

export default function EmergencyPhoneFallback() {
  const [isOpen, setIsOpen] = useState(false);
  const [errorDetail, setErrorDetail] = useState<SystemErrorEventDetail | null>(null);

  useEffect(() => {
    const handleSystemError = (event: Event) => {
      const customEvent = event as CustomEvent<SystemErrorEventDetail>;
      setErrorDetail(customEvent.detail || {});
      setIsOpen(true);
    };

    window.addEventListener('remiseria-system-error', handleSystemError);

    if (typeof window !== 'undefined' && window.location.search.includes('probarError=1')) {
      setErrorDetail({ action: 'solicitar tu remís' });
      setIsOpen(true);
    }

    return () => {
      window.removeEventListener('remiseria-system-error', handleSystemError);
    };
  }, []);

  if (!isOpen) return null;

  const isContactMode = errorDetail?.mode === 'contact';

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full overflow-hidden">
        {/* Cabecera cálida y clara */}
        <div
          className={`p-5 text-white relative ${
            isContactMode
              ? 'bg-gradient-to-r from-emerald-600 to-teal-700'
              : 'bg-gradient-to-r from-amber-500 to-orange-600'
          }`}
        >
          <button
            onClick={() => setIsOpen(false)}
            className="absolute top-4 right-4 text-white/80 hover:text-white p-1.5 rounded-full hover:bg-white/10 transition-colors"
            aria-label="Cerrar aviso"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-3">
            <LogoBruno size={48} />
            <div>
              <span className="text-xs font-bold uppercase tracking-wider bg-black/20 px-2.5 py-0.5 rounded-full">
                Atención Directa • Remises Bruno
              </span>
              <h3 className="text-lg font-black mt-1 leading-tight">
                {isContactMode ? 'Teléfonos de la Central' : '¡No te quedes sin viajar!'}
              </h3>
            </div>
          </div>
        </div>

        {/* Cuerpo del mensaje */}
        <div className="p-6 space-y-4">
          {!isContactMode && (
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-2xl p-3.5 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                <p className="font-bold">
                  {errorDetail?.action
                    ? `No pudimos completar "${errorDetail.action}" por la App en este instante.`
                    : 'Ocurrió un inconveniente momentáneo de conexión con el sistema.'}
                </p>
                <p className="mt-1 text-amber-800 dark:text-amber-300">
                  Para que no pierdas tiempo, <strong>comunicate directamente a nuestros teléfonos fijos</strong> y el coordinador tomará tu viaje de inmediato:
                </p>
              </div>
            </div>
          )}

          {/* Botones de llamada directa a los fijos */}
          <div className="space-y-2.5">
            {TELEFONOS_FIJOS.map((fono) => (
              <a
                key={fono.tel}
                href={`tel:${fono.tel}`}
                className="flex items-center justify-between w-full p-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white shadow-lg shadow-emerald-600/20 transition-all group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center">
                    <PhoneCall className="w-5 h-5 text-white" />
                  </div>
                  <div className="text-left">
                    <span className="block text-xs uppercase tracking-wider text-emerald-100 font-semibold">
                      {fono.label} • Tocar para llamar
                    </span>
                    <span className="text-xl font-black tracking-tight">
                      {fono.display}
                    </span>
                  </div>
                </div>
                <span className="bg-white text-emerald-700 text-xs font-extrabold px-3 py-1.5 rounded-xl group-hover:bg-emerald-50 transition-colors">
                  Llamar ahora
                </span>
              </a>
            ))}

            {(() => {
              const waUrl = buildWhatsAppUrl(
                WHATSAPP_REMISERIA,
                isContactMode
                  ? 'Hola Remises Bruno, les escribo desde la app.'
                  : 'Hola Remises Bruno, tuve un inconveniente en la app y necesito pedir un remís.'
              );
              if (!waUrl) return null;
              return (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between w-full p-3.5 rounded-2xl bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/50 border border-teal-200 dark:border-teal-800/60 text-teal-800 dark:text-teal-200 transition-all"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                      <MessageCircle className="w-4 h-4" />
                    </div>
                    <div className="text-left">
                      <span className="block text-xs font-bold">Escribir por WhatsApp</span>
                      <span className="block text-[11px] text-teal-700 dark:text-teal-300">
                        Atención por mensaje con la central
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-extrabold text-teal-700 dark:text-teal-300">Abrir →</span>
                </a>
              );
            })()}
          </div>

          <p className="text-xs text-center text-gray-500 dark:text-slate-400">
            Nuestros operadores anotarán tu pedido al instante para enviarte el móvil más cercano.
          </p>

          <button
            onClick={() => setIsOpen(false)}
            className="w-full py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors"
          >
            {isContactMode ? 'Cerrar' : 'Volver a intentar en la App'}
          </button>
        </div>
      </div>
    </div>
  );
}
