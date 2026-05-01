import { NextRequest, NextResponse } from 'next/server'

/**
 * Portfolio Allocation API with Real-Time Prices
 * 
 * Price Sources:
 * - Binance API: Real-time cryptocurrency prices (BTC, ETH, SOL, etc.)
 * - Dzengi API: Real-time tokenized asset prices (VOO, TSLA, AAPL, etc.)
 * - Finnhub API: Real-time stock/ETF prices (fallback for non-tokenized assets)
 * 
 * Setup:
 * 1. Dzengi: No API key required for public market data
 * 2. Finnhub: Add FINNHUB_API_KEY to .env.local (optional fallback)
 * 
 * Fallback: Uses hardcoded prices if APIs are unavailable
 */

import { readVaultPortfolioBasics } from '@/lib/portfolioVaultMetrics'
import { resolvePortfolioTargetAllocation } from '@/lib/portfolioTargetAllocation'

// Notional AUM for demo purposes (used to calculate quantities from target allocation)
// This should match the total investor holdings value ($10,450)
// When blockchain is connected, this will come from Vault.totalGav()
const NOTIONAL_AUM: number = 10_450

// Fetch real-time prices from Binance API (REST fallback)
async function fetchBinancePrices(symbols: string[]): Promise<Record<string, number>> {
  const prices: Record<string, number> = {}
  
  try {
    // Fetch prices for all symbols in parallel
    const pricePromises = symbols.map(async (symbol) => {
      if (symbol === 'USDC') {
        return { symbol, price: 1.0 } // Stablecoin
      }
      
      try {
        const response = await fetch(
          `https://api.binance.com/api/v3/ticker/price?symbol=${symbol}USDT`,
          { next: { revalidate: 5 } } // Cache for 5 seconds
        )
        
        if (response.ok) {
          const data = await response.json()
          return { symbol, price: parseFloat(data.price) }
        }
      } catch (error) {
        console.error(`Error fetching ${symbol} price:`, error)
      }
      
      return { symbol, price: 0 }
    })
    
    const results = await Promise.all(pricePromises)
    results.forEach(({ symbol, price }) => {
      prices[symbol] = price
    })
  } catch (error) {
    console.error('Error fetching Binance prices:', error)
  }
  
  return prices
}

// Fallback prices for ETFs/stocks (used when API is unavailable)
const FALLBACK_STOCK_PRICES: Record<string, number> = {
  'VOO': 619.38,  // Vanguard S&P 500 ETF (from Dzengi)
  'TSLA': 438.32, // Tesla
  'AAPL': 178.50, // Apple
  'QQQ': 445.67,  // Invesco QQQ ETF
  'SPY': 485.21,  // SPDR S&P 500 ETF
  'IWM': 198.45,  // iShares Russell 2000 ETF
  'VTI': 245.89,  // Vanguard Total Stock Market ETF
  'NVDA': 875.50, // NVIDIA
  'GOOGL': 142.30, // Alphabet
  'AMZN': 178.90, // Amazon
}

// Fetch real-time prices from Dzengi API for tokenized assets
// No API key required for public market data
async function fetchDzengiPrices(symbols: string[]): Promise<Record<string, number>> {
  const prices: Record<string, number> = {}
  
  if (symbols.length === 0) return prices
  
  try {
    // Fetch prices for all symbols in parallel
    const pricePromises = symbols.map(async (symbol) => {
      try {
        // Dzengi uses symbol with dot suffix (e.g., VOO., TSLA.)
        const dzengiSymbol = symbol.endsWith('.') ? symbol : `${symbol}.`
        // Use v2 API for all tokenized assets
        const response = await fetch(
          `https://api-adapter.dzengi.com/api/v2/ticker/24hr?symbol=${dzengiSymbol}`,
          { next: { revalidate: 5 } } // Cache for 5 seconds
        )
        
        if (response.ok) {
          const data = await response.json()
          // Dzengi returns: { lastPrice, bidPrice, askPrice, priceChangePercent, ... }
          // Use bidPrice for portfolio valuation (realistic sell price)
          const price = parseFloat(data.bidPrice || data.lastPrice) || 0
          return { symbol, price }
        } else {
          console.error(`[Dzengi] Error fetching ${symbol}:`, response.status)
          return { symbol, price: FALLBACK_STOCK_PRICES[symbol] || 0 }
        }
      } catch (error) {
        console.error(`[Dzengi] Exception fetching ${symbol}:`, error)
        return { symbol, price: FALLBACK_STOCK_PRICES[symbol] || 0 }
      }
    })
    
    const results = await Promise.all(pricePromises)
    results.forEach(({ symbol, price }) => {
      prices[symbol] = price
    })
  } catch (error) {
    console.error('[Dzengi] Error fetching prices:', error)
    // Fallback to hardcoded prices
    symbols.forEach(symbol => {
      prices[symbol] = FALLBACK_STOCK_PRICES[symbol] || 0
    })
  }
  
  return prices
}

