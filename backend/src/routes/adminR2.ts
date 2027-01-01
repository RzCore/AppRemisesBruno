import { Router, Response } from 'express';
import { authenticateToken, requireAdmin } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { obtenerEstadisticasR2 } from '../services/r2Storage';
import { AuthenticatedRequest } from '../types';

const router = Router();

// Solo el administrador del sistema (RzCore)
router.get('/stats', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const [
      r2,
      clientesTotal,
      clientesR2,
      clientesBase64,
      choferesTotal,
      choferesR2,
      choferesBase64,
      vouchersTotal,
      vouchersR2,
      vouchersBase64,
    ] = await Promise.all([
      obtenerEstadisticasR2(),
      prisma.cliente.count(),
      prisma.cliente.count({ where: { fotoUrl: { startsWith: 'http' } } }),
      prisma.cliente.count({ where: { fotoUrl: { startsWith: 'data:image/' } } }),
      prisma.chofer.count(),
      prisma.chofer.count({ where: { fotoUrl: { startsWith: 'http' } } }),
      prisma.chofer.count({ where: { fotoUrl: { startsWith: 'data:image/' } } }),
      prisma.viaje.count({ where: { voucherArtUrl: { not: null } } }),
      prisma.viaje.count({ where: { voucherArtUrl: { startsWith: 'http' } } }),
      prisma.viaje.count({ where: { voucherArtUrl: { startsWith: 'data:image/' } } }),
    ]);

    return res.json({
      success: true,
      data: {
        r2,
        cuentas: {
          clientes: {
            total: clientesTotal,
            conFotoR2: clientesR2,
            conFotoBase64: clientesBase64,
            conFotoTotal: clientesR2 + clientesBase64,
            sinFoto: Math.max(0, clientesTotal - clientesR2 - clientesBase64),
          },
          choferes: {
            total: choferesTotal,
            conFotoR2: choferesR2,
            conFotoBase64: choferesBase64,
            conFotoTotal: choferesR2 + choferesBase64,
            sinFoto: Math.max(0, choferesTotal - choferesR2 - choferesBase64),
          },
          vouchersArt: {
            total: vouchersTotal,
            enR2: vouchersR2,
            enBase64: vouchersBase64,
          },
        },
        generadoEn: new Date().toISOString(),
      },
    });
  } catch (error: any) {
    console.error('Error al obtener estadísticas de R2:', error);
    return res.status(500).json({
      success: false,
      error: error?.message || 'No se pudieron obtener las estadísticas de R2',
    });
  }
});

export default router;
