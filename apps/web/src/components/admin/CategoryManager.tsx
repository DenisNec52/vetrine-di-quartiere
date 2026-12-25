import { useState, useEffect, useCallback } from 'react';
import type { Category } from '../../lib/types';
import { api, ApiError } from '../../lib/api';

interface Props {
  storeId: string;
}

export default function CategoryManager({ storeId }: Props) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add Form State
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [isSlugManual, setIsSlugManual] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edit State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const slugify = (text: string) => {
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  };

  const fetchCategories = useCallback(async () => {
    try {
      const data = await api.get<{ categories: Category[] }>(`/api/v1/admin/stores/${storeId}/categories`);
      setCategories(data.categories.sort((a, b) => a.sortOrder - b.sortOrder));
      setError(null);
    } catch (err) {
      setError('Errore nel caricamento delle categorie.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const handleNameChange = (val: string) => {
    setNewName(val);
    if (!isSlugManual) {
      setNewSlug(slugify(val));
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newSlug.trim()) return;

    setIsSubmitting(true);
    setError(null);
    try {
      await api.post(`/api/v1/admin/stores/${storeId}/categories`, {
        name: newName.trim(),
        slug: newSlug.trim(),
        sortOrder: categories.length > 0 ? Math.max(...categories.map(c => c.sortOrder)) + 1 : 0
      });
      setNewName('');
      setNewSlug('');
      setIsSlugManual(false);
      await fetchCategories();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('Esiste già una categoria con questo slug');
      } else {
        setError('Errore durante il salvataggio.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRename = async (id: string) => {
    if (!editName.trim()) return;
    try {
      await api.patch(`/api/v1/admin/stores/${storeId}/categories/${id}`, { name: editName.trim() });
      setEditingId(null);
      await fetchCategories();
    } catch (err) {
      setError('Errore durante la rinomina.');
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Eliminare la categoria? I prodotti resteranno senza categoria.')) return;
    try {
      await api.del(`/api/v1/admin/stores/${storeId}/categories/${id}`);
      await fetchCategories();
    } catch (err) {
      setError('Errore durante l\'eliminazione.');
    }
  };

  const handleMove = async (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= categories.length) return;

    const current = categories[index];
    const target = categories[targetIndex];

    try {
      // Swap sort orders
      await api.patch(`/api/v1/admin/stores/${storeId}/categories/${current.id}`, { sortOrder: target.sortOrder });
      await api.patch(`/api/v1/admin/stores/${storeId}/categories/${target.id}`, { sortOrder: current.sortOrder });
      await fetchCategories();
    } catch (err) {
      setError('Errore durante lo spostamento.');
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-anthracite-soft">Caricamento categorie...</div>;
  }

  return (
    <div className="max-w-4xl mx-auto p-4 space-y-8">
      <section aria-labelledby="add-category-title" className="bg-white p-6 rounded-2xl shadow-sm border border-cream-dark">
        <h2 id="add-category-title" className="text-xl font-heading text-anthracite mb-6">Aggiungi Categoria</h2>
        <form onSubmit={handleAdd} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1">
              <label htmlFor="cat-name" className="text-sm font-medium text-anthracite-soft">Nome</label>
              <input
                id="cat-name"
                type="text"
                value={newName}
                onChange={(e) => handleNameChange(e.target.value)}
                className="min-h-11 px-4 rounded-xl border border-cream-dark focus:ring-2 ring-accent outline-none"
                placeholder="es. Frutta e Verdura"
                required
              />
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex justify-between items-center">
                <label htmlFor="cat-slug" className="text-sm font-medium text-anthracite-soft">Slug (URL)</label>
                <button
                  type="button"
                  onClick={() => setIsSlugManual(!isSlugManual)}
                  className="text-xs text-accent hover:underline"
                >
                  {isSlugManual ? 'Automatico' : 'Modifica'}
                </button>
              </div>
              <input
                id="cat-slug"
                type="text"
                value={newSlug}
                onChange={(e) => setNewSlug(slugify(e.target.value))}
                readOnly={!isSlugManual}
                className={`min-h-11 px-4 rounded-xl border border-cream-dark focus:ring-2 ring-accent outline-none ${!isSlugManual ? 'bg-cream/50 text-anthracite-soft' : 'bg-white'}`}
                required
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full md:w-auto px-8 min-h-11 bg-accent text-white rounded-xl font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {isSubmitting ? 'Salvataggio...' : 'Aggiungi Categoria'}
          </button>
        </form>
      </section>

      {error && (
        <div role="alert" className="p-4 bg-esempio-red/10 text-esempio-red rounded-xl border border-esempio-red/20" aria-live="polite">
          {error}
        </div>
      )}

      <section aria-labelledby="list-title">
        <h2 id="list-title" className="text-xl font-heading text-anthracite mb-4">Categorie Esistenti</h2>
        {categories.length === 0 ? (
          <p className="text-anthracite-soft py-8 text-center bg-cream/30 rounded-2xl border border-dashed border-cream-dark">
            Nessuna categoria creata.
          </p>
        ) : (
          <ul className="space-y-3">
            {categories.map((cat, index) => (
              <li
                key={cat.id}
                className="flex flex-col md:flex-row md:items-center justify-between p-4 bg-white rounded-2xl border border-cream-dark shadow-sm gap-4"
              >
                <div className="flex-1 flex items-center gap-4">
                  <div className="flex flex-col gap-1">
                    <button
                      onClick={() => handleMove(index, 'up')}
                      disabled={index === 0}
                      aria-label={`Sposta su ${cat.name}`}
                      className="p-1 hover:text-accent disabled:opacity-20 transition-colors"
                    >
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" /></svg>
                    </button>
                    <button
                      onClick={() => handleMove(index, 'down')}
                      disabled={index === categories.length - 1}
                      aria-label={`Sposta giù ${cat.name}`}
                      className="p-1 hover:text-accent disabled:opacity-20 transition-colors"
                    >
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                    </button>
                  </div>

                  {editingId === cat.id ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="flex-1 min-h-11 px-3 rounded-lg border border-accent outline-none"
                        autoFocus
                      />
                      <button
                        onClick={() => handleRename(cat.id)}
                        className="px-4 min-h-11 bg-accent text-white rounded-lg text-sm font-medium"
                      >
                        Salva
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-4 min-h-11 bg-cream-dark text-anthracite rounded-lg text-sm font-medium"
                      >
                        Annulla
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col">
                      <span className="font-medium text-anthracite text-lg">{cat.name}</span>
                      <span className="text-xs text-anthracite-soft font-mono">/{cat.slug}</span>
                    </div>
                  )}
                </div>

                {editingId !== cat.id && (
                  <div className="flex items-center gap-2 self-end md:self-center">
                    <button
                      onClick={() => {
                        setEditingId(cat.id);
                        setEditName(cat.name);
                      }}
                      className="min-h-11 px-4 text-sm font-medium text-anthracite hover:bg-cream rounded-xl transition-colors"
                    >
                      Modifica
                    </button>
                    <button
                      onClick={() => handleDelete(cat.id)}
                      className="min-h-11 px-4 text-sm font-medium text-esempio-red hover:bg-esempio-red/5 rounded-xl transition-colors"
                      aria-label={`Elimina ${cat.name}`}
                    >
                      Elimina
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
