import { NextRequest, NextResponse } from 'next/server'
import { productRegistryService } from '@/services/productRegistry'
import { RiskMetricsService } from '@/services/riskMetricsService'
import { getFundByVault } from '@/lib/onChainRegistry'
import { getNavHistory, navAtDate, type NAVHistory } from '@/lib/navSnapshots'
import { getRiskFreeRate } from '@/lib/riskFreeRate'
import { toAllocationSlices } from '@/lib/allocation'
import type { AllocationSlice } from '@/services/productRegistry'

/**
 * Risk Metrics & Performance Summary API
 *
 * When >= 30 on-chain NAV snapshots exist: all metrics and performance figures
 * are derived from real daily NAV returns (Comptroller.getAllSnapshots()).
 *
 * When < 30 snapshots exist: metrics fall back to a synthetic Gaussian series
 * built around today's weighted 24h price change. Performance figures are
 * compounded estimates. Both paths label the response with dataSource.
 *
 * Risk-free rate: live US 10-year treasury yield via Finnhub (24h cached).
 * Allocation data is used only server-side for the synthetic fallback; it is
 * never included in the response (anti-front-running).
 */

// ─── Price / change fetchers ──────────────────────────────────────────────────

async function fetchBinance24h(symbols: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  await Promise.all(
    symbols.map(async (s) => {
      if (s === 'USDC' || s === 'USDT') { out[s] = 0; return }
      try {
        const res = await fetch(
          `https://api.binance.com/api/v3/ticker/24hr?symbol=${s}USDT`,
          { next: { revalidate: 60 } },
        )
        if (res.ok) out[s] = parseFloat((await res.json()).priceChangePercent) || 0
      } catch { /* leave 0 */ }
    }),
  )
  return out
}

async function fetchDzengi24h(symbols: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  if (!symbols.length) return out
  await Promise.all(
    symbols.map(async (s) => {
      try {
        const sym = s.endsWith('.') ? s : `${s}.`
        const res = await fetch(
          `https://api-adapter.dzengi.com/api/v2/ticker/24hr?symbol=${sym}`,
          { next: { revalidate: 60 } },
        )
        if (res.ok) out[s] = parseFloat((await res.json()).priceChangePercent) || 0
      } catch { /* leave 0 */ }
    }),
  )
  return out
}

async function fetchFinnhub24h(symbols: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  if (!symbols.length) return out
  const apiKey = process.env.FINNHUB_API_KEY
  if (!apiKey) {
    symbols.forEach(s => { out[s] = ((s.charCodeAt(0) % 10) - 5) * 0.1 })
    return out
  }
  await Promise.all(
    symbols.map(async (s) => {
      try {
        const res = await fetch(
          `https://finnhub.io/api/v1/quote?symbol=${s}&token=${apiKey}`,
          { next: { revalidate: 60 } },
        )
        if (res.ok) out[s] = (await res.json()).dp ?? 0
      } catch { /* leave 0 */ }
    }),
  )
  return out
}

// ─── Synthetic return series (fallback when < 30 on-chain snapshots) ──────────

function buildSyntheticReturns(weightedDailyReturnPct: number, days: number): number[] {
  const dailyReturn = weightedDailyReturnPct / 100
  const returns: number[] = []
  let seed = Math.abs(weightedDailyReturnPct * 1000) || 42
  const rand = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280 }
  for (let i = 0; i < days; i++) {
    const u1 = Math.max(rand(), 1e-10)
    const u2 = rand()
    const noise = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
    returns.push(dailyReturn + noise * 0.01)
  }
  return returns
}

// ─── Performance summary from real NAV history ────────────────────────────────

function computeRealPerformance(history: NAVHistory) {
  const { dailyNAVs, currentNAV, inceptionNAV } = history
  const now = new Date()

  const sinceInception = parseFloat(((currentNAV / inceptionNAV - 1) * 100).toFixed(2))

  const oneYearAgo = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate()))
  const nav1Y = navAtDate(dailyNAVs, oneYearAgo)
  const oneYear = nav1Y !== null ? parseFloat(((currentNAV / nav1Y - 1) * 100).toFixed(2)) : null

  const ytdStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1))
  const navYTD = navAtDate(dailyNAVs, ytdStart)
  const ytd = navYTD !== null ? parseFloat(((currentNAV / navYTD - 1) * 100).toFixed(2)) : null

  return { sinceInception, oneYear, ytd }
}

