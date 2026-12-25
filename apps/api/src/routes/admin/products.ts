import { Router } from 'express';
import { z } from 'zod';
import { Category, Guide, Product, StockPlan, isDuplicateKey } from '../../db/models.js';
import { HttpError, notFound } from '../../lib/http.js';
import { allergens, idParam, objectId, productSlug } from '../../lib/validators.js';
import { slugify } from '../../lib/catalog.js';
import { compositionChanged } from '../../lib/guides.js';
import { singleImage } from '../../middleware/upload.js';
import { uploadLimiter } from '../../middleware/security.js';
import { deleteImage, uploadImage } from '../../lib/media.js';

const router = Router({ mergeParams: true });

const text = (max: number) => z.string().trim().max(max).transform((s) => s || null).nullable().optional();

// Niente imageUrl/imagePublicId: le immagini si impostano solo tramite upload (POST /:id/image).
const productInput = z.object({
  name: z.string().trim().min(1).max(120),
  slug: productSlug.optional(),
  description: text(1000),
  ingredients: text(2000),
  cookingTips: text(2000),
  allergens: allergens.optional(),
  allergensVerified: z.boolean().optional(),
  pagePublished: z.boolean().optional(),
  categoryId: objectId.nullable().optional(),
  imageAlt: text(200),
  priceCents: z.number().int().min(0).max(10_000_000).nullable().optional(),
  unit: z.enum(['kg', 'etto', 'pz', 'conf']).nullable().optional(),
  isAvailable: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
}).strict(); // storeId, _id ecc. nel body => 400

// Impedisce di collegare un prodotto a una categoria di un altro negozio.
async function assertCategoryInStore(categoryId: string | null | undefined, storeId: string) {
  if (categoryId && !(await Category.exists({ _id: categoryId, storeId }))) throw new HttpError(400, 'Invalid category');
}

const slugConflict = (err: unknown) => {
  throw isDuplicateKey(err) ? new HttpError(409, 'Slug already used') : err;
};

// Slug dal nome, reso unico dentro il negozio (fiorentina, fiorentina-2, ...).
async function uniqueSlugFromName(name: string, storeId: string) {
  const base = slugify(name) || 'prodotto';
  const taken = new Set((await Product.find({ storeId }).select('slug').lean()).map((p) => p.slug));
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

router.get('/', async (req, res) => {
  res.json({ products: await Product.find({ storeId: req.storeId }).sort({ sortOrder: 1, name: 1 }) });
});

router.post('/', async (req, res) => {
  const data = productInput.parse(req.body);
  await assertCategoryInStore(data.categoryId, req.storeId!);
  const slug = data.slug ?? await uniqueSlugFromName(data.name, req.storeId!);
  // storeId sempre dal server, scritto per ultimo.
  const product = await Product.create({ ...data, slug, storeId: req.storeId }).catch(slugConflict);
  res.status(201).json({ product });
});

router.patch('/:id', async (req, res) => {
  const { id } = idParam.parse({ id: req.params.id });
  const data = productInput.partial().parse(req.body);
  await assertCategoryInStore(data.categoryId, req.storeId!);
  const before = await Product.findOne({ _id: id, storeId: req.storeId }).select('allergens ingredients').lean();
  if (!before) return notFound(res);
  // Allergeni o ingredienti cambiati => "verificati" torna falso, a meno che l'owner lo riconfermi in questo salvataggio.
  if (compositionChanged(before, data) && data.allergensVerified !== true) data.allergensVerified = false;
  const product = await Product.findOneAndUpdate({ _id: id, storeId: req.storeId }, { $set: data }, { returnDocument: 'after', runValidators: true })
    .catch(slugConflict);
  if (!product) return notFound(res);
  res.json({ product });
});

router.delete('/:id', async (req, res) => {
  const { id } = idParam.parse({ id: req.params.id });
  const deleted = await Product.findOneAndDelete({ _id: id, storeId: req.storeId });
  if (!deleted) return notFound(res);
  // Le disponibilità giornaliere del prodotto non servono più (le prenotazioni arriveranno con la fase 2).
  await StockPlan.deleteMany({ storeId: req.storeId, productId: deleted._id });
  await Guide.updateMany({ storeId: req.storeId }, { $pull: { recommendedProductIds: deleted._id } });
  await deleteImage(deleted.imagePublicId, req.storeId!);
  res.status(204).end();
});

// POST /:id/image — foto del prodotto su Cloudinary. Il prodotto deve appartenere al negozio PRIMA dell'upload.
router.post('/:id/image', uploadLimiter, async (req, res, next) => {
  const parsed = idParam.safeParse({ id: req.params.id });
  if (!parsed.success || !(await Product.exists({ _id: parsed.data.id, storeId: req.storeId }))) return notFound(res);
  next();
}, singleImage, async (req, res) => {
  const img = await uploadImage(req.file!.buffer, req.storeId!, 'products');
  const previous = await Product.findOneAndUpdate(
    { _id: req.params.id, storeId: req.storeId },
    { $set: { imageUrl: img.url, imagePublicId: img.publicId } },
  ); // restituisce il documento precedente: serve per cancellare la vecchia foto
  if (!previous) {
    await deleteImage(img.publicId, req.storeId!);
    return notFound(res);
  }
  await deleteImage(previous.imagePublicId, req.storeId!);
  res.status(201).json({ product: await Product.findById(previous._id) });
});

router.delete('/:id/image', async (req, res) => {
  const { id } = idParam.parse({ id: req.params.id });
  const previous = await Product.findOneAndUpdate({ _id: id, storeId: req.storeId }, { $set: { imageUrl: null, imagePublicId: null } });
  if (!previous) return notFound(res);
  await deleteImage(previous.imagePublicId, req.storeId!);
  res.json({ product: await Product.findById(id) });
});

export default router;
