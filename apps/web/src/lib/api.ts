// Client API unico: percorsi relativi (/api/v1/...) serviti dalla stessa origine (proxy Vercel in
// produzione, proxy Vite in sviluppo), così i cookie httpOnly restano di prima parte.
export class ApiError extends Error {
  status: number
  details: unknown
  constructor(status: number, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.details = details
  }
}

const REFRESH_PATH = '/api/v1/auth/refresh'
const NO_RETRY = new Set([REFRESH_PATH, '/api/v1/auth/login', '/api/v1/auth/logout'])

// Un solo refresh alla volta: se più richieste ricevono 401 insieme, aspettano tutte lo stesso rinnovo
// (due refresh paralleli con lo stesso token verrebbero scambiati per un furto di sessione).
let refreshing: Promise<boolean> | null = null
function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(REFRESH_PATH, { method: 'POST', credentials: 'same-origin' })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => { refreshing = null })
  return refreshing
}

async function send(method: string, path: string, body: BodyInit | undefined, json: boolean): Promise<Response> {
  const doFetch = () => fetch(path, {
    method,
    credentials: 'same-origin',
    headers: json ? { 'Content-Type': 'application/json' } : undefined,
    body,
  })
  const res = await doFetch()
  // Access token scaduto (15 min): si rinnova con il refresh token e si ripete la richiesta una volta.
  if (res.status === 401 && !NO_RETRY.has(path) && await refreshSession()) return doFetch()
  return res
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'Errore di rete', data)
  return data as T
}

function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const hasBody = body !== undefined
  return send(method, path, hasBody ? JSON.stringify(body) : undefined, hasBody).then((r) => parse<T>(r))
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  del: (path: string) => request<void>('DELETE', path),
  /** DELETE che restituisce un corpo JSON (es. rimozione foto => entità aggiornata). */
  delJson: <T>(path: string) => request<T>('DELETE', path),
  /** Upload multipart di un singolo file nel campo "file" (il browser imposta il boundary). */
  upload: <T>(path: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return send('POST', path, form, false).then((r) => parse<T>(r))
  },
}
