import { useEffect } from 'react'
import { trackClick, type ClickAction } from './extras'

const ACTIONS = new Set<ClickAction>(['call', 'directions', 'order', 'share', 'review'])

/**
 * Conta i tocchi sui pulsanti segnati con data-track="call|directions|order|share|review" in tutta la pagina.
 * Un solo ascoltatore: i componenti non devono conoscere il negozio, basta l'attributo sul link.
 */
export function useClickTracking(storeSlug: string | undefined) {
  useEffect(() => {
    if (!storeSlug) return
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.('[data-track]')
      const action = el?.getAttribute('data-track') as ClickAction | null
      if (action && ACTIONS.has(action)) trackClick(storeSlug, action)
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [storeSlug])
}
