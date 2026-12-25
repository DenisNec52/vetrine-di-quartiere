import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { MAX_UPLOAD_BYTES, imageSizeAcceptable, sniffImageFormat } from '../lib/media.js';

// In memoria (niente file temporanei su disco), un solo file, nessun altro campo.
const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 0, parts: 1 },
}).single('file');

/** Accetta un'unica immagine jpg/png/webp (verificata sui byte) nel campo "file". */
export function singleImage(req: Request, res: Response, next: NextFunction) {
  parser(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File troppo grande (max 4 MB)' });
      return res.status(400).json({ error: 'Upload non valido' });
    }
    if (err) return next(err);
    if (!req.file) return res.status(400).json({ error: 'Nessun file' });
    const format = sniffImageFormat(req.file.buffer);
    if (!format) return res.status(415).json({ error: 'Formato non ammesso (solo JPG, PNG, WebP)' });
    if (!imageSizeAcceptable(req.file.buffer, format)) {
      return res.status(422).json({ error: 'Immagine non leggibile o troppo grande in pixel (max 12000 px per lato)' });
    }
    next();
  });
}
