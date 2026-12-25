/**
 * Parti comuni ai comandi da locale sugli account (create-admin, reset-admin-password): controlli
 * sull'ambiente e terminale reale con la password nascosta.
 */
import { createInterface } from 'node:readline/promises';
import { connectDb, disconnectDb } from '../src/db/mongo.js';

export type Io = {
  ask(question: string): Promise<string>;
  askHidden(question: string): Promise<string>;
  log(message: string): void;
};
export type Db = { connect(uri: string, dbName: string): Promise<void>; disconnect(): Promise<void> };
export type CliOptions = { argv: string[]; env: NodeJS.ProcessEnv; isTTY: boolean; io: Io; db?: Db };

export const realDb: Db = { connect: connectDb, disconnect: disconnectDb };

const ALLOWED_ARG = /^--db=[A-Za-z0-9_-]{1,63}$/;

/** Controlli prima di chiedere qualsiasi dato. Restituisce uri e database, oppure null (messaggio già stampato). */
export function checkCliEnv({ argv, env, isTTY, io }: CliOptions): { uri: string; dbName: string } | null {
  if (env.RENDER) {
    io.log('Questo script va usato solo da locale, non su Render.');
    return null;
  }
  const bad = argv.filter((a) => !ALLOWED_ARG.test(a));
  if (bad.length) {
    // Email e password non si passano come argomenti: finirebbero nella cronologia della shell.
    io.log('Unica opzione ammessa: --db=<nome>. Email e password vengono chieste in modo interattivo.');
    return null;
  }
  if (!isTTY) {
    io.log('Serve un terminale interattivo: email e password non si possono passare da pipe o file.');
    return null;
  }
  const uri = env.MONGODB_URI;
  if (!uri || !/^mongodb(\+srv)?:\/\//.test(uri)) {
    io.log('MONGODB_URI mancante o non valida: impostala nel .env locale (mai committato).');
    return null;
  }
  const dbName = argv.find((a) => a.startsWith('--db='))?.slice(5) ?? env.MONGODB_DB_NAME ?? 'vetrine';
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(dbName)) {
    io.log('Nome database non valido.');
    return null;
  }
  return { uri, dbName };
}

export const confirmed = (answer: string) => /^s(i|ì)?$/i.test(answer.trim());

// ---------- Terminale reale ----------
async function ask(question: string) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

/** Legge una riga in modalità raw senza fare eco: nessun carattere della password compare a schermo. */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    stdout.write(question);
    let value = '';
    const finish = () => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
    };
    const onData = (chunk: string) => {
      for (const ch of Array.from(chunk)) {
        if (ch === '\r' || ch === '\n') { finish(); resolve(value); return; }
        if (ch === '\u0003' || ch === '\u0004') { finish(); reject(new Error('Annullato')); return; } // Ctrl+C / Ctrl+D
        if (ch === '\u007f' || ch === '\b') { value = Array.from(value).slice(0, -1).join(''); continue; }
        if (ch >= ' ') value += ch; // altri caratteri di controllo ignorati
      }
    };
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

/** Avvia il comando con il terminale reale e imposta il codice di uscita. */
export function runFromTerminal(run: (opts: CliOptions) => Promise<number>) {
  run({
    argv: process.argv.slice(2),
    env: process.env,
    isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    io: { ask, askHidden, log: (m) => console.log(m) },
  })
    .then((code) => { process.exitCode = code; })
    .catch((err: Error) => {
      // Solo il messaggio: mai lo stack con eventuali dettagli di connessione.
      console.error(`Operazione non riuscita: ${err.message === 'Annullato' ? 'annullata' : 'errore durante il collegamento o la scrittura'}. Nessuna modifica confermata.`);
      process.exitCode = 1;
    });
}
