import express from 'express';
import {
  registerCliente,
  getClienteProfile,
  updateClienteProfile,
  getClientePinEstado,
  updateClientePin,
  geocodeCliente,
  getRutaAsfaltada,
  getClienteViajes,
  getClienteReservas,
  solicitarViaje,
  calcularPrecio,
  crearReserva,
  actualizarReserva,
  cancelarViaje,
  actualizarPreferenciaSexoViaje,
  cancelarReserva,
  getUbicacionActual,
  buscarClientePorDni,
  getDisponibilidad,
  calificarViaje,
  descargarComprobantePdfViaje,
  agregarParadaEnCurso,
  enviarMensajeChat,
  enviarAlertaSOS,
  getViajeTracking,
  getChoferesBloqueados,
  bloquearChofer,
  desbloquearChofer,
  getCotizacionLargaDistancia,
  getMisCotizacionesLargaDistancia,
  getDeudasPendientesCliente,
  getDatosPagoViaje,
  verificarAutorizacionEmpresa
} from '../controllers/clienteController';
import { clienteAccesoController } from '../controllers/clienteAccesoController';
import { empresaAdminController } from '../controllers/empresaAdminController';
import {
  getDetalleSugerencia,
  getDireccionDesdeCoords,
  getDireccionesRecientes,
  getSugerenciasDireccion,
  reportarProblemaCliente,
} from '../controllers/clienteDireccionesController';
import { authenticateToken, requireRoles } from '../middleware/auth';

const router = express.Router();

// Rutas públicas
router.post('/register', registerCliente);
router.post('/viajes/calcular-precio', calcularPrecio);
router.get('/geocode', geocodeCliente);
router.get('/ruta', getRutaAsfaltada);
router.get('/disponibilidad', getDisponibilidad);
router.get('/tracking/:token', getViajeTracking);

// Rutas protegidas
router.get('/profile', authenticateToken, getClienteProfile);
router.put('/profile', authenticateToken, updateClienteProfile);
router.get('/pin', authenticateToken, getClientePinEstado);
router.put('/pin', authenticateToken, updateClientePin);
router.post('/cuenta/baja', authenticateToken, requireRoles('CLIENTE'), clienteAccesoController.darDeBaja);
router.get('/viajes', authenticateToken, getClienteViajes);
router.get('/reservas', authenticateToken, getClienteReservas);

// Funcionalidades avanzadas del cliente
router.post('/viajes/solicitar', authenticateToken, solicitarViaje);
router.post('/reservas', authenticateToken, crearReserva);
router.put('/reservas/:id', authenticateToken, actualizarReserva);
router.patch('/viajes/:id/cancelar', authenticateToken, cancelarViaje);
router.patch('/viajes/:id/preferencia-sexo', authenticateToken, actualizarPreferenciaSexoViaje);
router.post('/viajes/:id/calificar', authenticateToken, calificarViaje);
router.get('/viajes/:id/pago', authenticateToken, requireRoles('CLIENTE'), getDatosPagoViaje);
router.get('/viajes/:id/comprobante.pdf', descargarComprobantePdfViaje);
router.post('/viajes/:id/paradas', authenticateToken, agregarParadaEnCurso);
router.post('/viajes/:id/chat', authenticateToken, enviarMensajeChat);
router.post('/viajes/:id/sos', authenticateToken, enviarAlertaSOS);
router.patch('/reservas/:id/cancelar', authenticateToken, cancelarReserva);
router.get('/ubicacion-actual', authenticateToken, getUbicacionActual);
router.get('/direcciones-recientes', authenticateToken, requireRoles('CLIENTE'), getDireccionesRecientes);
router.get('/direccion-desde-coords', authenticateToken, requireRoles('CLIENTE'), getDireccionDesdeCoords);
router.get('/sugerencias', authenticateToken, requireRoles('CLIENTE'), getSugerenciasDireccion);
router.get('/sugerencias/detalle', authenticateToken, requireRoles('CLIENTE'), getDetalleSugerencia);
router.post('/reportar-problema', authenticateToken, requireRoles('CLIENTE'), reportarProblemaCliente);
router.get('/deudas-pendientes', authenticateToken, requireRoles('CLIENTE'), getDeudasPendientesCliente);

// Solo la central: los datos de un cliente por DNI (nombre, teléfono, correo, domicilio) no son públicos
router.get('/buscar-dni/:dni', authenticateToken, requireRoles('ADMIN', 'DUENIO', 'COORDINADOR'), buscarClientePorDni);

// R1: Bloqueo de choferes por parte del cliente
router.get('/choferes-bloqueados', authenticateToken, requireRoles('CLIENTE'), getChoferesBloqueados);
router.post('/choferes-bloqueados', authenticateToken, requireRoles('CLIENTE'), bloquearChofer);
router.delete('/choferes-bloqueados/:choferId', authenticateToken, requireRoles('CLIENTE'), desbloquearChofer);

// R5: Consultar cotización de larga distancia (>= 20 km)
router.get('/cotizaciones-larga-distancia', authenticateToken, requireRoles('CLIENTE'), getMisCotizacionesLargaDistancia);
router.get('/cotizaciones-larga-distancia/:id', authenticateToken, requireRoles('CLIENTE'), getCotizacionLargaDistancia);

// Administración de Empresas / Instituciones (solo admins asignados por el dueño)
router.post('/verificar-autorizacion-empresa', authenticateToken, requireRoles('CLIENTE'), verificarAutorizacionEmpresa);
router.get('/empresa-admin/mis-empresas', authenticateToken, requireRoles('CLIENTE'), empresaAdminController.getMisEmpresas);
router.post('/empresa-admin/:empresaId/autorizados', authenticateToken, requireRoles('CLIENTE'), empresaAdminController.agregarAutorizado);
router.delete('/empresa-admin/:empresaId/autorizados/:autorizadoId', authenticateToken, requireRoles('CLIENTE'), empresaAdminController.eliminarAutorizado);

export default router;