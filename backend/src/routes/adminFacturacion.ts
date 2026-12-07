import { Router } from 'express';
import { authenticateToken, requireAdmin } from '../middleware/auth';
import { getResumenFacturacion } from '../controllers/adminFacturacionController';

const router = Router();

// Solo el administrador del sistema (RzCore)
router.get('/', authenticateToken, requireAdmin, getResumenFacturacion);

export default router;
