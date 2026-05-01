import type { AllocationSlice } from '@/services/productRegistry'

export interface OnChainAllocation {
  symbol: string
  targetBps: number
}

const STABLECOIN_SYMBOLS = new Set(['USDC', 'USDT', 'DAI', 'BUSD', 'FDUSD', 'TUSD'])
const TOKENIZED_SYMBOLS = new Set([
  'AAPL',
  'MSFT',
  'GOOGL',
  'AMZN',
  'TSLA',
  'NVDA',
  'META',
  'NFLX',
  'AMD',
  'INTC',
  'SPY',
  'QQQ',
  'VOO',
  'VTI',
  'IWM',
  'DIA',
  'EEM',
  'GLD',
  'TLT',
  'AGG',
])

function normaliseSymbol(symbol: string): string {
  return symbol.trim().toUpperCase()
}

export function inferAllocationMetadata(symbol: string): Pick<AllocationSlice, 'assetClass' | 'priceSource'> {
  const normalized = normaliseSymbol(symbol)

  if (STABLECOIN_SYMBOLS.has(normalized)) {
    return {
      assetClass: 'Stablecoin',
      priceSource: 'binance',
    }
  }

  if (TOKENIZED_SYMBOLS.has(normalized)) {
    return {
      assetClass: 'Tokenized Asset',
      priceSource: 'dzengi',
    }
  }

  return {
    assetClass: 'Cryptocurrency',
    priceSource: 'binance',
  }
}

export function toAllocationSlices(
  trackedAssets: OnChainAllocation[],
  fallback: AllocationSlice[] = [],
): AllocationSlice[] {
  const fallbackBySymbol = new Map(
    fallback.map((slice) => [normaliseSymbol(slice.symbol), slice]),
  )

  return trackedAssets.map(({ symbol, targetBps }) => {
    const normalized = normaliseSymbol(symbol)
    const existing = fallbackBySymbol.get(normalized)
    const inferred = inferAllocationMetadata(normalized)

    return {
      symbol: normalized,
      targetPct: targetBps / 100,
      assetClass: existing?.assetClass ?? inferred.assetClass,
      priceSource: existing?.priceSource ?? inferred.priceSource,
    }
  })
}

export function toOnChainAllocations(allocation: AllocationSlice[]): OnChainAllocation[] {
  return allocation.map((slice) => ({
    symbol: normaliseSymbol(slice.symbol),
    targetBps: Math.round(slice.targetPct * 100),
  }))
}