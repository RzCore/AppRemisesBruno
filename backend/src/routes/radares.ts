import express from 'express';
import { radarController } from '../controllers/radarController';
import { authenticateToken, requireAdmin, requireRoles } from '../middleware/auth';

const router = express.Router();

router.use(authenticateToken);

// Ruta para el chofer (solo devuelve radares si tiene alertaRadaresActiva = true)
router.get('/chofer', requireRoles('CHOFER'), radarController.getRadaresChofer);
router.post('/chofer/alerta', requireRoles('CHOFER'), radarController.registrarAlertaChofer);
router.get('/mapa', requireRoles('COORDINADOR', 'DUENIO', 'ADMIN'), radarController.listarRadaresMapa);
router.get('/gnc-cercanos', requireRoles('CHOFER', 'COORDINADOR', 'DUENIO', 'ADMIN'), radarController.getGncCercanos);
router.get('/servicios-cercanos', requireRoles('CHOFER', 'COORDINADOR', 'DUENIO', 'ADMIN'), radarController.getServiciosCercanos);
router.get('/peajes-ruta', requireRoles('CHOFER', 'COORDINADOR', 'DUENIO', 'ADMIN'), radarController.getPeajesEnRuta);

// Rutas exclusivas del panel Admin
router.get('/admin/alertas', requireAdmin, radarController.listarAlertasAdmin);
router.get('/admin/choferes', requireAdmin, radarController.listarChoferes);
router.patch('/admin/choferes/:id', requireAdmin, radarController.toggleChofer);
router.patch('/admin/choferes/:id/multas', requireAdmin, radarController.registrarRevisionMultas);
router.get('/admin', requireAdmin, radarController.listarRadares);
router.post('/admin', requireAdmin, radarController.crearRadar);
router.post('/admin/importar-osm', requireAdmin, radarController.importarDesdeOsm);
router.post('/admin/importar-lote', requireAdmin, radarController.importarLote);
router.patch('/admin/:id', requireAdmin, radarController.actualizarRadar);
router.delete('/admin/:id', requireAdmin, radarController.eliminarRadar);

export default router;
