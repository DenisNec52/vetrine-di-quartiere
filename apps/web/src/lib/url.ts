/** true solo per URL http/https assoluti e per le foto dimostrative: blocca javascript:, data:, ecc. in src/href. */
export function isSafeUrl(u: string | null | undefined): u is string {
  if (!u) return false
  if (/^\/demo\/[a-z0-9-]+\.webp$/.test(u)) return true // foto del negozio dimostrativo, dentro il sito
  try {
    const { protocol } = new URL(u)
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}
