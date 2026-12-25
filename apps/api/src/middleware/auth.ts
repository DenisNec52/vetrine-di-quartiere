import type { NextFunction, Request, Response } from 'express';
import { User, isObjectId } from '../db/models.js';
import { ACCESS_COOKIE, accessCookieOptions, isSessionActive, verifyAccess, type Role } from '../lib/session.js';

export type { Role };

/**
 * Verifica l'access token (cookie httpOnly) e ricarica utente e sessione dal DB a ogni richiesta:
 * ruolo e storeId arrivano dal DB (mai dal token o dal client), quindi disattivazioni, cambi ruolo
 * e logout hanno effetto subito, senza aspettare la scadenza del token.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token: unknown = req.cookies?.[ACCESS_COOKIE];
  const claims = typeof token === 'string' && token ? verifyAccess(token) : null;
  // Il token è firmato da noi, ma un sub non-ObjectId resta comunque un 401 (mai un 500).
  if (!claims || !isObjectId(claims.userId)) return unauthorized(res, typeof token === 'string');

  const [user, active] = await Promise.all([
    User.findById(claims.userId).lean(),
    isSessionActive(claims.sessionId, claims.userId),
  ]);
  if (!user || !user.isActive || !active) return unauthorized(res, true);

  req.user = {
    id: String(user._id),
    email: user.email,
    username: user.username ?? null,
    role: user.role as Role,
    storeId: user.storeId ? String(user.storeId) : null,
  };
  req.sessionId = claims.sessionId;
  next();
}

function unauthorized(res: Response, clear: boolean) {
  if (clear) res.clearCookie(ACCESS_COOKIE, accessCookieOptions);
  return res.status(401).json({ error: 'Unauthorized' });
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) return res.status(403).json({ error: 'Forbidden' });
    next();
  };
}
