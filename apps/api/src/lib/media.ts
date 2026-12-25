import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary';
import { cloudinaryConfigured, env } from '../env.js';
import { HttpError } from './http.js';

if (cloudinaryConfigured) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // sotto il limite del proxy Vercel (4,5 MB)
export const ALLOWED_FORMATS = ['jpg', 'png', 'webp'] as const;
export type Format = (typeof ALLOWED_FORMATS)[number];

/**
 * Il tipo si decide dai primi byte del file (magic bytes), non dal nome né dal Content-Type
 * dichiarati dal client: un .jpg che in realtà è HTML o SVG viene rifiutato.
 */
export function sniffImageFormat(buf: Buffer): Format | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

// Bombe di decompressione: un PNG di pochi KB può dichiarare 50.000 x 50.000 pixel (gigabyte in memoria
// quando lo si apre). Si leggono le dimensioni dall'intestazione e si rifiutano quelle esagerate.
export const MAX_IMAGE_SIDE = 12_000;
export const MAX_IMAGE_PIXELS = 40_000_000;

/** Larghezza e altezza dichiarate nell'intestazione del file; null se non si riescono a leggere. */
export function imageDimensions(buf: Buffer, format: Format): { width: number; height: number } | null {
  try {
    if (format === 'png') {
      if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (format === 'webp') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X') return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
      if (chunk === 'VP8L' && buf[20] === 0x2f) {
        const bits = buf.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
      if (chunk === 'VP8 ' && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
        return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      }
      return null;
    }
    // JPEG: si scorrono i segmenti fino al primo SOF (C0-CF, esclusi C4, C8, CC), che contiene le dimensioni.
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      if (marker === 0xff) { i += 1; continue; } // byte di riempimento
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
      i += 2 + buf.readUInt16BE(i + 2);
    }
    return null;
  } catch {
    return null;
  }
}

/** Vero se le dimensioni sono leggibili e ragionevoli. */
export function imageSizeAcceptable(buf: Buffer, format: Format): boolean {
  const d = imageDimensions(buf, format);
  return !!d && d.width > 0 && d.height > 0 && d.width <= MAX_IMAGE_SIDE && d.height <= MAX_IMAGE_SIDE
    && d.width * d.height <= MAX_IMAGE_PIXELS;
}

export type UploadedImage = { url: string; publicId: string };

/** URL di consegna ottimizzato: formato e qualità automatici, lato lungo massimo 1600px. */
export function deliveryUrl(publicId: string) {
  return cloudinary.url(publicId, {
    secure: true,
    transformation: [{ fetch_format: 'auto', quality: 'auto', crop: 'limit', width: 1600, height: 1600 }],
  });
}

/**
 * Upload firmato dal server (le credenziali non lasciano mai l'API). Ogni negozio ha la propria
 * cartella: vetrine/<storeId>/<kind>. Cloudinary ricontrolla i formati ammessi.
 */
export async function uploadImage(buf: Buffer, storeId: string, kind: 'cover' | 'products' | 'guides'): Promise<UploadedImage> {
  if (!cloudinaryConfigured) throw new HttpError(503, 'Upload non configurato');
  const result = await new Promise<UploadApiResponse>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      folder: `vetrine/${storeId}/${kind}`,
      resource_type: 'image',
      allowed_formats: [...ALLOWED_FORMATS],
      unique_filename: true,
      overwrite: false,
    }, (err, res) => (err || !res ? reject(err ?? new Error('Upload fallito')) : resolve(res)));
    stream.end(buf);
  });
  return { url: deliveryUrl(result.public_id), publicId: result.public_id };
}

/** Elimina un'immagine, ma solo se appartiene alla cartella del negozio indicato. */
export async function deleteImage(publicId: string | null | undefined, storeId: string) {
  if (!publicId || !cloudinaryConfigured || !publicId.startsWith(`vetrine/${storeId}/`)) return;
  await cloudinary.uploader.destroy(publicId, { resource_type: 'image', invalidate: true }).catch((err: unknown) => {
    // Un'immagine orfana su Cloudinary non deve far fallire la richiesta: si registra e si prosegue.
    console.warn('[media] eliminazione non riuscita', publicId, (err as Error)?.message);
  });
}
