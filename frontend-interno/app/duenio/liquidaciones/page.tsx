'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useDuenioData, DUENIO_CACHE_KEYS } from '@/contexts/DuenioDataContext';
import { coordinadorDashboardService, vehiculoService, choferService } from '@/lib/api';
import { Chofer, LiquidacionPendienteResumen, AlertasPendientesDuenioResponse } from '@/types';
import {
  FileText,
  User,
  Clock,
  Search,
  RefreshCw,
  Car,
  Printer,
  Download,
  CheckSquare,
  Square,
  CheckCircle,
  X,
  Banknote,
  CreditCard,
  UserCheck,
  Edit2,
  Eye,
  AlertTriangle,
  ChevronRight,
  ChevronDown,
  Coins,
  Plus,
  Phone,
  Mail
} from 'lucide-react';
import toast from 'react-hot-toast';

export default function HistorialLiquidacionesPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { getCached, fetchResource, invalidate } = useDuenioData();

  // Pestaña activa: 'choferes' | 'propietarios' | 'cierre'
  const [activeTab, setActiveTab] = useState<'choferes' | 'propietarios' | 'cierre'>('choferes');

  // Datos generales (hidratados desde caché si existen)
  const [liquidaciones, setLiquidaciones] = useState<any[]>(() => {
    const c = getCached<any>(DUENIO_CACHE_KEYS.LIQUIDACIONES_HISTORIAL, 60_000);
    return c?.data?.success && c.data.data ? c.data.data : [];
  });
  const [vehiculos, setVehiculos] = useState<any[]>(() => {
    const c = getCached<any>(DUENIO_CACHE_KEYS.VEHICULOS, 60_000);
    return c?.data?.success && c.data.data ? c.data.data : [];
  });
  const [choferesList, setChoferesList] = useState<Chofer[]>(() => {
    const c = getCached<any>(DUENIO_CACHE_KEYS.CHOFERES, 60_000);
    return c?.data?.success && c.data.data
      ? c.data.data.filter((ch: Chofer) => ch.estado !== 'DADO_DE_BAJA')
      : [];
  });
  const [loading, setLoading] = useState<boolean>(() => {
    const c = getCached<any>(DUENIO_CACHE_KEYS.LIQUIDACIONES_HISTORIAL, 60_000);
    return !c?.data?.success;
  });

  // Estado para pestaña "Realizar Cierre de Caja" (Dueño)
  const [cierreChoferId, setCierreChoferId] = useState<string>('');
  const [cierrePendingData, setCierrePendingData] = useState<LiquidacionPendienteResumen | null>(null);
  const [cierreLoadingPending, setCierreLoadingPending] = useState(false);
  const [cierreCombustible, setCierreCombustible] = useState<string>('');
  const [cierreObservaciones, setCierreObservaciones] = useState<string>('');
  const [cierreMetodoPago, setCierreMetodoPago] = useState<'EFECTIVO' | 'TRANSFERENCIA' | 'AMBOS'>('EFECTIVO');
  const [cierreMontoEfectivo, setCierreMontoEfectivo] = useState<string>('');
  const [cierreMontoTransferencia, setCierreMontoTransferencia] = useState<string>('');
  const [cierreQuienPaga, setCierreQuienPaga] = useState<'PAGADO_DUENIO' | 'PENDIENTE_DUENIO'>('PAGADO_DUENIO');
  const [cierreSubmitting, setCierreSubmitting] = useState(false);

  // Filtros Tab 1: Choferes
  const [searchTerm, setSearchTerm] = useState('');
  const [filterTipo, setFilterTipo] = useState<'all' | 'propietario' | 'comisionista'>('all');
  const [filterRecepcion, setFilterRecepcion] = useState<'all' | 'pendiente' | 'recibido'>('all');
  const [filterPeriodo, setFilterPeriodo] = useState<'todos' | 'hoy' | 'ayer' | '7dias' | 'fecha'>('todos');
  const [filterFechaExacta, setFilterFechaExacta] = useState<string>('');
  const [vistaCierres, setVistaCierres] = useState<'por_chofer' | 'cronologico'>('por_chofer');
  const [expandedChoferIds, setExpandedChoferIds] = useState<Record<string, boolean>>({});
  const [selectedLiqIds, setSelectedLiqIds] = useState<Record<string, boolean>>({});
  const [submittingBatchRecepcion, setSubmittingBatchRecepcion] = useState(false);
  const [generandoPdf, setGenerandoPdf] = useState(false);

  // Modal de Confirmación de Recepción de Dinero / Pago de Saldo a Favor
  const [recepcionModalLiq, setRecepcionModalLiq] = useState<any | null>(null);
  const [detalleViajesModalLiq, setDetalleViajesModalLiq] = useState<any | null>(null);
  const [detalleViajesFiltro, setDetalleViajesFiltro] = useState<'TODOS' | 'TR_AG' | 'CC' | 'OTROS'>('TODOS');
  const [showTransfAgenciaDetalle, setShowTransfAgenciaDetalle] = useState(false);
  const [showCuentaCorrienteDetalle, setShowCuentaCorrienteDetalle] = useState(false);
  const [metodoEntrega, setMetodoEntrega] = useState<'COORDINADOR' | 'CHOFER_MANO' | 'TRANSFERENCIA'>('COORDINADOR');
  const [notasRecepcion, setNotasRecepcion] = useState('');
  const [submittingRecepcion, setSubmittingRecepcion] = useState(false);

  // Alertas pendientes de choferes sin cerrar y comisiones pendientes
  const [alertasPendientes, setAlertasPendientes] = useState<AlertasPendientesDuenioResponse | null>(null);
  const [choferesSinCerrarExpanded, setChoferesSinCerrarExpanded] = useState(false);
  // Modal de detalle de cierres por coordinador
  const [selectedCoordModalKey, setSelectedCoordModalKey] = useState<string | null>(null);
  const [coordModalFiltro, setCoordModalFiltro] = useState<'hoy_y_pendientes' | 'hoy' | 'pendientes' | 'todos'>('hoy_y_pendientes');

  // Filtros Tab 2: Liquidación a Propietarios de Autos
  const [propietariosFlota, setPropietariosFlota] = useState<any[]>([]);
  const [selectedPropietario, setSelectedPropietario] = useState<string>('');
  const [selectedVehiculoIds, setSelectedVehiculoIds] = useState<string[]>([]);
  const [periodoPropietario, setPeriodoPropietario] = useState<'hoy' | 'semana' | 'mes' | 'todos'>('mes');
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [showPropietarioModal, setShowPropietarioModal] = useState(false);
  const [savingPropietario, setSavingPropietario] = useState(false);
  const [propietarioForm, setPropietarioForm] = useState<{
    id?: string;
    nombreActual?: string;
    nombre: string;
    whatsapp: string;
    email: string;
    remiseriaId: string;
    vehiculoIds: string[];
  }>({
    nombre: '',
    whatsapp: '',
    email: '',
    remiseriaId: '',
    vehiculoIds: [],
  });

  const loadData = useCallback(async (force = false) => {
    const cLiq = getCached<any>(DUENIO_CACHE_KEYS.LIQUIDACIONES_HISTORIAL, 60_000);
    const cVeh = getCached<any>(DUENIO_CACHE_KEYS.VEHICULOS, 60_000);
    const cChof = getCached<any>(DUENIO_CACHE_KEYS.CHOFERES, 60_000);
    const hasWarm = Boolean(cLiq?.data?.success);

    if (hasWarm && !force) {
      setLiquidaciones(cLiq!.data.data || []);
      if (cVeh?.data?.success && cVeh.data.data) setVehiculos(cVeh.data.data);
      if (cChof?.data?.success && cChof.data.data) {
        setChoferesList(cChof.data.data.filter((c: Chofer) => c.estado !== 'DADO_DE_BAJA'));
      }
      setLoading(false);
      if (!cLiq!.isStale && cVeh && !cVeh.isStale && cChof && !cChof.isStale) {
        coordinadorDashboardService.getAlertasPendientesDuenio().then((alertasRes) => {
          if (alertasRes.success && alertasRes.data) {
            setAlertasPendientes(alertasRes.data);
          }
        }).catch(() => {});
        vehiculoService.getPropietarios().then((propsRes) => {
          if (propsRes.success && propsRes.data) {
            setPropietariosFlota(propsRes.data);
          }
        }).catch(() => {});
        return;
      }
    }

    try {
      if (!hasWarm && !force) setLoading(true);
      const [liqRes, vehRes, chofRes, alertasRes, propsRes] = await Promise.all([
        fetchResource(
          DUENIO_CACHE_KEYS.LIQUIDACIONES_HISTORIAL,
          () => coordinadorDashboardService.getHistorialDuenio(),
          { staleTimeMs: 60_000, force }
        ),
        fetchResource(
          DUENIO_CACHE_KEYS.VEHICULOS,
          () => vehiculoService.getAll(),
          { staleTimeMs: 60_000, force }
        ),
        fetchResource(
          DUENIO_CACHE_KEYS.CHOFERES,
          () => choferService.getAll(),
          { staleTimeMs: 60_000, force }
        ),
        coordinadorDashboardService.getAlertasPendientesDuenio(),
        vehiculoService.getPropietarios(),
      ]);

      if (liqRes.success && liqRes.data) {
        setLiquidaciones(liqRes.data);
      } else if (!hasWarm) {
        toast.error('Error al cargar historial de liquidaciones');
      }

      if (vehRes.success && vehRes.data) {
        setVehiculos(vehRes.data);
      }

      if (chofRes.success && chofRes.data) {
        setChoferesList(chofRes.data.filter((c) => c.estado !== 'DADO_DE_BAJA'));
      }

      if (alertasRes.success && alertasRes.data) {
        setAlertasPendientes(alertasRes.data);
      }

      if (propsRes?.success && propsRes.data) {
        setPropietariosFlota(propsRes.data);
      }
    } catch (error) {
      console.error('Error loading data:', error);
      if (!hasWarm) toast.error('Error al sincronizar datos');
    } finally {
      setLoading(false);
    }
  }, [getCached, fetchResource]);

  useEffect(() => {
    if (!user) {
      router.push('/login');
      return;
    }
    loadData(false);
  }, [user, router, loadData]);

  // Propietarios únicos de vehículos cargados + propietarios de flota registrados
  const listaPropietarios = useMemo(() => {
    const map = new Map<
      string,
      {
        id?: string;
        nombre: string;
        cantidad: number;
        whatsapp: string;
        email: string;
        remiseriaId: string;
        vehiculoIds: string[];
      }
    >();

    propietariosFlota.forEach((p) => {
      const prop = p.nombre?.trim();
      if (!prop || prop.toLowerCase() === 'chofer') return;
      map.set(prop.toLowerCase(), {
        id: p.id,
        nombre: prop,
        cantidad: 0,
        whatsapp: p.whatsapp || '',
        email: p.email || '',
        remiseriaId: p.remiseriaId || '',
        vehiculoIds: [],
      });
    });

    vehiculos.forEach((v) => {
      const prop = v.propietario?.trim();
      if (prop && prop.toLowerCase() !== 'chofer') {
        const key = prop.toLowerCase();
        const actual = map.get(key);
        if (actual) {
          actual.cantidad += 1;
          actual.vehiculoIds.push(v.id);
          if (!actual.whatsapp && v.propietarioWhatsapp) actual.whatsapp = v.propietarioWhatsapp;
          if (!actual.email && v.propietarioEmail) actual.email = v.propietarioEmail;
          if (!actual.remiseriaId && v.remiseriaId) actual.remiseriaId = v.remiseriaId;
        } else {
          map.set(key, {
            nombre: prop,
            cantidad: 1,
            whatsapp: v.propietarioWhatsapp || '',
            email: v.propietarioEmail || '',
            remiseriaId: v.remiseriaId || '',
            vehiculoIds: [v.id],
          });
        }
      }
    });

    return Array.from(map.values()).sort((a, b) =>
      a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })
    );
  }, [vehiculos, propietariosFlota]);

  const propietarioSeleccionadoObj = useMemo(
    () =>
      listaPropietarios.find(
        (p) => p.nombre.trim().toLowerCase() === selectedPropietario.trim().toLowerCase()
      ) || null,
    [listaPropietarios, selectedPropietario]
  );

  const openNuevoPropietarioModal = () => {
    setPropietarioForm({
      nombre: '',
      whatsapp: '',
      email: '',
      remiseriaId: vehiculos[0]?.remiseriaId || '',
      vehiculoIds: [],
    });
    setShowPropietarioModal(true);
  };

  const openEditarPropietarioModal = () => {
    if (!propietarioSeleccionadoObj) return;
    setPropietarioForm({
      id: propietarioSeleccionadoObj.id,
      nombreActual: propietarioSeleccionadoObj.nombre,
      nombre: propietarioSeleccionadoObj.nombre,
      whatsapp: propietarioSeleccionadoObj.whatsapp || '',
      email: propietarioSeleccionadoObj.email || '',
      remiseriaId: propietarioSeleccionadoObj.remiseriaId || vehiculos[0]?.remiseriaId || '',
      vehiculoIds: propietarioSeleccionadoObj.vehiculoIds || [],
    });
    setShowPropietarioModal(true);
  };

  const handleSavePropietario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!propietarioForm.nombre.trim()) {
      toast.error('Ingresá el nombre del propietario');
      return;
    }
    setSavingPropietario(true);
    const res = await vehiculoService.upsertPropietario({
      id: propietarioForm.id,
      nombreActual: propietarioForm.nombreActual,
      nombre: propietarioForm.nombre.trim(),
      whatsapp: propietarioForm.whatsapp.trim(),
      email: propietarioForm.email.trim(),
      remiseriaId: propietarioForm.remiseriaId || vehiculos[0]?.remiseriaId,
      vehiculoIds: propietarioForm.vehiculoIds,
    });
    setSavingPropietario(false);
    if (!res.success) {
      toast.error(res.message || 'No se pudo guardar el propietario');
      return;
    }
    toast.success('Propietario guardado correctamente');
    setShowPropietarioModal(false);
    setSelectedPropietario(propietarioForm.nombre.trim());
    invalidate(DUENIO_CACHE_KEYS.VEHICULOS);
    loadData(true);
  };

  useEffect(() => {
    if (listaPropietarios.length > 0 && !selectedPropietario) {
      setSelectedPropietario(listaPropietarios[0].nombre);
    }
  }, [listaPropietarios, selectedPropietario]);

  const vehiculosDelPropietario = useMemo(() => {
    if (!selectedPropietario) return [];
    return vehiculos.filter(
      (v) => v.propietario?.trim().toLowerCase() === selectedPropietario.trim().toLowerCase()
    );
  }, [vehiculos, selectedPropietario]);

  useEffect(() => {
    if (vehiculosDelPropietario.length > 0) {
      setSelectedVehiculoIds(vehiculosDelPropietario.map((v) => v.id));
    } else {
      setSelectedVehiculoIds([]);
    }
  }, [vehiculosDelPropietario]);

  const toggleVehiculoSelection = (id: string) => {
    setSelectedVehiculoIds((prev) =>
      prev.includes(id) ? prev.filter((vId) => vId !== id) : [...prev, id]
    );
  };

  const selectAllVehiculos = () => {
    setSelectedVehiculoIds(vehiculosDelPropietario.map((v) => v.id));
  };

  const deselectAllVehiculos = () => {
    setSelectedVehiculoIds([]);
  };

  const toArgDateKey = (input: Date | string) => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(input));
    } catch {
      return '';
    }
  };

  // Filtrado de liquidaciones Tab 1 (Choferes)
  const filteredLiquidaciones = useMemo(() => {
    const hoyKey = toArgDateKey(new Date());
    const ayerDate = new Date();
    ayerDate.setDate(ayerDate.getDate() - 1);
    const ayerKey = toArgDateKey(ayerDate);
    const hace7Date = new Date();
    hace7Date.setDate(hace7Date.getDate() - 6);
    const hace7Key = toArgDateKey(hace7Date);

    return liquidaciones.filter((liq) => {
      const choferNombre = `${liq.chofer?.nombre || ''} ${liq.chofer?.apellido || ''}`.toLowerCase();
      const coordinadorNombre = `${liq.coordinador?.coordinador?.nombre || ''} ${liq.coordinador?.duenio?.nombre || ''} ${liq.coordinador?.email || ''}`.toLowerCase();

      const matchesSearch =
        choferNombre.includes(searchTerm.toLowerCase()) ||
        coordinadorNombre.includes(searchTerm.toLowerCase());

      const matchesTipo =
        filterTipo === 'all' ||
        (filterTipo === 'propietario' && liq.chofer?.esPropietario) ||
        (filterTipo === 'comisionista' && !liq.chofer?.esPropietario);

      const matchesRecepcion =
        filterRecepcion === 'all' ||
        (filterRecepcion === 'recibido' && Boolean(liq.dineroRecibido)) ||
        (filterRecepcion === 'pendiente' && !liq.dineroRecibido);

      let matchesFecha = true;
      if (filterPeriodo !== 'todos') {
        const liqKey = toArgDateKey(liq.fecha);
        if (filterPeriodo === 'hoy') matchesFecha = liqKey === hoyKey;
        else if (filterPeriodo === 'ayer') matchesFecha = liqKey === ayerKey;
        else if (filterPeriodo === '7dias') matchesFecha = liqKey >= hace7Key && liqKey <= hoyKey;
        else if (filterPeriodo === 'fecha' && filterFechaExacta) matchesFecha = liqKey === filterFechaExacta;
      }

      return matchesSearch && matchesTipo && matchesRecepcion && matchesFecha;
    });
  }, [liquidaciones, searchTerm, filterTipo, filterRecepcion, filterPeriodo, filterFechaExacta]);

  // Agrupar cierres por chofer (pendientes primero, luego por fecha descendente)
  const cierresAgrupadosPorChofer = useMemo(() => {
    const mapa = new Map<
      string,
      {
        choferId: string;
        nombreCompleto: string;
        numeroChofer: string | number | null;
        esPropietario: boolean;
        cierres: any[];
        pendientesCount: number;
        totalPendienteCobrar: number;
        totalPendientePagar: number;
        totalRecaudado: number;
        totalComisionAgencia: number;
        ultimaFechaMs: number;
      }
    >();

    for (const liq of filteredLiquidaciones) {
      const chId = liq.choferId || liq.chofer?.id || 'sin-chofer';
      const nombreCompleto =
        `${liq.chofer?.nombre || ''} ${liq.chofer?.apellido || ''}`.trim() || 'Chofer';
      let grupo = mapa.get(chId);
      if (!grupo) {
        grupo = {
          choferId: chId,
          nombreCompleto,
          numeroChofer: liq.chofer?.numeroChofer ?? null,
          esPropietario: Boolean(liq.chofer?.esPropietario),
          cierres: [],
          pendientesCount: 0,
          totalPendienteCobrar: 0,
          totalPendientePagar: 0,
          totalRecaudado: 0,
          totalComisionAgencia: 0,
          ultimaFechaMs: 0,
        };
        mapa.set(chId, grupo);
      }

      grupo.cierres.push(liq);
      grupo.totalRecaudado += Number(liq.totalRecaudado || 0);
      grupo.totalComisionAgencia += Number(liq.comisionAgencia || 0);
      const fMs = new Date(liq.fecha).getTime();
      if (fMs > grupo.ultimaFechaMs) grupo.ultimaFechaMs = fMs;

      if (!liq.dineroRecibido) {
        grupo.pendientesCount += 1;
        if (Number(liq.saldoAFavorChofer || 0) > 0 && liq.quienPagaSaldoAFavor === 'PENDIENTE_DUENIO') {
          grupo.totalPendientePagar += Number(liq.saldoAFavorChofer || 0);
        } else {
          const montoPend = Number(liq.montoARendirChofer || (Number(liq.saldoNeto || 0) > 0 ? liq.saldoNeto : 0));
          grupo.totalPendienteCobrar += montoPend;
        }
      }
    }

    const grupos = Array.from(mapa.values());
    for (const g of grupos) {
      g.cierres.sort((a, b) => {
        const aPend = a.dineroRecibido ? 1 : 0;
        const bPend = b.dineroRecibido ? 1 : 0;
        if (aPend !== bPend) return aPend - bPend;
        return new Date(b.fecha).getTime() - new Date(a.fecha).getTime();
      });
    }

    return grupos.sort((a, b) => {
      if (b.pendientesCount !== a.pendientesCount) return b.pendientesCount - a.pendientesCount;
      return b.ultimaFechaMs - a.ultimaFechaMs;
    });
  }, [filteredLiquidaciones]);

  const handleMarcarSeleccionadosRecibidos = async (ids: string[]) => {
    if (ids.length === 0 || submittingBatchRecepcion) return;
    setSubmittingBatchRecepcion(true);
    try {
      const results = await Promise.all(
        ids.map((id) =>
          coordinadorDashboardService.marcarRecepcionLiquidacion(id, {
            dineroRecibido: true,
            metodoEntregaDuenio: 'COORDINADOR',
          })
        )
      );
      const okIds = new Set<string>();
      results.forEach((r, idx) => {
        if (r.success) okIds.add(ids[idx]);
      });

      if (okIds.size > 0) {
        setLiquidaciones((prev) =>
          prev.map((item) =>
            okIds.has(item.id)
              ? {
                  ...item,
                  dineroRecibido: true,
                  dineroRecibidoEn: new Date().toISOString(),
                  metodoEntregaDuenio: 'COORDINADOR',
                }
              : item
          )
        );
        setSelectedLiqIds((prev) => {
          const next = { ...prev };
          okIds.forEach((id) => delete next[id]);
          return next;
        });
        toast.success(`Se marcaron ${okIds.size} ${okIds.size === 1 ? 'cierre' : 'cierres'} como recibidos`);
      } else {
        toast.error('No se pudieron actualizar los cierres seleccionados');
      }
    } catch {
      toast.error('Error al actualizar los cierres seleccionados');
    } finally {
      setSubmittingBatchRecepcion(false);
    }
  };

  // Totales Tab 1 (Choferes) — sin combustible en pantalla del dueño
  const totalRecaudadoChoferes = filteredLiquidaciones.reduce((sum, l) => sum + (l.totalRecaudado || 0), 0);
  const totalAgenciaChoferes = filteredLiquidaciones.reduce((sum, l) => sum + (l.comisionAgencia || 0), 0);
  const totalSaldoAFavorChoferes = filteredLiquidaciones.reduce((sum, l) => sum + (l.saldoAFavorChofer || 0), 0);
  const totalSaldoAFavorPendienteDuenio = filteredLiquidaciones
    .filter((l) => l.saldoAFavorChofer > 0 && l.quienPagaSaldoAFavor === 'PENDIENTE_DUENIO')
    .reduce((sum, l) => sum + (l.saldoAFavorChofer || 0), 0);
  const getTransferenciasLiq = (liq: any) => {
    const trAgGuardada = Number(liq?.totalTransferenciaAgencia || 0);
    const trPrGuardada = Number(liq?.totalTransferenciaPropia || 0);
    if (trAgGuardada > 0 || trPrGuardada > 0) {
      return { agencia: trAgGuardada, propia: trPrGuardada };
    }
    const viajesLiq = Array.isArray(liq?.viajes) ? liq.viajes : [];
    if (viajesLiq.length > 0) {
      let agencia = 0;
      let propia = 0;
      for (const v of viajesLiq) {
        if (v.metodoPago === 'TRANSFERENCIA') {
          const p = Number(v.precio || 0);
          if (v.destinoTransferencia === 'CUENTA_PROPIA') {
            propia += p;
          } else {
            agencia += p;
          }
        }
      }
      if (agencia > 0 || propia > 0) {
        return { agencia, propia };
      }
    }
    return { agencia: Number(liq?.totalTransferenciaViajes || 0), propia: 0 };
  };

  const getCuentaCorrienteLiq = (liq: any): number => {
    const ccGuardada = Number(liq?.totalCuentaCorrienteViajes || 0);
    if (ccGuardada > 0) return ccGuardada;
    const viajesLiq = Array.isArray(liq?.viajes) ? liq.viajes : [];
    if (viajesLiq.length > 0) {
      let cc = 0;
      for (const v of viajesLiq) {
        if (v.metodoPago === 'CUENTA_CORRIENTE') {
          cc += Number(v.precio || 0);
        }
      }
      return cc;
    }
    return 0;
  };

  const getCoordinadorInfoLiq = (liq: any) => {
    const esDuenio = Boolean(liq.coordinador?.duenio?.nombre && !liq.coordinador?.coordinador?.nombre);
    const nombre =
      liq.coordinador?.coordinador?.nombre ||
      (liq.coordinador?.duenio?.nombre ? `${liq.coordinador.duenio.nombre} (Dueño)` : null) ||
      liq.coordinador?.email ||
      'Sin identificar';
    const key = liq.coordinadorId || nombre;
    return { key, nombre, esDuenio };
  };

  const calcularResumenPorCoordinador = (lista: any[]) => {
    const map = new Map<
      string,
      {
        key: string;
        nombre: string;
        esDuenio: boolean;
        cierres: number;
        cierresPendientes: number;
        cobradoEfectivo: number;
        cobradoTransferencia: number;
        pagadoChoferesEfectivo: number;
        netoEfectivoTotal: number;
        pendienteEntregarEfectivo: number;
        yaEntregadoEfectivo: number;
        pendientePagarDuenioAChoferes: number;
        pagadoDuenioAChoferes: number;
        totalTransfAgencia: number;
        totalCuentaCorriente: number;
      }
    >();

    for (const liq of lista) {
      const { key, nombre, esDuenio } = getCoordinadorInfoLiq(liq);
      if (!map.has(key)) {
        map.set(key, {
          key,
          nombre,
          esDuenio,
          cierres: 0,
          cierresPendientes: 0,
          cobradoEfectivo: 0,
          cobradoTransferencia: 0,
          pagadoChoferesEfectivo: 0,
          netoEfectivoTotal: 0,
          pendienteEntregarEfectivo: 0,
          yaEntregadoEfectivo: 0,
          pendientePagarDuenioAChoferes: 0,
          pagadoDuenioAChoferes: 0,
          totalTransfAgencia: 0,
          totalCuentaCorriente: 0,
        });
      }

      const acc = map.get(key)!;
      acc.cierres += 1;
      if (!liq.dineroRecibido && !esDuenio) {
        acc.cierresPendientes += 1;
      }
      acc.totalTransfAgencia += getTransferenciasLiq(liq).agencia;
      acc.totalCuentaCorriente += getCuentaCorrienteLiq(liq);

      const saldoNeto = Number(liq.saldoNeto || 0);
      const saldoAFavor = Number(liq.saldoAFavorChofer || 0);
      const recibido = Boolean(liq.dineroRecibido);

      let efecCobrado = 0;
      let transfCobrada = 0;
      let efecPagadoAChofer = 0;

      if (saldoNeto > 0) {
        if (liq.metodoPagoChofer === 'TRANSFERENCIA') {
          transfCobrada = Number(liq.montoTransferencia || saldoNeto);
        } else if (liq.metodoPagoChofer === 'AMBOS') {
          efecCobrado = Number(liq.montoEfectivo || 0);
          transfCobrada = Number(liq.montoTransferencia || 0);
        } else {
          // EFECTIVO o cierres históricos sin metodoPagoChofer
          efecCobrado = Number(liq.montoEfectivo || saldoNeto);
        }
      } else if (saldoAFavor > 0 && liq.quienPagaSaldoAFavor === 'COORDINADOR') {
        if (liq.metodoPagoChofer === 'TRANSFERENCIA') {
          efecPagadoAChofer = 0;
        } else if (liq.metodoPagoChofer === 'AMBOS') {
          efecPagadoAChofer = Number(liq.montoEfectivo || 0);
        } else {
          efecPagadoAChofer = Number(liq.montoEfectivo || saldoAFavor);
        }
      } else if (saldoAFavor > 0 && liq.quienPagaSaldoAFavor === 'PENDIENTE_DUENIO') {
        if (recibido) {
          acc.pagadoDuenioAChoferes += saldoAFavor;
        } else {
          acc.pendientePagarDuenioAChoferes += saldoAFavor;
        }
      }

      const netoFila = efecCobrado - efecPagadoAChofer;
      acc.cobradoEfectivo += efecCobrado;
      acc.cobradoTransferencia += transfCobrada;
      acc.pagadoChoferesEfectivo += efecPagadoAChofer;
      acc.netoEfectivoTotal += netoFila;

      if (recibido || esDuenio) {
        acc.yaEntregadoEfectivo += netoFila;
      } else {
        acc.pendienteEntregarEfectivo += netoFila;
      }
    }

    return Array.from(map.values()).sort((a, b) => b.pendienteEntregarEfectivo - a.pendienteEntregarEfectivo);
  };

  const resumenPorCoordinador = useMemo(
    () => calcularResumenPorCoordinador(filteredLiquidaciones),
    [filteredLiquidaciones]
  );

  // Totales de Comisiones Pendientes de Cobrar calculados sobre TODAS las liquidaciones sin filtrar
  // para que los filtros de tabla nunca oculten ni alteren este indicador clave del Dueño.
  const totalComisionesPendientesCobrar = useMemo(() => {
    if (liquidaciones.length > 0) {
      return liquidaciones
        .filter((l) => !l.dineroRecibido)
        .reduce((sum, l) => sum + (Number(l.comisionAgencia) || 0), 0);
    }
    return alertasPendientes?.totalComisionesPendientesCobrar ?? 0;
  }, [liquidaciones, alertasPendientes]);

  const cantidadCierresPendientesCobrar = useMemo(() => {
    if (liquidaciones.length > 0) {
      return liquidaciones.filter((l) => !l.dineroRecibido).length;
    }
    return alertasPendientes?.cantidadCierresPendientesRendicion ?? 0;
  }, [liquidaciones, alertasPendientes]);

  const selectedCoordModalData = useMemo(() => {
    if (!selectedCoordModalKey) return null;
    const allClosures = filteredLiquidaciones.filter(
      (liq) => getCoordinadorInfoLiq(liq).key === selectedCoordModalKey
    );
    if (allClosures.length === 0) return null;

    const hoyKey = toArgDateKey(new Date());
    const closures = allClosures.filter((liq) => {
      const esHoy = toArgDateKey(liq.fecha) === hoyKey;
      const esPendiente = !Boolean(liq.dineroRecibido);
      if (coordModalFiltro === 'hoy') return esHoy;
      if (coordModalFiltro === 'pendientes') return esPendiente;
      if (coordModalFiltro === 'hoy_y_pendientes') return esHoy || esPendiente;
      return true;
    });

    const summary = calcularResumenPorCoordinador(closures)[0] || {
      key: selectedCoordModalKey,
      nombre: getCoordinadorInfoLiq(allClosures[0]).nombre,
      esDuenio: getCoordinadorInfoLiq(allClosures[0]).esDuenio,
      cierres: 0,
      cierresPendientes: 0,
      cobradoEfectivo: 0,
      cobradoTransferencia: 0,
      pagadoChoferesEfectivo: 0,
      netoEfectivoTotal: 0,
      pendienteEntregarEfectivo: 0,
      yaEntregadoEfectivo: 0,
      pendientePagarDuenioAChoferes: 0,
      pagadoDuenioAChoferes: 0,
      totalTransfAgencia: 0,
      totalCuentaCorriente: 0,
    };

    const counts = {
      hoy: allClosures.filter((l) => toArgDateKey(l.fecha) === hoyKey).length,
      pendientes: allClosures.filter((l) => !Boolean(l.dineroRecibido)).length,
      hoy_y_pendientes: allClosures.filter((l) => toArgDateKey(l.fecha) === hoyKey || !Boolean(l.dineroRecibido)).length,
      todos: allClosures.length,
    };

    return {
      summary,
      closures,
      counts,
    };
  }, [selectedCoordModalKey, filteredLiquidaciones, coordModalFiltro]);

  const totalGananciaPropietarioChoferes = filteredLiquidaciones.reduce(
    (sum, l) => sum + (l.gananciaPropietario || 0),
    0
  );
  const totalTransferenciaAgenciaChoferes = filteredLiquidaciones.reduce(
    (sum, l) => sum + getTransferenciasLiq(l).agencia,
    0
  );
  const totalTransferenciaPropiaChoferes = filteredLiquidaciones.reduce(
    (sum, l) => sum + getTransferenciasLiq(l).propia,
    0
  );
  const totalCuentaCorrienteChoferes = filteredLiquidaciones.reduce(
    (sum, l) => sum + getCuentaCorrienteLiq(l),
    0
  );

  const viajesSeparadosDuenio = useMemo(() => {
    type ViajeSeparadoItem = {
      id: string;
      fecha: string;
      chofer: string;
      coordinador: string;
      titular: string;
      origen: string;
      destino: string;
      km: number;
      importe: number;
    };

    const transfAgencia: ViajeSeparadoItem[] = [];
    const cuentaCorriente: ViajeSeparadoItem[] = [];
    const transfMap = new Map<string, { coordinador: string; viajes: ViajeSeparadoItem[]; total: number }>();
    const ccMap = new Map<string, { coordinador: string; viajes: ViajeSeparadoItem[]; total: number }>();

    for (const liq of filteredLiquidaciones) {
      const choferLabel = `${liq.chofer?.nombre || ''} ${liq.chofer?.apellido || ''}`.trim();
      const { key: coordKey, nombre: coordNombre } = getCoordinadorInfoLiq(liq);
      const viajesLiq = Array.isArray(liq.viajes) ? liq.viajes : [];
      for (const v of viajesLiq) {
        const titular = v?.artEmpresa?.nombre
          ? `ART: ${v.artEmpresa.nombre}`
          : v?.cliente && `${v.cliente.nombre || ''} ${v.cliente.apellido || ''}`.trim()
          ? `${v.cliente.nombre || ''} ${v.cliente.apellido || ''}`.trim()
          : v?.clienteNombre || '—';
        const item: ViajeSeparadoItem = {
          id: v.id || `${liq.id}-${v.fecha}-${v.origen}`,
          fecha: v.fecha,
          chofer: choferLabel,
          coordinador: coordNombre,
          titular,
          origen: v.origen || '',
          destino: v.destino || '',
          km: Number(v.distanciaKmConPasajero || 0),
          importe: Number(v.precio || 0),
        };
        if (v.metodoPago === 'CUENTA_CORRIENTE') {
          cuentaCorriente.push(item);
          if (!ccMap.has(coordKey)) {
            ccMap.set(coordKey, { coordinador: coordNombre, viajes: [], total: 0 });
          }
          const grp = ccMap.get(coordKey)!;
          grp.viajes.push(item);
          grp.total += item.importe;
        } else if (v.metodoPago === 'TRANSFERENCIA' && v.destinoTransferencia !== 'CUENTA_PROPIA') {
          transfAgencia.push(item);
          if (!transfMap.has(coordKey)) {
            transfMap.set(coordKey, { coordinador: coordNombre, viajes: [], total: 0 });
          }
          const grp = transfMap.get(coordKey)!;
          grp.viajes.push(item);
          grp.total += item.importe;
        }
      }
    }

    return {
      transfAgencia,
      cuentaCorriente,
      transfAgenciaPorCoordinador: Array.from(transfMap.values()),
      cuentaCorrientePorCoordinador: Array.from(ccMap.values()),
      totalTransfAgencia: transfAgencia.reduce((s, v) => s + v.importe, 0),
      totalCuentaCorriente: cuentaCorriente.reduce((s, v) => s + v.importe, 0),
    };
  }, [filteredLiquidaciones]);

  // Handlers de Cierre de Caja desde panel del Dueño
  const resetCierreForm = () => {
    setCierreCombustible('');
    setCierreObservaciones('');
    setCierreMetodoPago('EFECTIVO');
    setCierreMontoEfectivo('');
    setCierreMontoTransferencia('');
    setCierreQuienPaga('PAGADO_DUENIO');
  };

  const handleSelectChoferCierre = async (choferId: string) => {
    setCierreChoferId(choferId);
    setCierrePendingData(null);
    resetCierreForm();
    if (!choferId) return;
    try {
      setCierreLoadingPending(true);
      const res = await coordinadorDashboardService.getLiquidacionesPendientes(choferId);
      if (res.success && res.data) {
        setCierrePendingData(res.data);
      } else {
        toast.error(res.message || 'Error al obtener viajes pendientes');
      }
    } catch {
      toast.error('Error al obtener viajes pendientes');
    } finally {
      setCierreLoadingPending(false);
    }
  };

  const cierreCalculos = useMemo(() => {
    if (!cierrePendingData) {
      return {
        totalRecaudado: 0,
        totalEfectivo: 0,
        totalTransferencia: 0,
        totalTransferenciaAgencia: 0,
        totalTransferenciaPropia: 0,
        totalCuentaCorriente: 0,
        comisionChofer: 0,
        comisionAgencia: 0,
        comisionAgencia20: 0,
        comisionAgencia15: 0,
        gananciaPropietario: 0,
        saldoNeto: 0,
        montoARendirChofer: 0,
        saldoAFavorChofer: 0,
      };
    }
    const { chofer, resumen } = cierrePendingData;
    const totalRecaudado = resumen.totalRecaudado || 0;
    const totalEfectivo = resumen.totalEfectivo ?? 0;
    const totalTransferencia = resumen.totalTransferencia ?? 0;
    const totalTransferenciaAgencia = resumen.totalTransferenciaAgencia ?? totalTransferencia;
    const totalTransferenciaPropia = resumen.totalTransferenciaPropia ?? 0;
    const totalCuentaCorriente = resumen.totalCuentaCorriente ?? 0;
    const comisionChofer = resumen.comisionChofer || 0;
    const comisionAgencia = resumen.comisionAgencia || 0;
    const comisionAgencia20 = resumen.comisionAgencia20 ?? 0;
    const comisionAgencia15 = resumen.comisionAgencia15 ?? 0;
    const combustibleVal = chofer.esPropietario ? 0 : Math.max(0, parseFloat(cierreCombustible) || 0);
    const gananciaPropietario = chofer.esPropietario
      ? 0
      : Math.max(0, (resumen.gananciaPropietario || 0) - combustibleVal);
    const saldoNeto = Math.round((totalEfectivo + totalTransferenciaPropia - comisionChofer - combustibleVal) * 100) / 100;
    const montoARendirChofer = saldoNeto > 0 ? saldoNeto : 0;
    const saldoAFavorChofer = saldoNeto < 0 ? Math.round(Math.abs(saldoNeto) * 100) / 100 : 0;
    return {
      totalRecaudado,
      totalEfectivo,
      totalTransferencia,
      totalTransferenciaAgencia,
      totalTransferenciaPropia,
      totalCuentaCorriente,
      comisionChofer,
      comisionAgencia,
      comisionAgencia20,
      comisionAgencia15,
      gananciaPropietario,
      saldoNeto,
      montoARendirChofer,
      saldoAFavorChofer,
    };
  }, [cierrePendingData, cierreCombustible]);

  const cierreMontoOperacion =
    cierreCalculos.montoARendirChofer > 0
      ? cierreCalculos.montoARendirChofer
      : cierreCalculos.saldoAFavorChofer > 0 && cierreQuienPaga === 'PAGADO_DUENIO'
      ? cierreCalculos.saldoAFavorChofer
      : 0;

  const handleSubmitCierreDuenio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cierreChoferId || !cierrePendingData || cierreSubmitting) return;
    if (cierrePendingData.viajes.length === 0) {
      toast.error('No hay viajes completados pendientes de liquidación para este chofer.');
      return;
    }

    const necesitaMedio =
      cierreCalculos.montoARendirChofer > 0 ||
      (cierreCalculos.saldoAFavorChofer > 0 && cierreQuienPaga === 'PAGADO_DUENIO');
    let montoEfec = 0;
    let montoTransf = 0;
    if (necesitaMedio) {
      if (cierreMetodoPago === 'EFECTIVO') {
        montoEfec = cierreMontoOperacion;
      } else if (cierreMetodoPago === 'TRANSFERENCIA') {
        montoTransf = cierreMontoOperacion;
      } else {
        montoEfec = parseFloat(cierreMontoEfectivo) || 0;
        montoTransf = parseFloat(cierreMontoTransferencia) || 0;
        if (Math.abs(montoEfec + montoTransf - cierreMontoOperacion) > 1) {
          toast.error(`Efectivo + Transferencia debe sumar $${cierreMontoOperacion.toLocaleString('es-AR')}`);
          return;
        }
      }
    }

    if (
      !confirm(
        `¿Confirmás el cierre de caja de ${cierrePendingData.chofer.nombre} ${cierrePendingData.chofer.apellido}?\nRecaudado: $${cierreCalculos.totalRecaudado.toLocaleString('es-AR')} • Comisión Agencia: $${cierreCalculos.comisionAgencia.toLocaleString('es-AR')}`
      )
    ) {
      return;
    }

    try {
      setCierreSubmitting(true);
      const payload: any = {
        choferId: cierreChoferId,
        combustible: cierrePendingData.chofer.esPropietario ? 0 : parseFloat(cierreCombustible) || 0,
        observaciones: cierreObservaciones.trim(),
      };
      if (cierreCalculos.montoARendirChofer > 0) {
        payload.metodoPagoChofer = cierreMetodoPago;
        payload.montoEfectivo = montoEfec;
        payload.montoTransferencia = montoTransf;
      } else if (cierreCalculos.saldoAFavorChofer > 0) {
        payload.quienPagaSaldoAFavor = cierreQuienPaga;
        if (cierreQuienPaga === 'PAGADO_DUENIO') {
          payload.metodoPagoChofer = cierreMetodoPago;
          payload.montoEfectivo = montoEfec;
          payload.montoTransferencia = montoTransf;
        }
      }

      const res = await coordinadorDashboardService.crearLiquidacion(payload);
      if (res.success) {
        toast.success('¡Cierre de caja registrado correctamente!');
        setCierreChoferId('');
        setCierrePendingData(null);
        resetCierreForm();
        invalidate(['liquidaciones:', 'reportes:']);
        await loadData(true);
        setActiveTab('choferes');
      } else {
        toast.error(res.message || 'Error al registrar cierre de caja');
      }
    } catch {
      toast.error('Error al registrar cierre de caja');
    } finally {
      setCierreSubmitting(false);
    }
  };

  // Filtrado de liquidaciones para Tab 2 (Propietarios de Autos)
  const liquidacionesPropietario = useMemo(() => {
    if (selectedVehiculoIds.length === 0) return [];

    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - now.getDay());
    startOfWeek.setHours(0, 0, 0, 0);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    return liquidaciones.filter((liq) => {
      const liqVehiculoId = liq.chofer?.vehiculo?.id;
      const tieneViajeDeVehiculo = liq.viajes?.some((v: any) =>
        selectedVehiculoIds.includes(v.vehiculo?.id)
      );

      const perteneceAlAuto =
        (liqVehiculoId && selectedVehiculoIds.includes(liqVehiculoId)) || tieneViajeDeVehiculo;

      if (!perteneceAlAuto) return false;

      const fechaLiq = new Date(liq.fecha);
      if (periodoPropietario === 'hoy') return fechaLiq >= startOfDay;
      if (periodoPropietario === 'semana') return fechaLiq >= startOfWeek;
      if (periodoPropietario === 'mes') return fechaLiq >= startOfMonth;
      return true;
    });
  }, [liquidaciones, selectedVehiculoIds, periodoPropietario]);

  // Cálculos financieros de la liquidación al Propietario usando los montos reales (15%/20% agencia, 30% chofer, 55%/50% propietario)
  const propFinanzas = useMemo(() => {
    const totalBruto = liquidacionesPropietario.reduce((sum, l) => sum + (l.totalRecaudado || 0), 0);
    const comisionAgencia = liquidacionesPropietario.reduce((sum, l) => sum + (l.comisionAgencia || 0), 0);
    const pagoChofer = liquidacionesPropietario.reduce((sum, l) => sum + (l.comisionChofer || 0), 0);
    const totalNetoPropietario = liquidacionesPropietario.reduce(
      (sum, l) => sum + (l.gananciaPropietario || 0),
      0
    );

    return {
      totalBruto,
      comisionAgencia,
      pagoChofer,
      totalNetoPropietario: Math.max(0, totalNetoPropietario)
    };
  }, [liquidacionesPropietario]);

  const handlePrint = () => {
    window.print();
  };

  // Semáforo financiero de cada liquidación:
  // ROJO = El dueño le debe pagar al chofer (ej. viajes Cta. Cte. no pagados por coordinador)
  // ÁMBAR = El chofer le debe entregar dinero al dueño/agencia (pendiente de cobro)
  // VERDE = OK / Saldado (ya recibido, pagado por coordinador o saldo en $0)
  const getEstadoFinancieroLiq = (liq: any) => {
    const saldoAFavor = Number(liq.saldoAFavorChofer || 0);
    const saldoNeto = Number(liq.saldoNeto || 0);
    const recibido = Boolean(liq.dineroRecibido);

    if (saldoAFavor > 0 && liq.quienPagaSaldoAFavor === 'PENDIENTE_DUENIO' && !recibido) {
      return {
        tipo: 'PAGAR_CHOFER' as const,
        label: 'DEBE PAGAR AL CHOFER',
        sublabel: 'Cta. Cte. / Transf. no abonado por coord.',
        rowClass: 'bg-red-50/80 hover:bg-red-100/70 border-l-4 border-l-red-600',
        cardClass: 'bg-red-50/70 border-l-4 border-l-red-600',
        badgeClass: 'bg-red-100 text-red-800 border-red-300',
        pdfFill: [254, 226, 226] as [number, number, number],
        pdfText: [185, 28, 28] as [number, number, number],
      };
    }

    if (saldoNeto > 0 && !recibido) {
      return {
        tipo: 'COBRAR_CHOFER' as const,
        label: 'CHOFER DEBE AL DUEÑO',
        sublabel: 'Pendiente de cobro / entrega',
        rowClass: 'bg-amber-50/70 hover:bg-amber-100/60 border-l-4 border-l-amber-500',
        cardClass: 'bg-amber-50/60 border-l-4 border-l-amber-500',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
        pdfFill: [254, 243, 199] as [number, number, number],
        pdfText: [180, 83, 9] as [number, number, number],
      };
    }

    return {
      tipo: 'OK' as const,
      label: 'OK / SALDADO',
      sublabel:
        saldoAFavor > 0 && liq.quienPagaSaldoAFavor === 'COORDINADOR'
          ? 'Pagó Coordinador'
          : saldoAFavor > 0 && (liq.quienPagaSaldoAFavor === 'PAGADO_DUENIO' || recibido)
          ? 'Pagado por Dueño'
          : recibido
          ? getMetodoEntregaLabel(liq.metodoEntregaDuenio)
          : 'Balance en $0',
      rowClass: 'bg-emerald-50/35 hover:bg-emerald-50/70 border-l-4 border-l-emerald-500',
      cardClass: 'bg-emerald-50/35 border-l-4 border-l-emerald-500',
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      pdfFill: [209, 250, 229] as [number, number, number],
      pdfText: [4, 120, 87] as [number, number, number],
    };
  };

  const getTitularViaje = (v: any): string => {
    if (v?.artEmpresa?.nombre) return `ART: ${v.artEmpresa.nombre}`;
    if (v?.cliente) {
      const full = `${v.cliente.nombre || ''} ${v.cliente.apellido || ''}`.trim();
      if (full) return full;
    }
    if (v?.clienteNombre) return v.clienteNombre;
    return '—';
  };

  const getMedioPagoViajeInfo = (v: any) => {
    if (v?.metodoPago === 'CUENTA_CORRIENTE') {
      return {
        label: 'Cuenta Corriente',
        short: 'Cta. Cte.',
        badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
      };
    }
    if (v?.metodoPago === 'TRANSFERENCIA') {
      if (v?.destinoTransferencia === 'CUENTA_PROPIA') {
        return {
          label: 'Transf. Cuenta Propia',
          short: 'Tr. Propia',
          badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
        };
      }
      return {
        label: 'Transf. Cuenta Agencia',
        short: 'Tr. Agencia',
        badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
      };
    }
    return {
      label: 'Efectivo',
      short: 'Efectivo',
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    };
  };

  // Generación de PDF directo con jsPDF + autoTable (con semáforo de colores y detalle completo de viajes)
  const generarPdfLiquidaciones = async (lista: any[], tituloArchivo: string) => {
    if (lista.length === 0) {
      toast.error('No hay cierres para exportar.');
      return;
    }

    try {
      setGenerandoPdf(true);
      const { jsPDF } = await import('jspdf');
      const autoTableModule = await import('jspdf-autotable');
      const autoTable = autoTableModule.default;

      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const fechaHoy = new Date().toLocaleDateString('es-AR');
      const fmt = (n: number) => `$${(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`;

      // Encabezado
      doc.setFontSize(16);
      doc.setFont('helvetica', 'bold');
      doc.text('REMISES BRUNO — INFORME DE LIQUIDACIONES Y VIAJES', 14, 15);

      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      const cantPagarChofer = lista.filter((l) => getEstadoFinancieroLiq(l).tipo === 'PAGAR_CHOFER').length;
      const cantCobrarChofer = lista.filter((l) => getEstadoFinancieroLiq(l).tipo === 'COBRAR_CHOFER').length;
      const cantOk = lista.filter((l) => getEstadoFinancieroLiq(l).tipo === 'OK').length;

      doc.text(
        `Fecha de emisión: ${fechaHoy}  |  Cierres: ${lista.length}  |  ROJO (Pagar a chofer): ${cantPagarChofer}  |  NARANJA (Chofer debe): ${cantCobrarChofer}  |  VERDE (OK/Saldado): ${cantOk}`,
        14,
        21
      );

      // Totales ejecutivos
      const totRec = lista.reduce((s, l) => s + (l.totalRecaudado || 0), 0);
      const totAgencia = lista.reduce((s, l) => s + (l.comisionAgencia || 0), 0);
      const totViajesEfec = lista.reduce((s, l) => s + (l.totalEfectivoViajes || 0), 0);
      const totViajesTrAg = lista.reduce((s, l) => s + getTransferenciasLiq(l).agencia, 0);
      const totViajesTrProp = lista.reduce((s, l) => s + getTransferenciasLiq(l).propia, 0);
      const totViajesCC = lista.reduce((s, l) => s + getCuentaCorrienteLiq(l), 0);
      const totPagarChofer = lista
        .filter((l) => getEstadoFinancieroLiq(l).tipo === 'PAGAR_CHOFER')
        .reduce((s, l) => s + (l.saldoAFavorChofer || 0), 0);
      const totCobrarChofer = lista
        .filter((l) => getEstadoFinancieroLiq(l).tipo === 'COBRAR_CHOFER')
        .reduce((s, l) => s + (l.saldoNeto || 0), 0);

      autoTable(doc, {
        startY: 25,
        head: [[
          'Total Bruto',
          'Comisión Agencia',
          'Efectivo',
          'Transf. Agencia',
          'Transf. Propia',
          'Cta. Cte.',
          'A Pagar Choferes',
          'A Cobrar Choferes'
        ]],
        body: [[
          fmt(totRec),
          fmt(totAgencia),
          fmt(totViajesEfec),
          fmt(totViajesTrAg),
          fmt(totViajesTrProp),
          fmt(totViajesCC),
          fmt(totPagarChofer),
          fmt(totCobrarChofer)
        ]],
        theme: 'grid',
        headStyles: { fillColor: [15, 23, 42], fontSize: 7.5, halign: 'center' },
        bodyStyles: { fontSize: 8, fontStyle: 'bold', halign: 'right' },
        didParseCell: (hookData: any) => {
          if (hookData.section === 'body') {
            if (hookData.column.index === 6 && totPagarChofer > 0) {
              hookData.cell.styles.fillColor = [254, 226, 226];
              hookData.cell.styles.textColor = [185, 28, 28];
            } else if (hookData.column.index === 7 && totCobrarChofer > 0) {
              hookData.cell.styles.fillColor = [254, 243, 199];
              hookData.cell.styles.textColor = [180, 83, 9];
            } else if (hookData.column.index === 3) {
              hookData.cell.styles.fillColor = [219, 234, 254];
              hookData.cell.styles.textColor = [29, 78, 216];
            } else if (hookData.column.index === 5) {
              hookData.cell.styles.fillColor = [243, 232, 255];
              hookData.cell.styles.textColor = [107, 33, 168];
            }
          }
        }
      });

      // Tabla destacada: Rendición por Coordinador (cuánto efectivo debe entregar cada coordinador al dueño)
      const resumenCoords = calcularResumenPorCoordinador(lista);
      if (resumenCoords.length > 0) {
        const afterExecY = (doc as any).lastAutoTable?.finalY || 44;
        doc.setFontSize(10.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text('RENDICIÓN POR COORDINADOR — PLATA A ENTREGAR AL DUEÑO', 14, afterExecY + 8);

        const totCoordCierres = resumenCoords.reduce((s, c) => s + c.cierres, 0);
        const totCoordEfecCob = resumenCoords.reduce((s, c) => s + c.cobradoEfectivo, 0);
        const totCoordPagChofer = resumenCoords.reduce((s, c) => s + c.pagadoChoferesEfectivo, 0);
        const totCoordTrCob = resumenCoords.reduce((s, c) => s + c.cobradoTransferencia, 0);
        const totCoordTrAg = resumenCoords.reduce((s, c) => s + c.totalTransfAgencia, 0);
        const totCoordCC = resumenCoords.reduce((s, c) => s + c.totalCuentaCorriente, 0);
        const totCoordNeto = resumenCoords.reduce((s, c) => s + c.netoEfectivoTotal, 0);
        const totCoordEntregado = resumenCoords.reduce((s, c) => s + c.yaEntregadoEfectivo, 0);
        const totCoordPendiente = resumenCoords.reduce((s, c) => s + c.pendienteEntregarEfectivo, 0);

        const coordRows = [
          ...resumenCoords.map((c) => [
            c.nombre,
            String(c.cierres),
            fmt(c.cobradoEfectivo),
            c.pagadoChoferesEfectivo > 0 ? `- ${fmt(c.pagadoChoferesEfectivo)}` : fmt(0),
            fmt(c.cobradoTransferencia),
            fmt(c.totalTransfAgencia),
            fmt(c.totalCuentaCorriente),
            fmt(c.netoEfectivoTotal),
            fmt(c.yaEntregadoEfectivo),
            c.esDuenio ? 'Directo Dueño' : fmt(c.pendienteEntregarEfectivo)
          ]),
          [
            'TOTAL GENERAL',
            String(totCoordCierres),
            fmt(totCoordEfecCob),
            totCoordPagChofer > 0 ? `- ${fmt(totCoordPagChofer)}` : fmt(0),
            fmt(totCoordTrCob),
            fmt(totCoordTrAg),
            fmt(totCoordCC),
            fmt(totCoordNeto),
            fmt(totCoordEntregado),
            fmt(totCoordPendiente)
          ]
        ];

        autoTable(doc, {
          startY: afterExecY + 11,
          head: [[
            'Coordinador / Operador',
            'Cierres',
            'Cobrado Efec.',
            'Pagó a Choferes',
            'Transf. Cierres',
            'Transf. Agencia',
            'Cta. Cte.',
            'Neto Efec. Total',
            'Ya Entregado',
            'DEBE ENTREGAR AL DUEÑO'
          ]],
          body: coordRows,
          theme: 'grid',
          headStyles: { fillColor: [15, 118, 110], fontSize: 7, halign: 'center' },
          bodyStyles: { fontSize: 7.5 },
          columnStyles: {
            1: { halign: 'center' },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right' },
            5: { halign: 'right', fontStyle: 'bold' },
            6: { halign: 'right', fontStyle: 'bold' },
            7: { halign: 'right', fontStyle: 'bold' },
            8: { halign: 'right' },
            9: { halign: 'right', fontStyle: 'bold' }
          },
          didParseCell: (hookData: any) => {
            if (hookData.section === 'body') {
              const isTotalRow = hookData.row.index === resumenCoords.length;
              if (isTotalRow) {
                hookData.cell.styles.fillColor = [241, 245, 249];
                hookData.cell.styles.fontStyle = 'bold';
                if (hookData.column.index === 5) {
                  hookData.cell.styles.fillColor = [219, 234, 254];
                  hookData.cell.styles.textColor = [29, 78, 216];
                } else if (hookData.column.index === 6) {
                  hookData.cell.styles.fillColor = [243, 232, 255];
                  hookData.cell.styles.textColor = [107, 33, 168];
                } else if (hookData.column.index === 9) {
                  hookData.cell.styles.fillColor = totCoordPendiente > 0 ? [254, 243, 199] : [209, 250, 229];
                  hookData.cell.styles.textColor = totCoordPendiente > 0 ? [180, 83, 9] : [4, 120, 87];
                }
              } else if (hookData.column.index === 5) {
                hookData.cell.styles.fillColor = [239, 246, 255];
                hookData.cell.styles.textColor = [29, 78, 216];
              } else if (hookData.column.index === 6) {
                hookData.cell.styles.fillColor = [250, 245, 255];
                hookData.cell.styles.textColor = [107, 33, 168];
              } else if (hookData.column.index === 9) {
                const c = resumenCoords[hookData.row.index];
                if (!c.esDuenio && c.pendienteEntregarEfectivo > 0) {
                  hookData.cell.styles.fillColor = [254, 243, 199];
                  hookData.cell.styles.textColor = [180, 83, 9];
                } else {
                  hookData.cell.styles.fillColor = [209, 250, 229];
                  hookData.cell.styles.textColor = [4, 120, 87];
                }
              }
            }
          }
        });
      }

      const formatPagoPdf = (liq: any) => {
        if ((liq.saldoAFavorChofer || 0) > 0) {
          const estaPagado =
            liq.quienPagaSaldoAFavor === 'COORDINADOR' ||
            liq.quienPagaSaldoAFavor === 'PAGADO_DUENIO' ||
            Boolean(liq.dineroRecibido);
          const estado =
            liq.quienPagaSaldoAFavor === 'COORDINADOR'
              ? 'Pagó Coord.'
              : liq.quienPagaSaldoAFavor === 'PAGADO_DUENIO' || liq.dineroRecibido
              ? 'Pagó Dueño'
              : 'Debe pagar Agencia';
          return `${estaPagado ? 'Pagado a chofer' : 'Pagar a chofer'} ${fmt(liq.saldoAFavorChofer)} (${estado})`;
        }
        if (liq.metodoPagoChofer === 'AMBOS') {
          return `Ambos (Ef: ${fmt(liq.montoEfectivo)} / Tr: ${fmt(liq.montoTransferencia)})`;
        }
        if (liq.metodoPagoChofer === 'TRANSFERENCIA') {
          return `Transf. ${fmt(liq.montoTransferencia || liq.saldoNeto || 0)}`;
        }
        if (liq.metodoPagoChofer === 'EFECTIVO') {
          return `Efectivo ${fmt(liq.montoEfectivo || liq.saldoNeto || 0)}`;
        }
        return 'Saldo $0';
      };

      const estadosPorFila = lista.map((liq) => getEstadoFinancieroLiq(liq));

      const rows = lista.map((liq, idx) => {
        const operador =
          liq.coordinador?.coordinador?.nombre ||
          liq.coordinador?.duenio?.nombre ||
          liq.coordinador?.email ||
          'N/A';
        const fechaStr = `${new Date(liq.fecha).toLocaleDateString('es-AR')} ${new Date(liq.fecha).toLocaleTimeString('es-AR', {
          hour: '2-digit',
          minute: '2-digit'
        })}`;
        const { agencia: trAg, propia: trProp } = getTransferenciasLiq(liq);
        const ccLiq = getCuentaCorrienteLiq(liq);
        const viajesDesglose = `Ef: ${fmt(liq.totalEfectivoViajes || 0)} | TrAg: ${fmt(trAg)} | TrPr: ${fmt(trProp)} | CC: ${fmt(ccLiq)}`;
        const est = estadosPorFila[idx];

        return [
          fechaStr,
          `${liq.chofer?.nombre || ''} ${liq.chofer?.apellido || ''}`.trim(),
          operador,
          fmt(liq.totalRecaudado),
          fmt(liq.comisionAgencia),
          viajesDesglose,
          formatPagoPdf(liq),
          `${est.label}\n(${est.sublabel})`
        ];
      });

      const finalY = (doc as any).lastAutoTable?.finalY || 44;
      autoTable(doc, {
        startY: finalY + 5,
        head: [[
          'Fecha / Hora',
          'Chofer',
          'Operador',
          'Recaudado',
          'Agencia',
          'Viajes (Ef / TrAg / TrPr / CC)',
          'Rendición / Saldo a Favor',
          'Estado Financiero'
        ]],
        body: rows,
        theme: 'grid',
        headStyles: { fillColor: [30, 41, 59], fontSize: 7.5 },
        bodyStyles: { fontSize: 7 },
        columnStyles: {
          3: { halign: 'right' },
          4: { halign: 'right' },
          7: { halign: 'center', fontStyle: 'bold' }
        },
        didParseCell: (hookData: any) => {
          if (hookData.section === 'body') {
            const est = estadosPorFila[hookData.row.index];
            if (est && (hookData.column.index === 7 || hookData.column.index === 6)) {
              hookData.cell.styles.fillColor = est.pdfFill;
              hookData.cell.styles.textColor = est.pdfText;
            }
          }
        }
      });

      // Sección 2: Control específico de Transferencias a Cuenta de la Agencia (dividido por coordinador)
      const transfAgenciaPorCoord = new Map<string, { coordinador: string; rows: any[][]; total: number }>();
      let totalTransfAgenciaDetalle = 0;
      let cantidadTransfAgenciaDetalle = 0;

      // Sección 2B: Control específico de Viajes con Cuenta Corriente (dividido por coordinador)
      const cuentaCorrientePorCoord = new Map<string, { coordinador: string; rows: any[][]; total: number }>();
      let totalCuentaCorrienteDetalle = 0;
      let cantidadCuentaCorrienteDetalle = 0;

      // Sección 3: Detalle completo de todos los viajes incluidos en los cierres (con Titular de Cuenta Corriente)
      const todosLosViajesRows: any[][] = [];
      const tipoFilaViaje: Array<'CC' | 'TR_AG' | 'TR_PR' | 'EF'> = [];

      for (const liq of lista) {
        const choferLabel = `${liq.chofer?.nombre || ''} ${liq.chofer?.apellido || ''}`.trim();
        const { key: coordKey, nombre: coordNombre } = getCoordinadorInfoLiq(liq);
        const viajesLiq = Array.isArray(liq.viajes) ? liq.viajes : [];
        for (const v of viajesLiq) {
          const fStr = `${new Date(v.fecha).toLocaleDateString('es-AR')} ${new Date(v.fecha).toLocaleTimeString('es-AR', {
            hour: '2-digit',
            minute: '2-digit'
          })}`;
          const medio = getMedioPagoViajeInfo(v);
          const titular = getTitularViaje(v);
          const importe = Number(v.precio || 0);

          todosLosViajesRows.push([
            fStr,
            choferLabel,
            `${v.origen || ''} → ${v.destino || ''}`,
            medio.label,
            titular,
            `${Number(v.distanciaKmConPasajero || 0).toFixed(1)} km`,
            fmt(importe)
          ]);

          if (v.metodoPago === 'CUENTA_CORRIENTE') {
            tipoFilaViaje.push('CC');
            totalCuentaCorrienteDetalle += importe;
            cantidadCuentaCorrienteDetalle += 1;
            if (!cuentaCorrientePorCoord.has(coordKey)) {
              cuentaCorrientePorCoord.set(coordKey, { coordinador: coordNombre, rows: [], total: 0 });
            }
            const grp = cuentaCorrientePorCoord.get(coordKey)!;
            grp.total += importe;
            grp.rows.push([
              fStr,
              choferLabel,
              titular,
              `${v.origen || ''} → ${v.destino || ''}`,
              `${Number(v.distanciaKmConPasajero || 0).toFixed(1)} km`,
              fmt(importe)
            ]);
          } else if (v.metodoPago === 'TRANSFERENCIA' && v.destinoTransferencia === 'CUENTA_PROPIA') {
            tipoFilaViaje.push('TR_PR');
          } else if (v.metodoPago === 'TRANSFERENCIA') {
            tipoFilaViaje.push('TR_AG');
            totalTransfAgenciaDetalle += importe;
            cantidadTransfAgenciaDetalle += 1;
            if (!transfAgenciaPorCoord.has(coordKey)) {
              transfAgenciaPorCoord.set(coordKey, { coordinador: coordNombre, rows: [], total: 0 });
            }
            const grp = transfAgenciaPorCoord.get(coordKey)!;
            grp.total += importe;
            grp.rows.push([
              fStr,
              choferLabel,
              titular,
              `${v.origen || ''} → ${v.destino || ''}`,
              fmt(importe)
            ]);
          } else {
            tipoFilaViaje.push('EF');
          }
        }
      }

      if (cantidadTransfAgenciaDetalle > 0) {
        const afterResumenY = (doc as any).lastAutoTable?.finalY || 90;
        const startTransfY = afterResumenY + 10 > 175 ? 20 : afterResumenY + 10;
        if (startTransfY === 20) {
          doc.addPage();
        }
        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(29, 78, 216);
        doc.text(
          `TRANSFERENCIAS A CUENTA DE LA AGENCIA — POR COORDINADOR (${cantidadTransfAgenciaDetalle} viajes — Total: ${fmt(totalTransfAgenciaDetalle)})`,
          14,
          startTransfY
        );

        const transfBody: any[] = [];
        const transfRowTypes: Array<'GROUP' | 'DATA' | 'SUBTOTAL' | 'TOTAL'> = [];

        for (const grp of Array.from(transfAgenciaPorCoord.values())) {
          transfBody.push([
            {
              content: `TURNO / COORDINADOR: ${grp.coordinador}  (${grp.rows.length} ${grp.rows.length === 1 ? 'viaje' : 'viajes'})`,
              colSpan: 5
            }
          ]);
          transfRowTypes.push('GROUP');

          for (const row of grp.rows) {
            transfBody.push(row);
            transfRowTypes.push('DATA');
          }

          transfBody.push(['', '', '', `SUBTOTAL ${grp.coordinador.toUpperCase()}`, fmt(grp.total)]);
          transfRowTypes.push('SUBTOTAL');
        }

        transfBody.push(['', '', '', 'TOTAL GENERAL EN CUENTA AGENCIA', fmt(totalTransfAgenciaDetalle)]);
        transfRowTypes.push('TOTAL');

        autoTable(doc, {
          startY: startTransfY + 4,
          head: [[
            'Fecha / Hora',
            'Chofer',
            'Pasajero / Cliente',
            'Recorrido (Origen → Destino)',
            'Importe Acreditado'
          ]],
          body: transfBody,
          theme: 'grid',
          headStyles: { fillColor: [29, 78, 216], fontSize: 7.5 },
          bodyStyles: { fontSize: 7.5 },
          columnStyles: {
            4: { halign: 'right', fontStyle: 'bold' }
          },
          didParseCell: (hookData: any) => {
            if (hookData.section === 'body') {
              const rType = transfRowTypes[hookData.row.index];
              if (rType === 'GROUP') {
                hookData.cell.styles.fillColor = [239, 246, 255];
                hookData.cell.styles.textColor = [30, 58, 138];
                hookData.cell.styles.fontStyle = 'bold';
                hookData.cell.styles.halign = 'left';
              } else if (rType === 'SUBTOTAL') {
                hookData.cell.styles.fillColor = [241, 245, 249];
                hookData.cell.styles.textColor = [29, 78, 216];
                hookData.cell.styles.fontStyle = 'bold';
              } else if (rType === 'TOTAL') {
                hookData.cell.styles.fillColor = [219, 234, 254];
                hookData.cell.styles.textColor = [30, 64, 175];
                hookData.cell.styles.fontStyle = 'bold';
              }
            }
          }
        });
      }

      if (cantidadCuentaCorrienteDetalle > 0) {
        const afterTransfY = (doc as any).lastAutoTable?.finalY || 90;
        const startCcY = afterTransfY + 10 > 175 ? 20 : afterTransfY + 10;
        if (startCcY === 20) {
          doc.addPage();
        }
        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(107, 33, 168);
        doc.text(
          `VIAJES CON CUENTA CORRIENTE — POR COORDINADOR (${cantidadCuentaCorrienteDetalle} viajes — Total: ${fmt(totalCuentaCorrienteDetalle)})`,
          14,
          startCcY
        );

        const ccBody: any[] = [];
        const ccRowTypes: Array<'GROUP' | 'DATA' | 'SUBTOTAL' | 'TOTAL'> = [];

        for (const grp of Array.from(cuentaCorrientePorCoord.values())) {
          ccBody.push([
            {
              content: `TURNO / COORDINADOR: ${grp.coordinador}  (${grp.rows.length} ${grp.rows.length === 1 ? 'viaje' : 'viajes'})`,
              colSpan: 6
            }
          ]);
          ccRowTypes.push('GROUP');

          for (const row of grp.rows) {
            ccBody.push(row);
            ccRowTypes.push('DATA');
          }

          ccBody.push(['', '', '', '', `SUBTOTAL ${grp.coordinador.toUpperCase()}`, fmt(grp.total)]);
          ccRowTypes.push('SUBTOTAL');
        }

        ccBody.push(['', '', '', '', 'TOTAL GENERAL CUENTA CORRIENTE', fmt(totalCuentaCorrienteDetalle)]);
        ccRowTypes.push('TOTAL');

        autoTable(doc, {
          startY: startCcY + 4,
          head: [[
            'Fecha / Hora',
            'Chofer',
            'Titular Cta. Cte. / Empresa',
            'Recorrido (Origen → Destino)',
            'Km',
            'Importe'
          ]],
          body: ccBody,
          theme: 'grid',
          headStyles: { fillColor: [107, 33, 168], fontSize: 7.5 },
          bodyStyles: { fontSize: 7.5 },
          columnStyles: {
            4: { halign: 'right' },
            5: { halign: 'right', fontStyle: 'bold' }
          },
          didParseCell: (hookData: any) => {
            if (hookData.section === 'body') {
              const rType = ccRowTypes[hookData.row.index];
              if (rType === 'GROUP') {
                hookData.cell.styles.fillColor = [250, 245, 255];
                hookData.cell.styles.textColor = [88, 28, 135];
                hookData.cell.styles.fontStyle = 'bold';
                hookData.cell.styles.halign = 'left';
              } else if (rType === 'SUBTOTAL') {
                hookData.cell.styles.fillColor = [241, 245, 249];
                hookData.cell.styles.textColor = [107, 33, 168];
                hookData.cell.styles.fontStyle = 'bold';
              } else if (rType === 'TOTAL') {
                hookData.cell.styles.fillColor = [243, 232, 255];
                hookData.cell.styles.textColor = [88, 28, 135];
                hookData.cell.styles.fontStyle = 'bold';
              }
            }
          }
        });
      }

      if (todosLosViajesRows.length > 0) {
        const afterPrevY = (doc as any).lastAutoTable?.finalY || 90;
        const startDetalleY = afterPrevY + 10 > 175 ? 20 : afterPrevY + 10;
        if (startDetalleY === 20) {
          doc.addPage();
        }
        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(`DETALLE COMPLETO DE TODOS LOS VIAJES (${todosLosViajesRows.length} viajes)`, 14, startDetalleY);

        autoTable(doc, {
          startY: startDetalleY + 4,
          head: [[
            'Fecha / Hora',
            'Chofer',
            'Recorrido (Origen → Destino)',
            'Medio de Pago',
            'Titular Cta. Cte. / Cliente',
            'Km',
            'Importe'
          ]],
          body: todosLosViajesRows,
          theme: 'striped',
          headStyles: { fillColor: [30, 41, 59], fontSize: 7.5 },
          bodyStyles: { fontSize: 7 },
          columnStyles: {
            5: { halign: 'right' },
            6: { halign: 'right', fontStyle: 'bold' }
          },
          didParseCell: (hookData: any) => {
            if (hookData.section === 'body') {
              const tipo = tipoFilaViaje[hookData.row.index];
              if (tipo === 'CC') {
                hookData.cell.styles.fillColor = [243, 232, 255];
                if (hookData.column.index === 3 || hookData.column.index === 4) {
                  hookData.cell.styles.textColor = [107, 33, 168];
                  hookData.cell.styles.fontStyle = 'bold';
                }
              } else if (tipo === 'TR_AG') {
                hookData.cell.styles.fillColor = [219, 234, 254];
                if (hookData.column.index === 3 || hookData.column.index === 6) {
                  hookData.cell.styles.textColor = [29, 78, 216];
                  hookData.cell.styles.fontStyle = 'bold';
                }
              } else if (tipo === 'TR_PR') {
                hookData.cell.styles.fillColor = [238, 242, 255];
                if (hookData.column.index === 3) {
                  hookData.cell.styles.textColor = [67, 56, 202];
                  hookData.cell.styles.fontStyle = 'bold';
                }
              }
            }
          }
        });
      }

      doc.save(tituloArchivo);
      toast.success('PDF descargado correctamente');
    } catch (error) {
      console.error('Error generando PDF:', error);
      toast.error('Error al generar el PDF');
    } finally {
      setGenerandoPdf(false);
    }
  };

  const handleDescargarPdfCierres = async () => {
    const fileDate = new Date().toISOString().slice(0, 10);
    await generarPdfLiquidaciones(filteredLiquidaciones, `liquidaciones_detalle_${fileDate}.pdf`);
  };

  const handleDescargarPdfIndividual = async (liq: any) => {
    const slug = `${liq.chofer?.nombre || 'chofer'}_${liq.chofer?.apellido || ''}`.replace(/\s+/g, '_').toLowerCase();
    const fileDate = new Date(liq.fecha).toISOString().slice(0, 10);
    await generarPdfLiquidaciones([liq], `cierre_${slug}_${fileDate}.pdf`);
  };

  const openRecepcionModal = (liq: any) => {
    setRecepcionModalLiq(liq);
    setMetodoEntrega(liq.metodoEntregaDuenio || 'COORDINADOR');
    setNotasRecepcion(liq.notasRecepcion || '');
  };

  const handleConfirmarRecepcion = async (recibido: boolean) => {
    if (!recepcionModalLiq) return;
    try {
      setSubmittingRecepcion(true);
      const res = await coordinadorDashboardService.marcarRecepcionLiquidacion(recepcionModalLiq.id, {
        dineroRecibido: recibido,
        metodoEntregaDuenio: recibido ? metodoEntrega : undefined,
        notasRecepcion: recibido ? notasRecepcion : undefined
      });
      if (res.success) {
        invalidate(['liquidaciones:']);
        toast.success(recibido ? 'Operación confirmada' : 'Liquidación marcada como pendiente');
        setLiquidaciones((prev) =>
          prev.map((item) =>
            item.id === recepcionModalLiq.id
              ? {
                  ...item,
                  dineroRecibido: recibido,
                  metodoEntregaDuenio: recibido ? metodoEntrega : null,
                  fechaRecepcionDuenio: recibido ? new Date().toISOString() : null,
                  notasRecepcion: recibido ? notasRecepcion.trim() || null : null,
                  quienPagaSaldoAFavor:
                    res.data?.quienPagaSaldoAFavor !== undefined
                      ? res.data.quienPagaSaldoAFavor
                      : item.quienPagaSaldoAFavor
                }
              : item
          )
        );
        setRecepcionModalLiq(null);
        coordinadorDashboardService.getAlertasPendientesDuenio().then((alertasRes) => {
          if (alertasRes.success && alertasRes.data) {
            setAlertasPendientes(alertasRes.data);
          }
        }).catch(() => {});
      } else {
        toast.error(res.message || 'No se pudo actualizar la recepción');
      }
    } catch (error) {
      toast.error('Error al actualizar recepción');
    } finally {
      setSubmittingRecepcion(false);
    }
  };

  const getMetodoEntregaLabel = (metodo?: string) => {
    switch (metodo) {
      case 'COORDINADOR':
        return 'Por Coordinador';
      case 'CHOFER_MANO':
        return 'Chofer en mano';
      case 'TRANSFERENCIA':
        return 'Transferencia';
      default:
        return 'Recibido';
    }
  };

  const renderPagoBadge = (liq: any) => {
    if ((liq.saldoAFavorChofer || 0) > 0) {
      const pendienteDePago = liq.quienPagaSaldoAFavor === 'PENDIENTE_DUENIO' && !liq.dineroRecibido;
      const estadoLabel =
        liq.quienPagaSaldoAFavor === 'COORDINADOR'
          ? 'Pagó Coordinador'
          : liq.quienPagaSaldoAFavor === 'PAGADO_DUENIO' || liq.dineroRecibido
          ? 'Pagado por Dueño'
          : 'Debe pagar Agencia (Dueño)';
      const badgeColor = pendienteDePago
        ? 'bg-red-100 text-red-800 border-red-300'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200';
      return (
        <div className="flex flex-col gap-0.5">
          <span className={`inline-flex w-fit px-2 py-0.5 rounded-md border text-[10px] font-bold ${badgeColor}`}>
            {pendienteDePago ? 'Pagar a chofer:' : 'Pagado a chofer:'} ${liq.saldoAFavorChofer.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
          </span>
          <span className={`text-[10px] font-medium ${pendienteDePago ? 'text-red-700 font-bold' : 'text-slate-500'}`}>
            {estadoLabel}
          </span>
        </div>
      );
    }

    if (liq.metodoPagoChofer === 'AMBOS') {
      return (
        <div className="flex flex-col gap-0.5">
          <span className="inline-flex w-fit px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
            Ambos
          </span>
          <span className="text-[10px] text-slate-500">
            Ef: ${(liq.montoEfectivo || 0).toLocaleString('es-AR')} • Tr: ${(liq.montoTransferencia || 0).toLocaleString('es-AR')}
          </span>
        </div>
      );
    }

    if (liq.metodoPagoChofer === 'TRANSFERENCIA') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
          Transferencia ${(liq.montoTransferencia || liq.saldoNeto || 0).toLocaleString('es-AR')}
        </span>
      );
    }

    if (liq.metodoPagoChofer === 'EFECTIVO') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
          Efectivo ${(liq.montoEfectivo || liq.saldoNeto || 0).toLocaleString('es-AR')}
        </span>
      );
    }

    return <span className="text-slate-400 text-[11px]">—</span>;
  };

  if (!user) return null;

  return (
    <div className="space-y-4">
      {/* Header General (compacto en móvil) */}
      <div className="flex items-center justify-between gap-3 bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm print:hidden">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 truncate">Liquidaciones y Rendiciones</h2>
            <span className="hidden xs:inline-flex text-[10px] font-bold uppercase tracking-wider text-primary-600 bg-primary-50 px-2 py-0.5 rounded-full border border-primary-100 shrink-0">
              Finanzas
            </span>
          </div>
          <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
            Control de cierres diarios de choferes y liquidaciones a propietarios de vehículos.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadData(true)}
          disabled={loading}
          className="shrink-0 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl active:scale-95 transition-all"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Sincronizar</span>
        </button>
      </div>

      {/* Selector de Pestañas (Botones táctiles de fácil acceso en móvil) */}
      <div className="grid grid-cols-3 gap-2 bg-white p-2 sm:p-2.5 rounded-2xl border border-slate-200 shadow-sm print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('choferes')}
          className={`py-2.5 px-2 sm:px-3 rounded-xl text-[11px] sm:text-sm font-bold border transition-all active:scale-[0.98] flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 ${
            activeTab === 'choferes'
              ? 'bg-slate-900 border-slate-900 text-white shadow-xs'
              : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <User className="w-4 h-4 shrink-0" />
          <span className="truncate">Rendiciones</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('cierre')}
          className={`py-2.5 px-2 sm:px-3 rounded-xl text-[11px] sm:text-sm font-bold border transition-all active:scale-[0.98] flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 ${
            activeTab === 'cierre'
              ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
              : 'bg-emerald-50/60 border-emerald-200 text-emerald-800 hover:bg-emerald-100/70'
          }`}
        >
          <Banknote className="w-4 h-4 shrink-0" />
          <span className="truncate">Cierre Caja</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('propietarios')}
          className={`py-2.5 px-2 sm:px-3 rounded-xl text-[11px] sm:text-sm font-bold border transition-all active:scale-[0.98] flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 ${
            activeTab === 'propietarios'
              ? 'bg-primary-600 border-primary-600 text-white shadow-xs'
              : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Car className="w-4 h-4 shrink-0" />
          <span className="truncate">Propietarios</span>
        </button>
      </div>

      {/* ========================================================= */}
      {/* PESTAÑA 1: HISTORIAL DE RENDICIÓN DE CHOFERES */}
      {/* ========================================================= */}
      {activeTab === 'choferes' && (
        <div className="space-y-6 animate-in fade-in duration-200 print:hidden">
          {/* Alerta de choferes con cierres anteriores sin arreglar con el coordinador */}
          {alertasPendientes && alertasPendientes.choferesSinCerrar.length > 0 && (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl shadow-xs overflow-hidden">
              <button
                type="button"
                onClick={() => setChoferesSinCerrarExpanded((prev) => !prev)}
                aria-expanded={choferesSinCerrarExpanded}
                className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left hover:bg-amber-100/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-amber-950">
                      Choferes con cierres anteriores sin cerrar con el coordinador ({alertasPendientes.choferesSinCerrar.length})
                    </h3>
                    <p className="text-xs text-amber-800">
                      Hay conductores con viajes completados de días previos que aún no realizaron su cierre de caja.
                    </p>
                  </div>
                </div>
                <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold">
                  <span className="hidden sm:inline">{choferesSinCerrarExpanded ? 'Ocultar' : 'Ver'}</span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      choferesSinCerrarExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>
              {choferesSinCerrarExpanded && (
                <div className="px-4 pb-4 sm:px-5 sm:pb-5 pt-1 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {alertasPendientes.choferesSinCerrar.map((ch) => (
                    <div
                      key={ch.choferId}
                      className="bg-white rounded-xl border border-amber-200 p-3 flex items-center justify-between gap-2 shadow-2xs"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900 truncate">
                          {ch.nombre} {ch.apellido} <span className="text-amber-700">#{ch.numeroChofer}</span>
                        </p>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          <strong>{ch.viajesAnterioresCount}</strong> {ch.viajesAnterioresCount === 1 ? 'viaje anterior' : 'viajes anteriores'} sin cerrar
                          {ch.viajesSinCerrarCount > ch.viajesAnterioresCount ? ` (${ch.viajesSinCerrarCount} total)` : ''}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          Desde: {new Date(ch.fechaViajeMasAntiguo).toLocaleDateString('es-AR')} • Pendiente:{' '}
                          <strong className="text-amber-800">${Number(ch.totalPendiente || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}</strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('cierre');
                          handleSelectChoferCierre(ch.choferId);
                        }}
                        className="shrink-0 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        Hacer Cierre
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tarjetas Informativas Choferes (compactas 2x2 en móvil) */}
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="min-w-0 bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wide leading-snug block truncate">
                Total Recaudado
              </span>
              <span className="text-base sm:text-lg font-black text-slate-900 block mt-0.5 tabular-nums truncate">
                ${totalRecaudadoChoferes.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-slate-400 mt-0.5 block truncate">Bruto viajes cerrados</span>
            </div>

            <div className="min-w-0 bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[10px] sm:text-[11px] font-semibold text-emerald-700 uppercase tracking-wide leading-snug block truncate">
                Comisión Agencia
              </span>
              <span className="text-base sm:text-lg font-black text-emerald-700 block mt-0.5 tabular-nums truncate">
                ${totalAgenciaChoferes.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-emerald-600 mt-0.5 block truncate">20% local • 15% ≥20km</span>
            </div>

            <div className="min-w-0 bg-amber-50/70 p-3 sm:p-3.5 rounded-xl border-2 border-amber-300 shadow-xs">
              <span className="text-[10px] sm:text-[11px] font-extrabold text-amber-900 uppercase tracking-wide leading-snug flex items-center gap-1 truncate">
                <Coins className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span className="truncate">Pend. de Cobrar</span>
              </span>
              <span className="text-base sm:text-lg font-black text-amber-800 block mt-0.5 tabular-nums truncate">
                ${totalComisionesPendientesCobrar.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] font-bold text-amber-700 mt-0.5 block truncate">
                {cantidadCierresPendientesCobrar}{' '}
                {cantidadCierresPendientesCobrar === 1 ? 'cierre' : 'cierres'} sin filtro
              </span>
            </div>

            <div className="min-w-0 bg-blue-50/30 p-3 sm:p-3.5 rounded-xl border border-blue-200 shadow-xs">
              <span className="text-[10px] sm:text-[11px] font-semibold text-blue-700 uppercase tracking-wide leading-snug block truncate">
                🏦 Transf. Agencia
              </span>
              <span className="text-base sm:text-lg font-black text-blue-800 block mt-0.5 tabular-nums truncate">
                ${totalTransferenciaAgenciaChoferes.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-indigo-600 mt-0.5 block truncate">
                Propia: ${totalTransferenciaPropiaChoferes.toLocaleString('es-AR')}
              </span>
            </div>

            <div className="min-w-0 bg-purple-50/30 p-3 sm:p-3.5 rounded-xl border border-purple-200 shadow-xs">
              <span className="text-[10px] sm:text-[11px] font-semibold text-purple-700 uppercase tracking-wide leading-snug block truncate">
                🏛️ Cuenta Corriente
              </span>
              <span className="text-base sm:text-lg font-black text-purple-800 block mt-0.5 tabular-nums truncate">
                ${totalCuentaCorrienteChoferes.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-purple-600 mt-0.5 block truncate">
                {viajesSeparadosDuenio.cuentaCorriente.length}{' '}
                {viajesSeparadosDuenio.cuentaCorriente.length === 1 ? 'viaje' : 'viajes'} cta. cte.
              </span>
            </div>

            <div className="min-w-0 bg-red-50/30 p-3 sm:p-3.5 rounded-xl border border-red-200 shadow-xs">
              <span className="text-[10px] sm:text-[11px] font-semibold text-red-700 uppercase tracking-wide leading-snug block truncate">
                Pagar a Choferes
              </span>
              <span className="text-base sm:text-lg font-black text-red-700 block mt-0.5 tabular-nums truncate">
                ${totalSaldoAFavorPendienteDuenio.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
                Histórico: ${totalSaldoAFavorChoferes.toLocaleString('es-AR')}
              </span>
            </div>

            <div className="col-span-2 lg:col-span-1 min-w-0 bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[10px] sm:text-[11px] font-semibold text-indigo-700 uppercase tracking-wide leading-snug block truncate">
                Ganancia Autos
              </span>
              <span className="text-base sm:text-lg font-black text-indigo-800 block mt-0.5 tabular-nums truncate">
                ${totalGananciaPropietarioChoferes.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-indigo-600 mt-0.5 block truncate">Remanente propietarios</span>
            </div>
          </div>

          {/* Resumen por Coordinador: botones compactos para ver toda la info al entrar */}
          {resumenPorCoordinador.length > 0 && (
            <div className="bg-white rounded-2xl shadow-sm border border-teal-200 overflow-hidden">
              <div className="px-4 py-2.5 bg-teal-50/70 border-b border-teal-100 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-extrabold text-teal-900 uppercase tracking-wider">
                    Rendición por Coordinador {filterPeriodo === 'hoy' ? '• Solo Hoy' : filterPeriodo === 'ayer' ? '• Ayer' : filterPeriodo === '7dias' ? '• Últimos 7 días' : filterPeriodo === 'fecha' && filterFechaExacta ? `• ${filterFechaExacta}` : ''}
                  </h3>
                  <p className="text-[11px] text-teal-700">
                    Tocá un coordinador para ver el desglose completo y sus cierres del día.
                  </p>
                </div>
                <div className="inline-flex rounded-xl border border-teal-200 bg-white p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setFilterPeriodo('hoy')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      filterPeriodo === 'hoy' ? 'bg-teal-700 text-white' : 'text-teal-800 hover:bg-teal-50'
                    }`}
                  >
                    Solo Hoy
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterPeriodo('todos')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      filterPeriodo === 'todos' ? 'bg-teal-700 text-white' : 'text-teal-800 hover:bg-teal-50'
                    }`}
                  >
                    Todos
                  </button>
                </div>
              </div>
              <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {resumenPorCoordinador.map((c) => {
                  const coordDebeEntregar = !c.esDuenio && c.pendienteEntregarEfectivo > 0;
                  const duenioDebeReintegrarCoord = !c.esDuenio && c.pendienteEntregarEfectivo < 0;
                  const duenioDebePagarChoferes = c.pendientePagarDuenioAChoferes > 0;
                  const tieneAlgoPendiente = coordDebeEntregar || duenioDebeReintegrarCoord || duenioDebePagarChoferes;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => {
                        setCoordModalFiltro(filterPeriodo === 'hoy' ? 'hoy' : 'hoy_y_pendientes');
                        setSelectedCoordModalKey(c.key);
                      }}
                      className={`w-full text-left p-3 rounded-xl border transition-all active:scale-[0.98] flex items-center justify-between gap-3 ${
                        duenioDebeReintegrarCoord || duenioDebePagarChoferes
                          ? 'bg-rose-50/50 hover:bg-rose-50 border-rose-300'
                          : coordDebeEntregar
                          ? 'bg-amber-50/50 hover:bg-amber-50 border-amber-300'
                          : 'bg-slate-50/70 hover:bg-teal-50/60 border-slate-200 hover:border-teal-300'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-sm text-slate-900 truncate">
                            {c.nombre}
                          </span>
                          {c.esDuenio ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/80 text-slate-700">
                              Directo Dueño
                            </span>
                          ) : c.cierresPendientes > 0 || tieneAlgoPendiente ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300">
                              {c.cierresPendientes} pend. / {c.cierres}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                              Al día ✓ ({c.cierres})
                            </span>
                          )}
                        </div>

                        {c.esDuenio ? (
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-[11px] text-slate-500">Cierres propios:</span>
                            <span className="text-sm font-black text-slate-700 tabular-nums">
                              {c.cierres} {c.cierres === 1 ? 'cierre' : 'cierres'}
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <div className="flex items-baseline gap-1.5 flex-wrap">
                              <span className="text-[11px] text-slate-600 font-medium">
                                {coordDebeEntregar
                                  ? 'Coord. entrega al Dueño:'
                                  : duenioDebeReintegrarCoord
                                  ? 'Dueño reintegra al Coord.:'
                                  : 'Caja del Coord.:'}
                              </span>
                              <span
                                className={`text-sm font-black tabular-nums ${
                                  coordDebeEntregar
                                    ? 'text-amber-800'
                                    : duenioDebeReintegrarCoord
                                    ? 'text-rose-700'
                                    : 'text-emerald-700'
                                }`}
                              >
                                {coordDebeEntregar
                                  ? `$${c.pendienteEntregarEfectivo.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
                                  : duenioDebeReintegrarCoord
                                  ? `$${Math.abs(c.pendienteEntregarEfectivo).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
                                  : '$0,00 (Al día)'}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-500 leading-tight">
                              Cobró ${c.cobradoEfectivo.toLocaleString('es-AR', { minimumFractionDigits: 0 })} efvo.
                              {c.pagadoChoferesEfectivo > 0
                                ? ` − pagó $${c.pagadoChoferesEfectivo.toLocaleString('es-AR', { minimumFractionDigits: 0 })} a choferes`
                                : ''}
                              {c.yaEntregadoEfectivo !== 0
                                ? ` − ya rindió $${c.yaEntregadoEfectivo.toLocaleString('es-AR', { minimumFractionDigits: 0 })}`
                                : ''}
                            </p>
                          </div>
                        )}

                        {duenioDebePagarChoferes && (
                          <div className="pt-0.5 flex items-baseline gap-1.5 flex-wrap">
                            <span className="text-[11px] font-bold text-rose-700">Dueño paga a choferes:</span>
                            <span className="text-xs font-black text-rose-800 tabular-nums">
                              ${c.pendientePagarDuenioAChoferes.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 w-8 h-8 rounded-lg bg-white border border-slate-200 text-teal-700 flex items-center justify-center shadow-2xs">
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Detalle separado por Coordinador: Transferencias a Cuenta de la Remisería */}
          {viajesSeparadosDuenio.transfAgencia.length > 0 && (
            <div className="bg-white rounded-2xl shadow-sm border border-blue-200 overflow-hidden">
              <div className="px-4 py-3 bg-blue-50/70 border-b border-blue-100 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-extrabold text-blue-900 uppercase tracking-wider">
                    🏦 Transferencias a Cuenta de la Remisería — Por Coordinador ({viajesSeparadosDuenio.transfAgencia.length}{' '}
                    {viajesSeparadosDuenio.transfAgencia.length === 1 ? 'viaje' : 'viajes'})
                  </h3>
                  <p className="text-[11px] text-blue-700">
                    Total a verificar en cuenta:{' '}
                    <strong className="font-black">
                      ${viajesSeparadosDuenio.totalTransfAgencia.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTransfAgenciaDetalle((prev) => !prev)}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold transition-colors"
                >
                  {showTransfAgenciaDetalle ? 'Ocultar detalle' : 'Ver detalle'}
                </button>
              </div>
              {showTransfAgenciaDetalle && (
                <div className="divide-y divide-blue-100">
                  {viajesSeparadosDuenio.transfAgenciaPorCoordinador.map((grupo) => (
                    <div key={grupo.coordinador}>
                      <div className="px-4 py-2 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 border-b border-blue-100/80">
                        <span className="text-xs font-extrabold text-blue-950">
                          Turno / Coordinador: {grupo.coordinador}{' '}
                          <span className="font-semibold text-blue-700">
                            ({grupo.viajes.length} {grupo.viajes.length === 1 ? 'viaje' : 'viajes'})
                          </span>
                        </span>
                        <span className="text-xs font-black text-blue-800">
                          Subtotal: ${grupo.total.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="overflow-x-auto max-h-64 overflow-y-auto">
                        <table className="min-w-full divide-y divide-slate-200 text-xs">
                          <thead className="bg-slate-50 sticky top-0">
                            <tr>
                              <th className="px-4 py-2 text-left font-semibold text-slate-600">Fecha / Hora</th>
                              <th className="px-3 py-2 text-left font-semibold text-slate-600">Chofer</th>
                              <th className="px-3 py-2 text-left font-semibold text-slate-600">Pasajero / Cliente</th>
                              <th className="px-3 py-2 text-left font-semibold text-slate-600">Recorrido</th>
                              <th className="px-4 py-2 text-right font-semibold text-blue-700">Importe</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {grupo.viajes.map((v) => (
                              <tr key={v.id} className="hover:bg-blue-50/40">
                                <td className="px-4 py-2 whitespace-nowrap text-slate-600">
                                  {new Date(v.fecha).toLocaleDateString('es-AR')}{' '}
                                  {new Date(v.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap font-semibold text-slate-800">{v.chofer}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-slate-700">{v.titular}</td>
                                <td className="px-3 py-2 text-slate-700 max-w-[260px] truncate" title={`${v.origen} → ${v.destino}`}>
                                  <span className="font-semibold">{v.origen}</span> → {v.destino}
                                </td>
                                <td className="px-4 py-2 whitespace-nowrap text-right font-black text-blue-800">
                                  ${v.importe.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                  <div className="px-4 py-2.5 bg-blue-50/80 flex items-center justify-between text-xs font-black text-blue-900">
                    <span className="uppercase text-[11px]">Total General Transferencias Cuenta Remisería</span>
                    <span>
                      ${viajesSeparadosDuenio.totalTransfAgencia.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Detalle separado por Coordinador: Viajes con Cuenta Corriente */}
          {viajesSeparadosDuenio.cuentaCorriente.length > 0 && (
            <div className="bg-white rounded-2xl shadow-sm border border-purple-200 overflow-hidden">
              <div className="px-4 py-3 bg-purple-50/70 border-b border-purple-100 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-extrabold text-purple-900 uppercase tracking-wider">
                    🏛️ Viajes con Cuenta Corriente — Por Coordinador ({viajesSeparadosDuenio.cuentaCorriente.length}{' '}
                    {viajesSeparadosDuenio.cuentaCorriente.length === 1 ? 'viaje' : 'viajes'})
                  </h3>
                  <p className="text-[11px] text-purple-700">
                    Total Cuenta Corriente:{' '}
                    <strong className="font-black">
                      ${viajesSeparadosDuenio.totalCuentaCorriente.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCuentaCorrienteDetalle((prev) => !prev)}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-purple-50 text-purple-700 border border-purple-200 text-xs font-bold transition-colors"
                >
                  {showCuentaCorrienteDetalle ? 'Ocultar detalle' : 'Ver detalle'}
                </button>
              </div>
              {showCuentaCorrienteDetalle && (
                <div className="divide-y divide-purple-100">
                  {viajesSeparadosDuenio.cuentaCorrientePorCoordinador.map((grupo) => (
                    <div key={grupo.coordinador}>
                      <div className="px-4 py-2 bg-purple-50/40 flex flex-wrap items-center justify-between gap-2 border-b border-purple-100/80">
                        <span className="text-xs font-extrabold text-purple-950">
                          Turno / Coordinador: {grupo.coordinador}{' '}
                          <span className="font-semibold text-purple-700">
                            ({grupo.viajes.length} {grupo.viajes.length === 1 ? 'viaje' : 'viajes'})
                          </span>
                        </span>
                        <span className="text-xs font-black text-purple-800">
                          Subtotal: ${grupo.total.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="overflow-x-auto max-h-64 overflow-y-auto">
                        <table className="min-w-full divide-y divide-slate-200 text-xs">
                          <thead className="bg-slate-50 sticky top-0">
                            <tr>
                              <th className="px-4 py-2 text-left font-semibold text-slate-600">Fecha / Hora</th>
                              <th className="px-3 py-2 text-left font-semibold text-slate-600">Chofer</th>
                              <th className="px-3 py-2 text-left font-semibold text-purple-800">Titular Cta. Cte. / Empresa</th>
                              <th className="px-3 py-2 text-left font-semibold text-slate-600">Recorrido</th>
                              <th className="px-3 py-2 text-right font-semibold text-slate-600">Km</th>
                              <th className="px-4 py-2 text-right font-semibold text-purple-800">Importe</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {grupo.viajes.map((v) => (
                              <tr key={v.id} className="hover:bg-purple-50/40">
                                <td className="px-4 py-2 whitespace-nowrap text-slate-600">
                                  {new Date(v.fecha).toLocaleDateString('es-AR')}{' '}
                                  {new Date(v.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap font-semibold text-slate-800">{v.chofer}</td>
                                <td className="px-3 py-2 whitespace-nowrap font-bold text-purple-900">{v.titular}</td>
                                <td className="px-3 py-2 text-slate-700 max-w-[260px] truncate" title={`${v.origen} → ${v.destino}`}>
                                  <span className="font-semibold">{v.origen}</span> → {v.destino}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap text-right text-slate-500">
                                  {v.km.toFixed(1)} km
                                </td>
                                <td className="px-4 py-2 whitespace-nowrap text-right font-black text-purple-900">
                                  ${v.importe.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                  <div className="px-4 py-2.5 bg-purple-50/80 flex items-center justify-between text-xs font-black text-purple-900">
                    <span className="uppercase text-[11px]">Total General Viajes con Cuenta Corriente</span>
                    <span>
                      ${viajesSeparadosDuenio.totalCuentaCorriente.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Buscador, Filtros y Botón PDF */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
              <div className="relative max-w-md flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Buscar por chofer o coordinador..."
                  className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-transparent text-xs sm:text-sm bg-white"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
              <select
                value={filterPeriodo}
                onChange={(e) => {
                  const val = e.target.value as any;
                  setFilterPeriodo(val);
                  if (val === 'fecha' && !filterFechaExacta) {
                    setFilterFechaExacta(toArgDateKey(new Date()));
                  }
                }}
                className="w-full sm:max-w-[165px] px-3 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary-500 text-xs sm:text-sm bg-white cursor-pointer text-slate-700 font-medium"
              >
                <option value="todos">Todas las fechas</option>
                <option value="hoy">Cierres de Hoy</option>
                <option value="ayer">Cierres de Ayer</option>
                <option value="7dias">Últimos 7 días</option>
                <option value="fecha">Elegir día…</option>
              </select>
              {filterPeriodo === 'fecha' && (
                <input
                  type="date"
                  value={filterFechaExacta}
                  onChange={(e) => setFilterFechaExacta(e.target.value)}
                  className="w-full sm:w-auto px-3 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary-500 text-xs sm:text-sm bg-white text-slate-700"
                />
              )}
              <select
                value={filterTipo}
                onChange={(e) => setFilterTipo(e.target.value as any)}
                className="w-full sm:max-w-[200px] px-3 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary-500 text-xs sm:text-sm bg-white cursor-pointer text-slate-700"
              >
                <option value="all">Todas las condiciones</option>
                <option value="propietario">Chofer Propietario (Auto Propio)</option>
                <option value="comisionista">Chofer con Auto Asignado</option>
              </select>
              <select
                value={filterRecepcion}
                onChange={(e) => setFilterRecepcion(e.target.value as any)}
                className="w-full sm:max-w-[190px] px-3 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary-500 text-xs sm:text-sm bg-white cursor-pointer text-slate-700"
              >
                <option value="all">Todos los cobros</option>
                <option value="pendiente">Pendiente de recibir</option>
                <option value="recibido">Dinero recibido</option>
              </select>
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setVistaCierres('por_chofer')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    vistaCierres === 'por_chofer'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Por Chofer
                </button>
                <button
                  type="button"
                  onClick={() => setVistaCierres('cronologico')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    vistaCierres === 'cronologico'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cronológico
                </button>
              </div>
              <button
                type="button"
                onClick={handleDescargarPdfCierres}
                disabled={generandoPdf || filteredLiquidaciones.length === 0}
                className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold text-xs shadow-xs active:scale-95 transition-all shrink-0"
              >
                <Download className="w-4 h-4" />
                {generandoPdf ? 'Generando...' : 'Descargar PDF'}
              </button>
            </div>

            {/* Leyenda de semáforo de estados */}
            <div className="px-4 py-2.5 border-b border-slate-100 bg-white flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="text-slate-500 uppercase tracking-wider text-[10px] mr-1">Semáforo:</span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-100 text-red-800 border border-red-300">
                <span className="w-2 h-2 rounded-full bg-red-600" />
                Debe pagar al chofer ({filteredLiquidaciones.filter((l) => getEstadoFinancieroLiq(l).tipo === 'PAGAR_CHOFER').length})
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                Chofer debe al dueño ({filteredLiquidaciones.filter((l) => getEstadoFinancieroLiq(l).tipo === 'COBRAR_CHOFER').length})
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                <span className="w-2 h-2 rounded-full bg-emerald-600" />
                OK / Saldado ({filteredLiquidaciones.filter((l) => getEstadoFinancieroLiq(l).tipo === 'OK').length})
              </span>
            </div>

            {loading ? (
              <div className="text-center py-16">
                <div className="loading-spinner border-primary-500 mx-auto"></div>
                <p className="mt-4 text-slate-500 text-xs">Cargando rendiciones...</p>
              </div>
            ) : filteredLiquidaciones.length === 0 ? (
              <div className="text-center py-16">
                <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h3 className="text-base font-semibold text-slate-800 mb-1">Sin registros</h3>
                <p className="text-xs text-slate-500">No se encontraron liquidaciones para el filtro actual.</p>
              </div>
            ) : vistaCierres === 'por_chofer' ? (
              <div className="p-3 sm:p-4 space-y-2.5 bg-slate-50/40">
                {cierresAgrupadosPorChofer.map((grupo) => {
                  const isExpanded = Boolean(expandedChoferIds[grupo.choferId]);
                  const pendientesIds = grupo.cierres.filter((c) => !c.dineroRecibido).map((c) => c.id);
                  const seleccionadosDelGrupo = pendientesIds.filter((id) => selectedLiqIds[id]);
                  return (
                    <div
                      key={grupo.choferId}
                      className={`rounded-2xl border overflow-hidden bg-white shadow-2xs ${
                        grupo.pendientesCount > 0 ? 'border-amber-300' : 'border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedChoferIds((prev) => ({
                            ...prev,
                            [grupo.choferId]: !prev[grupo.choferId],
                          }))
                        }
                        className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-3 transition-colors ${
                          grupo.pendientesCount > 0
                            ? 'bg-amber-50/50 hover:bg-amber-50'
                            : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-sm text-slate-900 truncate">
                              {grupo.nombreCompleto}
                            </span>
                            {grupo.numeroChofer && (
                              <span className="text-xs font-bold text-slate-500">#{grupo.numeroChofer}</span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                grupo.esPropietario
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-blue-50 text-blue-700 border border-blue-200'
                              }`}
                            >
                              {grupo.esPropietario ? 'Propietario' : 'Comisionista'}
                            </span>
                            {grupo.pendientesCount > 0 ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300">
                                {grupo.pendientesCount} {grupo.pendientesCount === 1 ? 'pendiente' : 'pendientes'} / {grupo.cierres.length}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                                Al día ✓ ({grupo.cierres.length})
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                            <span>
                              Recaudado: <strong className="text-slate-900">${grupo.totalRecaudado.toLocaleString('es-AR')}</strong>
                            </span>
                            <span>
                              Agencia: <strong className="text-emerald-700">${grupo.totalComisionAgencia.toLocaleString('es-AR')}</strong>
                            </span>
                            {grupo.totalPendienteCobrar > 0 && (
                              <span className="text-amber-800 font-bold">
                                Pend. cobrar: ${grupo.totalPendienteCobrar.toLocaleString('es-AR')}
                              </span>
                            )}
                            {grupo.totalPendientePagar > 0 && (
                              <span className="text-red-700 font-bold">
                                Pend. pagar: ${grupo.totalPendientePagar.toLocaleString('es-AR')}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-600 flex items-center justify-center">
                          {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-slate-200 divide-y divide-slate-100">
                          {pendientesIds.length > 1 && (
                            <div className="px-3.5 py-2 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  const allSelected = seleccionadosDelGrupo.length === pendientesIds.length;
                                  setSelectedLiqIds((prev) => {
                                    const next = { ...prev };
                                    pendientesIds.forEach((id) => {
                                      if (allSelected) delete next[id];
                                      else next[id] = true;
                                    });
                                    return next;
                                  });
                                }}
                                className="text-xs font-bold text-slate-700 hover:text-slate-900 flex items-center gap-1.5"
                              >
                                {seleccionadosDelGrupo.length === pendientesIds.length ? (
                                  <CheckSquare className="w-4 h-4 text-primary-600" />
                                ) : (
                                  <Square className="w-4 h-4 text-slate-400" />
                                )}
                                {seleccionadosDelGrupo.length === pendientesIds.length
                                  ? 'Deseleccionar pendientes'
                                  : `Seleccionar los ${pendientesIds.length} pendientes`}
                              </button>
                              {seleccionadosDelGrupo.length > 0 && (
                                <button
                                  type="button"
                                  disabled={submittingBatchRecepcion}
                                  onClick={() => handleMarcarSeleccionadosRecibidos(seleccionadosDelGrupo)}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-50"
                                >
                                  {submittingBatchRecepcion
                                    ? 'Guardando...'
                                    : `Marcar ${seleccionadosDelGrupo.length} como recibidos`}
                                </button>
                              )}
                            </div>
                          )}

                          {grupo.cierres.map((liq) => {
                            const estado = getEstadoFinancieroLiq(liq);
                            const checked = Boolean(selectedLiqIds[liq.id]);
                            const creadorNombre =
                              liq.coordinador?.coordinador?.nombre ||
                              liq.coordinador?.duenio?.nombre ||
                              liq.coordinador?.email ||
                              'N/A';
                            return (
                              <div
                                key={liq.id}
                                className={`px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${estado.cardClass}`}
                              >
                                <div className="flex items-start gap-2.5 min-w-0">
                                  {!liq.dineroRecibido && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSelectedLiqIds((prev) => ({
                                          ...prev,
                                          [liq.id]: !prev[liq.id],
                                        }))
                                      }
                                      className="mt-0.5 text-slate-500 hover:text-primary-600 shrink-0"
                                      title="Seleccionar cierre"
                                    >
                                      {checked ? (
                                        <CheckSquare className="w-4 h-4 text-primary-600" />
                                      ) : (
                                        <Square className="w-4 h-4" />
                                      )}
                                    </button>
                                  )}
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-bold text-xs text-slate-900">
                                        {new Date(liq.fecha).toLocaleDateString('es-AR')} •{' '}
                                        {new Date(liq.fecha).toLocaleTimeString('es-AR', {
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })}{' '}
                                        hs
                                      </span>
                                      <span
                                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${estado.badgeClass}`}
                                      >
                                        {estado.label}
                                      </span>
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                                      <span>
                                        Recaudado: <strong>${(liq.totalRecaudado || 0).toLocaleString('es-AR')}</strong>
                                      </span>
                                      <span>
                                        Agencia: <strong className="text-emerald-700">${(liq.comisionAgencia || 0).toLocaleString('es-AR')}</strong>
                                      </span>
                                      <span>
                                        {liq.saldoAFavorChofer > 0 ? (
                                          <>
                                            A favor chofer: <strong className="text-red-700">${liq.saldoAFavorChofer.toLocaleString('es-AR')}</strong>
                                          </>
                                        ) : (
                                          <>
                                            A rendir: <strong>${(liq.montoARendirChofer || 0).toLocaleString('es-AR')}</strong>
                                          </>
                                        )}
                                      </span>
                                      <span className="text-slate-400">Coord: {creadorNombre}</span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDetalleViajesFiltro('TODOS');
                                      setDetalleViajesModalLiq(liq);
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] font-bold flex items-center gap-1"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    Viajes ({liq.viajes?.length || 0})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openRecepcionModal(liq)}
                                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                                      liq.dineroRecibido
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                        : 'bg-amber-600 hover:bg-amber-700 text-white'
                                    }`}
                                  >
                                    {liq.dineroRecibido ? 'Recibido ✓' : 'Recepcionar'}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                {/* VISTA MÓVIL (CARDS) */}
                <div className="block md:hidden divide-y divide-slate-100">
                  {filteredLiquidaciones.map((liq) => {
                    const creadorNombre =
                      liq.coordinador?.coordinador?.nombre ||
                      liq.coordinador?.duenio?.nombre ||
                      liq.coordinador?.email ||
                      'N/A';
                    return (
                      <div key={liq.id} className={`p-4 space-y-3 ${getEstadoFinancieroLiq(liq).cardClass}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="font-bold text-slate-900 text-sm">
                              {liq.chofer?.nombre} {liq.chofer?.apellido}
                            </h4>
                            <span
                              className={`inline-flex mt-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${getEstadoFinancieroLiq(liq).badgeClass}`}
                            >
                              {getEstadoFinancieroLiq(liq).label}
                            </span>
                            <p className="text-[11px] text-slate-400">
                              {new Date(liq.fecha).toLocaleDateString('es-AR')} •{' '}
                              {new Date(liq.fecha).toLocaleTimeString('es-AR', {
                                hour: '2-digit',
                                minute: '2-digit'
                              })}{' '}
                              hs
                            </p>
                          </div>
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                              liq.chofer?.esPropietario
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-blue-50 text-blue-700 border border-blue-200'
                            }`}
                          >
                            {liq.chofer?.esPropietario ? 'Auto Propio' : 'Auto Agencia'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                          <div>
                            <span className="text-[10px] text-slate-400 font-medium block">Recaudado</span>
                            <span className="text-sm font-black text-slate-900 block">
                              ${liq.totalRecaudado.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                            </span>
                            {(getTransferenciasLiq(liq).agencia > 0 || getCuentaCorrienteLiq(liq) > 0) && (
                              <div className="flex flex-wrap gap-1 mt-0.5">
                                {getTransferenciasLiq(liq).agencia > 0 && (
                                  <span className="text-[10px] font-bold text-blue-700">
                                    TrAg: ${getTransferenciasLiq(liq).agencia.toLocaleString('es-AR')}
                                  </span>
                                )}
                                {getCuentaCorrienteLiq(liq) > 0 && (
                                  <span className="text-[10px] font-bold text-purple-700">
                                    CC: ${getCuentaCorrienteLiq(liq).toLocaleString('es-AR')}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          <div>
                            <span className="text-[10px] text-emerald-600 font-medium block">Agencia</span>
                            <span className="text-sm font-black text-emerald-700 block">
                              ${liq.comisionAgencia.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                          <div className="pt-1 border-t border-slate-200/50">
                            <span className="text-[10px] text-slate-400 block">Rendición / Pago</span>
                            <div className="mt-0.5">{renderPagoBadge(liq)}</div>
                          </div>
                          <div className="pt-1 border-t border-slate-200/50">
                            <span className="text-[10px] text-slate-400 block">Ganancia Auto</span>
                            <span className="font-semibold text-purple-700">
                              ${liq.gananciaPropietario.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>
                            Operador: <strong className="text-slate-600 font-medium">{creadorNombre}</strong>
                          </span>
                          {liq.observaciones && (
                            <span className="truncate max-w-[140px] italic">&quot;{liq.observaciones}&quot;</span>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                          {liq.dineroRecibido ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                              <CheckCircle className="w-3.5 h-3.5" />
                              {liq.saldoAFavorChofer > 0 ? 'Pagado' : 'Recibido'} • {getMetodoEntregaLabel(liq.metodoEntregaDuenio)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold">
                              <Clock className="w-3.5 h-3.5" />
                              {liq.saldoAFavorChofer > 0 && liq.quienPagaSaldoAFavor === 'PENDIENTE_DUENIO'
                                ? 'Pendiente de pago'
                                : 'Pendiente de entrega'}
                            </span>
                          )}
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setDetalleViajesFiltro('TODOS');
                                setDetalleViajesModalLiq(liq);
                              }}
                              className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Viajes ({liq.viajes?.length || 0})
                            </button>
                            <button
                              type="button"
                              onClick={() => openRecepcionModal(liq)}
                              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all active:scale-95 ${
                                liq.dineroRecibido
                                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                  : getEstadoFinancieroLiq(liq).tipo === 'PAGAR_CHOFER'
                                  ? 'bg-red-600 hover:bg-red-700 text-white shadow-xs'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                              }`}
                            >
                              {liq.dineroRecibido
                                ? 'Editar'
                                : liq.saldoAFavorChofer > 0 && liq.quienPagaSaldoAFavor === 'PENDIENTE_DUENIO'
                                ? 'Marcar Pagado'
                                : 'Marcar Recibido'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* VISTA ESCRITORIO (TABLA — sin columna de Combustible) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50/80">
                      <tr>
                        <th className="px-4 py-3.5 text-left font-semibold text-slate-500 uppercase tracking-wider">
                          Fecha / Hora
                        </th>
                        <th className="px-4 py-3.5 text-left font-semibold text-slate-500 uppercase tracking-wider">
                          Chofer
                        </th>
                        <th className="px-4 py-3.5 text-left font-semibold text-slate-500 uppercase tracking-wider">
                          Operador
                        </th>
                        <th className="px-4 py-3.5 text-right font-semibold text-slate-500 uppercase tracking-wider">
                          Recaudado
                        </th>
                        <th className="px-4 py-3.5 text-right font-semibold text-slate-500 uppercase tracking-wider">
                          Agencia
                        </th>
                        <th className="px-4 py-3.5 text-left font-semibold text-slate-500 uppercase tracking-wider">
                          Rendición / Pago
                        </th>
                        <th className="px-4 py-3.5 text-right font-semibold text-slate-500 uppercase tracking-wider">
                          Ganancia Auto
                        </th>
                        <th className="px-4 py-3.5 text-left font-semibold text-slate-500 uppercase tracking-wider">
                          Notas
                        </th>
                        <th className="px-4 py-3.5 text-center font-semibold text-slate-500 uppercase tracking-wider">
                          Control Dueño
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-slate-100">
                      {filteredLiquidaciones.map((liq) => {
                        const creadorNombre =
                          liq.coordinador?.coordinador?.nombre ||
                          liq.coordinador?.duenio?.nombre ||
                          liq.coordinador?.email ||
                          'N/A';
                        const estFin = getEstadoFinancieroLiq(liq);
                        return (
                          <tr key={liq.id} className={`${estFin.rowClass} transition-colors text-slate-700`}>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <span className="font-semibold text-slate-900 block">
                                {new Date(liq.fecha).toLocaleDateString('es-AR')}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                {new Date(liq.fecha).toLocaleTimeString('es-AR', {
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })}{' '}
                                hs
                              </span>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <div className="font-bold text-slate-900">
                                {liq.chofer?.nombre} {liq.chofer?.apellido}
                              </div>
                              <div className="flex items-center gap-1 mt-0.5">
                                <span
                                  className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    liq.chofer?.esPropietario
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-blue-50 text-blue-700 border border-blue-200'
                                  }`}
                                >
                                  {liq.chofer?.esPropietario ? 'Auto Propio' : 'Auto Agencia'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetalleViajesFiltro('TODOS');
                                    setDetalleViajesModalLiq(liq);
                                  }}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 hover:bg-blue-100 text-blue-700 border border-slate-200 cursor-pointer"
                                  title="Ver listado completo de viajes"
                                >
                                  <Eye className="w-3 h-3" />
                                  {liq.viajes?.length || 0} viajes
                                </button>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <span className="font-medium text-slate-800 block">{creadorNombre}</span>
                              <span className="text-[10px] text-slate-400">{liq.coordinador?.email}</span>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap text-right">
                              <span className="font-black text-slate-900 block">
                                ${liq.totalRecaudado.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                              </span>
                              <div className="flex flex-wrap justify-end gap-1 mt-0.5 text-[10px]">
                                {getTransferenciasLiq(liq).agencia > 0 && (
                                  <span className="px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 font-bold border border-blue-100">
                                    TrAg: ${getTransferenciasLiq(liq).agencia.toLocaleString('es-AR')}
                                  </span>
                                )}
                                {getTransferenciasLiq(liq).propia > 0 && (
                                  <span className="px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 font-semibold border border-indigo-100">
                                    TrPr: ${getTransferenciasLiq(liq).propia.toLocaleString('es-AR')}
                                  </span>
                                )}
                                {getCuentaCorrienteLiq(liq) > 0 && (
                                  <span className="px-1.5 py-0.2 rounded bg-purple-50 text-purple-800 font-bold border border-purple-200">
                                    CC: ${getCuentaCorrienteLiq(liq).toLocaleString('es-AR')}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap text-right font-bold text-emerald-700 bg-emerald-50/20">
                              ${liq.comisionAgencia.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              {renderPagoBadge(liq)}
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap text-right font-bold text-purple-700">
                              ${liq.gananciaPropietario.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-3.5 text-[11px] text-slate-500 max-w-[160px] truncate">
                              {liq.observaciones || <span className="text-slate-300 italic">-</span>}
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap text-center">
                              <div className="flex flex-col items-center gap-1">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${estFin.badgeClass}`}
                                >
                                  {estFin.label}
                                </span>
                                {liq.dineroRecibido ? (
                                  <div className="inline-flex items-center gap-1">
                                    <span
                                      title={liq.notasRecepcion || undefined}
                                      className="text-[10px] font-semibold text-emerald-700"
                                    >
                                      {getMetodoEntregaLabel(liq.metodoEntregaDuenio)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => openRecepcionModal(liq)}
                                      title="Editar"
                                      className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                                    >
                                      <Edit2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openRecepcionModal(liq)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-white text-[10px] font-bold shadow-xs active:scale-95 transition-all ${
                                      estFin.tipo === 'PAGAR_CHOFER'
                                        ? 'bg-red-600 hover:bg-red-700'
                                        : estFin.tipo === 'COBRAR_CHOFER'
                                        ? 'bg-amber-600 hover:bg-amber-700'
                                        : 'bg-emerald-600 hover:bg-emerald-700'
                                    }`}
                                  >
                                    <CheckCircle className="w-3 h-3" />
                                    {estFin.tipo === 'PAGAR_CHOFER' ? 'Marcar Pagado' : 'Marcar Recibido'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* PESTAÑA 2: LIQUIDACIÓN A PROPIETARIOS DE VEHÍCULOS */}
      {/* ========================================================= */}
      {activeTab === 'propietarios' && (
        <div className="space-y-6 animate-in fade-in duration-200 print:hidden">
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-100 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Car className="w-5 h-5 text-primary-600" />
                  Liquidación por Propietario de Flota
                </h3>
                <p className="text-xs text-slate-500">
                  Seleccioná al titular y marcá los vehículos que querés incluir para liquidar su ganancia (50% local / 55% larga distancia).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={openNuevoPropietarioModal}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm active:scale-95 transition-all"
                >
                  <Plus className="w-4 h-4" />
                  Nuevo Propietario
                </button>
                <button
                  onClick={() => setShowPdfModal(true)}
                  disabled={liquidacionesPropietario.length === 0}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold text-xs shadow-md shadow-primary-500/20 active:scale-95 transition-all"
                >
                  <Printer className="w-4 h-4" />
                  Generar Liquidación en PDF
                </button>
              </div>
            </div>

            {/* Selector de Propietario y Período */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  1. Seleccionar Dueño / Propietario
                </label>
                {listaPropietarios.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No hay propietarios cargados en vehículos.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {listaPropietarios.map((prop) => (
                      <button
                        key={prop.nombre}
                        type="button"
                        onClick={() => setSelectedPropietario(prop.nombre)}
                        className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                          selectedPropietario === prop.nombre
                            ? 'bg-primary-600 text-white border-primary-600 shadow-sm'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <span>{prop.nombre}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                            selectedPropietario === prop.nombre
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {prop.cantidad} {prop.cantidad === 1 ? 'auto' : 'autos'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {propietarioSeleccionadoObj && (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-3 text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-emerald-600" />
                        <strong className="text-slate-800">WhatsApp:</strong>{' '}
                        {propietarioSeleccionadoObj.whatsapp || <span className="text-slate-400 italic">Sin cargar</span>}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Mail className="w-3.5 h-3.5 text-blue-600" />
                        <strong className="text-slate-800">Email:</strong>{' '}
                        {propietarioSeleccionadoObj.email || <span className="text-slate-400 italic">Sin cargar</span>}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={openEditarPropietarioModal}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold text-[11px] transition-colors"
                    >
                      <Edit2 className="w-3 h-3" />
                      Editar contacto / autos
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  2. Período a Liquidar
                </label>
                <div className="flex bg-slate-100 p-1 rounded-xl">
                  {(['hoy', 'semana', 'mes', 'todos'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPeriodoPropietario(p)}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-semibold capitalize transition-all ${
                        periodoPropietario === p
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {p === 'hoy'
                        ? 'Hoy'
                        : p === 'semana'
                        ? 'Esta Semana'
                        : p === 'mes'
                        ? 'Este Mes'
                        : 'Historial'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Selector de Vehículos del Propietario */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  3. Vehículos a Incluir ({selectedVehiculoIds.length} de {vehiculosDelPropietario.length} seleccionados)
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={selectAllVehiculos}
                    className="text-[11px] font-bold text-primary-600 hover:text-primary-700"
                  >
                    Seleccionar todos
                  </button>
                  <span className="text-slate-300">•</span>
                  <button
                    type="button"
                    onClick={deselectAllVehiculos}
                    className="text-[11px] font-bold text-slate-500 hover:text-slate-700"
                  >
                    Desmarcar
                  </button>
                </div>
              </div>

              {vehiculosDelPropietario.length === 0 ? (
                <div className="p-4 bg-slate-50 rounded-xl text-center text-xs text-slate-500">
                  El propietario seleccionado no tiene vehículos asociados.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {vehiculosDelPropietario.map((v) => {
                    const isSelected = selectedVehiculoIds.includes(v.id);
                    return (
                      <div
                        key={v.id}
                        onClick={() => toggleVehiculoSelection(v.id)}
                        className={`p-3 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                          isSelected
                            ? 'bg-primary-50/50 border-primary-300 shadow-xs'
                            : 'bg-white border-slate-200 opacity-60 hover:opacity-100'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          {isSelected ? (
                            <CheckSquare className="w-5 h-5 text-primary-600 shrink-0" />
                          ) : (
                            <Square className="w-5 h-5 text-slate-400 shrink-0" />
                          )}
                          <div>
                            <span className="font-bold text-slate-900 text-xs block">{v.patente}</span>
                            <span className="text-[11px] text-slate-500 block">
                              {v.marca} {v.modelo} ({v.anio})
                            </span>
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            v.estado === 'ACTIVO'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {v.estado}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* TARJETAS DE LIQUIDACIÓN FINANCIERA (compactas en móvil) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase tracking-wide block truncate">
                Total Bruto (100%)
              </span>
              <span className="text-base sm:text-lg font-black text-slate-900 block mt-0.5 tabular-nums truncate">
                ${propFinanzas.totalBruto.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5 truncate">Recaudación flota</span>
            </div>

            <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[10px] sm:text-[11px] font-semibold text-emerald-700 uppercase tracking-wide block truncate">
                Remisería (15%/20%)
              </span>
              <span className="text-base sm:text-lg font-black text-emerald-700 block mt-0.5 tabular-nums truncate">
                ${propFinanzas.comisionAgencia.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-emerald-600 block mt-0.5 truncate">Comisión de base</span>
            </div>

            <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <span className="text-[10px] sm:text-[11px] font-semibold text-blue-700 uppercase tracking-wide block truncate">
                Choferes (30%)
              </span>
              <span className="text-base sm:text-lg font-black text-blue-700 block mt-0.5 tabular-nums truncate">
                ${propFinanzas.pagoChofer.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-blue-600 block mt-0.5 truncate">Recaudación diaria</span>
            </div>

            <div className="bg-gradient-to-br from-indigo-900 to-slate-900 text-white p-3 sm:p-3.5 rounded-xl shadow-md border border-indigo-800">
              <span className="text-[10px] sm:text-[11px] font-bold text-indigo-300 uppercase tracking-wide block truncate">
                Neto Dueño (50%/55%)
              </span>
              <span className="text-base sm:text-lg font-black text-white block mt-0.5 tabular-nums truncate">
                ${propFinanzas.totalNetoPropietario.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-indigo-200 block mt-0.5 truncate">A pagar al propietario</span>
            </div>
          </div>

          {/* Listado de Liquidaciones de los autos seleccionados (sin Combustible) */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  Detalle de Rendiciones Asociadas ({liquidacionesPropietario.length})
                </h4>
                <p className="text-xs text-slate-500">
                  Viajes y jornadas computadas para los vehículos seleccionados.
                </p>
              </div>
            </div>

            {liquidacionesPropietario.length === 0 ? (
              <div className="text-center py-12">
                <Car className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p className="text-xs text-slate-500">
                  No hay viajes registrados para estos vehículos en el período seleccionado.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50/80">
                    <tr>
                      <th className="px-5 py-3 text-left font-semibold text-slate-500 uppercase">Fecha</th>
                      <th className="px-5 py-3 text-left font-semibold text-slate-500 uppercase">Vehículo</th>
                      <th className="px-5 py-3 text-left font-semibold text-slate-500 uppercase">Chofer</th>
                      <th className="px-5 py-3 text-right font-semibold text-slate-500 uppercase">Bruto (100%)</th>
                      <th className="px-5 py-3 text-right font-semibold text-slate-500 uppercase">Agencia</th>
                      <th className="px-5 py-3 text-right font-semibold text-slate-500 uppercase">Chofer (30%)</th>
                      <th className="px-5 py-3 text-right font-semibold text-slate-500 uppercase">Neto Dueño</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-slate-100">
                    {liquidacionesPropietario.map((liq) => {
                      const veh = liq.chofer?.vehiculo || liq.viajes?.[0]?.vehiculo;
                      const bruto = liq.totalRecaudado || 0;
                      const ag = liq.comisionAgencia || 0;
                      const ch = liq.comisionChofer || 0;
                      const neto = liq.gananciaPropietario || 0;

                      return (
                        <tr key={liq.id} className="hover:bg-slate-50/50 text-slate-700">
                          <td className="px-5 py-3 whitespace-nowrap">
                            <span className="font-semibold text-slate-900 block">
                              {new Date(liq.fecha).toLocaleDateString('es-AR')}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {new Date(liq.fecha).toLocaleTimeString('es-AR', {
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                            </span>
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap">
                            <span className="font-bold text-slate-900 block">{veh?.patente || 'S/D'}</span>
                            <span className="text-[10px] text-slate-400">
                              {veh?.marca} {veh?.modelo}
                            </span>
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap">
                            <span className="font-medium text-slate-800 block">
                              {liq.chofer?.nombre} {liq.chofer?.apellido}
                            </span>
                            <span className="text-[10px] text-slate-400">#{liq.chofer?.numeroChofer}</span>
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap text-right font-bold text-slate-900">
                            ${bruto.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap text-right text-emerald-700 font-semibold">
                            ${ag.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap text-right text-blue-700 font-semibold">
                            ${ch.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap text-right font-black text-indigo-700 bg-indigo-50/30">
                            ${neto.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL / VISTA OFICIAL MEMBRETADA PARA PROPIETARIOS */}
      {/* ========================================================= */}
      {showPdfModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 overflow-y-auto flex items-center justify-center p-2 sm:p-4 print:p-0 print:bg-white print:static">
          <div className="relative bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden print:border-none print:shadow-none print:max-w-none">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between print:hidden">
              <div className="flex items-center gap-2">
                <Printer className="w-5 h-5 text-primary-400" />
                <span className="text-sm font-bold">Vista Previa de Liquidación Oficial</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrint}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold shadow-xs active:scale-95 transition-all"
                >
                  <Printer className="w-4 h-4" />
                  Imprimir / Descargar PDF
                </button>
                <button
                  onClick={() => setShowPdfModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-8 sm:p-12 space-y-8 bg-white text-slate-900 print:p-8">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center pb-6 border-b-2 border-slate-900 gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-black text-slate-900 uppercase tracking-tight">
                    Remises Bruno
                  </h1>
                  <p className="text-xs text-slate-600 font-semibold mt-0.5">
                    Servicio Integral de Traslados de Pasajeros y Flota Comercial
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Base Central • WhatsApp / Tel: 24 hs • Argentina
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <span className="inline-block px-3 py-1 bg-slate-100 rounded-lg text-xs font-bold text-slate-800 uppercase tracking-wider mb-1">
                    Liquidación a Propietario
                  </span>
                  <p className="text-xs text-slate-500">
                    Fecha de Emisión: <strong>{new Date().toLocaleDateString('es-AR')}</strong>
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Período:{' '}
                    <strong className="capitalize text-slate-700">
                      {periodoPropietario === 'hoy'
                        ? 'Día de Hoy'
                        : periodoPropietario === 'semana'
                        ? 'Semana en Curso'
                        : periodoPropietario === 'mes'
                        ? 'Mes en Curso'
                        : 'Histórico Completo'}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div>
                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                    Titular / Propietario
                  </span>
                  <span className="text-base font-black text-slate-900 block mt-0.5">
                    {selectedPropietario}
                  </span>
                  <span className="text-[11px] text-slate-600 mt-0.5 block">
                    Condición: Dueño de Vehículo / Inversor de Flota
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                    Vehículos Computados ({selectedVehiculoIds.length})
                  </span>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {vehiculosDelPropietario
                      .filter((v) => selectedVehiculoIds.includes(v.id))
                      .map((v) => (
                        <span
                          key={v.id}
                          className="px-2 py-0.5 bg-white border border-slate-300 rounded font-bold text-slate-800 text-[11px]"
                        >
                          {v.patente} ({v.marca} {v.modelo})
                        </span>
                      ))}
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                  Esquema de Distribución y Liquidación
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center p-3 rounded-xl border border-slate-200 bg-white">
                  <div className="p-2 border-r border-slate-100">
                    <span className="text-[10px] text-slate-400 block font-semibold">Bruto Total</span>
                    <span className="text-sm font-bold text-slate-900 block mt-0.5">
                      ${propFinanzas.totalBruto.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </span>
                    <span className="text-[9px] text-slate-400 font-medium">100% Recaudado</span>
                  </div>
                  <div className="p-2 border-r border-slate-100">
                    <span className="text-[10px] text-emerald-700 block font-semibold">Comisión Agencia</span>
                    <span className="text-sm font-bold text-emerald-700 block mt-0.5">
                      -${propFinanzas.comisionAgencia.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </span>
                    <span className="text-[9px] text-emerald-600 font-medium">20% local / 15% ≥20km</span>
                  </div>
                  <div className="p-2">
                    <span className="text-[10px] text-blue-700 block font-semibold">Paga Choferes</span>
                    <span className="text-sm font-bold text-blue-700 block mt-0.5">
                      -${propFinanzas.pagoChofer.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </span>
                    <span className="text-[9px] text-blue-600 font-medium">30% Honorarios</span>
                  </div>
                </div>

                <div className="mt-3 p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                      Total Neto a Percibir por el Propietario (50% / 55%)
                    </span>
                    <span className="text-xs text-slate-300">
                      Correspondiente a los {selectedVehiculoIds.length} vehículos seleccionados
                    </span>
                  </div>
                  <span className="text-2xl sm:text-3xl font-black text-emerald-400">
                    ${propFinanzas.totalNetoPropietario.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                  Detalle de Jornadas y Cierres Computados
                </h4>
                <table className="w-full text-left text-xs border border-slate-200 rounded-lg overflow-hidden">
                  <thead className="bg-slate-100 text-slate-700 text-[10px] uppercase font-bold">
                    <tr>
                      <th className="p-2.5">Fecha</th>
                      <th className="p-2.5">Vehículo</th>
                      <th className="p-2.5">Chofer</th>
                      <th className="p-2.5 text-right">Bruto</th>
                      <th className="p-2.5 text-right">Agencia</th>
                      <th className="p-2.5 text-right">Chofer</th>
                      <th className="p-2.5 text-right">Neto Dueño</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[11px]">
                    {liquidacionesPropietario.map((liq) => {
                      const veh = liq.chofer?.vehiculo || liq.viajes?.[0]?.vehiculo;
                      const bruto = liq.totalRecaudado || 0;
                      const ag = liq.comisionAgencia || 0;
                      const ch = liq.comisionChofer || 0;
                      const neto = liq.gananciaPropietario || 0;

                      return (
                        <tr key={liq.id}>
                          <td className="p-2.5 whitespace-nowrap">
                            {new Date(liq.fecha).toLocaleDateString('es-AR')}
                          </td>
                          <td className="p-2.5 whitespace-nowrap font-bold">
                            {veh?.patente} <span className="font-normal text-slate-500">({veh?.modelo})</span>
                          </td>
                          <td className="p-2.5 whitespace-nowrap">
                            {liq.chofer?.nombre} {liq.chofer?.apellido}
                          </td>
                          <td className="p-2.5 text-right font-semibold">
                            ${bruto.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="p-2.5 text-right text-slate-500">
                            ${ag.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="p-2.5 text-right text-slate-500">
                            ${ch.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="p-2.5 text-right font-bold text-slate-900">
                            ${neto.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="pt-12 grid grid-cols-2 gap-12 text-center text-xs text-slate-600">
                <div className="border-t border-slate-400 pt-2">
                  <p className="font-bold text-slate-900">Firma del Propietario</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Aclaración / DNI</p>
                </div>
                <div className="border-t border-slate-400 pt-2">
                  <p className="font-bold text-slate-900">Remises Bruno</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Firma y Sello de Administración</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* PESTAÑA 3: REALIZAR CIERRE DE CAJA A UN CHOFER (DUEÑO) */}
      {/* ========================================================= */}
      {activeTab === 'cierre' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-in fade-in duration-200 print:hidden">
          <div className="lg:col-span-1 space-y-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <User className="w-5 h-5 text-emerald-600" />
                Seleccionar Chofer
              </h3>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">Chofer Activo</label>
                <select
                  value={cierreChoferId}
                  onChange={(e) => handleSelectChoferCierre(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-medium text-slate-800 bg-white focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">-- Elegir un chofer --</option>
                  {choferesList.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.nombre} {ch.apellido} (#{ch.numeroChofer}) {ch.esFranquero ? '[Franquero] ' : ''}
                      {ch.esPropietario ? '[Propietario]' : '[Comisionista]'}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {cierrePendingData && (
              <form
                onSubmit={handleSubmitCierreDuenio}
                className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4"
              >
                <h3 className="text-base font-bold text-slate-900">Parámetros del Cierre</h3>

                {!cierrePendingData.chofer.esPropietario && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Combustible / GNC ($)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={cierreCombustible}
                      onChange={(e) => setCierreCombustible(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold text-slate-800"
                    />
                  </div>
                )}

                {cierrePendingData.viajes.length > 0 && cierreCalculos.saldoAFavorChofer > 0 && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                    <div className="flex justify-between text-xs font-bold text-amber-900">
                      <span>Saldo a favor del chofer</span>
                      <span>${cierreCalculos.saldoAFavorChofer.toLocaleString('es-AR', { minimumFractionDigits: 2 })}</span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCierreQuienPaga('PAGADO_DUENIO')}
                        className={`p-2 rounded-lg text-xs font-bold border ${
                          cierreQuienPaga === 'PAGADO_DUENIO'
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-white text-slate-700 border-amber-200'
                        }`}
                      >
                        Pago ahora al chofer (Dueño)
                      </button>
                      <button
                        type="button"
                        onClick={() => setCierreQuienPaga('PENDIENTE_DUENIO')}
                        className={`p-2 rounded-lg text-xs font-bold border ${
                          cierreQuienPaga === 'PENDIENTE_DUENIO'
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-white text-slate-700 border-amber-200'
                        }`}
                      >
                        Dejar pendiente de pago
                      </button>
                    </div>
                  </div>
                )}

                {cierrePendingData.viajes.length > 0 && cierreMontoOperacion > 0 && (
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-700">
                      {cierreCalculos.montoARendirChofer > 0 ? 'Medio de pago del chofer' : 'Medio de pago al chofer'}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['EFECTIVO', 'TRANSFERENCIA', 'AMBOS'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setCierreMetodoPago(m);
                            if (m === 'AMBOS') {
                              const mitad = Math.round((cierreMontoOperacion / 2) * 100) / 100;
                              setCierreMontoEfectivo(String(mitad));
                              setCierreMontoTransferencia(String(Math.round((cierreMontoOperacion - mitad) * 100) / 100));
                            }
                          }}
                          className={`py-2 px-2 rounded-xl border text-xs font-bold ${
                            cierreMetodoPago === m
                              ? 'bg-emerald-50 border-emerald-600 text-emerald-800'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          {m === 'TRANSFERENCIA' ? 'Transf.' : m === 'EFECTIVO' ? 'Efectivo' : 'Ambos'}
                        </button>
                      ))}
                    </div>
                    {cierreMetodoPago === 'AMBOS' && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={cierreMontoEfectivo}
                          onChange={(e) => setCierreMontoEfectivo(e.target.value)}
                          placeholder="Efectivo ($)"
                          className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-bold"
                        />
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={cierreMontoTransferencia}
                          onChange={(e) => setCierreMontoTransferencia(e.target.value)}
                          placeholder="Transf. ($)"
                          className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-bold"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Observaciones</label>
                  <textarea
                    rows={2}
                    value={cierreObservaciones}
                    onChange={(e) => setCierreObservaciones(e.target.value)}
                    placeholder="Notas del cierre..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={cierreSubmitting || cierrePendingData.viajes.length === 0}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-sm disabled:opacity-50"
                >
                  {cierreSubmitting ? 'Registrando cierre...' : 'Confirmar Cierre de Caja'}
                </button>
              </form>
            )}
          </div>

          <div className="lg:col-span-2 space-y-4">
            {!cierreChoferId ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
                <Banknote className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                <p className="text-sm font-bold text-slate-700">Seleccioná un chofer a la izquierda</p>
                <p className="text-xs mt-1">
                  Podrás ver sus viajes completados pendientes y realizar el cierre de caja directamente desde tu panel de dueño.
                </p>
              </div>
            ) : cierreLoadingPending ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-500">
                Cargando viajes pendientes...
              </div>
            ) : cierrePendingData ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">
                      {cierrePendingData.chofer.nombre} {cierrePendingData.chofer.apellido} (#{cierrePendingData.chofer.numeroChofer})
                    </h3>
                    <p className="text-xs text-slate-500">
                      {cierrePendingData.viajes.length} viajes completados pendientes de liquidar
                    </p>
                  </div>
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700">
                    {cierrePendingData.chofer.esPropietario ? 'Propietario' : 'Comisionista (30%)'}
                  </span>
                </div>

                {cierrePendingData.viajes.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    Este chofer no tiene viajes completados pendientes de cierre.
                  </p>
                ) : (
                  <>
                    <div
                      className={`p-4 rounded-2xl border flex items-center justify-between ${
                        cierreCalculos.saldoAFavorChofer > 0
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      }`}
                    >
                      <div>
                        <span className="text-[11px] font-bold uppercase block opacity-80">
                          {cierreCalculos.saldoAFavorChofer > 0
                            ? 'Saldo a Favor del Chofer'
                            : 'Monto Neto a Entregar por el Chofer'}
                        </span>
                        <span className="text-xs opacity-75">
                          Efec (${cierreCalculos.totalEfectivo.toLocaleString('es-AR')})
                          {cierreCalculos.totalTransferenciaPropia > 0
                            ? ` + Transf. Propia ($${cierreCalculos.totalTransferenciaPropia.toLocaleString('es-AR')})`
                            : ''}{' '}
                          − Chofer (${cierreCalculos.comisionChofer.toLocaleString('es-AR')})
                        </span>
                      </div>
                      <span className="text-2xl font-black">
                        $
                        {(cierreCalculos.saldoAFavorChofer > 0
                          ? cierreCalculos.saldoAFavorChofer
                          : cierreCalculos.montoARendirChofer
                        ).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                      <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                        <span className="text-slate-500 block font-semibold">Bruto</span>
                        <span className="text-lg font-black text-slate-900">${cierreCalculos.totalRecaudado.toLocaleString('es-AR')}</span>
                      </div>
                      <div className="p-3 bg-emerald-50/50 rounded-xl border border-emerald-100">
                        <span className="text-emerald-700 block font-semibold">Efectivo</span>
                        <span className="text-lg font-black text-emerald-800">${cierreCalculos.totalEfectivo.toLocaleString('es-AR')}</span>
                      </div>
                      <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-100">
                        <span className="text-blue-700 block font-semibold">🏦 Transf. Agencia</span>
                        <span className="text-lg font-black text-blue-800">${cierreCalculos.totalTransferenciaAgencia.toLocaleString('es-AR')}</span>
                      </div>
                      <div className="p-3 bg-indigo-50/50 rounded-xl border border-indigo-100">
                        <span className="text-indigo-700 block font-semibold">📱 Transf. Propia</span>
                        <span className="text-lg font-black text-indigo-800">${cierreCalculos.totalTransferenciaPropia.toLocaleString('es-AR')}</span>
                      </div>
                      <div className="p-3 bg-purple-50/50 rounded-xl border border-purple-200">
                        <span className="text-purple-700 block font-semibold">🏛️ Cta. Cte.</span>
                        <span className="text-lg font-black text-purple-800">${cierreCalculos.totalCuentaCorriente.toLocaleString('es-AR')}</span>
                      </div>
                    </div>

                    <div className="bg-slate-900 text-slate-100 rounded-2xl p-4 font-mono text-xs space-y-1.5">
                      <div className="flex justify-between"><span>Bruto</span><span className="font-bold">= ${cierreCalculos.totalRecaudado.toLocaleString('es-AR')}</span></div>
                      {!cierrePendingData.chofer.esPropietario && (
                        <div className="flex justify-between text-emerald-300"><span>30 % chofer</span><span>= ${cierreCalculos.comisionChofer.toLocaleString('es-AR')}</span></div>
                      )}
                      <div className="flex justify-between text-amber-300"><span>20 % agencia</span><span>= ${cierreCalculos.comisionAgencia20.toLocaleString('es-AR')}</span></div>
                      <div className="flex justify-between text-amber-300"><span>{cierrePendingData.chofer.comisionLargaDistancia ?? 15} % agencia (≥20 km)</span><span>= ${cierreCalculos.comisionAgencia15.toLocaleString('es-AR')}</span></div>
                      {!cierrePendingData.chofer.esPropietario && (
                        <div className="flex justify-between text-rose-300"><span>Combustible</span><span>= ${(parseFloat(cierreCombustible) || 0).toLocaleString('es-AR')}</span></div>
                      )}
                      <div className="border-t border-dashed border-slate-600 pt-2 mt-1 flex justify-between text-sm font-black text-emerald-400">
                        <span>{cierrePendingData.chofer.esPropietario ? 'Neto Chofer Propietario' : 'Auto'}</span>
                        <span>= ${(cierrePendingData.chofer.esPropietario ? cierreCalculos.comisionChofer : cierreCalculos.gananciaPropietario).toLocaleString('es-AR')}</span>
                      </div>
                    </div>

                    {/* Listado completo de viajes pendientes del chofer */}
                    <div className="border border-slate-200 rounded-2xl overflow-hidden">
                      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                          Listado Completo de Viajes ({cierrePendingData.viajes.length})
                        </h4>
                        <span className="text-[11px] text-slate-500">Incluye titular de Cuenta Corriente</span>
                      </div>
                      <div className="overflow-x-auto max-h-[340px]">
                        <table className="min-w-full divide-y divide-slate-200 text-xs">
                          <thead className="bg-slate-50 sticky top-0">
                            <tr>
                              <th className="px-3 py-2 text-left font-semibold text-slate-500">Fecha</th>
                              <th className="px-3 py-2 text-left font-semibold text-slate-500">Recorrido</th>
                              <th className="px-3 py-2 text-left font-semibold text-slate-500">Medio de Pago</th>
                              <th className="px-3 py-2 text-left font-semibold text-slate-500">Titular / Cta. Cte.</th>
                              <th className="px-3 py-2 text-right font-semibold text-slate-500">Km</th>
                              <th className="px-3 py-2 text-right font-semibold text-slate-500">Importe</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {cierrePendingData.viajes.map((v: any) => {
                              const medio = getMedioPagoViajeInfo(v);
                              const titular = getTitularViaje(v);
                              return (
                                <tr key={v.id} className={v.metodoPago === 'CUENTA_CORRIENTE' ? 'bg-purple-50/50' : ''}>
                                  <td className="px-3 py-2 whitespace-nowrap text-slate-500">
                                    {new Date(v.fecha).toLocaleDateString('es-AR')}{' '}
                                    {new Date(v.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                                  </td>
                                  <td className="px-3 py-2 text-slate-800 max-w-[220px] truncate" title={`${v.origen} → ${v.destino}`}>
                                    <span className="font-semibold">{v.origen}</span> → {v.destino}
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-bold ${medio.badgeClass}`}>
                                      {medio.label}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span className={v.metodoPago === 'CUENTA_CORRIENTE' ? 'font-bold text-purple-900' : 'text-slate-600'}>
                                      {titular}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap text-right text-slate-500">
                                    {Number(v.distanciaKmConPasajero || 0).toFixed(1)}
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap text-right font-black text-slate-900">
                                    ${Number(v.precio || 0).toLocaleString('es-AR')}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
                {propietarioSeleccionadoObj && (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-3 text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-emerald-600" />
                        <strong className="text-slate-800">WhatsApp:</strong>{' '}
                        {propietarioSeleccionadoObj.whatsapp || <span className="text-slate-400 italic">Sin cargar</span>}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Mail className="w-3.5 h-3.5 text-blue-600" />
                        <strong className="text-slate-800">Email:</strong>{' '}
                        {propietarioSeleccionadoObj.email || <span className="text-slate-400 italic">Sin cargar</span>}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={openEditarPropietarioModal}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold text-[11px] transition-colors"
                    >
                      <Edit2 className="w-3 h-3" />
                      Editar contacto / autos
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* MODAL DE CIERRES POR COORDINADOR (PRESIONANDO FILA EN RENDICIÓN POR COORDINADOR) */}
      {selectedCoordModalData && (
        <div className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 print:hidden">
          <div className="bg-white rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-teal-100 bg-teal-50/70 flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-teal-700 text-white">
                    Rendición de Coordinador
                  </span>
                  {!selectedCoordModalData.summary.esDuenio && (
                    <span
                      className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${
                        selectedCoordModalData.summary.cierresPendientes > 0
                          ? 'bg-amber-100 text-amber-800 border-amber-300'
                          : 'bg-emerald-100 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {selectedCoordModalData.summary.cierresPendientes} pendientes de rendir de {selectedCoordModalData.summary.cierres}
                    </span>
                  )}
                </div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1">
                  Cierres de {selectedCoordModalData.summary.nombre}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Podés inspeccionar los viajes de cada cierre y marcar la recepción del dinero directamente desde acá.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCoordModalKey(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/70"
                title="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Filtro rápido dentro del modal para no mezclar cierres viejos ya arreglados */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <span className="text-[11px] font-bold text-slate-600">
                  Mostrando:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {([
                    { id: 'hoy', label: `Solo Hoy (${selectedCoordModalData.counts.hoy})` },
                    { id: 'hoy_y_pendientes', label: `Hoy + Pendientes (${selectedCoordModalData.counts.hoy_y_pendientes})` },
                    { id: 'pendientes', label: `Solo Pendientes (${selectedCoordModalData.counts.pendientes})` },
                    { id: 'todos', label: `Historial completo (${selectedCoordModalData.counts.todos})` },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCoordModalFiltro(opt.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        coordModalFiltro === opt.id
                          ? 'bg-teal-700 text-white shadow-2xs'
                          : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Explicación detallada de qué entra, qué sale, qué rinde el coordinador y qué paga el dueño */}
              {(() => {
                const s = selectedCoordModalData.summary;
                const coordDebeEntregar = !s.esDuenio && s.pendienteEntregarEfectivo > 0;
                const duenioDebeReintegrar = !s.esDuenio && s.pendienteEntregarEfectivo < 0;
                const fmt = (n: number) => `$${Math.abs(n).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`;
                return (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
                    {/* Bloque 1: Caja del Coordinador (Qué tiene que entregar o qué se le reintegra) */}
                    <div
                      className={`p-3.5 rounded-xl border space-y-2 ${
                        coordDebeEntregar
                          ? 'bg-amber-50/70 border-amber-300'
                          : duenioDebeReintegrar
                          ? 'bg-rose-50/70 border-rose-300'
                          : 'bg-emerald-50/60 border-emerald-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold uppercase tracking-wider text-[11px] text-slate-800">
                          1. Caja del Coordinador (Efectivo)
                        </span>
                      </div>
                      {s.esDuenio ? (
                        <p className="text-[11px] text-slate-600 leading-relaxed">
                          Estos cierres fueron realizados directamente por el <strong>Dueño</strong>, por lo que no hay rendición pendiente de coordinador.
                        </p>
                      ) : (
                        <>
                          <div className="space-y-1 text-[11px] bg-white/80 rounded-lg p-2.5 border border-slate-200/80">
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-600">+ Cobró en efvo. a choferes:</span>
                              <span className="font-bold text-slate-900 tabular-nums">{fmt(s.cobradoEfectivo)}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-rose-700">− Pagó en efvo. a choferes:</span>
                              <span className="font-bold text-rose-700 tabular-nums">
                                {s.pagadoChoferesEfectivo > 0 ? `- ${fmt(s.pagadoChoferesEfectivo)}` : '$0,00'}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2 border-t border-slate-200 pt-1">
                              <span className="text-slate-700 font-semibold">= Neto generado en caja:</span>
                              <span className="font-extrabold text-slate-900 tabular-nums">
                                {s.netoEfectivoTotal < 0 ? `- ${fmt(s.netoEfectivoTotal)}` : fmt(s.netoEfectivoTotal)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-emerald-700">− Ya rendido al Dueño:</span>
                              <span className="font-bold text-emerald-700 tabular-nums">
                                {s.yaEntregadoEfectivo < 0
                                  ? `+ ${fmt(s.yaEntregadoEfectivo)}`
                                  : fmt(s.yaEntregadoEfectivo)}
                              </span>
                            </div>
                          </div>
                          <div className="pt-0.5">
                            <span className="block text-[11px] font-bold text-slate-700">
                              {coordDebeEntregar
                                ? '→ El Coordinador debe entregar al Dueño:'
                                : duenioDebeReintegrar
                                ? '→ El Dueño debe reintegrar al Coordinador:'
                                : '→ Saldo pendiente entre Coordinador y Dueño:'}
                            </span>
                            <span
                              className={`text-lg font-black tabular-nums ${
                                coordDebeEntregar
                                  ? 'text-amber-900'
                                  : duenioDebeReintegrar
                                  ? 'text-rose-800'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {fmt(s.pendienteEntregarEfectivo)}
                            </span>
                            <p className="text-[10px] text-slate-600 mt-0.5 leading-snug">
                              {coordDebeEntregar
                                ? 'Por qué: recaudó más efectivo de choferes que lo que pagó en saldos a favor y todavía falta rendirlo.'
                                : duenioDebeReintegrar
                                ? 'Por qué: el coordinador pagó de su bolsillo a choferes con saldo a favor más efectivo del que cobró en estos turnos.'
                                : 'Por qué: todo el efectivo neto de estos cierres ya fue entregado o quedó en $0.'}
                            </p>
                            {s.cobradoTransferencia > 0 && (
                              <p className="text-[10px] text-blue-700 font-semibold mt-1">
                                + Además recibió {fmt(s.cobradoTransferencia)} por transferencia de choferes.
                              </p>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    {/* Bloque 2: Qué tiene que pagar el Dueño directo a Choferes */}
                    <div
                      className={`p-3.5 rounded-xl border space-y-2 ${
                        s.pendientePagarDuenioAChoferes > 0
                          ? 'bg-rose-50/70 border-rose-300'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <span className="font-extrabold uppercase tracking-wider text-[11px] text-slate-800 block">
                        2. Pagos del Dueño a Choferes
                      </span>
                      <div className="space-y-1 text-[11px] bg-white/80 rounded-lg p-2.5 border border-slate-200/80">
                        <div className="flex justify-between gap-2">
                          <span className="text-rose-700 font-semibold">Pendiente de pagar a choferes:</span>
                          <span className="font-black text-rose-800 tabular-nums">
                            {fmt(s.pendientePagarDuenioAChoferes)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-emerald-700">Ya pagado por el Dueño:</span>
                          <span className="font-bold text-emerald-700 tabular-nums">
                            {fmt(s.pagadoDuenioAChoferes)}
                          </span>
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-600 leading-relaxed">
                        <strong>Por qué:</strong> cuando un chofer hace muchos viajes por <em>Transferencia</em> o <em>Cuenta Corriente</em>, su efectivo no alcanza a cubrir lo que ganó. Ese saldo a favor se deriva al <strong>Dueño</strong> (`PENDIENTE_DUENIO`) y <strong>no sale de la caja del coordinador</strong>.
                      </p>
                    </div>

                    {/* Bloque 3: Dinero que no pasa por la mano del Coordinador */}
                    <div className="p-3.5 rounded-xl border bg-blue-50/50 border-blue-200 space-y-2">
                      <span className="font-extrabold uppercase tracking-wider text-[11px] text-blue-900 block">
                        3. No pasa por el Coordinador
                      </span>
                      <div className="space-y-1 text-[11px] bg-white/80 rounded-lg p-2.5 border border-blue-100">
                        <div className="flex justify-between gap-2">
                          <span className="text-blue-800">Transf. directas a Agencia:</span>
                          <span className="font-black text-blue-900 tabular-nums">{fmt(s.totalTransfAgencia)}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-purple-800">Viajes Cta. Cte. / ART:</span>
                          <span className="font-black text-purple-900 tabular-nums">{fmt(s.totalCuentaCorriente)}</span>
                        </div>
                        <div className="flex justify-between gap-2 border-t border-blue-100 pt-1">
                          <span className="text-slate-600">Cantidad de cierres:</span>
                          <span className="font-bold text-slate-900 tabular-nums">{selectedCoordModalData.closures.length}</span>
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-600 leading-relaxed">
                        <strong>Por qué:</strong> las transferencias a la remisería ya ingresaron directo al banco/MP de la agencia, y la Cuenta Corriente/ART se cobra aparte a las empresas. El coordinador no debe rendir este dinero.
                      </p>
                    </div>
                  </div>
                );
              })()}

              {/* Listado de cierres del coordinador */}
              {selectedCoordModalData.closures.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">
                  No hay cierres para este coordinador con los filtros actuales.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-3 py-2.5 text-left font-semibold text-slate-500">Fecha / Hora</th>
                        <th className="px-3 py-2.5 text-left font-semibold text-slate-500">Chofer</th>
                        <th className="px-3 py-2.5 text-right font-semibold text-slate-500">Recaudado</th>
                        <th className="px-3 py-2.5 text-right font-semibold text-slate-500">Agencia</th>
                        <th className="px-3 py-2.5 text-right font-semibold text-slate-500">Saldo Neto</th>
                        <th className="px-3 py-2.5 text-left font-semibold text-slate-500">Estado y Por qué</th>
                        <th className="px-3 py-2.5 text-right font-semibold text-slate-500">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {selectedCoordModalData.closures.map((liq: any) => {
                        const estFin = getEstadoFinancieroLiq(liq);
                        const sAFavor = Number(liq.saldoAFavorChofer || 0);
                        const sNeto = Number(liq.saldoNeto || 0);
                        const recibido = Boolean(liq.dineroRecibido);
                        let explicacionFila = 'Cierre equilibrado ($0,00).';
                        if (sAFavor > 0 && liq.quienPagaSaldoAFavor === 'PENDIENTE_DUENIO') {
                          explicacionFila = recibido
                            ? `Dueño pagó $${sAFavor.toLocaleString('es-AR', { minimumFractionDigits: 2 })} al chofer (no pasó por coord.).`
                            : `Dueño debe pagar $${sAFavor.toLocaleString('es-AR', { minimumFractionDigits: 2 })} al chofer (mucho Transf./Cta. Cte.).`;
                        } else if (sAFavor > 0 && liq.quienPagaSaldoAFavor === 'COORDINADOR') {
                          explicacionFila = `Coord. pagó $${sAFavor.toLocaleString('es-AR', { minimumFractionDigits: 2 })} al chofer (se descuenta de lo que rinde).`;
                        } else if (sNeto > 0) {
                          const medio = liq.metodoPagoChofer === 'TRANSFERENCIA' ? 'transf.' : liq.metodoPagoChofer === 'AMBOS' ? 'efvo./transf.' : 'efvo.';
                          explicacionFila = recibido
                            ? `Chofer entregó $${sNeto.toLocaleString('es-AR', { minimumFractionDigits: 2 })} (${medio}) — Ya rendido al Dueño.`
                            : `Chofer entregó $${sNeto.toLocaleString('es-AR', { minimumFractionDigits: 2 })} (${medio}) — Coord. debe rendir al Dueño.`;
                        }
                        return (
                          <tr key={liq.id} className={`${estFin.rowClass} transition-colors`}>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span className="font-semibold text-slate-900 block">
                                {new Date(liq.fecha).toLocaleDateString('es-AR')}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {new Date(liq.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs
                              </span>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap font-bold text-slate-900">
                              {liq.chofer?.nombre} {liq.chofer?.apellido}
                              {liq.chofer?.numeroChofer ? (
                                <span className="ml-1 text-[10px] font-medium text-slate-500">#{liq.chofer.numeroChofer}</span>
                              ) : null}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-right font-bold text-slate-900">
                              ${Number(liq.totalRecaudado || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-right font-bold text-emerald-700">
                              ${Number(liq.comisionAgencia || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-right font-bold text-slate-800">
                              {sAFavor > 0
                                ? `-$${sAFavor.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
                                : `$${sNeto.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`}
                            </td>
                            <td className="px-3 py-2.5">
                              <span className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${estFin.badgeClass}`}>
                                {liq.dineroRecibido ? 'Recibido' : 'Pendiente'} • {estFin.label}
                              </span>
                              <span className="block text-[10px] text-slate-600 mt-0.5 leading-snug max-w-[260px]">
                                {explicacionFila}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetalleViajesFiltro('TODOS');
                                    setDetalleViajesModalLiq(liq);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold inline-flex items-center gap-1"
                                >
                                  <Eye className="w-3 h-3" />
                                  Ver viajes ({liq.viajes?.length || 0})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openRecepcionModal(liq)}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
                                    liq.dineroRecibido
                                      ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                      : estFin.tipo === 'PAGAR_CHOFER'
                                      ? 'bg-red-600 hover:bg-red-700 text-white'
                                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                  }`}
                                >
                                  <CheckCircle className="w-3 h-3" />
                                  {liq.dineroRecibido
                                    ? 'Editar'
                                    : estFin.tipo === 'PAGAR_CHOFER'
                                    ? 'Marcar Pagado'
                                    : 'Marcar Recibido'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE DETALLE COMPLETO DE VIAJES DE UNA LIQUIDACIÓN */}
      {detalleViajesModalLiq && (() => {
        const est = getEstadoFinancieroLiq(detalleViajesModalLiq);
        const viajesLista = Array.isArray(detalleViajesModalLiq.viajes) ? detalleViajesModalLiq.viajes : [];
        const viajesTrAg = viajesLista.filter(
          (v: any) => v.metodoPago === 'TRANSFERENCIA' && v.destinoTransferencia !== 'CUENTA_PROPIA'
        );
        const viajesCC = viajesLista.filter((v: any) => v.metodoPago === 'CUENTA_CORRIENTE');
        const viajesOtros = viajesLista.filter(
          (v: any) =>
            v.metodoPago !== 'CUENTA_CORRIENTE' &&
            !(v.metodoPago === 'TRANSFERENCIA' && v.destinoTransferencia !== 'CUENTA_PROPIA')
        );
        const viajesMostrados =
          detalleViajesFiltro === 'TR_AG'
            ? viajesTrAg
            : detalleViajesFiltro === 'CC'
            ? viajesCC
            : detalleViajesFiltro === 'OTROS'
            ? viajesOtros
            : viajesLista;
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
            <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
              <div className="p-5 border-b border-slate-100 flex items-start justify-between gap-3 bg-slate-50/70">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base sm:text-lg font-bold text-slate-900">
                      Viajes de {detalleViajesModalLiq.chofer?.nombre} {detalleViajesModalLiq.chofer?.apellido}
                    </h3>
                    <span className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold ${est.badgeClass}`}>
                      {est.label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Cierre del {new Date(detalleViajesModalLiq.fecha).toLocaleDateString('es-AR')} a las{' '}
                    {new Date(detalleViajesModalLiq.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs • {est.sublabel}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDescargarPdfIndividual(detalleViajesModalLiq)}
                    disabled={generandoPdf}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF Cierre
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetalleViajesModalLiq(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                {/* Resumen rápido */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 block font-semibold">Bruto</span>
                    <span className="text-base font-black text-slate-900">${Number(detalleViajesModalLiq.totalRecaudado || 0).toLocaleString('es-AR')}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <span className="text-emerald-700 block font-semibold">Efectivo</span>
                    <span className="text-base font-black text-emerald-800">${Number(detalleViajesModalLiq.totalEfectivoViajes || 0).toLocaleString('es-AR')}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                    <span className="text-blue-700 block font-semibold">🏦 Tr. Agencia</span>
                    <span className="text-base font-black text-blue-800">${getTransferenciasLiq(detalleViajesModalLiq).agencia.toLocaleString('es-AR')}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                    <span className="text-indigo-700 block font-semibold">📱 Tr. Propia</span>
                    <span className="text-base font-black text-indigo-800">${getTransferenciasLiq(detalleViajesModalLiq).propia.toLocaleString('es-AR')}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
                    <span className="text-purple-700 block font-semibold">🏛️ Cta. Cte.</span>
                    <span className="text-base font-black text-purple-800">${getCuentaCorrienteLiq(detalleViajesModalLiq).toLocaleString('es-AR')}</span>
                  </div>
                </div>

                {/* Filtros rápidos para separar Transferencias a Agencia y Cuenta Corriente */}
                {viajesLista.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setDetalleViajesFiltro('TODOS')}
                      className={`px-3 py-1.5 rounded-xl font-bold border transition-all ${
                        detalleViajesFiltro === 'TODOS'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Todos ({viajesLista.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetalleViajesFiltro('TR_AG')}
                      className={`px-3 py-1.5 rounded-xl font-bold border transition-all ${
                        detalleViajesFiltro === 'TR_AG'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                      }`}
                    >
                      🏦 Transf. Agencia ({viajesTrAg.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetalleViajesFiltro('CC')}
                      className={`px-3 py-1.5 rounded-xl font-bold border transition-all ${
                        detalleViajesFiltro === 'CC'
                          ? 'bg-purple-700 text-white border-purple-700'
                          : 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100'
                      }`}
                    >
                      🏛️ Cuenta Corriente ({viajesCC.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetalleViajesFiltro('OTROS')}
                      className={`px-3 py-1.5 rounded-xl font-bold border transition-all ${
                        detalleViajesFiltro === 'OTROS'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      Efectivo / Tr. Propia ({viajesOtros.length})
                    </button>
                  </div>
                )}

                {/* Tabla de viajes */}
                {viajesLista.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-8">No hay viajes asociados a esta liquidación.</p>
                ) : viajesMostrados.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-8">No hay viajes en esta categoría.</p>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="min-w-full divide-y divide-slate-200 text-xs">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="px-3 py-2.5 text-left font-semibold text-slate-500">Fecha / Hora</th>
                          <th className="px-3 py-2.5 text-left font-semibold text-slate-500">Origen → Destino</th>
                          <th className="px-3 py-2.5 text-left font-semibold text-slate-500">Medio de Pago</th>
                          <th className="px-3 py-2.5 text-left font-semibold text-slate-500">Titular Cta. Cte. / Cliente</th>
                          <th className="px-3 py-2.5 text-right font-semibold text-slate-500">Km</th>
                          <th className="px-3 py-2.5 text-right font-semibold text-slate-500">Importe</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {viajesMostrados.map((v: any) => {
                          const medio = getMedioPagoViajeInfo(v);
                          const titular = getTitularViaje(v);
                          return (
                            <tr key={v.id} className={v.metodoPago === 'CUENTA_CORRIENTE' ? 'bg-purple-50/50' : ''}>
                              <td className="px-3 py-2.5 whitespace-nowrap text-slate-500">
                                {new Date(v.fecha).toLocaleDateString('es-AR')}{' '}
                                {new Date(v.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                              </td>
                              <td className="px-3 py-2.5 text-slate-800">
                                <span className="font-semibold">{v.origen}</span> → {v.destino}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <span className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-bold ${medio.badgeClass}`}>
                                  {medio.label}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <span className={v.metodoPago === 'CUENTA_CORRIENTE' ? 'font-bold text-purple-900' : 'text-slate-600'}>
                                  {titular}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap text-right text-slate-500">
                                {Number(v.distanciaKmConPasajero || 0).toFixed(1)} km
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap text-right font-black text-slate-900">
                                ${Number(v.precio || 0).toLocaleString('es-AR')}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {propietarioSeleccionadoObj && (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-3 text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-emerald-600" />
                        <strong className="text-slate-800">WhatsApp:</strong>{' '}
                        {propietarioSeleccionadoObj.whatsapp || <span className="text-slate-400 italic">Sin cargar</span>}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Mail className="w-3.5 h-3.5 text-blue-600" />
                        <strong className="text-slate-800">Email:</strong>{' '}
                        {propietarioSeleccionadoObj.email || <span className="text-slate-400 italic">Sin cargar</span>}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={openEditarPropietarioModal}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold text-[11px] transition-colors"
                    >
                      <Edit2 className="w-3 h-3" />
                      Editar contacto / autos
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL PARA CONFIRMAR RECEPCIÓN DE DINERO / PAGO SALDO A FAVOR */}
      {recepcionModalLiq && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in print:hidden">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-100 overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md">
                  Control de Caja
                </span>
                <h3 className="text-lg font-bold text-slate-900 mt-1">
                  {recepcionModalLiq.saldoAFavorChofer > 0 && recepcionModalLiq.quienPagaSaldoAFavor !== 'COORDINADOR'
                    ? recepcionModalLiq.dineroRecibido
                      ? 'Editar Pago de Saldo a Favor'
                      : 'Confirmar Pago al Chofer'
                    : recepcionModalLiq.dineroRecibido
                    ? 'Editar Recepción de Dinero'
                    : 'Confirmar Dinero Recibido'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRecepcionModalLiq(null)}
                className="w-9 h-9 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4">
              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/70 flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold text-slate-900 text-sm">
                    {recepcionModalLiq.chofer?.nombre} {recepcionModalLiq.chofer?.apellido}
                  </p>
                  <p className="text-slate-500 mt-0.5">
                    {new Date(recepcionModalLiq.fecha).toLocaleDateString('es-AR')} • Comisión Agencia: $
                    {recepcionModalLiq.comisionAgencia.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">
                    {recepcionModalLiq.saldoAFavorChofer > 0 ? 'Saldo a Favor' : 'Recaudado'}
                  </span>
                  <span className="text-sm font-black text-slate-900">
                    $
                    {(recepcionModalLiq.saldoAFavorChofer > 0
                      ? recepcionModalLiq.saldoAFavorChofer
                      : recepcionModalLiq.totalRecaudado
                    ).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  {recepcionModalLiq.saldoAFavorChofer > 0 && recepcionModalLiq.quienPagaSaldoAFavor !== 'COORDINADOR'
                    ? '¿Cómo le pagaste al chofer?'
                    : '¿Cómo recibiste el dinero?'}
                </label>

                <button
                  type="button"
                  onClick={() => setMetodoEntrega('COORDINADOR')}
                  className={`w-full text-left p-3.5 rounded-2xl border-2 transition-all flex items-center gap-3 ${
                    metodoEntrega === 'COORDINADOR'
                      ? 'bg-emerald-50/70 border-emerald-600 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      metodoEntrega === 'COORDINADOR' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div className="flex-1">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 block">
                      A través del Coordinador
                    </span>
                    <span className="text-[11px] text-slate-500 block">
                      Gestionado por el coordinador de turno.
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMetodoEntrega('CHOFER_MANO')}
                  className={`w-full text-left p-3.5 rounded-2xl border-2 transition-all flex items-center gap-3 ${
                    metodoEntrega === 'CHOFER_MANO'
                      ? 'bg-emerald-50/70 border-emerald-600 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      metodoEntrega === 'CHOFER_MANO' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Banknote className="w-5 h-5" />
                  </div>
                  <div className="flex-1">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 block">
                      En mano (Efectivo)
                    </span>
                    <span className="text-[11px] text-slate-500 block">
                      Operación directa en efectivo con el chofer.
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMetodoEntrega('TRANSFERENCIA')}
                  className={`w-full text-left p-3.5 rounded-2xl border-2 transition-all flex items-center gap-3 ${
                    metodoEntrega === 'TRANSFERENCIA'
                      ? 'bg-emerald-50/70 border-emerald-600 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      metodoEntrega === 'TRANSFERENCIA' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <CreditCard className="w-5 h-5" />
                  </div>
                  <div className="flex-1">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 block">
                      Transferencia
                    </span>
                    <span className="text-[11px] text-slate-500 block">
                      Transferencia bancaria o billetera virtual.
                    </span>
                  </div>
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nota / Comprobante (opcional)
                </label>
                <input
                  type="text"
                  value={notasRecepcion}
                  onChange={(e) => setNotasRecepcion(e.target.value)}
                  placeholder="Ej: Recibido en base, alias MercadoPago..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2">
                {recepcionModalLiq.dineroRecibido && (
                  <button
                    type="button"
                    disabled={submittingRecepcion}
                    onClick={() => handleConfirmarRecepcion(false)}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold transition-all disabled:opacity-50"
                  >
                    Marcar Pendiente
                  </button>
                )}
                <div className="flex items-center gap-2 ml-auto w-full sm:w-auto justify-end">
                  <button
                    type="button"
                    disabled={submittingRecepcion}
                    onClick={() => setRecepcionModalLiq(null)}
                    className="px-4 py-2.5 rounded-xl text-slate-500 hover:bg-slate-100 text-xs font-semibold transition-all"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={submittingRecepcion}
                    onClick={() => handleConfirmarRecepcion(true)}
                    className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 active:scale-95 transition-all disabled:opacity-50"
                  >
                    <CheckCircle className="w-4 h-4" />
                    {submittingRecepcion ? 'Guardando...' : 'Confirmar'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Nuevo / Editar Propietario de Flota */}
      {showPropietarioModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto print:hidden">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 my-8">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {propietarioForm.id || propietarioForm.nombreActual ? 'Editar Propietario de Flota' : 'Nuevo Propietario de Flota'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Recibirá una copia automática por WhatsApp y/o mail cada vez que un chofer haga un cierre de caja con su vehículo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPropietarioModal(false)}
                className="p-1.5 rounded-full hover:bg-slate-200 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePropietario} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nombre del Propietario *
                </label>
                <input
                  type="text"
                  required
                  value={propietarioForm.nombre}
                  onChange={(e) => setPropietarioForm({ ...propietarioForm, nombre: e.target.value })}
                  placeholder="Ej: Juan Pérez"
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    WhatsApp
                  </label>
                  <input
                    type="tel"
                    value={propietarioForm.whatsapp}
                    onChange={(e) => setPropietarioForm({ ...propietarioForm, whatsapp: e.target.value })}
                    placeholder="+54 9 2346 123456"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={propietarioForm.email}
                    onChange={(e) => setPropietarioForm({ ...propietarioForm, email: e.target.value })}
                    placeholder="propietario@email.com"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:ring-2 focus:ring-primary-500"
                  />
                </div>
              </div>

              {vehiculos.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Vehículos asignados (Opcional)
                  </label>
                  <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {vehiculos.map((v) => {
                      const checked = propietarioForm.vehiculoIds.includes(v.id);
                      return (
                        <label
                          key={v.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 cursor-pointer text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setPropietarioForm((prev) => ({
                                  ...prev,
                                  vehiculoIds: checked
                                    ? prev.vehiculoIds.filter((id) => id !== v.id)
                                    : [...prev.vehiculoIds, v.id],
                                }));
                              }}
                              className="rounded text-primary-600"
                            />
                            <span className="font-bold text-slate-900">{v.patente}</span>
                            <span className="text-slate-500 truncate">{v.marca} {v.modelo}</span>
                          </div>
                          {v.propietario && (
                            <span className="text-[10px] text-slate-400 shrink-0">{v.propietario}</span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingPropietario}
                  onClick={() => setShowPropietarioModal(false)}
                  className="px-4 py-2.5 rounded-xl text-slate-500 hover:bg-slate-100 text-xs font-semibold transition-all"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPropietario}
                  className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 active:scale-95 transition-all disabled:opacity-50"
                >
                  <CheckCircle className="w-4 h-4" />
                  {savingPropietario ? 'Guardando...' : 'Guardar Propietario'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
