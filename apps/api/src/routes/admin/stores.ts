import { Router } from 'express';
import { z } from 'zod';
import { Category, Store, User, isDuplicateKey } from '../../db/models.js';
import { requireRole } from '../../middleware/auth.js';
import { storeAccess } from '../../middleware/tenant.js';
import { singleImage } from '../../middleware/upload.js';
import { uploadLimiter } from '../../middleware/security.js';
import { deleteImage, uploadImage } from '../../lib/media.js';
import { hashPassword, revokeAllSessions } from '../../lib/session.js';
import { notFound } from '../../lib/http.js';
import { email, newPassword, objectId, openingHours, slug, themeInput, username } from '../../lib/validators.js';
import { DEFAULT_THEME, slugify } from '../../lib/catalog.js';
import { STORE_KINDS, closuresInput, offerInput, reviewUrlInput, type StoreKind } from '../../lib/storeExtras.js';
import statsRouter from './stats.js';
import categoriesRouter from './categories.js';
import productsRouter from './products.js';
import stockRouter from './stock.js';
import ordersRouter from './orders.js';
import guidesRouter from './guides.js';
import { requireOrdersModule } from '../../middleware/modules.js';
import { orderingInput, orderingOf } from '../../lib/ordering.js';

const router = Router();

const nullableText = (max: number) =>
  z.string().trim().max(max).transform((s) => s || null).nullable().optional();
const phone = z.string().trim().max(30).regex(/^[+0-9 ()./-]*$/, 'Telefono non valido')
  .transform((s) => s || null).nullable().optional();

// Campi modificabili dal proprietario del negozio. Le immagini si cambiano solo con l'upload.
const ownerStoreInput = z.object({
  description: nullableText(1000),
  address: nullableText(200),
  phone,
  openingHours: openingHours.optional(),
  closures: closuresInput.optional(),
  offer: offerInput.optional(),
  reviewUrl: reviewUrlInput.optional(),
}).strict();
// L'admin può anche cambiare nome, slug, stato e coordinate.
const storeKind = z.enum(Object.keys(STORE_KINDS) as [StoreKind, ...StoreKind[]]);
const adminStoreInput = ownerStoreInput.extend({
  name: z.string().trim().min(1).max(120).optional(),
  kind: storeKind.nullable().optional(),
  slug: slug.optional(),
  isActive: z.boolean().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  // Moduli del negozio: solo l'admin li attiva o disattiva.
  modules: z.object({ orders: z.boolean(), guides: z.boolean() }).partial().strict().optional(),
}).strict();
const createStoreInput = z.object({
  name: z.string().trim().min(1).max(120),
  slug,
  description: nullableText(1000),
  address: nullableText(200),
  phone,
  // Tipo di negozio: crea subito le categorie tipiche (si possono cambiare dopo) e resta salvato.
  kind: storeKind.optional(),
}).strict();
const createOwnerInput = z.object({ email, username: username.optional(), password: newPassword }).strict();
const updateOwnerInput = z.object({ isActive: z.boolean().optional(), password: newPassword.optional() }).strict();

const slugTaken = () => Object.assign(new Error('Slug already used'), { status: 409 });

// GET /stores — admin: tutti; shop_owner: solo il proprio.
router.get('/', async (req, res) => {
  const user = req.user!;
  const list = user.role === 'admin'
    ? await Store.find().sort({ name: 1 })
    : await Store.find({ _id: user.storeId });
  res.json({ stores: list });
});

router.post('/', requireRole('admin'), async (req, res) => {
  const { kind, ...data } = createStoreInput.parse(req.body);
  const store = await Store.create({ ...data, kind: kind ?? null }).catch((err) => { throw isDuplicateKey(err) ? slugTaken() : err; });
  const names = kind ? STORE_KINDS[kind] : [];
  if (names.length) {
    await Category.insertMany(names.map((name, i) => ({ storeId: store._id, name, slug: slugify(name), sortOrder: i })));
  }
  res.status(201).json({ store });
});

// Tutto ciò che segue opera su un negozio specifico, autorizzato da storeAccess.
router.use('/:storeId', storeAccess);

router.get('/:storeId', async (req, res) => {
  res.json({ store: await Store.findById(req.storeId) });
});

