import { useState, useEffect, useTransition, type FormEvent } from 'react'
import { Link, useNavigate, useLocation, Navigate } from 'react-router'
import { useAuth } from '../../store/auth'
import { ApiError } from '../../lib/api'
import { afterLoginPath, homeFor, storePath } from '../../lib/routes'
import { useStoreTheme } from '../../lib/theme'
import { useStoreLoginContext } from '../../lib/useStoreLoginContext'
import NotFound from '../NotFound'

export default function Login() {
  const { user, status, fetchMe, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [isPending, startTransition] = useTransition()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ctx = useStoreLoginContext()
  const store = ctx.kind === 'store' ? ctx.store : null
  const themeStyle = useStoreTheme(store?.theme)

  useEffect(() => {
    if (status === 'idle') {
      fetchMe()
    }
  }, [status, fetchMe])

  if (status === 'authed' && user) {
    return <Navigate to={homeFor(user.role)} replace />
  }
  if (ctx.kind === 'notFound') return <NotFound />

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)

    startTransition(async () => {
      try {
        const loggedIn = await login(email, password)
        const state = location.state as { from?: string } | null
        navigate(afterLoginPath(loggedIn.role, state?.from), { replace: true })
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 401) {
            setError('Credenziali non corrette.')
          } else if (err.status === 429) {
            setError(err.message === 'Account temporarily locked'
              ? 'Accesso bloccato per 15 minuti dopo troppi tentativi errati.'
              : 'Troppi tentativi. Riprova tra qualche minuto.')
          } else if (err.status === 400) {
            setError('Controlla i dati inseriti.')
          } else {
            setError('Errore di connessione. Riprova.')
          }
        } else {
          setError('Errore di connessione. Riprova.')
        }
      }
    })
  }

  return (
    <div style={themeStyle} className="min-h-screen flex flex-col items-center justify-center bg-cream p-4 font-body text-anthracite">
      <div className="w-full max-w-md bg-white p-8 rounded-2xl shadow-sm border border-cream-dark">
        <header className="mb-8 text-center">
          <h1 className="text-3xl font-heading mb-2">
            {ctx.kind === 'loading' ? ' ' : store ? store.name : 'Area riservata'}
          </h1>
          <p className="text-anthracite-soft text-lg">
            {ctx.kind === 'generic' || ctx.kind === 'error' ? 'Accesso per amministratori e negozianti' : 'Area riservata al titolare'}
          </p>
        </header>

        <form onSubmit={handleSubmit} className="space-y-6" noValidate>
          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="p-4 bg-accent/10 border border-accent/20 text-accent rounded-xl text-base"
            >
              {error}
            </div>
          )}

          <div className="space-y-2">
            <label
              htmlFor="email"
              className="block text-sm font-medium text-anthracite-soft px-1"
            >
              Email o username
            </label>
            <input
              id="email"
              type="text"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              required
              disabled={isPending}
              className="w-full h-12 px-4 rounded-xl border border-cream-dark bg-cream/30 focus:bg-white focus:outline-none focus:ring-2 focus:ring-accent transition-all text-lg"
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="password"
              className="block text-sm font-medium text-anthracite-soft px-1"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
                disabled={isPending}
                className="w-full h-12 pl-4 pr-12 rounded-xl border border-cream-dark bg-cream/30 focus:bg-white focus:outline-none focus:ring-2 focus:ring-accent transition-all text-lg"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-pressed={showPassword}
                disabled={isPending}
                className="absolute right-0 top-0 h-12 w-12 flex items-center justify-center text-anthracite-soft hover:text-anthracite focus:outline-none focus-visible:ring-2 ring-inset ring-accent rounded-xl"
                title={showPassword ? 'Nascondi password' : 'Mostra password'}
              >
                <svg
                  className="w-6 h-6"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  {showPassword ? (
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18"
                    />
                  ) : (
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15 12a3 3 0 11-6 0 3 3 0 016 0z M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                    />
                  )}
                </svg>
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="w-full h-14 bg-accent text-white font-bold text-lg rounded-xl shadow-sm hover:brightness-110 active:scale-[0.98] focus:outline-none focus-visible:ring-4 ring-accent/30 transition-all disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
          >
            {isPending ? 'Accesso in corso...' : 'Accedi'}
          </button>
        </form>

        {store && (
          <div className="mt-8 pt-6 border-t border-cream-dark text-center">
            <Link
              to={storePath(store.slug)}
              className="inline-flex items-center min-h-[44px] text-anthracite-soft hover:text-accent transition-colors text-base font-medium"
            >
              Torna al negozio
            </Link>
          </div>
        )}
      </div>
    </div>
  )
}
