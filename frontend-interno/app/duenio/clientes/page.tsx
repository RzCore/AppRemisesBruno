'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useDuenioData, DUENIO_CACHE_KEYS } from '@/contexts/DuenioDataContext';
import { duenioClienteService, coordinadorDashboardService } from '@/lib/api';
import { Cliente, Viaje, PagoCuentaCorriente } from '@/types';
import {
  Users,
  Search,
  CreditCard,
  CheckCircle2,
  XCircle,
  Phone,
  Mail,
  MapPin,
  DollarSign,
  Send,
  RefreshCw,
  Clock,
  Car,
  AlertCircle,
  TrendingDown,
  Receipt,
  PlusCircle,
  FileText,
  Wallet,
  Check,
  Tag,
  Settings,
  Pencil,
  Activity,
  TrendingUp,
  Calendar,
  Award,
  X
} from 'lucide-react';
import { toast } from 'react-hot-toast';

export default function DuenioClientesPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { getCached, fetchResource, invalidate } = useDuenioData();

  const [clientes, setClientes] = useState<Cliente[]>(() => {
    const c = getCached<any>(DUENIO_CACHE_KEYS.CLIENTES('todas::'), 60_000);
    return c?.data?.success && c.data.data ? c.data.data : [];
  });
  const [loading, setLoading] = useState<boolean>(() => {
    const c = getCached<any>(DUENIO_CACHE_KEYS.CLIENTES('todas::'), 60_000);
    return !c?.data?.success;
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [filtroCC, setFiltroCC] = useState<'todas' | 'habilitadas' | 'con_deuda'>('todas');

  // Modal Alta Rápida de Empresa / Institución (con código único y Cuenta Corriente)
  const [modalNuevaEmpresaOpen, setModalNuevaEmpresaOpen] = useState(false);
  const [creandoEmpresa, setCreandoEmpresa] = useState(false);
  const [sugerenciasDireccionEmpresa, setSugerenciasDireccionEmpresa] = useState<any[]>([]);
  const [buscandoDireccionEmpresa, setBuscandoDireccionEmpresa] = useState(false);
  const [direccionEmpresaSeleccionada, setDireccionEmpresaSeleccionada] = useState(false);
  const [nuevaEmpresaForm, setNuevaEmpresaForm] = useState({
    nombre: '',
    cuit: '',
    codigoUnico: '',
    telefono: '',
    direccion: '',
    pin: '',
    observaciones: '',
    tipoTarifa: 'LISTA_NORMAL' as 'LISTA_NORMAL' | 'PERSONALIZADA',
    tarifaPrecioTramo: 3500,
    tarifaValorKm: 1200,
    tarifaValorHoraEspera: 10000,
    pagaChoferTipo: 'LISTA_NORMAL' as 'LISTA_NORMAL' | 'PERSONALIZADO',
    choferPrecioTramo: 3500,
    choferValorKm: 1200,
    choferValorHoraEspera: 10000,
    adminDni: '',
    adminNombre: '',
    adminApellido: '',
  });

  // Modal Edición de Empresa / Institución
  const [modalEditarEmpresaOpen, setModalEditarEmpresaOpen] = useState(false);
  const [empresaParaEditar, setEmpresaParaEditar] = useState<Cliente | null>(null);
  const [guardandoEdicionEmpresa, setGuardandoEdicionEmpresa] = useState(false);
  const [editarEmpresaForm, setEditarEmpresaForm] = useState({
    nombre: '',
    cuit: '',
    codigoUnico: '',
    telefono: '',
    direccion: '',
    observaciones: '',
    pin: '',
  });

  const esEmpresa = (cliente: Cliente) =>
    cliente.apellido === '(Empresa)' || cliente.apellido === '(Institución)';

  const abrirModalEditarEmpresa = (cliente: Cliente) => {
    setEmpresaParaEditar(cliente);
    setEditarEmpresaForm({
      nombre: cliente.nombre || '',
      cuit: cliente.cuit || '',
      codigoUnico: cliente.dni || '',
      telefono: cliente.telefono && cliente.telefono !== '00000000' ? cliente.telefono : '',
      direccion: cliente.direccion || '',
      observaciones: cliente.observaciones || '',
      pin: '',
    });
    setModalEditarEmpresaOpen(true);
  };

  const handleGuardarEdicionEmpresa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empresaParaEditar || guardandoEdicionEmpresa) return;
    const cleanCuit = editarEmpresaForm.cuit.replace(/\D/g, '');
    const cleanCodigo = editarEmpresaForm.codigoUnico.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!editarEmpresaForm.nombre.trim() || !cleanCodigo) {
      toast.error('Completá el nombre de la empresa y el código único');
      return;
    }
    if (cleanCuit.length !== 11) {
      toast.error('Ingresá un CUIT válido de 11 dígitos');
      return;
    }

    setGuardandoEdicionEmpresa(true);
    try {
      const res = await duenioClienteService.actualizarEmpresa(empresaParaEditar.id, {
        nombre: editarEmpresaForm.nombre.trim(),
        cuit: cleanCuit,
        codigoUnico: cleanCodigo,
        telefono: editarEmpresaForm.telefono.trim(),
        direccion: editarEmpresaForm.direccion.trim(),
        observaciones: editarEmpresaForm.observaciones.trim(),
        pin: editarEmpresaForm.pin.trim() || undefined,
      });
      if (res.success) {
        toast.success(res.message || 'Empresa actualizada correctamente');
        setModalEditarEmpresaOpen(false);
        setEmpresaParaEditar(null);
        invalidate(['clientes:']);
        cargarClientes(true);
      } else {
        toast.error(res.message || 'No se pudo actualizar la empresa');
      }
    } catch {
      toast.error('Error al actualizar la empresa');
    } finally {
      setGuardandoEdicionEmpresa(false);
    }
  };

  // Modal Gestión de Admins y DNIs Autorizados de Empresa
  const [modalGestionEmpresaOpen, setModalGestionEmpresaOpen] = useState(false);
  const [gestionEmpresaCliente, setGestionEmpresaCliente] = useState<Cliente | null>(null);
  const [gestionAdmins, setGestionAdmins] = useState<any[]>([]);
  const [gestionAutorizados, setGestionAutorizados] = useState<any[]>([]);
  const [cargandoGestion, setCargandoGestion] = useState(false);
  const [nuevoAdminDni, setNuevoAdminDni] = useState('');
  const [nuevoAdminNombre, setNuevoAdminNombre] = useState('');
  const [nuevoAdminApellido, setNuevoAdminApellido] = useState('');
  const [guardandoAdmin, setGuardandoAdmin] = useState(false);
  const [nuevoAutDni, setNuevoAutDni] = useState('');
  const [nuevoAutNombre, setNuevoAutNombre] = useState('');
  const [nuevoAutApellido, setNuevoAutApellido] = useState('');
  const [guardandoAut, setGuardandoAut] = useState(false);

  const cargarGestionEmpresa = async (empresaId: string) => {
    setCargandoGestion(true);
    try {
      const res = await duenioClienteService.getEmpresaGestion(empresaId);
      if (res.success && res.data) {
        setGestionAdmins(res.data.admins || []);
        setGestionAutorizados(res.data.autorizados || []);
      } else {
        toast.error(res.message || 'No se pudo cargar la gestión de empresa');
      }
    } catch {
      toast.error('Error al cargar admins y autorizados');
    } finally {
      setCargandoGestion(false);
    }
  };

  const abrirModalGestionEmpresa = (cliente: Cliente) => {
    setGestionEmpresaCliente(cliente);
    setModalGestionEmpresaOpen(true);
    setNuevoAdminDni('');
    setNuevoAdminNombre('');
    setNuevoAdminApellido('');
    setNuevoAutDni('');
    setNuevoAutNombre('');
    setNuevoAutApellido('');
    cargarGestionEmpresa(cliente.id);
  };

  const handleAsignarAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gestionEmpresaCliente) return;
    const cleanDni = nuevoAdminDni.replace(/\D/g, '');
    if (cleanDni.length < 7 || cleanDni.length > 8) {
      toast.error('El DNI del administrador debe tener 7 u 8 dígitos');
      return;
    }
    setGuardandoAdmin(true);
    try {
      const res = await duenioClienteService.asignarAdminEmpresa(gestionEmpresaCliente.id, {
        dni: cleanDni,
        nombre: nuevoAdminNombre.trim() || undefined,
        apellido: nuevoAdminApellido.trim() || undefined,
      });
      if (res.success) {
        toast.success(res.message || 'Administrador asignado');
        setNuevoAdminDni('');
        setNuevoAdminNombre('');
        setNuevoAdminApellido('');
        await cargarGestionEmpresa(gestionEmpresaCliente.id);
        cargarClientes(true);
      } else {
        toast.error(res.message || 'No se pudo asignar el administrador');
      }
    } finally {
      setGuardandoAdmin(false);
    }
  };

  const handleQuitarAdmin = async (adminClienteId: string) => {
    if (!gestionEmpresaCliente) return;
    const res = await duenioClienteService.quitarAdminEmpresa(gestionEmpresaCliente.id, adminClienteId);
    if (res.success) {
      toast.success(res.message || 'Administrador desvinculado');
      await cargarGestionEmpresa(gestionEmpresaCliente.id);
      cargarClientes(true);
    } else {
      toast.error(res.message || 'No se pudo quitar el administrador');
    }
  };

  const handleAgregarAutorizado = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gestionEmpresaCliente) return;
    const cleanDni = nuevoAutDni.replace(/\D/g, '');
    if (cleanDni.length < 7 || cleanDni.length > 8) {
      toast.error('El DNI autorizado debe tener 7 u 8 dígitos');
      return;
    }
    setGuardandoAut(true);
    try {
      const res = await duenioClienteService.agregarAutorizadoEmpresa(gestionEmpresaCliente.id, {
        dni: cleanDni,
        nombre: nuevoAutNombre.trim() || undefined,
        apellido: nuevoAutApellido.trim() || undefined,
      });
      if (res.success) {
        toast.success(res.message || 'DNI autorizado agregado');
        setNuevoAutDni('');
        setNuevoAutNombre('');
        setNuevoAutApellido('');
        await cargarGestionEmpresa(gestionEmpresaCliente.id);
        cargarClientes(true);
      } else {
        toast.error(res.message || 'No se pudo agregar el DNI autorizado');
      }
    } finally {
      setGuardandoAut(false);
    }
  };

  const handleEliminarAutorizado = async (autorizadoId: string) => {
    if (!gestionEmpresaCliente) return;
    const res = await duenioClienteService.eliminarAutorizadoEmpresa(gestionEmpresaCliente.id, autorizadoId);
    if (res.success) {
      toast.success(res.message || 'DNI eliminado');
      await cargarGestionEmpresa(gestionEmpresaCliente.id);
      cargarClientes(true);
    } else {
      toast.error(res.message || 'No se pudo eliminar');
    }
  };

  useEffect(() => {
    if (!modalNuevaEmpresaOpen || direccionEmpresaSeleccionada) {
      setSugerenciasDireccionEmpresa([]);
      return;
    }
    const query = nuevaEmpresaForm.direccion.trim();
    if (query.length < 3) {
      setSugerenciasDireccionEmpresa([]);
      return;
    }
    const timer = setTimeout(async () => {
      setBuscandoDireccionEmpresa(true);
      try {
        const res = await coordinadorDashboardService.buscarSugerencias(query, 'empresa-dir');
        if (res.success && Array.isArray(res.data)) {
          setSugerenciasDireccionEmpresa(res.data.slice(0, 6));
        } else {
          setSugerenciasDireccionEmpresa([]);
        }
      } catch {
        setSugerenciasDireccionEmpresa([]);
      } finally {
        setBuscandoDireccionEmpresa(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [nuevaEmpresaForm.direccion, modalNuevaEmpresaOpen, direccionEmpresaSeleccionada]);

  const handleCrearEmpresa = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCuit = nuevaEmpresaForm.cuit.replace(/\D/g, '');
    const cleanAdminDni = nuevaEmpresaForm.adminDni.replace(/\D/g, '');
    if (!nuevaEmpresaForm.nombre.trim() || !nuevaEmpresaForm.codigoUnico.trim()) {
      toast.error('Completá el nombre de la empresa y el código único');
      return;
    }
    if (cleanCuit.length !== 11) {
      toast.error('Ingresá un CUIT válido de 11 dígitos');
      return;
    }
    if (cleanAdminDni.length < 7 || cleanAdminDni.length > 8) {
      toast.error('Debés designar un administrador con DNI válido (7 u 8 dígitos)');
      return;
    }
    setCreandoEmpresa(true);
    try {
      const res = await duenioClienteService.crearEmpresa({
        nombre: nuevaEmpresaForm.nombre.trim(),
        cuit: cleanCuit,
        codigoUnico: nuevaEmpresaForm.codigoUnico.trim().toUpperCase(),
        telefono: nuevaEmpresaForm.telefono.trim() || undefined,
        direccion: nuevaEmpresaForm.direccion.trim() || undefined,
        pin: nuevaEmpresaForm.pin.trim() || undefined,
        observaciones: nuevaEmpresaForm.observaciones.trim() || undefined,
        tipoTarifa: nuevaEmpresaForm.tipoTarifa,
        tarifaPrecioTramo: nuevaEmpresaForm.tipoTarifa === 'PERSONALIZADA' ? nuevaEmpresaForm.tarifaPrecioTramo : undefined,
        tarifaValorKm: nuevaEmpresaForm.tipoTarifa === 'PERSONALIZADA' ? nuevaEmpresaForm.tarifaValorKm : undefined,
        tarifaValorHoraEspera: nuevaEmpresaForm.tipoTarifa === 'PERSONALIZADA' ? nuevaEmpresaForm.tarifaValorHoraEspera : undefined,
        pagaChoferTipo: nuevaEmpresaForm.pagaChoferTipo,
        choferPrecioTramo: nuevaEmpresaForm.pagaChoferTipo === 'PERSONALIZADO' ? nuevaEmpresaForm.choferPrecioTramo : undefined,
        choferValorKm: nuevaEmpresaForm.pagaChoferTipo === 'PERSONALIZADO' ? nuevaEmpresaForm.choferValorKm : undefined,
        choferValorHoraEspera: nuevaEmpresaForm.pagaChoferTipo === 'PERSONALIZADO' ? nuevaEmpresaForm.choferValorHoraEspera : undefined,
        adminDni: cleanAdminDni,
        adminNombre: nuevaEmpresaForm.adminNombre.trim() || undefined,
        adminApellido: nuevaEmpresaForm.adminApellido.trim() || undefined,
      });
      if (res.success) {
        toast.success(res.message || 'Empresa creada con Cuenta Corriente activa');
        setModalNuevaEmpresaOpen(false);
        setNuevaEmpresaForm({
          nombre: '',
          cuit: '',
          codigoUnico: '',
          telefono: '',
          direccion: '',
          pin: '',
          observaciones: '',
          tipoTarifa: 'LISTA_NORMAL',
          tarifaPrecioTramo: 3500,
          tarifaValorKm: 1200,
          tarifaValorHoraEspera: 10000,
          pagaChoferTipo: 'LISTA_NORMAL',
          choferPrecioTramo: 3500,
          choferValorKm: 1200,
          choferValorHoraEspera: 10000,
          adminDni: '',
          adminNombre: '',
          adminApellido: '',
        });
        setSugerenciasDireccionEmpresa([]);
        setDireccionEmpresaSeleccionada(false);
        invalidate(['clientes:']);
        cargarClientes(true);
      } else {
        toast.error(res.message || 'No se pudo crear la empresa');
      }
    } catch {
      toast.error('Error al crear la empresa');
    } finally {
      setCreandoEmpresa(false);
    }
  };

  // Modal Historial de Viajes y Conciliación de Cuenta Corriente
  const [modalViajesOpen, setModalViajesOpen] = useState(false);
  const [clienteSeleccionado, setClienteSeleccionado] = useState<Cliente | null>(null);

  // Modal Radiografía 360° del Cliente
  const [modalRadiografiaOpen, setModalRadiografiaOpen] = useState(false);
  const [loadingRadiografia, setLoadingRadiografia] = useState(false);
  const [radiografiaData, setRadiografiaData] = useState<any | null>(null);
  const [viajesCliente, setViajesCliente] = useState<Viaje[]>([]);
  const [pagosCliente, setPagosCliente] = useState<PagoCuentaCorriente[]>([]);
  const [tabHistorial, setTabHistorial] = useState<'viajes' | 'pagos'>('viajes');
  const [filtroPagoViajes, setFiltroPagoViajes] = useState<'cc' | 'otros' | 'todos'>('cc');
  const [loadingViajes, setLoadingViajes] = useState(false);
  const viajesCC = viajesCliente.filter((v) => v.metodoPago === 'CUENTA_CORRIENTE');
  const viajesOtros = viajesCliente.filter((v) => v.metodoPago !== 'CUENTA_CORRIENTE');
  const viajesFiltrados =
    filtroPagoViajes === 'cc' ? viajesCC : filtroPagoViajes === 'otros' ? viajesOtros : viajesCliente;

  // Modal Registrar Pago / Abono
  const [modalPagoOpen, setModalPagoOpen] = useState(false);
  const [montoPago, setMontoPago] = useState<string>('');
  const [metodoPagoRegistro, setMetodoPagoRegistro] = useState<'EFECTIVO' | 'TRANSFERENCIA' | 'OTRO'>('EFECTIVO');
  const [notaPago, setNotaPago] = useState<string>('');
  const [guardandoPago, setGuardandoPago] = useState(false);

  // Modal Configuración de Cuenta Corriente y Tarifa (Similar a ART)
  const [modalConfigCCOpen, setModalConfigCCOpen] = useState(false);
  const [clienteConfigCC, setClienteConfigCC] = useState<Cliente | null>(null);
  const [configCCForm, setConfigCCForm] = useState({
    habilitada: true,
    limite: 0,
    tipoTarifa: 'LISTA_NORMAL' as 'LISTA_NORMAL' | 'PERSONALIZADA',
    tarifaPrecioTramo: 3500,
    tarifaValorKm: 1200,
    tarifaValorHoraEspera: 10000,
    pagaChoferTipo: 'LISTA_NORMAL' as 'LISTA_NORMAL' | 'PERSONALIZADO',
    choferPrecioTramo: 3500,
    choferValorKm: 1200,
    choferValorHoraEspera: 10000,
  });
  const [guardandoConfigCC, setGuardandoConfigCC] = useState(false);

  const cargarClientes = useCallback(async (force = false) => {
    const cacheKey = DUENIO_CACHE_KEYS.CLIENTES(`${filtroCC}::${searchTerm.trim()}`);
    const cached = getCached<any>(cacheKey, 60_000);
    const hasWarm = Boolean(cached?.data?.success);
    if (hasWarm && !force) {
      setClientes(cached!.data.data || []);
      setLoading(false);
      if (!cached!.isStale) return;
    }

    try {
      if (!hasWarm && !force) setLoading(true);
      const res = await fetchResource(
        cacheKey,
        () =>
          duenioClienteService.getClientes({
            q: searchTerm || undefined,
            filtroCC: filtroCC !== 'todas' ? filtroCC : undefined,
          }),
        { staleTimeMs: 60_000, force }
      );

      if (res.success && res.data) {
        setClientes(res.data);
      } else if (!hasWarm) {
        toast.error(res.message || 'Error al cargar clientes');
      }
    } catch (error) {
      console.error('Error cargando clientes:', error);
      if (!hasWarm) toast.error('Error de red al cargar clientes');
    } finally {
      setLoading(false);
    }
  }, [filtroCC, searchTerm, getCached, fetchResource]);

  useEffect(() => {
    if (!user || user.rol !== 'DUENIO') {
      router.push('/login');
      return;
    }
    cargarClientes(false);
  }, [user, router, filtroCC, cargarClientes]);

  const handleToggleCC = async (cliente: Cliente) => {
    // Si la va a activar, abrir directamente el modal para fijar tarifa y límite
    if (!cliente.cuentaCorrienteHabilitada) {
      abrirModalConfigCC({
        ...cliente,
        cuentaCorrienteHabilitada: true
      });
      return;
    }

    // Si ya estaba activa, permitir desactivar directamente
    try {
      const res = await duenioClienteService.toggleCuentaCorriente(cliente.id, {
        habilitada: false,
      });

      if (res.success) {
        invalidate(['clientes:']);
        toast.success(`Cuenta corriente desactivada para ${cliente.nombre}`);
        cargarClientes(true);
      } else {
        toast.error(res.message || 'Error al desactivar cuenta corriente');
      }
    } catch (error) {
      toast.error('Error al actualizar cuenta corriente');
    }
  };

  const abrirModalRadiografia = async (cliente: Cliente) => {
    setClienteSeleccionado(cliente);
    setModalRadiografiaOpen(true);
    setRadiografiaData(null);
    setLoadingRadiografia(true);
    try {
      const res = await duenioClienteService.getRadiografiaCliente(cliente.id);
      if (res.success && res.data) {
        setRadiografiaData(res.data);
      } else {
        toast.error(res.message || 'No se pudo cargar la radiografía del cliente');
      }
    } catch {
      toast.error('Error al cargar la radiografía del cliente');
    } finally {
      setLoadingRadiografia(false);
    }
  };

  const abrirModalViajes = async (cliente: Cliente) => {
    setClienteSeleccionado(cliente);
    setModalViajesOpen(true);
    setTabHistorial('viajes');
    setFiltroPagoViajes('cc');
    setLoadingViajes(true);
    try {
      const res = await duenioClienteService.getViajesCliente(cliente.id);
      if (res.success && res.data) {
        setViajesCliente(res.data.viajes || []);
        setPagosCliente(res.data.pagos || []);
      }
    } catch (error) {
      toast.error('Error al cargar historial del cliente');
    } finally {
      setLoadingViajes(false);
    }
  };

  const abrirModalRegistrarPago = (cliente: Cliente) => {
    const saldo = Number(cliente.saldoPendiente ?? cliente.saldoCuentaCorriente ?? 0);
    setClienteSeleccionado(cliente);
    setMontoPago(saldo > 0 ? saldo.toString() : '');
    setMetodoPagoRegistro('EFECTIVO');
    setNotaPago('');
    setModalPagoOpen(true);
  };

  const confirmarPago = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clienteSeleccionado) return;
    const monto = parseFloat(montoPago);
    if (isNaN(monto) || monto <= 0) {
      toast.error('Ingresá un importe válido mayor a $0');
      return;
    }

    const saldoActual = Number(clienteSeleccionado.saldoPendiente ?? clienteSeleccionado.saldoCuentaCorriente ?? 0);
    if (saldoActual <= 0) {
      toast.error('El cliente no registra deuda pendiente');
      return;
    }

    if (monto > saldoActual) {
      toast.error(`El monto no puede superar la deuda actual de $${saldoActual.toLocaleString('es-AR')}`);
      return;
    }

    try {
      setGuardandoPago(true);
      const res = await duenioClienteService.registrarPago(clienteSeleccionado.id, {
        monto,
        metodoPago: metodoPagoRegistro,
        observaciones: notaPago,
      });

      if (res.success) {
        invalidate(['clientes:']);
        toast.success(res.message || 'Abono registrado con éxito');
        setModalPagoOpen(false);
        cargarClientes(true);
        if (modalViajesOpen) {
          abrirModalViajes(clienteSeleccionado);
        }
      } else {
        toast.error(res.message || 'Error al registrar pago');
      }
    } catch (error) {
      toast.error('Error al registrar pago');
    } finally {
      setGuardandoPago(false);
    }
  };

  const abrirModalConfigCC = (cliente: Cliente) => {
    setClienteConfigCC(cliente);
    setConfigCCForm({
      habilitada: Boolean(cliente.cuentaCorrienteHabilitada),
      limite: cliente.limiteCuentaCorriente || 0,
      tipoTarifa: cliente.tipoTarifa || 'LISTA_NORMAL',
      tarifaPrecioTramo: cliente.tarifaPrecioTramo && cliente.tarifaPrecioTramo > 0 ? cliente.tarifaPrecioTramo : 3500,
      tarifaValorKm: cliente.tarifaValorKm && cliente.tarifaValorKm > 0 ? cliente.tarifaValorKm : 1200,
      tarifaValorHoraEspera: cliente.tarifaValorHoraEspera && cliente.tarifaValorHoraEspera > 0 ? cliente.tarifaValorHoraEspera : 10000,
      pagaChoferTipo: cliente.pagaChoferTipo || 'LISTA_NORMAL',
      choferPrecioTramo: cliente.choferPrecioTramo && cliente.choferPrecioTramo > 0 ? cliente.choferPrecioTramo : 3500,
      choferValorKm: cliente.choferValorKm && cliente.choferValorKm > 0 ? cliente.choferValorKm : 1200,
      choferValorHoraEspera: cliente.choferValorHoraEspera && cliente.choferValorHoraEspera > 0 ? cliente.choferValorHoraEspera : 10000,
    });
    setModalConfigCCOpen(true);
  };

  const guardarConfigCC = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clienteConfigCC) return;
    try {
      setGuardandoConfigCC(true);
      const res = await duenioClienteService.toggleCuentaCorriente(clienteConfigCC.id, {
        habilitada: configCCForm.habilitada,
        limite: Number(configCCForm.limite) || 0,
        tipoTarifa: configCCForm.tipoTarifa,
        tarifaPrecioTramo: Number(configCCForm.tarifaPrecioTramo) || 0,
        tarifaValorKm: Number(configCCForm.tarifaValorKm) || 0,
        tarifaValorHoraEspera: Number(configCCForm.tarifaValorHoraEspera) || 0,
        pagaChoferTipo: configCCForm.pagaChoferTipo,
        choferPrecioTramo: Number(configCCForm.choferPrecioTramo) || 0,
        choferValorKm: Number(configCCForm.choferValorKm) || 0,
        choferValorHoraEspera: Number(configCCForm.choferValorHoraEspera) || 0,
      });

      if (res.success) {
        invalidate(['clientes:']);
        toast.success(res.message || 'Configuración guardada exitosamente');
        setModalConfigCCOpen(false);
        cargarClientes(true);
      } else {
        toast.error(res.message || 'Error al actualizar cuenta corriente');
      }
    } catch (error) {
      toast.error('Error al guardar configuración');
    } finally {
      setGuardandoConfigCC(false);
    }
  };

  // Botón directo de WhatsApp con mensaje personalizado
  const handleEnviarWhatsApp = (cliente: Cliente) => {
    if (!cliente.telefono) {
      toast.error('El cliente no tiene teléfono registrado');
      return;
    }

    const cleanPhone = cliente.telefono.replace(/\D/g, '');
    let finalPhone = cleanPhone;
    if (!finalPhone.startsWith('54') && finalPhone.length >= 8) {
      finalPhone = `549${finalPhone}`;
    }

    const saldo = cliente.saldoPendiente || cliente.saldoCuentaCorriente || 0;
    let mensaje = '';

    if (saldo > 0) {
      mensaje = `Hola ${cliente.nombre}, te escribimos de Remises Bruno para recordarte el estado de tu cuenta corriente. Tenés un saldo pendiente de $${saldo.toLocaleString('es-AR')} correspondiente a tus viajes. Si necesitás el detalle de los servicios o los datos de transferencia bancaria, avisanos por este medio. ¡Muchas gracias!`;
    } else {
      mensaje = `Hola ${cliente.nombre}, te escribimos de Remises Bruno para informarte que tu cuenta corriente está activa y al día. ¡Cualquier traslado que necesites quedamos a tu disposición!`;
    }

    const url = `https://wa.me/${finalPhone}?text=${encodeURIComponent(mensaje)}`;
    window.open(url, '_blank');
  };

  // Filtrado de clientes en vivo
  const clientesFiltrados = useMemo(() => {
    if (!searchTerm.trim()) return clientes;
    const term = searchTerm.toLowerCase();
    return clientes.filter((c) => {
      const nom = `${c.nombre || ''} ${c.apellido || ''}`.toLowerCase();
      const tel = (c.telefono || '').toLowerCase();
      const dni = (c.dni || '').toLowerCase();
      const dir = (c.direccion || '').toLowerCase();
      const mail = (c.email || '').toLowerCase();
      return nom.includes(term) || tel.includes(term) || dni.includes(term) || dir.includes(term) || mail.includes(term);
    });
  }, [clientes, searchTerm]);

  // Métricas rápidas
  const totalClientes = clientes.length;
  const clientesConCC = clientes.filter((c) => c.cuentaCorrienteHabilitada).length;
  const deudaTotal = clientes.reduce((acc, c) => acc + (c.saldoPendiente || c.saldoCuentaCorriente || 0), 0);
  const totalViajesCC = clientes.reduce((acc, c) => acc + (c.viajesCuentaCorriente || 0), 0);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-primary-50 border border-primary-100 text-primary-700 flex items-center justify-center shadow-inner">
            <Users className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900">Gestión de Clientes y Cuenta Corriente</h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                Solo Dueño
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-1">
              Activá cuentas corrientes para que tus pasajeros habituales puedan viajar y abonar a fin de mes, y enviá avisos de cobro por WhatsApp.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setModalNuevaEmpresaOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-sm transition-colors"
          >
            <span>🏢 + Nueva Empresa / Institución</span>
          </button>
          <button
            onClick={() => cargarClientes(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-sm transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            Actualizar Lista
          </button>
        </div>
      </div>

      {/* Tarjetas KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Clientes</span>
            <span className="p-2 rounded-xl bg-blue-50 text-blue-600">
              <Users className="w-5 h-5" />
            </span>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-bold text-slate-900">{totalClientes}</span>
            <span className="text-xs text-slate-500 ml-2">registrados</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Cuentas Corrientes</span>
            <span className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              <CreditCard className="w-5 h-5" />
            </span>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-bold text-emerald-600">{clientesConCC}</span>
            <span className="text-xs text-slate-500 ml-2">habilitadas</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Saldo Total Adeudado</span>
            <span className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <DollarSign className="w-5 h-5" />
            </span>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-bold text-amber-600">
              ${deudaTotal.toLocaleString('es-AR')}
            </span>
            <span className="text-xs text-slate-500 ml-2">a cobrar</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Viajes en Cta. Cte.</span>
            <span className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
              <Car className="w-5 h-5" />
            </span>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-bold text-slate-900">{totalViajesCC}</span>
            <span className="text-xs text-slate-500 ml-2">acumulados</span>
          </div>
        </div>
      </div>

      {/* Barra de Filtros y Búsqueda */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Input de Búsqueda */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar por nombre, apellido, teléfono, DNI o dirección..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>

          {/* Filtros de Pestaña */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setFiltroCC('todas')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                filtroCC === 'todas'
                  ? 'bg-primary-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Todos ({clientes.length})
            </button>
            <button
              onClick={() => setFiltroCC('habilitadas')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                filtroCC === 'habilitadas'
                  ? 'bg-primary-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Cta. Cte. Activa ({clientesConCC})
            </button>
            <button
              onClick={() => setFiltroCC('con_deuda')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                filtroCC === 'con_deuda'
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Con Saldo Pendiente
            </button>
          </div>
        </div>
      </div>

      {/* Tabla de Clientes */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 text-center">
            <RefreshCw className="w-8 h-8 animate-spin text-primary-600 mx-auto" />
            <p className="text-sm text-slate-500 mt-2">Cargando cartera de clientes...</p>
          </div>
        ) : clientesFiltrados.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <AlertCircle className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-base font-bold text-slate-800">No se encontraron clientes</p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {searchTerm ? 'No hay resultados que coincidan con la búsqueda.' : 'Aún no hay clientes registrados.'}
            </p>
          </div>
        ) : (
          <>
            {/* VISTA MÓVIL (CARDS TÁCTILES) */}
            <div className="block md:hidden divide-y divide-slate-200">
              {clientesFiltrados.map((cliente) => {
                const saldo = cliente.saldoPendiente || cliente.saldoCuentaCorriente || 0;
                const tieneCC = cliente.cuentaCorrienteHabilitada;

                return (
                  <div key={cliente.id} className="p-4 space-y-3 bg-white hover:bg-slate-50/50 transition-colors">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-primary-100 text-primary-700 font-bold text-base flex items-center justify-center shrink-0 shadow-xs">
                          {cliente.nombre?.charAt(0).toUpperCase() || 'C'}
                        </div>
                        <div className="min-w-0">
                          {esEmpresa(cliente) ? (
                            <button
                              type="button"
                              onClick={() => abrirModalEditarEmpresa(cliente)}
                              className="font-bold text-slate-900 hover:text-indigo-600 text-base leading-tight truncate flex items-center gap-1.5 text-left"
                              title="Tocar para editar empresa"
                            >
                              <span className="truncate">{cliente.nombre} {cliente.apellido}</span>
                              <Pencil className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                            </button>
                          ) : (
                            <h4 className="font-bold text-slate-900 text-base leading-tight truncate">
                              {cliente.nombre} {cliente.apellido}
                            </h4>
                          )}
                          <p className="text-xs text-slate-500 mt-0.5">
                            DNI: {cliente.dni || 'S/D'} • {cliente.telefono}
                          </p>
                        </div>
                      </div>
                      <span className={`inline-flex px-2.5 py-1 text-[11px] font-semibold rounded-full border shrink-0 ${
                        tieneCC ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}>
                        {tieneCC ? 'Cta. Cte. Activa' : 'Inactiva'}
                      </span>
                    </div>

                    {/* Resumen de Saldo y Viajes */}
                    <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      <div>
                        <span className="text-[10px] text-slate-400 font-medium block">Saldo Pendiente</span>
                        {saldo > 0 ? (
                          <span className="text-sm font-extrabold text-rose-600 block mt-0.5">
                            ${saldo.toLocaleString('es-AR')}
                          </span>
                        ) : (
                          <span className="text-xs font-bold text-emerald-600 block mt-0.5">
                            $0 (Al día)
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-medium block">Viajes en Cta. Cte.</span>
                        <span className="text-xs font-bold text-slate-800 block mt-0.5">
                          {cliente.viajesCuentaCorriente || 0} viajes
                        </span>
                      </div>
                    </div>

                    {/* Botones de acción táctiles para celular */}
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <button
                        onClick={() => handleEnviarWhatsApp(cliente)}
                        className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold transition-all active:scale-95"
                        title="WhatsApp"
                      >
                        <Send className="w-3.5 h-3.5" />
                        WhatsApp
                      </button>
                      <button
                        onClick={() => abrirModalViajes(cliente)}
                        className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-all active:scale-95"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Viajes
                      </button>
                      <button
                        type="button"
                        onClick={() => abrirModalRadiografia(cliente)}
                        className="col-span-3 flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-primary-50 hover:bg-primary-100 text-primary-700 border border-primary-200 text-xs font-bold transition-all active:scale-95"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        Ver Radiografía del Cliente
                      </button>
                      {esEmpresa(cliente) && (
                        <div className="col-span-3 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => abrirModalEditarEmpresa(cliente)}
                            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold transition-all active:scale-95"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Editar Empresa
                          </button>
                          <button
                            type="button"
                            onClick={() => abrirModalGestionEmpresa(cliente)}
                            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition-all active:scale-95"
                          >
                            <Users className="w-3.5 h-3.5" />
                            Admins / DNIs
                          </button>
                        </div>
                      )}
                      {saldo > 0 ? (
                        <button
                          onClick={() => abrirModalRegistrarPago(cliente)}
                          className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold shadow-xs active:scale-95 transition-all"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          Cobrar
                        </button>
                      ) : (
                        <button
                          onClick={() => abrirModalConfigCC(cliente)}
                          className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-all active:scale-95"
                        >
                          <Settings className="w-3.5 h-3.5" />
                          Config
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* VISTA ESCRITORIO (TABLA) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-3.5 px-4">Cliente</th>
                  <th className="py-3.5 px-4">Teléfono / DNI</th>
                  <th className="py-3.5 px-4">Cuenta Corriente</th>
                  <th className="py-3.5 px-4 text-center">Viajes Cta. Cte.</th>
                  <th className="py-3.5 px-4 text-right">Saldo Pendiente ($)</th>
                  <th className="py-3.5 px-4 text-center">Aviso WhatsApp</th>
                  <th className="py-3.5 px-4 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {clientesFiltrados.map((cliente) => {
                  const saldo = cliente.saldoPendiente || cliente.saldoCuentaCorriente || 0;
                  const tieneCC = cliente.cuentaCorrienteHabilitada;

                  return (
                    <tr key={cliente.id} className="hover:bg-slate-50/80 transition-colors">
                      {/* Cliente */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-primary-100 text-primary-700 font-bold flex items-center justify-center shrink-0">
                            {cliente.nombre?.charAt(0).toUpperCase() || 'C'}
                          </div>
                          <div>
                            {esEmpresa(cliente) ? (
                              <button
                                type="button"
                                onClick={() => abrirModalEditarEmpresa(cliente)}
                                className="font-bold text-slate-900 hover:text-indigo-600 text-sm flex items-center gap-1.5 text-left transition-colors"
                                title="Seleccionar para editar empresa"
                              >
                                <span>{cliente.nombre} {cliente.apellido}</span>
                                <Pencil className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                              </button>
                            ) : (
                              <span className="font-bold text-slate-900 text-sm block">
                                {cliente.nombre} {cliente.apellido}
                              </span>
                            )}
                            {cliente.direccion && (
                              <span className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5 truncate max-w-[200px]">
                                <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                {cliente.direccion}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Teléfono / DNI */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="space-y-0.5">
                          <span className="font-mono text-slate-800 font-medium block">
                            {cliente.telefono || 'Sin teléfono'}
                          </span>
                          <span className="text-[11px] text-slate-500 block font-mono">
                            DNI: {cliente.dni || '-'}
                          </span>
                        </div>
                      </td>

                      {/* Switch Cuenta Corriente */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleToggleCC(cliente)}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                              tieneCC ? 'bg-emerald-500' : 'bg-slate-200'
                            }`}
                            title={tieneCC ? 'Desactivar cuenta corriente' : 'Activar cuenta corriente'}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                                tieneCC ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                          <span
                            className={`text-xs font-semibold ${
                              tieneCC ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {tieneCC ? 'Habilitada' : 'No activa'}
                          </span>
                        </div>

                        {tieneCC ? (
                          <div className="mt-1.5 space-y-1">
                            <div className="flex items-center gap-1 text-[10px] text-slate-500">
                              <span>Límite: <strong className="text-slate-700">${cliente.limiteCuentaCorriente ? Number(cliente.limiteCuentaCorriente).toLocaleString('es-AR') : 'Sin tope'}</strong></span>
                            </div>
                            <div>
                              {cliente.tipoTarifa === 'PERSONALIZADA' ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                  <Tag className="w-2.5 h-2.5" />
                                  Especial (Tr: ${cliente.tarifaPrecioTramo || 0} | Km: ${cliente.tarifaValorKm || 0})
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-600">
                                  Tarifa Normal
                                </span>
                              )}
                            </div>
                            <button
                              onClick={() => abrirModalConfigCC(cliente)}
                              className="text-[10px] text-primary-600 hover:text-primary-800 font-bold flex items-center gap-1 hover:underline"
                            >
                              <Settings className="w-3 h-3" />
                              Configurar Tarifa / Límite
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => abrirModalConfigCC({ ...cliente, cuentaCorrienteHabilitada: true })}
                            className="mt-1 text-[10px] text-slate-400 hover:text-primary-600 font-medium flex items-center gap-1"
                          >
                            <span>+ Activar y fijar tarifa</span>
                          </button>
                        )}
                      </td>

                      {/* Viajes Cta Cte */}
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <span className="font-bold text-slate-800 text-sm">
                          {cliente.viajesCuentaCorriente || 0}
                        </span>
                        <span className="text-[10px] text-slate-400 block">
                          de {cliente.totalViajes || 0} totales
                        </span>
                      </td>

                      {/* Saldo Pendiente */}
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {saldo > 0 ? (
                          <div className="inline-block bg-red-50 text-red-700 border border-red-200 px-2.5 py-1 rounded-xl text-right">
                            <span className="font-bold text-sm block">
                              ${saldo.toLocaleString('es-AR')}
                            </span>
                            <span className="text-[10px] text-red-600 block">Pendiente de pago</span>
                          </div>
                        ) : (
                          <span className="inline-block bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-xl font-bold">
                            $0 (Al día)
                          </span>
                        )}
                      </td>

                      {/* Botón WhatsApp */}
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <button
                          onClick={() => handleEnviarWhatsApp(cliente)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-xs transition-colors"
                          title="Enviar recordatorio de saldo por WhatsApp"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </button>
                      </td>

                      {/* Acciones */}
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          {esEmpresa(cliente) && (
                            <>
                              <button
                                type="button"
                                onClick={() => abrirModalEditarEmpresa(cliente)}
                                className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold text-xs transition-colors"
                                title="Editar datos de la empresa"
                              >
                                <Pencil className="w-3.5 h-3.5 inline mr-1" />
                                Editar
                              </button>
                              <button
                                type="button"
                                onClick={() => abrirModalGestionEmpresa(cliente)}
                                className="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs transition-colors"
                                title="Asignar administrador y DNIs autorizados a viajar"
                              >
                                <Users className="w-3.5 h-3.5 inline mr-1" />
                                Admins / DNIs
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => abrirModalRadiografia(cliente)}
                            className="px-2.5 py-1.5 rounded-xl bg-primary-50 hover:bg-primary-100 text-primary-700 font-semibold text-xs transition-colors"
                            title="Ver radiografía completa del cliente"
                          >
                            <Activity className="w-3.5 h-3.5 inline mr-1" />
                            Radiografía
                          </button>
                          <button
                            onClick={() => abrirModalViajes(cliente)}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors"
                            title="Ver todos los viajes del cliente"
                          >
                            <FileText className="w-3.5 h-3.5 inline mr-1" />
                            Viajes
                          </button>

                          {saldo > 0 && (
                            <button
                              onClick={() => abrirModalRegistrarPago(cliente)}
                              className="px-2.5 py-1.5 rounded-xl bg-primary-50 hover:bg-primary-100 text-primary-700 font-semibold text-xs transition-colors"
                              title="Registrar pago del cliente para descontar saldo"
                            >
                              <Receipt className="w-3.5 h-3.5 inline mr-1" />
                              Cobrar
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

      {/* ============================================================== */}
      {/* MODAL DETALLE DE VIAJES Y CONCILIACIÓN                          */}
      {/* ============================================================== */}
      {modalViajesOpen && clienteSeleccionado && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-3xl w-full border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 flex flex-col max-h-[85vh]">
            {/* Header del Modal */}
            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Historial de Cuenta Corriente: {clienteSeleccionado.nombre} {clienteSeleccionado.apellido}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tel: {clienteSeleccionado.telefono} | DNI: {clienteSeleccionado.dni} |{' '}
                  <span className="font-bold text-red-600">
                    Saldo adeudado: ${(clienteSeleccionado.saldoPendiente || clienteSeleccionado.saldoCuentaCorriente || 0).toLocaleString('es-AR')}
                  </span>
                </p>
              </div>
              <button
                onClick={() => setModalViajesOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            {/* Pestañas de Navegación: Viajes vs Abonos */}
            <div className="flex items-center gap-4 px-6 pt-3 border-b border-slate-100 bg-slate-50/50">
              <button
                onClick={() => setTabHistorial('viajes')}
                className={`pb-2.5 px-2 text-xs font-bold border-b-2 transition-colors ${
                  tabHistorial === 'viajes'
                    ? 'border-primary-600 text-primary-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Viajes Realizados ({viajesFiltrados.length})
              </button>
              <button
                onClick={() => setTabHistorial('pagos')}
                className={`pb-2.5 px-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 ${
                  tabHistorial === 'pagos'
                    ? 'border-primary-600 text-primary-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                Historial de Abonos / Pagos ({pagosCliente.length})
              </button>
            </div>

            {/* Listado de Viajes o Pagos */}
            <div className="p-6 flex-1 overflow-y-auto space-y-3">
              {loadingViajes ? (
                <div className="p-12 text-center">
                  <RefreshCw className="w-8 h-8 animate-spin text-primary-600 mx-auto" />
                  <p className="text-sm text-slate-500 mt-2">Cargando datos...</p>
                </div>
              ) : tabHistorial === 'viajes' ? (
                <>
                <div className="flex flex-wrap items-center gap-2">
                  {([
                    ['cc', `🏛️ Cuenta Corriente (${viajesCC.length})`],
                    ['otros', `💵 Efectivo / Transferencia (${viajesOtros.length})`],
                    ['todos', `Todos (${viajesCliente.length})`],
                  ] as const).map(([valor, etiqueta]) => (
                    <button
                      key={valor}
                      onClick={() => setFiltroPagoViajes(valor)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-colors ${
                        filtroPagoViajes === valor
                          ? 'bg-primary-600 text-white border-primary-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {etiqueta}
                    </button>
                  ))}
                </div>
                {viajesFiltrados.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-8">
                    {filtroPagoViajes === 'cc'
                      ? 'Este cliente no tiene viajes en cuenta corriente.'
                      : filtroPagoViajes === 'otros'
                        ? 'Este cliente no tiene viajes abonados en efectivo o transferencia.'
                        : 'Este cliente no tiene viajes registrados.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                    {viajesFiltrados.map((viaje) => {
                      const f = new Date(viaje.fecha);
                      const esCC = viaje.metodoPago === 'CUENTA_CORRIENTE';

                      return (
                        <div
                          key={viaje.id}
                          className={`p-4 flex items-center justify-between gap-4 transition-colors ${
                            esCC ? 'bg-amber-50/30' : 'bg-white'
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-900">
                                {f.toLocaleDateString('es-AR')} -{' '}
                                {f.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  esCC
                                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {esCC ? '🏛️ Cuenta Corriente' : `💵 ${viaje.metodoPago || 'Efectivo'}`}
                              </span>
                              <span className="text-[10px] text-slate-500 font-semibold">{viaje.estado}</span>
                            </div>

                            <div className="text-xs text-slate-700">
                              <span className="font-bold text-emerald-600">O:</span> {viaje.origen} →{' '}
                              <span className="font-bold text-red-500">D:</span> {viaje.destino}
                            </div>

                            {viaje.chofer && (
                              <p className="text-[11px] text-slate-500">
                                Móvil: {viaje.vehiculo?.patente || '-'} | Chofer: {viaje.chofer.nombre}{' '}
                                {viaje.chofer.apellido}
                              </p>
                            )}
                          </div>

                          <div className="text-right shrink-0">
                            <span className="text-base font-bold text-slate-900 block">
                              ${Number(viaje.precioCobrado ?? viaje.precio ?? 0).toLocaleString('es-AR')}
                            </span>
                            {viaje.precioCobrado !== undefined &&
                              Number(viaje.precioCobrado) !== Number(viaje.precio || 0) && (
                                <span className="text-[10px] text-slate-500 block">
                                  Chofer: ${Number(viaje.precio || 0).toLocaleString('es-AR')}
                                </span>
                              )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                </>
              ) : (
                /* Tab de Historial de Pagos / Abonos */
                pagosCliente.length === 0 ? (
                  <div className="p-12 text-center">
                    <Receipt className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-700">No hay abonos registrados para este cliente</p>
                    <p className="text-xs text-slate-400 mt-1">Los pagos parciales y totales que registre figurarán detallados aquí.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                    {pagosCliente.map((pago) => {
                      const f = new Date(pago.fecha);
                      const esParcial = pago.saldoRestante > 0;
                      return (
                        <div key={pago.id} className="p-4 flex items-center justify-between gap-4 bg-white hover:bg-slate-50 transition-colors">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-900">
                                {f.toLocaleDateString('es-AR')} - {f.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs
                              </span>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                esParcial ? 'bg-amber-100 text-amber-900 border border-amber-200' : 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                              }`}>
                                {esParcial ? 'Abono Parcial' : 'Pago Total'}
                              </span>
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                                {pago.metodoPago || 'Efectivo'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600">
                              {pago.observaciones || 'Sin observaciones'}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Deuda anterior: <span className="font-semibold text-slate-700">${Number(pago.saldoAnterior).toLocaleString('es-AR')}</span> → Saldo restante: <span className={`font-semibold ${pago.saldoRestante > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>${Number(pago.saldoRestante).toLocaleString('es-AR')}</span>
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-base font-extrabold text-emerald-600 block">
                              -${Number(pago.monto).toLocaleString('es-AR')}
                            </span>
                            <span className="text-[10px] text-slate-400 font-medium">Abonado</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              )}
            </div>

            {/* Footer Modal con Botón Registrar Pago */}
            <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
              <button
                onClick={() => setModalViajesOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200"
              >
                Cerrar
              </button>

              <button
                onClick={() => abrirModalRegistrarPago(clienteSeleccionado)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold shadow-xs"
              >
                <PlusCircle className="w-4 h-4" />
                Registrar Cobro / Abono
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL REGISTRAR PAGO A CUENTA CORRIENTE                        */}
      {/* ============================================================== */}
      {modalPagoOpen && clienteSeleccionado && (() => {
        const saldoActual = Number(clienteSeleccionado.saldoPendiente ?? clienteSeleccionado.saldoCuentaCorriente ?? 0);
        const montoNum = parseFloat(montoPago) || 0;
        const saldoRestanteEstimado = Math.max(0, saldoActual - montoNum);
        const superaDeuda = montoNum > saldoActual;
        const esTotal = montoNum === saldoActual && saldoActual > 0;
        const esParcial = montoNum > 0 && montoNum < saldoActual;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white rounded-3xl max-w-lg w-full border border-slate-200 shadow-2xl p-6 space-y-5 animate-in fade-in zoom-in-95 duration-200">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Registrar Pago / Abono</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Cliente:{' '}
                    <span className="font-bold text-slate-800">
                      {clienteSeleccionado.nombre} {clienteSeleccionado.apellido}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalPagoOpen(false)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                >
                  ✕
                </button>
              </div>

              {/* Tarjeta de Resumen de Deuda */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
                    Deuda Actual en Cta. Cte.
                  </span>
                  <span className="text-2xl font-black text-red-600">
                    ${saldoActual.toLocaleString('es-AR')}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">Acceso Rápido:</span>
                  <div className="flex items-center gap-1.5 mt-1">
                    <button
                      type="button"
                      onClick={() => setMontoPago(saldoActual.toString())}
                      className="px-2.5 py-1 bg-white border border-slate-300 hover:border-emerald-500 hover:text-emerald-700 rounded-lg text-xs font-bold text-slate-700 shadow-2xs transition-colors"
                      title="Pagar la totalidad de la deuda"
                    >
                      Total (100%)
                    </button>
                    {saldoActual >= 2 && (
                      <button
                        type="button"
                        onClick={() => setMontoPago(Math.round(saldoActual * 0.5).toString())}
                        className="px-2.5 py-1 bg-white border border-slate-300 hover:border-primary-500 hover:text-primary-700 rounded-lg text-xs font-bold text-slate-700 shadow-2xs transition-colors"
                        title="Abonar el 50% de la deuda"
                      >
                        50%
                      </button>
                    )}
                    {saldoActual >= 4 && (
                      <button
                        type="button"
                        onClick={() => setMontoPago(Math.round(saldoActual * 0.25).toString())}
                        className="px-2.5 py-1 bg-white border border-slate-300 hover:border-primary-500 hover:text-primary-700 rounded-lg text-xs font-bold text-slate-700 shadow-2xs transition-colors"
                        title="Abonar el 25% de la deuda"
                      >
                        25%
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <form onSubmit={confirmarPago} className="space-y-4">
                {/* Monto a Abonar */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700 uppercase">
                      Monto a Abonar ($) *
                    </label>
                    <span className="text-[11px] text-slate-500">
                      Podés abonar una parte o el total
                    </span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-base">$</span>
                    <input
                      type="number"
                      min="1"
                      max={saldoActual > 0 ? saldoActual : undefined}
                      step="1"
                      required
                      placeholder="Ingresá el importe"
                      value={montoPago}
                      onChange={(e) => setMontoPago(e.target.value)}
                      className="w-full pl-8 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-lg font-black text-slate-900 focus:ring-2 focus:ring-primary-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Banner de Estado Dinámico */}
                {superaDeuda ? (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>El monto ingresado ($<strong>{montoNum.toLocaleString('es-AR')}</strong>) supera la deuda actual ($<strong>{saldoActual.toLocaleString('es-AR')}</strong>).</span>
                  </div>
                ) : esTotal ? (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                      <div>
                        <span className="font-bold block">Pago Total: Cancelación completa</span>
                        <span className="text-[11px] text-emerald-700">La cuenta corriente del cliente quedará en $0 (al día).</span>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-200 text-emerald-900">
                      100%
                    </span>
                  </div>
                ) : esParcial ? (
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-800 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 shrink-0 text-blue-600" />
                      <div>
                        <span className="font-bold block">Abono Parcial</span>
                        <span className="text-[11px] text-blue-700">
                          Quedará debiendo:{' '}
                          <strong className="text-amber-800 font-extrabold">${saldoRestanteEstimado.toLocaleString('es-AR')}</strong>
                        </span>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-200 text-blue-900">
                      Parcial
                    </span>
                  </div>
                ) : null}

                {/* Método de Pago */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1.5">
                    Método de Pago
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setMetodoPagoRegistro('EFECTIVO')}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all text-center ${
                        metodoPagoRegistro === 'EFECTIVO'
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-500/30'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      💵 Efectivo
                    </button>
                    <button
                      type="button"
                      onClick={() => setMetodoPagoRegistro('TRANSFERENCIA')}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all text-center ${
                        metodoPagoRegistro === 'TRANSFERENCIA'
                          ? 'border-blue-600 bg-blue-50 text-blue-800 ring-2 ring-blue-500/30'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      🏦 Transferencia
                    </button>
                    <button
                      type="button"
                      onClick={() => setMetodoPagoRegistro('OTRO')}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all text-center ${
                        metodoPagoRegistro === 'OTRO'
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-2 ring-indigo-500/30'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      💳 Tarjeta / QR
                    </button>
                  </div>
                </div>

                {/* Observaciones */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Comprobante / Detalle (Opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Comprobante transfe #9283, Pago en base, etc."
                    value={notaPago}
                    onChange={(e) => setNotaPago(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:ring-2 focus:ring-primary-500 focus:outline-none"
                  />
                </div>

                {/* Botones de acción */}
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setModalPagoOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={guardandoPago || superaDeuda || montoNum <= 0}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    {guardandoPago
                      ? 'Procesando...'
                      : esTotal
                      ? 'Confirmar Pago Total'
                      : 'Confirmar Abono Parcial'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ============================================================== */}
      {/* MODAL CONFIGURAR CUENTA CORRIENTE Y TARIFA (SIMILAR A ART)     */}
      {/* ============================================================== */}
      {modalConfigCCOpen && clienteConfigCC && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-xl w-full border border-slate-200 shadow-2xl p-6 space-y-5 animate-in fade-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Configurar Cuenta Corriente y Tarifa
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cliente: <span className="font-bold text-slate-800">{clienteConfigCC.nombre} {clienteConfigCC.apellido}</span> | DNI: {clienteConfigCC.dni}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalConfigCCOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <form onSubmit={guardarConfigCC} className="space-y-5">
              {/* Switch de Estado de Cuenta Corriente */}
              <div className="flex items-center justify-between bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">
                    Estado de la Cuenta Corriente
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Permite al cliente viajar sin abonar al momento y acumular saldo.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setConfigCCForm({ ...configCCForm, habilitada: !configCCForm.habilitada })}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    configCCForm.habilitada ? 'bg-emerald-500' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                      configCCForm.habilitada ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Límite de Crédito */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Límite Máximo de Saldo ($)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">$</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0 para sin límite"
                    value={configCCForm.limite || ''}
                    onChange={(e) => setConfigCCForm({ ...configCCForm, limite: parseFloat(e.target.value) || 0 })}
                    className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:bg-white focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <span className="text-[10px] text-slate-400 block mt-1">
                  Dejá en 0 si no querés aplicar un tope de corte automático.
                </span>
              </div>

              {/* ESQUEMA TARIFARIO (SIMILAR A ART) */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-primary-600" />
                    Esquema de Tarifa para este Cliente
                  </label>
                  <span className="text-[10px] font-semibold text-slate-400">Modelo tipo ART</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Opción 1: Lista Normal */}
                  <label
                    className={`p-3.5 rounded-2xl border-2 cursor-pointer transition-all flex items-start gap-3 ${
                      configCCForm.tipoTarifa === 'LISTA_NORMAL'
                        ? 'border-primary-600 bg-primary-50/40 text-primary-950'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="tipoTarifa"
                      value="LISTA_NORMAL"
                      checked={configCCForm.tipoTarifa === 'LISTA_NORMAL'}
                      onChange={() => setConfigCCForm({ ...configCCForm, tipoTarifa: 'LISTA_NORMAL' })}
                      className="mt-0.5 text-primary-600"
                    />
                    <div>
                      <span className="text-xs font-bold block">Tarifa Normal de la Remisería</span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">
                        Abona el mismo precio que cualquier cliente estándar.
                      </span>
                    </div>
                  </label>

                  {/* Opción 2: Tarifa Especial / Personalizada */}
                  <label
                    className={`p-3.5 rounded-2xl border-2 cursor-pointer transition-all flex items-start gap-3 ${
                      configCCForm.tipoTarifa === 'PERSONALIZADA'
                        ? 'border-amber-500 bg-amber-50/40 text-amber-950'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="tipoTarifa"
                      value="PERSONALIZADA"
                      checked={configCCForm.tipoTarifa === 'PERSONALIZADA'}
                      onChange={() => setConfigCCForm({ ...configCCForm, tipoTarifa: 'PERSONALIZADA' })}
                      className="mt-0.5 text-amber-600"
                    />
                    <div>
                      <span className="text-xs font-bold block">Tarifa Especial / Diferenciada</span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">
                        Precios corporativos o preferenciales acordados por viaje y Km.
                      </span>
                    </div>
                  </label>
                </div>

                {/* Subformulario de Tarifa Especial */}
                {configCCForm.tipoTarifa === 'PERSONALIZADA' && (
                  <div className="bg-amber-50/50 border border-amber-200 rounded-2xl p-4 space-y-4 animate-in fade-in duration-200">
                    <span className="text-xs font-bold text-amber-900 block">
                      Valores Acordados con el Cliente:
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                          Precio Tramo / Base ($) *
                        </label>
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">$</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            required
                            placeholder="0"
                            value={configCCForm.tarifaPrecioTramo || ''}
                            onChange={(e) => setConfigCCForm({ ...configCCForm, tarifaPrecioTramo: parseFloat(e.target.value) || 0 })}
                            className="w-full pl-6 pr-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                          />
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5">0 a 1 Km (bajada)</span>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                          Valor por Km ($) *
                        </label>
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">$</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            required
                            placeholder="0"
                            value={configCCForm.tarifaValorKm || ''}
                            onChange={(e) => setConfigCCForm({ ...configCCForm, tarifaValorKm: parseFloat(e.target.value) || 0 })}
                            className="w-full pl-6 pr-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                          />
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5">Km adicional</span>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                          Hora de Espera ($)
                        </label>
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">$</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="0"
                            value={configCCForm.tarifaValorHoraEspera || ''}
                            onChange={(e) => setConfigCCForm({ ...configCCForm, tarifaValorHoraEspera: parseFloat(e.target.value) || 0 })}
                            className="w-full pl-6 pr-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                          />
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5">Espera por hora</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* LO QUE SE LE PAGA AL CHOFER */}
              <div className="space-y-3 pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-slate-800 block">🚗 Lo que se le paga al chofer</span>
                    <span className="text-[11px] text-slate-500 block mt-0.5">
                      Tarifa con la que se liquida al chofer los viajes de este cliente.
                    </span>
                  </div>
                  <div className="flex gap-1 bg-slate-100 p-0.5 rounded-lg shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfigCCForm({ ...configCCForm, pagaChoferTipo: 'LISTA_NORMAL' })}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                        configCCForm.pagaChoferTipo === 'LISTA_NORMAL'
                          ? 'bg-white text-primary-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-800'
                      }`}
                    >
                      Tarifa Normal
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfigCCForm({ ...configCCForm, pagaChoferTipo: 'PERSONALIZADO' })}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                        configCCForm.pagaChoferTipo === 'PERSONALIZADO'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-800'
                      }`}
                    >
                      Personalizado
                    </button>
                  </div>
                </div>

                {configCCForm.pagaChoferTipo === 'PERSONALIZADO' && (
                  <div className="bg-emerald-50/60 border border-emerald-200 rounded-2xl p-4 animate-in fade-in duration-200">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                          Precio Tramo / Base ($) *
                        </label>
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">$</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            required
                            placeholder="0"
                            value={configCCForm.choferPrecioTramo || ''}
                            onChange={(e) => setConfigCCForm({ ...configCCForm, choferPrecioTramo: parseFloat(e.target.value) || 0 })}
                            className="w-full pl-6 pr-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                          />
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5">0 a 1 Km (bajada)</span>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                          Valor por Km ($) *
                        </label>
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">$</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            required
                            placeholder="0"
                            value={configCCForm.choferValorKm || ''}
                            onChange={(e) => setConfigCCForm({ ...configCCForm, choferValorKm: parseFloat(e.target.value) || 0 })}
                            className="w-full pl-6 pr-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                          />
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5">Km adicional</span>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                          Hora de Espera ($)
                        </label>
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">$</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="0"
                            value={configCCForm.choferValorHoraEspera || ''}
                            onChange={(e) => setConfigCCForm({ ...configCCForm, choferValorHoraEspera: parseFloat(e.target.value) || 0 })}
                            className="w-full pl-6 pr-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                          />
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5">Espera por hora</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Botones de acción */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalConfigCCOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoConfigCC}
                  className="px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold shadow-xs disabled:opacity-50"
                >
                  {guardandoConfigCC ? 'Guardando...' : 'Guardar Configuración'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL NUEVA EMPRESA / INSTITUCIÓN (CÓDIGO ÚNICO + CTA CTE) */}
      {modalNuevaEmpresaOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-visible my-auto">
            <div className="bg-indigo-600 text-white px-6 py-4 rounded-t-2xl flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base">🏢 Nueva Empresa / Institución</h3>
                <p className="text-xs text-indigo-100">Se crea con Cuenta Corriente activa y código único</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalNuevaEmpresaOpen(false);
                  setSugerenciasDireccionEmpresa([]);
                }}
                className="text-white/80 hover:text-white text-xl leading-none"
              >
                ×
              </button>
            </div>
            <form onSubmit={handleCrearEmpresa} className="p-5 space-y-3.5 max-h-[82vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nombre de Empresa / Institución *</label>
                <input
                  type="text"
                  required
                  value={nuevaEmpresaForm.nombre}
                  onChange={(e) => setNuevaEmpresaForm({ ...nuevaEmpresaForm, nombre: e.target.value })}
                  placeholder="Ej: Amcor / Hogar de Abrigo"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">CUIT de la Empresa *</label>
                  <input
                    type="text"
                    required
                    maxLength={13}
                    value={nuevaEmpresaForm.cuit}
                    onChange={(e) =>
                      setNuevaEmpresaForm({
                        ...nuevaEmpresaForm,
                        cuit: e.target.value.replace(/[^\d-]/g, ''),
                      })
                    }
                    placeholder="Ej: 30-71234567-9"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Código Único *</label>
                  <input
                    type="text"
                    required
                    maxLength={20}
                    value={nuevaEmpresaForm.codigoUnico}
                    onChange={(e) =>
                      setNuevaEmpresaForm({
                        ...nuevaEmpresaForm,
                        codigoUnico: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                      })
                    }
                    placeholder="Ej: AMCOR, HOGAR"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono uppercase"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500 -mt-2">
                Los empleados usarán el CUIT + su DNI en la App Cliente para validar que están autorizados.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Teléfono (opcional)</label>
                  <input
                    type="tel"
                    value={nuevaEmpresaForm.telefono}
                    onChange={(e) => setNuevaEmpresaForm({ ...nuevaEmpresaForm, telefono: e.target.value })}
                    placeholder="Ej: 2346..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">PIN App (opcional)</label>
                  <input
                    type="text"
                    maxLength={6}
                    value={nuevaEmpresaForm.pin}
                    onChange={(e) =>
                      setNuevaEmpresaForm({ ...nuevaEmpresaForm, pin: e.target.value.replace(/\D/g, '') })
                    }
                    placeholder="Default: 123456"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="relative">
                <label className="block text-xs font-bold text-slate-700 mb-1">Dirección de Sede / Planta</label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={nuevaEmpresaForm.direccion}
                    onChange={(e) => {
                      setDireccionEmpresaSeleccionada(false);
                      setNuevaEmpresaForm({ ...nuevaEmpresaForm, direccion: e.target.value });
                    }}
                    placeholder="Ej: Parque Industrial Chivilcoy, Av. Sarmiento..."
                    className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                  {buscandoDireccionEmpresa && (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-500 absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                </div>
                {sugerenciasDireccionEmpresa.length > 0 && (
                  <ul className="absolute z-50 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-slate-100">
                    {sugerenciasDireccionEmpresa.map((sug: any, idx: number) => (
                      <li key={idx}>
                        <button
                          type="button"
                          onClick={() => {
                            setNuevaEmpresaForm({
                              ...nuevaEmpresaForm,
                              direccion: sug.display_name || sug.address || '',
                            });
                            setDireccionEmpresaSeleccionada(true);
                            setSugerenciasDireccionEmpresa([]);
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-indigo-50 text-xs text-slate-700 flex items-start gap-2 transition-colors"
                        >
                          <MapPin className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
                          <span className="leading-snug">{sug.display_name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {/* PRECIO QUE SE LE COBRA A LA EMPRESA */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">💰 Precio que se le cobra a la empresa</span>
                  <div className="flex gap-1 bg-slate-100 p-0.5 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setNuevaEmpresaForm({ ...nuevaEmpresaForm, tipoTarifa: 'LISTA_NORMAL' })}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                        nuevaEmpresaForm.tipoTarifa === 'LISTA_NORMAL'
                          ? 'bg-white text-indigo-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-800'
                      }`}
                    >
                      Tarifa Normal
                    </button>
                    <button
                      type="button"
                      onClick={() => setNuevaEmpresaForm({ ...nuevaEmpresaForm, tipoTarifa: 'PERSONALIZADA' })}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                        nuevaEmpresaForm.tipoTarifa === 'PERSONALIZADA'
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-800'
                      }`}
                    >
                      Personalizada
                    </button>
                  </div>
                </div>
                {nuevaEmpresaForm.tipoTarifa === 'PERSONALIZADA' && (
                  <div className="grid grid-cols-3 gap-2 bg-amber-50/70 border border-amber-200 rounded-xl p-3">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-1">Base / Tramo ($)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        value={nuevaEmpresaForm.tarifaPrecioTramo || ''}
                        onChange={(e) =>
                          setNuevaEmpresaForm({ ...nuevaEmpresaForm, tarifaPrecioTramo: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-1">Valor Km ($)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        value={nuevaEmpresaForm.tarifaValorKm || ''}
                        onChange={(e) =>
                          setNuevaEmpresaForm({ ...nuevaEmpresaForm, tarifaValorKm: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-1">Espera / hora ($)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={nuevaEmpresaForm.tarifaValorHoraEspera || ''}
                        onChange={(e) =>
                          setNuevaEmpresaForm({ ...nuevaEmpresaForm, tarifaValorHoraEspera: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* LO QUE SE LE PAGA AL CHOFER */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">🚗 Lo que se le paga al chofer</span>
                  <div className="flex gap-1 bg-slate-100 p-0.5 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setNuevaEmpresaForm({ ...nuevaEmpresaForm, pagaChoferTipo: 'LISTA_NORMAL' })}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                        nuevaEmpresaForm.pagaChoferTipo === 'LISTA_NORMAL'
                          ? 'bg-white text-indigo-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-800'
                      }`}
                    >
                      Tarifa Normal
                    </button>
                    <button
                      type="button"
                      onClick={() => setNuevaEmpresaForm({ ...nuevaEmpresaForm, pagaChoferTipo: 'PERSONALIZADO' })}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                        nuevaEmpresaForm.pagaChoferTipo === 'PERSONALIZADO'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-800'
                      }`}
                    >
                      Personalizado
                    </button>
                  </div>
                </div>
                {nuevaEmpresaForm.pagaChoferTipo === 'PERSONALIZADO' && (
                  <div className="grid grid-cols-3 gap-2 bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-1">Base / Tramo ($)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        value={nuevaEmpresaForm.choferPrecioTramo || ''}
                        onChange={(e) =>
                          setNuevaEmpresaForm({ ...nuevaEmpresaForm, choferPrecioTramo: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-1">Valor Km ($)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        value={nuevaEmpresaForm.choferValorKm || ''}
                        onChange={(e) =>
                          setNuevaEmpresaForm({ ...nuevaEmpresaForm, choferValorKm: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-1">Espera / hora ($)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={nuevaEmpresaForm.choferValorHoraEspera || ''}
                        onChange={(e) =>
                          setNuevaEmpresaForm({ ...nuevaEmpresaForm, choferValorHoraEspera: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* ADMIN DE LA EMPRESA (Obligatorio) */}
              <div className="pt-2 border-t border-slate-100 space-y-2 bg-indigo-50/50 p-3 rounded-xl border border-indigo-100">
                <span className="text-xs font-bold text-indigo-900 block">
                  👤 Administrador de la Cuenta *
                </span>
                <p className="text-[11px] text-indigo-700">
                  Ingresá el DNI del encargado de la empresa. Al entrar a la App Cliente con su DNI, podrá cargar y quitar los DNIs autorizados a viajar.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    maxLength={8}
                    value={nuevaEmpresaForm.adminDni}
                    onChange={(e) =>
                      setNuevaEmpresaForm({ ...nuevaEmpresaForm, adminDni: e.target.value.replace(/\D/g, '') })
                    }
                    placeholder="DNI Admin (7-8 díg) *"
                    className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-mono"
                  />
                  <input
                    type="text"
                    value={nuevaEmpresaForm.adminNombre}
                    onChange={(e) => setNuevaEmpresaForm({ ...nuevaEmpresaForm, adminNombre: e.target.value })}
                    placeholder="Nombre (opcional)"
                    className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs"
                  />
                  <input
                    type="text"
                    value={nuevaEmpresaForm.adminApellido}
                    onChange={(e) => setNuevaEmpresaForm({ ...nuevaEmpresaForm, adminApellido: e.target.value })}
                    placeholder="Apellido (opcional)"
                    className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalNuevaEmpresaOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creandoEmpresa}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  {creandoEmpresa ? 'Creando...' : 'Crear Empresa (Cta. Cte.)'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL GESTIÓN DE ADMINS Y DNIs AUTORIZADOS DE EMPRESA */}
      {modalGestionEmpresaOpen && gestionEmpresaCliente && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full border border-slate-200 my-auto">
            <div className="bg-indigo-600 text-white px-6 py-4 rounded-t-2xl flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base">👥 Admins y Autorizados — {gestionEmpresaCliente.nombre}</h3>
                <p className="text-xs text-indigo-100">
                  Solo el dueño de la remisería y los admins asignados aquí pueden cargar DNIs autorizados a viajar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalGestionEmpresaOpen(false)}
                className="text-white/80 hover:text-white text-xl leading-none"
              >
                ×
              </button>
            </div>

            <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
              {cargandoGestion ? (
                <div className="py-10 text-center text-sm text-slate-500">Cargando...</div>
              ) : (
                <>
                  {/* SECCIÓN ADMINS */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                      🔑 Administradores de la Cuenta ({gestionAdmins.length})
                    </h4>
                    <form onSubmit={handleAsignarAdmin} className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                      <input
                        type="text"
                        required
                        maxLength={8}
                        value={nuevoAdminDni}
                        onChange={(e) => setNuevoAdminDni(e.target.value.replace(/\D/g, ''))}
                        placeholder="DNI Admin *"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white"
                      />
                      <input
                        type="text"
                        value={nuevoAdminNombre}
                        onChange={(e) => setNuevoAdminNombre(e.target.value)}
                        placeholder="Nombre"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                      />
                      <input
                        type="text"
                        value={nuevoAdminApellido}
                        onChange={(e) => setNuevoAdminApellido(e.target.value)}
                        placeholder="Apellido"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                      />
                      <button
                        type="submit"
                        disabled={guardandoAdmin}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                      >
                        {guardandoAdmin ? 'Asignando...' : '+ Asignar Admin'}
                      </button>
                    </form>

                    {gestionAdmins.length === 0 ? (
                      <p className="text-xs text-slate-400 italic">No hay administradores asignados todavía.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                        {gestionAdmins.map((adm) => (
                          <div key={adm.id} className="flex items-center justify-between px-3 py-2 text-xs bg-white">
                            <div>
                              <span className="font-bold text-slate-800">{adm.nombre} {adm.apellido}</span>
                              <span className="ml-2 font-mono text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                DNI {adm.dni}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleQuitarAdmin(adm.adminClienteId)}
                              className="text-rose-600 hover:underline font-semibold"
                            >
                              Quitar
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* SECCIÓN DNIs AUTORIZADOS */}
                  <div className="space-y-3 pt-3 border-t border-slate-200">
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                      🪪 DNIs Autorizados a Viajar ({gestionAutorizados.length})
                    </h4>
                    <form onSubmit={handleAgregarAutorizado} className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-emerald-50/50 p-3 rounded-xl border border-emerald-200">
                      <input
                        type="text"
                        required
                        maxLength={8}
                        value={nuevoAutDni}
                        onChange={(e) => setNuevoAutDni(e.target.value.replace(/\D/g, ''))}
                        placeholder="DNI Autorizado *"
                        className="px-2.5 py-1.5 rounded-lg border border-emerald-300 text-xs font-mono bg-white"
                      />
                      <input
                        type="text"
                        value={nuevoAutNombre}
                        onChange={(e) => setNuevoAutNombre(e.target.value)}
                        placeholder="Nombre"
                        className="px-2.5 py-1.5 rounded-lg border border-emerald-300 text-xs bg-white"
                      />
                      <input
                        type="text"
                        value={nuevoAutApellido}
                        onChange={(e) => setNuevoAutApellido(e.target.value)}
                        placeholder="Apellido"
                        className="px-2.5 py-1.5 rounded-lg border border-emerald-300 text-xs bg-white"
                      />
                      <button
                        type="submit"
                        disabled={guardandoAut}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                      >
                        {guardandoAut ? 'Guardando...' : '+ Autorizar DNI'}
                      </button>
                    </form>

                    {gestionAutorizados.length === 0 ? (
                      <p className="text-xs text-slate-400 italic">No hay DNIs autorizados cargados aún.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                        {gestionAutorizados.map((aut) => (
                          <div key={aut.id} className="flex items-center justify-between px-3 py-2 text-xs bg-white">
                            <div>
                              <span className="font-mono font-bold text-slate-800 mr-2">DNI {aut.dni}</span>
                              {(aut.nombre || aut.apellido) && (
                                <span className="text-slate-600">{[aut.nombre, aut.apellido].filter(Boolean).join(' ')}</span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleEliminarAutorizado(aut.id)}
                              className="text-rose-600 hover:underline font-semibold"
                            >
                              Quitar
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Editar Empresa / Institución */}
      {modalEditarEmpresaOpen && empresaParaEditar && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-visible my-auto">
            <div className="bg-indigo-600 text-white px-6 py-4 rounded-t-2xl flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base">🏢 Editar Empresa / Institución</h3>
                <p className="text-xs text-indigo-100">{empresaParaEditar.nombre}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalEditarEmpresaOpen(false);
                  setEmpresaParaEditar(null);
                }}
                className="text-white/80 hover:text-white text-xl leading-none"
              >
                ×
              </button>
            </div>
            <form onSubmit={handleGuardarEdicionEmpresa} className="p-5 space-y-3.5 max-h-[82vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nombre de Empresa / Institución *</label>
                <input
                  type="text"
                  required
                  value={editarEmpresaForm.nombre}
                  onChange={(e) => setEditarEmpresaForm({ ...editarEmpresaForm, nombre: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">CUIT de la Empresa *</label>
                  <input
                    type="text"
                    required
                    maxLength={13}
                    value={editarEmpresaForm.cuit}
                    onChange={(e) =>
                      setEditarEmpresaForm({
                        ...editarEmpresaForm,
                        cuit: e.target.value.replace(/[^\d-]/g, ''),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Código Único *</label>
                  <input
                    type="text"
                    required
                    maxLength={20}
                    value={editarEmpresaForm.codigoUnico}
                    onChange={(e) =>
                      setEditarEmpresaForm({
                        ...editarEmpresaForm,
                        codigoUnico: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono uppercase"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Teléfono (opcional)</label>
                  <input
                    type="tel"
                    value={editarEmpresaForm.telefono}
                    onChange={(e) => setEditarEmpresaForm({ ...editarEmpresaForm, telefono: e.target.value })}
                    placeholder="Ej: 2346..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Nuevo PIN App (opcional)</label>
                  <input
                    type="text"
                    maxLength={6}
                    value={editarEmpresaForm.pin}
                    onChange={(e) =>
                      setEditarEmpresaForm({ ...editarEmpresaForm, pin: e.target.value.replace(/\D/g, '') })
                    }
                    placeholder="Dejar vacío para mantener"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Dirección de Sede / Planta</label>
                <input
                  type="text"
                  value={editarEmpresaForm.direccion}
                  onChange={(e) => setEditarEmpresaForm({ ...editarEmpresaForm, direccion: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Observaciones</label>
                <textarea
                  rows={2}
                  value={editarEmpresaForm.observaciones}
                  onChange={(e) => setEditarEmpresaForm({ ...editarEmpresaForm, observaciones: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setModalEditarEmpresaOpen(false);
                    setEmpresaParaEditar(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoEdicionEmpresa}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  {guardandoEdicionEmpresa ? 'Guardando...' : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ============================================================== */}
      {/* MODAL RADIOGRAFÍA 360° DEL CLIENTE                             */}
      {/* ============================================================== */}
      {modalRadiografiaOpen && clienteSeleccionado && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-slate-100 dark:border-slate-800 animate-scale-up">
            {/* Header */}
            <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 bg-slate-50/70 dark:bg-slate-800/40">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-primary-100 text-primary-700 font-bold text-lg flex items-center justify-center shrink-0">
                  {clienteSeleccionado.nombre?.charAt(0).toUpperCase() || 'C'}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg font-bold text-slate-900 truncate">
                      Radiografía: {clienteSeleccionado.nombre} {clienteSeleccionado.apellido}
                    </h3>
                    {esEmpresa(clienteSeleccionado) && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                        Empresa
                      </span>
                    )}
                    {clienteSeleccionado.cuentaCorrienteHabilitada && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-primary-50 text-primary-700 border border-primary-200">
                        Cta. Cte.
                      </span>
                    )}
                    {!esEmpresa(clienteSeleccionado) && (
                      (radiografiaData?.cliente?.dniVerificado ?? (clienteSeleccionado as any).dniVerificado) ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                          DNI verificado en App
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                          Sin verificar en App
                        </span>
                      )
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>DNI/CUIT: {clienteSeleccionado.cuit || clienteSeleccionado.dni}</span>
                    <span>Tel: {clienteSeleccionado.telefono}</span>
                    {radiografiaData?.cliente?.createdAt && (
                      <span>
                        Cliente desde {new Date(radiografiaData.cliente.createdAt).toLocaleDateString('es-AR')}
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalRadiografiaOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors shrink-0"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
              {loadingRadiografia ? (
                <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2">
                  <RefreshCw className="w-7 h-7 animate-spin text-primary-500" />
                  <p className="text-xs font-medium">Analizando historial del cliente...</p>
                </div>
              ) : !radiografiaData ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  No se pudieron cargar los datos de la radiografía.
                </div>
              ) : (() => {
                const r = radiografiaData.resumen;
                const ultimosViajes = (radiografiaData.ultimosViajes || []) as any[];
                const totalMetodos =
                  (r.metodosPago?.EFECTIVO || 0) +
                  (r.metodosPago?.TRANSFERENCIA || 0) +
                  (r.metodosPago?.CUENTA_CORRIENTE || 0);

                return (
                  <>
                    {/* KPIs principales */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
                        <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                          <span>Facturado Total</span>
                          <DollarSign className="w-4 h-4 text-emerald-500" />
                        </div>
                        <p className="text-lg font-extrabold text-slate-900">
                          ${Number(r.totalFacturado || 0).toLocaleString('es-AR')}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Ticket prom: ${Math.round(Number(r.ticketPromedio || 0)).toLocaleString('es-AR')}
                        </p>
                      </div>

                      <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
                        <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                          <span>Viajes Completados</span>
                          <CheckCircle2 className="w-4 h-4 text-primary-600" />
                        </div>
                        <p className="text-lg font-extrabold text-slate-900">
                          {r.completados} <span className="text-xs font-normal text-slate-400">/ {r.totalViajes}</span>
                        </p>
                        <p className="text-[11px] text-emerald-600 font-semibold mt-0.5">
                          {r.tasaCumplimiento}% cumplimiento
                        </p>
                      </div>

                      <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
                        <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                          <span>Cancelaciones / Impagos</span>
                          <AlertCircle className={`w-4 h-4 ${r.impagos > 0 || r.canceladosPorCliente > 2 ? 'text-red-500' : 'text-amber-500'}`} />
                        </div>
                        <p className="text-lg font-extrabold text-slate-900">
                          {r.canceladosPorCliente} <span className="text-xs font-normal text-slate-400">por cliente</span>
                        </p>
                        <p className={`text-[11px] font-semibold mt-0.5 ${r.impagos > 0 ? 'text-red-600' : 'text-slate-500'}`}>
                          {r.impagos} {r.impagos === 1 ? 'viaje impago' : 'viajes impagos'} · {r.cancelados} canc. totales
                        </p>
                      </div>

                      <div className="p-3.5 rounded-2xl border border-slate-200 bg-white">
                        <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                          <span>Actividad (30 / 90 días)</span>
                          <TrendingUp className="w-4 h-4 text-primary-600" />
                        </div>
                        <p className="text-lg font-extrabold text-slate-900">
                          {r.viajesUltimos30Dias} <span className="text-xs font-normal text-slate-400">/ {r.viajesUltimos90Dias} viajes</span>
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {Number(r.kmTotales || 0).toFixed(1)} km totales
                        </p>
                      </div>
                    </div>

                    {/* Hábitos, Métodos de pago, Lugares frecuentes y Choferes */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Métodos de pago + Fechas */}
                      <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                          <Wallet className="w-3.5 h-3.5 text-primary-600" />
                          Métodos de Pago y Actividad
                        </h4>
                        {totalMetodos === 0 ? (
                          <p className="text-xs text-slate-400 italic">Sin viajes completados aún.</p>
                        ) : (
                          <div className="space-y-2 text-xs">
                            {[
                              { label: 'Efectivo', count: r.metodosPago?.EFECTIVO || 0, color: 'bg-emerald-500' },
                              { label: 'Transferencia', count: r.metodosPago?.TRANSFERENCIA || 0, color: 'bg-blue-500' },
                              { label: 'Cuenta Corriente', count: r.metodosPago?.CUENTA_CORRIENTE || 0, color: 'bg-purple-500' },
                            ].map((m) => {
                              const pct = totalMetodos > 0 ? Math.round((m.count / totalMetodos) * 100) : 0;
                              return (
                                <div key={m.label} className="space-y-1">
                                  <div className="flex justify-between">
                                    <span className="text-slate-700 font-medium">{m.label}</span>
                                    <span className="text-slate-500 font-semibold">{m.count} ({pct}%)</span>
                                  </div>
                                  <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                                    <div className={`h-full rounded-full ${m.color}`} style={{ width: `${pct}%` }} />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        <div className="pt-2 border-t border-slate-200 grid grid-cols-2 gap-2 text-[11px] text-slate-500">
                          <div>
                            <span className="block text-slate-400">Primer viaje</span>
                            <span className="font-semibold text-slate-700">
                              {r.primerViajeFecha ? new Date(r.primerViajeFecha).toLocaleDateString('es-AR') : '-'}
                            </span>
                          </div>
                          <div>
                            <span className="block text-slate-400">Último viaje</span>
                            <span className="font-semibold text-slate-700">
                              {r.ultimoViajeFecha ? new Date(r.ultimoViajeFecha).toLocaleDateString('es-AR') : '-'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Lugares frecuentes y Choferes */}
                      <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-primary-600" />
                          Recorridos y Choferes Frecuentes
                        </h4>
                        <div className="space-y-2.5 text-xs">
                          <div>
                            <p className="text-[11px] font-semibold text-slate-500 mb-1">Orígenes habituales</p>
                            {r.origenesFrecuentes?.length ? (
                              <div className="space-y-1">
                                {r.origenesFrecuentes.map((o: any, idx: number) => (
                                  <div key={idx} className="flex justify-between gap-2 text-slate-700">
                                    <span className="truncate">{o.direccion}</span>
                                    <span className="font-bold text-slate-500 shrink-0">{o.cantidad}x</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="text-slate-400 italic">Sin datos</p>
                            )}
                          </div>
                          <div>
                            <p className="text-[11px] font-semibold text-slate-500 mb-1">Destinos habituales</p>
                            {r.destinosFrecuentes?.length ? (
                              <div className="space-y-1">
                                {r.destinosFrecuentes.map((d: any, idx: number) => (
                                  <div key={idx} className="flex justify-between gap-2 text-slate-700">
                                    <span className="truncate">{d.direccion}</span>
                                    <span className="font-bold text-slate-500 shrink-0">{d.cantidad}x</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="text-slate-400 italic">Sin datos</p>
                            )}
                          </div>
                          {r.choferesFrecuentes?.length > 0 && (
                            <div className="pt-2 border-t border-slate-200">
                              <p className="text-[11px] font-semibold text-slate-500 mb-1">Choferes que más lo llevaron</p>
                              <div className="flex flex-wrap gap-1.5">
                                {r.choferesFrecuentes.map((c: any, idx: number) => (
                                  <span key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-medium text-slate-700">
                                    <Car className="w-3 h-3 text-primary-600" />
                                    {c.nombre} ({c.cantidad})
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Observaciones */}
                    {radiografiaData.cliente?.observaciones && (
                      <div className="p-3.5 rounded-2xl border border-amber-200 bg-amber-50/70 text-xs text-amber-900">
                        <span className="font-bold block mb-0.5">Observaciones internas:</span>
                        {radiografiaData.cliente.observaciones}
                      </div>
                    )}

                    {/* Últimos viajes */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-primary-600" />
                        Últimos viajes ({ultimosViajes.length})
                      </h4>
                      {ultimosViajes.length === 0 ? (
                        <p className="text-xs text-slate-400 italic py-4 text-center border border-dashed border-slate-200 rounded-2xl">
                          Este cliente todavía no realizó viajes.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl overflow-hidden">
                          {ultimosViajes.map((v) => (
                            <div key={v.id} className="p-3 flex items-center justify-between gap-3 bg-white text-xs">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap mb-0.5">
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                      v.estado === 'COMPLETADO'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : v.estado === 'CANCELADO'
                                        ? 'bg-red-50 text-red-700'
                                        : v.estado === 'IMPAGO'
                                        ? 'bg-amber-50 text-amber-800'
                                        : 'bg-slate-100 text-slate-700'
                                    }`}
                                  >
                                    {v.estado}
                                  </span>
                                  <span className="text-[11px] text-slate-400">
                                    {new Date(v.fecha).toLocaleDateString('es-AR')} ·{' '}
                                    {new Date(v.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                  {v.metodoPago && (
                                    <span className="text-[10px] font-medium text-slate-500">
                                      · {v.metodoPago === 'CUENTA_CORRIENTE' ? 'Cta. Cte.' : v.metodoPago === 'TRANSFERENCIA' ? 'Transferencia' : 'Efectivo'}
                                    </span>
                                  )}
                                </div>
                                <p className="font-medium text-slate-800 truncate">
                                  {v.origen} ➔ {v.destino}
                                </p>
                                {v.estado === 'CANCELADO' && v.motivoCancelacion && (
                                  <p className="text-[11px] text-red-600 truncate mt-0.5">
                                    Motivo ({v.canceladoPor || 'N/A'}): {v.motivoCancelacion}
                                  </p>
                                )}
                              </div>
                              <div className="text-right shrink-0">
                                <span className="font-bold text-slate-900">
                                  ${Number(v.precio || 0).toLocaleString('es-AR')}
                                </span>
                                {v.chofer && (
                                  <p className="text-[10px] text-slate-400">
                                    {v.chofer.nombre} {v.chofer.apellido || ''}
                                  </p>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-800/40">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleEnviarWhatsApp(clienteSeleccionado)}
                  className="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalRadiografiaOpen(false);
                    abrirModalViajes(clienteSeleccionado);
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Ver Cta. Cte. / Viajes
                </button>
              </div>
              <button
                type="button"
                onClick={() => setModalRadiografiaOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
