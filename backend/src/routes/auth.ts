import { Router } from 'express';
import {
  login,
  register,
  registerCliente,
  refreshToken,
  validateToken,
  forgotPassword,
  resetPassword,
  changePassword,
  verificarDni,
  loginChofer
} from '../controllers/authController';
import { clienteAccesoController } from '../controllers/clienteAccesoController';
import { clienteWebAuthnController } from '../controllers/clienteWebAuthnController';
import { authenticateToken } from '../middleware/auth';
import { body } from 'express-validator';

const router = Router();

// Validaciones
const loginValidation = [
  body('email').isEmail().withMessage('Email inválido'),
  body('password').isLength({ min: 6 }).withMessage('La contraseña debe tener al menos 6 caracteres')
];

const registerValidation = [
  body('email').isEmail().withMessage('Email inválido'),
  body('password').isLength({ min: 6 }).withMessage('La contraseña debe tener al menos 6 caracteres'),
  body('nombre').notEmpty().withMessage('El nombre es requerido'),
  body('telefono').notEmpty().withMessage('El teléfono es requerido')
];

// Rutas generales
router.post('/login', loginValidation, login);
router.post('/register', registerValidation, register);
router.post('/register-cliente', registerCliente);
router.post('/refresh', refreshToken);
router.get('/validate', validateToken);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);
router.post('/change-password', authenticateToken, changePassword);

// Acceso de Clientes: DNI + PIN, recuperación de PIN por correo
router.post('/cliente/estado', clienteAccesoController.estado);
router.post('/cliente/login', clienteAccesoController.login);
router.post('/cliente/registro', clienteAccesoController.registro);
router.post('/cliente/activar', clienteAccesoController.activar);
router.post('/cliente/recuperar-pin', clienteAccesoController.recuperarPin);
router.post('/cliente/restablecer-pin', clienteAccesoController.restablecerPin);

// Biometría WebAuthn (huella / Face ID) para clientes
router.get('/cliente/webauthn/estado', authenticateToken, clienteWebAuthnController.estado);
router.post('/cliente/webauthn/registro/opciones', authenticateToken, clienteWebAuthnController.registroOpciones);
router.post('/cliente/webauthn/registro/verificar', authenticateToken, clienteWebAuthnController.registroVerificar);
router.delete('/cliente/webauthn/:id', authenticateToken, clienteWebAuthnController.eliminar);
router.post('/cliente/webauthn/login/opciones', clienteWebAuthnController.loginOpciones);
router.post('/cliente/webauthn/login/verificar', clienteWebAuthnController.loginVerificar);

// Ruta exclusiva para login de Choferes solo con número de DNI (sin clave)
router.post('/chofer/login', loginChofer);

// Verificación de identidad oficial con ARCA (ex-AFIP) / ANSES por DNI
router.get('/verificar-dni/:dni', verificarDni);

export default router;
