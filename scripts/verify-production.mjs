#!/usr/bin/env node
/**
 * Verifica in produzione (passando dal dominio Vercel, come un browser):
 *   node --env-file=.env scripts/verify-production.mjs https://macelleria-vetrine-web.vercel.app [https://<api>.onrender.com]
 * Usa gli account SEED_* di .env. Non stampa mai password, cookie o token.
 * Carica e poi rimuove una copertina di prova sul Negozio Test (verifica Cloudinary).
 */
const BASE = (process.argv[2] ?? '').replace(/\/$/, '');
const DIRECT = (process.argv[3] ?? '').replace(/\/$/, '');
if (!BASE.startsWith('https://') && !BASE.startsWith('http://localhost')) { console.error('Uso: node --env-file=.env scripts/verify-production.mjs https://<web>.vercel.app [https://<api>.onrender.com]'); process.exit(2); }
const env = process.env;
const results = [];
const check = (area, what, who, expected, got, ok) => results.push({ area, what, who, expected, got: String(got), ok: Boolean(ok) });

// PNG 1x1 valido: Cloudinary deve poterlo decodificare.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function cookiesFrom(res) {
  return res.headers.getSetCookie().map((c) => ({ raw: c, name: c.split('=')[0], value: c.split(';')[0].split('=').slice(1).join('=') }));
}
async function call(path, { method = 'GET', cookie, body, origin = BASE, form } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (method !== 'GET') headers.origin = origin;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`${BASE}${path}`, { method, headers, body: payload, redirect: 'manual' });
  let json = null;
  try { json = await res.clone().json(); } catch { /* non JSON */ }
  return { res, status: res.status, json };
}
async function login(email, password) {
  const r = await call('/api/v1/auth/login', { method: 'POST', body: { email, password } });
  const jar = cookiesFrom(r.res);
  const sid = jar.find((c) => c.name === 'sid');
  const rt = jar.find((c) => c.name === 'rt');
  return { ...r, sid, rt, cookie: sid ? `sid=${sid.value}` : '' };
}

// --- Frontend (fallback SPA: un refresh su qualunque route non deve dare 404) ---
for (const p of ['/', '/login', '/admin', '/area-proprietario', '/negozio/macelleria-demo', '/negozio/macelleria-demo/prodotti/fiorentina-di-bovino', '/negozio/non-esiste']) {
  const r = await fetch(`${BASE}${p}`);
  const html = await r.text();
  check('Frontend', `GET ${p}`, 'tutti', '200 SPA', r.status, r.status === 200 && html.includes('id="root"'));
}

// --- API pubblica e health ---
const health = await call('/api/health');
check('API', 'GET /api/health (via proxy Vercel)', 'tutti', '200 ok', health.status, health.status === 200 && health.json?.ok);
const pub = await call('/api/v1/public/stores/macelleria-demo');
check('API', 'GET /api/v1/public/stores/macelleria-demo', 'tutti', '200, 33 prodotti', `${pub.status}, ${pub.json?.products?.length}`, pub.status === 200 && pub.json?.products?.length === 33);
const pubTest = await call('/api/v1/public/stores/negozio-test');
const leak = (pub.json?.products ?? []).some((p) => p.name === 'Prodotto Test');
check('API', 'Vetrina mostra solo i propri prodotti', 'tutti', 'nessun prodotto di altri negozi', leak ? 'LEAK' : 'ok', !leak);
check('API', 'Vetrine ritirate non più pubbliche', 'tutti', '404', pubTest.status, pubTest.status === 404);
const unknown = await call('/api/v1/public/stores/non-esiste');
check('API', 'GET /api/v1/public/stores/non-esiste', 'tutti', '404', unknown.status, unknown.status === 404);
const product = await call('/api/v1/public/stores/macelleria-demo/products/fiorentina-di-bovino');
check('API', 'GET .../products/fiorentina-di-bovino (pubblicata)', 'tutti', '200', product.status, product.status === 200);
const hidden = await call('/api/v1/public/stores/macelleria-demo/products/prosciutto-crudo');
check('API', 'GET .../products/prosciutto-crudo (non pubblicata)', 'tutti', '404', hidden.status, hidden.status === 404);

// --- Senza login ---
const anon = await call('/api/v1/admin/stores');
check('Auth', 'GET /api/v1/admin/stores senza login', 'anonimo', '401', anon.status, anon.status === 401);
const csrf = await call('/api/v1/auth/login', { method: 'POST', origin: 'https://evil.example', body: { email: 'x@y.it', password: 'x' } });
check('Auth', 'POST login da Origin estranea (CSRF)', 'anonimo', '403', csrf.status, csrf.status === 403);

