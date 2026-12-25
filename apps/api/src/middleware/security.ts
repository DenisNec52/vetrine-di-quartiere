import type { NextFunction, Request, Response } from 'express';
import rateLimit, { type Options } from 'express-rate-limit';
import { env } from '../env.js';
import { jail } from './jail.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function requestOrigin(req: Request): string | null {
  const origin = req.get('origin');
  if (origin) return origin;
  const referer = req.get('referer');
  if (!referer) return null;
  try { return new URL(referer).origin; } catch { return null; }
}

/**
 * Difesa CSRF in profondità (oltre a sameSite=lax): ogni richiesta che modifica dati
 * deve arrivare da un'origine consentita. Origin assente => rifiutata.
 */
export function originCheck(req: Request, res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = requestOrigin(req);
  if (!origin || !env.ALLOWED_ORIGINS.includes(origin)) {
    jail.strike(req, 2);
    return res.status(403).json({ error: 'Forbidden origin' });
  }
  next();
}

// Chi supera un limite prende anche punti nella "prigione" (middleware/jail.ts): insistere porta al blocco.
const handler: Options['handler'] = (req, res, _next, options) => {
  jail.strike(req, 2);
  res.status(options.statusCode).json(options.message);
};

/**
 * Niente body compressi (gzip, deflate, br...): un body di pochi KB può espandersi in GB (zip bomb).
 * Nessun nostro client li invia, quindi si rifiutano prima di leggere un solo byte.
 */
export function rejectCompressedBody(req: Request, res: Response, next: NextFunction) {
  const encoding = req.get('content-encoding');
  if (encoding && encoding.trim().toLowerCase() !== 'identity') {
    return res.status(415).json({ error: 'Content-Encoding non supportato' });
  }
  next();
}

// Per IP, contando solo i tentativi falliti (il blocco per account è in routes/auth.ts).
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.LOGIN_RATE_LIMIT_MAX,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler,
  message: { error: 'Too many login attempts' },
});

export const publicLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.PUBLIC_RATE_LIMIT_MAX,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler,
  message: { error: 'Too many requests' },
});

export const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler,
  message: { error: 'Too many requests' },
});

export const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler,
  message: { error: 'Too many requests' },
});

// Ordini dalla vetrina: pochi per IP, contando solo quelli accettati o rifiutati per dati (non i 409 di quota).
export const orderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.ORDER_RATE_LIMIT_MAX,
  requestWasSuccessful: (_req, res) => res.statusCode === 409,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler,
  message: { error: 'Troppi ordini in poco tempo: riprova più tardi o chiama il negozio' },
});

export const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler,
  message: { error: 'Too many uploads' },
});

// Chiavi che MongoDB interpreta come operatori ($gt, $where...) o percorsi annidati (a.b).
// "$" ovunque nella chiave: copre anche "slug[$ne]" lasciato piatto dal query parser di Express 5.
// "__proto__", "constructor", "prototype": prototype pollution.
const FORBIDDEN_KEY = /\$|\.|^(__proto__|constructor|prototype)$/;
function hasForbiddenKey(value: unknown, depth = 0): boolean {
  if (depth > 20) return true; // annidamento abnorme: rifiutato
  if (Array.isArray(value)) return value.some((v) => hasForbiddenKey(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.entries(value).some(([k, v]) => FORBIDDEN_KEY.test(k) || hasForbiddenKey(v, depth + 1));
  }
  return false;
}

/**
 * Anti NoSQL injection: rifiuta (400) body, query e parametri con chiavi "$..." o con punti.
 * In Express 5 req.query è in sola lettura, quindi si rifiuta invece di "ripulire" in silenzio.
 */
export function rejectMongoOperators(req: Request, res: Response, next: NextFunction) {
  if (hasForbiddenKey(req.body) || hasForbiddenKey(req.query) || hasForbiddenKey(req.params)) {
    jail.strike(req, 5);
    return res.status(400).json({ error: 'Invalid input' });
  }
  next();
}
