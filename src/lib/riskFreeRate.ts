/**
 * Live risk-free rate from Finnhub bond yield curve (US 10-year treasury).
 * Cached for 24 hours in-process. Falls back to 5.25% if unavailable.
 *
 * Used as annual rate; callers divide by 252 for daily Sharpe computation.
 */

const FALLBACK_RATE = 0.0525
const CACHE_TTL_MS = 24 * 60 * 60 * 1000

let _cache: { rate: number; fetchedAt: number } | null = null

export async function getRiskFreeRate(): Promise<number> {
  const now = Date.now()
  if (_cache && now - _cache.fetchedAt < CACHE_TTL_MS) {
    return _cache.rate
  }

  const apiKey = process.env.FINNHUB_API_KEY
  if (!apiKey) return FALLBACK_RATE

  try {
    const res = await fetch(
      `https://finnhub.io/api/v1/bond/yield_curve?code=10_year&token=${apiKey}`,
      { next: { revalidate: 86400 } },
    )
    if (!res.ok) return FALLBACK_RATE

    const data = await res.json()

    // Response shape: { series: { maturities: string[], data: [{ date: string, rates: number[] }] } }
    const maturities: string[] = data?.series?.maturities ?? []
    const entries: Array<{ date: string; rates: number[] }> = data?.series?.data ?? []

    if (!maturities.length || !entries.length) return FALLBACK_RATE

    const idx = maturities.findIndex((m: string) => m === '10Y')
    if (idx === -1) return FALLBACK_RATE

    const latest = entries[entries.length - 1]
    const ratePct = latest?.rates?.[idx]
    if (typeof ratePct !== 'number' || !isFinite(ratePct) || ratePct <= 0) return FALLBACK_RATE

    const rate = ratePct / 100
    _cache = { rate, fetchedAt: now }
    return rate
  } catch {
    return FALLBACK_RATE
  }
}
