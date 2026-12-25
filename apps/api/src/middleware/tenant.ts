import type { NextFunction, Request, Response } from 'express';
import { Store } from '../db/models.js';
import { notFound } from '../lib/http.js';
import { storeIdParam } from '../lib/validators.js';

/**
 * Autorizza l'accesso a /stores/:storeId e fissa req.storeId.
 * - shop_owner: solo il proprio negozio (storeId preso dal DB via requireAuth, mai dal client).
 * - admin: qualunque negozio esistente.
 * Ogni rifiuto restituisce lo stesso 404 di "negozio inesistente" (nessun oracolo per enumerare ID).
 */
export async function storeAccess(req: Request, res: Response, next: NextFunction) {
  const parsed = storeIdParam.safeParse(req.params);
  if (!parsed.success || !req.user) return notFound(res);
  const { storeId } = parsed.data;

  if (req.user.role === 'shop_owner' && req.user.storeId !== storeId) return notFound(res);

  const exists = await Store.exists({ _id: storeId });
  if (!exists) return notFound(res);

  req.storeId = storeId;
  next();
}
