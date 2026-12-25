import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import type { Store, ProductDetail, Category } from '../../lib/types';
import { formatPrice } from '../../lib/format';
import { isSafeUrl } from '../../lib/url';
import ProductForm from './ProductForm';
import { productPath } from '../../lib/routes';

interface ProductManagerProps {
  store: Store;
}

const ProductManager: React.FC<ProductManagerProps> = ({ store }) => {
  const [products, setProducts] = useState<ProductDetail[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  // null = elenco, 'new' = form vuoto, prodotto = modifica
  const [editingProduct, setEditingProduct] = useState<ProductDetail | 'new' | null>(null);

  const fetchProducts = useCallback(async () => {
    try {
      const { products } = await api.get<{ products: ProductDetail[] }>(`/api/v1/admin/stores/${store.id}/products`);
      setProducts(products);
    } catch (error) {
      console.error('Failed to fetch products', error);
    }
  }, [store.id]);

  const fetchCategories = useCallback(async () => {
    try {
      const { categories } = await api.get<{ categories: Category[] }>(`/api/v1/admin/stores/${store.id}/categories`);
      setCategories(categories);
    } catch (error) {
      console.error('Failed to fetch categories', error);
    }
  }, [store.id]);

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
  };

  const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setCategoryFilter(e.target.value);
  };

  const upsertProduct = (product: ProductDetail) => {
    setProducts(prev => (prev.some(p => p.id === product.id)
      ? prev.map(p => (p.id === product.id ? product : p))
      : [...prev, product]));
  };

  const handleProductSave = (product: ProductDetail) => {
    upsertProduct(product);
    // Dopo la creazione si resta sul prodotto, così si può subito aggiungere la foto.
    setEditingProduct(editingProduct === 'new' ? product : null);
  };

  const handleImageChanged = (product: ProductDetail) => {
    upsertProduct(product);
    setEditingProduct(product);
  };

  const handleProductCancel = () => {
    setEditingProduct(null);
  };

  const handleProductEdit = (product: ProductDetail) => {
    setEditingProduct(product);
  };

  const handleProductDelete = async (product: ProductDetail) => {
    if (window.confirm(`Sei sicuro di voler eliminare il prodotto "${product.name}"?`)) {
      try {
        await api.del(`/api/v1/admin/stores/${store.id}/products/${product.id}`);
        setProducts(prevProducts => prevProducts.filter(p => p.id !== product.id));
      } catch (error) {
        console.error('Failed to delete product', error);
      }
    }
  };

  const handleToggleAvailable = async (product: ProductDetail) => {
    try {
      const { product: updatedProduct } = await api.patch<{ product: ProductDetail }>(`/api/v1/admin/stores/${store.id}/products/${product.id}`, {
        isAvailable: !product.isAvailable,
      });
      setProducts(prevProducts =>
        prevProducts.map(p => (p.id === product.id ? updatedProduct : p))
      );
    } catch (error) {
      console.error('Failed to toggle availability', error);
    }
  };

  const handleTogglePublished = async (product: ProductDetail) => {
    try {
      const { product: updatedProduct } = await api.patch<{ product: ProductDetail }>(`/api/v1/admin/stores/${store.id}/products/${product.id}`, {
        pagePublished: !product.pagePublished,
      });
      setProducts(prevProducts =>
        prevProducts.map(p => (p.id === product.id ? updatedProduct : p))
      );
    } catch (error) {
      console.error('Failed to toggle published status', error);
    }
  };

  useEffect(() => {
    fetchProducts();
    fetchCategories();
  }, [fetchProducts, fetchCategories]);

  const filteredProducts = products.filter(product => {
    const nameMatch = product.name.toLowerCase().includes(search.toLowerCase());
    const categoryMatch = categoryFilter ? product.categoryId === categoryFilter : true;
    return nameMatch && categoryMatch;
  });

  return (
    <div className="bg-cream p-4">
      <h1 className="font-heading text-3xl mb-4">Gestione dei prodotti</h1>
      <div className="flex flex-col md:flex-row mb-4">
        <button
          className="bg-accent text-white px-4 py-2 rounded mr-2"
          onClick={() => setEditingProduct('new')}
        >
          + Nuovo prodotto
        </button>
        <select
          className="border rounded px-2 py-1 mr-2"
          value={categoryFilter}
          onChange={handleCategoryChange}
        >
          <option value="">Tutte le categorie</option>
          {categories.map(category => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
        <input
          type="text"
          className="border rounded px-2 py-1"
          placeholder="Cerca prodotto"
          value={search}
          onChange={handleSearchChange}
        />
      </div>
      {editingProduct ? (
        <ProductForm
          storeId={store.id}
          storeSlug={store.slug}
          categories={categories}
          product={editingProduct === 'new' ? null : editingProduct}
          onSaved={handleProductSave}
          onImageChanged={handleImageChanged}
          onCancel={handleProductCancel}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProducts.map(product => (
            <div
              key={product.id}
              className="bg-white rounded-2xl shadow p-4 flex flex-col"
            >
              <div className="w-full h-40 mb-4">
                {isSafeUrl(product.imageUrl) ? (
                  <img
                    src={product.imageUrl}
                    alt={product.imageAlt || product.name}
                    className="w-full h-full object-cover rounded"
                  />
                ) : (
                  <div className="w-full h-full bg-gray-200 rounded"></div>
                )}
              </div>
              <h2 className="font-body text-lg mb-2">{product.name}</h2>
              <p className="font-body text-sm mb-2">
                {product.categoryId
                  ? categories.find(c => c.id === product.categoryId)?.name
                  : 'Nessuna categoria'}
              </p>
              <p className="font-body text-sm mb-2">
                {formatPrice(product.priceCents, product.unit) || 'Prezzo in negozio'}
              </p>
              <p className="font-body text-sm mb-2">
                Allergeni: {product.allergens.length}
              </p>
              <div className="flex items-center mb-2">
                <span className="mr-2">Disponibile:</span>
                <button
                  role="switch"
                  aria-checked={product.isAvailable}
                  className={`bg-${product.isAvailable ? 'green' : 'red'}-500 text-white px-2 py-1 rounded`}
                  onClick={() => handleToggleAvailable(product)}
                >
                  {product.isAvailable ? 'Sì' : 'No'}
                </button>
              </div>
              <div className="flex items-center mb-2">
                <span className="mr-2">Pagina pubblicata:</span>
                <button
                  role="switch"
                  aria-checked={product.pagePublished}
                  className={`bg-${product.pagePublished ? 'green' : 'red'}-500 text-white px-2 py-1 rounded`}
                  onClick={() => handleTogglePublished(product)}
                >
                  {product.pagePublished ? 'Sì' : 'No'}
                </button>
              </div>
              {product.pagePublished && (
                <Link
                  to={productPath(store.slug, product.slug)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-body text-sm text-blue-500 underline"
                >
                  Vedi pagina ↗
                </Link>
              )}
              <div className="flex justify-between mt-4">
                <button
                  className="bg-accent text-white px-4 py-2 rounded"
                  onClick={() => handleProductEdit(product)}
                >
                  Modifica
                </button>
                <button
                  className="bg-red-500 text-white px-4 py-2 rounded"
                  onClick={() => handleProductDelete(product)}
                >
                  Elimina
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ProductManager;
