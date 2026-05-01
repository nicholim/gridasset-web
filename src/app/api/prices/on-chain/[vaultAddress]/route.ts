import { NextRequest, NextResponse } from 'next/server'
import { PriceFeedChainService } from '@/services/priceFeedChain'
import { productRegistryService } from '@/services/productRegistry'
import type { AllocationSlice } from '@/services/productRegistry'

/**
 * GET /api/prices/on-chain/[vaultAddress]
 *
 * Returns asset prices from the on-chain PriceFeedRegistry for all tracked
 * assets in a product's target allocation.
 *
 * Falls back to off-chain price sources (Binance / Dzengi) when the
 * PriceFeedRegistry does not have a feed for a given asset.
 *
 * Query params:
 *   ?source=chain-only  – only return on-chain prices (skip fallback)
 */

// Well-known token addresses on the local Anvil / Sepolia deployment
// These map allocation symbols to their ERC-20 contract addresses so we
// can call PriceFeedRegistry.getPrice(address).
const KNOWN_TOKEN_ADDRESSES: Record<string, string> = {
  ETH: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE', // sentinel
  WETH: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
  USDC: process.env.NEXT_PUBLIC_MOCK_USDC_ADDRESS ?? process.env.MOCK_USDC_ADDRESS ?? '0x48B3cea1D9E21B7A9dB5a596281e45C4654a23CF',
  DAI: process.env.NEXT_PUBLIC_MOCK_DAI_ADDRESS ?? process.env.MOCK_DAI_ADDRESS ?? '0x0000000000000000000000000000000000000000',
  WBTC: process.env.NEXT_PUBLIC_MOCK_WBTC_ADDRESS ?? process.env.MOCK_WBTC_ADDRESS ?? '0x0000000000000000000000000000000000000000',
  BTC: process.env.NEXT_PUBLIC_MOCK_WBTC_ADDRESS ?? process.env.MOCK_WBTC_ADDRESS ?? '0x0000000000000000000000000000000000000000',
  AAPL: process.env.NEXT_PUBLIC_MOCK_AAPL_ADDRESS ?? process.env.MOCK_AAPL_ADDRESS ?? '0x0000000000000000000000000000000000000000',
  TSLA: process.env.NEXT_PUBLIC_MOCK_TSLA_ADDRESS ?? process.env.MOCK_TSLA_ADDRESS ?? '0x0000000000000000000000000000000000000000',
  NVDA: process.env.NEXT_PUBLIC_MOCK_NVDA_ADDRESS ?? process.env.MOCK_NVDA_ADDRESS ?? '0x0000000000000000000000000000000000000000',
  VOO: process.env.NEXT_PUBLIC_MOCK_VOO_ADDRESS ?? process.env.MOCK_VOO_ADDRESS ?? '0x0000000000000000000000000000000000000000',
  QQQ: process.env.NEXT_PUBLIC_MOCK_QQQ_ADDRESS ?? process.env.MOCK_QQQ_ADDRESS ?? '0x0000000000000000000000000000000000000000',
}

const FALLBACK_PRICES: Record<string, number> = {
  BTC: 97000,
  ETH: 1800,
  USDC: 1.0,
  USDT: 1.0,
  DAI: 1.0,
  VOO: 619.38,
  TSLA: 438.32,
  AAPL: 178.50,
  NVDA: 875.50,
  QQQ: 445.67,
  SPY: 485.21,
}

async function fetchBinancePrice(symbol: string): Promise<number | null> {
  if (symbol === 'USDC' || symbol === 'USDT' || symbol === 'DAI') return 1.0
  try {
    const res = await fetch(
      `https://api.binance.com/api/v3/ticker/price?symbol=${symbol}USDT`,
      { next: { revalidate: 5 } },
    )
    if (res.ok) return parseFloat((await res.json()).price)
  } catch { /* noop */ }
  return null
}

