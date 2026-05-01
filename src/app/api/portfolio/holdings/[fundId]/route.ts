import { NextRequest, NextResponse } from 'next/server'
import { Position } from '@/types'
import { productRegistryService } from '@/services/productRegistry'

/**
 * GET /api/portfolio/holdings/[fundId]
 *
 * Returns Position[] for the AssetHoldingsTable.
 * fundId is the vault address.
 *
 * Positions are derived from the product's targetAllocation so the
 * fund manager's configured weights drive what investors see.
 * Prices are fetched live from Binance (crypto), Dzengi (tokenized assets), and Finnhub (fallback).
 */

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
          prices[symbol] = parseFloat(data.bidPrice || data.lastPrice) || FALLBACK_STOCK_PRICES[symbol] || 0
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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ fundId: string }> },
) {
  try {
    const { fundId } = await params   // fundId == vaultAddress

    // Load target allocation from the product registry
    const allocation = productRegistryService.getAllocation(fundId)

    if (allocation.length === 0) {
      return NextResponse.json([])
    }

    // Fetch live prices
    const binanceSymbols = allocation.filter(a => a.priceSource === 'binance').map(a => a.symbol)
    const dzengiSymbols = allocation.filter(a => a.priceSource === 'dzengi').map(a => a.symbol)
    const finnhubSymbols = allocation.filter(a => a.priceSource === 'finnhub').map(a => a.symbol)

    const [binancePrices, dzengiPrices, stockPrices] = await Promise.all([
      fetchBinancePrices(binanceSymbols),
      fetchDzengiPrices(dzengiSymbols),
      fetchStockPrices(finnhubSymbols),
    ])
    const prices = { ...binancePrices, ...dzengiPrices, ...stockPrices }

    // We use the investor's total value ($10,450) as the notional AUM
    // This matches the dummy investor data in FundManagerDashboard
    // When the chain is live, replace with Vault.totalGav().
    const NOTIONAL_AUM = 10_450

    let totalValue = 0
    const raw = allocation.map(slice => {
      const price = prices[slice.symbol] ?? 0
      const targetValue = NOTIONAL_AUM * (slice.targetPct / 100)
      const quantity = price > 0 ? targetValue / price : 0
      const currentValue = quantity * price
      totalValue += currentValue
      return { slice, price, quantity, currentValue }
    })

    const positions: Position[] = raw.map(({ slice, price, quantity, currentValue }) => ({
      _id: `${fundId}-${slice.symbol}`,
      fundId,
      symbol: slice.symbol,
      quantity,
      costBasis: price,          // treat current price as cost basis for display
      currentPrice: price,
      currentValue,
      unrealizedPnL: 0,          // no historical cost basis available off-chain
      allocationPercentage: totalValue > 0 ? (currentValue / totalValue) * 100 : slice.targetPct,
      lastUpdated: new Date(),
      metadata: {
        assetClass: slice.assetClass,
        sector: slice.assetClass === 'Cryptocurrency' ? 'Digital Assets'
              : slice.assetClass === 'ETF'            ? 'Exchange Traded Funds'
              : slice.assetClass === 'Tokenized Asset' ? 'Tokenized Securities'
              : slice.assetClass === 'Stablecoin'     ? 'Stablecoins'
              : 'Other',
        targetPct: slice.targetPct,
      },
    }))

    return NextResponse.json(positions)
  } catch (error) {
    console.error('Holdings error:', error)
    return NextResponse.json({ error: 'Failed to fetch holdings' }, { status: 500 })
  }
}
