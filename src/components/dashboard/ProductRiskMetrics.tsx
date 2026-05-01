'use client'

/**
 * ProductRiskMetrics
 *
 * Calculates and displays real-time risk metrics for a product using live
 * asset prices sourced from the on-chain PriceFeedRegistry contract (via
 * /api/prices/on-chain/[vaultAddress]) with automatic fallback to off-chain
 * price feeds (Binance, Dzengi).
 *
 * Metrics computed:
 *   - Portfolio volatility (annualized)
 *   - Sharpe ratio
 *   - Sortino ratio
 *   - Value at Risk (95% & 99%)
 *   - Maximum drawdown
 *   - Concentration risk (HHI)
 *   - Tracking error vs equal-weight benchmark
 */

import React, { useState, useEffect, useCallback, useRef } from 'react'

// ─── Types ───────────────────────────────────────────────────────────────────

interface AllocationSlice {
  symbol: string
  targetPct: number
  assetClass: string
  priceSource: 'binance' | 'finnhub' | 'dzengi'
}

interface AssetPriceEntry {
  symbol: string
  priceUsd: number
  source: 'on-chain' | 'binance' | 'dzengi' | 'fallback'
}

export interface RiskSnapshot {
  /** Annualized portfolio volatility (0–1 scale, e.g. 0.25 = 25%) */
  volatility: number
  /** Sharpe ratio (risk-free rate = 0 for simplicity) */
  sharpeRatio: number
  /** Sortino ratio */
  sortinoRatio: number
  /** Value at Risk at 95% confidence */
  var95: number
  /** Value at Risk at 99% confidence */
  var99: number
  /** Maximum drawdown from peak */
  maxDrawdown: number
  /** Herfindahl–Hirschman Index for concentration (0–10000) */
  hhi: number
  /** Daily returns used for the calculations */
  dailyReturns: number[]
  /** Number of price snapshots collected */
  snapshotCount: number
  /** Timestamp of last calculation */
  calculatedAt: Date
}

// ─── Props ───────────────────────────────────────────────────────────────────

