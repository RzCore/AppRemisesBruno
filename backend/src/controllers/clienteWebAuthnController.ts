import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type WebAuthnCredential,
} from '@simplewebauthn/server';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../types';

const RP_NAME = 'Remises Bruno';
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TOKEN_TTL = '24h';
const REFRESH_TOKEN_TTL = '90d';

const regChallenges = new Map<string, { challenge: string; expiresAt: number }>();
const authChallenges = new Map<string, { challenge: string; expiresAt: number }>();

const limpiarDni = (v: unknown) => String(v ?? '').replace(/\D/g, '');

function resolverOrigenYRpId(req: Request): { origin: string; rpID: string } {
  const headerOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  let refererOrigin = '';
  if (!headerOrigin && typeof req.headers.referer === 'string') {
    try {
      refererOrigin = new URL(req.headers.referer).origin;
    } catch {
      refererOrigin = '';
    }
  }
  const fallbackOrigin = process.env.WEBAUTHN_ORIGIN || process.env.FRONTEND_URL || 'http://localhost:3000';
  const origin = headerOrigin || refererOrigin || fallbackOrigin;

  let rpID = process.env.WEBAUTHN_RP_ID || '';
  if (!rpID) {
    try {
      rpID = new URL(origin).hostname;
    } catch {
      rpID = 'localhost';
    }
  }
  return { origin, rpID };
}

function parsearTransports(raw?: string | null): WebAuthnCredential['transports'] {
  if (!raw) return undefined;
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : undefined;
  } catch {
    return undefined;
  }
}

