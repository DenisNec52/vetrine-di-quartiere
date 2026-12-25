import React, { useState } from 'react';
import { api, ApiError } from '../../lib/api';
import type { Store, StoreTheme, ThemeSections, FontPairId } from '../../lib/types';
import { FONT_PAIRS, FONT_PAIR_IDS, isAccentValid } from '../../lib/catalog';
import { useStoreTheme } from '../../lib/theme';
import ImageUpload from './ImageUpload';
import { storePath } from '../../lib/routes';

interface ThemeEditorProps {
  store: Store;
  onSaved(store: Store): void;
}

const ThemeEditor: React.FC<ThemeEditorProps> = ({ store, onSaved }) => {
  const [fontPair, setFontPair] = useState<FontPairId>(store.theme.fontPair);
  const [accentColor, setAccentColor] = useState<string>(store.theme.accentColor);
  const [tagline, setTagline] = useState<string | null>(store.theme.tagline);
  const [about, setAbout] = useState<string | null>(store.theme.about);
  const [sections, setSections] = useState<ThemeSections>(store.theme.sections);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const handleSave = async () => {
    setSaveError(null);
    setSaveSuccess(null);

    const themePatch: Partial<StoreTheme> = {
      fontPair,
      accentColor,
      tagline,
      about,
      sections,
    };

    try {
      const { store: updated } = await api.patch<{ store: Store }>(`/api/v1/admin/stores/${store.id}/theme`, themePatch);
      onSaved(updated);
      setSaveSuccess('Aspetto salvato con successo.');
    } catch (error) {
      if (error instanceof ApiError) {
        const issues = (error.details as { issues?: { path: string; message: string }[] } | null)?.issues ?? [];
        setSaveError(issues.length ? issues.map((i) => i.message).join(' · ') : 'Errore durante il salvataggio.');
      } else {
        setSaveError('Errore imprevisto durante il salvataggio.');
      }
    }
  };

  const draftTheme: StoreTheme = {
    fontPair,
    accentColor,
    tagline,
    about,
    sections,
  };

  const previewStyle = useStoreTheme(draftTheme);

  return (
    <div className="flex flex-col lg:flex-row gap-8">
      <div className="flex-1">
        <fieldset className="mb-6">
          <legend className="font-heading text-lg mb-2">Caratteri</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {FONT_PAIR_IDS.map((id) => (
              <label
                key={id}
                className={`flex items-start gap-3 rounded-xl border-2 p-4 cursor-pointer min-h-11 ${fontPair === id ? 'border-esempio-red bg-white' : 'border-cream-dark bg-white/60'}`}
              >
                <input type="radio" name="fontPair" value={id} checked={fontPair === id} onChange={() => setFontPair(id)} className="mt-1 h-5 w-5 accent-esempio-red" />
                <span>
                  <span className="block font-semibold text-lg">{FONT_PAIRS[id].label}</span>
                  <span className="block text-sm text-anthracite-soft">Titoli: {FONT_PAIRS[id].heading} · Testo: {FONT_PAIRS[id].body}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mb-6">
          <label htmlFor="accentColor" className="font-heading text-lg mb-2">Colore principale</label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              id="accentColor"
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value)}
              className="w-10 h-10"
            />
            <input
              type="text"
              aria-label="Codice colore esadecimale"
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value)}
              className="w-24"
            />
            <div className="flex gap-2">
              {['#7a1f1f', '#2b2b2e', '#1f5c3a', '#1e3a5f', '#6b3fa0', '#8a4b08'].map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Usa il colore ${color}`}
                  aria-pressed={accentColor.toLowerCase() === color}
                  className="w-11 h-11 rounded-full border-2 border-white shadow ring-offset-2 aria-pressed:ring-2 ring-anthracite"
                  style={{ backgroundColor: color }}
                  onClick={() => setAccentColor(color)}
                />
              ))}
            </div>
          </div>
          <div className="mt-2 text-sm">
            {isAccentValid(accentColor) ? (
              <span className="text-green-600">Contrasto OK</span>
            ) : (
              <span className="text-red-600" role="alert">Colore troppo chiaro: scegline uno più scuro per garantire la leggibilità.</span>
            )}
          </div>
        </div>

        <div className="mb-6">
          <ImageUpload
            label="Copertina"
            currentUrl={store.heroImageUrl}
            uploadPath={`/api/v1/admin/stores/${store.id}/cover`}
            deletePath={`/api/v1/admin/stores/${store.id}/cover`}
            onUploaded={(r) => onSaved((r as { store: Store }).store)}
            onRemoved={(r) => onSaved((r as { store: Store }).store)}
          />
        </div>

        <div className="mb-6">
          <label htmlFor="tagline" className="font-heading text-lg mb-2">Testi</label>
          <div className="mb-2">
            <input
              type="text"
              id="tagline"
              value={tagline || ''}
              onChange={(e) => setTagline(e.target.value)}
              maxLength={140}
              className="w-full"
            />
            <span className="text-sm">{tagline ? tagline.length : 0}/140</span>
          </div>
          <textarea
            id="about"
            value={about || ''}
            onChange={(e) => setAbout(e.target.value)}
            maxLength={2000}
            className="w-full h-32"
          />
          <span className="text-sm">{about ? about.length : 0}/2000</span>
          <div className="mt-2 text-sm">Solo testo semplice: eventuale codice HTML verrà mostrato come testo.</div>
        </div>

        <div className="mb-6">
          <label className="font-heading text-lg mb-2">Sezioni visibili</label>
          <div className="flex gap-4">
            <button
              role="switch"
              aria-checked={sections.products}
              onClick={() => setSections({ ...sections, products: !sections.products })}
              className={`border rounded-lg p-2 ${sections.products ? 'bg-accent text-white' : ''}`}
            >
              Prodotti
            </button>
            <button
              role="switch"
              aria-checked={sections.hours}
              onClick={() => setSections({ ...sections, hours: !sections.hours })}
              className={`border rounded-lg p-2 ${sections.hours ? 'bg-accent text-white' : ''}`}
            >
              Orari
            </button>
            <button
              role="switch"
              aria-checked={sections.map}
              onClick={() => setSections({ ...sections, map: !sections.map })}
              className={`border rounded-lg p-2 ${sections.map ? 'bg-accent text-white' : ''}`}
            >
              Mappa
            </button>
            <button
              role="switch"
              aria-checked={sections.contacts}
              onClick={() => setSections({ ...sections, contacts: !sections.contacts })}
              className={`border rounded-lg p-2 ${sections.contacts ? 'bg-accent text-white' : ''}`}
            >
              Contatti e pulsante Chiama
            </button>
          </div>
        </div>

        <button
          onClick={handleSave}
          disabled={!isAccentValid(accentColor)}
          className="bg-accent text-white rounded-lg px-4 py-2 font-heading text-lg"
        >
          Salva aspetto
        </button>
        {saveError && <div className="mt-2 text-red-600" role="alert">{saveError}</div>}
        {saveSuccess && <div className="mt-2 text-green-600" aria-live="polite">{saveSuccess}</div>}
      </div>

      <div className="flex-1">
        <div
          aria-label="Anteprima vetrina"
          style={previewStyle}
          className="font-body rounded-2xl overflow-hidden border bg-cream"
        >
          <div className="p-6">
            <div className="font-heading text-2xl mb-2">{store.name}</div>
            {tagline && <div className="text-lg mb-4">{tagline}</div>}
            <button className="bg-accent text-white rounded-lg px-4 py-2 font-heading text-lg">Chiama</button>
          </div>
          <div className="p-6 bg-white border-t">
            <div className="font-heading text-lg mb-2">Fiorentina di bovino</div>
            <div className="text-lg mb-4">Prezzo in negozio</div>
          </div>
          {sections.hours && (
            <div className="p-6 bg-white border-t">
              <div className="font-heading text-lg mb-2">Orari</div>
              <div className="text-lg">Lunedì: 08:00–13:00 · 16:00–19:30</div>
            </div>
          )}
          <div className="p-6 bg-white border-t">
            <a href={storePath(store.slug)} target="_blank" rel="noopener noreferrer" className="text-accent font-heading text-lg">
              Apri la vetrina completa ↗
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ThemeEditor;
