import { formatCurrency as _formatCurrency, formatPercentage, formatLargeNumber } from '@/utils'

export { formatCurrency, formatPercentage, formatLargeNumber } from '@/utils'

/** Convert basis-points (e.g. 50) to a human "0.50%" string. */
export function formatBps(bps: number): string {
  if (bps <= 0) return '—'
  return `${(bps / 100).toFixed(2)}%`
}

/** Format a USD amount. Alias of the utils version with a shorter import path. */
export function formatUSD(value: number): string {
  return _formatCurrency(value, 'USD', 2, 2)
}
