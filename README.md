# Vetrine di quartiere

Piattaforma web multi-negozio: ogni attività ha la sua vetrina pubblica con catalogo e ordini per il ritiro, e un'area riservata per gestirla.

*Multi-tenant storefront platform for local shops: React, TypeScript, Express 5, MongoDB.*

**[Prova la demo](https://macelleria-vetrine-web.vercel.app/negozio/macelleria-demo)** · negozio, prezzi e contatti inventati. Il server gratuito si addormenta: la prima apertura può richiedere circa mezzo minuto.

![Vetrina del negozio dimostrativo](docs/img/vetrina.jpg)

## Cosa fa

| Chi | Cosa può fare |
|---|---|
| Cliente | Sfoglia i prodotti, vede orari e offerte, ordina per il ritiro |
| Proprietario | Gestisce prodotti, foto, disponibilità, ordini, chiusure e statistiche del proprio negozio |
| Amministratore | Crea negozi e account, gestisce gli accessi |

## Scelte tecniche

- **Ordini senza sovrapposizioni.** Ogni prodotto ha una quota giornaliera, separata tra telefono e online. Ordine e quota si aggiornano nella stessa transazione, così due clienti non possono prendere l'ultimo pezzo ([`orders.ts`](apps/api/src/lib/orders.ts)).
- **Negozi isolati.** Il negozio lo stabilisce sempre il server, mai il browser. Un negozio altrui e uno inesistente danno lo stesso errore 404.
- **Sessioni revocabili.** Il token di rinnovo cambia a ogni uso: se ne ricompare uno già usato, tutte le sessioni dell'utente vengono chiuse.
- **Cookie di prima parte.** Il sito inoltra le chiamate `/api` al server, quindi l'accesso funziona anche su Safari.
- **SEO.** Sitemap, dati strutturati e anteprime per i motori di ricerca e le chat.

## Tecnologie

| Parte | Stack |
|---|---|
| Sito | React, TypeScript, Vite, Tailwind 4, Zustand |
| API | Node.js, Express 5, TypeScript, Zod |
| Dati e immagini | MongoDB con Mongoose, Cloudinary |
| Test | Vitest, MongoDB in memoria |
| Online | Vercel (sito), Render (API) |

## Avvio in locale

Servono Node.js 22 o superiore, un MongoDB con replica set (per esempio Atlas) e un account Cloudinary.

```bash
npm install
cp .env.example .env     # compila MONGODB_URI, JWT_SECRET e Cloudinary
npm run seed             # negozio dimostrativo
npm run create-admin     # primo amministratore
npm run dev:api          # in un terminale: http://localhost:4000
npm run dev:web          # in un altro: http://localhost:5173
```

Route, accessi, seed, deploy e dettagli di sicurezza sono in [docs/GESTIONE.md](docs/GESTIONE.md).

## Test

```bash
npm test                 # 218 test: 173 API, 45 sito
```

I test dell'API usano un database in memoria e coprono anche isolamento dei negozi, sessioni, limiti di richieste e ordini.

## Come è stato sviluppato

Progetto personale realizzato con agenti AI: ho definito requisiti e criteri di accettazione, diviso il lavoro tra i modelli e verificato i risultati con revisioni e test automatici.

Le foto della demo vengono da Wikimedia Commons: [autori e licenze](https://macelleria-vetrine-web.vercel.app/demo/crediti.html).
