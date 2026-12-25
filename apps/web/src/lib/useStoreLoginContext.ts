import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { api, ApiError } from './api'
import type { PublicStoreResponse } from './types'

type Store = PublicStoreResponse['store']
export type StoreLoginContext =
  | { kind: 'generic' }
  | { kind: 'loading' }
  | { kind: 'notFound' }
  | { kind: 'error' }
  | { kind: 'store'; store: Store }

/**
 * Login generico (/login) o con la grafica di un negozio (/negozio/:slug/login).
 * Solo grafica: i permessi restano decisi dal server, chiunque entri finisce nella propria area.
 */
export function useStoreLoginContext(): StoreLoginContext {
  const { slug } = useParams()
  const [result, setResult] = useState<{ slug: string; ctx: StoreLoginContext } | null>(null)

  useEffect(() => {
    if (!slug) return
    let ignore = false
    api.get<PublicStoreResponse>(`/api/v1/public/stores/${encodeURIComponent(slug)}`)
      .then((res) => { if (!ignore) setResult({ slug, ctx: { kind: 'store', store: res.store } }) })
      .catch((err) => {
        if (!ignore) setResult({ slug, ctx: err instanceof ApiError && err.status === 404 ? { kind: 'notFound' } : { kind: 'error' } })
      })
    return () => { ignore = true }
  }, [slug])

  if (!slug) return { kind: 'generic' }
  // Risultato di uno slug precedente (navigazione tra negozi): finché non arriva il nuovo, "loading".
  return result?.slug === slug ? result.ctx : { kind: 'loading' }
}
