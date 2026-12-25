import { create } from 'zustand'
import { api, ApiError } from '../lib/api'
import type { AuthUser } from '../lib/types'

type Status = 'idle' | 'loading' | 'authed' | 'anon'

interface AuthState {
  user: AuthUser | null
  status: Status
  fetchMe: () => Promise<void>
  /** identifier = email oppure username */
  login: (identifier: string, password: string) => Promise<AuthUser>
  logout: () => Promise<void>
}

export const useAuth = create<AuthState>((set) => ({
  user: null,
  status: 'idle',
  fetchMe: async () => {
    set({ status: 'loading' })
    try {
      const { user } = await api.get<{ user: AuthUser }>('/api/v1/auth/me')
      set({ user, status: 'authed' })
    } catch (e) {
      if (e instanceof ApiError && e.status !== 401) console.error(e)
      set({ user: null, status: 'anon' })
    }
  },
  login: async (identifier, password) => {
    const { user } = await api.post<{ user: AuthUser }>('/api/v1/auth/login', { identifier, password })
    set({ user, status: 'authed' })
    return user
  },
  logout: async () => {
    await api.post('/api/v1/auth/logout').catch(() => undefined)
    set({ user: null, status: 'anon' })
  },
}))
