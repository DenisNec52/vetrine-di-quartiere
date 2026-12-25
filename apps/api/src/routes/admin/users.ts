import { Router } from 'express';
import { z } from 'zod';
import { User, isDuplicateKey } from '../../db/models.js';
import { requireRole } from '../../middleware/auth.js';
import { hashPassword, revokeAllSessions } from '../../lib/session.js';
import { notFound } from '../../lib/http.js';
import { activeAdminCount, noOtherActiveAdmin, storeExists } from '../../lib/accounts.js';
import { email, newPassword, objectId, username } from '../../lib/validators.js';

// Gestione di tutti gli account: solo admin. Gli account vivono solo su MongoDB (nessuna credenziale su Render).
// I proprietari si possono creare anche dalla scheda "Account" del negozio (routes/admin/stores.ts).
const router = Router();
router.use(requireRole('admin'));

const base = { email, username: username.optional(), password: newPassword };
// "role" assente = admin, per compatibilità con i client che creavano solo amministratori.
const createUserInput = z.preprocess(
  (b) => (b && typeof b === 'object' && !Array.isArray(b) && !('role' in b) ? { ...b, role: 'admin' } : b),
  z.discriminatedUnion('role', [
    z.object({ ...base, role: z.literal('admin') }).strict(),
    z.object({ ...base, role: z.literal('shop_owner'), storeId: objectId }).strict(),
  ]),
);
const updateUserInput = z.object({
  isActive: z.boolean().optional(),
  password: newPassword.optional(),
  username: username.nullable().optional(), // null = rimuove lo username
}).strict();

const taken = () => Object.assign(new Error('Email or username already used'), { status: 409 });

type StoreRef = { _id: unknown; name: string; slug: string } | null;
type UserLean = {
  _id: unknown; email: string; username?: string | null; role: string;
  storeId: StoreRef; isActive: boolean; createdAt?: Date;
};
const toView = (u: UserLean) => ({
  id: String(u._id),
  email: u.email,
  username: u.username ?? null,
  role: u.role,
  isActive: u.isActive,
  createdAt: u.createdAt,
  store: u.storeId ? { id: String(u.storeId._id), name: u.storeId.name, slug: u.storeId.slug } : null,
});

async function findView(id: unknown) {
  const u = await User.findById(id).populate('storeId', 'name slug').lean<UserLean>();
  return u ? toView(u) : null;
}

// GET /admin/users — tutti gli utenti con il negozio collegato (admin prima, poi proprietari).
router.get('/', async (_req, res) => {
  const users = await User.find().populate('storeId', 'name slug').sort({ role: 1, email: 1 }).lean<UserLean[]>();
  res.json({ users: users.map(toView) });
});

// POST /admin/users — nuovo amministratore (nessun negozio) o proprietario (legato a un negozio esistente).
router.post('/', async (req, res) => {
  const input = createUserInput.parse(req.body);
  const { password, ...data } = input;
  const storeId = input.role === 'shop_owner' ? input.storeId : null;
  if (storeId && !(await storeExists(storeId))) return res.status(400).json({ error: 'Negozio inesistente' });
  const user = await User.create({ ...data, storeId, passwordHash: await hashPassword(password) })
    .catch((err) => { throw isDuplicateKey(err) ? taken() : err; });
  res.status(201).json({ user: await findView(user._id) });
});

const LAST_ADMIN = 'Non puoi disattivare l\'ultimo amministratore attivo';

// PATCH /admin/users/:userId — attiva/disattiva, nuova password, username.
router.patch('/:userId', async (req, res) => {
  const { userId } = z.object({ userId: objectId }).parse({ userId: req.params.userId });
  const data = updateUserInput.parse(req.body);
  // Senza questo controllo l'unico admin potrebbe chiudersi fuori dal pannello.
  if (userId === req.user!.id && data.isActive === false) {
    return res.status(400).json({ error: 'Non puoi disattivare il tuo account' });
  }
  const target = await User.findById(userId).select('role isActive').lean();
  if (!target) return notFound(res);
  const deactivatingAdmin = data.isActive === false && target.role === 'admin';
  if (deactivatingAdmin && await noOtherActiveAdmin(userId)) return res.status(409).json({ error: LAST_ADMIN });

  const update: { $set: Record<string, unknown>; $unset?: Record<string, 1> } = { $set: {} };
  if (data.isActive !== undefined) update.$set.isActive = data.isActive;
  if (data.password) update.$set.passwordHash = await hashPassword(data.password);
  if (data.username === null) update.$unset = { username: 1 };
  else if (data.username) update.$set.username = data.username;

  const user = await User.findByIdAndUpdate(userId, update, { returnDocument: 'after' })
    .catch((err) => { throw isDuplicateKey(err) ? taken() : err; });
  if (!user) return notFound(res);
  // Rete di sicurezza contro due admin che si disattivano a vicenda in parallelo: l'ultima scrittura vede
  // zero admin attivi e annulla la propria disattivazione, quindi resta sempre almeno un admin attivo.
  if (deactivatingAdmin && await activeAdminCount() === 0) {
    await User.updateOne({ _id: userId }, { $set: { isActive: true } });
    return res.status(409).json({ error: LAST_ADMIN });
  }
  if (data.isActive === false || data.password) await revokeAllSessions(user._id);
  res.json({ user: await findView(user._id) });
});

export default router;
