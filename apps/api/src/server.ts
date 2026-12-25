import { env } from './env.js';
import { createApp } from './app.js';
import { connectDb, disconnectDb } from './db/mongo.js';
import { anonymizeExpiredOrders } from './lib/orders.js';

await connectDb(env.MONGODB_URI, env.MONGODB_DB_NAME).catch((err: Error) => {
  // Solo nome e messaggio dell'errore: la stringa di connessione non deve finire nei log.
  console.error(`Connessione a MongoDB fallita: ${err.name}`);
  process.exit(1);
});

const server = createApp().listen(env.PORT, () => {
  console.log(`API in ascolto sulla porta ${env.PORT} (${env.NODE_ENV}), database "${env.MONGODB_DB_NAME}"`);
});
// Contro le connessioni lente apposta (slowloris): header entro 20 s, richiesta completa entro 60 s.
server.headersTimeout = 20_000;
server.requestTimeout = 60_000;
server.maxHeadersCount = 100;

// Privacy: ogni ora (e subito all'avvio) si cancellano i dati dei clienti degli ordini oltre i 90 giorni.
const purge = () => anonymizeExpiredOrders()
  .then((n) => { if (n) console.log(`Ordini anonimizzati: ${n}`); })
  .catch((err: Error) => console.error(`Anonimizzazione ordini fallita: ${err.name}`));
void purge();
const purgeTimer = setInterval(purge, 60 * 60 * 1000);
purgeTimer.unref();

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(() => { void disconnectDb().finally(() => process.exit(0)); });
  });
}
