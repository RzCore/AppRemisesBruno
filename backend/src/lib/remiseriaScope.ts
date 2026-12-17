import { AuthenticatedRequest } from '../types';
import { prisma } from './prisma';
import { getCoordinadorByUserId, getRemiseriaCached } from './coordinadorLookupCache';
import { getDuenioRemiseriasInfo } from './duenioLookupCache';

export async function resolveRemiseriaScope(req: AuthenticatedRequest): Promise<{
  remiseriaId: string;
  remiseria: any;
  userEmail: string;
} | null> {
  const userId = req.user?.id;
  const rol = req.user?.rol;
  if (!userId) return null;

  const requestedId =
    (req.body?.remiseriaId && String(req.body.remiseriaId).trim()) ||
    (req.query?.remiseriaId && String(req.query.remiseriaId).trim()) ||
    null;

  const coord = await getCoordinadorByUserId(userId);
  const coordRemiseria = coord ? await getRemiseriaCached(coord.remiseriaId) : null;
  if (coord && coordRemiseria) {
    return {
      remiseriaId: coord.remiseriaId,
      remiseria: coordRemiseria,
      userEmail: coord.email || req.user?.email || 'coordinador@remisesbruno.com',
    };
  }

  if (rol === 'DUENIO') {
    const duenioInfo = await getDuenioRemiseriasInfo(userId);
    const ids = duenioInfo?.remiseriaIds || [];
    const targetId = requestedId && ids.includes(requestedId) ? requestedId : ids[0] || null;
    if (targetId) {
      const rem = await prisma.remiseria.findUnique({ where: { id: targetId } });
      if (rem) {
        return {
          remiseriaId: rem.id,
          remiseria: rem,
          userEmail: req.user?.email || 'duenio@remisesbruno.com',
        };
      }
    }
  }

  if (rol === 'ADMIN') {
    const rem = requestedId
      ? await prisma.remiseria.findUnique({ where: { id: targetIdOrRequested(requestedId) } })
      : (await prisma.remiseria.findFirst({ where: { estado: true } })) ||
        (await prisma.remiseria.findFirst());
    if (rem) {
      return {
        remiseriaId: rem.id,
        remiseria: rem,
        userEmail: req.user?.email || 'admin@remisesbruno.com',
      };
    }
  }

  return null;
}

function targetIdOrRequested(requestedId: string): string {
  return requestedId;
}
