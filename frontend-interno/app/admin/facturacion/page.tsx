'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { facturacionAdminService, ResumenFacturacion } from '@/lib/api';
import { ArrowLeft, Copy, ExternalLink, Receipt } from 'lucide-react';
import { toast } from 'react-hot-toast';

const CLAVE_COTIZACION = 'admin_facturacion_cotizacion';

const pesos = (n: number) =>
  n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dolares = (n: number) =>
  `USD ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function mesActual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function nombreMes(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  const texto = new Date(a, m - 1, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export default function FacturacionAdminPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [mes, setMes] = useState(mesActual());
  const [datos, setDatos] = useState<ResumenFacturacion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [cotizacionTexto, setCotizacionTexto] = useState('');

  useEffect(() => {
    if (!user || user.rol !== 'ADMIN') {
      router.push('/login');
      return;
    }
  }, [user, router]);

  useEffect(() => {
    setCotizacionTexto(localStorage.getItem(CLAVE_COTIZACION) || '');
  }, []);

  useEffect(() => {
    if (!user || user.rol !== 'ADMIN') return;
    let vigente = true;
    setCargando(true);
    facturacionAdminService.resumen(mes).then((res) => {
      if (!vigente) return;
      if (res.success && res.data) setDatos(res.data);
      else {
        setDatos(null);
        toast.error(res.message || 'No se pudo cargar el resumen');
      }
      setCargando(false);
    });
    return () => {
      vigente = false;
    };
  }, [mes, user]);

  const cotizacion = useMemo(() => {
    // "1.250,50" o "1250,50" (con coma) y también "1250.50" (con punto decimal)
    const t = cotizacionTexto.trim();
    const n = parseFloat(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [cotizacionTexto]);

  const guardarCotizacion = (v: string) => {
    setCotizacionTexto(v);
    localStorage.setItem(CLAVE_COTIZACION, v);
  };

  const filas = datos?.remiserias || [];
  const abonoPesos = datos && cotizacion ? datos.abonoFijoUsd * cotizacion : 0;

  const copiarDetalle = (f: ResumenFacturacion['remiserias'][number]) => {
    if (!datos) return;
    const lineas = [
      `${f.nombre} — ${nombreMes(datos.mes)}`,
      `Abono mensual: ${dolares(datos.abonoFijoUsd)}${cotizacion ? ` (${pesos(abonoPesos)} a $${cotizacionTexto} por dólar digital USDC)` : ''}`,
      `Viajes finalizados: ${f.viajes} por ${pesos(f.totalViajes)}`,
      `${datos.porcentaje}% de los viajes: ${pesos(f.comision)}`,
      cotizacion ? `Total: ${pesos(abonoPesos + f.comision)}` : '',
    ].filter(Boolean);
    navigator.clipboard.writeText(lineas.join('\n')).then(
      () => toast.success('Detalle copiado'),
      () => toast.error('No se pudo copiar')
    );
  };

  if (!user || user.rol !== 'ADMIN') return null;

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow-sm border-b">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center gap-3">
          <button onClick={() => router.push('/admin/dashboard')} className="p-2 rounded-lg hover:bg-gray-100" aria-label="Volver">
            <ArrowLeft className="w-5 h-5 text-gray-600" />
          </button>
          <Receipt className="w-5 h-5 text-amber-600" />
          <h1 className="text-lg font-semibold text-gray-900">Facturación mensual</h1>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <div className="card p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-sm font-medium text-gray-700">Mes</span>
            <input
              type="month"
              value={mes}
              max={mesActual()}
              onChange={(e) => e.target.value && setMes(e.target.value)}
              className="input mt-1 w-full"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-gray-700">Dólar Digital (USDC), venta del día de la factura</span>
            <input
              inputMode="decimal"
              placeholder="Ej: 1250,50"
              value={cotizacionTexto}
              onChange={(e) => guardarCotizacion(e.target.value)}
              className="input mt-1 w-full"
            />
            <a
              href="https://dolarhoy.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-xs text-primary-600 hover:underline"
            >
              Ver en DolarHoy <ExternalLink className="w-3 h-3" />
            </a>
          </label>
        </div>

        <p className="text-sm text-gray-600">
          {datos ? (
            <>
              {nombreMes(datos.mes)}: abono de {dolares(datos.abonoFijoUsd)} por remisería, más el {datos.porcentaje}% del
              valor de cada viaje finalizado (por fecha del viaje, sin contar los cargos por cancelación).
              {mes === mesActual() && ' El mes está en curso: el número todavía puede cambiar.'}
            </>
          ) : null}
        </p>

        {cargando ? (
          <div className="card p-8 text-center text-gray-500">Cargando…</div>
        ) : filas.length === 0 ? (
          <div className="card p-8 text-center text-gray-500">No hay remiserías.</div>
        ) : (
          <div className="space-y-4">
            {filas.map((f) => (
              <div key={f.remiseriaId} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-semibold text-gray-900">{f.nombre}</h2>
                  <button
                    onClick={() => copiarDetalle(f)}
                    className="inline-flex items-center gap-1 text-sm text-primary-600 hover:text-primary-700"
                  >
                    <Copy className="w-4 h-4" /> Copiar detalle
                  </button>
                </div>
                <dl className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <div>
                    <dt className="text-gray-500">Viajes finalizados</dt>
                    <dd className="font-medium text-gray-900 tabular-nums">{f.viajes.toLocaleString('es-AR')}</dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Valor de los viajes</dt>
                    <dd className="font-medium text-gray-900 tabular-nums">{pesos(f.totalViajes)}</dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">{datos?.porcentaje}% de los viajes</dt>
                    <dd className="font-medium text-gray-900 tabular-nums">{pesos(f.comision)}</dd>
                  </div>
                  <div>
                    <dt className="text-gray-500">Abono</dt>
                    <dd className="font-medium text-gray-900 tabular-nums">
                      {dolares(datos?.abonoFijoUsd || 0)}
                      {cotizacion ? <span className="block text-xs text-gray-500">{pesos(abonoPesos)}</span> : null}
                    </dd>
                  </div>
                </dl>
                <div className="mt-4 pt-3 border-t flex items-center justify-between">
                  <span className="text-sm text-gray-600">Total a facturar</span>
                  <span className="text-lg font-semibold text-gray-900 tabular-nums">
                    {cotizacion ? pesos(abonoPesos + f.comision) : `${dolares(datos?.abonoFijoUsd || 0)} + ${pesos(f.comision)}`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
