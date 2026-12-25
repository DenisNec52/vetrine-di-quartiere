import crypto from 'node:crypto';
import mongoose, { type Types } from 'mongoose';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import type { CookieOptions, Response } from 'express';
import { Session } from '../db/models.js';
import { env } from '../env.js';
import { hashPassword as hashPasswordLocal } from './password.js';

export type Role = 'admin' | 'shop_owner';

// ---------- Password ----------
export { hashPassword, verifyPassword } from './password.js';
// Hash fittizio: con email inesistente si verifica comunque una password, così i tempi non rivelano nulla.
const dummyHash = hashPasswordLocal('dummy-password-for-timing');
export const verifyDummy = async (pw: string) => { await argon2.verify(await dummyHash, pw); return false; };

// ---------- Durate ----------
export const ACCESS_TTL_MS = 15 * 60 * 1000;
export const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // scorrevole: si rinnova a ogni rotazione
const SESSION_MAX_MS = 30 * 24 * 60 * 60 * 1000; // tetto assoluto: oltre serve un nuovo login
const REUSE_GRACE_MS = 30 * 1000; // due tab che ruotano insieme non devono far scattare l'allarme furto

// ---------- Cookie: httpOnly + Secure + SameSite=Lax, prima parte grazie al proxy Vercel ----------
export const ACCESS_COOKIE = 'sid';
export const REFRESH_COOKIE = 'rt';
const base: CookieOptions = { httpOnly: true, secure: true, sameSite: 'lax' };
export const accessCookieOptions: CookieOptions = { ...base, path: '/api' };
// Il refresh token viaggia solo verso gli endpoint di autenticazione, non su ogni richiesta.
export const refreshCookieOptions: CookieOptions = { ...base, path: '/api/v1/auth' };

const JWT_ISSUER = 'vetrine-api';
const JWT_AUDIENCE = 'vetrine-web';

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const newRefreshToken = () => crypto.randomBytes(32).toString('base64url');

function signAccess(userId: string, sessionId: string) {
  return jwt.sign({ sid: sessionId }, env.JWT_SECRET, {
    algorithm: 'HS256', subject: userId, issuer: JWT_ISSUER, audience: JWT_AUDIENCE,
    expiresIn: Math.floor(ACCESS_TTL_MS / 1000),
  });
}

/** Verifica firma, algoritmo, scadenza, issuer e audience. Restituisce null se qualcosa non torna. */
export function verifyAccess(token: string): { userId: string; sessionId: string } | null {
  try {
    const p = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'], issuer: JWT_ISSUER, audience: JWT_AUDIENCE });
    if (typeof p === 'string' || typeof p.sub !== 'string' || typeof p.sid !== 'string') return null;
    return { userId: p.sub, sessionId: p.sid };
  } catch {
    return null;
  }
}

function setAuthCookies(res: Response, userId: string, sessionId: string, refreshToken: string) {
  res.cookie(ACCESS_COOKIE, signAccess(userId, sessionId), { ...accessCookieOptions, maxAge: ACCESS_TTL_MS });
  res.cookie(REFRESH_COOKIE, refreshToken, { ...refreshCookieOptions, maxAge: REFRESH_TTL_MS });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, accessCookieOptions);
  res.clearCookie(REFRESH_COOKIE, refreshCookieOptions);
}

/** Login riuscito: nuova famiglia di refresh token. */
export async function startSession(res: Response, userId: Types.ObjectId) {
  const token = newRefreshToken();
  const now = Date.now();
  const session = await Session.create({
    userId,
    currentHash: sha256(token),
    expiresAt: new Date(now + REFRESH_TTL_MS),
    absoluteExpiresAt: new Date(now + SESSION_MAX_MS),
  });
  setAuthCookies(res, String(userId), session.id, token);
}

export type RotateResult =
  | { ok: true; userId: Types.ObjectId; sessionId: string }
  | { ok: false; reason: 'invalid' | 'stale' | 'reuse' };

/**
 * Rotazione: il refresh token presentato viene sostituito in modo atomico (findOneAndUpdate).
 * Se ricompare un token già ruotato fuori dalla finestra di tolleranza, è un furto: si revocano
 * TUTTE le sessioni dell'utente.
 */
export async function rotateSession(res: Response, presented: string): Promise<RotateResult> {
  const hash = sha256(presented);
  const now = new Date();
  const next = newRefreshToken();
  const nextHash = sha256(next);

  const session = await Session.findOne({
    currentHash: hash,
    revokedAt: null,
    expiresAt: mongoose.trusted({ $gt: now }),
    absoluteExpiresAt: mongoose.trusted({ $gt: now }),
  });
  if (session) {
    const expiresAt = new Date(Math.min(now.getTime() + REFRESH_TTL_MS, session.absoluteExpiresAt.getTime()));
    const updated = await Session.findOneAndUpdate(
      { _id: session._id, currentHash: hash }, // se un'altra richiesta ha già ruotato, non tocca nulla
      { $set: { currentHash: nextHash, rotatedAt: now, expiresAt }, $push: { usedHashes: { $each: [hash], $slice: -50 } } },
      { returnDocument: 'after' },
    );
    if (updated) {
      setAuthCookies(res, String(updated.userId), updated.id, next);
      return { ok: true, userId: updated.userId, sessionId: updated.id };
    }
  }

  const reused = await Session.findOne({ usedHashes: hash });
  if (!reused) return { ok: false, reason: 'invalid' };
  const recent = reused.rotatedAt && now.getTime() - reused.rotatedAt.getTime() < REUSE_GRACE_MS;
  if (recent && !reused.revokedAt) return { ok: false, reason: 'stale' };
  await revokeAllSessions(reused.userId);
  return { ok: false, reason: 'reuse' };
}

export async function revokeSessionByRefresh(presented: string) {
  await Session.updateOne({ currentHash: sha256(presented), revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function revokeSessionById(sessionId: string) {
  if (!mongoose.isObjectIdOrHexString(sessionId)) return;
  await Session.updateOne({ _id: sessionId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function revokeAllSessions(userId: Types.ObjectId | string) {
  await Session.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function isSessionActive(sessionId: string, userId: string) {
  if (!mongoose.isObjectIdOrHexString(sessionId)) return false;
  const now = new Date();
  const s = await Session.exists({
    _id: sessionId, userId, revokedAt: null, absoluteExpiresAt: mongoose.trusted({ $gt: now }),
  });
  return Boolean(s);
}
