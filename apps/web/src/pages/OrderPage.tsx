import { useEffect, useState } from 'react';
import { trackVisit } from '../lib/extras';
import { Link, useParams } from 'react-router';
import { api, ApiError } from '../lib/api';
import { useStoreTheme } from '../lib/theme';
import { storePath } from '../lib/routes';
import { isSafeUrl } from '../lib/url';
import { cdnImage } from '../lib/image';
import { telHref } from '../lib/format';
import { noSlotsLabel } from '../lib/hours';
import { UNIT_LABEL, fromBase, toBase } from '../lib/stock';
import { euro } from '../lib/orders';
import type { PublicStoreResponse, Unit } from '../lib/types';
import NotFound from './NotFound';

// Ordine online con ritiro in negozio. Il server ricontrolla tutto (fasce, quote, prodotti): qui si guida
// il cliente e si mostrano solo gli stati di disponibilità, mai le quantità del negozio.

type Availability = 'available' | 'low' | 'soldout' | 'unavailable';
interface OrderingProduct { id: string; name: string; unit: Unit; priceCents: number | null; imageUrl: string | null; imageAlt: string | null; categoryId: string | null }
interface OrderingDay { date: string; closed?: boolean; slots: string[]; availability: Record<string, Availability> }
interface OrderingResponse { slotMinutes: number; privacyNotice: string; products: OrderingProduct[]; days: OrderingDay[] }
interface Confirmation {
  code: string; status: 'received' | 'confirmed'; pickupDate: string; pickupTime: string
  lines: { name: string; unit: Unit; quantity: number; estimateCents: number | null }[]
  estimatedTotalCents: number | null; hasUnpricedLines: boolean
}

// Passo dei pulsanti +/−: un quarto di chilo, un etto, un pezzo.
const STEP: Record<Unit, number> = { kg: 250, etto: 100, pz: 1, conf: 1 };
const AVAILABILITY_LABEL: Record<Availability, string> = {
  available: 'Disponibile', low: 'Ultimi pezzi', soldout: 'Esaurito online', unavailable: 'Non ordinabile online',
};
const orderable = (a: Availability | undefined) => a === 'available' || a === 'low';
const qty = (n: number, unit: Unit) => `${fromBase(n, unit)} ${UNIT_LABEL[unit]}`;
const estimate = (p: OrderingProduct, n: number) =>
  (p.priceCents === null ? null : Math.round((p.priceCents * n) / (p.unit === 'kg' ? 1000 : p.unit === 'etto' ? 100 : 1)));

function dayLabel(iso: string, index: number) {
  if (index === 0) return 'Oggi';
  if (index === 1) return 'Domani';
  return new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
}
const longDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });

function errorText(err: unknown) {
  if (!(err instanceof ApiError)) return 'Connessione non riuscita: controlla la rete e riprova.';
  const issues = (err.details as { issues?: { message: string }[] } | null)?.issues ?? [];
  if (err.status === 400 && issues.length) return issues.map((i) => i.message).join(' · ');
  if (err.status === 429) return err.message;
  return err.message || 'Errore, riprova.';
}

