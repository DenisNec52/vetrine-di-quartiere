import { useEffect, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from '../store/auth'
import { LOGIN_PATH, homeFor } from '../lib/routes'
import type { Role } from '../lib/types'

/**
 * Guardia lato client, solo per l'esperienza d'uso: la protezione vera è sul backend
 * (/api/v1/admin/* => 401 senza login, 403 ruolo sbagliato, 404 negozio altrui).
 * - non autenticato => /login (poi si torna qui);
 * - ruolo sbagliato => area del proprio ruolo.
 */
export default function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { status, user, fetchMe } = useAuth()
  const location = useLocation()
  useEffect(() => { if (status === 'idle') void fetchMe() }, [status, fetchMe])

  if (status === 'idle' || status === 'loading') {
    return <p role="status" className="p-8 text-center text-lg">Caricamento…</p>
  }
  if (status === 'anon' || !user) return <Navigate to={LOGIN_PATH} replace state={{ from: location.pathname }} />
  if (user.role !== role) return <Navigate to={homeFor(user.role)} replace />
  return <>{children}</>
}
