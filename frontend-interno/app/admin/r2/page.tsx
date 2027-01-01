'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { r2AdminService, R2AdminStats } from '@/lib/api';
import {
  ArrowLeft,
  Car,
  FileText,
  HardDrive,
  RefreshCw,
  Users,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { toast } from 'react-hot-toast';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1000) return `${bytes} B`;
  const kb = bytes / 1000;
  if (kb < 1000) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1000;
  if (mb < 1000) return `${mb.toFixed(2)} MB`;
  const gb = mb / 1000;
  return `${gb.toFixed(3)} GB`;
}

export default function AdminR2Page() {
  const { user } = useAuth();
  const router = useRouter();
  const [stats, setStats] = useState<R2AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const cargar = async (silencioso = false) => {
    if (!silencioso) setLoading(true);
    else setRefreshing(true);
    const res = await r2AdminService.obtenerStats();
    if (res.success && res.data) {
      setStats(res.data);
    } else {
      toast.error(res.message || 'No se pudieron cargar las métricas de R2');
    }
    setLoading(false);
    setRefreshing(false);
  };

  useEffect(() => {
    if (!user || user.rol !== 'ADMIN') {
      router.push('/login');
      return;
    }
    cargar();
  }, [user, router]);

  if (!user || user.rol !== 'ADMIN') return null;

  const r2 = stats?.r2;
  const cuentas = stats?.cuentas;
  const pct = r2 ? Math.min(100, r2.porcentajeUsado) : 0;
  const barColor =
    pct >= 90 ? 'bg-red-600' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-600';

  const promedioAvatarBytes =
    r2 && r2.porCarpeta.clientes.objetos + r2.porCarpeta.choferes.objetos > 0
      ? (r2.porCarpeta.clientes.bytes + r2.porCarpeta.choferes.bytes) /
        (r2.porCarpeta.clientes.objetos + r2.porCarpeta.choferes.objetos)
      : 15000;
  const proyeccion12kBytes = Math.round(12000 * promedioAvatarBytes);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow-sm border-b">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push('/admin/dashboard')}
              className="p-2 rounded-lg text-gray-600 hover:bg-gray-100"
              title="Volver al panel"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <HardDrive className="w-6 h-6 text-orange-600" />
            <div>
              <h1 className="text-lg font-semibold text-gray-900">Almacenamiento Cloudflare R2</h1>
              <p className="text-xs text-gray-500">
                {r2?.bucketName ? `Bucket: ${r2.bucketName}` : 'Plan gratuito: 10 GB / mes'}
              </p>
            </div>
          </div>

          <button
            onClick={() => cargar(true)}
            disabled={loading || refreshing}
            className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {loading ? (
          <div className="card p-12 flex justify-center">
            <div className="loading-spinner" />
          </div>
        ) : !stats || !r2 || !cuentas ? (
          <div className="card p-8 text-center text-gray-600">
            No se pudieron cargar los datos de R2.
          </div>
        ) : (
          <>
            {!r2.configurado && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-amber-900">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-sm">
                  <p className="font-medium">Cloudflare R2 no está configurado en el servidor</p>
                  <p className="text-amber-700">
                    Faltan las variables <code>R2_*</code> en el entorno del backend.
                  </p>
                </div>
              </div>
            )}

            {r2.error && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3 text-red-900">
                <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div className="text-sm">
                  <p className="font-medium">Error al consultar el bucket de Cloudflare R2</p>
                  <p className="text-red-700 break-all">{r2.error}</p>
                </div>
              </div>
            )}

            {/* Barra de capacidad (10 GB gratis) */}
            <section className="card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-gray-900">
                    Espacio usado del plan gratuito (10 GB)
                  </h2>
                  <p className="text-sm text-gray-600">
                    {r2.totalObjetos.toLocaleString('es-AR')} archivos guardados en R2
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-bold text-gray-900">{formatBytes(r2.libreBytes)}</p>
                  <p className="text-xs text-emerald-700 font-medium">
                    libres de {formatBytes(r2.limiteGratisBytes)}
                  </p>
                </div>
              </div>

              <div className="w-full bg-gray-200 rounded-full h-3 overflow-hidden">
                <div
                  className={`h-3 rounded-full transition-all ${barColor}`}
                  style={{ width: `${Math.max(r2.totalBytes > 0 ? 1.5 : 0, pct)}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between text-xs text-gray-600 gap-2">
                <span>
                  Usado: <strong className="text-gray-900">{formatBytes(r2.totalBytes)}</strong> (
                  {r2.porcentajeUsado.toFixed(4)}%)
                </span>
                <span>
                  Proyección 12.000 clientes (~{formatBytes(promedioAvatarBytes)} c/u):{' '}
                  <strong className="text-gray-900">{formatBytes(proyeccion12kBytes)}</strong>
                </span>
              </div>
            </section>

            {/* Cuentas con foto en Base de Datos */}
            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="card p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-gray-600">Clientes con foto</span>
                  <Users className="w-5 h-5 text-blue-600" />
                </div>
                <p className="text-2xl font-bold text-gray-900">
                  {cuentas.clientes.conFotoTotal.toLocaleString('es-AR')}{' '}
                  <span className="text-sm font-normal text-gray-500">
                    / {cuentas.clientes.total.toLocaleString('es-AR')}
                  </span>
                </p>
                <div className="text-xs text-gray-600 space-y-0.5">
                  <p>En R2: {cuentas.clientes.conFotoR2.toLocaleString('es-AR')}</p>
                  {cuentas.clientes.conFotoBase64 > 0 && (
                    <p className="text-amber-700 font-medium">
                      Pendientes en Base64: {cuentas.clientes.conFotoBase64}
                    </p>
                  )}
                  <p>Sin foto: {cuentas.clientes.sinFoto.toLocaleString('es-AR')}</p>
                </div>
              </div>

              <div className="card p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-gray-600">Choferes con foto</span>
                  <Car className="w-5 h-5 text-emerald-600" />
                </div>
                <p className="text-2xl font-bold text-gray-900">
                  {cuentas.choferes.conFotoTotal.toLocaleString('es-AR')}{' '}
                  <span className="text-sm font-normal text-gray-500">
                    / {cuentas.choferes.total.toLocaleString('es-AR')}
                  </span>
                </p>
                <div className="text-xs text-gray-600 space-y-0.5">
                  <p>En R2: {cuentas.choferes.conFotoR2.toLocaleString('es-AR')}</p>
                  {cuentas.choferes.conFotoBase64 > 0 && (
                    <p className="text-amber-700 font-medium">
                      Pendientes en Base64: {cuentas.choferes.conFotoBase64}
                    </p>
                  )}
                  <p>Sin foto: {cuentas.choferes.sinFoto.toLocaleString('es-AR')}</p>
                </div>
              </div>

              <div className="card p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-gray-600">Vouchers ART</span>
                  <FileText className="w-5 h-5 text-purple-600" />
                </div>
                <p className="text-2xl font-bold text-gray-900">
                  {cuentas.vouchersArt.total.toLocaleString('es-AR')}
                </p>
                <div className="text-xs text-gray-600 space-y-0.5">
                  <p>En R2: {cuentas.vouchersArt.enR2.toLocaleString('es-AR')}</p>
                  {cuentas.vouchersArt.enBase64 > 0 && (
                    <p className="text-amber-700 font-medium">
                      Pendientes en Base64: {cuentas.vouchersArt.enBase64}
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* Desglose por carpeta dentro de R2 */}
            <section className="card p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-gray-900">Desglose real en R2</h2>
                <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  Actualizado {new Date(stats.generadoEn).toLocaleTimeString('es-AR')}
                </span>
              </div>
              <div className="divide-y divide-gray-100 text-sm">
                <div className="py-2.5 flex justify-between">
                  <span className="text-gray-700">Avatares de clientes (<code>avatars/clientes/</code>)</span>
                  <span className="font-medium text-gray-900">
                    {r2.porCarpeta.clientes.objetos} archivos — {formatBytes(r2.porCarpeta.clientes.bytes)}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-gray-700">Avatares de choferes (<code>avatars/choferes/</code>)</span>
                  <span className="font-medium text-gray-900">
                    {r2.porCarpeta.choferes.objetos} archivos — {formatBytes(r2.porCarpeta.choferes.bytes)}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-gray-700">Vouchers ART (<code>vouchers-art/</code>)</span>
                  <span className="font-medium text-gray-900">
                    {r2.porCarpeta.vouchersArt.objetos} archivos — {formatBytes(r2.porCarpeta.vouchersArt.bytes)}
                  </span>
                </div>
                {r2.porCarpeta.otros.objetos > 0 && (
                  <div className="py-2.5 flex justify-between">
                    <span className="text-gray-700">Otros archivos</span>
                    <span className="font-medium text-gray-900">
                      {r2.porCarpeta.otros.objetos} archivos — {formatBytes(r2.porCarpeta.otros.bytes)}
                    </span>
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
