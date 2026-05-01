/**
 * PriceFeedChainService
 *
 * Reads asset prices from the on-chain PriceFeedRegistry contract.
 * Provides USD-denominated prices and cross-asset conversion using
 * Chainlink aggregator feeds registered in PriceFeedRegistry.sol.
 *
 * This is a READ-ONLY service – no signing is required.
 */

import { ethers } from 'ethers'

// ─── ABI (read-only subset) ─────────────────────────────────────────────────

const PRICE_FEED_REGISTRY_ABI = [
  'function getPrice(address _asset) view returns (uint256 price, uint8 feedDecimals)',
  'function convert(address _fromAsset, uint256 _amount, address _toAsset) view returns (uint256)',
  'function priceFeeds(address) view returns (address)',
  'function ETH_ASSET() view returns (address)',
  'function owner() view returns (address)',
]

// ─── Types ───────────────────────────────────────────────────────────────────

export interface AssetPrice {
  /** Asset address queried */
  asset: string
  /** Human-readable symbol (passed through from caller) */
  symbol: string
  /** USD price as a floating-point number */
  priceUsd: number
  /** Raw price from the feed (before decimal adjustment) */
  rawPrice: bigint
  /** Number of decimals in the raw price (typically 8 for Chainlink USD feeds) */
  feedDecimals: number
  /** Timestamp of the fetch */
  fetchedAt: Date
}

export interface PriceHistoryEntry {
  priceUsd: number
  timestamp: Date
}

// ─── Service ─────────────────────────────────────────────────────────────────

export class PriceFeedChainService {
  private readonly provider: ethers.JsonRpcProvider
  private readonly registry: ethers.Contract
  private readonly registryAddress: string

  /** In-memory cache: asset address → recent price snapshots */
  private priceHistory: Map<string, PriceHistoryEntry[]> = new Map()
  private static readonly MAX_HISTORY = 100

  constructor(rpcUrl: string, priceFeedRegistryAddress: string) {
    this.provider = new ethers.JsonRpcProvider(rpcUrl, undefined, {
      staticNetwork: true,
    })
    this.registryAddress = priceFeedRegistryAddress
    this.registry = new ethers.Contract(
      priceFeedRegistryAddress,
      PRICE_FEED_REGISTRY_ABI,
      this.provider,
    )
  }

  /**
   * Check whether a Chainlink feed is registered for `asset`.
   */
  async hasFeed(asset: string): Promise<boolean> {
    try {
      const feed: string = await this.registry.priceFeeds(asset)
      return feed !== ethers.ZeroAddress
    } catch {
      return false
    }
  }

  /**
   * Fetch the latest USD price for a single asset.
   */
  async getPrice(asset: string, symbol: string): Promise<AssetPrice> {
    const [rawPrice, feedDecimals]: [bigint, number] = await this.registry.getPrice(asset)
    const priceUsd = Number(rawPrice) / 10 ** feedDecimals

    const entry: PriceHistoryEntry = { priceUsd, timestamp: new Date() }
    this.appendHistory(asset, entry)

    return {
      asset,
      symbol,
      priceUsd,
      rawPrice,
      feedDecimals,
      fetchedAt: entry.timestamp,
    }
  }

  /**
   * Fetch USD prices for multiple assets in parallel.
   * Fails gracefully per-asset (returns only successful results).
   */
  async getPrices(
    assets: { address: string; symbol: string }[],
  ): Promise<AssetPrice[]> {
    const results = await Promise.allSettled(
      assets.map((a) => this.getPrice(a.address, a.symbol)),
    )
    return results
      .filter((r): r is PromiseFulfilledResult<AssetPrice> => r.status === 'fulfilled')
      .map((r) => r.value)
  }

  /**
   * Convert an amount of one asset to another via on-chain Chainlink feeds.
   */
  async convert(
    fromAsset: string,
    amount: bigint,
    toAsset: string,
  ): Promise<bigint> {
    return this.registry.convert(fromAsset, amount, toAsset) as Promise<bigint>
  }

  /**
   * Return the in-memory price history collected for `asset`.
   */
  getHistory(asset: string): PriceHistoryEntry[] {
    return this.priceHistory.get(asset.toLowerCase()) ?? []
  }

  /**
   * Get the ETH sentinel address from the contract.
   */
  async getEthAssetAddress(): Promise<string> {
    return this.registry.ETH_ASSET() as Promise<string>
  }

  // ─── Internal helpers ──────────────────────────────────────────────────────

  private appendHistory(asset: string, entry: PriceHistoryEntry) {
    const key = asset.toLowerCase()
    const history = this.priceHistory.get(key) ?? []
    history.push(entry)
    if (history.length > PriceFeedChainService.MAX_HISTORY) {
      history.shift()
    }
    this.priceHistory.set(key, history)
  }
}
