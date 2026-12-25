import type { NextFunction, Request, Response } from 'express';
import { env } from '../env.js';

// "Prigione" per indirizzo IP: ogni comportamento da attacco (password sbagliate, operatori MongoDB nel body,
// origine non consentita, troppe richieste) vale dei punti. Oltre la soglia, entro un'ora, l'IP viene
// bloccato su tutta l'API per un'ora. In memoria: Render gratuito ha una sola istanza; un riavvio azzera.

export interface JailOptions {
  maxStrikes: number;
  windowMs?: number;
  banMs?: number;
  /** Limite di IP ricordati: oltre, si dimenticano i più vecchi (niente memoria infinita con IP a rotazione). */
  maxEntries?: number;
}

interface Entry { strikes: number; windowEnds: number; bannedUntil: number }

export function createJail({ maxStrikes, windowMs = 60 * 60 * 1000, banMs = 60 * 60 * 1000, maxEntries = 50_000 }: JailOptions) {
  const entries = new Map<string, Entry>();
  const keyOf = (req: Request) => req.ip ?? req.socket.remoteAddress ?? 'unknown';

  function strike(req: Request, points = 1) {
    const key = keyOf(req);
    const now = Date.now();
    let e = entries.get(key);
    if (!e || (e.windowEnds <= now && e.bannedUntil <= now)) {
      e = { strikes: 0, windowEnds: now + windowMs, bannedUntil: 0 };
    }
    entries.delete(key); // reinserito in fondo: la Map resta in ordine di ultimo uso
    entries.set(key, e);
    e.strikes += points;
    if (e.strikes >= maxStrikes && e.bannedUntil <= now) {
      e.bannedUntil = now + banMs;
      console.warn(`[jail] IP bloccato per ${Math.round(banMs / 60000)} minuti dopo ${e.strikes} punti`);
    }
    while (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
  }

  function middleware(req: Request, res: Response, next: NextFunction) {
    const e = entries.get(keyOf(req));
    const now = Date.now();
    if (e && e.bannedUntil > now) {
      res.set('Retry-After', String(Math.ceil((e.bannedUntil - now) / 1000)));
      return res.status(403).json({ error: 'Accesso bloccato temporaneamente' });
    }
    next();
  }

  return { strike, middleware, reset: () => entries.clear() };
}

export const jail = createJail({ maxStrikes: env.JAIL_MAX_STRIKES });
