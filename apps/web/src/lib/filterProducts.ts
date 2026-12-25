import type { Product } from './types';

export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

export function filterProducts(products: Product[], categoryId: string | 'all', query: string): Product[] {
  const filteredByCategory = categoryId === 'all' 
    ? products 
    : products.filter(p => p.categoryId === categoryId);

  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return filteredByCategory;
  }

  const terms = normalize(trimmedQuery).split(/\s+/).filter(Boolean);

  return filteredByCategory.filter(product => {
    const searchTarget = normalize(`${product.name} ${product.description ?? ''}`);
    return terms.every(term => searchTarget.includes(term));
  });
}
