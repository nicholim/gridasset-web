/**
 * rebalance.ts — Pure utility for computing ZK private trade sets.
 *
 * Contains NO React state, NO side effects.
 * Both Trigger 1 (deposit → rebalance) and Trigger 2 (allocation edit →
 * rebalance) consume these helpers and pass their results directly to
 * RebalanceExecutionModal.
 *
 * Slippage policy:
 *   - When on-chain adapter rates are available (fetchAdapterRates), use those
 *     to derive minAmountOut so the on-chain INSUFFICIENT_OUTPUT check is always met.
 *   - Fallback: 0.5% buffer applied to live-price estimates.
 *     minAmountOut = estimatedOut * 995n / 1000n
 *
 * Token address resolution: callers pass a `TokenRegistry` map keyed by
 * uppercase symbol (e.g. "WBTC" → { address, decimals }). Build this map
 * from environment variables (MOCK_*_ADDRESS) or on-chain registry lookups
 * before calling these functions.
 */

import { ethers } from 'ethers'
import { getSharedProvider } from './rpcProvider'
import { readStoredTokensList } from './sharedStorage'
import type { AllocationSlice } from '@/services/productRegistry'

// ─── Constants ────────────────────────────────────────────────────────────────

/** 0.5% slippage on all trade outputs: out * 995 / 1000 */
const SLIPPAGE_BPS = 5n
const SLIPPAGE_DENOM = 1000n

/** Minimum trade value in USD — ignore dust trades below this */
const MIN_TRADE_USD = 1

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'
const DZENGI_REST_URL = 'https://api-adapter.dzengi.com/api/v2'

const TOKENIZED_ASSET_CONFIGS = [
  { symbol: 'AAPL', envVar: 'NEXT_PUBLIC_MOCK_AAPL_ADDRESS', decimals: 18, fallbackPrice: 178.5 },
  { symbol: 'TSLA', envVar: 'NEXT_PUBLIC_MOCK_TSLA_ADDRESS', decimals: 18, fallbackPrice: 438.32 },
  { symbol: 'NVDA', envVar: 'NEXT_PUBLIC_MOCK_NVDA_ADDRESS', decimals: 18, fallbackPrice: 875.5 },
  { symbol: 'VOO', envVar: 'NEXT_PUBLIC_MOCK_VOO_ADDRESS', decimals: 18, fallbackPrice: 619.38 },
  { symbol: 'QQQ', envVar: 'NEXT_PUBLIC_MOCK_QQQ_ADDRESS', decimals: 18, fallbackPrice: 445.67 },
] as const

const TOKENIZED_ASSET_SYMBOLS: ReadonlySet<string> = new Set(
  TOKENIZED_ASSET_CONFIGS.map(({ symbol }) => symbol),
)

const TOKENIZED_ASSET_FALLBACK_PRICES = Object.fromEntries(
  TOKENIZED_ASSET_CONFIGS.map(({ symbol, fallbackPrice }) => [symbol, fallbackPrice]),
) as Record<string, number>

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * One resolved token from the caller's registry.
 * `address` must be a checksummed 0x-prefixed Ethereum address.
 * `decimals` is the ERC-20 token decimal count (e.g. 18 for WETH, 6 for USDC).
 */
export interface TokenInfo {
  address: string
  decimals: number
}

/**
 * Keyed by UPPERCASE symbol, e.g. "WBTC", "WETH", "USDC".
 * Build from MOCK_*_ADDRESS env vars and/or the on-chain registry.
 */
export type TokenRegistry = Record<string, TokenInfo>

/**
 * Snapshot of a single asset held in a vault, as returned by
 * GET /api/portfolio/holdings/[vaultAddress].
 */
export interface HoldingSnapshot {
  symbol: string
  quantity: number
  currentPrice: number   // USD per token
  currentValue: number   // USD = quantity * currentPrice
}

/**
 * A single resolved trade ready to pass to RebalanceExecutionModal.
 * All bigint fields are in the token's own base units (wei / satoshi / etc.).
 */
