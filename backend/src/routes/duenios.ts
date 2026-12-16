import { Router } from 'express';
import { 
  getAllDuenios, 
  getDuenioById, 
  createDuenio, 
  updateDuenio, 
  toggleDuenioStatus 
} from '../controllers/duenioController';
import { duenioClientesController } from '../controllers/duenioClientesController';
import { viajeImpagoController } from '../controllers/viajeImpagoController';
import { authenticateToken, requireAdmin, requireRoles } from '../middleware/auth';
import { body } from 'express-validator';

const router = Router();

// Validaciones
const createDuenioValidation = [
  body('email').isEmail().withMessage('Email inválido'),
  body('password').isLength({ min: 6 }).withMessage('La contraseña debe tener al menos 6 caracteres'),
  body('nombre').notEmpty().withMessage('El nombre es requerido'),
  body('telefono').notEmpty().withMessage('El teléfono es requerido')
];

const updateDuenioValidation = [
  body('nombre').optional().notEmpty().withMessage('El nombre no puede estar vacío'),
  body('telefono').optional().notEmpty().withMessage('El teléfono no puede estar vacío')
];

// Rutas para gestión de Clientes y Cuenta Corriente (Dueño / Admin)
router.get('/clientes/listado', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.getClientes);
router.post('/clientes/empresa', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.crearClienteEmpresa);
router.get('/clientes/:id/empresa-gestion', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.getEmpresaGestion);
router.post('/clientes/:id/empresa-admins', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.asignarAdminEmpresa);
router.delete('/clientes/:id/empresa-admins/:adminClienteId', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.quitarAdminEmpresa);
router.post('/clientes/:id/empresa-autorizados', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.agregarAutorizadoEmpresa);
router.delete('/clientes/:id/empresa-autorizados/:autorizadoId', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.eliminarAutorizadoEmpresa);
router.patch('/clientes/:id/cuit', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.actualizarCuitEmpresa);
router.patch('/clientes/:id/empresa', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.actualizarClienteEmpresa);
router.patch('/clientes/:id/cuenta-corriente', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.toggleCuentaCorriente);
router.get('/clientes/:id/viajes', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.getViajesCliente);
router.get('/clientes/:id/radiografia', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.getRadiografiaCliente);
router.post('/clientes/:id/pago', authenticateToken, requireRoles('DUENIO', 'ADMIN'), duenioClientesController.registrarPago);

// Viajes impagos reportados por los choferes (el dueño los resuelve)
router.get('/viajes-impagos', authenticateToken, requireRoles('DUENIO', 'ADMIN'), viajeImpagoController.listar);
router.patch('/viajes-impagos/:id/resolver', authenticateToken, requireRoles('DUENIO', 'ADMIN'), viajeImpagoController.resolver);

// Rutas públicas (requieren autenticación)
router.get('/', authenticateToken, getAllDuenios);
router.get('/:id', authenticateToken, getDuenioById);

// Rutas de administrador
router.post('/', authenticateToken, requireAdmin, createDuenioValidation, createDuenio);
router.put('/:id', authenticateToken, updateDuenioValidation, updateDuenio);
router.patch('/:id/toggle-status', authenticateToken, requireAdmin, toggleDuenioStatus);

export default router; 