import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import '@fontsource/inter/400.css'
import '@fontsource/inter/600.css'
import '@fontsource/playfair-display/700.css'
import './index.css'
import Home from './pages/Home'
import OrderPage from './pages/OrderPage'
import StorePage from './pages/StorePage'
import NotFound from './pages/NotFound'
import ProductPage from './pages/ProductPage'
import GuidePage from './pages/GuidePage'
import RequireRole from './components/RequireRole'

// Login e pannello si scaricano solo quando servono: chi apre una vetrina dal telefono non li carica.
const Login = lazy(() => import('./pages/admin/Login'))
const Dashboard = lazy(() => import('./pages/admin/Dashboard'))
const loading = <div className="min-h-screen bg-cream" aria-busy="true" />
const lazyPage = (page: React.ReactNode) => <Suspense fallback={loading}>{page}</Suspense>

const router = createBrowserRouter([
  { path: '/', element: <Home /> },
  { path: '/login', element: lazyPage(<Login />) },
  { path: '/admin', element: <RequireRole role="admin">{lazyPage(<Dashboard mode="admin" />)}</RequireRole> },
  { path: '/area-proprietario', element: <RequireRole role="shop_owner">{lazyPage(<Dashboard mode="owner" />)}</RequireRole> },
  { path: '/negozio/:slug', element: <StorePage /> },
  { path: '/negozio/:slug/login', element: lazyPage(<Login />) },
  { path: '/negozio/:slug/ordina', element: <OrderPage /> },
  { path: '/negozio/:slug/prodotti/:productSlug', element: <ProductPage /> },
  { path: '/negozio/:slug/carni/:categorySlug', element: <GuidePage /> },
  { path: '*', element: <NotFound /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
