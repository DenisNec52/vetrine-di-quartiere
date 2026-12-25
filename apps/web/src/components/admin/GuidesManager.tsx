import { useEffect, useState } from 'react'
import { api, ApiError } from '../../lib/api'
import { guidePath } from '../../lib/routes'
import type { Category, Guide, GuideTexts, GuidesResponse, MeatType, ProductDetail } from '../../lib/types'
import ImageUpload from './ImageUpload'

// Guide alle carni: una per categoria. Si parte dai testi di esempio (bozza); per pubblicare vanno riscritti,
// lo controlla anche il server. Gli allergeni non si scrivono qui: si calcolano dai prodotti della categoria.

interface Props { storeId: string; storeSlug: string }

type Draft = GuideTexts & { meatType: MeatType; recommendedProductIds: string[]; published: boolean }

const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
const FIELDS: { key: keyof GuideTexts; label: string; rows: number; max: number }[] = [
  { key: 'intro', label: 'Introduzione', rows: 4, max: 2000 },
  { key: 'storage', label: 'Conservazione', rows: 3, max: 1500 },
  { key: 'cookingName', label: 'Metodo di cottura (nome)', rows: 1, max: 80 },
  { key: 'cookingText', label: 'Metodo di cottura (spiegazione)', rows: 4, max: 2000 },
]