// Fetch 24h price changes from Dzengi
async function fetchDzengiChanges(symbols: string[]): Promise<Record<string, number>> {
  const changes: Record<string, number> = {}
  
  if (symbols.length === 0) return changes
  
  try {
    const changePromises = symbols.map(async (symbol) => {
      try {
        const response = await fetch(
          `https://api-adapter.dzengi.com/api/v1/ticker/24hr?symbol=${symbol}`,
          { next: { revalidate: 60 } }
        )
        
        if (response.ok) {
          const data = await response.json()
          const changePercent = parseFloat(data.priceChangePercent) || 0
          return { symbol, change: changePercent }
        }
      } catch (error) {
        console.error(`[Dzengi] Error fetching ${symbol} change:`, error)
      }
      
      return { symbol, change: 0 }
    })
    
    const results = await Promise.all(changePromises)
    results.forEach(({ symbol, change }) => {
      changes[symbol] = change
    })
  } catch (error) {
    console.error('[Dzengi] Error fetching changes:', error)
  }
  
  return changes
}

// Fetch real-time prices from Finnhub API for stocks/ETFs (fallback)
// Falls back to hardcoded prices if API fails or no API key
async function fetchStockPrices(symbols: string[]): Promise<Record<string, number>> {
  const prices: Record<string, number> = {}
  
  if (symbols.length === 0) return prices
  
  // Check if Finnhub API key is available
  const apiKey = process.env.FINNHUB_API_KEY
  
  if (!apiKey) {
    // No API key, use fallback prices
    symbols.forEach(symbol => {
      prices[symbol] = FALLBACK_STOCK_PRICES[symbol] || 0
    })
    return prices
  }
  
  try {
    // Fetch prices for all symbols in parallel
    // Finnhub free tier: 60 calls/minute
    const pricePromises = symbols.map(async (symbol) => {
      try {
        const response = await fetch(
          `https://finnhub.io/api/v1/quote?symbol=${symbol}&token=${apiKey}`,
          { next: { revalidate: 60 } } // Cache for 1 minute
        )
        
        if (response.ok) {
          const data = await response.json()
          // Finnhub returns: { c: current_price, d: change, dp: percent_change, h: high, l: low, o: open, pc: previous_close }
          const price = data.c || 0
          return { symbol, price }
        } else {
          console.error(`[Finnhub] Error fetching ${symbol}:`, response.status)
          return { symbol, price: FALLBACK_STOCK_PRICES[symbol] || 0 }
        }
      } catch (error) {
        console.error(`[Finnhub] Exception fetching ${symbol}:`, error)
        return { symbol, price: FALLBACK_STOCK_PRICES[symbol] || 0 }
      }
    })
    
    const results = await Promise.all(pricePromises)
    results.forEach(({ symbol, price }) => {
      prices[symbol] = price
    })
  } catch (error) {
    console.error('[Finnhub] Error fetching prices:', error)
    // Fallback to hardcoded prices
    symbols.forEach(symbol => {
      prices[symbol] = FALLBACK_STOCK_PRICES[symbol] || 0
    })
  }
  
  return prices
}

// Fetch 24h price changes from Binance
async function fetch24hChanges(symbols: string[]): Promise<Record<string, number>> {
  const changes: Record<string, number> = {}
  
  try {
    const changePromises = symbols.map(async (symbol) => {
      if (symbol === 'USDC') {
        return { symbol, change: 0.01 } // Stablecoin minimal change
      }
      
      try {
        const response = await fetch(
          `https://api.binance.com/api/v3/ticker/24hr?symbol=${symbol}USDT`,
          { next: { revalidate: 60 } } // Cache for 1 minute
        )
        
        if (response.ok) {
          const data = await response.json()
          return { symbol, change: parseFloat(data.priceChangePercent) }
        }
      } catch (error) {
        console.error(`Error fetching ${symbol} 24h change:`, error)
      }
      
      return { symbol, change: 0 }
    })
    
    const results = await Promise.all(changePromises)
    results.forEach(({ symbol, change }) => {
      changes[symbol] = change
    })
  } catch (error) {
    console.error('Error fetching 24h changes:', error)
  }
  
  return changes
}

