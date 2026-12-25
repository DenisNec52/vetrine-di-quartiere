# Gestione e deploy

Istruzioni operative. Per la presentazione del progetto vedi il [README](../README.md).

## Route

| Frontend | Chi |
|---|---|
| `/` | tutti |
| `/negozio/:slug`, `/negozio/:slug/prodotti/:productSlug` | tutti (404 se lo slug non esiste o la pagina non è pubblicata) |
| `/login` | tutti; se già autenticato porta alla propria area |
| `/admin` | solo admin (altrimenti redirect al login o all'area del proprio ruolo) |
| `/area-proprietario` | solo proprietario, solo il proprio negozio |

API: tutto sotto `/api/v1` (`/auth`, `/public`, `/admin/stores/...`), health check su `/api/health`.

## Avvio in locale

```bash
npm install
cp .env.example .env        # compila MONGODB_URI, JWT_SECRET e Cloudinary (3 variabili o CLOUDINARY_URL)
npm run seed                # dati da seed/*.json nel DB di MONGODB_DB_NAME (idempotente, nessun account)
npm run create-admin        # primo amministratore, vedi "Accessi"
npm run dev:api             # http://localhost:4000
npm run dev:web             # http://localhost:5173  ->  /negozio/macelleria-demo, /login
npm test                    # API (MongoDB in memoria, non tocca Atlas) + frontend
```

## Accessi

- **Primo admin:** da locale, `npm run create-admin` (oppure `npm run create-admin -- --db=vetrine` per la produzione) usa `MONGODB_URI` del `.env` locale e chiede email e password nel terminale, con la password nascosta.
- Se esiste già un account con quell'email esce senza modificare nulla; non legge credenziali da variabili d'ambiente o argomenti e non gira su Render.
- **Password admin dimenticata:** da locale, `npm run reset-admin-password` (con `-- --db=<nome>` come sopra). Stesse regole di `create-admin`: chiede email e nuova password nel terminale. Vale solo per gli admin, riattiva l'account se era disattivato e chiude le sessioni aperte.
- **Tutti gli altri account** (admin e proprietari, ciascuno con il suo negozio), disattivazione, riattivazione e nuove password: dal pannello `/admin` > Utenti. Password di almeno 8 caratteri ovunque.

## Seed

I dati dei negozi stanno in `seed/*.json`, un file per negozio: negozio, contatti, orari, tema, categorie e prodotti. Si modificano lì, senza toccare il codice.

- **Prezzi:** in euro; `null` significa "Prezzo in negozio".
- **Immagini:** solo URL `res.cloudinary.com`, altrimenti `null`. Le foto vere si caricano dal pannello.

| Comando | Cosa fa |
|---|---|
| `npm run seed` | Upsert per slug: rilanciato non crea duplicati. Le foto caricate dal pannello non vengono toccate. |
| `npm run seed -- --reset` | Prima cancella categorie e prodotti dei soli negozi presenti nei file, poi li reinserisce. |
| `npm run seed -- --db=<nome>` | Usa un altro database invece di `MONGODB_DB_NAME`. |
| `npm run seed -- --force` | Obbligatorio se `NODE_ENV=production`; senza, lo script si rifiuta di partire. |

- I file vengono validati prima di collegarsi al DB: con un errore nei dati il DB non viene toccato.
- Il seed gestisce solo negozi, categorie e prodotti: non crea, non modifica e non legge utenti o credenziali. Un file con il campo `owner` viene rifiutato.
- `npm start` non esegue mai il seed.

### Seed automatico a ogni deploy su Render

| Campo su Render | Valore |
|---|---|
| Build Command | `npm install && npm run build && npm run seed:dist -w apps/api -- --force` |
| Start Command | `npm start` |

- **Solo record mancanti:** `seed:dist` gira sempre con `--only-missing`, che crea ciò che manca (es. un negozio o un prodotto nuovo aggiunto ai JSON) e non modifica i record esistenti. Le modifiche fatte dai proprietari nel pannello non vengono mai sovrascritte dal deploy.
- **Mai `--reset`:** `--reset` non è nel comando, e lo script lo rifiuta se combinato con `--only-missing`.
- **Variabili:** il seed usa solo `MONGODB_URI`, `MONGODB_DB_NAME` e `NODE_ENV`; nessuna variabile di credenziali. `--force` serve perché `NODE_ENV=production`.
- **Account:** il deploy non crea né modifica utenti; si gestiscono come descritto in "Accessi".
- **Seed fallito:** la build si ferma e resta online la versione precedente.
- **`NPM_CONFIG_INCLUDE=dev`** (in `render.yaml`): con `NODE_ENV=production`, `npm install` salterebbe TypeScript e Vite, necessari alla build.
- **Modifiche ai JSON** (es. prezzi confermati): non arrivano sui record già esistenti con il deploy. Per applicarle lancia da locale `npm run seed -- --db=vetrine`, che sovrascrive con i valori dei file.

## Sicurezza (in breve)

- **Isolamento dei negozi:** lo `storeId` arriva sempre dal server (dallo slug o dall'utente ricaricato dal DB a ogni richiesta). Negozio altrui o inesistente danno lo stesso 404. Campi come `storeId` nel body vengono rifiutati con 400.
- **Sessioni:**
  - access token JWT di 15 minuti nel cookie `sid`;
  - refresh token di 7 giorni nel cookie `rt`, ruotato a ogni uso e salvato nel DB solo come hash SHA-256;
  - se un refresh token già usato ricompare, tutte le sessioni dell'utente vengono revocate;
  - logout e disattivazione dell'account hanno effetto immediato.
- **Login:**
  - password con argon2id (64 MiB, 3 passaggi);
  - rate limit per IP sui tentativi falliti;
  - blocco di 15 minuti dopo 5 errori sulla stessa email, anche se l'email non esiste (così non si scoprono gli account).
- **Richieste:**
  - controllo Origin su ogni richiesta che modifica dati (anti-CSRF);
  - Zod strict su tutti gli input;
  - chiavi con `$` o `.` rifiutate, `sanitizeFilter` di Mongoose (anti NoSQL injection);
  - helmet, CORS ristretto al dominio Vercel, CSP sul frontend.
- **Immagini:**
  - upload firmato lato server su Cloudinary;
  - solo JPG, PNG e WebP, verificati sui primi byte del file;
  - massimo 4 MB;
  - una cartella per negozio (`vetrine/<storeId>/...`);
  - consegna con `f_auto,q_auto`;
  - nel DB vanno solo URL e `public_id`.
- **Segreti:** solo in `.env` (ignorato da git) o nei pannelli di Render e Vercel. L'API non parte se le variabili non sono valide, e nei log non finiscono mai body, cookie o stringhe di connessione.