export default function GuidesManager({ storeId, storeSlug }: Props) {
  const [data, setData] = useState<GuidesResponse | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [products, setProducts] = useState<ProductDetail[]>([])
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)

  useEffect(() => {
    let ignore = false
    const base = `/api/v1/admin/stores/${storeId}`
    Promise.all([
      api.get<GuidesResponse>(`${base}/guides`),
      api.get<{ categories: Category[] }>(`${base}/categories`),
      api.get<{ products: ProductDetail[] }>(`${base}/products`),
    ]).then(([g, c, p]) => {
      if (ignore) return
      setData(g); setCategories(c.categories); setProducts(p.products)
    }).catch((e) => { if (!ignore) setError(e instanceof ApiError ? e.message : 'Errore di caricamento') })
    return () => { ignore = true }
  }, [storeId])

  if (error) return <p role="alert" className="text-red-700">{error}</p>
  if (!data) return <p>Caricamento…</p>

  const guideOf = (categoryId: string) => data.guides.find((g) => g.categoryId === categoryId)
  const replaceGuide = (guide: Guide | null, categoryId: string) =>
    setData({ ...data, guides: [...data.guides.filter((g) => g.categoryId !== categoryId), ...(guide ? [guide] : [])] })

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold">Guide alle carni</h2>
        <p className="text-anthracite-soft">
          Una pagina per ogni carne, con introduzione, conservazione, un metodo di cottura e i tagli consigliati.
          Gli allergeni si calcolano da soli dai prodotti della categoria: ricordati di spuntare "Allergeni verificati" su ogni prodotto.
        </p>
      </div>
      {categories.length === 0 && <p>Crea prima le categorie (per esempio Bovino, Suino, Pollame).</p>}
      <ul className="space-y-3">
        {categories.map((cat) => {
          const guide = guideOf(cat.id)
          const open = openId === cat.id
          return (
            <li key={cat.id} className="rounded-2xl border border-cream-dark bg-white">
              <button type="button" onClick={() => setOpenId(open ? null : cat.id)} aria-expanded={open}
                className="flex w-full min-h-11 items-center justify-between gap-4 px-5 py-3 text-left cursor-pointer">
                <span className="font-bold">{cat.name}</span>
                <span className={`rounded-full px-3 py-1 text-sm font-bold ${
                  !guide ? 'bg-cream text-anthracite-soft' : guide.published ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}`}>
                  {!guide ? 'Nessuna guida' : guide.published ? 'Pubblicata' : 'Bozza'}
                </span>
              </button>
              {open && (
                <GuideEditor key={cat.id} storeId={storeId} storeSlug={storeSlug} category={cat} guide={guide ?? null}
                  templates={data.templates} meatTypes={data.meatTypes}
                  products={products.filter((p) => p.categoryId === cat.id)}
                  onChange={(g) => replaceGuide(g, cat.id)} />
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

interface EditorProps {
  storeId: string; storeSlug: string; category: Category; guide: Guide | null
  templates: GuidesResponse['templates']; meatTypes: GuidesResponse['meatTypes']
  products: ProductDetail[]; onChange(g: Guide | null): void
}

function GuideEditor({ storeId, storeSlug, category, guide, templates, meatTypes, products, onChange }: EditorProps) {
  const url = `/api/v1/admin/stores/${storeId}/guides/${category.id}`
  const [draft, setDraft] = useState<Draft | null>(() => guide ? {
    meatType: guide.meatType, intro: guide.intro, storage: guide.storage, cookingName: guide.cookingName,
    cookingText: guide.cookingText, recommendedProductIds: guide.recommendedProductIds, published: guide.published,
  } : null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const start = (meatType: MeatType) =>
    setDraft({ meatType, ...templates[meatType], recommendedProductIds: [], published: false })

  if (!draft) {
    return (
      <div className="border-t border-cream-dark px-5 py-4">
        <label className="block text-sm font-bold mb-1.5" htmlFor={`meat-${category.id}`}>Che carne è questa categoria?</label>
        <select id={`meat-${category.id}`} defaultValue="" onChange={(e) => e.target.value && start(e.target.value as MeatType)}
          className="w-full max-w-xs bg-white border border-cream-dark rounded-xl px-4 py-2.5">
          <option value="">Scegli…</option>
          {meatTypes.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <p className="mt-2 text-sm text-anthracite-soft">Le guide sono solo per le carni. Partirai da un testo di esempio da riscrivere.</p>
      </div>
    )
  }

  // Testo di esempio di qualsiasi carne (cambiare tipo non basta): stessa regola del server.
  const isExample = (k: keyof GuideTexts) =>
    k !== 'cookingName' && Object.values(templates).some((t) => norm(t[k]) === norm(draft[k]))
  const examples = FIELDS.filter((f) => isExample(f.key) || !norm(draft[f.key]))

  const save = async (published: boolean) => {
    setSaving(true); setMessage(null)
    try {
      const res = await api.put<{ guide: Guide }>(url, { ...draft, published })
      setDraft({ ...draft, published })
      onChange(res.guide)
      setMessage({ ok: true, text: published ? 'Guida pubblicata.' : 'Bozza salvata: in vetrina non si vede.' })
    } catch (e) {
      setMessage({ ok: false, text: e instanceof ApiError ? e.message : 'Salvataggio non riuscito' })
    } finally { setSaving(false) }
  }

  const remove = async () => {
    if (!guide) { setDraft(null); return }
    if (!window.confirm(`Eliminare la guida di ${category.name}?`)) return
    setSaving(true)
    try { await api.del(url); onChange(null); setDraft(null) }
    catch (e) { setMessage({ ok: false, text: e instanceof ApiError ? e.message : 'Eliminazione non riuscita' }) }
    finally { setSaving(false) }
  }

  const toggleProduct = (id: string, on: boolean) => setDraft({
    ...draft, recommendedProductIds: on ? [...draft.recommendedProductIds, id] : draft.recommendedProductIds.filter((p) => p !== id),
  })
  const unverified = products.filter((p) => !p.allergensVerified)

  return (
    <div className="border-t border-cream-dark px-5 py-4 space-y-4">
      <div role="note" className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
        <strong>Attenzione:</strong> tempi e temperature di cottura sono responsabilità del negozio. Controllali prima di pubblicare:
        pollame, carni macinate e salsicce vanno sempre cotti fino al centro.
      </div>

      <label className="block">
        <span className="block text-sm font-bold mb-1.5">Tipo di carne</span>
        <select value={draft.meatType} onChange={(e) => setDraft({ ...draft, meatType: e.target.value as MeatType })}
          className="w-full max-w-xs bg-white border border-cream-dark rounded-xl px-4 py-2.5">
          {meatTypes.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>

      {FIELDS.map((f) => (
        <label key={f.key} className="block">
          <span className="flex flex-wrap items-center gap-2 text-sm font-bold mb-1.5">
            {f.label}
            {isExample(f.key) && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">testo di esempio: riscrivilo</span>}
          </span>
          {f.rows === 1 ? (
            <input value={draft[f.key]} maxLength={f.max} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
              className="w-full bg-white border border-cream-dark rounded-xl px-4 py-2.5" />
          ) : (
            <textarea value={draft[f.key]} rows={f.rows} maxLength={f.max} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
              className="w-full bg-white border border-cream-dark rounded-xl px-4 py-2.5" />
          )}
        </label>
      ))}

      <fieldset>
        <legend className="text-sm font-bold mb-1.5">Tagli consigliati per questo metodo</legend>
        {products.length === 0 ? <p className="text-sm text-anthracite-soft">Nessun prodotto in questa categoria.</p> : (
          <div className="grid gap-2 sm:grid-cols-2">
            {products.map((p) => (
              <label key={p.id} className="flex items-center gap-2">
                <input type="checkbox" checked={draft.recommendedProductIds.includes(p.id)}
                  onChange={(e) => toggleProduct(p.id, e.target.checked)} className="h-4 w-4" />
                <span>{p.name}</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>

      {unverified.length > 0 && (
        <p className="text-sm text-anthracite-soft">
          Allergeni non ancora verificati: {unverified.map((p) => p.name).join(', ')}. Finché non li verifichi, la pagina dirà
          "Dati sugli allergeni incompleti: chiedi al banco" (si sistema in Prodotti → modifica → "Allergeni verificati").
        </p>
      )}

      {guide && (
        <ImageUpload label="Foto della guida (facoltativa)" currentUrl={guide.imageUrl}
          uploadPath={`${url}/image`} deletePath={`${url}/image`}
          onUploaded={(r) => onChange((r as { guide: Guide }).guide)} onRemoved={(r) => onChange((r as { guide: Guide }).guide)} />
      )}
      {!guide && <p className="text-sm text-anthracite-soft">La foto si può aggiungere dopo aver salvato la prima volta.</p>}

      {examples.length > 0 && (
        <p className="text-sm text-amber-900">Per pubblicare riscrivi con parole tue: {examples.map((f) => f.label).join(', ')}.</p>
      )}
      {message && <p role="status" className={message.ok ? 'text-green-800' : 'text-red-700'}>{message.text}</p>}

      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={saving} onClick={() => save(false)}
          className="min-h-11 px-5 rounded-full border border-anthracite font-bold disabled:opacity-60 cursor-pointer">
          {draft.published ? 'Togli dalla vetrina (bozza)' : 'Salva bozza'}
        </button>
        <button type="button" disabled={saving || examples.length > 0} onClick={() => save(true)}
          className="min-h-11 px-5 rounded-full bg-esempio-red text-white font-bold disabled:opacity-60 cursor-pointer">
          {draft.published ? 'Salva e pubblica' : 'Pubblica'}
        </button>
        <button type="button" disabled={saving} onClick={remove} className="min-h-11 px-5 text-red-700 font-bold cursor-pointer">
          Elimina guida
        </button>
        {guide?.published && (
          <a href={guidePath(storeSlug, category.slug)} target="_blank" rel="noreferrer" className="min-h-11 inline-flex items-center px-2 underline">
            Vedi in vetrina
          </a>
        )}
      </div>
    </div>
  )
}
