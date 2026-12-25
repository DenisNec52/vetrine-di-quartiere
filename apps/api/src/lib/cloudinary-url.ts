// CLOUDINARY_URL è la stringa unica fornita da Cloudinary: cloudinary://API_KEY:API_SECRET@CLOUD_NAME
// In alternativa alle tre variabili separate (che, se presenti, hanno la precedenza).
const PATTERN = /^cloudinary:\/\/([^:@\s]+):([^@\s]+)@([A-Za-z0-9_-]+)\/?$/;

export type CloudinaryParts = { CLOUDINARY_API_KEY: string; CLOUDINARY_API_SECRET: string; CLOUDINARY_CLOUD_NAME: string };

/** Scompone la stringa; null se il formato non è valido. Non registra né restituisce mai la stringa originale. */
export function parseCloudinaryUrl(url: string): CloudinaryParts | null {
  const m = PATTERN.exec(url.trim());
  if (!m) return null;
  return { CLOUDINARY_API_KEY: decodeURIComponent(m[1]), CLOUDINARY_API_SECRET: decodeURIComponent(m[2]), CLOUDINARY_CLOUD_NAME: m[3] };
}

/**
 * Restituisce una copia delle variabili d'ambiente in cui, se c'è CLOUDINARY_URL valida, le tre
 * variabili separate mancanti vengono ricavate dalla stringa. Le variabili separate già impostate vincono.
 */
export function withCloudinaryUrl(env: NodeJS.ProcessEnv): { env: NodeJS.ProcessEnv; urlInvalid: boolean } {
  const url = env.CLOUDINARY_URL;
  if (!url) return { env, urlInvalid: false };
  const parts = parseCloudinaryUrl(url);
  if (!parts) return { env, urlInvalid: true };
  const merged = { ...env };
  for (const [k, v] of Object.entries(parts)) if (!merged[k]) merged[k] = v;
  return { env: merged, urlInvalid: false };
}
