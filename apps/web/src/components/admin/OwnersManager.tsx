import React, { useState, useEffect, useCallback } from 'react';
import { api, ApiError } from '../../lib/api';
import { PASSWORD_HINT, PASSWORD_MIN_LENGTH } from '../../lib/password';

type Owner = {
  id: string;
  email: string;
  username?: string | null;
  isActive: boolean;
  createdAt: string;
};

const OwnersManager: React.FC<{ storeId: string }> = ({ storeId }) => {
  const [owners, setOwners] = useState<Owner[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [newUsername, setNewUsername] = useState<string>('');
  const [resetPassword, setResetPassword] = useState<{ id: string; password: string } | null>(null);

  const loadOwners = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { users } = await api.get<{ users: Owner[] }>(`/api/v1/admin/stores/${storeId}/owners`);
      setOwners(users);
    } catch (err) {
      if (err instanceof ApiError) {
        setError('Impossibile caricare gli account.');
      } else {
        setError('Errore, riprova.');
      }
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    loadOwners();
  }, [loadOwners]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const body = { email: newEmail, password: newPassword, ...(newUsername.trim() ? { username: newUsername } : {}) };
      const { user } = await api.post<{ user: Owner }>(`/api/v1/admin/stores/${storeId}/owners`, body);
      setOwners([...owners, user]);
      setNewEmail('');
      setNewUsername('');
      setNewPassword('');
      setSuccess('Account creato.');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setError('Email o username già usati da un altro account.');
        } else if (err.status === 400) {
          const issues = (err.details as { issues?: { message: string }[] } | null)?.issues ?? [];
          setError(issues.length ? issues.map((issue) => issue.message).join(' · ') : 'Dati non validi.');
        } else {
          setError('Dati non validi.');
        }
      } else {
        setError('Errore, riprova.');
      }
    }
  };

  const handleToggleActive = async (owner: Owner) => {
    if (owner.isActive && !window.confirm('Disattivare questo account? Verrà disconnesso subito.')) {
      return;
    }
    setError(null);
    try {
      const { user } = await api.patch<{ user: Owner }>(`/api/v1/admin/stores/${storeId}/owners/${owner.id}`, { isActive: !owner.isActive });
      setOwners(owners.map(o => (o.id === owner.id ? user : o)));
    } catch (err) {
      if (err instanceof ApiError) {
        setError('Errore, riprova.');
      }
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPassword) return;
    setError(null);
    try {
      await api.patch(`/api/v1/admin/stores/${storeId}/owners/${resetPassword.id}`, { password: resetPassword.password });
      setResetPassword(null);
      setSuccess('Password aggiornata: l\'utente dovrà rientrare.');
    } catch (err) {
      if (err instanceof ApiError) {
        setError('Errore, riprova.');
      }
    }
  };

  return (
    <div className="bg-white p-6">
      <h3 className="text-xl font-bold mb-4">Account del negozio</h3>
      {loading && <p className="text-anthracite">Caricamento…</p>}
      {error && <p role="alert" className="text-esempio-red mb-4">{error}</p>}
      {success && <p aria-live="polite" className="text-accent mb-4">{success}</p>}
      {owners.length === 0 && !loading && <p className="text-anthracite">Nessun account per questo negozio.</p>}
      {owners.map(owner => (
        <div key={owner.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-cream-dark py-2">
          <div className="flex items-center">
            <span className="text-anthracite mr-4">
              {owner.email}
              {owner.username && <span className="text-anthracite-soft ml-2">@{owner.username}</span>}
            </span>
            <span className={`px-2 py-1 text-sm rounded ${owner.isActive ? 'bg-green-100 text-green-800' : 'bg-cream-dark text-anthracite-soft'}`}>
              {owner.isActive ? 'Attivo' : 'Disattivato'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button" className="min-h-11 bg-accent text-white px-4 rounded-xl"
              onClick={() => handleToggleActive(owner)}
            >
              {owner.isActive ? 'Disattiva' : 'Riattiva'}
            </button>
            <button
              type="button" className="min-h-11 border border-accent text-accent px-4 rounded-xl"
              onClick={() => setResetPassword({ id: owner.id, password: '' })}
            >
              Nuova password
            </button>
            {resetPassword?.id === owner.id && (
              <form onSubmit={handleResetPassword} className="ml-4 flex items-center">
                <label htmlFor={`reset-${owner.id}`} className="sr-only">Nuova password per {owner.email}</label>
                <input
                  id={`reset-${owner.id}`}
                  type="password"
                  autoComplete="new-password"
                  value={resetPassword.password}
                  onChange={e => setResetPassword({ ...resetPassword, password: e.target.value })}
                  minLength={PASSWORD_MIN_LENGTH}
                  required
                  className="min-h-11 border border-cream-dark px-3 rounded-xl mr-2"
                />
                <button type="submit" className="min-h-11 bg-accent text-white px-4 rounded-xl">Salva password</button>
              </form>
            )}
          </div>
        </div>
      ))}
      <h4 className="text-lg font-bold mt-6">Nuovo account proprietario</h4>
      <form onSubmit={handleCreate} className="mt-2">
        <div className="mb-4">
          <label htmlFor="owner-email" className="block text-anthracite mb-1">Email</label>
          <input
            type="email"
            id="owner-email"
            value={newEmail}
            onChange={e => setNewEmail(e.target.value)}
            required
            autoComplete="off"
            className="min-h-11 border border-cream-dark px-3 rounded-xl w-full"
          />
        </div>
        <div className="mb-4">
          <label htmlFor="owner-username" className="block text-anthracite mb-1">Username (facoltativo)</label>
          <input
            type="text"
            id="owner-username"
            value={newUsername}
            onChange={e => setNewUsername(e.target.value)}
            minLength={3}
            maxLength={32}
            pattern="[A-Za-z0-9._\-]+"
            title="Lettere, numeri, punto, trattino e underscore"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            className="min-h-11 border border-cream-dark px-3 rounded-xl w-full"
          />
        </div>
        <div className="mb-4">
          <label htmlFor="owner-password" className="block text-anthracite mb-1">Password</label>
          <input
            type="password"
            id="owner-password"
            value={newPassword}
            onChange={e => setNewPassword(e.target.value)}
            minLength={PASSWORD_MIN_LENGTH}
            required
            autoComplete="new-password"
            className="min-h-11 border border-cream-dark px-3 rounded-xl w-full"
          />
          <p className="text-anthracite text-sm mt-1">{PASSWORD_HINT}</p>
        </div>
        <button type="submit" className="min-h-11 bg-accent text-white px-4 rounded-xl">Crea account</button>
      </form>
    </div>
  );
};

export default OwnersManager;