export default function OrderPage() {
  const { slug = '' } = useParams();
  const [store, setStore] = useState<PublicStoreResponse['store'] | null>(null);
  const [data, setData] = useState<OrderingResponse | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'closed' | 'error'>('loading');
  const [reload, setReload] = useState(0);

  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [wantsAccount, setWantsAccount] = useState(false);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [privacy, setPrivacy] = useState(false);
  const [website, setWebsite] = useState(''); // campo esca anti-bot
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Confirmation | null>(null);

  const themeStyle = useStoreTheme(store?.theme);

  useEffect(() => {
    let ignore = false;
    const base = `/api/v1/public/stores/${encodeURIComponent(slug)}`;
    Promise.all([api.get<PublicStoreResponse>(base), api.get<OrderingResponse>(`${base}/ordering`)])
      .then(([s, o]) => {
        if (ignore) return;
        setStore(s.store);
        setData(o);
        setStatus('ready');
        document.title = `Ordina – ${s.store.name}`;
        trackVisit(s.store.slug, 'order');
        // Primo giorno con almeno una fascia libera, se quello scelto non ne ha più.
        setDate((d) => (d && o.days.some((x) => x.date === d && x.slots.length) ? d : o.days.find((x) => x.slots.length)?.date ?? null));
      })
      .catch((err) => {
        if (ignore) return;
        setStatus(err instanceof ApiError && err.status === 404 ? 'closed' : 'error');
      });
    return () => { ignore = true; };
  }, [slug, reload]);

  if (status === 'loading') return <div className="min-h-screen bg-cream motion-safe:animate-pulse" aria-busy="true" />;
  // Negozio inesistente oppure ordini online chiusi: se il negozio esiste si torna alla vetrina.
  if (status === 'closed') return <ClosedOrMissing slug={slug} />;
  if (status === 'error' || !data || !store) {
    return (
      <div className="min-h-screen bg-cream flex flex-col items-center justify-center p-4 text-center">
        <h1 className="font-heading text-3xl mb-4">Si è verificato un errore</h1>
        <button onClick={() => setReload((n) => n + 1)} className="px-6 py-3 bg-anthracite text-white rounded-xl">Riprova</button>
      </div>
    );
  }

  const day = data.days.find((d) => d.date === date) ?? null;
  const availability = (id: string) => day?.availability[id];
  const lines = data.products.filter((p) => (cart[p.id] ?? 0) > 0).map((p) => ({ product: p, quantity: cart[p.id] }));
  const blocked = lines.filter((l) => !orderable(availability(l.product.id)));
  const known = lines.map((l) => estimate(l.product, l.quantity)).filter((x): x is number => x !== null);
  const total = known.reduce((a, b) => a + b, 0);
  const canSend = !!day && !!time && day.slots.includes(time) && lines.length > 0 && blocked.length === 0
    && firstName.trim() !== '' && lastName.trim() !== '' && phone.trim() !== ''
    && (!wantsAccount || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) && privacy && !sending;

  const setQty = (id: string, n: number) => { setCart((c) => ({ ...c, [id]: Math.max(0, n) })); setError(null); };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend || !date) return;
    setSending(true);
    setError(null);
    try {
      const r = await api.post<{ order: Confirmation }>(`/api/v1/public/stores/${encodeURIComponent(slug)}/orders`, {
        customer: { firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim(), note: note.trim() || null },
        ...(wantsAccount ? { accountRequest: { email: email.trim() } } : {}),
        pickupDate: date, pickupTime: time,
        lines: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
        privacyAccepted: true, website,
      });
      setDone(r.order);
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const names = ((err.details as { unavailable?: { name: string }[] }).unavailable ?? []).map((u) => u.name);
        setError(`Non abbastanza disponibilità per: ${names.join(', ')}. Riduci la quantità o scegli un altro giorno.`);
        setReload((n) => n + 1); // aggiorna gli stati di disponibilità
      } else {
        setError(errorText(err));
        if (err instanceof ApiError && err.status === 400) setReload((n) => n + 1); // es. fascia scaduta
      }
    } finally {
      setSending(false);
    }
  };

  const header = (
    <header className="bg-white border-b border-cream-dark">
      <div className="mx-auto max-w-3xl px-4 py-4 flex items-center justify-between gap-4">
        <Link to={storePath(store.slug)} className="text-anthracite-soft hover:text-accent">‹ {store.name}</Link>
        {store.phone && <a href={telHref(store.phone)} className="text-anthracite-soft hover:text-accent">{store.phone}</a>}
      </div>
    </header>
  );

  if (done) {
    return (
      <div style={themeStyle} className="min-h-screen bg-cream font-body text-anthracite">
        {header}
        <main className="mx-auto max-w-3xl px-4 py-10 space-y-6">
          <div role="status" className="bg-white rounded-2xl border border-cream-dark p-6 text-center space-y-3">
            <h1 className="font-heading text-3xl">{done.status === 'confirmed' ? 'Ordine confermato' : 'Ordine inviato'}</h1>
            <p>Il tuo codice da dire al banco:</p>
            <p className="font-mono text-5xl font-bold tracking-[0.3em] text-accent">{done.code}</p>
            <p className="text-lg">Ritiro <strong>{longDate(done.pickupDate)}</strong> alle <strong>{done.pickupTime}</strong></p>
            {done.status === 'received' && (
              <p className="text-anthracite-soft">Il negozio controlla l'ordine e, se serve, ti chiama al numero che hai lasciato.</p>
            )}
          </div>
          <div className="bg-white rounded-2xl border border-cream-dark p-6">
            <h2 className="font-heading text-xl mb-3">Riepilogo</h2>
            <ul className="space-y-1">
              {done.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-4">
                  <span>{l.name}: {qty(l.quantity, l.unit)}</span>
                  <span className="text-anthracite-soft">{l.estimateCents === null ? 'prezzo in negozio' : `~ ${euro(l.estimateCents)}`}</span>
                </li>
              ))}
            </ul>
            {done.estimatedTotalCents !== null && (
              <p className="mt-3 font-bold">Stima: {euro(done.estimatedTotalCents)}{done.hasUnpricedLines ? ' + prodotti a prezzo in negozio' : ''}</p>
            )}
            <p className="mt-2 text-sm text-anthracite-soft">Paghi al ritiro, al banco. Il prezzo finale dipende dal peso.</p>
          </div>
          <Link to={storePath(store.slug)} className="block text-center underline">Torna alla vetrina</Link>
        </main>
      </div>
    );
  }

  const field = 'min-h-12 w-full border border-cream-dark bg-white px-4 rounded-xl';
  return (
    <div style={themeStyle} className="min-h-screen bg-cream font-body text-anthracite pb-16">
      {header}
      <main className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="font-heading text-3xl sm:text-4xl mb-2">Ordina e ritira in negozio</h1>
        <p className="text-anthracite-soft mb-8">Paghi al ritiro. Per i prodotti a peso il prezzo è indicativo: quello finale dipende dal peso.</p>

        <form onSubmit={send} className="space-y-10" noValidate>
          <section aria-labelledby="when" className="space-y-4">
            <h2 id="when" className="font-heading text-2xl">1. Quando ritiri?</h2>
            <div role="group" aria-label="Giorno di ritiro" className="flex flex-wrap gap-2">
              {data.days.map((d, i) => (
                <button key={d.date} type="button" aria-pressed={date === d.date} disabled={!d.slots.length}
                  onClick={() => { setDate(d.date); setTime(''); }}
                  className={`min-h-12 px-4 rounded-xl border capitalize disabled:opacity-40 ${date === d.date ? 'bg-accent text-white border-accent' : 'bg-white border-cream-dark'}`}>
                  {dayLabel(d.date, i)}{!d.slots.length && ` (${noSlotsLabel(d, store.openingHours)})`}
                </button>
              ))}
            </div>
            {day && (
              <fieldset>
                <legend className="mb-2 font-bold">Orario di ritiro</legend>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {day.slots.map((s) => (
                    <label key={s} className={`min-h-12 flex items-center justify-center rounded-xl border cursor-pointer ${time === s ? 'bg-accent text-white border-accent' : 'bg-white border-cream-dark'}`}>
                      <input type="radio" name="slot" value={s} checked={time === s} onChange={() => setTime(s)} className="sr-only" />
                      {s}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {!data.days.some((d) => d.slots.length) && <p>Al momento non ci sono orari di ritiro disponibili: chiama il negozio.</p>}
          </section>

          <section aria-labelledby="what" className="space-y-4">
            <h2 id="what" className="font-heading text-2xl">2. Cosa ordini?</h2>
            {data.products.length === 0 && <p>Nessun prodotto ordinabile online al momento.</p>}
            <ul className="space-y-3">
              {data.products.map((p) => {
                const a = availability(p.id);
                const n = cart[p.id] ?? 0;
                const can = orderable(a);
                return (
                  <li key={p.id} className={`bg-white rounded-2xl border p-3 flex gap-3 items-center ${n > 0 && !can ? 'border-esempio-red' : 'border-cream-dark'}`}>
                    {isSafeUrl(p.imageUrl) && <img src={cdnImage(p.imageUrl!, { w: 128, h: 128 })} width={64} height={64} alt={p.imageAlt ?? ''} className="w-16 h-16 rounded-xl object-cover shrink-0" loading="lazy" decoding="async" />}
                    <div className="flex-1 min-w-0">
                      <p className="font-bold">{p.name}</p>
                      <p className="text-sm text-anthracite-soft">
                        {p.priceCents === null ? 'Prezzo in negozio' : `${euro(p.priceCents)} / ${p.unit}`}
                        {a && <span className={`ml-2 ${a === 'low' ? 'text-accent font-bold' : !can ? 'text-esempio-red' : ''}`}>· {AVAILABILITY_LABEL[a]}</span>}
                      </p>
                    </div>
                    {(can || n > 0) && (
                      <QtyStepper product={p} value={n} disabled={!can} onChange={(v) => setQty(p.id, v)} />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="who" className="space-y-4">
            <h2 id="who" className="font-heading text-2xl">3. I tuoi dati</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="o-first" className="block mb-1 font-bold">Nome</label>
                <input id="o-first" required autoComplete="given-name" maxLength={40} value={firstName} onChange={(e) => setFirstName(e.target.value)} className={field} />
              </div>
              <div>
                <label htmlFor="o-last" className="block mb-1 font-bold">Cognome</label>
                <input id="o-last" required autoComplete="family-name" maxLength={40} value={lastName} onChange={(e) => setLastName(e.target.value)} className={field} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="o-phone" className="block mb-1 font-bold">Telefono</label>
                <input id="o-phone" required type="tel" autoComplete="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} className={field} />
              </div>
            </div>
            <div>
              <label htmlFor="o-note" className="block mb-1 font-bold">Nota per il negozio (facoltativa)</label>
              <textarea id="o-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} py-3`} placeholder="Es. tagliata sottile" />
            </div>
            <div className="bg-white rounded-xl border border-cream-dark p-4 space-y-3">
              <label className="flex items-start gap-3 cursor-pointer">
                <input type="checkbox" checked={wantsAccount} onChange={(e) => setWantsAccount(e.target.checked)} className="mt-1 w-5 h-5" />
                <span><strong>Vorrei un account cliente</strong> <span className="text-anthracite-soft">(facoltativo)</span><br />
                  <span className="text-sm text-anthracite-soft">Il negozio ti contatterà via email per crearlo.</span></span>
              </label>
              {wantsAccount && (
                <div>
                  <label htmlFor="o-email" className="block mb-1 font-bold">Email</label>
                  <input id="o-email" type="email" required autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
                </div>
              )}
            </div>
            {/* Campo esca: nascosto alle persone e ai lettori di schermo, i bot lo compilano. */}
            <div aria-hidden="true" className="absolute -left-[10000px] w-px h-px overflow-hidden">
              <label htmlFor="o-website">Sito web</label>
              <input id="o-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </div>
            <details className="bg-white rounded-xl border border-cream-dark p-4">
              <summary className="cursor-pointer font-bold">Informativa sul trattamento dei dati</summary>
              <p className="mt-2 text-sm whitespace-pre-line">{data.privacyNotice}</p>
            </details>
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} className="mt-1 w-5 h-5" />
              <span>Ho letto l'informativa e acconsento al trattamento dei miei dati per gestire l'ordine.</span>
            </label>
          </section>

          <section aria-labelledby="summary" className="bg-white rounded-2xl border border-cream-dark p-5 space-y-3">
            <h2 id="summary" className="font-heading text-2xl">Riepilogo</h2>
            {lines.length === 0 ? <p className="text-anthracite-soft">Il carrello è vuoto.</p> : (
              <ul className="space-y-1">
                {lines.map((l) => {
                  const est = estimate(l.product, l.quantity);
                  return (
                    <li key={l.product.id} className="flex justify-between gap-4">
                      <span>{l.product.name}: {qty(l.quantity, l.product.unit)}</span>
                      <span className="text-anthracite-soft">{est === null ? 'prezzo in negozio' : `~ ${euro(est)}`}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            {known.length > 0 && <p className="font-bold">Stima: {euro(total)}{known.length < lines.length ? ' + prodotti a prezzo in negozio' : ''}</p>}
            {day && time && <p>Ritiro: <strong className="capitalize">{longDate(day.date)}</strong> alle <strong>{time}</strong></p>}
            {blocked.length > 0 && <p className="text-esempio-red">Non ordinabili per il giorno scelto: {blocked.map((b) => b.product.name).join(', ')}. Toglili o cambia giorno.</p>}
            {error && <p role="alert" className="text-esempio-red">{error}</p>}
            <button type="submit" disabled={!canSend}
              className="w-full min-h-14 bg-accent text-white rounded-full text-lg font-semibold disabled:opacity-50">
              {sending ? 'Invio…' : 'Invia ordine'}
            </button>
            {!canSend && !sending && (
              <p className="text-sm text-anthracite-soft">
                Per inviare: {[!time && 'scegli l\'orario', lines.length === 0 && 'aggiungi almeno un prodotto', !firstName.trim() && 'scrivi il nome', !lastName.trim() && 'scrivi il cognome', !phone.trim() && 'scrivi il telefono', wantsAccount && !email.trim() && 'scrivi l\'email', !privacy && 'accetta l\'informativa'].filter(Boolean).join(', ') || 'controlla i dati inseriti'}.
              </p>
            )}
          </section>
        </form>
      </main>
    </div>
  );
}

function QtyStepper({ product, value, disabled, onChange }: { product: OrderingProduct; value: number; disabled: boolean; onChange: (n: number) => void }) {
  const step = STEP[product.unit];
  const [text, setText] = useState(value ? fromBase(value, product.unit) : '');
  const [prev, setPrev] = useState(value);
  // Allinea il testo quando il valore cambia dai pulsanti.
  if (prev !== value) {
    setPrev(value);
    setText(value ? fromBase(value, product.unit) : '');
  }
  const label = UNIT_LABEL[product.unit];
  return (
    <div className="flex items-center gap-1 shrink-0">
      <button type="button" aria-label={`Meno ${product.name}`} disabled={value === 0}
        onClick={() => onChange(Math.max(0, value - step))} className="min-h-11 min-w-11 rounded-full border border-cream-dark text-xl disabled:opacity-30">−</button>
      <label className="sr-only" htmlFor={`q-${product.id}`}>Quantità di {product.name} in {label}</label>
      <input id={`q-${product.id}`} inputMode="decimal" value={text} placeholder="0"
        onChange={(e) => {
          setText(e.target.value);
          const n = e.target.value.trim() === '' ? 0 : toBase(e.target.value, product.unit);
          if (n !== null) onChange(n);
        }}
        className="w-16 min-h-11 text-center border border-cream-dark rounded-xl" />
      <span className="w-8 text-sm text-anthracite-soft">{label}</span>
      <button type="button" aria-label={`Più ${product.name}`} disabled={disabled}
        onClick={() => onChange(value + step)} className="min-h-11 min-w-11 rounded-full bg-accent text-white text-xl disabled:opacity-30">+</button>
    </div>
  );
}

function Closed({ slug }: { slug: string }) {
  return (
    <div className="min-h-screen bg-cream flex flex-col items-center justify-center p-4 text-center">
      <h1 className="font-heading text-3xl mb-4">Ordini online non disponibili</h1>
      <p className="text-anthracite-soft mb-8">Questo negozio al momento non accetta ordini online. Puoi ordinare per telefono o in negozio.</p>
      <Link to={storePath(slug)} className="px-6 py-3 bg-anthracite text-white rounded-xl">Torna alla vetrina</Link>
    </div>
  );
}

// 404 sull'ordinazione: se la vetrina esiste gli ordini sono chiusi, altrimenti il negozio non esiste.
function ClosedOrMissing({ slug }: { slug: string }) {
  const [exists, setExists] = useState<boolean | null>(null);
  useEffect(() => {
    let ignore = false;
    api.get(`/api/v1/public/stores/${encodeURIComponent(slug)}`)
      .then(() => { if (!ignore) setExists(true); })
      .catch(() => { if (!ignore) setExists(false); });
    return () => { ignore = true; };
  }, [slug]);
  if (exists === null) return <div className="min-h-screen bg-cream" aria-busy="true" />;
  return exists ? <Closed slug={slug} /> : <NotFound />;
}
