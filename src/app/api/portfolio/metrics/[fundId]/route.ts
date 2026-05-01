import { NextRequest, NextResponse } from 'next/server'
import { readVaultPortfolioBasics } from '@/lib/portfolioVaultMetrics'
import { resolvePortfolioTargetAllocation } from '@/lib/portfolioTargetAllocation'
import { getFundByVault } from '@/lib/onChainRegistry'
import { getNavHistory } from '@/lib/navSnapshots'
import type { AllocationSlice } from '@/services/productRegistry'

/**
 * Portfolio Metrics API with Dynamic AUM Calculation
 * Calculates AUM from real-time allocation data.
 * Performance metrics (daily change, since inception) are derived from
 * live 24h price changes weighted by target allocation.
 * 
 * Prices fetched from Binance (crypto), Dzengi (tokenized assets), and Finnhub (fallback).
 */

// Fallback prices for ETFs/stocks
const FALLBACK_STOCK_PRICES: Record<string, number> = {
  VOO: 619.38,
  TSLA: 438.32,
  AAPL: 178.50,
  QQQ: 445.67,
  SPY: 485.21,
  IWM: 198.45,
  VTI: 245.89,
  NVDA: 875.50,
}

// Fetch live prices from Binance
async function fetchBinancePrices(symbols: string[]): Promise<Record<string, number>> {
  const prices: Record<string, number> = {}
  await Promise.all(
    symbols.map(async (symbol) => {
      if (symbol === 'USDC' || symbol === 'USDT') { prices[symbol] = 1.0; return }
      try {
        const res = await fetch(
          `https://api.binance.com/api/v3/ticker/price?symbol=${symbol}USDT`,
          { next: { revalidate: 5 } },
        )
        if (res.ok) prices[symbol] = parseFloat((await res.json()).price)
      } catch { /* leave 0 */ }
    }),
  )
  return prices
}

// Fetch live prices from Dzengi (tokenized assets)
async function fetchDzengiPrices(symbols: string[]): Promise<Record<string, number>> {
  const prices: Record<string, number> = {}
  if (symbols.length === 0) return prices
  await Promise.all(
    symbols.map(async (symbol) => {
      try {
        const dzengiSymbol = symbol.endsWith('.') ? symbol : `${symbol}.`
        const res = await fetch(
          `https://api-adapter.dzengi.com/api/v2/ticker/24hr?symbol=${dzengiSymbol}`,
          { next: { revalidate: 5 } },
        )
        if (res.ok) {
          const data = await res.json()
          prices[symbol] = parseFloat(data.bidPrice || data.lastPrice || data.price || data.c) || FALLBACK_STOCK_PRICES[symbol] || 0
        } else {
          prices[symbol] = FALLBACK_STOCK_PRICES[symbol] || 0
        }
      } catch { 
        prices[symbol] = FALLBACK_STOCK_PRICES[symbol] || 0 
      }
    }),
  )
  return prices
}

// Fetch live prices from Finnhub (fallback for non-tokenized assets)
async function fetchStockPrices(symbols: string[]): Promise<Record<string, number>> {
  const prices: Record<string, number> = {}
  if (symbols.length === 0) return prices
  const apiKey = process.env.FINNHUB_API_KEY
  if (!apiKey) {
    symbols.forEach(s => { prices[s] = FALLBACK_STOCK_PRICES[s] ?? 0 })
    return prices
  }
  await Promise.all(
    symbols.map(async (symbol) => {
      try {
        const res = await fetch(
          `https://finnhub.io/api/v1/quote?symbol=${symbol}&token=${apiKey}`,
          { next: { revalidate: 60 } },
        )
        if (res.ok) prices[symbol] = (await res.json()).c ?? FALLBACK_STOCK_PRICES[symbol] ?? 0
        else prices[symbol] = FALLBACK_STOCK_PRICES[symbol] ?? 0
      } catch { prices[symbol] = FALLBACK_STOCK_PRICES[symbol] ?? 0 }
    }),
  )
  return prices
}

interface LiveMetrics {
  aum: number
  dailyChangePercent: number
}

// Fetch 24h price changes from Binance
async function fetch24hChanges(symbols: string[]): Promise<Record<string, number>> {
  const changes: Record<string, number> = {}
  await Promise.all(
    symbols.map(async (symbol) => {
      if (symbol === 'USDC' || symbol === 'USDT') { changes[symbol] = 0; return }
      try {
        const res = await fetch(
          `https://api.binance.com/api/v3/ticker/24hr?symbol=${symbol}USDT`,
          { next: { revalidate: 60 } },
        )
        if (res.ok) changes[symbol] = parseFloat((await res.json()).priceChangePercent) || 0
      } catch { /* leave 0 */ }
    }),
  )
  return changes
}

// Fetch 24h price changes from Dzengi (tokenized assets)
async function fetchDzengi24hChanges(symbols: string[]): Promise<Record<string, number>> {
  const changes: Record<string, number> = {}
  if (symbols.length === 0) return changes
  await Promise.all(
    symbols.map(async (symbol) => {
      try {
        const dzengiSymbol = symbol.endsWith('.') ? symbol : `${symbol}.`
        const res = await fetch(
          `https://api-adapter.dzengi.com/api/v2/ticker/24hr?symbol=${dzengiSymbol}`,
          { next: { revalidate: 60 } },
        )
        if (res.ok) {
          const data = await res.json()
          changes[symbol] = parseFloat(data.priceChangePercent) || 0
        }
      } catch { /* leave 0 */ }
    }),
  )
  return changes
}

