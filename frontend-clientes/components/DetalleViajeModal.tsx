'use client';

import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { X, Share2, Download, RotateCcw, PackageSearch, Receipt, UserX, HelpCircle, MessageCircle, FileText } from 'lucide-react';
import { ViajeCliente } from '@/types';
import { TELEFONOS_FIJOS, WHATSAPP_REMISERIA } from '@/lib/constants/telefonos';
import { getApiBaseUrl } from '@/lib/api';

const ESTADOS: Record<string, string> = {
  PENDIENTE: 'Buscando chofer',
  ACEPTADO: 'Aceptado',
  EN_CAMINO: 'En camino',
  EN_CURSO: 'En curso',
  COMPLETADO: 'Completado',
  CANCELADO: 'Cancelado',
  IMPAGO: 'Impago',
};

const METODOS: Record<string, string> = {
  EFECTIVO: 'Efectivo',
  TRANSFERENCIA: 'Transferencia',
  CUENTA_CORRIENTE: 'Cuenta corriente',
};

const pesos = (n: unknown) => {
  const v = Number(n);
  return Number.isFinite(v) ? `$${Math.round(v).toLocaleString('es-AR')}` : '-';
};

export const fechaHoraAR = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export const codigoViaje = (id: string) => id.slice(-6).toUpperCase();

/** Lleva al pasajero a la pantalla de pedir con el mismo recorrido cargado. */
export function urlRepetirViaje(v: Pick<ViajeCliente, 'origen' | 'destino'>) {
  const q = new URLSearchParams({ repetirOrigen: v.origen, repetirDestino: v.destino });
  return `/cliente/app?${q.toString()}`;
}

/** Abre WhatsApp con la central y un mensaje armado con los datos del viaje (o llama si no hay WhatsApp). */
export function contactarCentralPorViaje(v: ViajeCliente, asunto: string, extraLineas: string[] = []) {
  const chofer = v.chofer ? `${v.chofer.nombre} ${v.chofer.apellido || ''}`.trim() : null;
  const auto = v.vehiculo || v.chofer?.vehiculo;
  const lineas = [
    `Hola, les escribo por un viaje: ${asunto}.`,
    `Viaje #${codigoViaje(v.id)} del ${fechaHoraAR(v.fecha)}`,
    `De: ${v.origen}`,
    `A: ${v.destino}`,
    chofer ? `Chofer: ${chofer}` : null,
    auto ? `Auto: ${auto.marca} ${auto.modelo} (${auto.patente})` : null,
    ...extraLineas,
  ].filter(Boolean);

  if (WHATSAPP_REMISERIA) {
    window.open(`https://wa.me/${WHATSAPP_REMISERIA}?text=${encodeURIComponent(lineas.join('\n'))}`, '_blank');
  } else {
    window.location.href = `tel:${TELEFONOS_FIJOS[0].tel}`;
  }
}

/** Horas que el pasajero tiene para pedir ayuda por un viaje (olvidos, cobro, chofer). */
export const HORAS_AYUDA_VIAJE = 48;

/** La ayuda está disponible 48 h desde el viaje (excepto viajes cancelados). Después ya no se ofrece. */
export function ayudaViajeVigente(v: Pick<ViajeCliente, 'estado' | 'fecha' | 'canceladoEn'>, ahora = Date.now()) {
  if (v.estado === 'CANCELADO') return false;
  const base = Math.max(new Date(v.fecha).getTime() || 0, v.canceladoEn ? new Date(v.canceladoEn).getTime() || 0 : 0);
  return base > 0 && ahora - base < HORAS_AYUDA_VIAJE * 60 * 60 * 1000;
}

const AYUDA = [
  { asunto: 'me olvidé algo en el auto', titulo: 'Me olvidé algo en el auto', icono: PackageSearch },
  { asunto: 'tengo un problema con el cobro', titulo: 'Problema con el cobro', icono: Receipt },
  { asunto: 'necesito factura', titulo: 'Necesito factura', icono: FileText, soloCompletado: true },
  { asunto: 'quiero reportar un problema con el chofer o el auto', titulo: 'Problema con el chofer o el auto', icono: UserX },
  { asunto: 'tengo otra consulta', titulo: 'Otra consulta', icono: HelpCircle },
] as const;

