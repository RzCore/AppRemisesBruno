import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest, JwtPayload } from '../types';

// Caché en memoria de usuarios autenticados (TTL 20s) para evitar 5 JOINs a PostgreSQL en cada request
const AUTH_CACHE_TTL_MS = 20_000;
const AUTH_CACHE_MAX_ENTRIES = 2000;
const authUserCache = new Map<string, { user: NonNullable<AuthenticatedRequest['user']>; expiresAt: number }>();

export const invalidateAuthUserCache = (userId?: string) => {
  if (!userId) {
    authUserCache.clear();
  } else {
    authUserCache.delete(userId);
  }
};

export const authenticateToken = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ success: false, error: 'Token de acceso requerido' });
  }

  // Soporte para sesión de Demo Fallback ÚNICAMENTE en entorno de desarrollo local (Bloqueado en producción por seguridad)
  if (token === 'demo-access-token' && process.env.NODE_ENV !== 'production') {
    const testUser = await prisma.user.findFirst({
      where: { rol: 'DUENIO' },
      include: { duenio: true }
    });

    if (testUser) {
      req.user = {
        id: testUser.id,
        email: testUser.email,
        rol: 'DUENIO',
        duenio: testUser.duenio ? {
          id: testUser.duenio.id,
          nombre: testUser.duenio.nombre,
          telefono: testUser.duenio.telefono,
          dni: testUser.duenio.dni,
          userId: testUser.duenio.userId
        } : undefined
      };
      return next();
    }
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as JwtPayload;

    const now = Date.now();
    const cached = authUserCache.get(decoded.id);
    if (cached && cached.expiresAt > now) {
      req.user = cached.user;
      return next();
    }

    // Buscar el usuario completo con sus relaciones
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      include: {
        duenio: true,
        coordinador: true,
        // Sin las fotos base64 (~190 KB): se recarga cada 20 s por usuario y nadie las lee de req.user
        cliente: { omit: { fotoUrl: true } },
        chofer: { omit: { fotoUrl: true } }
      }
    });

    if (!user || !user.activo) {
      authUserCache.delete(decoded.id);
      return res.status(401).json({ success: false, error: 'Usuario no encontrado o inactivo' });
    }

    const mappedUser: NonNullable<AuthenticatedRequest['user']> = {
      id: user.id,
      email: user.email,
      rol: user.rol as 'ADMIN' | 'DUENIO' | 'COORDINADOR' | 'CLIENTE' | 'CHOFER',
      duenio: user.duenio ? {
        id: user.duenio.id,
        nombre: user.duenio.nombre,
        telefono: user.duenio.telefono,
        dni: user.duenio.dni,
        userId: user.duenio.userId
      } : undefined,
      coordinador: user.coordinador ? {
        id: user.coordinador.id,
        nombre: user.coordinador.nombre,
        email: user.coordinador.email,
        activo: user.coordinador.activo,
        remiseriaId: user.coordinador.remiseriaId,
        userId: user.coordinador.userId || ''
      } : undefined,
      cliente: user.cliente ? {
        id: user.cliente.id,
        nombre: user.cliente.nombre,
        apellido: user.cliente.apellido,
        dni: user.cliente.dni,
        telefono: user.cliente.telefono,
        email: user.cliente.email,
        direccion: user.cliente.direccion,
        fechaNacimiento: user.cliente.fechaNacimiento,
        genero: user.cliente.genero || undefined,
        direccionesFrecuentes: user.cliente.direccionesFrecuentes,
        activo: user.cliente.activo,
        userId: user.cliente.userId
      } : undefined,
      chofer: user.chofer ? {
        id: user.chofer.id,
        numeroChofer: user.chofer.numeroChofer,
        nombre: user.chofer.nombre,
        apellido: user.chofer.apellido,
        remiseriaId: user.chofer.remiseriaId,
        vehiculoId: user.chofer.vehiculoId,
        estado: user.chofer.estado,
        motivoRechazo: user.chofer.motivoRechazo
      } : undefined
    };

    if (authUserCache.size >= AUTH_CACHE_MAX_ENTRIES) {
      const oldestKey = authUserCache.keys().next().value;
      if (oldestKey) authUserCache.delete(oldestKey);
    }
    authUserCache.set(decoded.id, { user: mappedUser, expiresAt: now + AUTH_CACHE_TTL_MS });

    req.user = mappedUser;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, error: 'Token inválido o expirado' });
  }
};

export const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  if (!req.user) {
    return res.status(401).json({ success: false, error: 'Autenticación requerida' });
  }

  if (req.user.rol !== 'ADMIN') {
    return res.status(403).json({ success: false, error: 'Acceso denegado. Se requiere rol de administrador' });
  }

  next();
};

export const requireDuenio = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  if (!req.user) {
    return res.status(401).json({ success: false, error: 'Autenticación requerida' });
  }

  if (req.user.rol !== 'DUENIO') {
    return res.status(403).json({ success: false, error: 'Acceso denegado. Se requiere rol de dueño' });
  }

  next();
};

export const requireCoordinador = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  if (!req.user) {
    return res.status(401).json({ success: false, error: 'Autenticación requerida' });
  }

  if (req.user.rol !== 'COORDINADOR') {
    return res.status(403).json({ success: false, error: 'Acceso denegado. Se requiere rol de coordinador' });
  }

  next();
};

export const requireRoles = (...roles: Array<'ADMIN' | 'DUENIO' | 'COORDINADOR' | 'CLIENTE' | 'CHOFER'>) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ success: false, error: 'Autenticación requerida' });
    }

    if (!roles.includes(req.user.rol)) {
      return res.status(403).json({
        success: false,
        error: 'Acceso denegado. No tenés permisos para esta operación.'
      });
    }

    next();
  };
};
