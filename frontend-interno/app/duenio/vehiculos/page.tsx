'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useDuenioData, DUENIO_CACHE_KEYS } from '@/contexts/DuenioDataContext';
import { vehiculoService, remiseriaService, choferService } from '@/lib/api';
import { Vehiculo, CreateVehiculoData, UpdateVehiculoData, Remiseria, Chofer } from '@/types';
import { toast } from 'react-hot-toast';
import { evaluarDocumentacionClient, getDocumentoBadgeClasses } from '@/lib/documentacionUtils';
import { 
  Plus, 
  Edit, 
  Trash2, 
  Search, 
  Filter, 
  ArrowLeft,
  Truck,
  Calendar,
  FileText,
  User,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Car,
  ChevronRight,
  ChevronLeft,
  Check,
  Sparkles,
  ShieldCheck,
  ShieldAlert,
  Bell
} from 'lucide-react';

export default function VehiculosPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { getCached, fetchResource, invalidate } = useDuenioData();

  const [vehiculos, setVehiculos] = useState<Vehiculo[]>(() => {
    const c = getCached<any>(DUENIO_CACHE_KEYS.VEHICULOS, 60_000);
    return c?.data?.success && c.data.data ? c.data.data : [];
  });
  const [remiserias, setRemiserias] = useState<Remiseria[]>(() => {
    const c = getCached<any>(DUENIO_CACHE_KEYS.REMISERIAS_LITE, 120_000);
    return c?.data?.success && c.data.data ? c.data.data : [];
  });
  const [choferes, setChoferes] = useState<Chofer[]>(() => {
    const c = getCached<any>(DUENIO_CACHE_KEYS.CHOFERES, 60_000);
    return c?.data?.success && c.data.data ? c.data.data : [];
  });
  const [loading, setLoading] = useState<boolean>(() => {
    const c = getCached<any>(DUENIO_CACHE_KEYS.VEHICULOS, 60_000);
    return !c?.data?.success;
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ACTIVO' | 'MANTENIMIENTO' | 'INACTIVO'>('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createStep, setCreateStep] = useState<number>(1);
  const [tipoPropietario, setTipoPropietario] = useState<'AGENCIA' | 'TERCERO' | 'CHOFER'>('AGENCIA');
  const [nuevoDuenoTercero, setNuevoDuenoTercero] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editStep, setEditStep] = useState<number>(1);
  const [editingVehiculo, setEditingVehiculo] = useState<Vehiculo | null>(null);
  const [formData, setFormData] = useState<CreateVehiculoData>({
    patente: '',
    marca: '',
    modelo: '',
    anio: new Date().getFullYear(),
    color: '',
    tipo: '',
    capacidad: 4,
    propietario: '',
    propietarioEmail: '',
    propietarioWhatsapp: '',
    vtoVtv: '',
    vtoMatafuego: '',
    vtoSeguro: '',
    observaciones: '',
    remiseriaId: ''
  });

  const loadChoferes = useCallback(async () => {
    const cached = getCached<any>(DUENIO_CACHE_KEYS.CHOFERES, 60_000);
    const hasWarm = Boolean(cached?.data?.success);
    if (hasWarm) {
      setChoferes(cached!.data.data || []);
      if (!cached!.isStale) return;
    }

    try {
      const response = await fetchResource(
        DUENIO_CACHE_KEYS.CHOFERES,
        () => choferService.getAll(),
        { staleTimeMs: 60_000 }
      );
      if (response.success && response.data) {
        setChoferes(response.data);
      }
    } catch (error) {
      console.error('Error loading choferes:', error);
    }
  }, [getCached, fetchResource]);

  const loadVehiculos = useCallback(async (force = false) => {
    const cached = getCached<any>(DUENIO_CACHE_KEYS.VEHICULOS, 60_000);
    const hasWarm = Boolean(cached?.data?.success);
    if (hasWarm && !force) {
      setVehiculos(cached!.data.data || []);
      setLoading(false);
      if (!cached!.isStale) return;
    }

    try {
      if (!hasWarm && !force) setLoading(true);
      const response = await fetchResource(
        DUENIO_CACHE_KEYS.VEHICULOS,
        () => vehiculoService.getAll(),
        { staleTimeMs: 60_000, force }
      );
      if (response.success) {
        setVehiculos(response.data || []);
      }
    } catch (error) {
      if (!hasWarm) toast.error('Error al cargar vehículos');
    } finally {
      setLoading(false);
    }
  }, [getCached, fetchResource]);

  const loadRemiserias = useCallback(async () => {
    const cached = getCached<any>(DUENIO_CACHE_KEYS.REMISERIAS_LITE, 120_000);
    const hasWarm = Boolean(cached?.data?.success);
    if (hasWarm) {
      setRemiserias(cached!.data.data || []);
      if (!cached!.isStale) return;
    }

    try {
      const response = await fetchResource(
        DUENIO_CACHE_KEYS.REMISERIAS_LITE,
        () => remiseriaService.getAll({ lite: true }),
        { staleTimeMs: 120_000 }
      );
      if (response.success) {
        setRemiserias(response.data || []);
      }
    } catch (error) {
      console.error('Error loading remiserias:', error);
    }
  }, [getCached, fetchResource]);

  useEffect(() => {
    if (user?.rol !== 'DUENIO') {
      router.push('/login');
      return;
    }
    loadVehiculos(false);
    loadRemiserias();
    loadChoferes();
  }, [user, router, loadVehiculos, loadRemiserias, loadChoferes]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const response = await vehiculoService.create(formData);
      if (response.success) {
        const alertas = (response as any).alertasVencimiento || [];
        if (alertas.length > 0) {
          toast.success(
            `Vehículo creado. Se notificó al chofer en su app por ${alertas.length} documento(s) por vencer o vencido(s).`,
            { duration: 5500 }
          );
        } else {
          toast.success('Vehículo creado exitosamente');
        }
        invalidate(['vehiculos:', 'choferes:', 'remiserias:']);
        setShowCreateModal(false);
        resetForm();
        loadVehiculos(true);
      } else {
        toast.error(response.message || 'Error al crear vehículo');
      }
    } catch (error) {
      toast.error('Error al crear vehículo');
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVehiculo) return;

    try {
      const updateData: UpdateVehiculoData = {
        patente: formData.patente,
        marca: formData.marca,
        modelo: formData.modelo,
        anio: formData.anio,
        color: formData.color,
        tipo: formData.tipo,
        capacidad: formData.capacidad,
        propietario: formData.propietario,
        propietarioEmail: formData.propietarioEmail?.trim() || '',
        propietarioWhatsapp: formData.propietarioWhatsapp?.trim() || '',
        vtoVtv: formData.vtoVtv || undefined,
        vtoMatafuego: formData.vtoMatafuego || undefined,
        vtoSeguro: formData.vtoSeguro || undefined,
        observaciones: formData.observaciones || undefined,
        estado: editingVehiculo.estado,
        choferId: formData.choferId || undefined
      };

      const response = await vehiculoService.update(editingVehiculo.id, updateData);
      if (response.success) {
        invalidate(['vehiculos:', 'choferes:', 'remiserias:']);
        toast.success('Vehículo actualizado exitosamente');
        setShowEditModal(false);
        setEditingVehiculo(null);
        resetForm();
        loadVehiculos(true);
      } else {
        toast.error(response.message || 'Error al actualizar vehículo');
      }
    } catch (error) {
      toast.error('Error al actualizar vehículo');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('¿Estás seguro de que quieres eliminar este vehículo?')) return;

    try {
      const response = await vehiculoService.delete(id);
      if (response.success) {
        invalidate(['vehiculos:', 'choferes:', 'remiserias:']);
        toast.success('Vehículo eliminado exitosamente');
        loadVehiculos(true);
      } else {
        toast.error(response.message || 'Error al eliminar vehículo');
      }
    } catch (error) {
      toast.error('Error al eliminar vehículo');
    }
  };

  const handleToggleStatus = async (vehiculo: Vehiculo) => {
    try {
      const newEstado = vehiculo.estado === 'ACTIVO' ? 'MANTENIMIENTO' : 
                       vehiculo.estado === 'MANTENIMIENTO' ? 'INACTIVO' : 'ACTIVO';
      
      const updateData: UpdateVehiculoData = {
        patente: vehiculo.patente,
        marca: vehiculo.marca,
        modelo: vehiculo.modelo,
        anio: vehiculo.anio,
        color: vehiculo.color,
        tipo: vehiculo.tipo,
        capacidad: vehiculo.capacidad,
        propietario: vehiculo.propietario,
        vtoVtv: vehiculo.vtoVtv || undefined,
        vtoMatafuego: vehiculo.vtoMatafuego || undefined,
        vtoSeguro: vehiculo.vtoSeguro || undefined,
        observaciones: vehiculo.observaciones || undefined,
        estado: newEstado
      };

      const response = await vehiculoService.update(vehiculo.id, updateData);
      if (response.success) {
        invalidate(['vehiculos:', 'remiserias:']);
        toast.success(`Vehículo ${newEstado.toLowerCase()}`);
        loadVehiculos(true);
      } else {
        toast.error(response.message || 'Error al cambiar estado');
      }
    } catch (error) {
      toast.error('Error al cambiar estado');
    }
  };

  const openEditModal = (vehiculo: Vehiculo) => {
    setEditingVehiculo(vehiculo);
    const propNormalized = vehiculo.propietario?.trim().toLowerCase() || '';
    const isChoferProp =
      propNormalized === 'chofer' ||
      Boolean(
        vehiculo.choferes?.some(
          (c) =>
            c.esPropietario &&
            `${c.nombre} ${c.apellido}`.trim().toLowerCase() === propNormalized
        )
      );

    if (propNormalized === 'agencia') {
      setTipoPropietario('AGENCIA');
      setNuevoDuenoTercero(false);
    } else if (isChoferProp) {
      setTipoPropietario('CHOFER');
      setNuevoDuenoTercero(false);
    } else {
      setTipoPropietario('TERCERO');
      setNuevoDuenoTercero(false);
    }

    setFormData({
      patente: vehiculo.patente,
      marca: vehiculo.marca,
      modelo: vehiculo.modelo,
      anio: vehiculo.anio,
      color: vehiculo.color,
      tipo: vehiculo.tipo,
      capacidad: vehiculo.capacidad,
      propietario: vehiculo.propietario,
      propietarioEmail: vehiculo.propietarioEmail || '',
      propietarioWhatsapp: vehiculo.propietarioWhatsapp || '',
      vtoVtv: vehiculo.vtoVtv ? vehiculo.vtoVtv.split('T')[0] : '',
      vtoMatafuego: vehiculo.vtoMatafuego ? vehiculo.vtoMatafuego.split('T')[0] : '',
      vtoSeguro: vehiculo.vtoSeguro ? vehiculo.vtoSeguro.split('T')[0] : '',
      observaciones: vehiculo.observaciones || '',
      remiseriaId: vehiculo.remiseriaId,
      choferId:
        vehiculo.choferes?.find((c) => !c.esFranquero)?.id ||
        (vehiculo.choferes && vehiculo.choferes[0]?.id ? vehiculo.choferes[0].id : undefined)
    });
    setEditStep(1);
    setShowEditModal(true);
  };

  const openCreateModal = () => {
    resetForm();
    setCreateStep(1);
    setTipoPropietario('AGENCIA');
    setNuevoDuenoTercero(false);
    setFormData(prev => ({ ...prev, propietario: 'Agencia' }));
    setShowCreateModal(true);
  };

  const validateVehiculoStep = (step: number): boolean => {
    if (step === 1) {
      if (!formData.patente?.trim() || !formData.marca?.trim() || !formData.modelo?.trim() || !formData.tipo?.trim()) {
        toast.error('Completá la patente, tipo, marca y modelo del vehículo');
        return false;
      }
    } else if (step === 2) {
      if (tipoPropietario === 'TERCERO' && !formData.propietario?.trim()) {
        toast.error('Por favor ingresá el nombre completo del dueño del vehículo');
        return false;
      }
      if (!formData.propietario?.trim()) {
        toast.error('Indicá a quién pertenece el vehículo (titular / propietario)');
        return false;
      }
    }
    return true;
  };

  const handleNextStep = () => {
    if (!validateVehiculoStep(createStep)) return;
    setCreateStep(prev => Math.min(prev + 1, 4));
  };

  const handlePrevStep = () => {
    setCreateStep(prev => Math.max(prev - 1, 1));
  };

  const handleEditNextStep = () => {
    if (!validateVehiculoStep(editStep)) return;
    setEditStep(prev => Math.min(prev + 1, 4));
  };

  const handleEditPrevStep = () => {
    setEditStep(prev => Math.max(prev - 1, 1));
  };

  const resetForm = () => {
    setFormData({
      patente: '',
      marca: '',
      modelo: '',
      anio: new Date().getFullYear(),
      color: '',
      tipo: '',
      capacidad: 4,
      propietario: '',
      propietarioEmail: '',
      propietarioWhatsapp: '',
      vtoVtv: '',
      vtoMatafuego: '',
      vtoSeguro: '',
      observaciones: '',
      remiseriaId: remiserias[0]?.id || '',
      choferId: undefined
    });
  };

  const getStatusIcon = (estado: string) => {
    switch (estado) {
      case 'ACTIVO':
        return <CheckCircle className="w-4 h-4 text-green-500" />;
      case 'MANTENIMIENTO':
        return <AlertTriangle className="w-4 h-4 text-yellow-500" />;
      case 'INACTIVO':
        return <XCircle className="w-4 h-4 text-red-500" />;
      default:
        return null;
    }
  };

  const getStatusText = (estado: string) => {
    switch (estado) {
      case 'ACTIVO':
        return 'Activo';
      case 'MANTENIMIENTO':
        return 'En Mantenimiento';
      case 'INACTIVO':
        return 'Inactivo';
      default:
        return estado;
    }
  };

  const getStatusColor = (estado: string) => {
    switch (estado) {
      case 'ACTIVO':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'MANTENIMIENTO':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'INACTIVO':
        return 'bg-red-50 text-red-700 border-red-200';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  };

  const filteredVehiculos = vehiculos.filter(vehiculo => {
    const matchesSearch = 
      vehiculo.patente.toLowerCase().includes(searchTerm.toLowerCase()) ||
      vehiculo.marca.toLowerCase().includes(searchTerm.toLowerCase()) ||
      vehiculo.modelo.toLowerCase().includes(searchTerm.toLowerCase()) ||
      vehiculo.propietario.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesStatus = statusFilter === 'all' || vehiculo.estado === statusFilter;
    
    return matchesSearch && matchesStatus;
  });

  if (loading) {
    return (
      <div className="text-center py-16">
        <div className="loading-spinner border-primary-500 mx-auto"></div>
        <p className="mt-4 text-slate-500">Cargando vehículos...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-2xl border border-slate-100 shadow-sm">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Vehículos</h2>
          <p className="text-sm text-slate-500">Gestioná la flota de vehículos de tus remiserías.</p>
        </div>
        <button
          onClick={openCreateModal}
          className="btn btn-primary shadow-md shadow-primary-500/20"
        >
          <Plus className="w-5 h-5 mr-2" />
          Nuevo Vehículo
        </button>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row gap-4">
          <div className="relative max-w-md flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar por patente, marca, modelo o propietario..."
              className="input pl-10 bg-white"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="input w-full sm:max-w-[200px] bg-white cursor-pointer"
          >
            <option value="all">Todos los estados</option>
            <option value="ACTIVO">Activos</option>
            <option value="MANTENIMIENTO">En Mantenimiento</option>
            <option value="INACTIVO">Inactivos</option>
          </select>
        </div>

        {/* Vehicles Table */}
        <div className="overflow-x-auto">
          {filteredVehiculos.length === 0 ? (
              <div className="text-center py-16">
                <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Car className="w-10 h-10 text-slate-400" />
                </div>
                <h3 className="text-lg font-medium text-slate-900 mb-2">No hay vehículos</h3>
                <p className="text-slate-500">
                  {searchTerm || statusFilter !== 'all' 
                    ? 'No se encontraron vehículos con los filtros aplicados.'
                    : 'Comienza creando tu primer vehículo.'
                  }
                </p>
              </div>
            ) : (
              <>
                {/* VISTA MÓVIL (CARDS TÁCTILES) */}
                <div className="block md:hidden divide-y divide-slate-100">
                  {filteredVehiculos.map((vehiculo) => (
                    <div key={vehiculo.id} className="p-4 space-y-3 bg-white hover:bg-slate-50/50 transition-colors">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <div className="px-3 py-1.5 bg-slate-900 text-white font-mono font-extrabold text-sm rounded-lg shadow-xs tracking-wider border border-slate-700">
                            {vehiculo.patente}
                          </div>
                          <div>
                            <h4 className="font-bold text-slate-900 text-sm leading-tight">
                              {vehiculo.marca} {vehiculo.modelo}
                            </h4>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Año {vehiculo.anio} • {vehiculo.color}
                            </p>
                          </div>
                        </div>
                        <span className={`inline-flex px-2.5 py-1 text-[11px] font-semibold rounded-full border shrink-0 ${getStatusColor(vehiculo.estado)}`}>
                          {vehiculo.estado}
                        </span>
                      </div>

                      {/* Detalles: Propietario, Remiseria, Capacidad */}
                      <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                        <div>
                          <span className="text-[10px] text-slate-400 font-medium block">Propietario</span>
                          <span className="font-semibold text-slate-800 block mt-0.5 truncate">
                            {vehiculo.propietario || 'Empresa'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 font-medium block">Remisería</span>
                          <span className="font-semibold text-slate-800 block mt-0.5 truncate">
                            {vehiculo.remiseria?.nombreFantasia || 'Base'}
                          </span>
                        </div>
                        <div className="col-span-2 pt-1 border-t border-slate-200/50 flex flex-wrap gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                            <span className="text-slate-400">VTV:</span> {vehiculo.vtoVtv ? new Date(vehiculo.vtoVtv).toLocaleDateString('es-AR') : 'Sin cargar'}
                          </span>
                          <span className="text-slate-300">•</span>
                          <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                            <span className="text-slate-400">Seguro:</span> {vehiculo.vtoSeguro ? new Date(vehiculo.vtoSeguro).toLocaleDateString('es-AR') : 'Sin cargar'}
                          </span>
                        </div>
                      </div>

                      {/* Botones de acción táctiles */}
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <button
                          onClick={() => openEditModal(vehiculo)}
                          className="flex items-center justify-center gap-1 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-all active:scale-95"
                        >
                          <Edit className="w-3.5 h-3.5" />
                          Editar
                        </button>
                        <button
                          onClick={() => handleToggleStatus(vehiculo)}
                          className="flex items-center justify-center gap-1 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-all active:scale-95"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          Estado
                        </button>
                        <button
                          onClick={() => handleDelete(vehiculo.id)}
                          className="flex items-center justify-center gap-1 py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-semibold transition-all active:scale-95"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Borrar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* VISTA ESCRITORIO (TABLA) */}
                <div className="hidden md:block">
                  <table className="min-w-full divide-y divide-slate-200">
                <thead className="bg-slate-50/80">
                  <tr>
                    <th className="px-6 py-4 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Vehículo</th>
                    <th className="px-6 py-4 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Propietario</th>
                    <th className="px-6 py-4 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Remisería</th>
                    <th className="px-6 py-4 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Capacidad</th>
                    <th className="px-6 py-4 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Vencimientos</th>
                    <th className="px-6 py-4 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Estado</th>
                    <th className="px-6 py-4 text-right text-xs font-semibold text-slate-500 uppercase tracking-wider">Acciones</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-slate-100">
                  {filteredVehiculos.map((vehiculo) => (
                    <tr key={vehiculo.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center">
                            <Car className="w-5 h-5 text-slate-500" />
                          </div>
                          <div>
                            <div className="text-sm font-bold text-slate-900">
                              {vehiculo.patente}
                            </div>
                            <div className="text-sm text-slate-600">
                              {vehiculo.marca} {vehiculo.modelo} ({vehiculo.anio})
                            </div>
                            <div className="text-xs text-slate-400">
                              {vehiculo.color} • {vehiculo.tipo}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm text-slate-700">{vehiculo.propietario}</div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm text-slate-600">
                          {vehiculo.remiseria?.nombreFantasia || 'N/A'}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm text-slate-700">{vehiculo.capacidad} pasajeros</div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-xs text-slate-500 space-y-1">
                          {vehiculo.vtoVtv && (
                            <div><span className="font-medium text-slate-700">VTV:</span> {new Date(vehiculo.vtoVtv).toLocaleDateString()}</div>
                          )}
                          {vehiculo.vtoMatafuego && (
                            <div><span className="font-medium text-slate-700">Matafuego:</span> {new Date(vehiculo.vtoMatafuego).toLocaleDateString()}</div>
                          )}
                          {vehiculo.vtoSeguro && (
                            <div><span className="font-medium text-slate-700">Seguro:</span> {new Date(vehiculo.vtoSeguro).toLocaleDateString()}</div>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2.5 py-1 text-xs font-semibold rounded-full border ${
                          vehiculo.estado === 'ACTIVO' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                          vehiculo.estado === 'MANTENIMIENTO' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                          'bg-red-50 text-red-700 border-red-200'
                        }`}>
                          {getStatusText(vehiculo.estado)}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => openEditModal(vehiculo)}
                            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Editar"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleToggleStatus(vehiculo)}
                            className={`p-1.5 rounded-lg transition-colors ${vehiculo.estado === 'ACTIVO' ? 'text-amber-500 hover:bg-amber-50' : 'text-emerald-500 hover:bg-emerald-50'}`}
                            title={vehiculo.estado === 'ACTIVO' ? 'Suspender' : 'Activar'}
                          >
                            <Truck className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDelete(vehiculo.id)}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Eliminar"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
          </div>
        </div>

      {/* Modal de Creación / Edición por Pasos (Wizard Stepper) */}
      {(() => {
        const isEdit = showEditModal && !!editingVehiculo;
        const isOpen = showCreateModal || isEdit;
        if (!isOpen) return null;

        const currentStep = isEdit ? editStep : createStep;
        const closeModal = () => {
          if (isEdit) {
            setShowEditModal(false);
            setEditingVehiculo(null);
          } else {
            setShowCreateModal(false);
          }
        };
        const onNext = isEdit ? handleEditNextStep : handleNextStep;
        const onPrev = isEdit ? handleEditPrevStep : handlePrevStep;
        const onSubmit = isEdit ? handleEdit : handleCreate;

        return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs overflow-y-auto h-full w-full z-50 flex items-center justify-center p-3 sm:p-4 animate-in fade-in">
            <div className="relative bg-white w-full max-w-xl rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[92vh]">

              {/* Header del Modal */}
              <div className="p-5 sm:p-6 pb-4 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-primary-600 bg-primary-50 px-2 py-0.5 rounded-md">
                      Paso {currentStep} de 4
                    </span>
                    <span className="text-xs font-semibold text-slate-400">
                      {currentStep === 1 && '• Datos del Rodado'}
                      {currentStep === 2 && '• Propietario / Titular'}
                      {currentStep === 3 && '• Vencimientos'}
                      {currentStep === 4 && '• Confirmación'}
                    </span>
                  </div>
                  <h3 className="text-lg sm:text-xl font-bold text-slate-900 mt-1">
                    {isEdit ? 'Editar Vehículo' : 'Alta de Vehículo'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  className="w-9 h-9 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors"
                >
                  ✕
                </button>
              </div>

              {/* Stepper visual interactivo */}
              <div className="px-4 sm:px-6 pt-3 pb-2 bg-slate-50/70 border-b border-slate-100">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2">
                  {[
                    { step: 1, label: 'Rodado', icon: Car },
                    { step: 2, label: 'Titular', icon: User },
                    { step: 3, label: 'Papeles', icon: Calendar },
                    { step: 4, label: 'Resumen', icon: CheckCircle }
                  ].map((s) => {
                    const isCompleted = currentStep > s.step;
                    const isCurrent = currentStep === s.step;
                    return (
                      <button
                        type="button"
                        key={s.step}
                        onClick={() => {
                          if (!isEdit) return;
                          if (s.step <= currentStep || validateVehiculoStep(currentStep)) {
                            setEditStep(s.step);
                          }
                        }}
                        className={`flex flex-col items-center text-center pb-1 border-b-2 transition-all ${
                          isEdit ? 'cursor-pointer hover:opacity-80' : 'cursor-default'
                        } ${
                          isCurrent
                            ? 'border-primary-600 text-primary-600 font-bold'
                            : isCompleted
                            ? 'border-emerald-500 text-emerald-600 font-semibold'
                            : 'border-transparent text-slate-400 font-medium'
                        }`}
                      >
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs mb-1 transition-all ${
                            isCurrent
                              ? 'bg-primary-600 text-white shadow-xs'
                              : isCompleted
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          {isCompleted ? <Check className="w-3.5 h-3.5" /> : s.step}
                        </div>
                        <span className="text-[10px] hidden sm:inline">{s.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Formulario */}
              <form onSubmit={onSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">

                {/* PASO 1: DATOS DEL VEHÍCULO */}
                {currentStep === 1 && (
                  <div className="space-y-4 animate-in fade-in slide-in-from-right-3 duration-200">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Patente / Dominio *
                        </label>
                        <input
                          type="text"
                          required
                          value={formData.patente}
                          onChange={(e) => setFormData({ ...formData, patente: e.target.value.toUpperCase() })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm font-black uppercase tracking-wider focus:ring-2 focus:ring-primary-500"
                          placeholder="ej. AF123CD"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Tipo de Carrocería *
                        </label>
                        <select
                          required
                          value={formData.tipo}
                          onChange={(e) => setFormData({ ...formData, tipo: e.target.value })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm bg-white focus:ring-2 focus:ring-primary-500"
                        >
                          <option value="">Seleccionar tipo</option>
                          <option value="Auto">Auto / Sedán</option>
                          <option value="Camioneta">Camioneta</option>
                          <option value="SUV">SUV</option>
                          <option value="Van">Van / Minibús</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Marca *
                        </label>
                        <input
                          type="text"
                          required
                          value={formData.marca}
                          onChange={(e) => setFormData({ ...formData, marca: e.target.value })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm uppercase focus:ring-2 focus:ring-primary-500"
                          placeholder="ej. Toyota, Fiat, Renault"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Modelo *
                        </label>
                        <input
                          type="text"
                          required
                          value={formData.modelo}
                          onChange={(e) => setFormData({ ...formData, modelo: e.target.value })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm uppercase focus:ring-2 focus:ring-primary-500"
                          placeholder="ej. Cronos, Etios, Kangoo"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Año *
                        </label>
                        <input
                          type="number"
                          required
                          min="1900"
                          max={new Date().getFullYear() + 1}
                          value={formData.anio}
                          onChange={(e) => setFormData({ ...formData, anio: parseInt(e.target.value) || 2020 })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-primary-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Color *
                        </label>
                        <input
                          type="text"
                          required
                          value={formData.color}
                          onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm uppercase focus:ring-2 focus:ring-primary-500"
                          placeholder="ej. Blanco"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Pasajeros *
                        </label>
                        <input
                          type="number"
                          required
                          min="1"
                          max="20"
                          value={formData.capacidad}
                          onChange={(e) => setFormData({ ...formData, capacidad: parseInt(e.target.value) || 4 })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-primary-500"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* PASO 2: PROPIETARIO / TITULAR */}
                {currentStep === 2 && (
                  <div className="space-y-4 animate-in fade-in slide-in-from-right-3 duration-200">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                        ¿A quién pertenece el vehículo?
                      </label>
                      <p className="text-xs text-slate-500 mb-3">
                        Seleccioná la titularidad para calcular comisiones y liquidaciones correspondientes.
                      </p>

                      <div className="space-y-2.5">
                        {/* Opción 1: Agencia */}
                        <div
                          onClick={() => {
                            setTipoPropietario('AGENCIA');
                            setFormData({ ...formData, propietario: 'Agencia' });
                          }}
                          className={`p-3.5 rounded-2xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                            tipoPropietario === 'AGENCIA'
                              ? 'bg-indigo-50/70 border-indigo-600 shadow-xs'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className="text-2xl">🏢</span>
                            <div>
                              <span className="text-xs sm:text-sm font-bold text-slate-900 block">
                                Propiedad de la Agencia (Remises Bruno)
                              </span>
                              <span className="text-[11px] text-slate-500 block">
                                Vehículo propio de la empresa remisería.
                              </span>
                            </div>
                          </div>
                          {tipoPropietario === 'AGENCIA' && (
                            <Check className="w-5 h-5 text-indigo-600 shrink-0" />
                          )}
                        </div>

                        {/* Opción 2: Dueño de Vehículo (Tercero ajeno / Inversor) */}
                        <div
                          onClick={() => {
                            setTipoPropietario('TERCERO');
                            if (formData.propietario === 'Agencia' || formData.propietario === 'Chofer') {
                              setFormData({ ...formData, propietario: '' });
                            }
                          }}
                          className={`p-3.5 rounded-2xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                            tipoPropietario === 'TERCERO'
                              ? 'bg-blue-50/70 border-blue-600 shadow-xs ring-2 ring-blue-500/20'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className="text-2xl">🚗</span>
                            <div>
                              <span className="text-xs sm:text-sm font-bold text-slate-900 block">
                                Dueño de Vehículo (Persona externa / Inversor)
                              </span>
                              <span className="text-[11px] text-slate-500 block">
                                Persona ajena que pone a trabajar su auto en la agencia (50% de ganancia en liquidación).
                              </span>
                            </div>
                          </div>
                          {tipoPropietario === 'TERCERO' && (
                            <Check className="w-5 h-5 text-blue-600 shrink-0" />
                          )}
                        </div>

                        {/* Opción 3: Chofer */}
                        <div
                          onClick={() => {
                            setTipoPropietario('CHOFER');
                            if (formData.propietario === 'Agencia') {
                              setFormData({ ...formData, propietario: 'Chofer' });
                            }
                          }}
                          className={`p-3.5 rounded-2xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                            tipoPropietario === 'CHOFER'
                              ? 'bg-emerald-50/70 border-emerald-600 shadow-xs'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className="text-2xl">👤</span>
                            <div>
                              <span className="text-xs sm:text-sm font-bold text-slate-900 block">
                                Vehículo Propio del Chofer
                              </span>
                              <span className="text-[11px] text-slate-500 block">
                                El chofer conduce su propio auto (retiene el 80% y paga 20% a la agencia).
                              </span>
                            </div>
                          </div>
                          {tipoPropietario === 'CHOFER' && (
                            <Check className="w-5 h-5 text-emerald-600 shrink-0" />
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Selector de Chofer si seleccionó CHOFER */}
                    {tipoPropietario === 'CHOFER' && (
                      <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
                        <div>
                          <label className="block text-xs font-bold text-emerald-950 mb-1">
                            Chofer Propietario de la Unidad *
                          </label>
                          <select
                            required
                            value={formData.choferId || ''}
                            onChange={(e) => {
                              const cId = e.target.value;
                              const choferObj = choferes.find((c) => c.id === cId);
                              setFormData({
                                ...formData,
                                choferId: cId || undefined,
                                propietario: choferObj ? `${choferObj.nombre} ${choferObj.apellido}` : 'Chofer'
                              });
                            }}
                            className="w-full px-3.5 py-2.5 bg-white border border-emerald-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:ring-2 focus:ring-emerald-500 shadow-xs"
                          >
                            <option value="">-- Seleccionar Chofer Registrado --</option>
                            {choferes.map((c) => (
                              <option key={c.id} value={c.id}>
                                Móvil #{c.numeroChofer}{c.esFranquero ? ' (Franquero)' : ''} - {c.nombre} {c.apellido} (Licencia hasta: {new Date(c.vtoLicencia).toLocaleDateString()})
                              </option>
                            ))}
                          </select>
                          <p className="text-[11px] text-emerald-800 mt-1">
                            El chofer quedará vinculado a esta unidad y se le notificará automáticamente en su app cuando los papeles del auto o su carnet estén por vencer.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Asignar chofer opcional si es de Agencia o Tercero */}
                    {tipoPropietario !== 'CHOFER' && (
                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-1.5">
                        <label className="block text-xs font-bold text-slate-700">
                          Chofer asignado al rodado (opcional)
                        </label>
                        <select
                          value={formData.choferId || ''}
                          onChange={(e) => {
                            const cId = e.target.value;
                            setFormData({
                              ...formData,
                              choferId: cId || undefined
                            });
                          }}
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-primary-500"
                        >
                          <option value="">-- Sin chofer asignado por ahora --</option>
                          {choferes.map((c) => (
                            <option key={c.id} value={c.id}>
                              Móvil #{c.numeroChofer}{c.esFranquero ? ' (Franquero)' : ''} - {c.nombre} {c.apellido}
                            </option>
                          ))}
                        </select>
                        {isEdit && editingVehiculo?.choferes && editingVehiculo.choferes.length > 0 && (
                          <div className="pt-1.5 border-t border-slate-200/70">
                            <span className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Choferes vinculados actualmente a esta unidad ({editingVehiculo.choferes.length}):
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {editingVehiculo.choferes.map((ch) => (
                                <span
                                  key={ch.id}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                    ch.esFranquero
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : 'bg-blue-50 text-blue-800 border-blue-200'
                                  }`}
                                >
                                  #{ch.numeroChofer} {ch.nombre} {ch.apellido}
                                  {ch.esFranquero ? ' (Franquero)' : ' (Titular)'}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Campo de ingreso del Dueño Tercero si seleccionó TERCERO */}
                    {tipoPropietario === 'TERCERO' && (() => {
                      // Deduplicar dueños terceros ya registrados (case-insensitive) y ordenar alfabéticamente
                      const duenosMap = new Map<string, string>();
                      for (const v of vehiculos) {
                        const raw = v.propietario?.trim();
                        if (!raw) continue;
                        const norm = raw.toLowerCase();
                        if (norm === 'agencia' || norm === 'chofer') continue;
                        // Excluir choferes que figuran como propietarios de su propio auto
                        const esChoferDueno = v.choferes?.some(
                          (c) => c.esPropietario && `${c.nombre} ${c.apellido}`.trim().toLowerCase() === norm
                        );
                        if (esChoferDueno) continue;
                        if (!duenosMap.has(norm)) {
                          duenosMap.set(norm, raw);
                        }
                      }
                      const duenosRegistrados = Array.from(duenosMap.values()).sort((a, b) =>
                        a.localeCompare(b, 'es', { sensitivity: 'base' })
                      );

                      const valorActual =
                        formData.propietario === 'Agencia' || formData.propietario === 'Chofer'
                          ? ''
                          : formData.propietario;
                      const matchRegistrado = duenosRegistrados.find(
                        (d) => d.toLowerCase() === valorActual.trim().toLowerCase()
                      );
                      const mostrarInputNuevo =
                        duenosRegistrados.length === 0 ||
                        nuevoDuenoTercero ||
                        (Boolean(valorActual.trim()) && !matchRegistrado);

                      return (
                        <div className="p-4 bg-blue-50/60 border border-blue-200 rounded-2xl space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
                          {duenosRegistrados.length > 0 && (
                            <div>
                              <label className="block text-xs font-bold text-blue-950 mb-1">
                                Dueño del Vehículo *
                              </label>
                              <select
                                value={mostrarInputNuevo ? '__NUEVO__' : (matchRegistrado || '')}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === '__NUEVO__') {
                                    setNuevoDuenoTercero(true);
                                    setFormData({ ...formData, propietario: '' });
                                  } else {
                                    setNuevoDuenoTercero(false);
                                    setFormData({ ...formData, propietario: val });
                                  }
                                }}
                                className="w-full px-3.5 py-2.5 bg-white border border-blue-300 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:ring-2 focus:ring-blue-500 shadow-xs"
                              >
                                <option value="">-- Seleccionar dueño registrado --</option>
                                {duenosRegistrados.map((d) => (
                                  <option key={d} value={d}>
                                    {d}
                                  </option>
                                ))}
                                <option value="__NUEVO__">➕ Cargar nuevo dueño...</option>
                              </select>
                            </div>
                          )}

                          {mostrarInputNuevo && (
                            <div>
                              <label className="block text-xs font-bold text-blue-950 mb-1">
                                {duenosRegistrados.length > 0
                                  ? 'Nombre completo del nuevo Dueño *'
                                  : 'Nombre completo del Dueño del Vehículo *'}
                              </label>
                              <input
                                type="text"
                                required
                                autoFocus
                                value={valorActual}
                                onChange={(e) => setFormData({ ...formData, propietario: e.target.value })}
                                className="w-full px-3.5 py-2.5 bg-white border border-blue-300 rounded-xl text-xs sm:text-sm uppercase font-bold text-slate-900 focus:ring-2 focus:ring-blue-500 shadow-xs"
                                placeholder="Ej: Carlos Gómez, María Benítez, etc."
                              />
                            </div>
                          )}

                          <p className="text-[11px] text-blue-700">
                            Al guardar, este dueño quedará disponible en el desplegable para sus próximos vehículos y podrás generar su reporte de liquidación en PDF.
                          </p>
                        </div>
                      );
                    })()}

                    {/* Email y WhatsApp del propietario del vehículo para envío automático del cierre */}
                    {tipoPropietario !== 'CHOFER' && (
                      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="block text-xs font-bold text-slate-700">
                              WhatsApp del Propietario (Opcional)
                            </label>
                            <input
                              type="tel"
                              value={formData.propietarioWhatsapp || ''}
                              onChange={(e) => setFormData({ ...formData, propietarioWhatsapp: e.target.value })}
                              className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:ring-2 focus:ring-blue-500"
                              placeholder="+54 9 2346 123456"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-xs font-bold text-slate-700">
                              Email del Propietario (Opcional)
                            </label>
                            <input
                              type="email"
                              value={formData.propietarioEmail || ''}
                              onChange={(e) => setFormData({ ...formData, propietarioEmail: e.target.value })}
                              className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:ring-2 focus:ring-blue-500"
                              placeholder="propietario@email.com"
                            />
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Cada vez que un chofer no propietario haga un cierre de caja o turno con este auto, se enviará automáticamente una copia al WhatsApp y/o email configurado.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* PASO 3: PAPELES Y VENCIMIENTOS */}
                {currentStep === 3 && (
                  <div className="space-y-4 animate-in fade-in slide-in-from-right-3 duration-200">
                    <div className="p-3 bg-amber-50/70 border border-amber-100 rounded-2xl flex items-center gap-3">
                      <ShieldCheck className="w-6 h-6 text-amber-600 shrink-0" />
                      <p className="text-xs text-amber-900">
                        Cargá los vencimientos para recibir alertas automáticas cuando la VTV o seguro estén próximos a vencer.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Vencimiento VTV
                        </label>
                        <input
                          type="date"
                          value={formData.vtoVtv}
                          onChange={(e) => setFormData({ ...formData, vtoVtv: e.target.value })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-primary-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Vencimiento Seguro
                        </label>
                        <input
                          type="date"
                          value={formData.vtoSeguro}
                          onChange={(e) => setFormData({ ...formData, vtoSeguro: e.target.value })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-primary-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Venc. Matafuego
                        </label>
                        <input
                          type="date"
                          value={formData.vtoMatafuego}
                          onChange={(e) => setFormData({ ...formData, vtoMatafuego: e.target.value })}
                          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-primary-500"
                        />
                      </div>
                    </div>

                    {/* Panel de Control y Evaluación de Documentación */}
                    {(() => {
                      const choferAsignado = choferes.find((c) => c.id === formData.choferId);
                      const evaluacion = evaluarDocumentacionClient(choferAsignado, formData);

                      return (
                        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <ShieldAlert
                                className={`w-4 h-4 ${
                                  evaluacion.tieneAlertas
                                    ? evaluacion.tieneCriticas
                                      ? 'text-red-500'
                                      : 'text-amber-500'
                                    : 'text-emerald-500'
                                }`}
                              />
                              <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                                Control de Documentación y Alertas
                              </span>
                            </div>
                            {evaluacion.tieneAlertas ? (
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  evaluacion.tieneCriticas
                                    ? 'bg-red-100 text-red-700 border border-red-200'
                                    : 'bg-amber-100 text-amber-700 border border-amber-200'
                                }`}
                              >
                                {evaluacion.cantidadAlertas} {evaluacion.cantidadAlertas === 1 ? 'alerta' : 'alertas'}
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200">
                                Documentación al día
                              </span>
                            )}
                          </div>

                          {/* Detalle de los 4 documentos */}
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            {/* Seguro */}
                            <div className="p-2 rounded-xl bg-white border border-slate-200/70 flex items-center justify-between">
                              <div>
                                <p className="font-bold text-[11px] text-slate-800">🛡️ Seguro</p>
                                <p className="text-[10px] text-slate-500">{evaluacion.items.seguro.fecha || 'Sin fecha'}</p>
                              </div>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                  getDocumentoBadgeClasses(evaluacion.items.seguro.estado).badge
                                }`}
                              >
                                {evaluacion.items.seguro.estado === 'VENCIDO'
                                  ? 'Vencido'
                                  : evaluacion.items.seguro.estado === 'PROXIMO_A_VENCER'
                                  ? `${evaluacion.items.seguro.diasRestantes}d`
                                  : evaluacion.items.seguro.estado === 'AL_DIA'
                                  ? 'Al día'
                                  : 'S/D'}
                              </span>
                            </div>

                            {/* VTV */}
                            <div className="p-2 rounded-xl bg-white border border-slate-200/70 flex items-center justify-between">
                              <div>
                                <p className="font-bold text-[11px] text-slate-800">📋 VTV</p>
                                <p className="text-[10px] text-slate-500">{evaluacion.items.vtv.fecha || 'Sin fecha'}</p>
                              </div>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                  getDocumentoBadgeClasses(evaluacion.items.vtv.estado).badge
                                }`}
                              >
                                {evaluacion.items.vtv.estado === 'VENCIDO'
                                  ? 'Vencida'
                                  : evaluacion.items.vtv.estado === 'PROXIMO_A_VENCER'
                                  ? `${evaluacion.items.vtv.diasRestantes}d`
                                  : evaluacion.items.vtv.estado === 'AL_DIA'
                                  ? 'Al día'
                                  : 'S/D'}
                              </span>
                            </div>

                            {/* Matafuego */}
                            <div className="p-2 rounded-xl bg-white border border-slate-200/70 flex items-center justify-between">
                              <div>
                                <p className="font-bold text-[11px] text-slate-800">🧯 Matafuego</p>
                                <p className="text-[10px] text-slate-500">{evaluacion.items.matafuego.fecha || 'Sin fecha'}</p>
                              </div>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                  getDocumentoBadgeClasses(evaluacion.items.matafuego.estado).badge
                                }`}
                              >
                                {evaluacion.items.matafuego.estado === 'VENCIDO'
                                  ? 'Vencido'
                                  : evaluacion.items.matafuego.estado === 'PROXIMO_A_VENCER'
                                  ? `${evaluacion.items.matafuego.diasRestantes}d`
                                  : evaluacion.items.matafuego.estado === 'AL_DIA'
                                  ? 'Al día'
                                  : 'S/D'}
                              </span>
                            </div>

                            {/* Carnet Chofer */}
                            <div className="p-2 rounded-xl bg-white border border-slate-200/70 flex items-center justify-between">
                              <div>
                                <p className="font-bold text-[11px] text-slate-800">🪪 Carnet Chofer</p>
                                <p className="text-[10px] text-slate-500">
                                  {choferAsignado ? evaluacion.items.licencia.fecha || 'Sin fecha' : 'Sin chofer'}
                                </p>
                              </div>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                  choferAsignado
                                    ? getDocumentoBadgeClasses(evaluacion.items.licencia.estado).badge
                                    : 'bg-slate-100 text-slate-400'
                                }`}
                              >
                                {choferAsignado
                                  ? evaluacion.items.licencia.estado === 'VENCIDO'
                                    ? 'Vencido'
                                    : evaluacion.items.licencia.estado === 'PROXIMO_A_VENCER'
                                    ? `${evaluacion.items.licencia.diasRestantes}d`
                                    : evaluacion.items.licencia.estado === 'AL_DIA'
                                    ? 'Al día'
                                    : 'S/D'
                                  : '-'}
                              </span>
                            </div>
                          </div>

                          {/* Aviso de notificación automática en la app */}
                          {choferAsignado && evaluacion.tieneAlertas && (
                            <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 flex items-center gap-2">
                              <Bell className="w-4 h-4 text-blue-600 shrink-0" />
                              <p className="text-[11px]">
                                Al guardar, el chofer <strong>{choferAsignado.nombre} {choferAsignado.apellido}</strong> recibirá una notificación automática en su aplicación móvil avisándole sobre los documentos por vencer o vencidos.
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Observaciones / Notas (opcional)
                      </label>
                      <textarea
                        value={formData.observaciones}
                        onChange={(e) => setFormData({ ...formData, observaciones: e.target.value })}
                        rows={2}
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-primary-500"
                        placeholder="Estado del coche, detalles mecánicos, etc."
                      />
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/60 flex items-center justify-between text-xs">
                      <span className="text-slate-500">Base Asignada:</span>
                      <strong className="text-slate-800 font-bold">{remiserias[0]?.nombreFantasia || 'Remises Bruno'}</strong>
                    </div>
                  </div>
                )}

                {/* PASO 4: REVISIÓN Y CONFIRMACIÓN */}
                {currentStep === 4 && (
                  <div className="space-y-4 animate-in fade-in slide-in-from-right-3 duration-200">
                    <div className="p-4 bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-2xl shadow-sm space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-400 uppercase tracking-wider font-bold">Ficha del Vehículo</span>
                        <span className="text-xs font-black px-2.5 py-0.5 rounded bg-white text-slate-900 uppercase">
                          {formData.patente}
                        </span>
                      </div>
                      <p className="text-lg font-black text-white">
                        {formData.marca} {formData.modelo} ({formData.anio})
                      </p>
                      <p className="text-xs text-slate-300">
                        Color: {formData.color} • Tipo: {formData.tipo} • Capacidad: {formData.capacidad} pasajeros
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70">
                        <span className="text-[10px] text-slate-400 font-bold uppercase block">Propietario / Titular</span>
                        <span className="font-black text-slate-900 block mt-0.5">{formData.propietario}</span>
                        <span className="text-[11px] text-slate-500">
                          {formData.propietario === 'Agencia'
                            ? 'Vehículo de Remisería'
                            : formData.propietario === 'Chofer'
                            ? 'Auto propio del Chofer'
                            : 'Dueño externo de flota'}
                        </span>
                      </div>

                      <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70">
                        <span className="text-[10px] text-slate-400 font-bold uppercase block">Documentación</span>
                        <span className="font-semibold text-slate-800 block mt-0.5">
                          VTV: {formData.vtoVtv || 'No cargada'}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Seguro: {formData.vtoSeguro || 'No cargado'}
                        </span>
                      </div>
                    </div>

                    {formData.observaciones && (
                      <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70 text-xs">
                        <span className="text-[10px] text-slate-400 font-bold uppercase block">Notas</span>
                        <p className="text-slate-700 italic mt-0.5">&ldquo;{formData.observaciones}&rdquo;</p>
                      </div>
                    )}
                  </div>
                )}

                {/* Botones de Navegación del Modal */}
                <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                  {currentStep > 1 ? (
                    <button
                      type="button"
                      onClick={onPrev}
                      className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      Atrás
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={closeModal}
                      className="px-4 py-2.5 rounded-xl text-slate-500 hover:bg-slate-100 text-xs font-semibold transition-all"
                    >
                      Cancelar
                    </button>
                  )}

                  {currentStep < 4 ? (
                    <button
                      type="button"
                      onClick={onNext}
                      className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold shadow-md shadow-primary-500/20 active:scale-95 transition-all ml-auto"
                    >
                      Siguiente
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 active:scale-95 transition-all ml-auto"
                    >
                      <Sparkles className="w-4 h-4" />
                      {isEdit ? 'Confirmar y Actualizar Vehículo' : 'Confirmar y Crear Vehículo'}
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
