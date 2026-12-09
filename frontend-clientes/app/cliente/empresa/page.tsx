'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { toast } from 'react-hot-toast';
import { ArrowLeft, Building2, UserPlus, Trash2, ShieldCheck, Loader2 } from 'lucide-react';
import ProtectedRoute from '@/components/ProtectedRoute';
import ThemeToggle from '@/components/ThemeToggle';
import { empresaAdminService } from '@/lib/api';

interface AutorizadoItem {
  id: string;
  dni: string;
  nombre?: string | null;
  apellido?: string | null;
  createdAt?: string;
}

interface EmpresaAdminItem {
  id: string;
  nombre: string;
  codigoUnico: string;
  telefono?: string;
  direccion?: string;
  cuentaCorrienteHabilitada?: boolean;
  saldoCuentaCorriente?: number;
  autorizados: AutorizadoItem[];
}

export default function ClienteEmpresaAdminPage() {
  const [empresas, setEmpresas] = useState<EmpresaAdminItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [forms, setForms] = useState<Record<string, { dni: string; nombre: string; apellido: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const cargarEmpresas = useCallback(async () => {
    setLoading(true);
    try {
      const res = await empresaAdminService.getMisEmpresas();
      if (res.success && Array.isArray(res.data)) {
        setEmpresas(res.data);
      } else {
        toast.error(res.message || 'No se pudieron cargar las empresas');
      }
    } catch {
      toast.error('Error al cargar las empresas administradas');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    cargarEmpresas();
  }, [cargarEmpresas]);

  const getForm = (empresaId: string) =>
    forms[empresaId] || { dni: '', nombre: '', apellido: '' };

  const setForm = (empresaId: string, patch: Partial<{ dni: string; nombre: string; apellido: string }>) => {
    setForms((prev) => ({
      ...prev,
      [empresaId]: { ...getForm(empresaId), ...patch },
    }));
  };

  const handleAgregarAutorizado = async (e: React.FormEvent, empresaId: string) => {
    e.preventDefault();
    const form = getForm(empresaId);
    const cleanDni = form.dni.replace(/\D/g, '');
    if (cleanDni.length < 7 || cleanDni.length > 8) {
      toast.error('Ingresá un DNI válido de 7 u 8 dígitos');
      return;
    }

    setSavingId(empresaId);
    try {
      const res = await empresaAdminService.agregarAutorizado(empresaId, {
        dni: cleanDni,
        nombre: form.nombre.trim() || undefined,
        apellido: form.apellido.trim() || undefined,
      });
      if (res.success) {
        toast.success(res.message || `DNI ${cleanDni} autorizado`);
        setForm(empresaId, { dni: '', nombre: '', apellido: '' });
        await cargarEmpresas();
      } else {
        toast.error(res.message || 'No se pudo autorizar el DNI');
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleEliminarAutorizado = async (empresaId: string, aut: AutorizadoItem) => {
    if (!window.confirm(`¿Quitar la autorización del DNI ${aut.dni}?`)) return;
    const res = await empresaAdminService.eliminarAutorizado(empresaId, aut.id);
    if (res.success) {
      toast.success(res.message || 'DNI eliminado');
      await cargarEmpresas();
    } else {
      toast.error(res.message || 'No se pudo eliminar');
    }
  };

  return (
    <ProtectedRoute allowedRoles={['CLIENTE']}>
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-12">
        <header className="sticky top-0 z-20 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 py-3">
          <div className="max-w-2xl mx-auto flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Link
                href="/cliente/app"
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </Link>
              <div>
                <h1 className="text-base font-bold flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  Administración de Empresa
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Gestión de DNIs autorizados a viajar
                </p>
              </div>
            </div>
            <ThemeToggle />
          </div>
        </header>

        <main className="max-w-2xl mx-auto px-4 pt-5 space-y-5">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-slate-500 text-sm gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              Cargando empresas...
            </div>
          ) : empresas.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center space-y-3">
              <ShieldCheck className="w-10 h-10 text-slate-400 mx-auto" />
              <h2 className="font-bold text-base">No administrás ninguna empresa</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Solo el dueño de la remisería y los administradores asignados por él pueden cargar DNIs autorizados en una cuenta empresa.
              </p>
              <Link
                href="/cliente/app"
                className="inline-block px-4 py-2 rounded-xl bg-primary-600 text-white text-xs font-bold"
              >
                Volver a pedir viaje
              </Link>
            </div>
          ) : (
            empresas.map((emp) => {
              const form = getForm(emp.id);
              return (
                <section
                  key={emp.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden"
                >
                  <div className="bg-indigo-600 text-white px-5 py-4 flex items-center justify-between">
                    <div>
                      <h2 className="font-bold text-base">{emp.nombre}</h2>
                      <p className="text-xs text-indigo-100">
                        Código: <span className="font-mono font-bold">{emp.codigoUnico}</span>
                        {emp.cuentaCorrienteHabilitada ? ' • Cuenta Corriente Activa' : ' • Cta. Cte. Inactiva'}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-white/15 text-xs font-bold">
                      {emp.autorizados.length} autorizados
                    </span>
                  </div>

                  <div className="p-5 space-y-4">
                    <form
                      onSubmit={(e) => handleAgregarAutorizado(e, emp.id)}
                      className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2.5"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                        <UserPlus className="w-4 h-4 text-emerald-600" />
                        Autorizar nuevo DNI a viajar
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          required
                          maxLength={8}
                          inputMode="numeric"
                          value={form.dni}
                          onChange={(e) => setForm(emp.id, { dni: e.target.value.replace(/\D/g, '') })}
                          placeholder="DNI (7 u 8 dígitos) *"
                          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={form.nombre}
                          onChange={(e) => setForm(emp.id, { nombre: e.target.value })}
                          placeholder="Nombre (opcional)"
                          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                        />
                        <input
                          type="text"
                          value={form.apellido}
                          onChange={(e) => setForm(emp.id, { apellido: e.target.value })}
                          placeholder="Apellido (opcional)"
                          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={savingId === emp.id}
                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                        >
                          {savingId === emp.id ? 'Guardando...' : '+ Agregar DNI Autorizado'}
                        </button>
                      </div>
                    </form>

                    <div>
                      <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                        Lista de DNIs autorizados
                      </h3>
                      {emp.autorizados.length === 0 ? (
                        <p className="text-xs text-slate-400 italic py-2">
                          Todavía no cargaste ningún DNI autorizado para esta cuenta.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                          {emp.autorizados.map((aut) => (
                            <div
                              key={aut.id}
                              className="flex items-center justify-between px-3.5 py-2.5 text-xs bg-white dark:bg-slate-900"
                            >
                              <div>
                                <span className="font-mono font-bold text-slate-900 dark:text-slate-100 mr-2">
                                  DNI {aut.dni}
                                </span>
                                {(aut.nombre || aut.apellido) && (
                                  <span className="text-slate-600 dark:text-slate-400">
                                    {[aut.nombre, aut.apellido].filter(Boolean).join(' ')}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleEliminarAutorizado(emp.id, aut)}
                                className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-700 font-semibold"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Quitar
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              );
            })
          )}
        </main>
      </div>
    </ProtectedRoute>
  );
}
