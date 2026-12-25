import type { Role } from './types.js'

// Percorsi del frontend in un solo posto (vetrine pubbliche, login, aree riservate per ruolo).
export const storePath = (slug: string) => `/negozio/${encodeURIComponent(slug)}`
export const productPath = (slug: string, productSlug: string) =>
  `${storePath(slug)}/prodotti/${encodeURIComponent(productSlug)}`
/** Guida alle carni di una categoria. */
export const guidePath = (slug: string, categorySlug: string) =>
  `${storePath(slug)}/carni/${encodeURIComponent(categorySlug)}`
/** Ordine online con ritiro in negozio. */
export const orderPath = (slug: string) => `${storePath(slug)}/ordina`
export const LOGIN_PATH = '/login'
/** Login con la grafica del negozio: dopo l'accesso ognuno va comunque nella propria area. */
export const storeLoginPath = (slug: string) => `${storePath(slug)}/login`
export const ADMIN_PATH = '/admin'
export const OWNER_PATH = '/area-proprietario'

/** Area di destinazione per ruolo: admin => /admin, proprietario => /area-proprietario. */
export const homeFor = (role: Role) => (role === 'admin' ? ADMIN_PATH : OWNER_PATH)

/** Dopo il login si torna alla pagina richiesta solo se appartiene all'area del proprio ruolo. */
export function afterLoginPath(role: Role, from: unknown) {
  const home = homeFor(role)
  return typeof from === 'string' && (from === home || from.startsWith(`${home}/`)) ? from : home
}
