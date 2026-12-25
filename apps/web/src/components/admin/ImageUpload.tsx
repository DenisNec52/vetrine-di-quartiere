import React, { useState, useId } from 'react';
import { api, ApiError } from '../../lib/api';
import { isSafeUrl } from '../../lib/url';

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 4 * 1024 * 1024;

const SERVER_ERRORS: Record<number, string> = {
  413: 'La foto supera 4 MB.',
  415: 'Formato non ammesso: usa JPG, PNG o WebP.',
  422: 'Foto non leggibile o troppo grande in pixel (massimo 12000 per lato).',
  429: 'Troppi caricamenti, riprova tra qualche minuto.',
  503: 'Caricamento foto non ancora configurato.',
};

interface ImageUploadProps {
  label: string;
  currentUrl: string | null;
  uploadPath: string;
  deletePath: string;
  onUploaded(result: unknown): void;
  onRemoved(result: unknown): void;
  disabled?: boolean;
}

// I controlli qui sono solo per dare subito un messaggio chiaro: il server ricontrolla tipo (sui byte) e peso.
const ImageUpload: React.FC<ImageUploadProps> = ({ label, currentUrl, uploadPath, deletePath, onUploaded, onRemoved, disabled }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const id = useId();

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = ''; // permette di riscegliere lo stesso file
    if (!file) return;
    setError(null);
    setSuccess(null);
    if (!ACCEPTED.includes(file.type)) return setError('Formato non ammesso: usa JPG, PNG o WebP.');
    if (file.size > MAX_BYTES) return setError('La foto supera 4 MB: riducila e riprova.');

    setBusy(true);
    try {
      onUploaded(await api.upload<unknown>(uploadPath, file));
      setSuccess('Foto aggiornata.');
    } catch (err) {
      setError((err instanceof ApiError && SERVER_ERRORS[err.status]) || 'Caricamento non riuscito. Riprova.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (!window.confirm('Rimuovere la foto?')) return;
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      onRemoved(await api.delJson<unknown>(deletePath));
      setSuccess('Foto rimossa.');
    } catch {
      setError('Rimozione non riuscita. Riprova.');
    } finally {
      setBusy(false);
    }
  };

  const locked = busy || disabled;

  return (
    <div className="flex flex-col items-start gap-3">
      <span className="font-semibold">{label}</span>
      {isSafeUrl(currentUrl) ? (
        <img src={currentUrl} alt={label} className="rounded-xl object-cover h-40 w-full max-w-sm border border-cream-dark" />
      ) : (
        <div className="border-2 border-dashed border-cream-dark rounded-xl h-40 w-full max-w-sm flex items-center justify-center">
          <p className="text-anthracite-soft">Nessuna immagine</p>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <label
          htmlFor={id}
          className={`min-h-11 inline-flex items-center bg-accent text-white px-4 rounded-xl font-semibold focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-accent ${locked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
        >
          Scegli foto
          <input
            id={id}
            type="file"
            accept={ACCEPTED.join(',')}
            onChange={handleFileChange}
            disabled={locked}
            className="sr-only"
          />
        </label>
        {currentUrl && (
          <button
            type="button"
            onClick={handleRemove}
            disabled={locked}
            className="min-h-11 px-4 rounded-xl border border-esempio-red text-esempio-red font-semibold disabled:opacity-60"
          >
            Rimuovi foto
          </button>
        )}
      </div>
      <p aria-live="polite" className="text-sm">
        {busy ? 'Caricamento…' : success && <span className="text-green-700">{success}</span>}
      </p>
      {error && <p role="alert" className="text-esempio-red text-sm">{error}</p>}
      <p className="text-anthracite-soft text-sm">JPG, PNG o WebP, massimo 4 MB. La foto viene ottimizzata automaticamente.</p>
    </div>
  );
};

export default ImageUpload;
