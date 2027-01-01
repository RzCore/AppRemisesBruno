import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { validationResult } from 'express-validator';
import http from 'http';
import zlib from 'zlib';
import { initSocket, corsOriginValidator } from './lib/socket';
import { prisma } from './lib/prisma';
import { iniciarServicioRecordatorioART } from './services/artReminderService';
import { iniciarServicioReservasAutomaticas } from './services/reservaSchedulerService';
import { iniciarServicioSyncFeleval } from './services/felevalSyncService';
import { iniciarDespachoOptimoAutomatico } from './services/batchDispatchService';
import { iniciarServicioOfertasDirectas } from './services/ofertasDirectasService';

// Importar rutas
import authRoutes from './routes/auth';
import remiseriasRoutes from './routes/remiserias';
import dueniosRoutes from './routes/duenios';
import coordinadoresRoutes from './routes/coordinadores';
import choferesRoutes from './routes/choferes';
import vehiculosRoutes from './routes/vehiculos';
import appUsageRoutes from './routes/appUsage';
import coordinatorDashboardRoutes from './routes/coordinatorDashboard';
import clienteRoutes from './routes/cliente';
import reportesRoutes from './routes/reportes';
import artEmpresasRoutes from './routes/artEmpresas';
import pushRoutes from './routes/push';
import whatsappRoutes from './routes/whatsapp';
import gastosRemiseriaRoutes from './routes/gastosRemiseria';
import deudasCancelacionRoutes from './routes/deudasCancelacion';
import adminFacturacionRoutes from './routes/adminFacturacion';
import adminR2Routes from './routes/adminR2';
import radaresRoutes from './routes/radares';

// Cargar variables de entorno
dotenv.config();

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

// Inicializar sockets
initSocket(server);

// Iniciar monitoreo y recordatorio automático de salida para viajes de ART
iniciarServicioRecordatorioART();

// Iniciar disparador automático de reservas únicas y periódicas
iniciarServicioReservasAutomaticas();

// Iniciar sincronización diaria automática con portal Feleval (23:59 hs AR)
iniciarServicioSyncFeleval();

// Iniciar despacho inteligente automático por lotes (solo cuando hay viajes pendientes)
iniciarDespachoOptimoAutomatico();

// Cola de viajes asignados por la central: recordatorios al chofer y aviso al dueño si no responde
iniciarServicioOfertasDirectas();

const PORT = process.env.PORT || 3001;

// Middleware de seguridad
app.use(helmet());

// Compresión gzip ligera para respuestas JSON > 1 KB (reduce ~70-85% el tráfico en 4G)
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) return next();

  const originalJson = res.json.bind(res);
  res.json = ((body: any) => {
    try {
      const jsonStr = JSON.stringify(body);
      if (jsonStr && jsonStr.length > 1024 && !res.headersSent) {
        const compressed = zlib.gzipSync(Buffer.from(jsonStr, 'utf8'));
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', compressed.length);
        return res.send(compressed);
      }
    } catch {
      // Fallback silencioso a respuesta sin comprimir
    }
    return originalJson(body);
  }) as any;

  next();
});

// Configuración de CORS
app.use(cors({
  origin: corsOriginValidator,
  credentials: true
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: process.env.NODE_ENV === 'production' ? 2000 : 20000, // Permitir más requests para evitar 429
  message: {
    success: false,
    message: 'Alta demanda en el sistema. Para pedir tu remís sin demoras, comunicate a nuestros teléfonos fijos: 2346-427637 o 2346-433000.',
    error: 'Alta demanda en el sistema. Comunicate a los teléfonos fijos 2346-427637 o 2346-433000.'
  }
});
app.use(limiter);

// Middleware para parsear JSON
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Middleware para manejar errores de validación
app.use((req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'No pudimos procesar los datos ingresados. Si necesitás pedir un auto de inmediato, comunicate a los teléfonos fijos 2346-427637 o 2346-433000.',
      error: 'No pudimos procesar los datos ingresados. Comunicate al 2346-427637 o 2346-433000.',
      details: errors.array()
    });
  }
  next();
});

