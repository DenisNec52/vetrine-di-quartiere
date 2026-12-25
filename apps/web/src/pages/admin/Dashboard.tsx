import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import type { Store } from '../../lib/types';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../store/auth';
import StoreForm from '../../components/admin/StoreForm';
import ThemeEditor from '../../components/admin/ThemeEditor';
import CategoryManager from '../../components/admin/CategoryManager';
import ProductManager from '../../components/admin/ProductManager';
import CreateStoreForm from '../../components/admin/CreateStoreForm';
import OwnersManager from '../../components/admin/OwnersManager';
import UsersManager from '../../components/admin/UsersManager';
import StockManager from '../../components/admin/StockManager';
import StockSummaryPanel from '../../components/admin/StockSummaryPanel';
import OrdersHub from '../../components/admin/OrdersHub';
import GuidesManager from '../../components/admin/GuidesManager';
import ShopExtrasForm from '../../components/admin/ShopExtrasForm';
import StatsPanel from '../../components/admin/StatsPanel';
import PromotePanel from '../../components/admin/PromotePanel';
import { notificationsSupported, notifyNewOrders, playChime } from '../../lib/extras';
import OrderingSettingsForm from '../../components/admin/OrderingSettingsForm';
import { LOGIN_PATH, storePath } from '../../lib/routes';

