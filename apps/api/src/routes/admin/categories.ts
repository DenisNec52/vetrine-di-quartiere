import { Router } from 'express';
import { z } from 'zod';
import { Category, Guide, Product, isDuplicateKey } from '../../db/models.js';
import { deleteImage } from '../../lib/media.js';
import { notFound } from '../../lib/http.js';
import { idParam, productSlug } from '../../lib/validators.js';

const router = Router({ mergeParams: true });

const categoryInput = z.object({
  name: z.string().trim().min(1).max(80),
  slug: productSlug,
  sortOrder: z.number().int().min(0).max(10_000).optional(),
}).strict();

const slugTaken = (err: unknown) => {
  throw isDuplicateKey(err) ? Object.assign(new Error('Slug already used'), { status: 409 }) : err;
};

// Ogni query è filtrata per req.storeId (fissato da storeAccess): mai per un ID arrivato dal client da solo.
router.get('/', async (req, res) => {
  res.json({ categories: await Category.find({ storeId: req.storeId }).sort({ sortOrder: 1, name: 1 }) });
});

router.post('/', async (req, res) => {
  const data = categoryInput.parse(req.body);
  const category = await Category.create({ ...data, storeId: req.storeId }).catch(slugTaken);
  res.status(201).json({ category });
});

router.patch('/:id', async (req, res) => {
  const { id } = idParam.parse({ id: req.params.id });
  const data = categoryInput.partial().parse(req.body);
  const category = await Category.findOneAndUpdate({ _id: id, storeId: req.storeId }, { $set: data }, { returnDocument: 'after' })
    .catch(slugTaken);
  if (!category) return notFound(res);
  res.json({ category });
});

router.delete('/:id', async (req, res) => {
  const { id } = idParam.parse({ id: req.params.id });
  const deleted = await Category.findOneAndDelete({ _id: id, storeId: req.storeId });
  if (!deleted) return notFound(res);
  // Come ON DELETE SET NULL: i prodotti restano, senza categoria.
  await Product.updateMany({ storeId: req.storeId, categoryId: deleted._id }, { $set: { categoryId: null } });
  // La guida della categoria non ha più senso: si elimina con la sua foto.
  const guide = await Guide.findOneAndDelete({ storeId: req.storeId, categoryId: deleted._id });
  await deleteImage(guide?.imagePublicId, req.storeId!);
  res.status(204).end();
});

export default router;