// Rutas
app.use('/api/auth', authRoutes);
app.use('/api/remiserias', remiseriasRoutes);
app.use('/api/duenios', dueniosRoutes);
app.use('/api/coordinadores', coordinadoresRoutes);
app.use('/api/choferes', choferesRoutes);
app.use('/api/vehiculos', vehiculosRoutes);
app.use('/api/app-usage', appUsageRoutes);
app.use('/api/coordinator-dashboard', coordinatorDashboardRoutes);
app.use('/api/cliente', clienteRoutes);
app.use('/api/reportes', reportesRoutes);
app.use('/api/art-empresas', artEmpresasRoutes);
app.use('/api/art', artEmpresasRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/webhook/whatsapp', whatsappRoutes);
app.use('/api/whatsapp/webhook', whatsappRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/gastos-remiseria', gastosRemiseriaRoutes);
app.use('/api/deudas-cancelacion', deudasCancelacionRoutes);
app.use('/api/admin/facturacion', adminFacturacionRoutes);
app.use('/api/admin/r2', adminR2Routes);
app.use('/api/radares', radaresRoutes);

// Ruta de salud con chequeo real de PostgreSQL y métricas básicas de proceso
app.get('/api/health', async (req, res) => {
  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - startedAt;
    const mem = process.memoryUsage();
    return res.json({
      success: true,
      message: 'Servidor funcionando correctamente',
      db: 'ok',
      dbLatencyMs,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: {
        rss: Math.round(mem.rss / 1024 / 1024),
        heapUsed: Math.round(mem.heapUsed / 1024 / 1024)
      },
      timestamp: new Date().toISOString()
    });
  } catch (err: any) {
    console.error('❌ Healthcheck DB error:', err?.message || err);
    return res.status(503).json({
      success: false,
      message: 'Base de datos no disponible',
      db: 'error',
      timestamp: new Date().toISOString()
    });
  }
});

// Middleware para manejar rutas no encontradas
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: 'No pudimos completar la solicitud en este momento. Por favor comunicate a nuestros teléfonos fijos: 2346-427637 o 2346-433000.',
    error: 'No pudimos completar la solicitud. Comunicate a los teléfonos fijos 2346-427637 o 2346-433000.'
  });
});

// Middleware para manejar errores globales
app.use((error: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Error global:', error);
  
  res.status(500).json({
    success: false,
    message: 'Tuvimos un inconveniente técnico momentáneo. Para no perder tu viaje, comunicate a nuestros teléfonos fijos: 2346-427637 o 2346-433000.',
    error: 'Tuvimos un inconveniente técnico momentáneo. Comunicate a los teléfonos fijos 2346-427637 o 2346-433000.'
  });
});

// Blindaje del proceso contra promesas rechazadas o excepciones no capturadas en servicios externos
process.on('unhandledRejection', (reason) => {
  console.error(`[${new Date().toISOString()}] ⚠️ Unhandled Rejection:`, reason);
});

process.on('uncaughtException', (err) => {
  console.error(`[${new Date().toISOString()}] 🔥 Uncaught Exception:`, err);
});

// Iniciar servidor en 0.0.0.0 para acceso en red local (móvil) y localhost
server.listen(Number(PORT), '0.0.0.0', () => {
  console.log(`🚀 Servidor corriendo en puerto ${PORT}`);
  console.log(`📊 Ambiente: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🔗 URL Local: http://localhost:${PORT}`);
  console.log(`📱 Acceso Red Local/Móvil disponible en el puerto ${PORT}`);
  import('./lib/lugaresChivilcoy')
    .then(({ recargarLugaresDesdeBD }) => recargarLugaresDesdeBD())
    .catch(() => {});
  import('./controllers/radarController')
    .then(({ asegurarEstructuraRadares }) => asegurarEstructuraRadares())
    .catch((err) => console.error('Error asegurando estructura de radares:', err));
  import('./controllers/vehiculoController')
    .then(({ ensurePropietariosSchema }) => ensurePropietariosSchema())
    .catch((err) => console.error('Error asegurando estructura de propietarios:', err));
});

export default app;
