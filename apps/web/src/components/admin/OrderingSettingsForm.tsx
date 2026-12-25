import React, { useState } from 'react';
import { api, ApiError } from '../../lib/api';
import type { OrderingSettings, Store } from '../../lib/types';

const DEFAULTS: OrderingSettings = { onlineEnabled: false, autoConfirm: false, slotMinutes: 30, cutoffMinutes: 120, daysAhead: 2, privacyNotice: null };

// Impostazioni degli ordini online dalla vetrina (fasce, chiusura, giorni, privacy). Le gestisce l'owner (e l'admin); il modulo lo accende l'admin.
const OrderingSettingsForm: React.FC<{ store: Store; onSaved: (s: Store) => void }> = ({ store, onSaved }) => {
  const initial = { ...DEFAULTS, ...store.ordering };
  const [draft, setDraft] = useState<OrderingSettings>(initial);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (patch: Partial<OrderingSettings>) => { setDraft((d) => ({ ...d, ...patch })); setMsg(null); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api.patch<{ store: Store }>(`/api/v1/admin/stores/${store.id}/ordering`, {
        // Apertura e conferma automatica si cambiano dalla pagina Ordini: qui non si toccano.
        slotMinutes: draft.slotMinutes, cutoffMinutes: draft.cutoffMinutes, daysAhead: draft.daysAhead,
        privacyNotice: draft.privacyNotice?.trim() || null,
      });
      onSaved(r.store);
      setMsg({ ok: true, text: 'Salvato' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Errore, riprova.' });
    } finally {
      setSaving(false);
    }
  };

  const field = 'min-h-11 border border-cream-dark px-3 rounded-xl w-full';
  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="ord-slot" className="block text-sm text-anthracite mb-1">Fasce di ritiro</label>
          <select id="ord-slot" value={draft.slotMinutes} onChange={(e) => set({ slotMinutes: Number(e.target.value) as 15 | 30 | 60 })} className={field}>
            <option value={15}>ogni 15 minuti</option>
            <option value={30}>ogni 30 minuti</option>
            <option value={60}>ogni ora</option>
          </select>
        </div>
        <div>
          <label htmlFor="ord-cutoff" className="block text-sm text-anthracite mb-1">Chiudi gli ordini prima del ritiro</label>
          <select id="ord-cutoff" value={draft.cutoffMinutes} onChange={(e) => set({ cutoffMinutes: Number(e.target.value) })} className={field}>
            {[30, 60, 120, 180, 240, 720, 1440].map((m) => (
              <option key={m} value={m}>{m < 60 ? `${m} minuti` : m === 1440 ? '1 giorno' : `${m / 60} ore`}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ord-days" className="block text-sm text-anthracite mb-1">Ordinabile fino a</label>
          <select id="ord-days" value={draft.daysAhead} onChange={(e) => set({ daysAhead: Number(e.target.value) })} className={field}>
            {[0, 1, 2, 3, 5, 7, 14].map((d) => <option key={d} value={d}>{d === 0 ? 'solo oggi' : `${d} giorni dopo`}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="ord-privacy" className="block text-sm text-anthracite mb-1">Informativa privacy mostrata ai clienti</label>
        <textarea id="ord-privacy" rows={4} maxLength={3000} value={draft.privacyNotice ?? ''} onChange={(e) => set({ privacyNotice: e.target.value })}
          placeholder="Vuoto = testo base: dati usati solo per l'ordine, cancellati 90 giorni dopo il ritiro. Meglio inserire il testo del negozio."
          className={`${field} py-2`} />
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving} className="min-h-11 bg-accent text-white px-4 rounded-xl disabled:opacity-60">{saving ? 'Salvataggio…' : 'Salva impostazioni'}</button>
        {msg && <span role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-accent' : 'text-esempio-red'}>{msg.text}</span>}
      </div>
    </form>
  );
};

export default OrderingSettingsForm;