// ─── Route handler ────────────────────────────────────────────────────────────

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ fundId: string }> },
) {
  try {
    const { fundId } = await params

    // Allocation is only needed for the synthetic (24h-weighted) fallback.
    // On-chain NAV funds discovered from FundRegistry may have no registry entry
    // at all — that's fine; we'll skip the synthetic path for them.
    const allocation = productRegistryService.getAllocation(fundId)

    // Fetch fund info + risk-free rate in parallel (always needed).
    const [fundInfo, annualRiskFree] = await Promise.all([
      getFundByVault(fundId),
      getRiskFreeRate(),
    ])

    // If the local registry has no allocation, derive it from on-chain
    // trackedAssetSymbols + allocationsBps — same as /api/products does.
    let effectiveAllocation: AllocationSlice[] = allocation
    if (effectiveAllocation.length === 0 && fundInfo && fundInfo.trackedAssetSymbols.length > 0) {
      effectiveAllocation = toAllocationSlices(
        fundInfo.trackedAssetSymbols.map((symbol, i) => ({
          symbol,
          targetBps: fundInfo.allocationsBps[i] ?? 0,
        })),
      )
    }
    const hasAllocation = effectiveAllocation.length > 0

    // Fetch 24h price changes (only needed for synthetic fallback)
    const binanceSymbols = hasAllocation ? effectiveAllocation.filter(a => a.priceSource === 'binance').map(a => a.symbol) : []
    const dzengiSymbols  = hasAllocation ? effectiveAllocation.filter(a => a.priceSource === 'dzengi').map(a => a.symbol) : []
    const finnhubSymbols = hasAllocation ? effectiveAllocation.filter(a => a.priceSource === 'finnhub').map(a => a.symbol) : []

    const [binanceChanges, dzengiChanges, finnhubChanges] = await Promise.all([
      fetchBinance24h(binanceSymbols),
      fetchDzengi24h(dzengiSymbols),
      fetchFinnhub24h(finnhubSymbols),
    ])

    const changes = { ...binanceChanges, ...dzengiChanges, ...finnhubChanges }
    const weightedDailyChangePct = hasAllocation
      ? effectiveAllocation.reduce(
          (sum, slice) => sum + (changes[slice.symbol] ?? 0) * (slice.targetPct / 100),
          0,
        )
      : 0

    // Fetch on-chain NAV history via comptroller (non-fatal — falls back to synthetic)
    let navHistory: NAVHistory | null = null
    if (fundInfo?.comptrollerAddress) {
      try {
        navHistory = await getNavHistory(fundInfo.comptrollerAddress)
      } catch (err) {
        console.warn('[risk-metrics] NAV history unavailable, using synthetic fallback:', err)
      }
    }

    // useRealData gates risk metric calculations (volatility/sharpe/VaR need ≥30 data points).
    // hasRealNAV is a looser check used for the performance summary, which is meaningful
    // with even a single snapshot — and must match the threshold used by /api/portfolio/metrics.
    const hasRealNAV = navHistory !== null && navHistory.snapshotCount > 0 && navHistory.inceptionNAV > 0
    const useRealData = navHistory !== null && !navHistory.isEstimated
    const dailyRiskFree = annualRiskFree / 252

    // 404 only when we have neither any real NAV snapshot nor allocation for a synthetic estimate.
    if (!hasRealNAV && !hasAllocation) {
      return NextResponse.json(
        { error: 'Fund not found or has no performance data yet' },
        { status: 404 },
      )
    }

    const returns = useRealData
      ? navHistory!.dailyReturns
      : buildSyntheticReturns(weightedDailyChangePct, 252)

    const result = RiskMetricsService.calculateRiskMetrics({
      fundId,
      returns,
      riskFreeRate: dailyRiskFree,
      timeRange: '1Y',
      periodsPerYear: 252,
    })

    if (!result.success || !result.metrics) {
      return NextResponse.json({ error: result.error ?? 'Calculation failed' }, { status: 500 })
    }

    const m = result.metrics

    // ── Performance summary ──────────────────────────────────────────────────
    // Use real NAV whenever any snapshot exists (matches /api/portfolio/metrics threshold).
    // isEstimated is preserved so the UI can show the "Est." badge for < 30 snapshots.
    const compound = (pct: number, days: number) =>
      parseFloat(((Math.pow(1 + pct / 100, days) - 1) * 100).toFixed(2))
    const performanceSummary = hasRealNAV
      ? { ...computeRealPerformance(navHistory!), isEstimated: navHistory!.isEstimated }
      : {
          sinceInception: compound(weightedDailyChangePct, 90),
          oneYear:        compound(weightedDailyChangePct, 252),
          ytd:            compound(weightedDailyChangePct, Math.round(
            (Date.now() - new Date(new Date().getUTCFullYear(), 0, 1).getTime()) / 86_400_000,
          )),
          isEstimated: true,
        }

    // ── Risk metrics ─────────────────────────────────────────────────────────
    const riskMetrics = {
      sharpeRatio:      parseFloat((m.sharpeRatio ?? NaN).toFixed(2)),
      sortinoRatio:     parseFloat((m.sortinoRatio ?? NaN).toFixed(2)),
      maxDrawdown:      parseFloat(((m.maxDrawdown ?? 0) * 100).toFixed(2)),
      volatility:       parseFloat(((m.volatility ?? 0) * 100).toFixed(2)),
      beta:             parseFloat((m.beta ?? NaN).toFixed(2)),
      alpha:            parseFloat(((m.alpha ?? 0) * 100).toFixed(2)),
      var95:            parseFloat(((m.var95 ?? 0) * 100).toFixed(2)),
      calmarRatio:      parseFloat((m.calmarRatio ?? NaN).toFixed(2)),
      annualizedReturn: parseFloat(((m.annualizedReturn ?? 0) * 100).toFixed(2)),
    }

    return NextResponse.json({
      fundId,
      weightedDailyChangePct: parseFloat(weightedDailyChangePct.toFixed(4)),
      performanceSummary,
      riskMetrics,
      meta: {
        dataSource:      useRealData ? 'on_chain_nav' : 'live_24h_weighted',
        snapshotCount:   navHistory?.snapshotCount ?? 0,
        riskFreeRate:    parseFloat((annualRiskFree * 100).toFixed(2)),
        calculatedAt:    new Date().toISOString(),
      },
    })
  } catch (err) {
    console.error('[risk-metrics] Error:', err)
    return NextResponse.json({ error: 'Failed to calculate risk metrics' }, { status: 500 })
  }
}
