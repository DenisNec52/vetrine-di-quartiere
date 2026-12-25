/**
 * Nuova password per un amministratore esistente, direttamente su MongoDB, da locale (mai su Render).
 * Serve quando l'admin non riesce più ad accedere al pannello.
 *
 *   npm run reset-admin-password                  # MONGODB_URI e MONGODB_DB_NAME dal .env locale (non committato)
 *   npm run reset-admin-password -- --db=<nome>   # un altro database
 *
 * Email e nuova password si scrivono a mano nel terminale (la password non compare a schermo).
 * Agisce solo su account admin: con l'email di un proprietario o inesistente esce senza modificare nulla.
 * Riattiva l'admin se era disattivato e chiude le sue sessioni aperte. Non stampa mai la password né la
 * stringa di connessione.
 */
import { pathToFileURL } from 'node:url';
import { resetAdminPassword } from '../src/lib/accounts.js';
import { email as emailSchema, newPassword } from '../src/lib/validators.js';
import { checkCliEnv, confirmed, realDb, runFromTerminal, type CliOptions } from './cli.js';

/** Restituisce il codice di uscita: 0 = password cambiata, 1 = nulla modificato (errore, annullato o admin inesistente). */
export async function runResetAdminPassword(opts: CliOptions): Promise<number> {
  const { io, db = realDb } = opts;
  const target = checkCliEnv(opts);
  if (!target) return 1;
  const { uri, dbName } = target;

  const email = emailSchema.safeParse(await io.ask('Email dell\'amministratore: '));
  if (!email.success) {
    io.log('Email non valida. Nessuna modifica.');
    return 1;
  }
  const password = await io.askHidden('Nuova password (non viene mostrata): ');
  const check = newPassword.safeParse(password);
  if (!check.success) {
    io.log(`${check.error.issues[0].message}. Nessuna modifica.`);
    return 1;
  }
  if ((await io.askHidden('Ripeti la nuova password: ')) !== password) {
    io.log('Le due password non coincidono. Nessuna modifica.');
    return 1;
  }
  if (!confirmed(await io.ask(`Cambiare la password dell'amministratore ${email.data} nel database "${dbName}"? [s/N] `))) {
    io.log('Annullato. Nessuna modifica.');
    return 1;
  }

  await db.connect(uri, dbName);
  try {
    const result = await resetAdminPassword(email.data, password);
    if (result.status === 'reset') {
      io.log(`Password di ${email.data} cambiata nel database "${dbName}".${result.reactivated ? ' L\'account era disattivato ed è stato riattivato.' : ''} Le sessioni aperte sono state chiuse: accedi di nuovo da /login.`);
      return 0;
    }
    io.log(result.status === 'not_found'
      ? `Nessun amministratore con l'email ${email.data} nel database "${dbName}": nessuna modifica. Per crearlo usa npm run create-admin.`
      : `${result.message}. Nessuna modifica.`);
    return 1;
  } finally {
    await db.disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) runFromTerminal(runResetAdminPassword);
