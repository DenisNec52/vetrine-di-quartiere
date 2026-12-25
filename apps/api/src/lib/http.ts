import type { Response } from 'express';

// Risposta 404 unica: negozio inesistente, disattivato o di un altro tenant sono indistinguibili.
export const NOT_FOUND_BODY = { error: 'Not found' } as const;
export function notFound(res: Response) {
  return res.status(404).json(NOT_FOUND_BODY);
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
