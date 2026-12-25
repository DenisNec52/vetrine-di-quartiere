/**
 * Crea un amministratore direttamente su MongoDB, da locale (mai su Render).
 *
 *   npm run create-admin                  # MONGODB_URI e MONGODB_DB_NAME dal .env locale (non committato)
 *   npm run create-admin -- --db=<nome>   # un altro database
 *
 * Email e password si scrivono a mano nel terminale (la password non compare a schermo).
 * Non legge credenziali da variabili d'ambiente né da argomenti. Se esiste già un account con
 * quell'email esce senza modificare nulla. Non stampa mai la password né la stringa di connessione.
 */
import { pathToFileURL } from 'node:url';
import { createAdminIfMissing } from '../src/lib/accounts.js';
import { email as emailSchema, newPassword } from '../src/lib/validators.js';
import { checkCliEnv, confirmed, realDb, runFromTerminal, type CliOptions } from './cli.js';

export type { CliOptions, Db, Io } from './cli.js';

/** Restituisce il codice di uscita: 0 = admin creato, 1 = nulla modificato (errore, annullato o già esistente). */
export async function runCreateAdmin(opts: CliOptions): Promise<number> {
  const { io, db = realDb } = opts;
  const target = checkCliEnv(opts);
  if (!target) return 1;
  const { uri, dbName } = target;

  const email = emailSchema.safeParse(await io.ask('Email del nuovo amministratore: '));
  if (!email.success) {
    io.log('Email non valida. Nessuna modifica.');
    return 1;
  }
  const password = await io.askHidden('Password (non viene mostrata): ');
  const check = newPassword.safeParse(password);
  if (!check.success) {
    io.log(`${check.error.issues[0].message}. Nessuna modifica.`);
    return 1;
  }
  if ((await io.askHidden('Ripeti la password: ')) !== password) {
    io.log('Le due password non coincidono. Nessuna modifica.');
    return 1;
  }
  if (!confirmed(await io.ask(`Creare l'amministratore ${email.data} nel database "${dbName}"? [s/N] `))) {
    io.log('Annullato. Nessuna modifica.');
    return 1;
  }

  await db.connect(uri, dbName);
  try {
    const result = await createAdminIfMissing(email.data, password);
    if (result.status === 'created') {
      io.log(`Amministratore ${email.data} creato nel database "${dbName}". Ora puoi accedere da /login.`);
      return 0;
    }
    io.log(result.status === 'exists'
      ? `Esiste già un account con l'email ${email.data}: nessuna modifica.`
      : `${result.message}. Nessuna modifica.`);
    return 1;
  } finally {
    await db.disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) runFromTerminal(runCreateAdmin);
