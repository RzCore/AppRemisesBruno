import { Router } from 'express';
import rateLimit from 'express-rate-limit';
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

// Rate limiter estricto para frenar fuerza bruta en login, PIN, recuperación y consulta de DNI
const authStrictLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: process.env.NODE_ENV === 'production' ? 20 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Demasiados intentos en poco tiempo. Esperá unos minutos antes de volver a intentar.',
    error: 'Demasiados intentos en poco tiempo. Esperá unos minutos antes de volver a intentar.',
  },
});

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
router.post('/login', authStrictLimiter, loginValidation, login);
router.post('/register', authStrictLimiter, registerValidation, register);
router.post('/register-cliente', authStrictLimiter, registerCliente);
router.post('/refresh', refreshToken);
router.get('/validate', validateToken);
router.post('/forgot-password', authStrictLimiter, forgotPassword);
router.post('/reset-password', authStrictLimiter, resetPassword);
router.post('/change-password', authenticateToken, changePassword);

// Acceso de Clientes: DNI + PIN, recuperación de PIN por correo
router.post('/cliente/estado', authStrictLimiter, clienteAccesoController.estado);
router.post('/cliente/login', authStrictLimiter, clienteAccesoController.login);
router.post('/cliente/registro', authStrictLimiter, clienteAccesoController.registro);
router.post('/cliente/activar', authStrictLimiter, clienteAccesoController.activar);
router.post('/cliente/recuperar-pin', authStrictLimiter, clienteAccesoController.recuperarPin);
router.post('/cliente/restablecer-pin', authStrictLimiter, clienteAccesoController.restablecerPin);

// Biometría WebAuthn (huella / Face ID) para clientes
router.get('/cliente/webauthn/estado', authenticateToken, clienteWebAuthnController.estado);
router.post('/cliente/webauthn/registro/opciones', authenticateToken, clienteWebAuthnController.registroOpciones);
router.post('/cliente/webauthn/registro/verificar', authenticateToken, clienteWebAuthnController.registroVerificar);
router.delete('/cliente/webauthn/:id', authenticateToken, clienteWebAuthnController.eliminar);
router.post('/cliente/webauthn/login/opciones', authStrictLimiter, clienteWebAuthnController.loginOpciones);
router.post('/cliente/webauthn/login/verificar', authStrictLimiter, clienteWebAuthnController.loginVerificar);

// Ruta exclusiva para login de Choferes solo con número de DNI (sin clave)
router.post('/chofer/login', authStrictLimiter, loginChofer);

// Verificación de identidad oficial con ARCA (ex-AFIP) / ANSES por DNI
router.get('/verificar-dni/:dni', authStrictLimiter, verificarDni);

export default router;
