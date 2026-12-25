import React, { useState, useEffect, useCallback } from 'react';
import { api, ApiError } from '../../lib/api';
import { storePath } from '../../lib/routes';
import { PASSWORD_HINT, PASSWORD_MIN_LENGTH } from '../../lib/password';
import type { Role, Store, UserRow } from '../../lib/types';

function errorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Errore, riprova.';
  if (err.status === 409) return err.message.includes('amministratore') ? err.message : 'Email o username già usati da un altro account.';
  if (err.status === 400) {
    const issues = (err.details as { issues?: { message: string }[] } | null)?.issues ?? [];
    return issues.length ? issues.map((i) => i.message).join(' · ') : err.message || 'Dati non validi.';
  }
  return 'Errore, riprova.';
}

const EMPTY_FORM = { role: 'admin' as Role, storeId: '', email: '', username: '', password: '' };

// Elenco di tutti gli account (admin e proprietari) con il negozio collegato, più la creazione di nuovi
// admin e proprietari (ognuno legato a un negozio). I permessi veri li controlla l'API.
const UsersManager: React.FC<{ currentUserId: string; stores: Store[] }> = ({ currentUserId, stores }) => {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [reset, setReset] = useState<{ id: string; password: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setUsers((await api.get<{ users: UserRow[] }>('/api/v1/admin/users')).users);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const replace = (u: UserRow) => setUsers((prev) => prev.map((x) => (x.id === u.id ? u : x)));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const body = {
        role: form.role, email: form.email, password: form.password,
        ...(form.role === 'shop_owner' ? { storeId: form.storeId } : {}),
        ...(form.username.trim() ? { username: form.username } : {}),
      };
      const { user } = await api.post<{ user: UserRow }>('/api/v1/admin/users', body);
      setUsers((prev) => [user, ...prev]);
      setForm(EMPTY_FORM);
      setSuccess(user.role === 'admin' ? 'Amministratore creato.' : `Proprietario creato per ${user.store?.name ?? 'il negozio'}.`);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleToggle = async (u: UserRow) => {
    if (u.isActive && !window.confirm(`Disattivare ${u.email}? Verrà disconnesso subito.`)) return;
    setError(null);
    try {
      replace((await api.patch<{ user: UserRow }>(`/api/v1/admin/users/${u.id}`, { isActive: !u.isActive })).user);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reset) return;
    setError(null);
    try {
      await api.patch(`/api/v1/admin/users/${reset.id}`, { password: reset.password });
      setReset(null);
      setSuccess(reset.id === currentUserId
        ? 'Password aggiornata: dovrai rifare l\'accesso.'
        : 'Password aggiornata: l\'utente dovrà rientrare.');
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="space-y-8">
      <section>
        <h3 className="text-xl font-bold mb-4">Utenti</h3>
        {loading && <p className="text-anthracite">Caricamento…</p>}
        {error && <p role="alert" className="text-esempio-red mb-4">{error}</p>}
        {success && <p aria-live="polite" className="text-accent mb-4">{success}</p>}

        <ul className="divide-y divide-cream-dark">
          {users.map((u) => (
            <li key={u.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold break-all">
                  {u.email}
                  {u.id === currentUserId && <span className="ml-2 text-xs font-normal text-anthracite-soft">(tu)</span>}
                </p>
                <p className="text-sm text-anthracite-soft flex flex-wrap gap-x-3">
                  {u.username && <span>@{u.username}</span>}
                  <span>{u.role === 'admin' ? 'Amministratore' : 'Proprietario'}</span>
                  {u.store && (
                    <a href={storePath(u.store.slug)} target="_blank" rel="noopener noreferrer" className="underline hover:text-anthracite">
                      {u.store.name}
                    </a>
                  )}
                  <span className={u.isActive ? 'text-green-800' : ''}>{u.isActive ? 'Attivo' : 'Disattivato'}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {u.id !== currentUserId && (
                  <button type="button" className="min-h-11 bg-accent text-white px-4 rounded-xl" onClick={() => handleToggle(u)}>
                    {u.isActive ? 'Disattiva' : 'Riattiva'}
                  </button>
                )}
                <button
                  type="button" className="min-h-11 border border-accent text-accent px-4 rounded-xl"
                  onClick={() => setReset({ id: u.id, password: '' })}
                >
                  Nuova password
                </button>
              </div>
              {reset?.id === u.id && (
                <form onSubmit={handleReset} className="w-full flex flex-wrap items-center gap-2">
                  <label htmlFor={`reset-${u.id}`} className="sr-only">Nuova password per {u.email}</label>
                  <input
                    id={`reset-${u.id}`} type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} required
                    value={reset.password}
                    onChange={(e) => setReset({ ...reset, password: e.target.value })}
                    className="min-h-11 border border-cream-dark px-3 rounded-xl flex-1 min-w-[200px]"
                  />
                  <button type="submit" className="min-h-11 bg-accent text-white px-4 rounded-xl">Salva</button>
                  <button type="button" className="min-h-11 px-4 rounded-xl text-anthracite-soft" onClick={() => setReset(null)}>Annulla</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h4 className="text-lg font-bold">Nuovo utente</h4>
        <p className="text-sm text-anthracite-soft mb-3">
          Potrà accedere con l'email o con lo username. Un proprietario vede e modifica solo il negozio assegnato.
        </p>
        <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="new-user-role" className="block text-anthracite mb-1">Ruolo</label>
            <select
              id="new-user-role" value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as Role, storeId: '' })}
              className="min-h-11 border border-cream-dark px-3 rounded-xl w-full bg-white"
            >
              <option value="admin">Amministratore (tutti i negozi)</option>
              <option value="shop_owner">Proprietario di un negozio</option>
            </select>
          </div>
          {form.role === 'shop_owner' && (
            <div className="sm:col-span-2">
              <label htmlFor="new-user-store" className="block text-anthracite mb-1">Negozio</label>
              <select
                id="new-user-store" required value={form.storeId}
                onChange={(e) => setForm({ ...form, storeId: e.target.value })}
                className="min-h-11 border border-cream-dark px-3 rounded-xl w-full bg-white"
              >
                <option value="" disabled>Scegli il negozio…</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          )}
          <div className={form.role === 'admin' ? 'sm:col-span-2' : ''}>
            <label htmlFor="new-admin-email" className="block text-anthracite mb-1">Email</label>
            <input
              id="new-admin-email" type="email" required autoComplete="off"
              value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="min-h-11 border border-cream-dark px-3 rounded-xl w-full"
            />
          </div>
          <div>
            <label htmlFor="new-admin-username" className="block text-anthracite mb-1">Username (facoltativo)</label>
            <input
              id="new-admin-username" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false}
              minLength={3} maxLength={32} pattern="[A-Za-z0-9._\-]+"
              title="Lettere, numeri, punto, trattino e underscore"
              value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })}
              className="min-h-11 border border-cream-dark px-3 rounded-xl w-full"
            />
          </div>
          <div>
            <label htmlFor="new-admin-password" className="block text-anthracite mb-1">Password</label>
            <input
              id="new-admin-password" type="password" required minLength={PASSWORD_MIN_LENGTH} autoComplete="new-password"
              value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="min-h-11 border border-cream-dark px-3 rounded-xl w-full"
            />
          </div>
          <div className="sm:col-span-3">
            <p className="text-anthracite text-sm mb-3">{PASSWORD_HINT}</p>
            <button type="submit" className="min-h-11 bg-accent text-white px-4 rounded-xl">
              {form.role === 'admin' ? 'Crea amministratore' : 'Crea proprietario'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};

export default UsersManager;
