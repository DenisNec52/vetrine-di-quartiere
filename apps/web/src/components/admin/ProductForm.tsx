import React, { useState } from 'react';
import { api, ApiError } from '../../lib/api';
import type { ProductDetail, Category, AllergenId, Unit } from '../../lib/types';
import { ALLERGENS, ALLERGEN_IDS, ALLERGEN_DISCLAIMER } from '../../lib/catalog';
import ImageUpload from './ImageUpload';
import { productPath } from '../../lib/routes';

interface ProductFormProps {
  storeId: string;
  storeSlug: string;
  categories: Category[];
  product: ProductDetail | null;
  onSaved(p: ProductDetail): void;
  onCancel(): void;
  onImageChanged?(p: ProductDetail): void;
}

// Stato del form: solo stringhe/booleani (input controllati); la conversione a null/centesimi avviene all'invio.
type FormState = {
  name: string; slug: string; categoryId: string; description: string; ingredients: string; cookingTips: string;
  allergens: AllergenId[]; allergensVerified: boolean; pagePublished: boolean; imageAlt: string; unit: string; isAvailable: boolean;
};

const toForm = (p: ProductDetail | null): FormState => ({
  name: p?.name ?? '', slug: p?.slug ?? '', categoryId: p?.categoryId ?? '', description: p?.description ?? '',
  ingredients: p?.ingredients ?? '', cookingTips: p?.cookingTips ?? '', allergens: p?.allergens ?? [],
  allergensVerified: p?.allergensVerified ?? false,
  pagePublished: p?.pagePublished ?? false, imageAlt: p?.imageAlt ?? '',
  unit: p?.unit ?? '', isAvailable: p?.isAvailable ?? true,
});

/** "12,50" | "12.50" -> 1250; "" -> null; invalido -> undefined. */
function parsePrice(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return undefined;
  return Math.round(Number(t) * 100);
}

