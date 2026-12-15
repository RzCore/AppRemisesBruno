'use client';

import { useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Route,
  Smartphone,
  User,
  X,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { coordinadorDashboardService } from '@/lib/api';
import { CotizacionLargaDistancia } from '@/types';

interface Props {
  open: boolean;
  onClose: () => void;
  cotizaciones: CotizacionLargaDistancia[];
  onRespondida: (cotizacionId: string) => void;
  onCancelada: (cotizacionId: string) => void;
}

function parseParadas(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((p: any) => (typeof p === 'string' ? p : p?.direccion || ''))
        .filter((s: string) => s.trim().length > 0);
    }
  } catch {
    // fallback plain text
  }
  return raw
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function CoordinadorLargaDistanciaModal({
  open,
  onClose,
  cotizaciones,
  onRespondida,
  onCancelada,
}: Props) {
  const [preciosById, setPreciosById] = useState<Record<string, string>>({});
  const [notasById, setNotasById] = useState<Record<string, string>>({});
  const [mandadoPagoById, setMandadoPagoById] = useState<
    Record<string, 'TRANSFERENCIA_CHOFER' | 'RETIRAR_EFECTIVO'>
  >({});
  const [motivosCancelById, setMotivosCancelById] = useState<Record<string, string>>({});
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  if (!open) return null;

  const handleGuardar = async (c: CotizacionLargaDistancia) => {
    const rawPrecio = preciosById[c.id] ?? '';
    const precioNum = Number(String(rawPrecio).replace(',', '.'));
    if (!Number.isFinite(precioNum) || precioNum <= 0) {
      toast.error('Ingresá un precio válido mayor a $0');
      return;
    }

    const requiereAcuerdoMandado =
      c.tipoServicio === 'MANDADO' && c.mandadoPagoCompra !== 'PAGO_EN_COMERCIO';
    const acuerdoSeleccionado = mandadoPagoById[c.id];
    if (requiereAcuerdoMandado && !acuerdoSeleccionado) {
      toast.error('Seleccioná si el cliente transfiere al chofer o si se pasa a buscar el efectivo');
      return;
    }

    setSubmittingId(c.id);
    try {
      const notas = (notasById[c.id] || '').trim();
      const res = await coordinadorDashboardService.responderCotizacionLargaDistancia(c.id, {
        precio: precioNum,
        notasCoordinador: notas || undefined,
        ...(requiereAcuerdoMandado && acuerdoSeleccionado
          ? { mandadoPagoCompra: acuerdoSeleccionado }
          : {}),
      });

      if (res.success) {
        toast.success(
          `✅ Cotización enviada a ${c.clienteNombre} ($${precioNum.toLocaleString('es-AR')}) por ${
            c.canal === 'WHATSAPP' ? 'WhatsApp' : 'App'
          }`,
          { duration: 5000 }
        );
        setPreciosById((prev) => {
          const next = { ...prev };
          delete next[c.id];
          return next;
        });
        setNotasById((prev) => {
          const next = { ...prev };
          delete next[c.id];
          return next;
        });
        setMandadoPagoById((prev) => {
          const next = { ...prev };
          delete next[c.id];
          return next;
        });
        onRespondida(c.id);
      } else {
        toast.error(res.message || 'No se pudo guardar y notificar la cotización');
      }
    } catch {
      toast.error('Error de conexión al guardar la cotización');
    } finally {
      setSubmittingId(null);
    }
  };

  const handleCancelar = async (c: CotizacionLargaDistancia) => {
    setSubmittingId(c.id);
    try {
      const motivo = (motivosCancelById[c.id] || '').trim();
      const res = await coordinadorDashboardService.cancelarCotizacionLargaDistancia(c.id, {
        motivo: motivo || undefined,
      });
      if (res.success) {
        toast.success(`Cotización de ${c.clienteNombre} cancelada`);
        setConfirmCancelId(null);
        onCancelada(c.id);
      } else {
        toast.error(res.message || 'No se pudo cancelar la cotización');
      }
    } catch {
      toast.error('Error de conexión al cancelar la cotización');
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white w-full max-w-3xl rounded-3xl shadow-2xl border border-indigo-200 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-indigo-900 via-indigo-800 to-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
              <Route className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-black text-base sm:text-lg">
                  Cotizaciones Pendientes (Larga Distancia / Envíos / Mandados)
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-xs font-black">
                  {cotizaciones.length}
                </span>
              </div>
              <p className="text-xs text-indigo-200">
                Ingresá el importe exacto y presioná Guardar para notificar al cliente al instante.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-indigo-200 hover:text-white hover:bg-white/10 transition-colors"
            title="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 bg-slate-50/70">
          {cotizaciones.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <p className="font-bold text-slate-800 text-sm">
                No hay consultas pendientes de cotizar
              </p>
              <p className="text-xs text-slate-500">
                Cuando un cliente solicite un envío, un mandado o un viaje de 20 km o más aparecerá aquí automáticamente.
              </p>
            </div>
          ) : (
            cotizaciones.map((c) => {
              const paradasList = parseParadas(c.paradas);
              const isBusy = submittingId === c.id;
              const isConfirmingCancel = confirmCancelId === c.id;
              const telLimpio = c.clienteTelefono ? String(c.clienteTelefono).replace(/\D/g, '') : '';

              return (
                <div
                  key={c.id}
                  className="bg-white rounded-2xl border-2 border-indigo-200 shadow-sm p-4 sm:p-5 space-y-4"
                >
                  {/* Fila superior: Canal, Cliente, Distancia */}
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
                            c.canal === 'WHATSAPP'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              : 'bg-blue-50 text-blue-800 border-blue-300'
                          }`}
                        >
                          {c.canal === 'WHATSAPP' ? (
                            <>
                              <MessageCircle className="w-3 h-3" />
                              💬 WhatsApp
                            </>
                          ) : (
                            <>
                              <Smartphone className="w-3 h-3" />
                              📱 App
                            </>
                          )}
                        </span>

                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-black">
                          🛣️ ~{Number(c.distanciaKm || 0).toFixed(1)} km
                          {c.tiempoEstimado ? ` • ~${c.tiempoEstimado} min` : ''}
                        </span>

                        {c.tipoServicio === 'ENVIO' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-900 border border-orange-300 text-[11px] font-black">
                            📦 ENVÍO DE PAQUETE
                          </span>
                        )}
                        {c.tipoServicio === 'MANDADO' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-fuchsia-100 text-fuchsia-900 border border-fuchsia-300 text-[11px] font-black">
                            🛍️ MANDADO / COMPRA
                          </span>
                        )}

                        {c.esReserva && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-900 border border-purple-300 text-[11px] font-bold">
                            <Calendar className="w-3 h-3" />
                            Reserva{' '}
                            {c.fechaReservaTexto ||
                              (c.fechaInicioReserva
                                ? `${new Date(c.fechaInicioReserva).toLocaleDateString('es-AR')} ${c.horaInicioReserva || ''}`
                                : c.horaInicioReserva || '')}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm pt-1">
                        <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                          <User className="w-4 h-4 text-indigo-600" />
                          {c.clienteNombre || 'Pasajero'}
                        </span>
                        {c.clienteTelefono && (
                          <a
                            href={`tel:${telLimpio}`}
                            className="text-xs font-bold text-indigo-700 hover:underline flex items-center gap-1"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            {c.clienteTelefono}
                          </a>
                        )}
                        <span className="text-[11px] text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(c.createdAt).toLocaleTimeString('es-AR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          hs
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Recorrido */}
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-200/80 space-y-2 text-xs">
                    <div className="flex items-start gap-2">
                      <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Origen</span>
                        <span className="font-bold text-slate-900">{c.origen}</span>
                      </div>
                    </div>

                    {paradasList.length > 0 && (
                      <div className="flex items-start gap-2 pl-2 border-l-2 border-amber-300 ml-2">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-amber-700 block">
                            Paradas intermedias ({paradasList.length})
                          </span>
                          <ul className="list-disc list-inside text-slate-700 space-y-0.5">
                            {paradasList.map((p, idx) => (
                              <li key={idx}>{p}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}

                    <div className="flex items-start gap-2">
                      <Navigation className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Destino</span>
                        <span className="font-bold text-slate-900">{c.destino}</span>
                      </div>
                    </div>
                  </div>

                  {/* Detalle de Envío o Mandado */}
                  {c.tipoServicio && c.tipoServicio !== 'VIAJE' && (
                    <div
                      className={`rounded-xl p-3 border text-xs space-y-1.5 ${
                        c.tipoServicio === 'ENVIO'
                          ? 'bg-orange-50/80 border-orange-200 text-orange-950'
                          : 'bg-fuchsia-50/80 border-fuchsia-200 text-fuchsia-950'
                      }`}
                    >
                      <p className="font-black uppercase tracking-wide text-[11px]">
                        {c.tipoServicio === 'ENVIO' ? '📦 Qué hay que enviar:' : '🛍️ Qué hay que comprar / retirar:'}
                      </p>
                      <p className="font-semibold text-sm text-slate-900">
                        {c.detalleEncargo || 'Sin detalle especificado'}
                      </p>
                      {(c.destinatarioNombre || c.destinatarioTelefono) && (
                        <p className="text-slate-700">
                          <strong>Destinatario:</strong>{' '}
                          {[c.destinatarioNombre, c.destinatarioTelefono].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      {typeof c.montoCompraEstimado === 'number' && c.montoCompraEstimado > 0 && (
                        <p className="font-bold text-emerald-800">
                          💵 Importe aprox. de la compra: ${Number(c.montoCompraEstimado).toLocaleString('es-AR')}
                        </p>
                      )}
                      {c.tipoServicio === 'ENVIO' && (
                        <p className="text-[11px] font-semibold text-orange-900 bg-orange-100/80 border border-orange-200 rounded-lg px-2.5 py-1.5">
                          💵 En envíos, el chofer cobra al retirar el paquete en origen (salvo devolución si no hay nadie en destino).
                        </p>
                      )}
                      {c.tipoServicio === 'MANDADO' && (
                        <>
                          <p className="text-[11px] font-semibold text-fuchsia-900 bg-fuchsia-100/80 border border-fuchsia-200 rounded-lg px-2.5 py-1.5">
                            🛍️ Recordatorio: sumar plus de $2.000–$3.000 por compra. Los mandados se asignan manualmente a un chofer.
                          </p>
                          {c.mandadoPagoCompra === 'PAGO_EN_COMERCIO' ? (
                            <p className="text-[11px] font-bold text-emerald-900 bg-emerald-100 border border-emerald-300 rounded-lg px-2.5 py-1.5">
                              ✅ Ya está pago en el negocio — Cotizar solo el viaje (el chofer solo retira).
                            </p>
                          ) : (
                            <div className="space-y-1.5 bg-amber-50 border border-amber-300 rounded-lg p-2.5">
                              <p className="text-[11px] font-black text-amber-950">
                                📞 Hablar con el cliente antes de cotizar y definir cómo paga la compra:
                              </p>
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setMandadoPagoById((prev) => ({ ...prev, [c.id]: 'TRANSFERENCIA_CHOFER' }))
                                  }
                                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                                    mandadoPagoById[c.id] === 'TRANSFERENCIA_CHOFER'
                                      ? 'bg-indigo-600 text-white border-indigo-700'
                                      : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
                                  }`}
                                >
                                  💳 Transfiere al chofer
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setMandadoPagoById((prev) => ({ ...prev, [c.id]: 'RETIRAR_EFECTIVO' }))
                                  }
                                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                                    mandadoPagoById[c.id] === 'RETIRAR_EFECTIVO'
                                      ? 'bg-amber-600 text-white border-amber-700'
                                      : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
                                  }`}
                                >
                                  💵 Pasar a buscar efectivo
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Preferencias y Observaciones */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold border border-slate-200">
                      Pago: {c.metodoPago || 'EFECTIVO'}
                    </span>
                    {(!c.tipoServicio || c.tipoServicio === 'VIAJE') && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold border border-slate-200">
                        Pasajeros: {c.cantidadPasajeros || 1}
                      </span>
                    )}
                    {c.preferenciaSexoChofer && c.preferenciaSexoChofer !== 'INDISTINTO' && (
                      <span className="px-2 py-0.5 rounded-md bg-pink-50 text-pink-800 font-bold border border-pink-200">
                        Chofer: {c.preferenciaSexoChofer}
                      </span>
                    )}
                    {c.conMascota && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 font-bold border border-amber-200">
                        🐾 Con mascota
                      </span>
                    )}
                    {c.conSillaRuedas && (
                      <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 font-bold border border-blue-200">
                        ♿ Silla de ruedas
                      </span>
                    )}
                    {c.conBaul && (
                      <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 font-bold border border-sky-200">
                        🧳 Con baúl
                      </span>
                    )}
                  </div>

                  {c.observaciones && (
                    <p className="text-xs text-slate-700 bg-amber-50/70 border border-amber-200 rounded-xl px-3 py-2">
                      <strong>Observaciones:</strong> {c.observaciones}
                    </p>
                  )}

                  {/* Inputs de Precio y Notas */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="block text-xs font-extrabold text-slate-800 mb-1">
                        Precio ($) *
                      </label>
                      <div className="relative">
                        <DollarSign className="w-4 h-4 text-emerald-600 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="number"
                          min="1"
                          step="100"
                          value={preciosById[c.id] ?? ''}
                          onChange={(e) =>
                            setPreciosById((prev) => ({ ...prev, [c.id]: e.target.value }))
                          }
                          placeholder="Ej: 45000"
                          className="w-full pl-8 pr-3 py-2.5 border-2 border-emerald-300 rounded-xl text-base font-black text-emerald-800 bg-emerald-50/30 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                        />
                      </div>
                      {c.tipoServicio === 'MANDADO' && (
                        <div className="flex gap-1.5 mt-1.5">
                          {[2000, 3000].map((plus) => (
                            <button
                              key={plus}
                              type="button"
                              onClick={() =>
                                setPreciosById((prev) => {
                                  const actual = Number(String(prev[c.id] ?? '0').replace(',', '.')) || 0;
                                  return { ...prev, [c.id]: String(actual + plus) };
                                })
                              }
                              className="flex-1 py-1 px-2 rounded-lg bg-fuchsia-100 hover:bg-fuchsia-200 text-fuchsia-900 text-[11px] font-bold border border-fuchsia-200 transition-colors cursor-pointer"
                            >
                              +${plus.toLocaleString('es-AR')} plus
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Notas para el cliente (opcional)
                      </label>
                      <input
                        type="text"
                        value={notasById[c.id] ?? ''}
                        onChange={(e) =>
                          setNotasById((prev) => ({ ...prev, [c.id]: e.target.value }))
                        }
                        placeholder="Ej: Incluye peajes, ida y vuelta o espera..."
                        className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-xs sm:text-sm bg-white focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  {/* Confirmación opcional de cancelación */}
                  {isConfirmingCancel && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
                      <label className="block text-xs font-bold text-rose-900">
                        Motivo de rechazo / cancelación (opcional):
                      </label>
                      <input
                        type="text"
                        value={motivosCancelById[c.id] ?? ''}
                        onChange={(e) =>
                          setMotivosCancelById((prev) => ({ ...prev, [c.id]: e.target.value }))
                        }
                        placeholder="Ej: Sin móviles disponibles para viaje de ruta en este horario"
                        className="w-full px-3 py-2 border border-rose-200 rounded-lg text-xs bg-white"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmCancelId(null)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                        >
                          Volver
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleCancelar(c)}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
                        >
                          {isBusy ? 'Cancelando...' : 'Confirmar Rechazo'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Botones de acción */}
                  <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    {!isConfirmingCancel && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmCancelId(c.id)}
                        className="px-4 py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                      >
                        <XCircle className="w-4 h-4" />
                        Cancelar / Rechazar
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleGuardar(c)}
                      className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-black shadow-md flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                    >
                      {isBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      Guardar y Notificar al Cliente
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
