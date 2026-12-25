import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { isProd } from '../env.js';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation error',
      issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  if (err instanceof mongoose.Error.ValidationError || err instanceof mongoose.Error.StrictModeError
    || err instanceof mongoose.Error.CastError) {
    return res.status(400).json({ error: 'Invalid input' });
  }
  const status = (err as { status?: number })?.status;
  if (typeof status === 'number' && status >= 400 && status < 600 && status !== 500) {
    // Errori previsti (HttpError, body JSON malformato, payload troppo grande, upload non configurato).
    return res.status(status).json({ error: status < 500 && (err as Error).message ? (err as Error).message : 'Error' });
  }
  // Nei log: metodo, percorso e stack. Mai body, cookie o header (possono contenere password e token).
  console.error(`[error] ${req.method} ${req.path}`, isProd ? (err as Error)?.stack ?? String(err) : err);
  res.status(500).json({ error: isProd ? 'Internal server error' : String((err as Error)?.message ?? err) });
}
