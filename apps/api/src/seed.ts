/**
 * Seed dei negozi dai file JSON in <repo>/seed (vedi seed/*.json).
 *
 *   npm run seed                      # usa MONGODB_URI e MONGODB_DB_NAME di .env (o dell'ambiente)
 *   npm run seed -- --reset           # cancella prima categorie e prodotti dei negozi nei file
 *   npm run seed -- --force           # necessario se NODE_ENV=production
 *   npm run seed -- --db=<nome>       # forza un altro database
 *   npm run seed:dist -w apps/api -- --force   # Render, a ogni deploy: sempre --only-missing
 *
 * --only-missing crea solo i record mancanti e non modifica quelli esistenti (niente sovrascritture
 * delle modifiche fatte dal pannello). Non è combinabile con --reset.
 *
 * Idempotente (upsert per slug). Non viene MAI eseguito da `npm start`.
 * Solo dati dei negozi (negozi, categorie, prodotti): nessun utente e nessuna variabile di credenziali.
 * Gli account si creano con `npm run create-admin` (da locale) e poi dal pannello admin.
 */
import { connectDb, disconnectDb } from './db/mongo.js';
import { DEFAULT_SEED_DIR, hideRetiredStores, loadSeedFiles, seedStores } from './seed-data.js';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  if (flag('reset') && flag('only-missing')) throw new Error('--reset non è ammesso insieme a --only-missing.');
  if (process.env.NODE_ENV === 'production' && !flag('force')) {
    throw new Error('NODE_ENV=production: per eseguire il seed su questo ambiente aggiungi --force.');
  }
  const uri = process.env.MONGODB_URI;
  if (!uri || !/^mongodb(\+srv)?:\/\//.test(uri)) throw new Error('MONGODB_URI mancante o non valida (controlla .env).');
  const dbName = option('db') ?? process.env.MONGODB_DB_NAME ?? 'vetrine';
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(dbName)) throw new Error('Nome database non valido.');

  // I file vengono validati PRIMA di collegarsi: con un errore nei dati il DB non viene toccato.
  const dir = process.env.SEED_DIR ?? DEFAULT_SEED_DIR;
  const files = await loadSeedFiles(dir);

  await connectDb(uri, dbName);
  const onlyMissing = flag('only-missing');
  const s = await seedStores(files, { reset: flag('reset'), onlyMissing });

  const hidden = await hideRetiredStores();
  if (hidden) console.log(`Vetrine ritirate nascoste: ${hidden}`);

  const second = onlyMissing ? 'già presenti (invariati)' : 'aggiornati';
  console.log(`\nSeed completato sul database "${dbName}" (${files.length} file da ${dir})${onlyMissing ? ' — solo record mancanti' : ''}`);
  console.table({
    negozi: { inseriti: s.stores.inserted, [second]: s.stores.updated },
    categorie: { inseriti: s.categories.inserted, [second]: s.categories.updated },
    prodotti: { inseriti: s.products.inserted, [second]: s.products.updated },
  });
  if (flag('reset')) console.log(`Rimossi prima del seed (--reset): ${s.removed.categories} categorie, ${s.removed.products} prodotti`);
  console.log('Utenti: non gestiti dal seed (npm run create-admin da locale, poi pannello admin).');
}

main()
  .catch((err: Error) => { console.error(`Seed non eseguito: ${err.message}`); process.exitCode = 1; })
  .finally(() => disconnectDb());
