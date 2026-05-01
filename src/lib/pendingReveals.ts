const STORAGE_KEY = 'zk:pending-reveals'

export interface StoredReveal {
  commitmentHex: string
  tokenIn: string   // bigint as decimal string (field element)
  tokenOut: string
  amountIn: string
  amountOut: string
  salt: string
}

export function saveRevealPreimage(reveal: StoredReveal): void {
  if (typeof window === 'undefined') return
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    const existing: StoredReveal[] = stored ? JSON.parse(stored) : []
    if (!existing.some(r => r.commitmentHex === reveal.commitmentHex)) {
      existing.push(reveal)
      localStorage.setItem(STORAGE_KEY, JSON.stringify(existing))
    }
  } catch { /* localStorage unavailable */ }
}

export function loadPendingReveals(): StoredReveal[] {
  if (typeof window === 'undefined') return []
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored ? JSON.parse(stored) : []
  } catch {
    return []
  }
}

export function removeRevealPreimage(commitmentHex: string): void {
  if (typeof window === 'undefined') return
  try {
    const existing = loadPendingReveals()
    const updated = existing.filter(r => r.commitmentHex !== commitmentHex)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
  } catch { /* ignore */ }
}