export interface RebalanceTrade {
  /** Human-readable label, e.g. "Buy WBTC" */
  label: string
  side: 'buy' | 'sell'
  /** Display symbol, e.g. "WBTC" */
  symbol: string
  /**
   * 0x address of the token being sold.
   * For a buy: this is the denomination asset (stablecoin).
   * For a sell: this is the asset itself.
   */
  tokenIn: string
  /**
   * 0x address of the token being received.
   * For a buy: this is the asset.
   * For a sell: this is the denomination asset (stablecoin).
   */
  tokenOut: string
  /** Amount of tokenIn, in tokenIn's base units */
  amountIn: bigint
  /** Floor for tokenOut, in tokenOut's base units (0.5% slippage applied) */
  minAmountOut: bigint
  /** Estimated trade value in USD — for display only */
  estimatedValueUsd: number
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function toBaseUnits(usdAmount: number, pricePerToken: number, decimals: number): bigint {
  if (pricePerToken <= 0) return 0n
  const tokenAmount = usdAmount / pricePerToken
  // Use parseUnits to avoid floating-point rounding on large amounts
  return ethers.parseUnits(tokenAmount.toFixed(decimals), decimals)
}

function applySlippage(amount: bigint): bigint {
  // minAmountOut = amount * (1000 - 5) / 1000 = amount * 99.5%
  return (amount * (SLIPPAGE_DENOM - SLIPPAGE_BPS)) / SLIPPAGE_DENOM
}

/**
 * Identify whether a symbol represents a stablecoin/denomination asset.
 * Used to avoid generating "buy USDC with USDC" trades.
 */
function isStable(symbol: string): boolean {
  return ['USDC', 'USDT', 'DAI', 'WDAI', 'BUSD', 'FRAX', 'TUSD'].includes(symbol.toUpperCase())
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Compute trades needed to deploy fresh deposit capital into the target
 * allocation. Called after an investor deposit is confirmed.
 *
 * Logic: a deposit arrives as `depositAmount` of `denominationSymbol`
 * (e.g. 1 000 USDC). We split this across all non-stablecoin target assets
 * proportionally to their `targetPct`, buying each with the denomination asset.
 *
 * @param depositAmount  Amount deposited, in denomination token base units
 * @param denominationSymbol  E.g. "USDC"
 * @param targetAllocation  Product's target allocation slices
 * @param registry  Map of symbol → { address, decimals }
 * @param priceMap  Map of symbol → current USD price
 * @returns Array of trades to execute (may be empty if allocation is 100% stablecoin)
 */
export function computeDepositTrades(
  depositAmount: bigint,
  denominationSymbol: string,
  targetAllocation: AllocationSlice[],
  registry: TokenRegistry,
  priceMap: Record<string, number>,
): RebalanceTrade[] {
  const denomUpper = denominationSymbol.toUpperCase()
  const denomInfo  = registry[denomUpper]
  if (!denomInfo) {
    throw new Error(`Token registry missing denomination asset: ${denomUpper}`)
  }

  // Total deposit in USD (denomination asset assumed to be $1-pegged stablecoin)
  const depositDecimals   = denomInfo.decimals
  const depositUsd        = Number(ethers.formatUnits(depositAmount, depositDecimals))

  const trades: RebalanceTrade[] = []

  for (const slice of targetAllocation) {
    const sym = slice.symbol.toUpperCase()

    // Skip stablecoin slices — deposit stays in denomination asset for those
    if (isStable(sym) || sym === denomUpper) continue

    const assetInfo = registry[sym]
    if (!assetInfo || assetInfo.address === ZERO_ADDRESS) continue

    const assetPrice = priceMap[sym] ?? priceMap[slice.symbol]
    if (!assetPrice || assetPrice <= 0) continue

    const tradeUsd = depositUsd * (slice.targetPct / 100)
    if (tradeUsd < MIN_TRADE_USD) continue   // dust

    // amountIn is in denomination asset units
    const amountIn     = ethers.parseUnits(tradeUsd.toFixed(depositDecimals), depositDecimals)
    // estimatedOut is in asset units
    const estimatedOut = toBaseUnits(tradeUsd, assetPrice, assetInfo.decimals)
    const minAmountOut = applySlippage(estimatedOut)

    trades.push({
      label:             `Buy ${sym}`,
      side:              'buy',
      symbol:            sym,
      tokenIn:           denomInfo.address,
      tokenOut:          assetInfo.address,
      amountIn,
      minAmountOut,
      estimatedValueUsd: tradeUsd,
    })
  }

  return trades
}

/**
 * Compute trades needed to realign existing holdings after a target allocation
 * change. Called after `handleAllocationSaved()` persists the new allocation.
 *
 * Logic: for each asset, compute the dollar delta between current holdings
 * and the new target. Positive delta → buy more. Negative delta → sell some.
 * Stable/denomination-asset deltas are ignored (the vault just holds the
 * idle denomination asset; no explicit sell-to-stablecoin trade is needed
 * unless you want to hard-code the stablecoin as tokenOut).
 *
 * @param holdings  Current vault holdings snapshot
 * @param nextAllocation  The newly saved target allocation
 * @param totalVaultUsd  Current total vault value in USD (sum of currentValue)
 * @param denominationSymbol  E.g. "USDC" — used as counterparty token
 * @param registry  Map of symbol → { address, decimals }
 * @param priceMap  Map of symbol → current USD price
 * @returns Array of trades to execute (may be empty if already aligned)
 */
export function computeRebalanceTrades(
  holdings: HoldingSnapshot[],
  nextAllocation: AllocationSlice[],
  totalVaultUsd: number,
  denominationSymbol: string,
  registry: TokenRegistry,
  priceMap: Record<string, number>,
  previousAllocation?: AllocationSlice[],
): RebalanceTrade[] {
  const denomUpper = denominationSymbol.toUpperCase()
  const denomInfo  = registry[denomUpper]
  if (!denomInfo) {
    throw new Error(`Token registry missing denomination asset: ${denomUpper}`)
  }

  // Build a holdings map for quick lookup
  const holdingsBySymbol: Record<string, HoldingSnapshot> = {}
  for (const h of holdings) {
    holdingsBySymbol[h.symbol.toUpperCase()] = h
  }

  const prevBySymbol = new Map(
    (previousAllocation ?? []).map((s) => [s.symbol.toUpperCase(), s.targetPct]),
  )

  const trades: RebalanceTrade[] = []

  for (const slice of nextAllocation) {
    const sym = slice.symbol.toUpperCase()
    if (isStable(sym) || sym === denomUpper) continue

    // Skip slices whose target is unchanged from the previous allocation
    // (prevents drift-correction trades for assets the user didn't touch).
    if (previousAllocation) {
      const prevPct = prevBySymbol.get(sym)
      if (prevPct !== undefined && Math.abs(prevPct - slice.targetPct) < 0.01) continue
    }

    const assetInfo = registry[sym]
    if (!assetInfo || assetInfo.address === ZERO_ADDRESS) continue

    const assetPrice = priceMap[sym] ?? priceMap[slice.symbol]
    if (!assetPrice || assetPrice <= 0) continue

    const targetUsd  = totalVaultUsd * (slice.targetPct / 100)
    const currentUsd = holdingsBySymbol[sym]?.currentValue ?? 0
    const deltaUsd   = targetUsd - currentUsd

    if (Math.abs(deltaUsd) < MIN_TRADE_USD) continue   // within tolerance

    if (deltaUsd > 0) {
      // ── BUY: spend denomination asset to acquire more of this asset ──────
      const amountIn     = ethers.parseUnits(
        deltaUsd.toFixed(denomInfo.decimals),
        denomInfo.decimals,
      )
      const estimatedOut = toBaseUnits(deltaUsd, assetPrice, assetInfo.decimals)
      const minAmountOut = applySlippage(estimatedOut)

      trades.push({
        label:             `Buy ${sym}`,
        side:              'buy',
        symbol:            sym,
        tokenIn:           denomInfo.address,
        tokenOut:          assetInfo.address,
        amountIn,
        minAmountOut,
        estimatedValueUsd: deltaUsd,
      })
    } else {
      // ── SELL: trade asset back to denomination asset ──────────────────────
      const sellUsd      = Math.abs(deltaUsd)
      const amountIn     = toBaseUnits(sellUsd, assetPrice, assetInfo.decimals)
      const estimatedOut = ethers.parseUnits(
        sellUsd.toFixed(denomInfo.decimals),
        denomInfo.decimals,
      )
      const minAmountOut = applySlippage(estimatedOut)

      trades.push({
        label:             `Sell ${sym}`,
        side:              'sell',
        symbol:            sym,
        tokenIn:           assetInfo.address,
        tokenOut:          denomInfo.address,
        amountIn,
        minAmountOut,
        estimatedValueUsd: sellUsd,
      })
    }
  }

  return trades
}

/**
 * Build a `TokenRegistry` from environment variables.
 *
 * Falls back to zero-addresses for tokens that have no env var set.
 * Callers must filter out zero-address tokens before passing to the
 * trade computation functions, or those trades will be skipped.
 *
 * Extend this map as new mock tokens are deployed to the testnet.
 */
export function buildTokenRegistry(): TokenRegistry {
  // Deployed Sepolia MockERC20 addresses (from frontend/deployed-addresses.json).
  // Override via env vars when using a different deployment.
  const DEPLOYED_USDC = '0x1F384f18133bc52dBD56C2aA8fE792f0E7B72Db7'
  const DEPLOYED_WETH = '0x1E7a13EbB664fF0baF3Ed24D0d12faCF6F56ab94'
  const DEPLOYED_WBTC = '0x137B83bCA95e2A511b51b639Ba86d2cd21B0D14a'
  const DEPLOYED_WDAI = '0x2078c7Bd8Df9193AC9d48F48df337de58eec30E5'

  const registry: TokenRegistry = {
    WETH: {
      // NOTE: Use MockERC20 WETH address, NOT the native ETH sentinel (0xEeee…)
      // The MockExchangeAdapter expects an ERC-20 transferFrom, not native ETH.
      address:  process.env.NEXT_PUBLIC_MOCK_WETH_ADDRESS ?? DEPLOYED_WETH,
      decimals: 18,
    },
    ETH: {
      address:  process.env.NEXT_PUBLIC_MOCK_WETH_ADDRESS ?? DEPLOYED_WETH,
      decimals: 18,
    },
    USDC: {
      address:  process.env.NEXT_PUBLIC_MOCK_USDC_ADDRESS ?? DEPLOYED_USDC,
      decimals: 6,
    },
    USDT: {
      address:  process.env.NEXT_PUBLIC_MOCK_USDT_ADDRESS ?? '0x0000000000000000000000000000000000000000',
      decimals: 6,
    },
    DAI: {
      address:  process.env.NEXT_PUBLIC_MOCK_DAI_ADDRESS ?? '0x0000000000000000000000000000000000000000',
      decimals: 18,
    },
    WDAI: {
      address:  process.env.NEXT_PUBLIC_MOCK_WDAI_ADDRESS ?? DEPLOYED_WDAI,
      decimals: 6,
    },
    WBTC: {
      address:  process.env.NEXT_PUBLIC_MOCK_WBTC_ADDRESS ?? DEPLOYED_WBTC,
      decimals: 8,
    },
    BTC: {
      address:  process.env.NEXT_PUBLIC_MOCK_WBTC_ADDRESS ?? DEPLOYED_WBTC,
      decimals: 8,
    },
  }

  for (const asset of TOKENIZED_ASSET_CONFIGS) {
    registry[asset.symbol] = {
      address: process.env[asset.envVar] ?? ZERO_ADDRESS,
      decimals: asset.decimals,
    }
  }

  for (const token of readStoredTokensList()) {
    const symbol = token.symbol.trim().toUpperCase()
    if (!symbol) continue

    registry[symbol] = {
      address: token.address,
      decimals: token.decimals,
    }
  }

  return registry
}

/**
 * Query the MockExchangeAdapter's on-chain pair rates for a set of token pairs.
 *
 * The MockExchangeAdapter uses a fixed rate baked in at deployment:
 *   amountOut = amountIn * pairRate / 1e18
 * These rates may diverge from live market prices. Use this function AFTER
 * computeDepositTrades / computeRebalanceTrades to replace the live-price-based
 * minAmountOut values with ones derived from the actual on-chain rate, so the
 * Comptroller's INSUFFICIENT_OUTPUT check is always satisfied.
 *
 * @param pairs       Array of { tokenIn, tokenOut } address pairs to look up.
 * @param adapterAddr MockExchangeAdapter address (NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS).
 * @param rpcUrl      Provider URL.
 * @returns           Map keyed by `${tokenIn}:${tokenOut}` → bigint rate (may be 0n if unset).
 */

const MOCK_ADAPTER_ABI = [
  'function pairRates(address,address) view returns (uint256)',
  'function exchangeRate() view returns (uint256)',
] as const

export async function fetchAdapterRates(
  pairs: Array<{ tokenIn: string; tokenOut: string }>,
  adapterAddr: string,
  rpcUrl: string,
): Promise<Record<string, bigint>> {
  const provider = getSharedProvider(rpcUrl)
  const adapter  = new ethers.Contract(adapterAddr, MOCK_ADAPTER_ABI, provider)

  let globalRate = 0n
  try {
    globalRate = (await adapter.exchangeRate()) as bigint
  } catch {
    // adapter may not have a global rate; pair rates take precedence
  }

  const result: Record<string, bigint> = {}
  await Promise.all(
    pairs.map(async ({ tokenIn, tokenOut }) => {
      const key = `${tokenIn.toLowerCase()}:${tokenOut.toLowerCase()}`
      try {
        const rate = (await adapter.pairRates(tokenIn, tokenOut)) as bigint
        result[key] = rate > 0n ? rate : globalRate
      } catch {
        result[key] = globalRate
      }
    }),
  )
  return result
}

/**
 * Apply on-chain adapter rates to a set of trades, replacing the live-price-based
 * minAmountOut with one computed directly from the adapter's pairRate:
 *   exactOut      = amountIn * rate / 1e18
 *   minAmountOut  = exactOut * 995 / 1000  (0.5% slippage on top of exact output)
 *
 * Trades whose pair has no rate (rate === 0n) are left unchanged.
 */
export function applyAdapterRatesToTrades(
  trades: RebalanceTrade[],
  rates: Record<string, bigint>,
): RebalanceTrade[] {
  return trades.map((trade) => {
    const key  = `${trade.tokenIn.toLowerCase()}:${trade.tokenOut.toLowerCase()}`
    const rate = rates[key] ?? 0n
    if (rate === 0n) return trade

    const exactOut     = (trade.amountIn * rate) / 1_000_000_000_000_000_000n
    const minAmountOut = (exactOut * 995n) / 1000n
    return { ...trade, minAmountOut }
  })
}

/**
 * Fetch current prices for a set of symbols from the Binance REST API.
 * Returns a partial map — symbols without data will be absent.
 *
 * This is a lightweight client-side fetch helper so RebalanceExecutionModal
 * can resolve prices without needing a full price-feed service.
 */
export async function fetchSpotPrices(
  symbols: string[],
): Promise<Record<string, number>> {
  const prices: Record<string, number> = {}
  await Promise.all(
    symbols.map(async (sym) => {
      const upper = sym.toUpperCase()
      if (isStable(upper)) { prices[upper] = 1.0; return }

      if (TOKENIZED_ASSET_SYMBOLS.has(upper)) {
        try {
          const res = await fetch(
            `${DZENGI_REST_URL}/ticker/24hr?symbol=${upper}.`,
          )
          if (res.ok) {
            const data = await res.json() as { bidPrice?: string; lastPrice?: string; close?: string }
            const price = parseFloat(data.bidPrice || data.lastPrice || data.close || '')
            if (isFinite(price) && price > 0) {
              prices[upper] = price
              return
            }
          }
        } catch {
          // fall back to static demo prices below
        }

        if (TOKENIZED_ASSET_FALLBACK_PRICES[upper]) {
          prices[upper] = TOKENIZED_ASSET_FALLBACK_PRICES[upper]
        }
        return
      }

      try {
        const res = await fetch(
          `https://api.binance.com/api/v3/ticker/price?symbol=${upper}USDT`,
        )
        if (!res.ok) return
        const data = await res.json() as { price?: string }
        const price = parseFloat(data.price ?? '')
        if (isFinite(price) && price > 0) prices[upper] = price
      } catch {
        // individual symbol failure is non-fatal
      }
    }),
  )
  return prices
}
