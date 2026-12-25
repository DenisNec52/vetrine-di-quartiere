import type { NextFunction, Request, Response } from 'express';
import { Store } from '../db/models.js';

export const MODULE_OFF = 'Modulo ordini non attivo per questo negozio';
export const GUIDES_OFF = 'Modulo guide alle carni non attivo per questo negozio';

// I moduli li attiva solo l'admin (PATCH /admin/stores/:storeId con modules). Spento => 403 per tutti.
// Va montato dopo storeAccess: req.storeId è già autorizzato.
const requireModule = (name: 'orders' | 'guides', message: string) =>
  async (req: Request, res: Response, next: NextFunction) => {
    const store = await Store.findById(req.storeId).select('modules').lean();
    if (!store?.modules?.[name]) return res.status(403).json({ error: message });
    next();
  };

export const requireOrdersModule = requireModule('orders', MODULE_OFF);
export const requireGuidesModule = requireModule('guides', GUIDES_OFF);