// --- Admin ---
const admin = await login(env.SEED_ADMIN_EMAIL, env.SEED_ADMIN_PASSWORD);
check('Auth', 'Login admin', 'admin', '200', admin.status, admin.status === 200 && admin.json?.user?.role === 'admin');
for (const c of [admin.sid, admin.rt]) {
  if (!c) { check('Cookie', 'cookie presente', 'admin', 'sid e rt', 'mancante', false); continue; }
  const flags = ['HttpOnly', 'Secure', 'SameSite=Lax'].filter((f) => new RegExp(f, 'i').test(c.raw));
  const firstParty = !/;\s*domain=/i.test(c.raw);
  check('Cookie', `${c.name}: HttpOnly, Secure, SameSite=Lax, di prima parte (nessun Domain)`, 'admin',
    'tutti i flag', `${flags.join(', ')}${firstParty ? ', host-only' : ', Domain!'}`, flags.length === 3 && firstParty);
}
const adminStores = await call('/api/v1/admin/stores', { cookie: admin.cookie });
const slugs = (adminStores.json?.stores ?? []).map((s) => s.slug).sort();
check('Ruoli', 'GET /api/v1/admin/stores', 'admin', 'tutti i negozi', slugs.join(', '), adminStores.status === 200 && slugs.length >= 2);
const esempio = adminStores.json?.stores?.find((s) => s.slug === 'macelleria-demo');
const testStore = adminStores.json?.stores?.find((s) => s.slug === 'negozio-test');

// --- Proprietario (Negozio Test) contro la Macelleria Demo ---
const owner = await login(env.SEED_TEST_OWNER_EMAIL, env.SEED_TEST_OWNER_PASSWORD);
check('Auth', 'Login proprietario (Negozio Test)', 'proprietario', '200', owner.status, owner.status === 200 && owner.json?.user?.role === 'shop_owner');
const ownStores = await call('/api/v1/admin/stores', { cookie: owner.cookie });
check('Ruoli', 'GET /api/v1/admin/stores', 'proprietario', 'solo negozio-test', (ownStores.json?.stores ?? []).map((s) => s.slug).join(', '),
  ownStores.status === 200 && ownStores.json?.stores?.length === 1 && ownStores.json.stores[0].slug === 'negozio-test');
if (esempio) {
  const attacks = [
    ['PATCH /stores/<esempio> (descrizione)', '/api/v1/admin/stores/' + esempio.id, 'PATCH', { description: 'hacked' }],
    ['PATCH /stores/<esempio>/theme', `/api/v1/admin/stores/${esempio.id}/theme`, 'PATCH', { accentColor: '#2b2b2e' }],
    ['POST /stores/<esempio>/products', `/api/v1/admin/stores/${esempio.id}/products`, 'POST', { name: 'Intruso' }],
    ['GET /stores/<esempio>/products', `/api/v1/admin/stores/${esempio.id}/products`, 'GET', undefined],
  ];
  for (const [label, path, method, body] of attacks) {
    const r = await call(path, { method, body, cookie: owner.cookie });
    check('IDOR', label, 'proprietario altrui', '404', r.status, r.status === 404);
  }
  const form = new FormData();
  form.append('file', new Blob([PNG], { type: 'image/png' }), 'x.png');
  const up = await call(`/api/v1/admin/stores/${esempio.id}/cover`, { method: 'POST', cookie: owner.cookie, form });
  check('IDOR', 'POST /stores/<esempio>/cover (upload)', 'proprietario altrui', '404', up.status, up.status === 404);
  const after = await call('/api/v1/public/stores/macelleria-demo');
  check('IDOR', 'Dati della Macelleria Demo invariati', 'tutti', 'descrizione e colore originali',
    after.json?.store?.description === 'hacked' ? 'MODIFICATI' : 'invariati', after.json?.store?.description !== 'hacked' && after.json?.store?.theme?.accentColor === '#7a1f1f');
}
const forbidden = await call('/api/v1/admin/stores', { method: 'POST', cookie: owner.cookie, body: { name: 'X', slug: 'x-nuovo' } });
check('Ruoli', 'POST /api/v1/admin/stores (crea negozio)', 'proprietario', '403', forbidden.status, forbidden.status === 403);