const ProductForm: React.FC<ProductFormProps> = ({ storeId, storeSlug, categories, product, onSaved, onCancel, onImageChanged }) => {
  const [formData, setFormData] = useState<FormState>(() => toForm(product));
  const [priceText, setPriceText] = useState(product?.priceCents != null ? (product.priceCents / 100).toFixed(2).replace('.', ',') : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    if (e.target instanceof HTMLInputElement && e.target.type === 'checkbox') {
      const { checked } = e.target;
      if (name === 'allergens') {
        const id = value as AllergenId;
        // Composizione cambiata => va riverificata (lo fa anche il server).
        setFormData((prev) => ({
          ...prev,
          allergens: checked ? [...prev.allergens, id] : prev.allergens.filter((a) => a !== id),
          allergensVerified: false,
        }));
      } else {
        setFormData((prev) => ({ ...prev, [name]: checked }));
      }
      return;
    }
    setFormData((prev) => ({ ...prev, [name]: value, ...(name === 'ingredients' ? { allergensVerified: false } : {}) }));
  };

  const handlePriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPriceText(e.target.value);
    setErrors((prev) => ({ ...prev, priceCents: parsePrice(e.target.value) === undefined ? 'Inserisci un prezzo valido, es. 12,50' : '' }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceCents = parsePrice(priceText);
    if (priceCents === undefined) return;
    const orNull = (s: string) => (s.trim() === '' ? null : s.trim());
    // Body esplicito: niente id/storeId/campi extra.
    const body = {
      name: formData.name.trim(),
      ...(orNull(formData.slug) ? { slug: formData.slug.trim() } : {}),
      categoryId: orNull(formData.categoryId),
      description: orNull(formData.description),
      ingredients: orNull(formData.ingredients),
      cookingTips: orNull(formData.cookingTips),
      allergens: formData.allergens,
      allergensVerified: formData.allergensVerified,
      pagePublished: formData.pagePublished,
      imageAlt: orNull(formData.imageAlt),
      priceCents,
      unit: (orNull(formData.unit) as Unit | null),
      isAvailable: formData.isAvailable,
    };
    setSaving(true);
    setErrors({});
    try {
      const res = product
        ? await api.patch<{ product: ProductDetail }>(`/api/v1/admin/stores/${storeId}/products/${product.id}`, body)
        : await api.post<{ product: ProductDetail }>(`/api/v1/admin/stores/${storeId}/products`, body);
      onSaved(res.product);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setErrors({ slug: 'Indirizzo pagina già usato da un altro prodotto' });
      } else if (error instanceof ApiError && error.status === 400) {
        const issues = (error.details as { issues?: { path: string; message: string }[] } | null)?.issues ?? [];
        setErrors(Object.fromEntries(issues.map((i) => [i.path, i.message])));
        if (!issues.length) setErrors({ form: error.message });
      } else {
        setErrors({ form: 'Errore durante il salvataggio. Riprova.' });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <fieldset className="border rounded-lg p-6">
        <legend className="font-heading text-lg">Informazioni</legend>
        <div className="space-y-4">
          <div>
            <label htmlFor="name" className="block text-sm font-medium text-anthracite">Nome*</label>
            <input
              type="text"
              id="name"
              name="name"
              value={formData.name}
              onChange={handleChange}
              required
              className="mt-1 block w-full rounded-md border border-gray-300 shadow-sm focus:ring-accent focus:border-accent"
            />
            {errors.name && <p className="text-red-500 text-sm">{errors.name}</p>}
          </div>
          <div>
            <label htmlFor="category" className="block text-sm font-medium text-anthracite">Categoria</label>
            <select
              id="category"
              name="categoryId"
              value={formData.categoryId || ''}
              onChange={handleChange}
              className="mt-1 block w-full rounded-md border border-gray-300 shadow-sm focus:ring-accent focus:border-accent"
            >
              <option value="">Nessuna categoria</option>
              {categories.map(category => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="description" className="block text-sm font-medium text-anthracite">Descrizione breve</label>
            <textarea
              id="description"
              name="description"
              value={formData.description}
              onChange={handleChange}
              maxLength={1000}
              className="mt-1 block w-full rounded-md border border-gray-300 shadow-sm focus:ring-accent focus:border-accent"
            />
            {errors.description && <p className="text-red-500 text-sm">{errors.description}</p>}
          </div>
        </div>
      </fieldset>

      <fieldset className="border rounded-lg p-6">
        <legend className="font-heading text-lg">Foto</legend>
        <div className="space-y-4">
          {product ? (
            <ImageUpload
              label="Foto del prodotto"
              currentUrl={product.imageUrl}
              uploadPath={`/api/v1/admin/stores/${storeId}/products/${product.id}/image`}
              deletePath={`/api/v1/admin/stores/${storeId}/products/${product.id}/image`}
              onUploaded={(r) => onImageChanged?.((r as { product: ProductDetail }).product)}
              onRemoved={(r) => onImageChanged?.((r as { product: ProductDetail }).product)}
            />
          ) : (
            <p className="text-sm text-anthracite-soft">Salva il prodotto per poter caricare la foto.</p>
          )}
          <div>
            <label htmlFor="imageAlt" className="block text-sm font-medium text-anthracite">Descrizione immagine</label>
            <input
              type="text"
              id="imageAlt"
              name="imageAlt"
              value={formData.imageAlt}
              onChange={handleChange}
              className="mt-1 block w-full rounded-md border border-gray-300 shadow-sm focus:ring-accent focus:border-accent"
            />
            {errors.imageAlt && <p className="text-red-500 text-sm">{errors.imageAlt}</p>}
          </div>
        </div>
      </fieldset>

      <fieldset className="border rounded-lg p-6">
        <legend className="font-heading text-lg">Prezzo</legend>
        <div className="space-y-4">
          <div>
            <label htmlFor="priceCents" className="block text-sm font-medium text-anthracite">Prezzo in euro</label>
            <input
              type="text"
              id="priceCents"
              name="priceCents"
              value={priceText}
              onChange={handlePriceChange}
              className="mt-1 block w-full rounded-md border border-gray-300 shadow-sm focus:ring-accent focus:border-accent"
            />
            {errors.priceCents && <p className="text-red-500 text-sm">{errors.priceCents}</p>}
          </div>
          <div>
            <label htmlFor="unit" className="block text-sm font-medium text-anthracite">Unità di misura</label>
            <select
              id="unit"
              name="unit"
              value={formData.unit || ''}
              onChange={handleChange}
              className="mt-1 block w-full rounded-md border border-gray-300 shadow-sm focus:ring-accent focus:border-accent"
            >
              <option value="">Nessuna</option>
              <option value="kg">kg</option>
              <option value="etto">etto</option>
              <option value="pz">pz</option>
              <option value="conf">confezione</option>
            </select>
          </div>
          <div>
            <label htmlFor="isAvailable" className="flex items-center">
              <input
                type="checkbox"
                id="isAvailable"
                name="isAvailable"
                checked={formData.isAvailable}
                onChange={handleChange}
                className="h-4 w-4 text-accent focus:ring-accent border-gray-300 rounded"
              />
              <span className="ml-2 text-sm font-medium text-anthracite">Disponibile</span>
            </label>
          </div>
        </div>
      </fieldset>

      <fieldset className="border rounded-lg p-6">
        <legend className="font-heading text-lg">Allergeni (Reg. UE 1169/2011)</legend>
        <div className="grid grid-cols-2 gap-4">
          {ALLERGEN_IDS.map(id => (
            <div key={id} className="flex items-center">
              <input
                type="checkbox"
                id={id}
                name="allergens"
                value={id}
                checked={formData.allergens.includes(id)}
                onChange={handleChange}
                className="h-4 w-4 text-accent focus:ring-accent border-gray-300 rounded"
              />
              <label htmlFor={id} className="ml-2 text-sm font-medium text-anthracite">{ALLERGENS[id].label}</label>
            </div>
          ))}
        </div>
        <p className="mt-4 text-sm text-anthracite">{ALLERGEN_DISCLAIMER}</p>
        <label htmlFor="allergensVerified" className="mt-4 flex items-start gap-2 rounded-lg bg-cream p-3">
          <input
            type="checkbox"
            id="allergensVerified"
            name="allergensVerified"
            checked={formData.allergensVerified}
            onChange={handleChange}
            className="mt-0.5 h-4 w-4 text-accent focus:ring-accent border-gray-300 rounded"
          />
          <span className="text-sm text-anthracite">
            <span className="font-bold">Allergeni verificati</span>: ho controllato ingredienti e allergeni di questo prodotto.
            <span className="block text-anthracite-soft">Se cambi allergeni o ingredienti la spunta si toglie da sola e va rimessa.</span>
          </span>
        </label>
      </fieldset>

      <fieldset className="border rounded-lg p-6">
        <legend className="font-heading text-lg">Pagina dedicata</legend>
        <div className="space-y-4">
          <div>
            <label htmlFor="pagePublished" className="flex items-center">
              <input
                type="checkbox"
                id="pagePublished"
                name="pagePublished"
                checked={formData.pagePublished}
                onChange={handleChange}
                className="h-4 w-4 text-accent focus:ring-accent border-gray-300 rounded"
              />
              <span className="ml-2 text-sm font-medium text-anthracite">Pubblica la pagina del prodotto</span>
            </label>
          </div>
          <div>
            <label htmlFor="slug" className="block text-sm font-medium text-anthracite">Indirizzo pagina</label>
            <input
              type="text"
              id="slug"
              name="slug"
              value={formData.slug}
              onChange={handleChange}
              disabled={!formData.pagePublished}
              className="mt-1 block w-full rounded-md border border-gray-300 shadow-sm focus:ring-accent focus:border-accent"
            />
            {errors.slug && <p className="text-red-500 text-sm">{errors.slug}</p>}
            {formData.pagePublished && formData.slug && (
              <p className="mt-2 text-sm text-anthracite">
                Anteprima pagina: <a href={productPath(storeSlug, formData.slug)} target="_blank" rel="noopener noreferrer" className="text-accent underline">{productPath(storeSlug, formData.slug)} ↗</a>
              </p>
            )}
          </div>
          <div>
            <label htmlFor="ingredients" className="block text-sm font-medium text-anthracite">Ingredienti / composizione</label>
            <textarea
              id="ingredients"
              name="ingredients"
              value={formData.ingredients}
              onChange={handleChange}
              maxLength={2000}
              className="mt-1 block w-full rounded-md border border-gray-300 shadow-sm focus:ring-accent focus:border-accent"
            />
            {errors.ingredients && <p className="text-red-500 text-sm">{errors.ingredients}</p>}
          </div>
          <div>
            <label htmlFor="cookingTips" className="block text-sm font-medium text-anthracite">Come cucinarlo</label>
            <textarea
              id="cookingTips"
              name="cookingTips"
              value={formData.cookingTips}
              onChange={handleChange}
              maxLength={2000}
              className="mt-1 block w-full rounded-md border border-gray-300 shadow-sm focus:ring-accent focus:border-accent"
            />
            {errors.cookingTips && <p className="text-red-500 text-sm">{errors.cookingTips}</p>}
          </div>
        </div>
      </fieldset>

      <div className="flex justify-end space-x-4">
        <button type="button" onClick={onCancel} className="bg-white border border-gray-300 text-anthracite rounded-lg px-4 py-2 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-accent">
          Annulla
        </button>
        <button type="submit" disabled={saving} className="bg-accent text-white rounded-lg px-4 py-2 hover:bg-accent-dark focus:outline-none focus:ring-2 focus:ring-accent">
          Salva prodotto
        </button>
      </div>
    </form>
  );
};

export default ProductForm;
