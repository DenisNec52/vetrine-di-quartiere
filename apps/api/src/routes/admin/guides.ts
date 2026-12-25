import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Category, Guide, Product } from '../../db/models.js';
import { DEFAULT_GUIDES, MEAT_LABELS, MEAT_TYPES, draftFields } from '../../lib/guides.js';
import { HttpError, notFound } from '../../lib/http.js';
import { deleteImage, uploadImage } from '../../lib/media.js';
import { objectId } from '../../lib/validators.js';
import { requireGuidesModule } from '../../middleware/modules.js';
import { uploadLimiter } from '../../middleware/security.js';
import { singleImage } from '../../middleware/upload.js';

// Guide alle carni: /admin/stores/:storeId/guides. Il negozio è già autorizzato da storeAccess
// (owner: solo il proprio; admin: tutti); il modulo lo attiva solo l'admin. Ogni query filtra per req.storeId.
const router = Router({ mergeParams: true });
router.use(requireGuidesModule);

const text = (max: number) => z.string().trim().max(max);
const guideInput = z.object({
  meatType: z.enum(MEAT_TYPES),
  intro: text(2000),
  storage: text(1500),
  cookingName: text(80),
  cookingText: text(2000),
  recommendedProductIds: z.array(objectId).max(20)
    .refine((ids) => new Set(ids).size === ids.length, 'Lo stesso prodotto compare due volte'),
  published: z.boolean(),
}).strict();

const FIELD_LABELS = { intro: 'Introduzione', storage: 'Conservazione', cookingName: 'Nome del metodo di cottura', cookingText: 'Metodo di cottura' };

async function categoryOf(req: { params: Record<string, unknown>; storeId?: string }) {
  const parsed = objectId.safeParse(req.params.categoryId);
  if (!parsed.success) return null;
  return Category.findOne({ _id: parsed.data, storeId: req.storeId }).select('_id').lean();
}

// GET /guides — guide del negozio, testi di esempio e tipi di carne (per il pannello).
router.get('/', async (req, res) => {
  const guides = await Guide.find({ storeId: req.storeId });
  res.json({
    guides,
    templates: DEFAULT_GUIDES,
    meatTypes: MEAT_TYPES.map((id) => ({ id, label: MEAT_LABELS[id] })),
  });
});

// PUT /guides/:categoryId — crea o aggiorna la guida della categoria.
// Pubblicare è rifiutato finché un testo è vuoto o uguale a quello di esempio.
router.put('/:categoryId', async (req, res) => {
  const category = await categoryOf(req);
  if (!category) return notFound(res);
  const data = guideInput.parse(req.body);

  // Tagli consigliati: solo prodotti di questo negozio e di questa categoria.
  if (data.recommendedProductIds.length) {
    const found = await Product.countDocuments({
      _id: mongoose.trusted({ $in: data.recommendedProductIds }), storeId: req.storeId, categoryId: category._id,
    });
    if (found !== data.recommendedProductIds.length) throw new HttpError(400, 'Tagli consigliati non validi: scegli prodotti di questa categoria');
  }
  if (data.published) {
    const drafts = draftFields(data.meatType, data);
    if (drafts.length) {
      return res.status(400).json({
        error: `Per pubblicare riscrivi con parole tue: ${drafts.map((f) => FIELD_LABELS[f]).join(', ')}`,
        draftFields: drafts,
      });
    }
  }

  const guide = await Guide.findOneAndUpdate(
    { storeId: req.storeId, categoryId: category._id },
    { $set: data, $setOnInsert: { storeId: req.storeId, categoryId: category._id } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
  res.json({ guide });
});

router.delete('/:categoryId', async (req, res) => {
  const category = await categoryOf(req);
  if (!category) return notFound(res);
  const deleted = await Guide.findOneAndDelete({ storeId: req.storeId, categoryId: category._id });
  if (!deleted) return notFound(res);
  await deleteImage(deleted.imagePublicId, req.storeId!);
  res.status(204).end();
});

// POST /guides/:categoryId/image — foto facoltativa. La guida deve esistere PRIMA dell'upload.
router.post('/:categoryId/image', uploadLimiter, async (req, res, next) => {
  const category = await categoryOf(req);
  if (!category || !(await Guide.exists({ storeId: req.storeId, categoryId: category._id }))) return notFound(res);
  next();
}, singleImage, async (req, res) => {
  const img = await uploadImage(req.file!.buffer, req.storeId!, 'guides');
  const previous = await Guide.findOneAndUpdate(
    { storeId: req.storeId, categoryId: req.params.categoryId },
    { $set: { imageUrl: img.url, imagePublicId: img.publicId } },
  );
  if (!previous) {
    await deleteImage(img.publicId, req.storeId!);
    return notFound(res);
  }
  await deleteImage(previous.imagePublicId, req.storeId!);
  res.status(201).json({ guide: await Guide.findById(previous._id) });
});

router.delete('/:categoryId/image', async (req, res) => {
  const category = await categoryOf(req);
  if (!category) return notFound(res);
  const previous = await Guide.findOneAndUpdate(
    { storeId: req.storeId, categoryId: category._id }, { $set: { imageUrl: null, imagePublicId: null } },
  );
  if (!previous) return notFound(res);
  await deleteImage(previous.imagePublicId, req.storeId!);
  res.json({ guide: await Guide.findById(previous._id) });
});

export default router;