// --- Upload Cloudinary sul proprio negozio, poi rimozione ---
if (testStore) {
  const form = new FormData();
  form.append('file', new Blob([PNG], { type: 'image/png' }), 'prova.png');
  const up = await call(`/api/v1/admin/stores/${testStore.id}/cover`, { method: 'POST', cookie: owner.cookie, form });
  const url = up.json?.store?.heroImageUrl ?? '';
  check('Upload', 'POST /stores/<proprio>/cover (PNG)', 'proprietario', '201, URL Cloudinary f_auto,q_auto, cartella del negozio', `${up.status} ${url.replace(/^(https:\/\/[^/]+\/).*$/, '$1…')}`,
    up.status === 201 && /^https:\/\/res\.cloudinary\.com\/.*f_auto.*q_auto/.test(url) && up.json?.store?.heroImagePublicId?.startsWith(`vetrine/${testStore.id}/`));
  if (up.status === 201) {
    const img = await fetch(url);
    check('Upload', 'Immagine raggiungibile su Cloudinary', 'tutti', '200 image/*', `${img.status} ${img.headers.get('content-type')}`, img.ok && /^image\//.test(img.headers.get('content-type') ?? ''));
  }
  const bad = new FormData();
  bad.append('file', new Blob(['<svg onload="alert(1)"/>'], { type: 'image/jpeg' }), 'x.jpg');
  const rej = await call(`/api/v1/admin/stores/${testStore.id}/cover`, { method: 'POST', cookie: owner.cookie, form: bad });
  check('Upload', 'SVG travestito da JPG', 'proprietario', '415', rej.status, rej.status === 415);
  const del = await call(`/api/v1/admin/stores/${testStore.id}/cover`, { method: 'DELETE', cookie: owner.cookie });
  check('Upload', 'DELETE /stores/<proprio>/cover (pulizia)', 'proprietario', '200', del.status, del.status === 200 && del.json?.store?.heroImageUrl === null);
}

// --- Refresh token: rotazione e logout ---
if (owner.rt) {
  const r1 = await call('/api/v1/auth/refresh', { method: 'POST', cookie: `rt=${owner.rt.value}` });
  const newRt = cookiesFrom(r1.res).find((c) => c.name === 'rt');
  check('Sessione', 'POST /api/v1/auth/refresh', 'proprietario', '200 + nuovo refresh token', `${r1.status}${newRt && newRt.value !== owner.rt.value ? ' ruotato' : ''}`, r1.status === 200 && newRt && newRt.value !== owner.rt.value);
  const newSid = cookiesFrom(r1.res).find((c) => c.name === 'sid');
  const out = await call('/api/v1/auth/logout', { method: 'POST', cookie: `sid=${newSid?.value}; rt=${newRt?.value}` });
  const me = await call('/api/v1/auth/me', { cookie: `sid=${newSid?.value}` });
  check('Sessione', 'Logout revoca subito la sessione', 'proprietario', '204, poi /me 401', `${out.status}, ${me.status}`, out.status === 204 && me.status === 401);
}
await call('/api/v1/auth/logout', { method: 'POST', cookie: admin.cookie });

// --- IP reale dietro il proxy: lo stesso client deve consumare lo stesso contatore di rate limit ---
if (DIRECT) {
  const remaining = (res) => Number(/r=(\d+)/.exec(res.headers.get('ratelimit') ?? '')?.[1]);
  const a = await fetch(`${BASE}/api/v1/public/stores/macelleria-demo`);
  const b = await fetch(`${DIRECT}/api/v1/public/stores/macelleria-demo`);
  const c = await fetch(`${BASE}/api/v1/public/stores/macelleria-demo`);
  const ra = remaining(a), rb = remaining(b), rc = remaining(c);
  check('Proxy', 'Rate limit per IP reale (via Vercel e diretto)', 'tutti', 'contatore unico per client', `${ra} → ${rb} → ${rc}`, rb === ra - 1 && rc === rb - 1);
}

// --- Report ---
const pad = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s.padEnd(n));
console.log(`\nVerifica produzione su ${BASE}\n`);
console.log(`| Esito | Area | Verifica | Chi | Atteso | Ottenuto |\n|---|---|---|---|---|---|`);
for (const r of results) console.log(`| ${r.ok ? 'OK' : 'KO'} | ${r.area} | ${r.what} | ${r.who} | ${r.expected} | ${pad(r.got, 60)} |`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} verifiche superate.`);
process.exitCode = failed ? 1 : 0;