// Fetch 24h price changes for stocks/ETFs from Finnhub
async function fetchStockChanges(symbols: string[]): Promise<Record<string, number>> {
  const changes: Record<string, number> = {}
  
  if (symbols.length === 0) return changes
  
  const apiKey = process.env.FINNHUB_API_KEY
  
  if (!apiKey) {
    // No API key, use simulated data
    symbols.forEach(symbol => {
      const seed = symbol.charCodeAt(0) + symbol.charCodeAt(1)
      changes[symbol] = ((seed % 400) - 200) / 100
    })
    return changes
  }
  
  try {
    // Fetch changes for all symbols in parallel
    const changePromises = symbols.map(async (symbol) => {
      try {
        const response = await fetch(
          `https://finnhub.io/api/v1/quote?symbol=${symbol}&token=${apiKey}`,
          { next: { revalidate: 60 } }
        )
        
        if (response.ok) {
          const data = await response.json()
          // dp = percent change
          const changePercent = data.dp || 0
          return { symbol, change: changePercent }
        }
      } catch (error) {
        console.error(`[Finnhub] Error fetching ${symbol} change:`, error)
      }
      
      return { symbol, change: 0 }
    })
    
    const results = await Promise.all(changePromises)
    results.forEach(({ symbol, change }) => {
      changes[symbol] = change
    })
  } catch (error) {
    console.error('[Finnhub] Error fetching changes:', error)
  }
  
  return changes
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ fundId: string }> }
) {
  try {
    // Await params in Next.js 15+
    const { fundId } = await params
    
    // On-chain vault target weights first; registry/appConfig only fills gaps / metadata
    const targetAllocation = await resolvePortfolioTargetAllocation(fundId)

    if (targetAllocation.length === 0) {
      return NextResponse.json([])
    }
    
    // Use on-chain total GAV when available so bar sizes match the real vault; else demo notional
    let notionalAUM = NOTIONAL_AUM
    const vaultBasics = await readVaultPortfolioBasics(fundId).catch(() => null)
    if (vaultBasics && vaultBasics.aumHuman > 0) {
      notionalAUM = vaultBasics.aumHuman
    }
    
    // Separate symbols by price source
    const binanceSymbols = targetAllocation
      .filter(h => h.priceSource === 'binance')
      .map(h => h.symbol)
    
    const dzengiSymbols = targetAllocation
      .filter(h => h.priceSource === 'dzengi')
      .map(h => h.symbol)
    
    const stockSymbols = targetAllocation
      .filter(h => h.priceSource === 'finnhub')
      .map(h => h.symbol)
    
    // Fetch prices from all sources in parallel
    const [binancePrices, dzengiPrices, stockPrices, binanceChanges, dzengiChanges, stockChanges] = await Promise.all([
      fetchBinancePrices(binanceSymbols),
      fetchDzengiPrices(dzengiSymbols),
      fetchStockPrices(stockSymbols),
      fetch24hChanges(binanceSymbols),
      fetchDzengiChanges(dzengiSymbols),
      fetchStockChanges(stockSymbols)
    ])
    
    // Merge prices and changes
    const prices = { ...binancePrices, ...dzengiPrices, ...stockPrices }
    const changes = { ...binanceChanges, ...dzengiChanges, ...stockChanges }
    
    // Calculate values and allocation based on target percentages
    const allocation = targetAllocation.map(slice => {
      const price = prices[slice.symbol] || 0
      // Calculate target value based on notional AUM and target percentage
      const targetValue = notionalAUM * (slice.targetPct / 100)
      // Calculate quantity from target value and price
      const quantity = price > 0 ? targetValue / price : 0
      // Actual value (should match target if prices are accurate)
      const value = quantity * price
      
      return {
        symbol: slice.symbol,
        value,
        quantity,
        price,
        percentage: slice.targetPct, // Use target percentage directly
        change24h: changes[slice.symbol] || 0,
        assetClass: slice.assetClass
      }
    })

    return NextResponse.json(allocation)
  } catch (error) {
    console.error('Asset allocation error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch asset allocation' },
      { status: 500 }
    )
  }
}
