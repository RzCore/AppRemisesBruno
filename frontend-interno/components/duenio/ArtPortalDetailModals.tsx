'use client';

import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { artEmpresaService } from '@/lib/api';
import { getArtColorClasses } from '@/lib/artColorUtils';
import { DollarSign, FileText, Car, User, RefreshCw, Phone, MapPin, X, Edit, Clock, Camera, Download, Trash2, AlertTriangle } from 'lucide-react';

export default function ArtPortalDetailModals(props: Record<string, any>) {
  const {
    artList,
    portalModalArt,
    setPortalModalArt,
    portalConfigForm,
    setPortalConfigForm,
    savingPortalConfig,
    sincronizandoPortal,
    handleGuardarPortalConfig,
    handleSincronizarPortalAhora,
    viajeDetalleModal,
    setViajeDetalleModal,
    onViajeKmActualizado,
  } = props;

  const [editandoKm, setEditandoKm] = useState(false);
  const [kmInput, setKmInput] = useState('');
  const [recalcularAlGuardarKm, setRecalcularAlGuardarKm] = useState(true);
  const [aplicarATodosIguales, setAplicarATodosIguales] = useState(true);
  const [guardandoKm, setGuardandoKm] = useState(false);

  // Espera manual por el dueño
  const [editandoEspera, setEditandoEspera] = useState(false);
  const [esperaMinInput, setEsperaMinInput] = useState('');
  const [guardandoEspera, setGuardandoEspera] = useState(false);

  // Cancelación en origen (cobrar otro km: mitad, base->origen o manual)
  const [cancelandoEnOrigen, setCancelandoEnOrigen] = useState(false);
  const [modalidadCancelOrigen, setModalidadCancelOrigen] = useState<'MITAD_VIAJE' | 'BASE_A_ORIGEN' | 'MANUAL'>('MITAD_VIAJE');
  const [kmCancelOrigenInput, setKmCancelOrigenInput] = useState('');
  const [motivoCancelOrigen, setMotivoCancelOrigen] = useState('Traslado cancelado al llegar el móvil al origen');
  const [guardandoCancelOrigen, setGuardandoCancelOrigen] = useState(false);

  // Foto del voucher firmado
  const [subiendoVoucher, setSubiendoVoucher] = useState(false);

  useEffect(() => {
    setEditandoKm(false);
    setKmInput(
      viajeDetalleModal?.distanciaKmConPasajero !== undefined &&
        viajeDetalleModal?.distanciaKmConPasajero !== null
        ? String(viajeDetalleModal.distanciaKmConPasajero)
        : ''
    );
    setRecalcularAlGuardarKm(true);
    setAplicarATodosIguales(true);
    setEditandoEspera(false);
    setEsperaMinInput(String(Math.round((Number(viajeDetalleModal?.tiempoEsperaSegundos) || 0) / 60)));
    setCancelandoEnOrigen(false);
    setModalidadCancelOrigen('MITAD_VIAJE');
    const mitad = Math.round(((Number(viajeDetalleModal?.distanciaKmConPasajero) || 0) / 2) * 100) / 100;
    setKmCancelOrigenInput(mitad > 0 ? String(mitad) : '');
    setMotivoCancelOrigen('Traslado cancelado al llegar el móvil al origen');
  }, [viajeDetalleModal?.id, viajeDetalleModal?.distanciaKmConPasajero, viajeDetalleModal?.tiempoEsperaSegundos]);

  const handleGuardarEspera = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!viajeDetalleModal?.id || guardandoEspera) return;
    const minNum = parseFloat(String(esperaMinInput).replace(',', '.'));
    if (!Number.isFinite(minNum) || minNum < 0) {
      toast.error('Ingresá una cantidad de minutos válida (0 o mayor)');
      return;
    }
    setGuardandoEspera(true);
    try {
      const res = await artEmpresaService.actualizarEspera(viajeDetalleModal.id, minNum);
      if (res.success && res.data) {
        toast.success(res.message || 'Espera actualizada');
        setViajeDetalleModal(res.data);
        setEditandoEspera(false);
        if (onViajeKmActualizado) onViajeKmActualizado(res.data, false);
      } else {
        toast.error(res.message || 'No se pudo actualizar la espera');
      }
    } catch {
      toast.error('Error al actualizar la espera');
    } finally {
      setGuardandoEspera(false);
    }
  };

  const handleConfirmarCancelEnOrigen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!viajeDetalleModal?.id || guardandoCancelOrigen) return;
    const kmNum = parseFloat(String(kmCancelOrigenInput).replace(',', '.'));
    if (modalidadCancelOrigen !== 'MITAD_VIAJE' && (!Number.isFinite(kmNum) || kmNum < 0)) {
      toast.error('Ingresá un kilometraje válido');
      return;
    }
    setGuardandoCancelOrigen(true);
    try {
      const res = await artEmpresaService.cancelarEnOrigen(viajeDetalleModal.id, {
        modalidadKm: modalidadCancelOrigen,
        kilometraje: Number.isFinite(kmNum) ? kmNum : undefined,
        motivo: motivoCancelOrigen.trim(),
      });
      if (res.success && res.data) {
        toast.success(res.message || 'Cancelación en origen registrada');
        setViajeDetalleModal(res.data);
        setCancelandoEnOrigen(false);
        if (onViajeKmActualizado) onViajeKmActualizado(res.data, true);
      } else {
        toast.error(res.message || 'No se pudo registrar la cancelación');
      }
    } catch {
      toast.error('Error al registrar cancelación en origen');
    } finally {
      setGuardandoCancelOrigen(false);
    }
  };

  const comprimirImagenVoucher = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Imagen inválida'));
        img.onload = () => {
          const maxDim = 1400;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('Sin contexto canvas'));
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });

  const handleSubirVoucherArchivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !viajeDetalleModal?.id) return;
    setSubiendoVoucher(true);
    try {
      const dataUrl = await comprimirImagenVoucher(file);
      const res = await artEmpresaService.subirVoucher(viajeDetalleModal.id, dataUrl);
      if (res.success && res.data) {
        toast.success(res.message || 'Voucher guardado');
        setViajeDetalleModal(res.data);
        if (onViajeKmActualizado) onViajeKmActualizado(res.data, true);
      } else {
        toast.error(res.message || 'Error al subir voucher');
      }
    } catch {
      toast.error('Error al procesar la imagen del voucher');
    } finally {
      setSubiendoVoucher(false);
    }
  };

  const handleEliminarVoucher = async () => {
    if (!viajeDetalleModal?.id || subiendoVoucher) return;
    setSubiendoVoucher(true);
    try {
      const res = await artEmpresaService.subirVoucher(viajeDetalleModal.id, null);
      if (res.success && res.data) {
        toast.success('Voucher eliminado');
        setViajeDetalleModal(res.data);
        if (onViajeKmActualizado) onViajeKmActualizado(res.data, true);
      } else {
        toast.error(res.message || 'No se pudo eliminar el voucher');
      }
    } catch {
      toast.error('Error al eliminar voucher');
    } finally {
      setSubiendoVoucher(false);
    }
  };

  const handleGuardarKm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!viajeDetalleModal?.id || guardandoKm) return;
    const kmNum = parseFloat(String(kmInput).replace(',', '.'));
    if (!Number.isFinite(kmNum) || kmNum < 0) {
      toast.error('Ingresá un kilometraje válido (0 o mayor)');
      return;
    }
    setGuardandoKm(true);
    try {
      const res = await artEmpresaService.actualizarKilometraje(viajeDetalleModal.id, {
        kilometraje: kmNum,
        recalcularImportes: recalcularAlGuardarKm,
        aplicarATodosIguales,
      });
      if (res.success && res.data) {
        toast.success(res.message || 'Kilometraje actualizado');
        setViajeDetalleModal(res.data);
        setEditandoKm(false);
        if (onViajeKmActualizado) {
          onViajeKmActualizado(res.data, Boolean(res.actualizadosMasivos && res.actualizadosMasivos > 0));
        }
      } else {
        toast.error(res.message || 'No se pudo actualizar el kilometraje');
      }
    } catch {
      toast.error('Error al guardar el kilometraje');
    } finally {
      setGuardandoKm(false);
    }
  };

  return (
    <>
      {/* MODAL: SINCRONIZACIÓN AUTOMÁTICA CON PORTAL FELEVAL */}
      {portalModalArt && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-50 text-indigo-700">
                  <RefreshCw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Sincronización Portal {portalConfigForm.portalExternoTipo === 'SIMAR2' ? 'SIMAR2' : 'Feleval'}
                  </h3>
                  <p className="text-xs text-slate-500">{portalModalArt.nombre} • Automática diaria a las 23:59 hs</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPortalModalArt(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGuardarPortalConfig} className="p-6 space-y-4">
              {portalModalArt.portalExternoUltimoEstado && (
                <div
                  className={`p-3 rounded-xl border text-xs ${
                    portalModalArt.portalExternoUltimoEstado === 'OK'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  <div className="font-bold">
                    {portalModalArt.portalExternoUltimoEstado === 'OK'
                      ? 'Última sincronización exitosa'
                      : portalModalArt.portalExternoUltimoEstado === 'ERROR_CLAVE'
                      ? '⚠️ Clave vencida o incorrecta (alerta enviada por email)'
                      : 'Error de conexión'}
                  </div>
                  {portalModalArt.portalExternoUltimoMensaje && (
                    <p className="text-[11px] mt-0.5">{portalModalArt.portalExternoUltimoMensaje}</p>
                  )}
                  {portalModalArt.portalExternoUltimaSync && (
                    <p className="text-[10px] opacity-75 mt-1">
                      {new Date(portalModalArt.portalExternoUltimaSync).toLocaleString('es-AR')}
                    </p>
                  )}
                </div>
              )}

              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Activar sincronización diaria (23:59 hs)</span>
                  <span className="text-[11px] text-slate-500">Importa los viajes pendientes sin duplicarlos.</span>
                </div>
                <input
                  type="checkbox"
                  checked={portalConfigForm.portalExternoActivo}
                  onChange={(e) =>
                    setPortalConfigForm((prev: any) => ({ ...prev, portalExternoActivo: e.target.checked }))
                  }
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
              </label>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Sistema / Portal externo</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPortalConfigForm((prev: any) => ({
                        ...prev,
                        portalExternoTipo: 'FELEVAL',
                        portalExternoUrl: 'https://app.feleval.com.ar'
                      }))
                    }
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all ${
                      portalConfigForm.portalExternoTipo === 'FELEVAL'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Feleval
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPortalConfigForm((prev: any) => ({
                        ...prev,
                        portalExternoTipo: 'SIMAR2',
                        portalExternoUrl: 'https://simar2.com.ar/nacion/prestadores'
                      }))
                    }
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all ${
                      portalConfigForm.portalExternoTipo === 'SIMAR2'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    SIMAR2 (Central Nación)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {portalConfigForm.portalExternoTipo === 'SIMAR2'
                    ? 'Usuario / CUIT de acceso a SIMAR2'
                    : 'Email de acceso a Feleval'}
                </label>
                <input
                  type={portalConfigForm.portalExternoTipo === 'SIMAR2' ? 'text' : 'email'}
                  required
                  placeholder={
                    portalConfigForm.portalExternoTipo === 'SIMAR2'
                      ? '20369969464'
                      : 'usuario@ejemplo.com'
                  }
                  value={portalConfigForm.portalExternoEmail}
                  onChange={(e) =>
                    setPortalConfigForm((prev: any) => ({ ...prev, portalExternoEmail: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Contraseña del portal
                </label>
                <input
                  type="password"
                  placeholder="Dejar vacío para mantener la contraseña guardada"
                  value={portalConfigForm.portalExternoPassword}
                  onChange={(e) =>
                    setPortalConfigForm((prev: any) => ({ ...prev, portalExternoPassword: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-800"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Se guarda cifrada en el servidor. Si cambia la clave del portal, actualizala acá.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Email de alerta si vence la contraseña
                </label>
                <input
                  type="email"
                  required
                  placeholder="rizzofs@gmail.com"
                  value={portalConfigForm.portalExternoEmailAlerta}
                  onChange={(e) =>
                    setPortalConfigForm((prev: any) => ({ ...prev, portalExternoEmailAlerta: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-800"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={sincronizandoPortal || savingPortalConfig}
                  onClick={handleSincronizarPortalAhora}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${sincronizandoPortal ? 'animate-spin' : ''}`} />
                  {sincronizandoPortal ? 'Sincronizando...' : 'Sincronizar ahora'}
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPortalModalArt(null)}
                    className="px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Cerrar
                  </button>
                  <button
                    type="submit"
                    disabled={savingPortalConfig}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs"
                  >
                    {savingPortalConfig ? 'Guardando...' : 'Guardar Config'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DETALLE COMPLETO DE VIAJE ART (IMPORTES Y DATOS) */}
      {viajeDetalleModal && (() => {
        const v = viajeDetalleModal;
        const artObj = v.artEmpresa || artList.find((a: any) => a.id === v.artEmpresaId);
        const artColors = getArtColorClasses(artObj?.nombre, v.artEmpresaId);
        const peajes = Number(v.montoPeajes || 0);
        const esperaMin = Math.round(Number(v.tiempoEsperaSegundos || 0) / 60);
        const km = Number(v.distanciaKmConPasajero || 0);
        const precioArtBase = Number(v.precioFacturaArt ?? v.precioArt ?? 0);
        const precioChoferBase = Number(v.pagaChofer ?? v.precio ?? 0);
        const totalFacturaArt = precioArtBase + peajes;
        const totalPagaChofer = precioChoferBase + peajes;
        const gananciaNeta =
          v.gananciaNeta !== undefined && v.gananciaNeta !== null
            ? Number(v.gananciaNeta)
            : Math.max(0, totalFacturaArt - totalPagaChofer);
        const obsStr = String(v.observaciones || '');
        const esLocal = obsStr.includes('[LOCAL]');
        const desdeBase = obsStr.includes('DESDE BASE');
        const origenSistema = v.externoId?.startsWith('FELEVAL:')
          ? 'Importado de Feleval'
          : v.externoId?.startsWith('SIMAR2:')
          ? 'Importado de SIMAR2'
          : 'Carga manual';
        const pasajeroNombre =
          v.clienteNombre ||
          `${v.cliente?.nombre || ''} ${v.cliente?.apellido || ''}`.trim() ||
          'Sin nombre';
        const pasajeroTel = v.clienteTelefono || v.cliente?.telefono || '';
        const choferNombre = v.chofer
          ? `${v.chofer.nombre || ''} ${v.chofer.apellido || ''}`.trim() +
            (v.chofer.numeroChofer ? ` (#${v.chofer.numeroChofer})` : '')
          : '';

        return (
          <div
            className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
            onClick={() => setViajeDetalleModal(null)}
          >
            <div
              className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden max-h-[92vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-3 bg-slate-50/70">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border font-bold text-xs ${artColors.badge}`}>
                      <span className={`w-2 h-2 rounded-full ${artColors.dot}`} />
                      ART - {artObj?.nombre || 'Sin asignar'}
                    </span>
                    {v.numeroSiniestro && (
                      <span className={`px-2 py-0.5 rounded-md border text-xs font-mono font-bold ${artColors.siniestro}`}>
                        Sin: {v.numeroSiniestro}
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                      v.estado === 'COMPLETADO' || v.estado === 'FINALIZADO'
                        ? 'bg-emerald-100 text-emerald-800'
                        : v.estado === 'CANCELADO'
                        ? 'bg-rose-100 text-rose-800'
                        : v.estado === 'ACEPTADO' || v.estado === 'EN_CAMINO' || v.estado === 'EN_CURSO'
                        ? 'bg-blue-100 text-blue-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}>
                      {v.estado || 'PENDIENTE'}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                      {origenSistema}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900">
                    Detalle del Viaje ART
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setViajeDetalleModal(null)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 text-xs sm:text-sm">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Fecha</span>
                    <span className="font-bold text-slate-900 mt-0.5 block">
                      {v.fecha ? new Date(v.fecha).toLocaleDateString('es-AR') : '-'}
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Hora Turno</span>
                    <span className="font-bold text-indigo-700 mt-0.5 block">
                      {v.horaTurno || (v.fecha ? new Date(v.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '-')} hs
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Hora Salida</span>
                    <span className="font-bold text-amber-700 mt-0.5 block">
                      {v.horaSalidaChofer ? `${v.horaSalidaChofer} hs` : 'Sin definir'}
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Modalidad / Km</span>
                      {!editandoKm && (
                        <button
                          type="button"
                          onClick={() => setEditandoKm(true)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-primary-600 hover:text-primary-800 hover:underline cursor-pointer"
                          title="Editar kilometraje (zonas rurales, tierra, sin GNC)"
                        >
                          <Edit className="w-3 h-3" /> Editar Km
                        </button>
                      )}
                    </div>
                    {editandoKm ? (
                      <form onSubmit={handleGuardarKm} className="mt-1.5 space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={kmInput}
                            onChange={(e) => setKmInput(e.target.value)}
                            placeholder="Ej: 18.5"
                            className="w-24 px-2 py-1 text-xs font-bold border border-slate-300 rounded-lg bg-white text-slate-900 focus:ring-2 focus:ring-primary-500 focus:outline-none"
                            autoFocus
                          />
                          <span className="text-xs font-semibold text-slate-500">km</span>
                        </div>
                        <label className="flex items-center gap-1.5 text-[10px] text-slate-600 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={recalcularAlGuardarKm}
                            onChange={(e) => setRecalcularAlGuardarKm(e.target.checked)}
                            className="rounded border-slate-300"
                          />
                          <span>Recalcular importes según tarifa</span>
                        </label>
                        <label className="flex items-start gap-1.5 text-[10px] text-slate-600 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={aplicarATodosIguales}
                            onChange={(e) => setAplicarATodosIguales(e.target.checked)}
                            className="rounded border-slate-300 mt-0.5 shrink-0"
                          />
                          <span>Aplicar también a viajes iguales sin cerrar (mismo pasajero, origen y destino)</span>
                        </label>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="submit"
                            disabled={guardandoKm}
                            className="px-2.5 py-1 rounded-lg bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-[11px] font-bold"
                          >
                            {guardandoKm ? 'Guardando...' : 'Guardar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditandoKm(false)}
                            className="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-semibold"
                          >
                            Cancelar
                          </button>
                        </div>
                      </form>
                    ) : (
                      <span className="font-bold text-slate-900 mt-0.5 block">
                        {esLocal ? 'Local (Fijo)' : desdeBase ? 'Por Km (Base)' : 'Por Km'}
                        {km > 0 ? ` • ${km} km` : ''}
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200/80 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                      <DollarSign className="w-4 h-4" /> Importes Cargados
                    </span>
                    {artObj && (
                      <span className="text-[11px] text-emerald-700 font-medium">
                        Tarifa {artObj.nombre}: ${Number(artObj.valorKm || 0).toLocaleString('es-AR')}/km • Local ${Number(artObj.precioTramo || 0).toLocaleString('es-AR')}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="p-3 rounded-xl bg-white border border-emerald-200/70">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Facturar a ART</span>
                      <span className="text-lg font-black text-emerald-700 block mt-0.5">
                        {totalFacturaArt > 0 ? `$${totalFacturaArt.toLocaleString('es-AR')}` : 'A calcular'}
                      </span>
                      {peajes > 0 && (
                        <span className="text-[10px] text-slate-500">Incluye ${peajes.toLocaleString('es-AR')} de peajes</span>
                      )}
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-slate-200/70">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Paga al Chofer</span>
                        {!v.cierreFacturacionArtId && !editandoEspera && (
                          <button
                            type="button"
                            onClick={() => setEditandoEspera(true)}
                            className="inline-flex items-center gap-0.5 text-[10px] font-bold text-primary-600 hover:underline"
                          >
                            <Clock className="w-3 h-3" /> {esperaMin > 0 ? 'Editar espera' : '+ Espera'}
                          </button>
                        )}
                      </div>
                      <span className="text-lg font-black text-slate-900 block mt-0.5">
                        {totalPagaChofer > 0 ? `$${totalPagaChofer.toLocaleString('es-AR')}` : 'A calcular'}
                      </span>
                      {editandoEspera ? (
                        <form onSubmit={handleGuardarEspera} className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={esperaMinInput}
                            onChange={(e) => setEsperaMinInput(e.target.value)}
                            className="w-16 px-2 py-1 text-xs font-bold border border-slate-300 rounded-lg bg-white text-slate-900"
                            autoFocus
                          />
                          <span className="text-[11px] text-slate-500">min</span>
                          <button
                            type="submit"
                            disabled={guardandoEspera}
                            className="px-2 py-1 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-[10px] font-bold disabled:opacity-50"
                          >
                            {guardandoEspera ? '...' : 'OK'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditandoEspera(false)}
                            className="px-1.5 py-1 rounded-lg bg-slate-200 text-slate-700 text-[10px] font-semibold"
                          >
                            ✕
                          </button>
                        </form>
                      ) : esperaMin > 0 ? (
                        <span className="text-[10px] text-slate-500">Espera registrada: {esperaMin} min</span>
                      ) : null}
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-slate-200/70">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Ganancia Agencia</span>
                      <span className="text-lg font-black text-indigo-700 block mt-0.5">
                        {totalFacturaArt > 0 ? `$${gananciaNeta.toLocaleString('es-AR')}` : '-'}
                      </span>
                      {totalFacturaArt === 0 && (
                        <span className="text-[10px] text-amber-700">Se calcula al cargar/finalizar km</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                      <User className="w-3.5 h-3.5" /> Pasajero
                    </span>
                    <p className="font-bold text-slate-900">{pasajeroNombre}</p>
                    {pasajeroTel ? (
                      <a
                        href={`tel:${pasajeroTel}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary-600 hover:underline"
                      >
                        <Phone className="w-3.5 h-3.5" /> {pasajeroTel}
                      </a>
                    ) : (
                      <p className="text-xs text-slate-400">Sin teléfono registrado</p>
                    )}
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                      <Car className="w-3.5 h-3.5" /> Chofer Asignado
                    </span>
                    {choferNombre ? (
                      <>
                        <p className="font-bold text-slate-900">{choferNombre}</p>
                        {v.vehiculo && (
                          <p className="text-xs text-slate-500">
                            {v.vehiculo.patente} • {v.vehiculo.marca} {v.vehiculo.modelo}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-xs font-semibold text-amber-700">Sin chofer asignado todavía</p>
                    )}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-2.5">
                  <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" /> Recorrido
                  </span>
                  <div className="space-y-1.5 text-xs sm:text-sm">
                    <div className="break-words">
                      <span className="font-bold text-emerald-700">Origen: </span>
                      <span className="text-slate-800">{v.origen || 'A confirmar'}</span>
                    </div>
                    <div className="break-words">
                      <span className="font-bold text-indigo-700">Destino: </span>
                      <span className="text-slate-800">{v.destino || 'A confirmar'}</span>
                    </div>
                  </div>
                </div>

                {obsStr && (
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5" /> Observaciones y Datos del Portal
                    </span>
                    <p className="text-xs text-slate-700 whitespace-pre-wrap break-words leading-relaxed">
                      {obsStr}
                    </p>
                  </div>
                )}

                {/* Cancelación en origen con cobro de kilometraje */}
                {!v.cierreFacturacionArtId && v.estado !== 'CANCELADO' && (
                  <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                        ¿El móvil llegó al origen y se canceló el traslado?
                      </span>
                      {!cancelandoEnOrigen && (
                        <button
                          type="button"
                          onClick={() => setCancelandoEnOrigen(true)}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shrink-0"
                        >
                          Cancelar en origen
                        </button>
                      )}
                    </div>

                    {cancelandoEnOrigen && (
                      <form onSubmit={handleConfirmarCancelEnOrigen} className="space-y-2.5 pt-2 border-t border-amber-200/80">
                        <div className="grid grid-cols-3 gap-1.5">
                          {[
                            { id: 'MITAD_VIAJE', label: 'Mitad del viaje' },
                            { id: 'BASE_A_ORIGEN', label: 'Base a origen' },
                            { id: 'MANUAL', label: 'Km manual' },
                          ].map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                const mod = opt.id as 'MITAD_VIAJE' | 'BASE_A_ORIGEN' | 'MANUAL';
                                setModalidadCancelOrigen(mod);
                                if (mod === 'MITAD_VIAJE') {
                                  const mitad = Math.round((km / 2) * 100) / 100;
                                  setKmCancelOrigenInput(mitad > 0 ? String(mitad) : '');
                                } else if (mod === 'BASE_A_ORIGEN') {
                                  setKmCancelOrigenInput('');
                                }
                              }}
                              className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-colors ${
                                modalidadCancelOrigen === opt.id
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-white text-amber-900 border-amber-200 hover:bg-amber-100'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-2">
                          <label className="text-xs font-semibold text-amber-900 shrink-0">Km a cobrar:</label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={kmCancelOrigenInput}
                            onChange={(e) => setKmCancelOrigenInput(e.target.value)}
                            placeholder="Ej: 12.5"
                            className="w-28 px-2.5 py-1.5 text-xs font-bold border border-amber-300 rounded-lg bg-white text-slate-900"
                            required={modalidadCancelOrigen !== 'MITAD_VIAJE'}
                          />
                          <span className="text-xs text-amber-800">km</span>
                        </div>

                        <input
                          type="text"
                          value={motivoCancelOrigen}
                          onChange={(e) => setMotivoCancelOrigen(e.target.value)}
                          placeholder="Motivo de la cancelación en origen..."
                          className="w-full px-2.5 py-1.5 text-xs border border-amber-300 rounded-lg bg-white text-slate-900"
                        />

                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={guardandoCancelOrigen}
                            className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold disabled:opacity-50"
                          >
                            {guardandoCancelOrigen ? 'Guardando...' : 'Confirmar cancelación cobrable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCancelandoEnOrigen(false)}
                            className="px-3 py-1.5 rounded-lg bg-white border border-amber-200 text-amber-900 text-xs font-semibold"
                          >
                            Volver
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* Voucher firmado (disponible cuando el viaje está finalizado o anulado/cancelado) */}
                {(v.estado === 'COMPLETADO' || v.estado === 'CANCELADO') && (
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                          <Camera className="w-4 h-4 text-primary-600" />
                          Voucher Firmado
                        </span>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Se guarda automáticamente como: <strong>fecha - número de siniestro</strong>
                        </p>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold transition-colors">
                          <Camera className="w-3.5 h-3.5" />
                          {subiendoVoucher ? 'Subiendo...' : 'Sacar foto'}
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            onChange={handleSubirVoucherArchivo}
                            disabled={subiendoVoucher}
                            className="hidden"
                          />
                        </label>
                        <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold transition-colors">
                          <FileText className="w-3.5 h-3.5" />
                          {subiendoVoucher ? 'Subiendo...' : v.voucherArtUrl ? 'Subir otra' : 'Subir foto'}
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleSubirVoucherArchivo}
                            disabled={subiendoVoucher}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>

                    {v.voucherArtUrl ? (
                      <div className="flex items-center gap-3 p-2.5 rounded-xl bg-white border border-slate-200">
                        <img
                          src={v.voucherArtUrl}
                          alt={v.voucherArtNombre || 'Voucher ART'}
                          className="w-16 h-16 object-cover rounded-lg border border-slate-200 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {v.voucherArtNombre || 'Voucher cargado'}
                          </p>
                          {v.voucherArtSubidoEn && (
                            <p className="text-[10px] text-slate-400">
                              Subido el {new Date(v.voucherArtSubidoEn).toLocaleDateString('es-AR')}
                            </p>
                          )}
                          <div className="flex items-center gap-2 mt-1.5">
                            <a
                              href={v.voucherArtUrl}
                              download={v.voucherArtNombre || 'voucher-art.jpg'}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-primary-600 hover:underline"
                            >
                              <Download className="w-3 h-3" /> Descargar
                            </a>
                            <button
                              type="button"
                              onClick={handleEliminarVoucher}
                              disabled={subiendoVoucher}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:underline"
                            >
                              <Trash2 className="w-3 h-3" /> Quitar
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 italic">
                        Todavía no se cargó la foto del voucher firmado para este viaje.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setViajeDetalleModal(null)}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
