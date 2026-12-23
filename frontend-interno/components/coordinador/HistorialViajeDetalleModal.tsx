'use client';

import { Clock, FileText, RotateCcw, X, Zap } from 'lucide-react';

interface HistorialViajeDetalleModalProps {
  open: boolean;
  viaje: any;
  ahoraMs: number;
  formatearDuracionMs: (ms: number) => string;
  onClose: () => void;
  onRepetirViaje: (viaje: any) => void;
}

export default function HistorialViajeDetalleModal({
  open,
  viaje,
  ahoraMs,
  formatearDuracionMs,
  onClose,
  onRepetirViaje,
}: HistorialViajeDetalleModalProps) {
  if (!open || !viaje) return null;

  const raw = viaje.rawViaje || viaje;
  const pedidoStr = raw.createdAt || viaje.createdAt || raw.fecha || viaje.rawFecha;
  const aceptadoStr = raw.aceptadoEn || viaje.aceptadoEn;
  const enCaminoStr = raw.enCaminoEn || viaje.enCaminoEn;
  const enCursoStr = raw.enCursoEn || viaje.enCursoEn;
  const finStr = raw.finalizadoEn || viaje.finalizadoEn || raw.canceladoEn || viaje.canceladoEn;

  const pedidoT = pedidoStr ? new Date(pedidoStr).getTime() : null;
  const aceptadoT = aceptadoStr ? new Date(aceptadoStr).getTime() : null;
  const enCaminoT = enCaminoStr ? new Date(enCaminoStr).getTime() : null;
  const enCursoT = enCursoStr ? new Date(enCursoStr).getTime() : null;
  const finT = finStr ? new Date(finStr).getTime() : null;

  const fmtHora = (t: number | null) =>
    t
      ? new Date(t).toLocaleTimeString('es-AR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      : null;

  const esActivo = ['PENDIENTE', 'ACEPTADO', 'EN_CAMINO', 'EN_CURSO'].includes(viaje.estadoRaw || raw.estado);
  const esCompletado = (viaje.estadoRaw || raw.estado) === 'COMPLETADO';
  const costoEspera = Number(raw.costoEspera ?? viaje.costoEspera ?? 0) || 0;
  const tiempoEsperaSegundos = Number(raw.tiempoEsperaSegundos ?? viaje.tiempoEsperaSegundos ?? 0) || 0;
  const precioTotal = Number(viaje.precio ?? raw.precio ?? 0) || 0;
  const tarifaSinEspera = costoEspera > 0 ? Math.max(0, precioTotal - costoEspera) : precioTotal;
  const esperaMin = Math.floor(tiempoEsperaSegundos / 60);
  const esperaSeg = tiempoEsperaSegundos % 60;
  const esperaTiempoLabel =
    tiempoEsperaSegundos > 0
      ? esperaMin > 0
        ? `${esperaMin} min${esperaSeg > 0 ? ` ${esperaSeg} s` : ''}`
        : `${esperaSeg} s`
      : 'Sin espera';
  const distConPasajero = raw.distanciaKmConPasajero ?? viaje.distanciaKmConPasajero;
  const finEfectivo = finT ?? (esActivo ? ahoraMs : null);
  const duracionTotal = pedidoT && finEfectivo ? formatearDuracionMs(finEfectivo - pedidoT) : null;

  const etapas = [
    {
      titulo: '1. Pedido por el cliente',
      hora: fmtHora(pedidoT),
      duracion: null as string | null,
      activo: Boolean(pedidoT),
    },
    {
      titulo: '2. Aceptado por el chofer',
      hora: fmtHora(aceptadoT),
      duracion:
        pedidoT && aceptadoT
          ? `Demoró ${formatearDuracionMs(aceptadoT - pedidoT)} en aceptar`
          : !aceptadoT && esActivo
            ? `Esperando (${pedidoT ? formatearDuracionMs(ahoraMs - pedidoT) : ''})`
            : null,
      activo: Boolean(aceptadoT),
    },
    {
      titulo: '3. Chofer en camino al origen',
      hora: fmtHora(enCaminoT),
      duracion:
        aceptadoT && enCaminoT ? `${formatearDuracionMs(enCaminoT - aceptadoT)} desde aceptación` : null,
      activo: Boolean(enCaminoT),
    },
    {
      titulo: '4. Iniciado con pasajero (En viaje)',
      hora: fmtHora(enCursoT),
      duracion:
        enCursoT && (enCaminoT || aceptadoT || pedidoT)
          ? `${formatearDuracionMs(enCursoT - (enCaminoT || aceptadoT || pedidoT)!)} hasta abordar`
          : !enCursoT && (enCaminoT || aceptadoT) && esActivo
            ? `Yendo / esperando (${formatearDuracionMs(ahoraMs - (enCaminoT || aceptadoT)!)})`
            : null,
      activo: Boolean(enCursoT),
    },
    {
      titulo: viaje.estadoRaw === 'CANCELADO' ? '5. Anulado / Cancelado' : '5. Finalizado',
      hora: fmtHora(finT),
      duracion:
        finT && enCursoT
          ? `Traslado con pasajero: ${formatearDuracionMs(finT - enCursoT)}`
          : !finT && enCursoT && esActivo
            ? `Viajando (${formatearDuracionMs(ahoraMs - enCursoT)})`
            : null,
      activo: Boolean(finT),
    },
  ];

  let ofertas: any[] = [];
  try {
    const rawOfertas = viaje.rawViaje?.historialOfertas || viaje.historialOfertas;
    if (rawOfertas) {
      const parsed = typeof rawOfertas === 'string' ? JSON.parse(rawOfertas) : rawOfertas;
      if (Array.isArray(parsed)) ofertas = parsed;
    }
  } catch {}

  let chatMsgs: any[] = [];
  try {
    const rawChat = viaje.rawViaje?.mensajesChat || viaje.mensajesChat;
    if (rawChat) {
      chatMsgs = typeof rawChat === 'string' ? JSON.parse(rawChat) : rawChat;
    }
  } catch {}

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl border border-gray-100 overflow-hidden my-8 animate-in fade-in zoom-in-95 duration-200">
        <div className="bg-gradient-to-r from-blue-600 to-indigo-700 p-5 text-white flex justify-between items-center">
          <div>
            <h3 className="text-lg font-bold flex items-center space-x-2">
              <FileText className="h-5 w-5" />
              <span>Auditoría de Viaje #{viaje.id.slice(-6)}</span>
            </h3>
            <p className="text-xs text-blue-100 mt-0.5">
              {viaje.fecha} a las {viaje.hora}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full hover:bg-white/20 text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
              <span className="text-gray-500 uppercase font-bold text-[10px] block mb-1">Cliente / Pasajero</span>
              <p className="font-bold text-gray-900 text-sm">{viaje.cliente}</p>
              <p className="text-gray-600 font-mono mt-0.5">{viaje.telefono}</p>
            </div>
            <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
              <span className="text-gray-500 uppercase font-bold text-[10px] block mb-1">Móvil Interviniente</span>
              <p className="font-bold text-gray-900 text-sm">{viaje.chofer}</p>
              <p className="text-gray-600 mt-0.5">{viaje.vehiculo}</p>
            </div>
          </div>

          <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-200 space-y-2">
            <div>
              <span className="text-gray-500 font-bold uppercase text-[10px] block">Origen de recogida</span>
              <p className="text-gray-900 font-medium text-xs mt-0.5">{viaje.origen}</p>
            </div>
            <div className="pt-2 border-t border-gray-200">
              <span className="text-gray-500 font-bold uppercase text-[10px] block">Destino</span>
              <p className="text-gray-900 font-medium text-xs mt-0.5">{viaje.destino}</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5 bg-emerald-50 rounded-xl border border-emerald-200">
              <span className="text-[10px] uppercase font-bold text-emerald-800 block">Tarifa</span>
              <span className="text-base font-black text-emerald-700">
                ${Number(viaje.precio || 0).toLocaleString()}
              </span>
            </div>
            <div className="p-2.5 bg-blue-50 rounded-xl border border-blue-200">
              <span className="text-[10px] uppercase font-bold text-blue-800 block">Medio de Pago</span>
              <span className="text-xs font-bold text-blue-900 block mt-1">{viaje.metodoPago || 'EFECTIVO'}</span>
            </div>
            <div className="p-2.5 bg-purple-50 rounded-xl border border-purple-200">
              <span className="text-[10px] uppercase font-bold text-purple-800 block">Estado</span>
              <span className="text-xs font-bold text-purple-900 block mt-1">{viaje.estado}</span>
            </div>
          </div>

          {(esCompletado || costoEspera > 0 || tiempoEsperaSegundos > 0) && (
            <div
              className={`p-3 rounded-xl border grid grid-cols-3 gap-2 text-center ${
                costoEspera > 0
                  ? 'bg-amber-50 border-amber-200'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-600 block">Tarifa Viaje</span>
                <span className="text-xs font-bold text-slate-900 block mt-0.5">
                  ${tarifaSinEspera.toLocaleString('es-AR')}
                </span>
                {distConPasajero !== undefined && distConPasajero !== null && Number(distConPasajero) > 0 && (
                  <span className="text-[10px] text-slate-500 block">
                    ({Number(distConPasajero).toFixed(2)} km)
                  </span>
                )}
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-600 block">Tiempo Espera</span>
                <span className="text-xs font-bold text-slate-900 block mt-0.5">{esperaTiempoLabel}</span>
              </div>
              <div>
                <span
                  className={`text-[10px] uppercase font-bold block ${
                    costoEspera > 0 ? 'text-amber-800' : 'text-slate-600'
                  }`}
                >
                  Espera Cobrada
                </span>
                <span
                  className={`text-sm font-black block mt-0.5 ${
                    costoEspera > 0 ? 'text-amber-700' : 'text-slate-700'
                  }`}
                >
                  ${costoEspera.toLocaleString('es-AR')}
                </span>
              </div>
            </div>
          )}

          {viaje.motivoCancelacion && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-900 space-y-1">
              <span className="font-bold text-[10px] uppercase block">Detalles de Cancelación:</span>
              <p>
                <strong>Cancelado por:</strong> {viaje.canceladoPor || 'Central'}
              </p>
              <p>
                <strong>Motivo:</strong> {viaje.motivoCancelacion}
              </p>
              {viaje.costoCancelacion > 0 && (
                <p className="font-bold text-rose-700">Cobro de viaje mínimo: ${viaje.costoCancelacion}</p>
              )}
            </div>
          )}

          {/* Línea de Tiempo y Duraciones por Etapa */}
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-700 font-bold uppercase text-[10px] flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-blue-600" />
                Tiempos y Duración del Viaje
              </span>
              {duracionTotal && (
                <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold text-[11px]">
                  {esActivo ? `Transcurrido: ${duracionTotal}` : `Total: ${duracionTotal}`}
                </span>
              )}
            </div>
            <div className="space-y-1.5">
              {etapas.map((et) => (
                <div
                  key={et.titulo}
                  className="flex items-center justify-between gap-2 py-1 border-b border-slate-200/70 last:border-b-0"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        et.activo ? 'bg-emerald-500' : 'bg-slate-300'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className={`font-semibold text-xs ${et.activo ? 'text-slate-900' : 'text-slate-400'}`}>
                        {et.titulo}
                      </p>
                      {et.duracion && <p className="text-[10px] font-medium text-blue-700">{et.duracion}</p>}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-slate-600 shrink-0">
                    {et.hora || '—'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Historial de Ofertas enviadas a Choferes */}
          {ofertas.length > 0 && (
            <div className="p-3.5 bg-amber-50/60 rounded-xl border border-amber-200 space-y-2">
              <span className="text-amber-900 font-bold uppercase text-[10px] flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-amber-600" />
                Ofertas de Despacho a Choferes ({ofertas.length})
              </span>
              <div className="space-y-1.5">
                {ofertas.map((of: any, idx: number) => {
                  const horaOf = of.ofrecidoEn
                    ? new Date(of.ofrecidoEn).toLocaleTimeString('es-AR', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })
                    : '';
                  const horaResp = of.respondidoEn
                    ? new Date(of.respondidoEn).toLocaleTimeString('es-AR', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })
                    : '';
                  const badgeClass =
                    of.resultado === 'ACEPTADO'
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                      : of.resultado === 'RECHAZADO'
                        ? 'bg-rose-100 text-rose-800 border-rose-200'
                        : of.resultado === 'EXPIRADO'
                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                          : 'bg-blue-100 text-blue-800 border-blue-200';
                  const badgeLabel =
                    of.resultado === 'ACEPTADO'
                      ? '✓ Aceptado'
                      : of.resultado === 'RECHAZADO'
                        ? '✕ Lo rechazó'
                        : of.resultado === 'EXPIRADO'
                          ? '⏱ No llegó a aceptar (20s)'
                          : '⏳ Esperando respuesta';

                  return (
                    <div
                      key={`${of.choferId}-${idx}`}
                      className="flex items-center justify-between gap-2 bg-white px-2.5 py-2 rounded-lg border border-amber-200/70"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 text-xs truncate">
                          {of.choferNombre || 'Chofer'}
                          {of.numeroChofer ? ` (#${of.numeroChofer})` : ''}
                        </p>
                        <p className="text-[10px] text-gray-500">
                          Enviado: {horaOf}
                          {horaResp ? ` · Respuesta: ${horaResp}` : ''}
                          {of.motivoOferta ? ` · ${of.motivoOferta}` : ''}
                        </p>
                        {of.motivo && (
                          <p className="text-[10px] text-rose-700 italic mt-0.5">&quot;{of.motivo}&quot;</p>
                        )}
                      </div>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${badgeClass}`}>
                        {badgeLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Registro de Auditoría del Chat entre Cliente y Chofer */}
          {Array.isArray(chatMsgs) && chatMsgs.length > 0 && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <span className="font-bold text-[10px] uppercase text-slate-700">
                  Registro de Chat Previo al Viaje ({chatMsgs.length} mensajes)
                </span>
                <span className="text-[10px] text-slate-500">Respaldo de auditoría</span>
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {chatMsgs.map((m: any, idx: number) => (
                  <div
                    key={m.id || idx}
                    className={`p-2 rounded-lg text-xs border ${
                      m.remitente === 'CHOFER'
                        ? 'bg-blue-50 border-blue-200 text-blue-950'
                        : 'bg-white border-gray-200 text-gray-800'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] text-gray-500 mb-0.5">
                      <span className="font-bold uppercase">
                        {m.remitente === 'CHOFER' ? '🚕 Chofer' : '👤 Pasajero'} ({m.remitenteNombre || m.remitente})
                      </span>
                      {m.timestamp && (
                        <span>
                          {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                    <p className="font-medium">{m.texto}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="p-4 bg-gray-50 border-t flex justify-end space-x-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-100 font-semibold text-xs"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onRepetirViaje(viaje);
            }}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold text-xs flex items-center space-x-1.5 shadow-sm"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Re-solicitar Viaje</span>
          </button>
        </div>
      </div>
    </div>
  );
}