async function fetchDzengiPrice(symbol: string): Promise<number | null> {
  try {
    const dzengiSymbol = symbol.endsWith('.') ? symbol : `${symbol}.`
    const res = await fetch(
      `https://api-adapter.dzengi.com/api/v2/ticker/24hr?symbol=${dzengiSymbol}`,
      { next: { revalidate: 5 } },
    )
    if (res.ok) {
      const data = await res.json()
      return parseFloat(data.bidPrice || data.lastPrice) || null
    }
  } catch { /* noop */ }
  return null
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ vaultAddress: string }> },
) {
  try {
    const { vaultAddress } = await params
    const chainOnly = _request.nextUrl.searchParams.get('source') === 'chain-only'

    let allocation = productRegistryService.getAllocation(vaultAddress)

    // If the server-side registry doesn’t know this vault, use the allocation
    // passed directly from ProductRiskMetrics via ?allocation=<json>.
    if (allocation.length === 0) {
      const allocationParam = _request.nextUrl.searchParams.get('allocation')
      if (allocationParam) {
        try {
          const parsed = JSON.parse(allocationParam)
          if (Array.isArray(parsed)) {
            const VALID_SOURCES = new Set(['binance', 'finnhub', 'dzengi'])
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            allocation = (parsed as any[])
              .filter(s =>
                typeof s?.symbol === 'string' &&
                /^[A-Za-z0-9._]{1,20}$/.test(s.symbol) &&
                typeof s?.targetPct === 'number' &&
                VALID_SOURCES.has(s?.priceSource)
              )
              .map(s => ({
                symbol: s.symbol as string,
                targetPct: Number(s.targetPct),
                priceSource: s.priceSource as AllocationSlice['priceSource'],
                assetClass: typeof s.assetClass === 'string' ? s.assetClass : 'unknown',
              })) as AllocationSlice[]
          }
        } catch { /* malformed param — proceed with empty */ }
      }
    }

    if (allocation.length === 0) {
      return NextResponse.json({ prices: [], source: 'none' })
    }

    const rpcUrl = process.env.PRODUCT_CHAIN_RPC_URL
      ?? process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL
      ?? ''
    const registryAddress = process.env.PRICE_FEED_REGISTRY_ADDRESS
      ?? '0x256830cFEa9437248a07E662De63522479f23d06'

    const priceFeedService = new PriceFeedChainService(rpcUrl, registryAddress)

    const prices: {
      symbol: string
      priceUsd: number
      source: 'on-chain' | 'binance' | 'dzengi' | 'fallback'
      asset?: string
      feedDecimals?: number
    }[] = []

    await Promise.all(
      allocation.map(async (slice) => {
        const tokenAddress = KNOWN_TOKEN_ADDRESSES[slice.symbol]

        // 1. Try on-chain PriceFeedRegistry
        if (tokenAddress && tokenAddress !== '0x0000000000000000000000000000000000000000') {
          try {
            const result = await priceFeedService.getPrice(tokenAddress, slice.symbol)
            prices.push({
              symbol: slice.symbol,
              priceUsd: result.priceUsd,
              source: 'on-chain',
              asset: tokenAddress,
              feedDecimals: result.feedDecimals,
            })
            return
          } catch {
            // On-chain feed not available – fall through
          }
        }

        if (chainOnly) return

        // 2. Fallback to off-chain price sources
        if (slice.priceSource === 'binance') {
          const p = await fetchBinancePrice(slice.symbol)
          if (p !== null) {
            prices.push({ symbol: slice.symbol, priceUsd: p, source: 'binance' })
            return
          }
        }
        if (slice.priceSource === 'dzengi') {
          const p = await fetchDzengiPrice(slice.symbol)
          if (p !== null) {
            prices.push({ symbol: slice.symbol, priceUsd: p, source: 'dzengi' })
            return
          }
        }

        // 3. Static fallback
        const fallback = FALLBACK_PRICES[slice.symbol]
        if (fallback !== undefined) {
          prices.push({ symbol: slice.symbol, priceUsd: fallback, source: 'fallback' })
        }
      }),
    )

    return NextResponse.json({ prices, vaultAddress })
  } catch (error) {
    console.error('[on-chain prices]', error)
    return NextResponse.json(
      { error: 'Failed to fetch on-chain prices' },
      { status: 500 },
    )
  }
}
