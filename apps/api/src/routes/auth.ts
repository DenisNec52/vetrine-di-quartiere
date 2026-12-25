import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { LoginAttempt, User } from '../db/models.js';
import { requireAuth } from '../middleware/auth.js';
import { jail } from '../middleware/jail.js';
import { loginLimiter, refreshLimiter } from '../middleware/security.js';
import {
  ACCESS_COOKIE, REFRESH_COOKIE, clearAuthCookies, revokeSessionById, revokeSessionByRefresh,
  rotateSession, startSession, verifyAccess, verifyDummy, verifyPassword,
} from '../lib/session.js';

const router = Router();

// "identifier" = email oppure username. "email" resta accettato per i client già esistenti.
const identifier = z.string().trim().toLowerCase().min(1).max(254);
const loginPassword = z.string().min(1).max(256);
const loginInput = z.union([
  z.object({ identifier, password: loginPassword }).strict(),
  z.object({ email: identifier, password: loginPassword }).strict(),
]).transform((d) => ({ identifier: 'identifier' in d ? d.identifier : d.email, password: d.password }));

// Blocco temporaneo: 5 password sbagliate sulla stessa email => 15 minuti di stop.
export const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const attemptKey = (email: string) => crypto.createHash('sha256').update(`login:${email}`).digest('hex');

function locked(res: Response, until: Date) {
  res.set('Retry-After', String(Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000))));
  return res.status(429).json({ error: 'Account temporarily locked' });
}

async function registerFailure(key: string) {
  const now = Date.now();
  const attempt = await LoginAttempt.findOneAndUpdate(
    { key },
    { $inc: { failures: 1 }, $set: { expiresAt: new Date(now + LOCK_MS) } },
    { upsert: true, returnDocument: 'after' },
  );
  if (attempt.failures >= MAX_FAILURES) {
    const lockUntil = new Date(now + LOCK_MS);
    await LoginAttempt.updateOne({ key }, { $set: { lockUntil, failures: 0, expiresAt: lockUntil } });
  }
}

router.post('/login', loginLimiter, async (req, res) => {
  const { identifier, password } = loginInput.parse(req.body);
  const key = attemptKey(identifier);

  // Il blocco vale anche per account inesistenti: la risposta non rivela se un account esiste.
  const attempt = await LoginAttempt.findOne({ key }).lean();
  if (attempt?.lockUntil && attempt.lockUntil > new Date()) {
    jail.strike(req);
    return locked(res, attempt.lockUntil);
  }

  // Gli username non possono contenere "@": con la chiocciola è un'email, senza è uno username.
  const filter = identifier.includes('@') ? { email: identifier } : { username: identifier };
  const user = await User.findOne(filter).select('+passwordHash');
  const ok = user ? await verifyPassword(user.passwordHash, password) : await verifyDummy(password);
  if (!user || !ok || !user.isActive) {
    jail.strike(req);
    await registerFailure(key);
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  await LoginAttempt.deleteOne({ key });
  await startSession(res, user._id);
  res.json({ user: user.toJSON() });
});

// Rotazione del refresh token: il vecchio diventa inutilizzabile, il riuso revoca tutte le sessioni.
router.post('/refresh', refreshLimiter, async (req, res) => {
  const presented: unknown = req.cookies?.[REFRESH_COOKIE];
  if (typeof presented !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(presented)) {
    clearAuthCookies(res);
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const result = await rotateSession(res, presented);
  if (!result.ok) {
    // "stale": un'altra scheda ha appena ruotato, il browser ha già il cookie nuovo => non lo cancelliamo.
    if (result.reason !== 'stale') clearAuthCookies(res);
    if (result.reason === 'reuse') console.warn('[auth] riuso di refresh token: sessioni dell\'utente revocate');
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const user = await User.findById(result.userId).lean();
  if (!user || !user.isActive) {
    await revokeSessionById(result.sessionId);
    clearAuthCookies(res);
    return res.status(401).json({ error: 'Unauthorized' });
  }
  res.json({ user: { id: String(user._id), email: user.email, username: user.username ?? null, role: user.role, storeId: user.storeId ? String(user.storeId) : null } });
});

// Logout: revoca la sessione lato server (anche con access token scaduto) e cancella i cookie.
router.post('/logout', async (req, res) => {
  const refresh: unknown = req.cookies?.[REFRESH_COOKIE];
  const access: unknown = req.cookies?.[ACCESS_COOKIE];
  if (typeof refresh === 'string' && refresh) await revokeSessionByRefresh(refresh);
  const claims = typeof access === 'string' && access ? verifyAccess(access) : null;
  if (claims) await revokeSessionById(claims.sessionId);
  clearAuthCookies(res);
  res.status(204).end();
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;
