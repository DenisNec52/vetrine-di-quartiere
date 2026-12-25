import { useState } from 'react';

// "Condividi": sul telefono apre il menu di sistema (WhatsApp, Messaggi...); dove non c'è, propone
// WhatsApp e "Copia link". Il passaparola è il canale principale dei negozi di quartiere.
// `path` è relativo (/negozio/...): l'indirizzo completo si calcola nel browser, al momento del tocco.
export default function ShareButton({ title, text, path, variant = 'light' }: {
  title: string; text: string; path: string; variant?: 'light' | 'outline';
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = typeof window === 'undefined' ? path : new URL(path, window.location.origin).toString();

  const share = async () => {
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ title, text, url }); } catch { /* condivisione annullata */ }
      return;
    }
    setOpen((v) => !v);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* appunti non disponibili: resta il link WhatsApp */ }
  };

  const style = variant === 'light'
    ? 'border border-white text-white hover:bg-white/10 focus-visible:ring-white'
    : 'border border-anthracite/15 text-anthracite bg-white hover:bg-cream focus-visible:ring-accent';
  return (
    <div className="relative">
      <button type="button" data-track="share" onClick={share} aria-expanded={open}
        className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-3 rounded-full font-semibold text-base transition-colors active:scale-95 focus-visible:ring-2 focus-visible:ring-offset-2 ${style}`}>
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
        </svg>
        Condividi
      </button>
      {open && (
        <div className="absolute z-20 mt-2 left-0 w-60 rounded-2xl bg-white text-anthracite shadow-lg border border-cream-dark p-2">
          <a href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener noreferrer"
            className="flex min-h-11 items-center rounded-xl px-3 hover:bg-cream">Invia su WhatsApp</a>
          <button type="button" onClick={copy} className="flex w-full min-h-11 items-center rounded-xl px-3 hover:bg-cream text-left">
            {copied ? 'Link copiato ✓' : 'Copia link'}
          </button>
        </div>
      )}
    </div>
  );
}
