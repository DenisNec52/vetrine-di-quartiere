import mongoose from 'mongoose';
import { Session, Store, User, isDuplicateKey } from '../db/models.js';
import { hashPassword } from './password.js';
import { email as emailSchema, newPassword } from './validators.js';

// Regole sugli account condivise da API e CLI (scripts/create-admin.ts, scripts/reset-admin-password.ts). Gli account vivono solo su
// MongoDB: nessuna credenziale arriva da variabili d'ambiente.

export type CreateAdminResult =
  | { status: 'created'; id: string }
  | { status: 'exists' } // esiste già un account con questa email: nulla è stato modificato
  | { status: 'invalid'; message: string };

/** Crea un admin solo se nessun account usa già quell'email. Non modifica mai un account esistente. */
export async function createAdminIfMissing(rawEmail: string, rawPassword: string): Promise<CreateAdminResult> {
  const email = emailSchema.safeParse(rawEmail);
  if (!email.success) return { status: 'invalid', message: 'Email non valida' };
  const password = newPassword.safeParse(rawPassword);
  if (!password.success) return { status: 'invalid', message: password.error.issues[0].message };

  if (await User.exists({ email: email.data })) return { status: 'exists' };
  try {
    const user = await User.create({
      email: email.data, passwordHash: await hashPassword(password.data), role: 'admin', storeId: null,
    });
    return { status: 'created', id: String(user._id) };
  } catch (err) {
    if (isDuplicateKey(err)) return { status: 'exists' }; // creato in parallelo da un'altra richiesta
    throw err;
  }
}

export type ResetAdminResult =
  | { status: 'reset'; reactivated: boolean }
  | { status: 'not_found' } // nessun admin con questa email (anche se esiste un proprietario): nulla è stato modificato
  | { status: 'invalid'; message: string };

/**
 * Nuova password per un admin esistente, per chi non riesce più ad accedere. Lo riattiva se era disattivato
 * e chiude tutte le sue sessioni aperte. Non tocca mai i proprietari: le loro password si cambiano dal pannello.
 */
export async function resetAdminPassword(rawEmail: string, rawPassword: string): Promise<ResetAdminResult> {
  const email = emailSchema.safeParse(rawEmail);
  if (!email.success) return { status: 'invalid', message: 'Email non valida' };
  const password = newPassword.safeParse(rawPassword);
  if (!password.success) return { status: 'invalid', message: password.error.issues[0].message };

  const before = await User.findOneAndUpdate(
    { email: email.data, role: 'admin' },
    { $set: { passwordHash: await hashPassword(password.data), isActive: true } },
  ).lean();
  if (!before) return { status: 'not_found' };
  // Come il reset dal pannello: chi conosceva la vecchia password non resta collegato.
  await Session.updateMany({ userId: before._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  return { status: 'reset', reactivated: !before.isActive };
}

export const storeExists =async (storeId: string) => Boolean(await Store.exists({ _id: storeId }));

/**
 * Vero se, dopo aver disattivato `userId`, non resterebbe nessun admin attivo.
 * Usato prima della disattivazione (controllo) e dopo (rete di sicurezza contro due richieste parallele
 * che si disattivano a vicenda: chi arriva per ultimo vede zero admin e annulla la propria modifica).
 */
export async function noOtherActiveAdmin(userId: string) {
  // trusted: operatore scritto da noi (sanitizeFilter altrimenti lo neutralizzerebbe); userId già validato come ObjectId.
  const others = await User.countDocuments({ role: 'admin', isActive: true, _id: mongoose.trusted({ $ne: userId }) });
  return others === 0;
}

export const activeAdminCount = () => User.countDocuments({ role: 'admin', isActive: true });
