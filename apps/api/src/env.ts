import { z } from 'zod';
import { withCloudinaryUrl } from './lib/cloudinary-url.js';

// Variabile vuota ("CHIAVE=") = non impostata.
const optionalSecret = z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional());

// Validazione fail-fast delle variabili d'ambiente (come validateEnv di wh-pro).
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI deve iniziare con mongodb:// o mongodb+srv://'),
  // Il nome del DB è esplicito: prevale su quello eventualmente presente nella stringa di connessione.
  MONGODB_DB_NAME: z.string().regex(/^[A-Za-z0-9_-]{1,63}$/).default('vetrine'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET deve avere almeno 32 caratteri')
    .refine((s) => !s.startsWith('CHANGE_ME'), 'JWT_SECRET non è stato rigenerato'),
  ALLOWED_ORIGINS: z.string().min(1).transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  PUBLIC_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  // Ordini online inviati dalla vetrina, per IP ogni 15 minuti (anti-spam).
  ORDER_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  // Punti "da attacco" per IP in un'ora prima del blocco di un'ora (middleware/jail.ts).
  JAIL_MAX_STRIKES: z.coerce.number().int().positive().default(30),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  CLOUDINARY_CLOUD_NAME: optionalSecret,
  CLOUDINARY_API_KEY: optionalSecret,
  CLOUDINARY_API_SECRET: optionalSecret,
}).superRefine((e, ctx) => {
  if (e.NODE_ENV !== 'production') return;
  for (const k of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const) {
    if (!e[k]) ctx.addIssue({ code: 'custom', path: [k], message: 'obbligatoria in produzione (oppure imposta CLOUDINARY_URL)' });
  }
  if (e.ALLOWED_ORIGINS.some((o) => !o.startsWith('https://'))) {
    ctx.addIssue({ code: 'custom', path: ['ALLOWED_ORIGINS'], message: 'in produzione solo origini https://' });
  }
});

// CLOUDINARY_URL (stringa unica) in alternativa alle tre variabili CLOUDINARY_* separate.
const { env: rawEnv, urlInvalid } = withCloudinaryUrl(process.env);
const parsed = schema.safeParse(rawEnv);
if (urlInvalid || !parsed.success) {
  // Solo il nome della variabile e il motivo: mai il valore (potrebbe contenere segreti).
  console.error('Variabili d\'ambiente non valide:');
  if (urlInvalid) console.error(' - CLOUDINARY_URL: formato non valido (atteso cloudinary://API_KEY:API_SECRET@CLOUD_NAME)');
  for (const issue of parsed.error?.issues ?? []) console.error(` - ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const cloudinaryConfigured = Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);
