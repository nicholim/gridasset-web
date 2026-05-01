'use client'

import { useState, useEffect } from 'react'

interface PerformanceSummary {
  sinceInception: number
  oneYear: number | null
  ytd: number | null
  isEstimated: boolean
}

interface ApiResponse {
  performanceSummary: PerformanceSummary
  riskMetrics: {
    volatility: number
    sharpeRatio: number
  }
  meta: {
    dataSource: 'on_chain_nav' | 'live_24h_weighted'
    snapshotCount: number
    riskFreeRate: number
    calculatedAt: string
  }
}

type ColorMode = 'return' | 'neutral'

function PerfCompactStat({ label, value, colorClass }: { label: string; value: string; colorClass: string }) {
  return (
    <span className="flex items-baseline gap-1">
      <span className="text-[10px] text-gray-400 dark:text-gray-500">{label}</span>
      <span className={`text-sm font-semibold ${colorClass}`}>{value}</span>
    </span>
  )
}

function Cell({
  value,
  suffix = '%',
  decimals = 2,
  colorMode = 'neutral',
  isEstimated,
}: {
  value: number | null
  suffix?: string
  decimals?: number
  colorMode?: ColorMode
  isEstimated: boolean
}) {
  if (value === null) {
    return (
      <td className="px-3 py-2.5 text-center">
        <span className="text-sm text-gray-400 dark:text-gray-500">–</span>
      </td>
    )
  }

  const formatted =
    suffix === '%'
      ? `${colorMode === 'return' && value >= 0 ? '+' : ''}${value.toFixed(decimals)}%`
      : value.toFixed(decimals)

  const textColor =
    colorMode === 'return'
      ? value >= 0
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-red-600 dark:text-red-400'
      : 'text-gray-900 dark:text-white'

  return (
    <td className="px-3 py-2.5 text-center">
      <div className="flex flex-col items-center gap-0.5">
        <span className={`text-sm font-semibold ${textColor}`}>{formatted}</span>
        {isEstimated && (
          <span className="text-[9px] px-1 py-px rounded bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 font-medium leading-none">
            Est.
          </span>
        )}
      </div>
    </td>
  )
}

export default function PerformanceSummaryCard({
  fundId,
  className = '',
  collapsible = false,
}: {
  fundId: string
  className?: string
  collapsible?: boolean
}) {
  const [data, setData] = useState<ApiResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetch(`/api/portfolio/risk-metrics/${fundId}`)
      .then(r => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))
      .then(d => { if (!cancelled) { setData(d); setLoading(false) } })
      .catch(e => { if (!cancelled) { setError(e.message); setLoading(false) } })
    return () => { cancelled = true }
  }, [fundId])

  const isEstimated = data?.meta.dataSource === 'live_24h_weighted'

  const fmtReturn = (v: number | null) =>
    v === null ? '–' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`
  const returnColor = (v: number | null) =>
    v === null ? 'text-gray-400' : v >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'

  if (collapsible && !expanded) {
    return (
      <div className={`rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 ${className}`}>
        <button
          onClick={() => setExpanded(true)}
          className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors rounded-xl"
        >
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">Performance Summary</span>
            {loading ? (
              <span className="text-xs text-gray-400">Loading…</span>
            ) : data ? (
              <>
                <PerfCompactStat label="Inception" value={fmtReturn(data.performanceSummary.sinceInception)} colorClass={returnColor(data.performanceSummary.sinceInception)} />
                <PerfCompactStat label="YTD" value={fmtReturn(data.performanceSummary.ytd)} colorClass={returnColor(data.performanceSummary.ytd)} />
                <PerfCompactStat label="Sharpe" value={data.riskMetrics.sharpeRatio.toFixed(2)} colorClass="text-gray-700 dark:text-gray-300" />
                {isEstimated && <span className="text-[9px] px-1 py-px rounded bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 font-medium">Est.</span>}
              </>
            ) : (
              <span className="text-xs text-gray-400">Unavailable</span>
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
      <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200 dark:border-gray-700">
        <span className="text-base font-semibold text-gray-900 dark:text-white">Performance Summary</span>
        <div className="flex items-center gap-3">
          {data && (
            <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
              data.meta.dataSource === 'on_chain_nav'
                ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
                : 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400'
            }`}>
              {data.meta.dataSource === 'on_chain_nav'
                ? `${data.meta.snapshotCount} on-chain snapshots`
                : 'Estimated (< 30 snapshots)'}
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

      <div className="px-2 py-3">
        {loading && (
          <div className="flex items-center justify-center py-6 text-sm text-gray-400">
            <svg className="animate-spin h-4 w-4 mr-2" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Loading…
          </div>
        )}

        {error && (
          <div className="text-xs text-red-500 bg-red-50 dark:bg-red-900/20 rounded p-2 mx-2">
            {error}
          </div>
        )}

        {data && (
          <>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-100 dark:border-gray-700">
                  <th className="px-3 py-2 text-left text-gray-500 dark:text-gray-400 font-medium w-28" />
                  <th className="px-3 py-2 text-center text-gray-500 dark:text-gray-400 font-medium">Since Inception</th>
                  <th className="px-3 py-2 text-center text-gray-500 dark:text-gray-400 font-medium">1Y</th>
                  <th className="px-3 py-2 text-center text-gray-500 dark:text-gray-400 font-medium">YTD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50 dark:divide-gray-700/50">
                <tr>
                  <td className="px-3 py-2.5 text-gray-600 dark:text-gray-400 font-medium">Return</td>
                  <Cell value={data.performanceSummary.sinceInception} colorMode="return" isEstimated={isEstimated} />
                  <Cell value={data.performanceSummary.oneYear} colorMode="return" isEstimated={isEstimated} />
                  <Cell value={data.performanceSummary.ytd} colorMode="return" isEstimated={isEstimated} />
                </tr>
                <tr>
                  <td className="px-3 py-2.5 text-gray-600 dark:text-gray-400 font-medium">Volatility</td>
                  {/* Annualized vol is the same regardless of lookback period shown */}
                  <Cell value={data.riskMetrics.volatility} colorMode="neutral" isEstimated={isEstimated} />
                  <Cell value={data.riskMetrics.volatility} colorMode="neutral" isEstimated={isEstimated} />
                  <Cell value={data.riskMetrics.volatility} colorMode="neutral" isEstimated={isEstimated} />
                </tr>
                <tr>
                  <td className="px-3 py-2.5 text-gray-600 dark:text-gray-400 font-medium">Sharpe</td>
                  <Cell value={data.riskMetrics.sharpeRatio} colorMode="neutral" suffix="" decimals={2} isEstimated={isEstimated} />
                  <Cell value={data.riskMetrics.sharpeRatio} colorMode="neutral" suffix="" decimals={2} isEstimated={isEstimated} />
                  <Cell value={data.riskMetrics.sharpeRatio} colorMode="neutral" suffix="" decimals={2} isEstimated={isEstimated} />
                </tr>
              </tbody>
            </table>

            {isEstimated && (
              <p className="text-[10px] text-amber-600 dark:text-amber-500 px-3 pt-2">
                Fewer than 30 on-chain NAV snapshots — values are estimates based on live 24h price changes.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
