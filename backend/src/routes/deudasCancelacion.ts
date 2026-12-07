import express from 'express';
import { deudaCancelacionCentralController } from '../controllers/deudaCancelacionCentralController';
import { authenticateToken, requireRoles } from '../middleware/auth';

// Cargos de pasajeros por cancelación / ausencia, para la central (dueño y coordinador)
const router = express.Router();

router.use(authenticateToken, requireRoles('DUENIO', 'COORDINADOR', 'ADMIN'));
router.get('/', deudaCancelacionCentralController.listar);
router.post('/:deudaId/cobrar-agencia', deudaCancelacionCentralController.cobrarEnAgencia);
// Anular un cargo: solo el dueño de la remisería (el coordinador no)
router.post('/:deudaId/anular', requireRoles('DUENIO', 'ADMIN'), deudaCancelacionCentralController.anular);

export default router;
