import crypto from 'crypto';
import { DeleteObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import sharp from 'sharp';

const cleanEnv = (val: string | undefined): string =>
  (val || '').trim().replace(/^["']+|["']+$/g, '').trim();

const getR2Config = () => {
  const accountId = cleanEnv(process.env.R2_ACCOUNT_ID);
  const accessKeyId = cleanEnv(process.env.R2_ACCESS_KEY_ID);
  const secretAccessKey = cleanEnv(process.env.R2_SECRET_ACCESS_KEY);
  const bucketName = cleanEnv(process.env.R2_BUCKET_NAME);
  const publicUrl = cleanEnv(process.env.R2_PUBLIC_URL).replace(/\/+$/, '');

  return { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl };
};

export const isR2Configured = (): boolean => {
  const { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl } = getR2Config();
  return Boolean(accountId && accessKeyId && secretAccessKey && bucketName && publicUrl);
};

let cachedClient: S3Client | null = null;
let cachedKey = '';
let warnedMissingConfig = false;

const getS3Client = (): S3Client => {
  const { accountId, accessKeyId, secretAccessKey } = getR2Config();
  const cacheKey = `${accountId}:${accessKeyId}`;
  if (!cachedClient || cachedKey !== cacheKey) {
    cachedClient = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    });
    cachedKey = cacheKey;
  }
  return cachedClient;
};

const extractR2KeyFromUrl = (url: string | null | undefined): string | null => {
  if (!url) return null;
  const { publicUrl } = getR2Config();
  if (!publicUrl || !url.startsWith(`${publicUrl}/`)) return null;
  return url.slice(publicUrl.length + 1).split('?')[0] || null;
};

export const eliminarObjetoR2 = async (url: string | null | undefined): Promise<void> => {
  const key = extractR2KeyFromUrl(url);
  if (!key || !isR2Configured()) return;

  try {
    const { bucketName } = getR2Config();
    await getS3Client().send(
      new DeleteObjectCommand({
        Bucket: bucketName,
        Key: key,
      })
    );
  } catch (err) {
    console.warn('[R2] No se pudo eliminar el objeto anterior:', key, err);
  }
};

export interface ProcesarFotoPerfilOptions {
  folder: 'clientes' | 'choferes';
  entityId: string;
  previousUrl?: string | null;
}

/**
 * Convierte una imagen base64 (data:image/...) a WebP 256x256, la sube a Cloudflare R2
 * y devuelve la URL pública. Si R2 no está configurado, mantiene el valor original como fallback.
 */
export const procesarFotoPerfil = async (
  input: string | null | undefined,
  options: ProcesarFotoPerfilOptions
): Promise<string | null> => {
  const { folder, entityId, previousUrl } = options;

  if (input === null || input === undefined || String(input).trim() === '') {
    await eliminarObjetoR2(previousUrl);
    return null;
  }

  const trimmed = String(input).trim();

  // Si ya es una URL HTTP(S), no hay nada que subir
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  // Solo procesamos data URLs base64 de imagen
  if (!trimmed.startsWith('data:image/')) {
    return trimmed;
  }

  if (!isR2Configured()) {
    if (!warnedMissingConfig) {
      warnedMissingConfig = true;
      console.warn('[R2] Variables R2_* incompletas en .env; se mantiene base64 en PostgreSQL como fallback.');
    }
    return trimmed;
  }

  const match = trimmed.match(/^data:image\/[a-zA-Z0-9+.-]+;base64,(.+)$/s);
  if (!match) {
    throw new Error('Formato de imagen base64 inválido');
  }

  const rawBuffer = Buffer.from(match[1], 'base64');
  if (rawBuffer.length === 0) {
    throw new Error('La imagen enviada está vacía');
  }

  const webpBuffer = await sharp(rawBuffer)
    .rotate()
    .resize(256, 256, { fit: 'cover', position: 'centre' })
    .webp({ quality: 80 })
    .toBuffer();

  const { bucketName, publicUrl } = getR2Config();
  const suffix = crypto.randomBytes(6).toString('hex');
  const key = `avatars/${folder}/${entityId}-${suffix}.webp`;

  await getS3Client().send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      Body: webpBuffer,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  // Borrar foto anterior en R2 si existía (best-effort)
  if (previousUrl && previousUrl !== `${publicUrl}/${key}`) {
    await eliminarObjetoR2(previousUrl);
  }

  return `${publicUrl}/${key}`;
};

export interface ProcesarVoucherArtOptions {
  viajeId: string;
  previousUrl?: string | null;
}

/**
 * Procesa una foto de voucher ART manteniendo su relación de aspecto (máx. 1600px)
 * en WebP calidad 85 para conservar legibilidad de firma/texto, y la sube a R2.
 */
export const procesarVoucherArt = async (
  input: string | null | undefined,
  options: ProcesarVoucherArtOptions
): Promise<{ url: string | null; isWebp: boolean }> => {
  const { viajeId, previousUrl } = options;

  if (input === null || input === undefined || String(input).trim() === '') {
    await eliminarObjetoR2(previousUrl);
    return { url: null, isWebp: false };
  }

  const trimmed = String(input).trim();

  if (/^https?:\/\//i.test(trimmed)) {
    return { url: trimmed, isWebp: trimmed.toLowerCase().endsWith('.webp') };
  }

  if (!trimmed.startsWith('data:image/')) {
    throw new Error('Formato de imagen inválido');
  }

  if (!isR2Configured()) {
    if (!warnedMissingConfig) {
      warnedMissingConfig = true;
      console.warn('[R2] Variables R2_* incompletas en .env; se mantiene base64 en PostgreSQL como fallback.');
    }
    return { url: trimmed, isWebp: trimmed.startsWith('data:image/webp') };
  }

  const match = trimmed.match(/^data:image\/[a-zA-Z0-9+.-]+;base64,(.+)$/s);
  if (!match) {
    throw new Error('Formato de imagen base64 inválido');
  }

  const rawBuffer = Buffer.from(match[1], 'base64');
  if (rawBuffer.length === 0) {
    throw new Error('La imagen enviada está vacía');
  }

  const webpBuffer = await sharp(rawBuffer)
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer();

  const { bucketName, publicUrl } = getR2Config();
  const suffix = crypto.randomBytes(8).toString('hex');
  const key = `vouchers-art/${viajeId}-${suffix}.webp`;

  await getS3Client().send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      Body: webpBuffer,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  if (previousUrl && previousUrl !== `${publicUrl}/${key}`) {
    await eliminarObjetoR2(previousUrl);
  }

  return { url: `${publicUrl}/${key}`, isWebp: true };
};

export interface R2FolderStats {
  objetos: number;
  bytes: number;
}

export interface R2BucketStats {
  configurado: boolean;
  bucketName: string;
  publicUrl: string;
  limiteGratisBytes: number;
  totalObjetos: number;
  totalBytes: number;
  libreBytes: number;
  porcentajeUsado: number;
  error?: string;
  porCarpeta: {
    clientes: R2FolderStats;
    choferes: R2FolderStats;
    vouchersArt: R2FolderStats;
    otros: R2FolderStats;
  };
}

const R2_FREE_TIER_BYTES = 10 * 1000 * 1000 * 1000; // 10 GB (10^10 bytes según plan gratuito de Cloudflare R2)

export const obtenerEstadisticasR2 = async (): Promise<R2BucketStats> => {
  const { bucketName, publicUrl } = getR2Config();
  const base: R2BucketStats = {
    configurado: isR2Configured(),
    bucketName: bucketName || '',
    publicUrl: publicUrl || '',
    limiteGratisBytes: R2_FREE_TIER_BYTES,
    totalObjetos: 0,
    totalBytes: 0,
    libreBytes: R2_FREE_TIER_BYTES,
    porcentajeUsado: 0,
    porCarpeta: {
      clientes: { objetos: 0, bytes: 0 },
      choferes: { objetos: 0, bytes: 0 },
      vouchersArt: { objetos: 0, bytes: 0 },
      otros: { objetos: 0, bytes: 0 },
    },
  };

  if (!base.configurado) {
    return base;
  }

  try {
    const client = getS3Client();
    let continuationToken: string | undefined;

    do {
      const res = await client.send(
        new ListObjectsV2Command({
          Bucket: bucketName,
          ContinuationToken: continuationToken,
        })
      );

      for (const obj of res.Contents || []) {
        const size = obj.Size || 0;
        const key = obj.Key || '';
        base.totalObjetos++;
        base.totalBytes += size;

        if (key.startsWith('avatars/clientes/')) {
          base.porCarpeta.clientes.objetos++;
          base.porCarpeta.clientes.bytes += size;
        } else if (key.startsWith('avatars/choferes/')) {
          base.porCarpeta.choferes.objetos++;
          base.porCarpeta.choferes.bytes += size;
        } else if (key.startsWith('vouchers-art/')) {
          base.porCarpeta.vouchersArt.objetos++;
          base.porCarpeta.vouchersArt.bytes += size;
        } else {
          base.porCarpeta.otros.objetos++;
          base.porCarpeta.otros.bytes += size;
        }
      }

      continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (continuationToken);

    base.libreBytes = Math.max(0, R2_FREE_TIER_BYTES - base.totalBytes);
    base.porcentajeUsado = Number(((base.totalBytes / R2_FREE_TIER_BYTES) * 100).toFixed(4));
  } catch (err: any) {
    console.error('[R2] Error listando objetos en obtenerEstadisticasR2:', err);
    base.error = err?.message || 'Error al consultar el bucket de Cloudflare R2';
  }

  return base;
};