router.patch('/:storeId', async (req, res) => {
  const schema = req.user!.role === 'admin' ? adminStoreInput : ownerStoreInput;
  const { modules, ...data } = schema.parse(req.body) as z.infer<typeof adminStoreInput>;
  // Moduli campo per campo: attivarne uno non spegne gli altri.
  const set: Record<string, unknown> = { ...data };
  for (const [k, v] of Object.entries(modules ?? {})) set[`modules.${k}`] = v;
  const store = await Store.findByIdAndUpdate(req.storeId, { $set: set }, { returnDocument: 'after', runValidators: true })
    .catch((err) => { throw isDuplicateKey(err) ? slugTaken() : err; });
  res.json({ store });
});

// PATCH /:storeId/theme — proprietario del negozio o admin. Merge sul tema salvato.
router.patch('/:storeId/theme', async (req, res) => {
  const patch = themeInput.parse(req.body);
  const current = await Store.findById(req.storeId).select('theme').lean();
  const base = { ...DEFAULT_THEME, ...current?.theme };
  const theme = { ...base, ...patch, sections: { ...base.sections, ...patch.sections } };
  const store = await Store.findByIdAndUpdate(req.storeId, { $set: { theme } }, { returnDocument: 'after', runValidators: true });
  res.json({ store });
});

// POST /:storeId/cover — upload della copertina su Cloudinary (multipart, campo "file").
router.post('/:storeId/cover', uploadLimiter, singleImage, async (req, res) => {
  const img = await uploadImage(req.file!.buffer, req.storeId!, 'cover');
  const previous = await Store.findById(req.storeId).select('heroImagePublicId').lean();
  const store = await Store.findByIdAndUpdate(req.storeId,
    { $set: { heroImageUrl: img.url, heroImagePublicId: img.publicId } }, { returnDocument: 'after' });
  await deleteImage(previous?.heroImagePublicId, req.storeId!);
  res.status(201).json({ store });
});

router.delete('/:storeId/cover', async (req, res) => {
  const previous = await Store.findById(req.storeId).select('heroImagePublicId').lean();
  const store = await Store.findByIdAndUpdate(req.storeId,
    { $set: { heroImageUrl: null, heroImagePublicId: null } }, { returnDocument: 'after' });
  await deleteImage(previous?.heroImagePublicId, req.storeId!);
  res.json({ store });
});

// PATCH /:storeId/ordering — impostazioni degli ordini online (owner o admin), con il modulo attivo.
// Merge sui valori salvati: i negozi senza il campo partono dai default.
router.patch('/:storeId/ordering', requireOrdersModule, async (req, res) => {
  const patch = orderingInput.parse(req.body);
  const current = await Store.findById(req.storeId).select('ordering').lean();
  const ordering = { ...orderingOf(current ?? {}), ...patch };
  const store = await Store.findByIdAndUpdate(req.storeId, { $set: { ordering } }, { returnDocument: 'after', runValidators: true });
  res.json({ store });
});

// --- Account dei proprietari: solo admin ---
router.get('/:storeId/owners', requireRole('admin'), async (req, res) => {
  res.json({ users: await User.find({ storeId: req.storeId, role: 'shop_owner' }).sort({ email: 1 }) });
});

router.post('/:storeId/owners', requireRole('admin'), async (req, res) => {
  const { password: pw, ...data } = createOwnerInput.parse(req.body);
  const user = await User.create({ ...data, passwordHash: await hashPassword(pw), role: 'shop_owner', storeId: req.storeId })
    .catch((err) => { throw isDuplicateKey(err) ? Object.assign(new Error('Email or username already used'), { status: 409 }) : err; });
  res.status(201).json({ user });
});

// Disattivazione o reset password: in entrambi i casi le sessioni aperte vengono revocate.
router.patch('/:storeId/owners/:userId', requireRole('admin'), async (req, res) => {
  const { userId } = z.object({ userId: objectId }).parse({ userId: req.params.userId });
  const data = updateOwnerInput.parse(req.body);
  const set: Record<string, unknown> = {};
  if (data.isActive !== undefined) set.isActive = data.isActive;
  if (data.password) set.passwordHash = await hashPassword(data.password);
  const user = await User.findOneAndUpdate({ _id: userId, storeId: req.storeId, role: 'shop_owner' }, { $set: set }, { returnDocument: 'after' });
  if (!user) return notFound(res);
  if (data.isActive === false || data.password) await revokeAllSessions(user._id);
  res.json({ user });
});

router.use('/:storeId/categories', categoriesRouter);
router.use('/:storeId/products', productsRouter);
router.use('/:storeId/stock', stockRouter);
router.use('/:storeId/guides', guidesRouter);
router.use('/:storeId/stats', statsRouter);
router.use('/:storeId/orders', ordersRouter);

export default router;
