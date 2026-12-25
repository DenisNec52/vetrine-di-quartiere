import type { Role } from './lib/session.js';

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; email: string; username: string | null; role: Role; storeId: string | null };
      /** Sessione (famiglia di refresh token) a cui appartiene l'access token. */
      sessionId?: string;
      /** Negozio su cui la richiesta è autorizzata a operare. Derivato SOLO lato server. */
      storeId?: string;
    }
  }
}
export {};