export default function DetalleViajeModal({
  viaje,
  onClose,
  agenciaAbierta = true,
}: {
  viaje: ViajeCliente;
  onClose: () => void;
  agenciaAbierta?: boolean;
}) {
  const router = useRouter();
  const chofer = viaje.chofer ? `${viaje.chofer.nombre} ${viaje.chofer.apellido || ''}`.trim() : null;
  const auto = viaje.vehiculo || viaje.chofer?.vehiculo;
  const cancelado = viaje.estado === 'CANCELADO';
  const terminado = viaje.estado === 'COMPLETADO' || (viaje.estado as string) === 'IMPAGO';
  const mostrarAyuda = terminado && ayudaViajeVigente(viaje);

  const filas: Array<[string, string]> = [
    ['Viaje', `#${codigoViaje(viaje.id)}`],
    ['Fecha', fechaHoraAR(viaje.fecha)],
    ['Estado', ESTADOS[viaje.estado] || viaje.estado],
    ['Origen', viaje.origen],
    ['Destino', viaje.destino],
  ];
  if (chofer) filas.push(['Chofer', chofer]);
  if (auto) filas.push(['Auto', `${auto.marca} ${auto.modelo} · ${auto.patente}`]);
  if (viaje.metodoPago) filas.push(['Pago', METODOS[viaje.metodoPago] || viaje.metodoPago]);
  if (Number(viaje.costoEspera) > 0) filas.push(['Espera', pesos(viaje.costoEspera)]);
  if (cancelado && viaje.debeAbonarMinimo && Number(viaje.costoCancelacion) > 0) {
    filas.push(['Cargo por cancelación', pesos(viaje.costoCancelacion)]);
  }

  const solicitarFactura = () =>
    contactarCentralPorViaje(viaje, 'necesito factura', [
      `Total: ${pesos(viaje.precio)}`,
      'Por favor, ¿me la podrían emitir y enviar por WhatsApp o mail? (Si necesitan mis datos fiscales o correo, se los paso por acá).',
    ]);

  const textoComprobante = () =>
    [`Remises Bruno – Comprobante de viaje`, ...filas.map(([k, v]) => `${k}: ${v}`), `Total: ${pesos(viaje.precio)}`].join('\n');

  const compartir = async () => {
    const texto = textoComprobante();
    try {
      if (navigator.share) {
        await navigator.share({ title: `Viaje #${codigoViaje(viaje.id)}`, text: texto });
        return;
      }
      await navigator.clipboard.writeText(texto);
      toast.success('Comprobante copiado');
    } catch {
      // El pasajero cerró el menú de compartir
    }
  };

  const descargarPdf = async () => {
    try {
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({ unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const margin = 18;
      let y = 22;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(100, 116, 139);
      doc.text('REMISES BRUNO', margin, y);

      y += 8;
      doc.setFontSize(18);
      doc.setTextColor(15, 23, 42);
      doc.text(`Comprobante de viaje #${codigoViaje(viaje.id)}`, margin, y);

      y += 6;
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y, pageWidth - margin, y);
      y += 9;

      doc.setFontSize(11);
      for (const [k, v] of filas) {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 116, 139);
        doc.text(k, margin, y);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        const lines = doc.splitTextToSize(v, pageWidth - margin * 2 - 48);
        doc.text(lines, pageWidth - margin, y, { align: 'right' });

        y += Math.max(1, lines.length) * 6 + 3;
        doc.setDrawColor(241, 245, 249);
        doc.line(margin, y - 2, pageWidth - margin, y - 2);
      }

      y += 4;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.setTextColor(15, 23, 42);
      doc.text('Total', margin, y);
      doc.text(pesos(viaje.precio), pageWidth - margin, y, { align: 'right' });

      y += 12;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(148, 163, 184);
      doc.text('Comprobante informativo, no válido como factura.', margin, y);

      const fileName = `comprobante-viaje-${codigoViaje(viaje.id)}.pdf`;
      const blob = doc.output('blob');

      // En celular / PWA, <a download> suele no mostrarse en Descargas; Web Share API con File abre el visor/Archivos/WhatsApp nativo
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
        const file = new File([blob], fileName, { type: 'application/pdf' });
        if (navigator.canShare?.({ files: [file] })) {
          try {
            await navigator.share({
              title: `Comprobante Viaje #${codigoViaje(viaje.id)}`,
              files: [file],
            });
            return;
          } catch (shareErr: any) {
            if (shareErr?.name === 'AbortError') return;
          }
        }
      }

      // Fallback universal (Android WebView, PWA y Desktop): descarga HTTP real con Content-Disposition: attachment
      const token = typeof window !== 'undefined' ? localStorage.getItem('cliente_accessToken') : null;
      if (token) {
        const pdfUrl = `${getApiBaseUrl()}/cliente/viajes/${viaje.id}/comprobante.pdf?token=${encodeURIComponent(token)}`;
        window.open(pdfUrl, '_blank');
        toast.success('Descargando comprobante PDF...');
        return;
      }

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
      toast.success('PDF guardado en Descargas');
    } catch (err) {
      console.error('Error generando PDF del viaje:', err);
      toast.error('No se pudo generar el PDF');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-xl border border-gray-100 dark:border-slate-800 max-h-[92vh] overflow-y-auto">
        <div id="comprobante-viaje" className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">Remises Bruno</p>
              <h3 className="text-lg font-black text-gray-900 dark:text-white">Detalle del viaje</h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="no-print p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-slate-800"
              aria-label="Cerrar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <dl className="divide-y divide-gray-100 dark:divide-slate-800 text-sm">
            {filas.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 py-2">
                <dt className="text-gray-500 dark:text-slate-400 shrink-0">{k}</dt>
                <dd className="font-semibold text-gray-900 dark:text-white text-right break-words min-w-0">{v}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 py-3">
              <dt className="font-black text-gray-900 dark:text-white">Total</dt>
              <dd className="font-black text-lg text-gray-900 dark:text-white">{pesos(viaje.precio)}</dd>
            </div>
          </dl>
          <p className="text-xs text-gray-400 dark:text-slate-500">
            Comprobante informativo, no válido como factura.
          </p>
        </div>

        <div className="no-print px-5 pb-5 space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={compartir}
              className="flex flex-col items-center gap-1 py-2.5 rounded-xl bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-200 text-xs font-bold hover:bg-gray-200 dark:hover:bg-slate-700"
            >
              <Share2 className="w-4 h-4" />
              Compartir
            </button>
            <button
              type="button"
              onClick={descargarPdf}
              className="flex flex-col items-center gap-1 py-2.5 rounded-xl bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-200 text-xs font-bold hover:bg-gray-200 dark:hover:bg-slate-700"
            >
              <Download className="w-4 h-4" />
              Guardar PDF
            </button>
            <button
              type="button"
              disabled={!agenciaAbierta}
              onClick={() => {
                if (!agenciaAbierta) return;
                router.push(urlRepetirViaje(viaje));
              }}
              className="flex flex-col items-center gap-1 py-2.5 px-1.5 rounded-xl bg-primary-50 dark:bg-primary-950/50 text-primary-700 dark:text-primary-300 text-xs font-bold hover:bg-primary-100 dark:hover:bg-primary-900/50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span className="text-center leading-tight">Repetir viaje</span>
            </button>
          </div>

          {mostrarAyuda && (
            <div className="space-y-2">
              <p className="text-xs font-black uppercase tracking-wider text-gray-500 dark:text-slate-400 flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5" />
                Ayuda con este viaje
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                {AYUDA.filter((item) => !('soloCompletado' in item && item.soloCompletado) || viaje.estado === 'COMPLETADO').map(
                  ({ asunto, titulo, icono: Icono }) => (
                    <button
                      key={asunto}
                      type="button"
                      onClick={() =>
                        asunto === 'necesito factura' ? solicitarFactura() : contactarCentralPorViaje(viaje, asunto)
                      }
                      className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-left text-sm font-semibold text-gray-800 dark:text-slate-100 hover:bg-gray-50 dark:hover:bg-slate-800"
                    >
                      <Icono className="w-4 h-4 text-primary-600 dark:text-primary-400 shrink-0" />
                      {titulo}
                    </button>
                  )
                )}
              </div>
              <p className="text-xs text-gray-500 dark:text-slate-400 leading-relaxed">
                Te abrimos WhatsApp con la central y los datos del viaje ya cargados. Recordá que la remisería no se hace
                cargo de objetos olvidados, pero vamos a consultar con el chofer. Podés pedir ayuda hasta {HORAS_AYUDA_VIAJE} h
                después del viaje.
              </p>
            </div>
          )}

          {!mostrarAyuda && viaje.estado === 'COMPLETADO' && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={solicitarFactura}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-left text-sm font-semibold text-gray-800 dark:text-slate-100 hover:bg-gray-50 dark:hover:bg-slate-800"
              >
                <FileText className="w-4 h-4 text-primary-600 dark:text-primary-400 shrink-0" />
                Necesito factura
              </button>
              <p className="text-xs text-gray-500 dark:text-slate-400 leading-relaxed">
                Te abrimos WhatsApp con la central y los datos del viaje para que te envíen la factura por WhatsApp o mail.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