export const clienteWebAuthnController = {
  /** GET /api/auth/cliente/webauthn/estado */
  async estado(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ success: false, error: 'No autenticado' });

      const credenciales = await prisma.webAuthnCredencial.findMany({
        where: { userId },
        select: { id: true, nombreDispositivo: true, createdAt: true, lastUsedAt: true },
        orderBy: { createdAt: 'desc' },
      });

      return res.json({
        success: true,
        data: { cantidad: credenciales.length, credenciales },
      });
    } catch (error) {
      console.error('Error consultando estado WebAuthn:', error);
      return res.status(500).json({ success: false, error: 'Error al consultar biometría' });
    }
  },

  /** POST /api/auth/cliente/webauthn/registro/opciones */
  async registroOpciones(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ success: false, error: 'No autenticado' });

      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { cliente: true, webAuthnCredenciales: true },
      });
      if (!user || !user.cliente) {
        return res.status(404).json({ success: false, error: 'Cliente no encontrado' });
      }

      const { rpID } = resolverOrigenYRpId(req);
      const options = await generateRegistrationOptions({
        rpName: RP_NAME,
        rpID,
        userName: user.cliente.dni,
        userDisplayName: `${user.cliente.nombre} ${user.cliente.apellido}`.trim(),
        attestationType: 'none',
        excludeCredentials: user.webAuthnCredenciales.map((c) => ({
          id: c.credentialId,
          transports: parsearTransports(c.transports),
        })),
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'preferred',
          residentKey: 'discouraged',
        },
      });

      regChallenges.set(userId, { challenge: options.challenge, expiresAt: Date.now() + CHALLENGE_TTL_MS });
      return res.json({ success: true, data: options });
    } catch (error) {
      console.error('Error generando opciones WebAuthn:', error);
      return res.status(500).json({ success: false, error: 'No se pudo iniciar la configuración de huella' });
    }
  },

  /** POST /api/auth/cliente/webauthn/registro/verificar */
  async registroVerificar(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ success: false, error: 'No autenticado' });

      const guardado = regChallenges.get(userId);
      if (!guardado || guardado.expiresAt < Date.now()) {
        regChallenges.delete(userId);
        return res.status(400).json({ success: false, error: 'La solicitud venció. Probá de nuevo.' });
      }

      const { origin, rpID } = resolverOrigenYRpId(req);
      const verification = await verifyRegistrationResponse({
        response: req.body?.response,
        expectedChallenge: guardado.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: false,
      });

      if (!verification.verified || !verification.registrationInfo) {
        return res.status(400).json({ success: false, error: 'No se pudo verificar tu huella' });
      }

      regChallenges.delete(userId);
      const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
      const nombreDispositivo =
        typeof req.body?.nombreDispositivo === 'string' && req.body.nombreDispositivo.trim()
          ? req.body.nombreDispositivo.trim().slice(0, 80)
          : 'Este dispositivo';

      await prisma.webAuthnCredencial.create({
        data: {
          credentialId: credential.id,
          publicKey: Buffer.from(credential.publicKey),
          counter: credential.counter,
          transports: credential.transports ? JSON.stringify(credential.transports) : null,
          deviceType: credentialDeviceType,
          backedUp: credentialBackedUp,
          nombreDispositivo,
          userId,
        },
      });

      return res.json({ success: true, message: 'Ingreso con huella activado' });
    } catch (error) {
      console.error('Error verificando registro WebAuthn:', error);
      return res.status(400).json({ success: false, error: 'No se pudo registrar la huella en este dispositivo' });
    }
  },

  /** DELETE /api/auth/cliente/webauthn/:id */
  async eliminar(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      const id = req.params.id;
      if (!userId) return res.status(401).json({ success: false, error: 'No autenticado' });

      const deleted = await prisma.webAuthnCredencial.deleteMany({
        where: { id, userId },
      });
      if (deleted.count === 0) {
        return res.status(404).json({ success: false, error: 'Dispositivo no encontrado' });
      }
      return res.json({ success: true, message: 'Huella desactivada en ese dispositivo' });
    } catch (error) {
      console.error('Error eliminando credencial WebAuthn:', error);
      return res.status(500).json({ success: false, error: 'Error al desactivar huella' });
    }
  },

  /** POST /api/auth/cliente/webauthn/login/opciones  { dni } */
  async loginOpciones(req: Request, res: Response) {
    try {
      const dni = limpiarDni(req.body?.dni);
      if (!/^\d{7,8}$/.test(dni)) {
        return res.status(400).json({ success: false, error: 'DNI inválido' });
      }

      const cliente = await prisma.cliente.findUnique({
        where: { dni },
        include: { user: { include: { webAuthnCredenciales: true } } },
      });

      if (!cliente || !cliente.user || !cliente.activo || !cliente.user.activo) {
        return res.status(404).json({ success: false, error: 'Cuenta no disponible' });
      }

      const credenciales = cliente.user.webAuthnCredenciales;
      if (!credenciales.length) {
        return res.status(404).json({
          success: false,
          code: 'SIN_HUELLA',
          error: 'Todavía no activaste el ingreso con huella. Ingresá con tu PIN.',
        });
      }

      const { rpID } = resolverOrigenYRpId(req);
      const options = await generateAuthenticationOptions({
        rpID,
        userVerification: 'preferred',
        allowCredentials: credenciales.map((c) => ({
          id: c.credentialId,
          transports: parsearTransports(c.transports),
        })),
      });

      authChallenges.set(dni, { challenge: options.challenge, expiresAt: Date.now() + CHALLENGE_TTL_MS });
      return res.json({ success: true, data: options });
    } catch (error) {
      console.error('Error generando opciones de login WebAuthn:', error);
      return res.status(500).json({ success: false, error: 'No se pudo iniciar el ingreso con huella' });
    }
  },

  /** POST /api/auth/cliente/webauthn/login/verificar  { dni, response } */
  async loginVerificar(req: Request, res: Response) {
    try {
      const dni = limpiarDni(req.body?.dni);
      const response = req.body?.response;
      if (!/^\d{7,8}$/.test(dni) || !response?.id) {
        return res.status(400).json({ success: false, error: 'Datos de verificación inválidos' });
      }

      const guardado = authChallenges.get(dni);
      if (!guardado || guardado.expiresAt < Date.now()) {
        authChallenges.delete(dni);
        return res.status(400).json({ success: false, error: 'La solicitud venció. Probá de nuevo.' });
      }

      const cliente = await prisma.cliente.findUnique({
        where: { dni },
        include: {
          user: { include: { webAuthnCredenciales: true } },
          remiseria: {
            select: {
              id: true,
              nombreFantasia: true,
              telefono: true,
              direccion: true,
              valorKm: true,
              bajadaBandera: true,
            },
          },
        },
      });

      if (!cliente || !cliente.user || !cliente.activo || !cliente.user.activo) {
        return res.status(403).json({ success: false, error: 'Cuenta no disponible' });
      }

      const cred = cliente.user.webAuthnCredenciales.find((c) => c.credentialId === response.id);
      if (!cred) {
        return res.status(401).json({
          success: false,
          error: 'Esta huella no corresponde a este dispositivo. Ingresá con tu PIN.',
        });
      }

      const { origin, rpID } = resolverOrigenYRpId(req);
      const verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: guardado.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: false,
        credential: {
          id: cred.credentialId,
          publicKey: new Uint8Array(cred.publicKey),
          counter: cred.counter,
          transports: parsearTransports(cred.transports),
        },
      });

      if (!verification.verified) {
        return res.status(401).json({ success: false, error: 'No pudimos verificar tu huella' });
      }

      authChallenges.delete(dni);
      await prisma.webAuthnCredencial.update({
        where: { id: cred.id },
        data: {
          counter: verification.authenticationInfo.newCounter,
          lastUsedAt: new Date(),
        },
      });

      const jwtSecret = process.env.JWT_SECRET;
      const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET;
      if (!jwtSecret || !jwtRefreshSecret) {
        return res.status(500).json({ success: false, error: 'Error de configuración del servidor' });
      }

      const user = cliente.user;
      const claims = { id: user.id, email: user.email, rol: user.rol };
      const accessToken = jwt.sign(claims, jwtSecret, { expiresIn: ACCESS_TOKEN_TTL });
      const refreshToken = jwt.sign(claims, jwtRefreshSecret, { expiresIn: REFRESH_TOKEN_TTL });

      const { user: _u, ...clienteSinUser } = cliente;
      const payload = {
        token: accessToken,
        accessToken,
        refreshToken,
        user: { id: user.id, email: user.email, rol: user.rol, cliente: clienteSinUser },
      };

      return res.json({ success: true, message: `¡Hola ${cliente.nombre}!`, data: payload, ...payload });
    } catch (error) {
      console.error('Error verificando login WebAuthn:', error);
      return res.status(401).json({ success: false, error: 'No pudimos verificar tu huella. Probá con tu PIN.' });
    }
  },
};
