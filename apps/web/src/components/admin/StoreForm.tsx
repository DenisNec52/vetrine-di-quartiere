import React, { useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { STORE_KIND_LABEL, type Store, type DayHours, type StoreKind, type TimeSlot } from '../../lib/types';
import { WEEK_ORDER, DAY_NAMES } from '../../lib/hours';

interface StoreFormProps {
  store: Store;
  isAdmin: boolean;
  onSaved: (store: Store) => void;
}

export default function StoreForm({ store, isAdmin, onSaved }: StoreFormProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [formData, setFormData] = useState({
    name: store.name,
    slug: store.slug,
    description: store.description || '',
    address: store.address,
    phone: store.phone,
    isActive: store.isActive ?? true,
    ordersModule: store.modules?.orders ?? false,
    guidesModule: store.modules?.guides ?? false,
    latitude: store.latitude?.toString() || '',
    longitude: store.longitude?.toString() || '',
    kind: store.kind ?? '',
  });

  const [hours, setHours] = useState<DayHours[]>(() => 
    WEEK_ORDER.map(d => {
      const existing = store.openingHours.find(h => h.day === d);
      return existing ? { ...existing } : { day: d, slots: [] };
    })
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? (e.target as HTMLInputElement).checked : value
    }));
    if (errors[name]) {
      setErrors(prev => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const handleToggleClosed = (day: number, isClosed: boolean) => {
    setHours(prev => prev.map(h => 
      h.day === day ? { ...h, slots: isClosed ? [] : [{ open: '09:00', close: '13:00' }] } : h
    ));
  };

  const handleAddSlot = (day: number) => {
    setHours(prev => prev.map(h => {
      if (h.day !== day || h.slots.length >= 2) return h;
      const lastSlot = h.slots[h.slots.length - 1];
      const newOpen = lastSlot ? lastSlot.close : '09:00';
      return { ...h, slots: [...h.slots, { open: newOpen, close: '19:00' }] };
    }));
  };

  const handleRemoveSlot = (day: number, index: number) => {
    setHours(prev => prev.map(h => 
      h.day === day ? { ...h, slots: h.slots.filter((_, i) => i !== index) } : h
    ));
  };

  const handleSlotChange = (day: number, index: number, field: keyof TimeSlot, value: string) => {
    setHours(prev => prev.map(h => {
      if (h.day !== day) return h;
      const newSlots = [...h.slots];
      newSlots[index] = { ...newSlots[index], [field]: value };
      return { ...h, slots: newSlots };
    }));
  };

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};
    
    hours.forEach(day => {
      day.slots.forEach((slot, idx) => {
        if (slot.open >= slot.close) {
          newErrors[`hours.${day.day}.${idx}`] = 'L\'orario di chiusura deve essere successivo all\'apertura';
        }
      });
    });

    if (isAdmin) {
      if (!formData.name.trim()) newErrors.name = 'Nome obbligatorio';
      if (!formData.slug.trim()) newErrors.slug = 'Slug obbligatorio';
      if (!/^[a-z0-9-]+$/.test(formData.slug)) newErrors.slug = 'Solo minuscole, numeri e trattini';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setStatus(null);

    if (!validate()) {
      setStatus({ type: 'error', message: 'Controlla i dati inseriti.' });
      return;
    }

    setIsSaving(true);
    try {
      const nullify = (val: string) => val.trim() === '' ? null : val;
      
      const body: any = {
        description: nullify(formData.description),
        address: formData.address,
        phone: formData.phone,
        openingHours: hours,
      };

      if (isAdmin) {
        body.name = formData.name;
        body.slug = formData.slug;
        body.isActive = formData.isActive;
        body.modules = { orders: formData.ordersModule, guides: formData.guidesModule };
        body.latitude = formData.latitude === '' ? null : Number(formData.latitude);
        body.longitude = formData.longitude === '' ? null : Number(formData.longitude);
        body.kind = formData.kind === '' ? null : formData.kind;
      }

      const res = await api.patch<{ store: Store }>(`/api/v1/admin/stores/${store.id}`, body);
      setStatus({ type: 'success', message: 'Modifiche salvate' });
      onSaved(res.store);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setErrors(prev => ({ ...prev, slug: 'Slug già usato' }));
          setStatus({ type: 'error', message: 'Slug già in uso da un altro negozio.' });
        } else if (typeof err.details === 'object' && err.details !== null && 'issues' in err.details) {
          const issues = (err.details as any).issues as { path: string; message: string }[];
          const mapped: Record<string, string> = {};
          issues.forEach(i => mapped[i.path] = i.message);
          setErrors(mapped);
          setStatus({ type: 'error', message: 'Errore di validazione.' });
        } else {
          setStatus({ type: 'error', message: 'Si è verificato un errore durante il salvataggio.' });
        }
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-10 max-w-4xl mx-auto pb-20">
      <div aria-live="polite" className="fixed bottom-8 right-8 z-50">
        {status && (
          <div className={`px-6 py-4 rounded-2xl shadow-xl border ${
            status.type === 'success' ? 'bg-white border-accent text-anthracite' : 'bg-esempio-red text-white'
          }`}>
            {status.message}
          </div>
        )}
      </div>

      <section className="bg-white p-6 md:p-8 rounded-2xl shadow-sm border border-cream-dark">
        <h2 className="font-heading text-2xl mb-6 text-anthracite">Informazioni generali</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="md:col-span-2">
            <label htmlFor="description" className="block text-sm font-medium text-anthracite-soft mb-1">Descrizione breve</label>
            <textarea
              id="description"
              name="description"
              rows={3}
              value={formData.description}
              onChange={handleInputChange}
              className="w-full px-4 py-2 rounded-xl border border-cream-dark focus:ring-2 ring-accent outline-none text-anthracite text-lg"
              placeholder="Una breve presentazione del tuo negozio..."
            />
          </div>
          <div>
            <label htmlFor="address" className="block text-sm font-medium text-anthracite-soft mb-1">Indirizzo</label>
            <input
              id="address"
              name="address"
              type="text"
              value={formData.address ?? ''}
              onChange={handleInputChange}
              className="w-full px-4 py-2 rounded-xl border border-cream-dark focus:ring-2 ring-accent outline-none text-anthracite text-lg"
            />
          </div>
          <div>
            <label htmlFor="phone" className="block text-sm font-medium text-anthracite-soft mb-1">Telefono</label>
            <input
              id="phone"
              name="phone"
              type="tel"
              value={formData.phone ?? ''}
              onChange={handleInputChange}
              className="w-full px-4 py-2 rounded-xl border border-cream-dark focus:ring-2 ring-accent outline-none text-anthracite text-lg"
            />
          </div>
        </div>
      </section>

      <section className="bg-white p-6 md:p-8 rounded-2xl shadow-sm border border-cream-dark">
        <h2 className="font-heading text-2xl mb-6 text-anthracite">Orari di apertura</h2>
        <div className="space-y-6">
          {WEEK_ORDER.map(dayNum => {
            const dayHours = hours.find(h => h.day === dayNum)!;
            const isClosed = dayHours.slots.length === 0;
            
            return (
              <div key={dayNum} className="flex flex-col md:flex-row md:items-start gap-4 pb-6 border-b border-cream-dark last:border-0">
                <div className="w-32 pt-2">
                  <span className="font-bold text-anthracite text-lg">{DAY_NAMES[dayNum]}</span>
                </div>
                
                <div className="flex-1 space-y-4">
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 cursor-pointer group">
                      <input
                        type="checkbox"
                        checked={isClosed}
                        onChange={(e) => handleToggleClosed(dayNum, e.target.checked)}
                        className="w-5 h-5 rounded border-cream-dark text-accent focus:ring-accent"
                      />
                      <span className="text-anthracite group-hover:text-accent transition-colors">Chiuso</span>
                    </label>
                  </div>

                  {!isClosed && (
                    <div className="space-y-3">
                      {dayHours.slots.map((slot, index) => (
                        <div key={index} className="flex flex-wrap items-end gap-3">
                          <label className="flex flex-col text-sm text-anthracite-soft">
                            {`${DAY_NAMES[dayNum]} apertura ${index === 0 ? 'mattina' : 'pomeriggio'}`}
                            <input
                              type="time"
                              value={slot.open}
                              onChange={(e) => handleSlotChange(dayNum, index, 'open', e.target.value)}
                              className="min-h-11 px-3 rounded-xl border border-cream-dark text-lg text-anthracite"
                            />
                          </label>
                          <label className="flex flex-col text-sm text-anthracite-soft">
                            {`${DAY_NAMES[dayNum]} chiusura ${index === 0 ? 'mattina' : 'pomeriggio'}`}
                            <input
                              type="time"
                              value={slot.close}
                              onChange={(e) => handleSlotChange(dayNum, index, 'close', e.target.value)}
                              className="min-h-11 px-3 rounded-xl border border-cream-dark text-lg text-anthracite"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => handleRemoveSlot(dayNum, index)}
                            className="min-h-11 px-4 rounded-xl border border-cream-dark text-anthracite hover:bg-cream"
                          >
                            Rimuovi
                          </button>
                        </div>
                      ))}
                      {dayHours.slots.length < 2 && (
                        <button
                          type="button"
                          onClick={() => handleAddSlot(dayNum)}
                          className="min-h-11 px-4 rounded-xl text-esempio-red font-semibold hover:bg-cream"
                        >
                          + Aggiungi fascia
                        </button>
                      )}
                      {Object.entries(errors).filter(([k]) => k.startsWith(`hours.${dayNum}.`)).slice(0, 1).map(([k, msg]) => (
                        <p key={k} role="alert" className="text-sm text-red-700">{msg}</p>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {isAdmin && (
        <section aria-labelledby="modules-title" className="space-y-2">
          <div className="pb-4">
            <label htmlFor="store-kind" className="block font-bold mb-1">Tipo di negozio</label>
            <select id="store-kind" name="kind" value={formData.kind} onChange={handleInputChange}
              className="min-h-11 border border-cream-dark px-3 rounded-xl w-full sm:w-auto">
              <option value="">Non indicato</option>
              {(Object.keys(STORE_KIND_LABEL) as StoreKind[]).map((k) => <option key={k} value={k}>{STORE_KIND_LABEL[k]}</option>)}
            </select>
            <p className="text-sm text-anthracite-soft mt-1">Dice a Google che attività è (per esempio "macelleria"): aiuta a comparire nelle ricerche giuste.</p>
          </div>
          <h3 id="modules-title" className="text-xl font-bold">Moduli</h3>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              name="ordersModule"
              checked={formData.ordersModule}
              onChange={handleInputChange}
              className="mt-1 w-5 h-5 rounded border-cream-dark text-accent focus:ring-accent"
            />
            <span>
              <span className="font-bold">Ordini e disponibilità</span>
              <span className="block text-sm text-anthracite-soft">
                Il negozio potrà impostare le quantità giornaliere per negozio, telefono e online e vedere il riepilogo.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              name="guidesModule"
              checked={formData.guidesModule}
              onChange={handleInputChange}
              className="mt-1 w-5 h-5 rounded border-cream-dark text-accent focus:ring-accent"
            />
            <span>
              <span className="font-bold">Guide alle carni</span>
              <span className="block text-sm text-anthracite-soft">
                Il negozio potrà pubblicare una pagina per ogni carne (bovino, suino, pollame, agnello, vitello) con conservazione, cottura e allergeni.
              </span>
            </span>
          </label>
        </section>
      )}

      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={isSaving}
          className="min-h-11 px-8 py-3 rounded-full bg-esempio-red text-white font-semibold text-lg disabled:opacity-60"
        >
          {isSaving ? 'Salvataggio…' : 'Salva'}
        </button>
      </div>
    </form>
  );
}
