import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../../lib/api';
import type { Store } from '../../lib/types';
import { useAuth } from '../../store/auth';

const CreateStoreForm: React.FC<{ onCreated(store: Store): void }> = ({ onCreated }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [kind, setKind] = useState('macelleria');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [generatedPassword, setGeneratedPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ariaLiveMessage, setAriaLiveMessage] = useState('');

  useEffect(() => {
    if (!user || user.role !== 'admin') {
      navigate('/admin');
    }
  }, [user, navigate]);

  useEffect(() => {
    setSlug(name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, ''));
  }, [name]);

  // CSPRNG (mai Math.random per le password). 64 simboli => byte & 63 è uniforme, nessun bias.
  const generatePassword = () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const bytes = crypto.getRandomValues(new Uint8Array(20));
    const password = Array.from(bytes, (b) => chars[b & 63]).join('');
    setGeneratedPassword(password);
    setPassword(password);
  };

  const handleCreateStore = async () => {
    try {
      const response = await api.post<{ store: Store }>('/api/v1/admin/stores', { name, slug, address, phone, kind });
      onCreated(response.store);
      setStep(2);
      setAriaLiveMessage('Negozio creato con successo. Passa all\'account del negoziante.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setErrors({ slug: 'Slug già in uso.' });
      } else {
        setErrors({ general: 'Errore durante la creazione del negozio.' });
      }
      setAriaLiveMessage('Errore durante la creazione del negozio.');
    }
  };

  const handleCreateOwner = async () => {
    if (!generatedPassword) {
      setErrors({ password: 'Genera una password sicura prima di procedere.' });
      setAriaLiveMessage('Genera una password sicura prima di procedere.');
      return;
    }

    try {
      const storeId = (errors as any).store?.id;
      if (!storeId) {
        setErrors({ general: 'Errore interno: ID del negozio non trovato.' });
        setAriaLiveMessage('Errore interno: ID del negozio non trovato.');
        return;
      }

      await api.post<{ user: any }>(`/api/v1/admin/stores/${storeId}/owners`, { email, password });
      setAriaLiveMessage(`Account creato con successo per ${email}.`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setErrors({ email: 'Email già registrata.' });
      } else {
        setErrors({ general: 'Errore durante la creazione dell\'account del negoziante.' });
      }
      setAriaLiveMessage('Errore durante la creazione dell\'account del negoziante.');
    }
  };

  const handleSkip = () => {
    setStep(2);
    setAriaLiveMessage('Hai saltato la creazione dell\'account del negoziante.');
  };

  const handleCopyPassword = () => {
    navigator.clipboard.writeText(generatedPassword);
    setAriaLiveMessage('Password copiata negli appunti.');
  };

  return (
    <div className="bg-cream p-8 rounded-2xl shadow-lg max-w-3xl mx-auto">
      <p className="sr-only" aria-live="polite">{ariaLiveMessage}</p>
      <h1 className="text-3xl font-heading mb-6">Creazione Negozio</h1>
      <div role="alert" aria-live="polite" className="text-red-500 mb-4">
        {errors.general && <p>{errors.general}</p>}
      </div>
      {step === 1 && (
        <form onSubmit={e => e.preventDefault()}>
          <div className="mb-4">
            <label htmlFor="name" className="block text-lg font-body mb-2">Nome del Negozio</label>
            <input
              type="text"
              id="name"
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full p-3 rounded-lg border border-gray-300 focus:ring-2 ring-accent"
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? 'name-error' : undefined}
            />
            {errors.name && (
              <p id="name-error" className="text-red-500 text-sm mt-1">{errors.name}</p>
            )}
          </div>
          <div className="mb-4">
            <label htmlFor="slug" className="block text-lg font-body mb-2">Slug</label>
            <input
              type="text"
              id="slug"
              value={slug}
              onChange={e => setSlug(e.target.value)}
              className="w-full p-3 rounded-lg border border-gray-300 focus:ring-2 ring-accent"
              aria-invalid={!!errors.slug}
              aria-describedby={errors.slug ? 'slug-error' : undefined}
            />
            {errors.slug && (
              <p id="slug-error" className="text-red-500 text-sm mt-1">{errors.slug}</p>
            )}
          </div>
          <div className="mb-4">
            <label htmlFor="address" className="block text-lg font-body mb-2">Indirizzo</label>
            <input
              type="text"
              id="address"
              value={address}
              onChange={e => setAddress(e.target.value)}
              className="w-full p-3 rounded-lg border border-gray-300 focus:ring-2 ring-accent"
            />
          </div>
          <div className="mb-4">
            <label htmlFor="phone" className="block text-lg font-body mb-2">Telefono</label>
            <input
              type="text"
              id="phone"
              value={phone}
              onChange={e => setPhone(e.target.value)}
              className="w-full p-3 rounded-lg border border-gray-300 focus:ring-2 ring-accent"
            />
          </div>
          <div className="mb-4">
            <label htmlFor="kind" className="block text-lg font-body mb-2">Tipo di negozio</label>
            <select id="kind" value={kind} onChange={e => setKind(e.target.value)}
              className="w-full p-3 rounded-lg border border-gray-300 focus:ring-2 ring-accent bg-white">
              <option value="macelleria">Macelleria</option>
              <option value="panetteria">Panetteria</option>
              <option value="frutta">Frutta e verdura</option>
              <option value="gastronomia">Gastronomia</option>
              <option value="altro">Altro (nessuna categoria)</option>
            </select>
            <p className="mt-1 text-sm text-anthracite-soft">Crea subito le categorie tipiche: si possono cambiare dopo.</p>
          </div>
          <button
            type="button"
            onClick={handleCreateStore}
            className="bg-accent text-white py-3 px-6 rounded-lg hover:bg-accent-dark focus:ring-2 ring-accent"
          >
            Crea Negozio
          </button>
        </form>
      )}
      {step === 2 && (
        <form onSubmit={e => e.preventDefault()}>
          <div className="mb-4">
            <label htmlFor="email" className="block text-lg font-body mb-2">Email del Negoziante</label>
            <input
              type="email"
              id="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="w-full p-3 rounded-lg border border-gray-300 focus:ring-2 ring-accent"
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? 'email-error' : undefined}
            />
            {errors.email && (
              <p id="email-error" className="text-red-500 text-sm mt-1">{errors.email}</p>
            )}
          </div>
          <div className="mb-4 relative">
            <label htmlFor="password" className="block text-lg font-body mb-2">Password</label>
            <input
              type={showPassword ? 'text' : 'password'}
              id="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              className="w-full p-3 rounded-lg border border-gray-300 focus:ring-2 ring-accent"
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? 'password-error' : undefined}
            />
            {errors.password && (
              <p id="password-error" className="text-red-500 text-sm mt-1">{errors.password}</p>
            )}
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute top-3 right-3 text-gray-500 hover:text-gray-700"
            >
              {showPassword ? 'Nascondi' : 'Mostra'}
            </button>
          </div>
          <div className="mb-4">
            <button
              type="button"
              onClick={generatePassword}
              className="bg-accent text-white py-3 px-6 rounded-lg hover:bg-accent-dark focus:ring-2 ring-accent"
            >
              Genera Password Sicura
            </button>
            {generatedPassword && (
              <div className="mt-2 flex items-center">
                <input
                  type="text"
                  value={generatedPassword}
                  className="w-full p-3 rounded-lg border border-gray-300 focus:ring-2 ring-accent"
                  readOnly
                />
                <button
                  type="button"
                  onClick={handleCopyPassword}
                  className="ml-2 bg-accent text-white py-2 px-4 rounded-lg hover:bg-accent-dark focus:ring-2 ring-accent"
                >
                  Copia
                </button>
              </div>
            )}
          </div>
          <p className="text-red-500 text-sm mb-4">
            Comunica la password al negoziante in modo sicuro: non verrà più mostrata.
          </p>
          <button
            type="button"
            onClick={handleCreateOwner}
            className="bg-accent text-white py-3 px-6 rounded-lg hover:bg-accent-dark focus:ring-2 ring-accent"
          >
            Crea Account
          </button>
          <button
            type="button"
            onClick={handleSkip}
            className="ml-2 bg-gray-300 text-gray-700 py-3 px-6 rounded-lg hover:bg-gray-400 focus:ring-2 ring-accent"
          >
            Salta
          </button>
        </form>
      )}
    </div>
  );
};

export default CreateStoreForm;
