import type { Store } from '../../lib/types'

// Avviso fisso sul negozio dimostrativo: nessuno deve scambiarlo per un'attività vera.
export default function DemoBanner({ store }: { store: Pick<Store, 'demo'> }) {
  if (!store.demo) return null
  return (
    <p role="note" className="bg-anthracite px-4 py-3 text-center text-base text-white">
      Sito dimostrativo: negozio, prezzi e contatti sono inventati.{' '}
      <a href="/demo/crediti.html" className="underline underline-offset-4">Crediti delle foto</a>
    </p>
  )
}
