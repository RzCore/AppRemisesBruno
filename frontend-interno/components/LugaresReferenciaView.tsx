'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'react-hot-toast';
import {
  ArrowLeft,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { coordinadorDashboardService } from '@/lib/api';

interface LugarGuardado {
  id: string;
  nombre: string;
  alias?: string | null;
  direccion: string;
  rubro?: string | null;
  latitud: number;
  longitud: number;
  linkMaps?: string | null;
}

interface LugarBase {
  nombre: string;
  alias?: string;
  direccion: string;
  rubro?: string;
  lat: number;
  lon: number;
}

interface LugaresReferenciaViewProps {
  backHref?: string;
  embedded?: boolean;
}

const ITEMS_POR_PAGINA = 50;

const compararAlfabeticamente = (a: { nombre: string }, b: { nombre: string }) =>
  a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });

function PaginationBar({
  page,
  totalPages,
  totalItems,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalPages <= 1) return null;
  const start = (page - 1) * ITEMS_POR_PAGINA + 1;
  const end = Math.min(page * ITEMS_POR_PAGINA, totalItems);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-gray-600">
      <span>
        Mostrando <strong>{start}-{end}</strong> de <strong>{totalItems}</strong>
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 font-medium"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Anterior</span>
        </button>
        <span className="px-2 font-semibold text-gray-700">
          Página {page} de {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 font-medium"
        >
          <span>Siguiente</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function LugaresReferenciaView({
  backHref,
  embedded = false,
}: LugaresReferenciaViewProps) {
  const [guardados, setGuardados] = useState<LugarGuardado[]>([]);
  const [base, setBase] = useState<LugarBase[]>([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [paginaGuardados, setPaginaGuardados] = useState(1);
  const [paginaBase, setPaginaBase] = useState(1);

  // Formulario de alta por link
  const [linkInput, setLinkInput] = useState('');
  const [resolviendo, setResolviendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [borrador, setBorrador] = useState<{
    nombre: string;
    alias: string;
    direccion: string;
    rubro: string;
    latitud: string;
    longitud: string;
    linkMaps: string;
  } | null>(null);

  // Edición inline
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ nombre: '', alias: '', direccion: '', rubro: '' });

  const cargar = async () => {
    setCargando(true);
    const res = await coordinadorDashboardService.listarLugares();
    if (res.success && res.data) {
      setGuardados(res.data.guardados || []);
      setBase(res.data.base || []);
    } else {
      toast.error(res.message || 'No pudimos cargar los lugares');
    }
    setCargando(false);
  };

  useEffect(() => {
    cargar();
  }, []);

  const handleResolverLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const link = linkInput.trim();
    if (!link) return;
    setResolviendo(true);
    const res = await coordinadorDashboardService.resolverLinkLugar(link);
    setResolviendo(false);
    if (!res.success || !res.data) {
      toast.error(res.message || 'No pudimos leer ese link');
      return;
    }
    setBorrador({
      nombre: res.data.nombre || '',
      alias: '',
      direccion: res.data.direccion || 'Chivilcoy',
      rubro: 'Empresa / Ruta',
      latitud: String(res.data.latitud),
      longitud: String(res.data.longitud),
      linkMaps: res.data.linkMaps || link,
    });
  };

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!borrador) return;
    const lat = Number(borrador.latitud);
    const lon = Number(borrador.longitud);
    if (!borrador.nombre.trim() || !borrador.direccion.trim() || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      toast.error('Completá nombre, dirección y coordenadas válidas');
      return;
    }
    setGuardando(true);
    const res = await coordinadorDashboardService.crearLugar({
      nombre: borrador.nombre.trim(),
      alias: borrador.alias.trim() || undefined,
      direccion: borrador.direccion.trim(),
      rubro: borrador.rubro.trim() || 'Empresa / Ruta',
      latitud: lat,
      longitud: lon,
      linkMaps: borrador.linkMaps || undefined,
    });
    setGuardando(false);
    if (!res.success) {
      toast.error(res.message || 'No pudimos guardar el lugar');
      return;
    }
    toast.success('Lugar guardado. Ya aparece en la app del cliente y central.');
    setBorrador(null);
    setLinkInput('');
    cargar();
  };

  const handleGuardarEdicion = async (id: string) => {
    if (!editForm.nombre.trim() || !editForm.direccion.trim()) {
      toast.error('Nombre y dirección son obligatorios');
      return;
    }
    const res = await coordinadorDashboardService.actualizarLugar(id, {
      nombre: editForm.nombre.trim(),
      alias: editForm.alias.trim(),
      direccion: editForm.direccion.trim(),
      rubro: editForm.rubro.trim() || undefined,
    });
    if (!res.success) {
      toast.error(res.message || 'No pudimos actualizar');
      return;
    }
    toast.success('Lugar actualizado');
    setEditandoId(null);
    cargar();
  };

  const handleEliminar = async (lugar: LugarGuardado) => {
    if (!confirm(`¿Eliminar "${lugar.nombre}"?`)) return;
    const res = await coordinadorDashboardService.eliminarLugar(lugar.id);
    if (!res.success) {
      toast.error(res.message || 'No pudimos eliminar');
      return;
    }
    toast.success('Lugar eliminado');
    cargar();
  };

  const q = busqueda.trim().toLowerCase();
  const guardadosFiltrados = useMemo(
    () =>
      (q
        ? guardados.filter(
            (l) =>
              l.nombre.toLowerCase().includes(q) ||
              (l.alias || '').toLowerCase().includes(q) ||
              l.direccion.toLowerCase().includes(q) ||
              (l.rubro || '').toLowerCase().includes(q)
          )
        : guardados
      )
        .slice()
        .sort(compararAlfabeticamente),
    [guardados, q]
  );

  const baseFiltrados = useMemo(
    () =>
      (q
        ? base.filter(
            (l) =>
              l.nombre.toLowerCase().includes(q) ||
              (l.alias || '').toLowerCase().includes(q) ||
              l.direccion.toLowerCase().includes(q) ||
              (l.rubro || '').toLowerCase().includes(q)
          )
        : base
      )
        .slice()
        .sort(compararAlfabeticamente),
    [base, q]
  );

  const totalPaginasGuardados = Math.max(1, Math.ceil(guardadosFiltrados.length / ITEMS_POR_PAGINA));
  const totalPaginasBase = Math.max(1, Math.ceil(baseFiltrados.length / ITEMS_POR_PAGINA));

  useEffect(() => {
    setPaginaGuardados(1);
    setPaginaBase(1);
  }, [q]);

  useEffect(() => {
    if (paginaGuardados > totalPaginasGuardados) setPaginaGuardados(totalPaginasGuardados);
  }, [paginaGuardados, totalPaginasGuardados]);

  useEffect(() => {
    if (paginaBase > totalPaginasBase) setPaginaBase(totalPaginasBase);
  }, [paginaBase, totalPaginasBase]);

  const guardadosPaginados = useMemo(
    () =>
      guardadosFiltrados.slice(
        (paginaGuardados - 1) * ITEMS_POR_PAGINA,
        paginaGuardados * ITEMS_POR_PAGINA
      ),
    [guardadosFiltrados, paginaGuardados]
  );

  const basePaginados = useMemo(
    () =>
      baseFiltrados.slice(
        (paginaBase - 1) * ITEMS_POR_PAGINA,
        paginaBase * ITEMS_POR_PAGINA
      ),
    [baseFiltrados, paginaBase]
  );

  return (
    <div className={embedded ? 'space-y-6' : 'min-h-screen bg-gray-50 p-4 sm:p-6'}>
      <div className={embedded ? 'max-w-5xl mx-auto space-y-6' : 'max-w-4xl mx-auto space-y-6'}>
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {backHref && (
              <Link
                href={backHref}
                className="p-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors"
                title="Volver al panel"
              >
                <ArrowLeft className="w-5 h-5" />
              </Link>
            )}
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-gray-900 dark:text-white flex items-center gap-2">
                <Building2 className="w-6 h-6 text-indigo-600" />
                Empresas y Lugares en Rutas
              </h1>
              <p className="text-xs sm:text-sm text-gray-500 dark:text-slate-400">
                Pegá un link de Google Maps y queda disponible al instante en la app del cliente, central y WhatsApp.
              </p>
            </div>
          </div>
        </div>

        {/* Agregar por link de Google Maps */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
          <form onSubmit={handleResolverLink} className="space-y-3">
            <label className="block text-sm font-bold text-gray-800">
              1. Pegá el link de Google Maps
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Link2 className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  placeholder="https://maps.app.goo.gl/..."
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-gray-300 text-sm text-gray-900 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                />
              </div>
              <button
                type="submit"
                disabled={resolviendo || !linkInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold disabled:opacity-50 inline-flex items-center justify-center gap-2 shrink-0"
              >
                {resolviendo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                <span>Leer link</span>
              </button>
              {!borrador && (
                <button
                  type="button"
                  onClick={() =>
                    setBorrador({
                      nombre: '',
                      alias: '',
                      direccion: 'Chivilcoy',
                      rubro: 'Empresa / Ruta',
                      latitud: '',
                      longitud: '',
                      linkMaps: '',
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-gray-300 text-gray-700 hover:bg-gray-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Manual</span>
                </button>
              )}
            </div>
          </form>

          {borrador && (
            <form onSubmit={handleGuardar} className="pt-4 border-t border-gray-100 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-gray-800">2. Verificá los datos antes de guardar</p>
                <button
                  type="button"
                  onClick={() => setBorrador(null)}
                  className="text-xs text-gray-500 hover:text-gray-700 inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> Cancelar
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Nombre *</label>
                  <input
                    type="text"
                    required
                    value={borrador.nombre}
                    onChange={(e) => setBorrador({ ...borrador, nombre: e.target.value })}
                    placeholder="Ej: Transporte CDC S.A."
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm text-gray-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Alias / otros nombres (separados por coma)
                  </label>
                  <input
                    type="text"
                    value={borrador.alias}
                    onChange={(e) => setBorrador({ ...borrador, alias: e.target.value })}
                    placeholder="Ej: aeroclub, club aéreo"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm text-gray-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Dirección / Ruta *</label>
                  <input
                    type="text"
                    required
                    value={borrador.direccion}
                    onChange={(e) => setBorrador({ ...borrador, direccion: e.target.value })}
                    placeholder="Ej: Ruta Nacional 5, Chivilcoy"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm text-gray-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Rubro (opcional)</label>
                  <input
                    type="text"
                    value={borrador.rubro}
                    onChange={(e) => setBorrador({ ...borrador, rubro: e.target.value })}
                    placeholder="Empresa / Ruta"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm text-gray-900"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Latitud *</label>
                    <input
                      type="text"
                      required
                      value={borrador.latitud}
                      onChange={(e) => setBorrador({ ...borrador, latitud: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-gray-300 text-xs font-mono text-gray-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Longitud *</label>
                    <input
                      type="text"
                      required
                      value={borrador.longitud}
                      onChange={(e) => setBorrador({ ...borrador, longitud: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-gray-300 text-xs font-mono text-gray-900"
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={guardando}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  <span>Guardar lugar</span>
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Buscador y listado */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-bold text-gray-900">
              Lugares cargados ({guardados.length + base.length})
            </h2>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Filtrar por nombre o ruta..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-300 text-sm text-gray-900"
              />
            </div>
          </div>

          {cargando ? (
            <div className="py-8 text-center text-gray-500 text-sm">Cargando lugares...</div>
          ) : (
            <div className="space-y-5">
              {/* Guardados desde el panel */}
              {guardadosFiltrados.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                    Agregados desde el panel ({guardadosFiltrados.length})
                  </p>
                  <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                    {guardadosPaginados.map((l) => (
                      <div key={l.id} className="p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        {editandoId === l.id ? (
                          <div className="flex-1 grid grid-cols-1 sm:grid-cols-4 gap-2">
                            <input
                              type="text"
                              value={editForm.nombre}
                              onChange={(e) => setEditForm({ ...editForm, nombre: e.target.value })}
                              placeholder="Nombre"
                              className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-sm text-gray-900"
                            />
                            <input
                              type="text"
                              value={editForm.alias}
                              onChange={(e) => setEditForm({ ...editForm, alias: e.target.value })}
                              placeholder="Alias (ej: aeroclub)"
                              className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-sm text-gray-900"
                            />
                            <input
                              type="text"
                              value={editForm.direccion}
                              onChange={(e) => setEditForm({ ...editForm, direccion: e.target.value })}
                              placeholder="Dirección"
                              className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-sm text-gray-900"
                            />
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleGuardarEdicion(l.id)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                              >
                                Guardar
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditandoId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-xs font-semibold"
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-bold text-sm text-gray-900 truncate">{l.nombre}</p>
                                {l.alias && (
                                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-medium">
                                    Alias: {l.alias}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-gray-500 flex items-center gap-1">
                                <MapPin className="w-3 h-3 shrink-0" />
                                <span>{l.direccion}</span>
                                <span className="text-gray-300">·</span>
                                <span className="font-mono text-[11px]">
                                  {l.latitud.toFixed(5)}, {l.longitud.toFixed(5)}
                                </span>
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {l.linkMaps && (
                                <a
                                  href={l.linkMaps}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
                                  title="Abrir en Google Maps"
                                >
                                  <ExternalLink className="w-4 h-4" />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditandoId(l.id);
                                  setEditForm({
                                    nombre: l.nombre,
                                    alias: l.alias || '',
                                    direccion: l.direccion,
                                    rubro: l.rubro || '',
                                  });
                                }}
                                className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50"
                                title="Editar"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEliminar(l)}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                                title="Eliminar"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  <PaginationBar
                    page={paginaGuardados}
                    totalPages={totalPaginasGuardados}
                    totalItems={guardadosFiltrados.length}
                    onPageChange={setPaginaGuardados}
                  />
                </div>
              )}

              {/* Catálogo base */}
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Catálogo base ({baseFiltrados.length})
                </p>
                {baseFiltrados.length === 0 ? (
                  <p className="text-sm text-gray-400">No hay coincidencias.</p>
                ) : (
                  <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                    {basePaginados.map((l, idx) => (
                      <div key={`${l.nombre}-${idx}`} className="p-3 bg-gray-50/50 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-sm text-gray-800 truncate">{l.nombre}</p>
                            {l.alias && (
                              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-medium">
                                Alias: {l.alias}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 flex items-center gap-1">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span>{l.direccion}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setBorrador({
                                nombre: l.nombre,
                                alias: l.alias || '',
                                direccion: l.direccion,
                                rubro: l.rubro || 'Empresa / Ruta',
                                latitud: String(l.lat),
                                longitud: String(l.lon),
                                linkMaps: '',
                              });
                              if (typeof window !== 'undefined') {
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg text-indigo-600 hover:bg-indigo-50 text-xs font-semibold inline-flex items-center gap-1"
                            title="Agregar alias o editar"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Alias</span>
                          </button>
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lon}`}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 shrink-0"
                            title="Ver en Google Maps"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <PaginationBar
                  page={paginaBase}
                  totalPages={totalPaginasBase}
                  totalItems={baseFiltrados.length}
                  onPageChange={setPaginaBase}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
