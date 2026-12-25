import { next, rewrite } from '@vercel/functions'
import {
  apiPathFor, guidePage, homePage, injectPage, notFoundPage, orderPage, parseSeoPath, productPage, robotsTxt, sitemapXml, storePage,
  type SeoPage,
} from './src/seo/render.js'
import type { DirectoryResponse, PublicGuideResponse, PublicProductResponse, PublicStoreResponse } from './src/lib/types.js'

// Routing Middleware di Vercel, solo per le vetrine: mette nell'HTML titolo, descrizione, anteprima e
// contenuto della pagina, così Google e WhatsApp li vedono senza eseguire JavaScript.
// Se qualcosa va storto (API lenta o ferma, risposta strana) si serve la pagina normale: mai peggio di prima.
// Sito di test: nelle anteprime (VERCEL_ENV=preview) anche /api va all'API di prova, con il suo database.

declare const process: { env: Record<string, string | undefined> }

export const config = { matcher: ['/', '/negozio/:path*', '/api/:path*', '/sitemap.xml', '/robots.txt'] }

const PRODUCTION_API = 'https://macelleria-vetrine.onrender.com'
const STAGING_API = 'https://api-staging.example.com'
const isPreview = () => process.env.VERCEL_ENV === 'preview'
const apiOrigin = () => (isPreview() ? STAGING_API : PRODUCTION_API)
// Render gratuito può essere "addormentato": oltre questo tempo si rinuncia e si serve la pagina normale.
const API_TIMEOUT_MS = 3500

function bypassHeaders(): Record<string, string> {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
  return secret ? { 'x-vercel-protection-bypass': secret } : {}
}

export default async function middleware(request: Request): Promise<Response> {
  const url = new URL(request.url)
  // Produzione: /api prosegue con la rewrite di vercel.json verso l'API vera.
  if (url.pathname.startsWith('/api/')) {
    return isPreview() ? rewrite(new URL(url.pathname + url.search, STAGING_API)) : next()
  }
  if (url.pathname === '/robots.txt') {
    return new Response(robotsTxt(url.origin, isPreview()), {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' },
    })
  }
  if (url.pathname === '/sitemap.xml') return sitemap(url)
  const route = request.method === 'GET' ? parseSeoPath(url.pathname) : null
  if (!route) return next()

  try {
    const [shell, api] = await Promise.all([
      // Le anteprime sono protette da login: il codice per i test automatici di Vercel apre la pagina base.
      fetch(new URL('/index.html', url), { headers: bypassHeaders() }),
      fetch(`${apiOrigin()}${apiPathFor(route)}`, { signal: AbortSignal.timeout(API_TIMEOUT_MS), headers: { accept: 'application/json' } }),
    ])
    if (!shell.ok || (!api.ok && api.status !== 404)) return next()
    const html = await shell.text()
    // Deve essere davvero l'index.html di Vite (non, per esempio, una pagina di login di Vercel).
    if (!html.includes('<div id="root"></div>')) return next()

    let page: SeoPage
    let status = 200
    if (api.status === 404) {
      page = notFoundPage(url.origin + url.pathname)
      status = 404
    } else if (route.kind === 'home') {
      page = homePage(await api.json() as DirectoryResponse, url.origin)
    } else if (route.kind === 'guide') {
      page = guidePage(await api.json() as PublicGuideResponse, url.origin)
    } else if (route.kind === 'product') {
      page = productPage(await api.json() as PublicProductResponse, url.origin)
    } else {
      const data = await api.json() as PublicStoreResponse
      page = route.kind === 'store' ? storePage(data, url.origin) : orderPage(data, url.origin)
    }

    // Stessi header di sicurezza della pagina statica (CSP compresa), con il nuovo contenuto.
    const headers = new Headers(shell.headers)
    for (const h of ['content-length', 'content-encoding', 'etag', 'age', 'last-modified']) headers.delete(h)
    headers.set('content-type', 'text/html; charset=utf-8')
    headers.set('cache-control', 'public, max-age=0, must-revalidate')
    return new Response(injectPage(html, page), { status, headers })
  } catch {
    return next()
  }
}

// sitemap.xml generata dall'elenco dei negozi. Se l'API non risponde, 503: Google riprova più tardi
// (servire la pagina dell'app al posto dell'XML sarebbe un errore per lui).
async function sitemap(url: URL): Promise<Response> {
  try {
    const api = await fetch(`${apiOrigin()}${apiPathFor({ kind: 'home' })}`, {
      signal: AbortSignal.timeout(API_TIMEOUT_MS * 2), headers: { accept: 'application/json' },
    })
    if (!api.ok) throw new Error(String(api.status))
    return new Response(sitemapXml(await api.json() as DirectoryResponse, url.origin), {
      headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' },
    })
  } catch {
    return new Response('Sitemap non disponibile, riprova più tardi.', {
      status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '600' },
    })
  }
}