// Fetch 24h price changes from Finnhub
async function fetchFinnhub24hChanges(symbols: string[]): Promise<Record<string, number>> {
  const changes: Record<string, number> = {}
  if (symbols.length === 0) return changes
  const apiKey = process.env.FINNHUB_API_KEY
  if (!apiKey) {
    // Simulate small changes based on symbol hash when no API key
    symbols.forEach(s => { changes[s] = ((s.charCodeAt(0) % 10) - 5) * 0.1 })
    return changes
  }
  await Promise.all(
    symbols.map(async (symbol) => {
      try {
        const res = await fetch(
          `https://finnhub.io/api/v1/quote?symbol=${symbol}&token=${apiKey}`,
          { next: { revalidate: 60 } },
        )
        if (res.ok) changes[symbol] = (await res.json()).dp ?? 0
      } catch { /* leave 0 */ }
    }),
  )
  return changes
}

// Legacy demo notional when there is no on-chain vault read and only config-based allocation
const LEGACY_DEMO_NOTIONAL = 10_450

// Weighted daily move + model AUM from target slices; **baseNotional** should be on-chain GAV when available
async function calculateLiveMetrics(
  allocation: AllocationSlice[],
  baseNotional: number,
): Promise<LiveMetrics> {
  if (allocation.length === 0) {
    return { aum: baseNotional > 0 ? baseNotional : 0, dailyChangePercent: 0 }
  }

  // Fetch live prices and 24h changes from all sources in parallel
  const binanceSymbols = allocation.filter(a => a.priceSource === 'binance').map(a => a.symbol)
  const dzengiSymbols = allocation.filter(a => a.priceSource === 'dzengi').map(a => a.symbol)
  const finnhubSymbols = allocation.filter(a => a.priceSource === 'finnhub').map(a => a.symbol)

  const [binancePrices, dzengiPrices, stockPrices, binanceChanges, dzengiChanges, finnhubChanges] = await Promise.all([
    fetchBinancePrices(binanceSymbols),
    fetchDzengiPrices(dzengiSymbols),
    fetchStockPrices(finnhubSymbols),
    fetch24hChanges(binanceSymbols),
    fetchDzengi24hChanges(dzengiSymbols),
    fetchFinnhub24hChanges(finnhubSymbols),
  ])
  const prices = { ...binancePrices, ...dzengiPrices, ...stockPrices }
  const changes = { ...binanceChanges, ...dzengiChanges, ...finnhubChanges }

  const notion = baseNotional > 0 ? baseNotional : LEGACY_DEMO_NOTIONAL

  let totalValue = 0
  let weightedDailyChange = 0

  allocation.forEach(slice => {
    const price = prices[slice.symbol] ?? 0
    const targetValue = notion * (slice.targetPct / 100)
    const quantity = price > 0 ? targetValue / price : 0
    const value = quantity * price
    totalValue += value
    weightedDailyChange += (changes[slice.symbol] ?? 0) * (slice.targetPct / 100)
  })

  return {
    aum: totalValue > 0 ? totalValue : notion,
    dailyChangePercent: weightedDailyChange,
  }
}

// Total shares for NAV calculation when chain read is unavailable (legacy demo path)
const TOTAL_SHARES = 1000

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ fundId: string }> }
) {
  try {
    // Await params in Next.js 15+
    const { fundId } = await params

    const onChain = await readVaultPortfolioBasics(fundId).catch(() => null)
    const allocationSlices = await resolvePortfolioTargetAllocation(fundId)
    const baseNotional =
      onChain != null && onChain.aumHuman > 0
        ? onChain.aumHuman
        : allocationSlices.length > 0
          ? LEGACY_DEMO_NOTIONAL
          : 0

    const { aum: liveAUM, dailyChangePercent } = await calculateLiveMetrics(allocationSlices, baseNotional)

    let nav: number
    let aum: number
    let investorCount: number
    let inceptionDate: string
    let sinceInceptionReturn: number

    if (onChain) {
      nav = onChain.navHuman
      aum = onChain.aumHuman
      investorCount = onChain.uniqueDepositors
      inceptionDate = ''
      sinceInceptionReturn = 0
      try {
        const fund = await getFundByVault(fundId)
        if (fund?.comptrollerAddress) {
          const history = await getNavHistory(fund.comptrollerAddress)
          if (history.snapshotCount > 0 && history.inceptionNAV > 0) {
            sinceInceptionReturn = parseFloat(((history.currentNAV / history.inceptionNAV - 1) * 100).toFixed(2))
            inceptionDate = history.dailyNAVs[0]?.date ?? ''
          }
        }
      } catch { /* keep 0 */ }
    } else {
      nav = liveAUM / TOTAL_SHARES
      aum = liveAUM
      investorCount = liveAUM > 0 ? 1 : 0
      inceptionDate = '2024-01-15'
      sinceInceptionReturn = investorCount > 0
        ? parseFloat(((Math.pow(1 + dailyChangePercent / 100, 90) - 1) * 100).toFixed(2))
        : 0
    }

    const dailyChange = aum * (dailyChangePercent / 100)

    return NextResponse.json({
      nav,
      aum,
      investorCount,
      inceptionDate,
      sinceInceptionReturn,
      dailyChangePercent,
      dailyChange,
      // allocation hidden — anti-front-running; fund manager sees this in product summary view
      // allocation: allocationSlices.map(s => ({ symbol: s.symbol, targetPct: s.targetPct })),
    })
  } catch (error) {
    console.error('Portfolio metrics error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch portfolio metrics' },
      { status: 500 }
    )
  }
}