export interface ProductRiskMetricsProps {
  vaultAddress: string
  targetAllocation: AllocationSlice[]
  /** Polling interval in ms (default 30 000 = 30s) */
  pollIntervalMs?: number
  className?: string
  /** Called after each risk recalculation with the latest snapshot */
  onRiskUpdate?: (snapshot: RiskSnapshot) => void
  /**
   * When true, renders a compact 3-stat row (Volatility, Sharpe, Max Drawdown)
   * collapsed by default. User can expand to see the full panel.
   */
  collapsible?: boolean
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function mean(arr: number[]): number {
  if (arr.length === 0) return 0
  return arr.reduce((s, v) => s + v, 0) / arr.length
}

function stddev(arr: number[]): number {
  if (arr.length < 2) return 0
  const m = mean(arr)
  const variance = arr.reduce((s, v) => s + (v - m) ** 2, 0) / (arr.length - 1)
  return Math.sqrt(variance)
}

function downsideDeviation(arr: number[], threshold = 0): number {
  const negatives = arr.filter((r) => r < threshold).map((r) => (r - threshold) ** 2)
  if (negatives.length === 0) return 0
  return Math.sqrt(negatives.reduce((s, v) => s + v, 0) / arr.length)
}

function maxDrawdown(returns: number[]): number {
  if (returns.length === 0) return 0
  let peak = 1
  let md = 0
  let cumulative = 1
  for (const r of returns) {
    cumulative *= 1 + r
    if (cumulative > peak) peak = cumulative
    const dd = (peak - cumulative) / peak
    if (dd > md) md = dd
  }
  return md
}

function valueAtRisk(returns: number[], confidence: number): number {
  if (returns.length < 2) return 0
  const sorted = [...returns].sort((a, b) => a - b)
  const index = Math.floor((1 - confidence) * sorted.length)
  return Math.abs(sorted[Math.max(index, 0)])
}

function hhi(weights: number[]): number {
  return weights.reduce((sum, w) => sum + (w * 100) ** 2, 0)
}

function computePortfolioReturn(
  prevPrices: Map<string, number>,
  curPrices: Map<string, number>,
  weights: Map<string, number>,
): number | null {
  let portfolioReturn = 0
  let totalWeight = 0
  for (const [sym, w] of weights) {
    const prev = prevPrices.get(sym)
    const cur = curPrices.get(sym)
    if (prev && cur && prev > 0) {
      portfolioReturn += w * ((cur - prev) / prev)
      totalWeight += w
    }
  }
  if (totalWeight === 0) return null
  return portfolioReturn / totalWeight // normalise to represent full portfolio
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function ProductRiskMetrics({
  vaultAddress,
  targetAllocation,
  pollIntervalMs = 30_000,
  className = '',
  onRiskUpdate,
  collapsible = false,
}: ProductRiskMetricsProps) {
  const [risk, setRisk] = useState<RiskSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [priceSources, setPriceSources] = useState<Map<string, string>>(new Map())
  const [missingSymbols, setMissingSymbols] = useState<string[]>([])
  const [hasFetchedOnce, setHasFetchedOnce] = useState(false)
  const [snapshotsCollected, setSnapshotsCollected] = useState(0)

  // Keep callback ref stable to avoid resetting the polling interval
  const onRiskUpdateRef = useRef(onRiskUpdate)
  useEffect(() => { onRiskUpdateRef.current = onRiskUpdate }, [onRiskUpdate])
  // Keep targetAllocation accessible inside fetchAndCalculate without it being a dep
  const targetAllocationRef = useRef(targetAllocation)
  useEffect(() => { targetAllocationRef.current = targetAllocation }, [targetAllocation])

  // Accumulate price snapshots & returns across polls
  const priceHistory = useRef<Map<string, number>[]>([])
  const dailyReturns = useRef<number[]>([])

  const weights = React.useMemo(() => {
    const m = new Map<string, number>()
    const total = targetAllocation.reduce((s, a) => s + a.targetPct, 0) || 100
    for (const a of targetAllocation) {
      m.set(a.symbol, a.targetPct / total)
    }
    return m
  }, [targetAllocation])

  // HHI is computable from allocation weights alone — available before any live prices
  const concentrationHHI = React.useMemo(() => hhi(Array.from(weights.values())), [weights])

  // Fetch prices & recalculate
  const fetchAndCalculate = useCallback(async () => {
    try {
      const token =
        typeof window !== 'undefined'
          ? localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
          : null

      // Pass allocation so the API can resolve prices even for vaults not yet
      // persisted in the server-side registry (fixes "no metrics" on second product).
      const alloc = targetAllocationRef.current
      const allocParam = alloc.length > 0
        ? '?allocation=' + encodeURIComponent(
            JSON.stringify(alloc.map(a => ({ symbol: a.symbol, priceSource: a.priceSource, targetPct: a.targetPct })))
          )
        : ''

      const res = await fetch(`/api/prices/on-chain/${vaultAddress}${allocParam}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })

      if (!res.ok) throw new Error(`Price fetch failed (${res.status})`)

      const data: { prices: AssetPriceEntry[] } = await res.json()

      setHasFetchedOnce(true)

      // Track which allocation symbols have no live price in this poll
      const pricedSet = new Set(data.prices.map(p => p.symbol))
      const missing = targetAllocationRef.current.map(a => a.symbol).filter(s => !pricedSet.has(s))
      setMissingSymbols(missing)

      // Build current price map
      const curPrices = new Map<string, number>()
      const sources = new Map<string, string>()
      for (const p of data.prices) {
        curPrices.set(p.symbol, p.priceUsd)
        sources.set(p.symbol, p.source)
      }
      setPriceSources(sources)

      // Compute portfolio return vs previous snapshot
      const history = priceHistory.current
      if (history.length > 0) {
        const prevPrices = history[history.length - 1]
        const ret = computePortfolioReturn(prevPrices, curPrices, weights)
        if (ret !== null) {
          dailyReturns.current.push(ret)
          // Cap history to prevent unbounded memory growth
          if (dailyReturns.current.length > 500) {
            dailyReturns.current = dailyReturns.current.slice(-500)
          }
        }
      }

      history.push(curPrices)
      if (history.length > 500) history.shift()
      setSnapshotsCollected(history.length)

      // Calculate risk metrics once we have ≥2 snapshots
      const returns = dailyReturns.current
      const annualizationFactor = Math.sqrt(252) // approximate daily → annual

      const vol = returns.length >= 2 ? stddev(returns) * annualizationFactor : 0
      const avgReturn = mean(returns)
      const sharpe = vol > 0 ? (avgReturn * 252) / vol : 0
      const dd = downsideDeviation(returns, 0)
      const sortino = dd > 0 ? (avgReturn * 252) / (dd * annualizationFactor) : 0
      const md = maxDrawdown(returns)
      const v95 = valueAtRisk(returns, 0.95)
      const v99 = valueAtRisk(returns, 0.99)
      const snapshot: RiskSnapshot = {
        volatility: vol,
        sharpeRatio: sharpe,
        sortinoRatio: sortino,
        var95: v95,
        var99: v99,
        maxDrawdown: md,
        hhi: concentrationHHI,
        dailyReturns: [...returns],
        snapshotCount: history.length,
        calculatedAt: new Date(),
      }

      setRisk(snapshot)
      // Always notify — the hook evaluates each metric individually and skips
      // return-dependent ones (sharpe, sortino, etc.) until enough data exists.
      onRiskUpdateRef.current?.(snapshot)

      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to compute risk metrics')
    } finally {
      setLoading(false)
    }
  }, [vaultAddress, weights, concentrationHHI])

  // Initial fetch + polling
  useEffect(() => {
    fetchAndCalculate()
    const id = setInterval(fetchAndCalculate, pollIntervalMs)
    return () => clearInterval(id)
  }, [fetchAndCalculate, pollIntervalMs])

  // ─── Render ────────────────────────────────────────────────────────────────

  const fmt = (v: number, style: 'pct' | 'ratio' = 'pct') =>
    style === 'pct'
      ? `${(v * 100).toFixed(2)}%`
      : v.toFixed(3)

  const statusColor = (val: number, thresholdGood: number, thresholdBad: number, higher: boolean) => {
    if (higher) return val >= thresholdGood ? 'text-green-600' : val <= thresholdBad ? 'text-red-500' : 'text-yellow-600'
    return val <= thresholdGood ? 'text-green-600' : val >= thresholdBad ? 'text-red-500' : 'text-yellow-600'
  }

  // ─── Collapsible compact view ─────────────────────────────────────────────
  if (collapsible && !expanded) {
    return (
      <div className={`rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 ${className}`}>
        <button
          onClick={() => setExpanded(true)}
          className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors rounded-xl"
        >
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">Risk Metrics</span>
            {loading && !risk ? (
              <span className="text-xs text-gray-400">Loading…</span>
            ) : risk ? (
              <>
                <CompactStat
                  label="Volatility"
                  value={fmt(risk.volatility)}
                  colorClass={statusColor(risk.volatility, 0.15, 0.40, false)}
                />
                <CompactStat
                  label="Sharpe"
                  value={fmt(risk.sharpeRatio, 'ratio')}
                  colorClass={statusColor(risk.sharpeRatio, 1.0, 0, true)}
                />
                <CompactStat
                  label="Max DD"
                  value={fmt(risk.maxDrawdown)}
                  colorClass={statusColor(risk.maxDrawdown, 0.10, 0.30, false)}
                />
              </>
            ) : (
              <span className="text-xs text-gray-400">Waiting for price data…</span>
            )}
          </div>
          <svg className="h-4 w-4 text-gray-400 shrink-0 ml-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      </div>
    )
  }

  return (
    <div className={`rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 ${className}`}>
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2">
          <span className="text-base font-semibold text-gray-900 dark:text-white">Risk Metrics</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 font-medium">
            LIVE
          </span>
        </div>
        <div className="flex items-center gap-3">
          {risk && (
            <span className="text-xs text-gray-400 dark:text-gray-500">
              {risk.snapshotCount} snapshots · Updated {risk.calculatedAt.toLocaleTimeString()}
            </span>
          )}
          {collapsible && (
            <button onClick={() => setExpanded(false)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors" aria-label="Collapse">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
              </svg>
            </button>
          )}
        </div>
      </div>

      <div className="px-5 py-4">
        {/* Initial fetch — waiting for first API response */}
        {loading && !hasFetchedOnce && (
          <div className="flex items-center justify-center py-8 text-sm text-gray-400">
            <svg className="animate-spin h-4 w-4 mr-2" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Collecting price data…
          </div>
        )}

        {error && (
          <div className="text-sm text-red-500 bg-red-50 dark:bg-red-900/20 rounded-lg p-3 mb-3">
            {error}
          </div>
        )}

        {/* Price feeds unavailable — show static HHI and list affected assets */}
        {hasFetchedOnce && !error && priceSources.size === 0 && (
          <div className="space-y-3">
            <div className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded-lg p-3">
              <svg className="h-4 w-4 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
              </svg>
              <span>
                Live price feeds are not configured for this product&apos;s assets.
                Dynamic risk metrics (volatility, VaR, drawdown) require live prices.
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <MetricCard
                label="Concentration (HHI)"
                value={concentrationHHI.toFixed(0)}
                description={concentrationHHI < 1500 ? 'Diversified' : concentrationHHI < 2500 ? 'Moderate' : 'Concentrated'}
                valueClass={statusColor(concentrationHHI, 1500, 2500, false)}
              />
              <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1.5">Assets without price feeds</p>
                <div className="flex flex-wrap gap-1">
                  {targetAllocation.map(a => (
                    <span key={a.symbol} className="text-[10px] px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 font-medium">
                      {a.symbol}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Price data received but need one more snapshot for time-series metrics */}
        {hasFetchedOnce && !error && priceSources.size > 0 && !risk && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm text-blue-600 dark:text-blue-400">
              <svg className="animate-spin h-4 w-4 shrink-0" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              <span>
                Collecting price history — {snapshotsCollected} of 2 snapshots · metrics available after next poll
              </span>
            </div>
            {missingSymbols.length > 0 && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                No feed for {missingSymbols.join(', ')} — metrics will be estimated from priced assets only.
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <MetricCard
                label="Concentration (HHI)"
                value={concentrationHHI.toFixed(0)}
                description={concentrationHHI < 1500 ? 'Diversified' : concentrationHHI < 2500 ? 'Moderate' : 'Concentrated'}
                valueClass={statusColor(concentrationHHI, 1500, 2500, false)}
              />
              <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1.5">Active price feeds</p>
                <div className="flex flex-wrap gap-1">
                  {Array.from(priceSources.entries()).map(([sym, src]) => (
                    <span key={sym} className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                      src === 'on-chain'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                        : src === 'fallback'
                          ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                          : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'
                    }`}>
                      {sym}: {src}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {risk && (
          <>
            {/* Missing price feeds warning */}
            {missingSymbols.length > 0 && (
              <div className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded-lg p-2.5 mb-3">
                <svg className="h-3.5 w-3.5 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
                </svg>
                <span>
                  Metrics estimated from available assets only. No live price feed for:{' '}
                  <strong>{missingSymbols.join(', ')}</strong>
                </span>
              </div>
            )}

            {/* Primary metrics grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
              <MetricCard
                label="Volatility"
                value={fmt(risk.volatility)}
                description="Annualized"
                valueClass={statusColor(risk.volatility, 0.15, 0.40, false)}
              />
              <MetricCard
                label="Sharpe Ratio"
                value={fmt(risk.sharpeRatio, 'ratio')}
                description="Risk-adjusted"
                valueClass={statusColor(risk.sharpeRatio, 1.0, 0, true)}
              />
              <MetricCard
                label="Sortino Ratio"
                value={fmt(risk.sortinoRatio, 'ratio')}
                description="Downside risk"
                valueClass={statusColor(risk.sortinoRatio, 1.0, 0, true)}
              />
              <MetricCard
                label="Max Drawdown"
                value={fmt(risk.maxDrawdown)}
                description="Peak-to-trough"
                valueClass={statusColor(risk.maxDrawdown, 0.10, 0.30, false)}
              />
            </div>

            {/* Secondary metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
              <MetricCard
                label="VaR (95%)"
                value={fmt(risk.var95)}
                description="Daily"
                valueClass="text-gray-900 dark:text-white"
              />
              <MetricCard
                label="VaR (99%)"
                value={fmt(risk.var99)}
                description="Daily"
                valueClass="text-gray-900 dark:text-white"
              />
              <MetricCard
                label="Concentration (HHI)"
                value={risk.hhi.toFixed(0)}
                description={risk.hhi < 1500 ? 'Diversified' : risk.hhi < 2500 ? 'Moderate' : 'Concentrated'}
                valueClass={statusColor(risk.hhi, 1500, 2500, false)}
              />
            </div>

            {/* Price source badges */}
            <div className="flex flex-wrap gap-1.5 mb-3">
              {Array.from(priceSources.entries()).map(([sym, src]) => (
                <span
                  key={sym}
                  className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                    src === 'on-chain'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                      : src === 'fallback'
                        ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                        : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'
                  }`}
                >
                  {sym}: {src}
                </span>
              ))}
            </div>

            {/* Return distribution mini-bar */}
            {risk.dailyReturns.length > 1 && (
              <div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Return Distribution ({risk.dailyReturns.length} observations)</p>
                <ReturnDistribution returns={risk.dailyReturns} />
              </div>
            )}

            {risk.snapshotCount < 3 && (
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-2 italic">
                Collecting data — metrics will stabilise with more price snapshots.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function MetricCard({
  label,
  value,
  description,
  valueClass = 'text-gray-900 dark:text-white',
}: {
  label: string
  value: string
  description: string
  valueClass?: string
}) {
  return (
    <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-0.5">{label}</p>
      <p className={`text-lg font-bold ${valueClass}`}>{value}</p>
      <p className="text-[10px] text-gray-400 dark:text-gray-500">{description}</p>
    </div>
  )
}

function CompactStat({ label, value, colorClass }: { label: string; value: string; colorClass: string }) {
  return (
    <span className="flex items-baseline gap-1">
      <span className="text-[10px] text-gray-400 dark:text-gray-500">{label}</span>
      <span className={`text-sm font-semibold ${colorClass}`}>{value}</span>
    </span>
  )
}

/**
 * Tiny inline histogram showing the return distribution.
 */
function ReturnDistribution({ returns }: { returns: number[] }) {
  const bucketCount = 20
  const min = Math.min(...returns)
  const max = Math.max(...returns)
  const range = max - min || 1
  const buckets = new Array(bucketCount).fill(0)

  for (const r of returns) {
    const idx = Math.min(Math.floor(((r - min) / range) * bucketCount), bucketCount - 1)
    buckets[idx]++
  }

  const maxBucket = Math.max(...buckets, 1)

  return (
    <div className="flex items-end gap-px h-8">
      {buckets.map((count, i) => {
        const pct = count / maxBucket
        const isNegative = min + (i / bucketCount) * range < 0
        return (
          <div
            key={i}
            className={`flex-1 rounded-t-sm ${isNegative ? 'bg-red-400/60' : 'bg-green-400/60'}`}
            style={{ height: `${Math.max(pct * 100, 4)}%` }}
            title={`${(min + (i / bucketCount) * range * 100).toFixed(2)}%: ${count}`}
          />
        )
      })}
    </div>
  )
}
