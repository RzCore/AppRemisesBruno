'use client';

import React, { useEffect, useRef } from 'react';
import { AlertTriangle, Car } from 'lucide-react';
import { useChofer } from '@/contexts/ChoferContext';
import { getVozViajesHabilitada, hablarTextoChofer } from '@/lib/choferVoz';
import { reproducirSonidoChofer } from '@/lib/choferSonido';

export default function ChoferIncomingTripModal() {
  const {
    alertaViaje,
    rechazosConsecutivos,
    actionLoading,
    modalConfirmarRechazoOpen,
    setModalConfirmarRechazoOpen,
    aceptarViaje,
    rechazarViaje,
  } = useChofer();

  const ultimoViajeHabladoRef = useRef<string | null>(null);

  useEffect(() => {
    const tripId = alertaViaje?.id || alertaViaje?.viajeId || null;
    if (!tripId) {
      ultimoViajeHabladoRef.current = null;
      return;
    }
    if (ultimoViajeHabladoRef.current === tripId) return;
    ultimoViajeHabladoRef.current = tripId;

    reproducirSonidoChofer();

    if (!getVozViajesHabilitada()) return;

    const partes: string[] = [];
    if (alertaViaje.motivoOferta === 'ENCADENADO' || alertaViaje.esEncadenado) {
      partes.push('Próximo viaje en cola.');
    } else if (alertaViaje.asignadoPorRol === 'DUENIO') {
      partes.push('Viaje asignado por el dueño.');
    } else if (alertaViaje.esAsignacionDirecta) {
      partes.push('Viaje asignado por coordinación.');
    } else {
      partes.push('Nuevo viaje disponible.');
    }

    if (alertaViaje.esAsignacionDirecta && alertaViaje.origen) {
      partes.push(`Desde ${alertaViaje.origen}.`);
      if (alertaViaje.destino) {
        partes.push(`Hacia ${alertaViaje.destino}.`);
      }
    }
    if (alertaViaje.conMascota) partes.push('Con mascota.');
    if (alertaViaje.conSillaRuedas) partes.push('Con silla de ruedas.');
    if (alertaViaje.conBaul) partes.push('Requiere baúl.');

    const timer = setTimeout(() => {
      hablarTextoChofer(partes.join(' '));
    }, 650);

    return () => clearTimeout(timer);
  }, [alertaViaje]);

  if (!alertaViaje && !modalConfirmarRechazoOpen) return null;

  const esEncadenado =
    alertaViaje?.motivoOferta === 'ENCADENADO' || Boolean(alertaViaje?.esEncadenado);
  const esDuenio = alertaViaje?.asignadoPorRol === 'DUENIO';
  // Asignado por la central: se muestran horario y recorrido para que el chofer pueda decidir,
  // y rechazar no suma a la sanción por rechazos seguidos
  const esAsignacionDirecta = Boolean(alertaViaje?.esAsignacionDirecta);

  return (
    <>
      {alertaViaje && (
        <div className="fixed inset-x-0 bottom-16 p-4 z-50 animate-slide-up">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-primary-100 dark:border-slate-800 overflow-hidden max-w-md mx-auto transition-colors">
            <div
              className={`${
                esEncadenado
                  ? 'bg-indigo-600 dark:bg-indigo-900'
                  : esDuenio
                  ? 'bg-amber-600 dark:bg-amber-900'
                  : 'bg-primary-600 dark:bg-slate-800'
              } text-white p-3.5 flex items-center justify-between`}
            >
              <div className="min-w-0">
                <span className="font-bold flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 animate-pulse text-amber-300 shrink-0" />
                  <span className="truncate">
                    {esEncadenado
                      ? '¡PRÓXIMO VIAJE EN COLA!'
                      : esDuenio
                      ? '¡VIAJE ASIGNADO POR EL DUEÑO!'
                      : '¡NUEVO VIAJE DISPONIBLE!'}
                  </span>
                </span>
                <span className="text-[11px] text-amber-200 font-semibold block mt-0.5">
                  {esEncadenado
                    ? `🔗 Cerca de tu destino actual${
                        alertaViaje.distanciaOfertaMetros
                          ? ` (~${alertaViaje.distanciaOfertaMetros}m)`
                          : ''
                      } — Se activa al finalizar`
                    : alertaViaje.motivoOferta === 'CERCANIA'
                    ? `⚡ Prioridad por Cercanía (a ~${alertaViaje.distanciaOfertaMetros || 300}m del pedido)`
                    : esDuenio
                    ? '👑 Asignado por el Dueño'
                    : alertaViaje.motivoOferta === 'ASIGNADO_DIRECTO'
                    ? '🎯 Asignado por Coordinación'
                    : `📋 Turno #${alertaViaje.puestoTabla || 1} en la Tabla`}
                </span>
              </div>
              {alertaViaje.segundosParaAceptar ? (
                <span className="px-2.5 py-1 rounded-xl bg-white/15 font-extrabold text-sm shrink-0">
                  {alertaViaje.segundosParaAceptar}s
                </span>
              ) : null}
            </div>

            <div className="p-4 space-y-3">
              <div className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800/80 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/60">
                <div className="w-10 h-10 rounded-full bg-primary-100 dark:bg-slate-700 text-primary-700 dark:text-primary-300 flex items-center justify-center shrink-0 font-bold">
                  <Car className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  {esAsignacionDirecta ? (
                    <>
                      <p className="text-xs font-bold text-gray-900 dark:text-white">
                        {alertaViaje.esProgramado ? `Programado: ${alertaViaje.fechaTexto} hs` : 'Viaje para ahora'}
                      </p>
                      <p className="text-[11px] text-gray-600 dark:text-slate-300 mt-0.5 leading-snug break-words">
                        📍 {alertaViaje.origen}
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-slate-400 leading-snug break-words">
                        🏁 {alertaViaje.destino}
                      </p>
                      {alertaViaje.detalleEncargo && (
                        <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 mt-1 break-words">
                          {alertaViaje.tipoServicio === 'MANDADO' ? '🛍️ Mandado:' : '📦 Envío:'} {alertaViaje.detalleEncargo}
                        </p>
                      )}
                      {alertaViaje.observaciones && (
                        <p className="text-[11px] italic text-gray-500 dark:text-slate-400 mt-0.5 break-words">
                          “{alertaViaje.observaciones}”
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="text-xs font-bold text-gray-900 dark:text-white">
                        Solicitud lista para despachar
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-0.5 leading-snug">
                        Aceptá el viaje para ver los datos completos del pasajero, origen, destino y tarifa.
                      </p>
                    </>
                  )}
                  {(alertaViaje.tipoServicio === 'ENVIO' ||
                    alertaViaje.tipoServicio === 'MANDADO' ||
                    alertaViaje.conMascota ||
                    alertaViaje.conSillaRuedas ||
                    alertaViaje.conBaul ||
                    (alertaViaje.cantidadPasajeros && alertaViaje.cantidadPasajeros > 1)) && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {alertaViaje.tipoServicio === 'ENVIO' && (
                        <span className="px-1.5 py-0.5 rounded bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 text-[10px] font-bold">
                          📦 Envío de paquete
                        </span>
                      )}
                      {alertaViaje.tipoServicio === 'MANDADO' && (
                        <span className="px-1.5 py-0.5 rounded bg-fuchsia-100 dark:bg-fuchsia-950/60 text-fuchsia-800 dark:text-fuchsia-300 text-[10px] font-bold">
                          🛍️ Mandado / compra
                        </span>
                      )}
                      {alertaViaje.cantidadPasajeros && alertaViaje.cantidadPasajeros > 1 && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 text-[10px] font-bold">
                          👥 {alertaViaje.cantidadPasajeros} pas.
                        </span>
                      )}
                      {alertaViaje.conMascota && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                          🐾 Con mascota
                        </span>
                      )}
                      {alertaViaje.conSillaRuedas && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 text-[10px] font-bold">
                          ♿ Silla de ruedas
                        </span>
                      )}
                      {alertaViaje.conBaul && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 text-[10px] font-bold">
                          🧳 Con baúl
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {rechazosConsecutivos >= 1 && !esAsignacionDirecta && (
                <div className="flex items-start gap-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 p-2.5 rounded-xl text-[11px] text-amber-900 dark:text-amber-200 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Ya rechazaste 1 viaje seguido. Si rechazás este viaje, pasarás al{' '}
                    <strong>último lugar de la lista</strong>.
                  </span>
                </div>
              )}

              <div className="flex gap-3 pt-2 border-t border-gray-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => rechazarViaje(false)}
                  disabled={actionLoading}
                  className="flex-1 py-3 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-200 font-bold rounded-xl active:bg-gray-200 dark:active:bg-slate-700 disabled:opacity-50 text-sm cursor-pointer"
                >
                  RECHAZAR
                </button>
                <button
                  type="button"
                  onClick={aceptarViaje}
                  disabled={actionLoading}
                  className="flex-1 py-3 bg-primary-600 text-white font-bold rounded-xl shadow-lg shadow-primary-500/30 active:bg-primary-700 disabled:opacity-50 text-sm cursor-pointer"
                >
                  {actionLoading
                    ? 'ACEPTANDO...'
                    : esEncadenado
                    ? 'ACEPTAR EN COLA'
                    : 'ACEPTAR VIAJE'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {modalConfirmarRechazoOpen && (
        <div className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-sm w-full p-6 border border-amber-200 dark:border-amber-800 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-extrabold text-base text-gray-900 dark:text-white">
                  Advertencia de Sanción
                </h3>
                <p className="text-xs text-amber-700 dark:text-amber-400 font-semibold">
                  2do rechazo consecutivo
                </p>
              </div>
            </div>
            <p className="text-xs text-gray-600 dark:text-slate-300 leading-relaxed">
              Ya rechazaste un viaje anteriormente. Si rechazás este segundo viaje seguido, se
              aplicará una sanción y serás enviado al{' '}
              <strong>último lugar de la lista de choferes (Tabla)</strong>.
            </p>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setModalConfirmarRechazoOpen(false)}
                className="flex-1 py-2.5 bg-primary-600 hover:bg-primary-700 text-white font-bold rounded-xl text-xs cursor-pointer"
              >
                Volver al viaje
              </button>
              <button
                type="button"
                onClick={() => rechazarViaje(true)}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs cursor-pointer"
              >
                Rechazar e ir último
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