// mode="admin": tutti i negozi, creazione negozi e account. mode="owner": solo il proprio negozio
// (il backend restituisce comunque soltanto quello: il filtro vero è lato server).
export default function Dashboard({ mode }: { mode: 'admin' | 'owner' }) {
  const navigate = useNavigate();
  const { user, logout, fetchMe } = useAuth();
  const [stores, setStores] = useState<Store[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [requestedTab, setActiveTab] = useState<string>('orders');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [adminView, setAdminView] = useState<'stores' | 'users'>('stores');

  const isAdmin = mode === 'admin' && user?.role === 'admin';
  // Nuovi ordini online da confermare: controllo ogni minuto, solo con il modulo ordini attivo.
  const ordersOn = !!stores.find((s) => s.id === selectedStoreId)?.modules?.orders;
  const guidesOn = !!stores.find((s) => s.id === selectedStoreId)?.modules?.guides;
  const [pendingState, setPending] = useState<{ storeId: string | null; count: number }>({ storeId: null, count: 0 });
  // Un ordine confermato o annullato dal pannello: il contatore si ricalcola subito.
  const [pendingTick, setPendingTick] = useState(0);
  const pending = ordersOn && pendingState.storeId === selectedStoreId ? pendingState.count : 0;
  // Avvisi: se il numero di ordini da confermare cresce, suono + notifica (se permessa) + numero nel titolo.
  const lastCount = useRef<{ storeId: string | null; count: number | null }>({ storeId: null, count: null });
  const [notifPermission, setNotifPermission] = useState(() => (notificationsSupported() ? Notification.permission : 'denied'));
  useEffect(() => {
    if (!ordersOn || !selectedStoreId) return;
    let ignore = false;
    const check = () => api.get<{ count: number }>(`/api/v1/admin/stores/${selectedStoreId}/orders/pending`)
      .then((r) => {
        if (ignore) return;
        const prev = lastCount.current;
        if (prev.storeId === selectedStoreId && prev.count !== null && r.count > prev.count) {
          playChime();
          notifyNewOrders(r.count);
        }
        lastCount.current = { storeId: selectedStoreId, count: r.count };
        setPending({ storeId: selectedStoreId, count: r.count });
      })
      .catch(() => { /* il contatore non è essenziale: si riprova al giro dopo */ });
    void check();
    const timer = window.setInterval(check, 60_000);
    return () => { ignore = true; window.clearInterval(timer); };
  }, [ordersOn, selectedStoreId, pendingTick]);
  // Prima la pagina Ordini (stato, da confermare, quantità online); le impostazioni del negozio a parte.
  const tabs = [
    ...(ordersOn ? [{ id: 'orders', label: pending ? `Ordini (${pending} da confermare)` : 'Ordini' }] : []),
    { id: 'products', label: 'Prodotti' },
    { id: 'categories', label: 'Categorie' },
    ...(guidesOn ? [{ id: 'guides', label: 'Guide alle carni' }] : []),
    { id: 'theme', label: 'Aspetto e foto' },
    { id: 'extras', label: 'Offerte e chiusure' },
    { id: 'promote', label: 'Fatti trovare' },
    { id: 'stats', label: 'Statistiche' },
    { id: 'store', label: 'Impostazioni' },
    ...(ordersOn ? [{ id: 'stock', label: 'Disponibilità dettagliata' }, { id: 'summary', label: 'Riepilogo' }] : []),
    ...(isAdmin ? [{ id: 'owners', label: 'Account' }] : []),
  ];
  // Se la scheda scelta non esiste per il negozio selezionato (modulo spento), si torna a "Negozio".
  const activeTab = tabs.some((t) => t.id === requestedTab) ? requestedTab : 'products';

  useEffect(() => {
    async function loadStores() {
      try {
        const data = await api.get<{ stores: Store[] }>('/api/v1/admin/stores');
        setStores(data.stores);
        if (data.stores.length > 0) {
          setSelectedStoreId(data.stores[0].id);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await fetchMe();
        } else {
          setError('Impossibile caricare i negozi. Riprova più tardi.');
        }
      } finally {
        setLoading(false);
      }
    }
    loadStores();
  }, [fetchMe]);

  const handleLogout = async () => {
    await logout();
    navigate(LOGIN_PATH, { replace: true });
  };

  const handleStoreSaved = (updated: Store) => {
    setStores(prev => prev.map(s => s.id === updated.id ? updated : s));
  };

  const handleStoreCreated = (newStore: Store) => {
    setStores(prev => [...prev, newStore]);
    setSelectedStoreId(newStore.id);
    setIsCreateOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const currentIndex = tabs.findIndex(t => t.id === activeTab);
    if (e.key === 'ArrowRight') {
      const next = (currentIndex + 1) % tabs.length;
      setActiveTab(tabs[next].id);
      (document.getElementById(`tab-${tabs[next].id}`) as HTMLElement)?.focus();
    } else if (e.key === 'ArrowLeft') {
      const next = (currentIndex - 1 + tabs.length) % tabs.length;
      setActiveTab(tabs[next].id);
      (document.getElementById(`tab-${tabs[next].id}`) as HTMLElement)?.focus();
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center font-sans" aria-live="polite">
        <p className="text-anthracite-soft text-lg">Caricamento in corso...</p>
      </div>
    );
  }

  const selectedStore = stores.find(s => s.id === selectedStoreId);
  const roleLabel = user?.role === 'admin' ? 'Amministratore' : 'Negoziante';

  return (
    <div className="min-h-screen bg-cream font-sans text-anthracite pb-12">
      <header className="bg-white border-b border-cream-dark px-4 py-4 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold">{isAdmin ? 'Amministrazione' : 'Area proprietario'}</h1>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-sm text-anthracite-soft">{user?.username ? `@${user.username}` : user?.email}</span>
              <span className="bg-anthracite text-white text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded font-bold">
                {roleLabel}
              </span>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="text-esempio-red border border-esempio-red px-4 py-2 rounded-xl text-sm font-bold hover:bg-esempio-red hover:text-white transition-colors cursor-pointer"
          >
            Esci
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 mt-8">
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-2xl mb-8" role="alert">
            {error}
          </div>
        )}

        {isAdmin && (
          <nav aria-label="Sezioni amministrazione" className="mb-6 inline-flex bg-white border border-cream-dark rounded-xl p-1">
            {([['stores', 'Negozi'], ['users', 'Utenti']] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={adminView === id}
                onClick={() => setAdminView(id)}
                className={`min-h-11 px-5 rounded-lg text-sm font-bold cursor-pointer transition-colors ${
                  adminView === id ? 'bg-anthracite text-white' : 'text-anthracite-soft hover:text-anthracite'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        )}

        {isAdmin && adminView === 'users' && user && (
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-cream-dark">
            <UsersManager currentUserId={user.id} stores={stores} />
          </div>
        )}

        {isAdmin && adminView === 'stores' && (
          <section className="mb-8 space-y-4">
            <div className="flex flex-wrap items-end gap-4">
              <div className="flex-1 min-w-[240px]">
                <label htmlFor="store-selector" className="block text-sm font-bold mb-1.5">
                  Seleziona Negozio
                </label>
                <select
                  id="store-selector"
                  value={selectedStoreId || ''}
                  onChange={(e) => setSelectedStoreId(e.target.value)}
                  className="w-full bg-white border border-cream-dark rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-esempio-red outline-none"
                >
                  {stores.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <button
                onClick={() => setIsCreateOpen(!isCreateOpen)}
                className="bg-anthracite text-white px-6 py-2.5 rounded-xl font-bold hover:opacity-90 transition-opacity cursor-pointer"
              >
                {isCreateOpen ? 'Annulla' : 'Nuovo negozio'}
              </button>
            </div>

            {isCreateOpen && (
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-cream-dark">
                <h2 className="text-lg font-bold mb-4">Crea nuovo negozio</h2>
                <CreateStoreForm onCreated={handleStoreCreated} />
              </div>
            )}
          </section>
        )}

        {isAdmin && adminView === 'users' ? null : selectedStore ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-2xl font-bold">{selectedStore.name}</h2>
              <a
                href={storePath(selectedStore.slug)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-anthracite-soft hover:text-anthracite font-medium flex items-center gap-1"
              >
                Vedi vetrina <span aria-hidden="true">↗</span>
              </a>
            </div>

            {ordersOn && notifPermission === 'default' && (
              <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-cream-dark bg-white p-4">
                <p className="flex-1 min-w-[200px]">Vuoi un avviso quando arriva un ordine online? Funziona finché il pannello resta aperto.</p>
                <button type="button" className="min-h-11 px-5 rounded-full bg-anthracite text-white font-bold cursor-pointer"
                  onClick={() => { void Notification.requestPermission().then(setNotifPermission); playChime(); }}>
                  Attiva avvisi
                </button>
              </div>
            )}
            <div className="bg-white rounded-2xl shadow-sm border border-cream-dark overflow-hidden">
              <div role="tablist" className="flex border-b border-cream-dark overflow-x-auto no-scrollbar" onKeyDown={handleKeyDown}>
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    id={`tab-${tab.id}`}
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    aria-controls={`panel-${tab.id}`}
                    tabIndex={activeTab === tab.id ? 0 : -1}
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-6 py-4 text-sm font-bold whitespace-nowrap transition-colors cursor-pointer border-b-2 ${
                      activeTab === tab.id
                        ? 'border-esempio-red text-esempio-red'
                        : 'border-transparent text-anthracite-soft hover:text-anthracite'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="p-6">
                <div
                  id={`panel-store`}
                  role="tabpanel"
                  aria-labelledby="tab-store"
                  hidden={activeTab !== 'store'}
                >
                  {activeTab === 'store' && (
                    <div className="space-y-10">
                      <StoreForm
                        store={selectedStore}
                        isAdmin={isAdmin}
                        onSaved={handleStoreSaved}
                      />
                      {ordersOn && (
                        <section aria-labelledby="ordering-settings-title" className="space-y-4 border-t border-cream-dark pt-8">
                          <h2 id="ordering-settings-title" className="font-heading text-2xl text-anthracite">Ordini online</h2>
                          <p className="text-sm text-anthracite-soft">Per aprire o chiudere gli ordini usa la scheda Ordini.</p>
                          <OrderingSettingsForm key={selectedStore.id} store={selectedStore} onSaved={handleStoreSaved} />
                        </section>
                      )}
                    </div>
                  )}
                </div>

                <div
                  id={`panel-theme`}
                  role="tabpanel"
                  aria-labelledby="tab-theme"
                  hidden={activeTab !== 'theme'}
                >
                  {activeTab === 'theme' && (
                    <ThemeEditor
                      store={selectedStore}
                      onSaved={handleStoreSaved}
                    />
                  )}
                </div>

                <div
                  id={`panel-categories`}
                  role="tabpanel"
                  aria-labelledby="tab-categories"
                  hidden={activeTab !== 'categories'}
                >
                  {activeTab === 'categories' && (
                    <CategoryManager storeId={selectedStore.id} />
                  )}
                </div>

                <div
                  id={`panel-products`}
                  role="tabpanel"
                  aria-labelledby="tab-products"
                  hidden={activeTab !== 'products'}
                >
                  {activeTab === 'products' && (
                    <ProductManager store={selectedStore} />
                  )}
                </div>

                {activeTab === 'orders' && (
                  <div id="panel-orders" role="tabpanel" aria-labelledby="tab-orders">
                    <OrdersHub store={selectedStore} onStoreSaved={handleStoreSaved} refreshKey={pending}
                      onOrdersChanged={() => setPendingTick((n) => n + 1)} onOpenSettings={() => setActiveTab('store')} />
                  </div>
                )}
                {activeTab === 'extras' && (
                  <div id="panel-extras" role="tabpanel" aria-labelledby="tab-extras">
                    <ShopExtrasForm key={selectedStore.id} store={selectedStore} onSaved={handleStoreSaved} />
                  </div>
                )}
                {activeTab === 'promote' && (
                  <div id="panel-promote" role="tabpanel" aria-labelledby="tab-promote">
                    <PromotePanel store={selectedStore} />
                  </div>
                )}
                {activeTab === 'stats' && (
                  <div id="panel-stats" role="tabpanel" aria-labelledby="tab-stats">
                    <StatsPanel storeId={selectedStore.id} />
                  </div>
                )}
                {activeTab === 'guides' && (
                  <div id="panel-guides" role="tabpanel" aria-labelledby="tab-guides">
                    <GuidesManager storeId={selectedStore.id} storeSlug={selectedStore.slug} />
                  </div>
                )}
                {activeTab === 'stock' && (
                  <div id="panel-stock" role="tabpanel" aria-labelledby="tab-stock">
                    <StockManager storeId={selectedStore.id} />
                  </div>
                )}
                {activeTab === 'summary' && (
                  <div id="panel-summary" role="tabpanel" aria-labelledby="tab-summary">
                    <StockSummaryPanel storeId={selectedStore.id} />
                  </div>
                )}

                {isAdmin && (
                  <div id="panel-owners" role="tabpanel" aria-labelledby="tab-owners" hidden={activeTab !== 'owners'}>
                    {activeTab === 'owners' && <OwnersManager storeId={selectedStore.id} />}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          !loading && !isCreateOpen && (
            <div className="text-center py-20 bg-white rounded-2xl border border-cream-dark">
              <p className="text-anthracite-soft">Nessun negozio trovato.</p>
            </div>
          )
        )}
      </main>
    </div>
  );
}
