/**
 * ProductChainService
 *
 * Provides read and write access to Vault and Comptroller contracts on the
 * Product_Chain. Read functions use a JsonRpcProvider; write functions require
 * an ethers.Signer supplied by the caller (WalletService).
 *
 * Requirements: 3.1, 3.2, 4.2, 4.6, 4.7, 6.2, 6.5, 6.6, 7.2, 7.8
 */

import { ethers } from 'ethers'
import { getSharedProvider, retryRpcCall } from '@/lib/rpcProvider'
import type { FeeStructure } from './productRegistry'
import type { OnChainAllocation } from '@/lib/allocation'

// ─── Public Sepolia RPC for event queries ────────────────────────────────────
// Alchemy free tier limits eth_getLogs to 10 blocks per call. Public Sepolia
// RPCs allow much larger ranges, so we use one as a fallback for event scanning.

let _publicSepoliaProvider: ethers.JsonRpcProvider | null = null

function getPublicSepoliaProvider(): ethers.JsonRpcProvider {
  if (!_publicSepoliaProvider) {
    _publicSepoliaProvider = new ethers.JsonRpcProvider(
      'https://ethereum-sepolia-rpc.publicnode.com',
      undefined,
      { staticNetwork: true },
    )
  }
  return _publicSepoliaProvider
}

// ─── Module-level caches (persist across requests in the same server process) ─

/** Token metadata cache: address → { symbol, decimals }. Never changes on-chain. */
const _tokenMetaCache = new Map<string, { symbol: string; decimals: number }>()

/** Denomination asset cache: comptroller address → denomination token address. */
const _denomAssetCache = new Map<string, string>()

/**
 * Event result cache: keyed by `${comptrollerAddr}:${eventName}:${investorFilter}`.
 * Stores previously fetched events + the last scanned block so we only query
 * new blocks on subsequent calls (incremental scanning).
 */
interface EventCacheEntry {
  events: ethers.EventLog[]
  lastBlock: number
}
const _eventCache = new Map<string, EventCacheEntry>()

/** Block timestamp cache: blockNumber → unix timestamp. Never changes. */
const _blockTimestampCache = new Map<number, number>()

// ─── ABIs ────────────────────────────────────────────────────────────────────

const VAULT_ABI = [
  'function sharePrice() view returns (uint256)',
  'function totalGav() view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
  'function owner() view returns (address)',
  'function denominationAsset() view returns (address)',
  'function denominationDecimals() view returns (uint8)',
  'function getAllocations() view returns (string[] symbols, uint16[] bps)',
  'function name() view returns (string)',
  'function symbol() view returns (string)',
]

const COMPTROLLER_ABI = [
  // Deposit / redeem
  'function previewDeposit(uint256 amount) view returns (uint256)',
  'function deposit(uint256 amount) returns (uint256)',
  'function previewRedeem(uint256 shares) view returns (uint256 amount)',
  'function redeem(uint256 shares) returns (uint256 amount)',
  // Vault reference
  'function vault() view returns (address)',
  // Fees
  'function getFees() view returns (uint16 management, uint16 performance, uint16 entry, uint16 exit)',
  'function setFees(uint16 _managementFeeBps, uint16 _performanceFeeBps, uint16 _entryFeeBps, uint16 _exitFeeBps)',
  'function managementFeeBps() view returns (uint16)',
  'function performanceFeeBps() view returns (uint16)',
  'function entryFeeBps() view returns (uint16)',
  'function exitFeeBps() view returns (uint16)',
  // View helpers that delegate to the Vault
  'function getSharePrice() view returns (uint256)',
  'function getTotalAssets() view returns (uint256)',
  'function getShareBalance(address investor) view returns (uint256)',
  'function getInvestorValue(address investor) view returns (uint256)',
  // Asset
  'function denominationAsset() view returns (address)',
  // Events
  'event Trade(address indexed adapter, address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut, uint256 timestamp)',
  'event Deposit(address indexed investor, address indexed asset, uint256 amount, uint256 shares)',
  'event Redeem(address indexed investor, uint256 shares, uint256 amount)',
  'event EntryFeeCollected(address indexed investor, address indexed manager, uint256 feeAmount)',
  'event ExitFeeCollected(address indexed investor, address indexed manager, uint256 feeAmount)',
]

const ERC20_ABI = [
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
]

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ProductOnChain {
  vaultAddress: string
  comptrollerAddress: string
  /** Share token name from Vault ERC-20 */
  name: string
  /** Share price in 18-decimal fixed-point (from Vault.sharePrice()) */
  sharePrice: bigint
  /** Total gross asset value in denomination asset units */
  totalGav: bigint
  /** Denomination asset contract address */
  denominationAsset: string
  /** Denomination asset symbol, e.g. "USDC" */
  denominationSymbol: string
  /** Denomination asset decimal precision */
  denominationDecimals: number
  /** On-chain tracked asset allocation in basis points */
  trackedAssets: OnChainAllocation[]
  fees: FeeStructure
  /** Fund manager address (Vault.owner()) */
  owner: string
}

/** A decoded Trade event from the Comptroller contract. */
export interface TradeEvent {
  adapter: string
  tokenIn: string
  tokenOut: string
  tokenInSymbol: string
  tokenOutSymbol: string
  tokenInDecimals: number
  tokenOutDecimals: number
  amountIn: string
  amountOut: string
  timestamp: number
  blockNumber: number
  transactionHash: string
}

/** A decoded Deposit or Redeem event from the Comptroller contract. */
export interface InvestorTransactionEvent {
  type: 'deposit' | 'withdrawal'
  investor: string
  asset: string
  assetSymbol: string
  assetDecimals: number
  /** Denomination-asset amount (human-readable) */
  amount: string
  /** Shares minted (deposit) or burned (redeem), human-readable 18-dec */
  shares: string
  /** Entry/exit fee if any (human-readable denomination units) */
  fee: string
  blockNumber: number
  transactionHash: string
  /** Block timestamp (unix seconds) */
  timestamp: number
}

// Re-export FeeStructure so callers can import from a single place
export type { FeeStructure }

// ─── Service ─────────────────────────────────────────────────────────────────

export class ProductChainService {
  private readonly provider: ethers.JsonRpcProvider

  constructor(rpcUrl: string) {
    // Reuse the shared singleton provider to avoid duplicate network detection
    // calls and connection overhead.
    this.provider = getSharedProvider(rpcUrl)
  }

  private mapTrackedAssets(symbols: string[], bps: readonly bigint[]): OnChainAllocation[] {
    return symbols.map((symbol, index) => ({
      symbol,
      targetBps: Number(bps[index] ?? 0n),
    }))
  }

  // ── Read functions ──────────────────────────────────────────────────────────

  /**
   * Fetch all on-chain data for a product (Vault + Comptroller).
   * Requirements: 3.1, 3.2, 7.2, 7.8
   */
  async getProduct(vaultAddr: string, comptrollerAddr: string): Promise<ProductOnChain> {
    const vault = new ethers.Contract(vaultAddr, VAULT_ABI, this.provider)
    const comptroller = new ethers.Contract(comptrollerAddr, COMPTROLLER_ABI, this.provider)

    const [
      sharePrice,
      totalGav,
      denominationAssetAddr,
      owner,
      name,
      allocationTuple,
      feeTuple,
    ] = await retryRpcCall(
      () => Promise.all([
        vault.sharePrice() as Promise<bigint>,
        vault.totalGav() as Promise<bigint>,
        vault.denominationAsset() as Promise<string>,
        vault.owner() as Promise<string>,
        vault.name() as Promise<string>,
        vault.getAllocations() as Promise<[string[], bigint[]]>,
        comptroller.getFees() as Promise<[bigint, bigint, bigint, bigint]>,
      ]),
      { label: `getProduct(${vaultAddr.slice(0, 10)})` },
    )

    // Fetch denomination asset metadata
    const denomToken = new ethers.Contract(denominationAssetAddr, ERC20_ABI, this.provider)
    const [denominationSymbol, denominationDecimals] = await Promise.all([
      denomToken.symbol() as Promise<string>,
      denomToken.decimals() as Promise<number>,
    ])

    const fees: FeeStructure = {
      managementFeeBps: Number(feeTuple[0]),
      performanceFeeBps: Number(feeTuple[1]),
      entryFeeBps: Number(feeTuple[2]),
      exitFeeBps: Number(feeTuple[3]),
    }

    return {
      vaultAddress: vaultAddr,
      comptrollerAddress: comptrollerAddr,
      name,
      sharePrice,
      totalGav,
      denominationAsset: denominationAssetAddr,
      denominationSymbol,
      denominationDecimals: Number(denominationDecimals),
      trackedAssets: this.mapTrackedAssets(allocationTuple[0], allocationTuple[1]),
      fees,
      owner,
    }
  }

  /**
   * Fetch the target allocation stored on the vault.
   */
  async getAllocation(vaultAddr: string): Promise<OnChainAllocation[]> {
    const vault = new ethers.Contract(vaultAddr, VAULT_ABI, this.provider)
    const [symbols, bps] = await (vault.getAllocations() as Promise<[string[], bigint[]]>)
    return this.mapTrackedAssets(symbols, bps)
  }

  /**
   * Preview how many shares a given deposit amount would yield.
   * Requirement: 4.2
   */
  async previewDeposit(comptrollerAddr: string, amount: bigint): Promise<bigint> {
    const comptroller = new ethers.Contract(comptrollerAddr, COMPTROLLER_ABI, this.provider)
    return comptroller.previewDeposit(amount) as Promise<bigint>
  }

  /**
   * Preview how much denomination asset a share redemption would return.
   * Requirement: 4.2
   */
  async previewRedeem(comptrollerAddr: string, shares: bigint): Promise<bigint> {
    const comptroller = new ethers.Contract(comptrollerAddr, COMPTROLLER_ABI, this.provider)
    return comptroller.previewRedeem(shares) as Promise<bigint>
  }

  /**
   * Get an investor's denomination-asset value in the fund via the Comptroller.
   * Equivalent to previewRedeem(balance), but reads both in one call.
   * Requirement: 6.4
   */
  async getInvestorValue(comptrollerAddr: string, investorAddr: string): Promise<bigint> {
    const comptroller = new ethers.Contract(comptrollerAddr, COMPTROLLER_ABI, this.provider)
    return comptroller.getInvestorValue(investorAddr) as Promise<bigint>
  }

  /**
   * Get an investor's share token balance for a given vault.
   * Requirement: 6.4
   */
  async getShareBalance(vaultAddr: string, investorAddr: string): Promise<bigint> {
    const vault = new ethers.Contract(vaultAddr, VAULT_ABI, this.provider)
    return vault.balanceOf(investorAddr) as Promise<bigint>
  }

  /**
   * Verify that a vault's owner matches the expected address.
   * Requirements: 6.2, 8.8, 8.9
   */
  async verifyOwner(vaultAddr: string, expectedOwner: string): Promise<boolean> {
    const vault = new ethers.Contract(vaultAddr, VAULT_ABI, this.provider)
    const owner: string = await vault.owner()
    return owner.toLowerCase() === expectedOwner.toLowerCase()
  }

  // ── Write functions ─────────────────────────────────────────────────────────

  /**
   * Submit a deposit transaction to the Comptroller.
   * The caller must have already approved the Comptroller to spend the
   * denomination asset (ERC-20 approve step handled by WalletService).
   * Requirements: 4.6, 4.7
   *
   * @returns Transaction hash of the submitted deposit
   */
  async deposit(
    comptrollerAddr: string,
    amount: bigint,
    signer: ethers.Signer,
  ): Promise<string> {
    const comptroller = new ethers.Contract(comptrollerAddr, COMPTROLLER_ABI, signer)
    const tx: ethers.ContractTransactionResponse = await comptroller.deposit(amount)
    return tx.hash
  }

  /**
   * Submit a redemption transaction to the Comptroller.
   * Burns shares and returns pro-rata denomination asset to the caller.
   * Requirements: 4.6, 4.7
   *
   * @returns Transaction hash of the submitted redemption
   */
  async redeem(
    comptrollerAddr: string,
    shares: bigint,
    signer: ethers.Signer,
  ): Promise<string> {
    const comptroller = new ethers.Contract(comptrollerAddr, COMPTROLLER_ABI, signer)
    const tx: ethers.ContractTransactionResponse = await comptroller.redeem(shares)
    return tx.hash
  }

  /**
   * Update the fee structure on the Comptroller.
   *
   * NOTE: The current Comptroller.sol stores fees as immutable fields and has
   * no setter. This method is included per the design spec (Req 6.6) and will
   * be wired to a future `setFees()` function once the contract is upgraded.
   * For now it throws a descriptive error so callers fail fast rather than
   * silently doing nothing.
   *
   * Requirements: 6.5, 6.6
   *
   * @returns Transaction hash of the submitted fee-update transaction
   */
  async updateFees(
    comptrollerAddr: string,
    fees: FeeStructure,
    signer: ethers.Signer,
  ): Promise<string> {
    // Validate bps values are in range before hitting the chain
    const fields: [string, number][] = [
      ['managementFeeBps', fees.managementFeeBps],
      ['performanceFeeBps', fees.performanceFeeBps],
      ['entryFeeBps', fees.entryFeeBps],
      ['exitFeeBps', fees.exitFeeBps],
    ]
    for (const [field, value] of fields) {
      if (!Number.isInteger(value) || value < 0 || value > 10_000) {
        throw new Error(`Invalid fee value for ${field}: ${value} (must be 0–10000 bps)`)
      }
    }

    const comptroller = new ethers.Contract(comptrollerAddr, COMPTROLLER_ABI, signer)
    const tx = await comptroller.setFees(
      fees.managementFeeBps,
      fees.performanceFeeBps,
      fees.entryFeeBps,
      fees.exitFeeBps,
    )
    const receipt = await tx.wait()
    return receipt.hash as string
  }

  // ── Cached helpers ─────────────────────────────────────────────────────────

  /** Resolve denomination asset address for a comptroller (cached permanently). */
  private async getDenomAsset(comptrollerAddr: string): Promise<string> {
    const key = comptrollerAddr.toLowerCase()
    if (_denomAssetCache.has(key)) return _denomAssetCache.get(key)!
    const comptroller = new ethers.Contract(comptrollerAddr, COMPTROLLER_ABI, this.provider)
    const addr: string = await (comptroller.denominationAsset() as Promise<string>)
    _denomAssetCache.set(key, addr)
    return addr
  }

  /** Resolve token symbol + decimals (cached permanently — immutable on-chain). */
  private async getTokenMeta(address: string): Promise<{ symbol: string; decimals: number }> {
    const key = address.toLowerCase()
    if (_tokenMetaCache.has(key)) return _tokenMetaCache.get(key)!
    const token = new ethers.Contract(address, ERC20_ABI, this.provider)
    const [symbol, decimals] = await Promise.all([
      token.symbol() as Promise<string>,
      token.decimals() as Promise<number>,
    ])
    const meta = { symbol, decimals: Number(decimals) }
    _tokenMetaCache.set(key, meta)
    return meta
  }

  /**
   * Estimate the block number corresponding to a unix timestamp.
   * Sepolia averages ~12s per block.
   */
  private async estimateBlockFromTimestamp(timestamp: number): Promise<number> {
    const currentBlock = await this.provider.getBlockNumber()
    const now = Math.floor(Date.now() / 1000)
    const secondsAgo = now - timestamp
    const blocksAgo = Math.ceil(secondsAgo / 12)
    // Add 20% buffer to avoid missing events near deployment
    const buffered = Math.ceil(blocksAgo * 1.2)
    const estimated = Math.max(0, currentBlock - buffered)
    return estimated
  }

  // ── Investor transactions (Deposit / Redeem) ───────────────────────────────

  /**
   * Fetch investor transactions using direct event queries (eth_getLogs).
   *
   * Uses aggressive caching:
   * - Token metadata (symbol, decimals, denomination asset) cached permanently
   * - Event results cached with lastBlock for incremental updates
   * - Fund inception timestamp used to estimate start block (avoids scanning
   *   millions of irrelevant blocks)
   * - Block timestamps cached permanently (immutable)
   *
   * First load: ~4-8 RPC calls (narrow range from inception block).
   * Subsequent loads: 0-4 RPC calls (only queries new blocks since last scan).
   */
  async getInvestorTransactions(
    comptrollerAddr: string,
    investorAddr?: string,
    inceptionTimestamp?: number,
  ): Promise<InvestorTransactionEvent[]> {
    // Resolve denomination asset metadata (cached — 0 RPC calls after first)
    const denomAddr = await this.getDenomAsset(comptrollerAddr)
    const { symbol: denomSymbol, decimals } = await this.getTokenMeta(denomAddr)

    // Estimate start block from fund inception (narrows scan range dramatically)
    let fromBlock = 0
    if (inceptionTimestamp && inceptionTimestamp > 0) {
      fromBlock = await this.estimateBlockFromTimestamp(inceptionTimestamp)
    }

    // Query events with incremental caching
    const investorFilter = investorAddr ?? null
    // Run event queries in parallel — the chunked fallback uses a public RPC
    // (not Alchemy) so there's no strict CU rate limit to worry about.
    const [depositLogs, redeemLogs, entryFeeLogs, exitFeeLogs] = await Promise.all([
      this.queryEventsCached(comptrollerAddr, 'Deposit', investorFilter, fromBlock),
      this.queryEventsCached(comptrollerAddr, 'Redeem', investorFilter, fromBlock),
      this.queryEventsCached(comptrollerAddr, 'EntryFeeCollected', investorFilter, fromBlock),
      this.queryEventsCached(comptrollerAddr, 'ExitFeeCollected', investorFilter, fromBlock),
    ])

    if (depositLogs.length === 0 && redeemLogs.length === 0) return []

    // Resolve block timestamps (cached permanently)
    const blockNumbers = new Set<number>()
    for (const l of [...depositLogs, ...redeemLogs]) blockNumbers.add(l.blockNumber)
    const blockTimestamps = await this.resolveBlockTimestamps(blockNumbers)

    // Index fee events by tx hash
    const iface = new ethers.Interface(COMPTROLLER_ABI)
    const entryFeeByTx = new Map<string, bigint>()
    const exitFeeByTx = new Map<string, bigint>()
    for (const log of entryFeeLogs) {
      try {
        const parsed = iface.parseLog(log)
        if (parsed) {
          const existing = entryFeeByTx.get(log.transactionHash) ?? 0n
          entryFeeByTx.set(log.transactionHash, existing + (parsed.args[2] as bigint))
        }
      } catch { /* skip */ }
    }
    for (const log of exitFeeLogs) {
      try {
        const parsed = iface.parseLog(log)
        if (parsed) {
          const existing = exitFeeByTx.get(log.transactionHash) ?? 0n
          exitFeeByTx.set(log.transactionHash, existing + (parsed.args[2] as bigint))
        }
      } catch { /* skip */ }
    }

    // Build results from event logs
    const results: InvestorTransactionEvent[] = []

    for (const log of depositLogs) {
      try {
        const parsed = iface.parseLog(log)
        if (!parsed) continue
        const investor = parsed.args[0] as string
        const fee = entryFeeByTx.get(log.transactionHash) ?? 0n
        results.push({
          type: 'deposit',
          investor,
          asset: parsed.args[1] as string,
          assetSymbol: denomSymbol,
          assetDecimals: decimals,
          amount: ethers.formatUnits(parsed.args[2] as bigint, decimals),
          shares: ethers.formatUnits(parsed.args[3] as bigint, 18),
          fee: ethers.formatUnits(fee, decimals),
          blockNumber: log.blockNumber,
          transactionHash: log.transactionHash,
          timestamp: blockTimestamps.get(log.blockNumber) ?? 0,
        })
      } catch { /* skip */ }
    }

    for (const log of redeemLogs) {
      try {
        const parsed = iface.parseLog(log)
        if (!parsed) continue
        const investor = parsed.args[0] as string
        const fee = exitFeeByTx.get(log.transactionHash) ?? 0n
        results.push({
          type: 'withdrawal',
          investor,
          asset: denomAddr,
          assetSymbol: denomSymbol,
          assetDecimals: decimals,
          amount: ethers.formatUnits(parsed.args[2] as bigint, decimals),
          shares: ethers.formatUnits(parsed.args[1] as bigint, 18),
          fee: ethers.formatUnits(fee, decimals),
          blockNumber: log.blockNumber,
          transactionHash: log.transactionHash,
          timestamp: blockTimestamps.get(log.blockNumber) ?? 0,
        })
      } catch { /* skip */ }
    }

    return results.sort((a, b) => b.timestamp - a.timestamp)
  }

  // ── Event query helpers ─────────────────────────────────────────────────────

  /**
   * Query events with incremental caching.
   *
   * On first call: scans from `fromBlock` to latest. On subsequent calls:
   * only scans blocks after the last cached block — blockchain events are
   * immutable so previous results never change.
   *
   * IMPORTANT: Only caches when the scan succeeds. A failed scan (RPC errors)
   * must NOT poison the cache with empty results.
   */
  private async queryEventsCached(
    comptrollerAddr: string,
    eventName: string,
    investorFilter: string | null,
    fromBlock: number,
  ): Promise<ethers.EventLog[]> {
    const cacheKey = `${comptrollerAddr.toLowerCase()}:${eventName}:${investorFilter ?? 'all'}`
    const cached = _eventCache.get(cacheKey)

    const comptroller = new ethers.Contract(comptrollerAddr, COMPTROLLER_ABI, this.provider)
    const filter = (comptroller.filters as any)[eventName](investorFilter)

    // If we have cached results, only query new blocks
    const scanFrom = cached ? cached.lastBlock + 1 : fromBlock
    const currentBlock = await this.provider.getBlockNumber()

    // Nothing new to scan — return cache
    if (cached && scanFrom > currentBlock) {
      return cached.events
    }

    // queryEventChunked returns { logs, success }
    const result = await this.queryEventChunked(comptroller, filter, scanFrom, currentBlock)

    if (!result.success) {
      // Scan failed — return whatever we have cached (or empty), but do NOT
      // update the cache. Next call will retry the same range.
      console.warn(`[queryEventsCached] ${eventName} scan failed for ${comptrollerAddr.slice(0, 10)}, returning ${cached?.events.length ?? 0} cached events`)
      return cached?.events ?? []
    }

    const allEvents = cached ? [...cached.events, ...result.logs] : result.logs

    // Only cache on successful scan
    _eventCache.set(cacheKey, { events: allEvents, lastBlock: currentBlock })

    return allEvents
  }

  /**
   * Query events via eth_getLogs.
   *
   * Alchemy free tier limits eth_getLogs to 10 blocks per call, making large
   * historical scans impractical (64k blocks = 6500+ RPC calls). Strategy:
   *
   * 1. Try full range on the primary provider (works on paid tiers / local nodes)
   * 2. Fall back to a public Sepolia RPC which allows much larger block ranges
   * 3. Last resort: chunk into 2k blocks on the public RPC
   *
   * Returns { logs, success } so callers can distinguish "found 0 events"
   * from "query failed".
   */
  private async queryEventChunked(
    contract: ethers.Contract,
    filter: ethers.ContractEventName,
    fromBlock: number,
    toBlock: number,
  ): Promise<{ logs: ethers.EventLog[]; success: boolean }> {
    if (toBlock - fromBlock < 0) return { logs: [], success: true }

    // 1. Try full range on primary provider
    try {
      const logs = await contract.queryFilter(filter, fromBlock, toBlock)
      return { logs: logs.filter((l): l is ethers.EventLog => 'args' in l), success: true }
    } catch (err: any) {
      console.warn(`[queryEventChunked] Primary RPC rejected full range ${fromBlock}-${toBlock}: ${err?.message?.slice(0, 80)}`)
    }

    // 2. Fall back to public Sepolia RPC (no restrictive block range limits)
    const publicRpc = getPublicSepoliaProvider()
    const pubContract = new ethers.Contract(
      await contract.getAddress(),
      COMPTROLLER_ABI,
      publicRpc,
    )

    try {
      const logs = await pubContract.queryFilter(filter, fromBlock, toBlock)
      return { logs: logs.filter((l): l is ethers.EventLog => 'args' in l), success: true }
    } catch (err: any) {
      console.warn(`[queryEventChunked] Public RPC full range failed: ${err?.message?.slice(0, 80)}`)
    }

    // 3. Last resort: 10k-block chunks on the public RPC
    const CHUNK = 10_000
    const allLogs: ethers.EventLog[] = []
    let anyChunkSucceeded = false
    let consecutiveFailures = 0

    for (let s = fromBlock; s <= toBlock; s += CHUNK) {
      const e = Math.min(s + CHUNK - 1, toBlock)
      try {
        const logs = await pubContract.queryFilter(filter, s, e)
        allLogs.push(...logs.filter((l): l is ethers.EventLog => 'args' in l))
        anyChunkSucceeded = true
        consecutiveFailures = 0
      } catch {
        consecutiveFailures++
        console.warn(`[queryEventChunked] Failed chunk ${s}-${e} on public RPC`)
        if (consecutiveFailures >= 5) {
          console.warn(`[queryEventChunked] 5 consecutive failures, aborting`)
          break
        }
        // Brief pause before retry
        await new Promise(resolve => setTimeout(resolve, 500))
      }
    }

    return { logs: allLogs, success: anyChunkSucceeded }
  }

  /**
   * Resolve block timestamps in parallel (cached permanently — immutable).
   */
  private async resolveBlockTimestamps(blockNumbers: Set<number>): Promise<Map<number, number>> {
    const map = new Map<number, number>()
    if (blockNumbers.size === 0) return map

    // Return cached timestamps, only fetch uncached ones
    const uncached: number[] = []
    for (const bn of blockNumbers) {
      if (_blockTimestampCache.has(bn)) {
        map.set(bn, _blockTimestampCache.get(bn)!)
      } else {
        uncached.push(bn)
      }
    }

    if (uncached.length > 0) {
      const results = await Promise.allSettled(
        uncached.map(async bn => {
          const block = await this.provider.getBlock(bn)
          return { bn, timestamp: block?.timestamp ?? 0 }
        }),
      )
      for (const r of results) {
        if (r.status === 'fulfilled') {
          map.set(r.value.bn, r.value.timestamp)
          _blockTimestampCache.set(r.value.bn, r.value.timestamp)
        }
      }
    }

    return map
  }

  // ── Trade history ───────────────────────────────────────────────────────────

  /**
   * Query Trade events emitted by the Comptroller.
   * Uses incremental caching — same pattern as investor transactions.
   */
  async getTradeHistory(
    comptrollerAddr: string,
    inceptionTimestamp?: number,
  ): Promise<TradeEvent[]> {
    let fromBlock = 0
    if (inceptionTimestamp && inceptionTimestamp > 0) {
      fromBlock = await this.estimateBlockFromTimestamp(inceptionTimestamp)
    }

    const tradeLogs = await this.queryEventsCached(comptrollerAddr, 'Trade', null, fromBlock)

    if (tradeLogs.length === 0) return []

    const iface = new ethers.Interface(COMPTROLLER_ABI)
    const trades: TradeEvent[] = []

    for (const log of tradeLogs) {
      try {
        const parsed = iface.parseLog(log)
        if (!parsed || parsed.name !== 'Trade') continue

        // Use module-level token metadata cache
        const [tokenInMeta, tokenOutMeta] = await Promise.all([
          this.getTokenMeta(parsed.args[1] as string),
          this.getTokenMeta(parsed.args[2] as string),
        ])

        trades.push({
          adapter: parsed.args[0] as string,
          tokenIn: parsed.args[1] as string,
          tokenOut: parsed.args[2] as string,
          tokenInSymbol: tokenInMeta.symbol,
          tokenOutSymbol: tokenOutMeta.symbol,
          tokenInDecimals: tokenInMeta.decimals,
          tokenOutDecimals: tokenOutMeta.decimals,
          amountIn: ethers.formatUnits(parsed.args[3] as bigint, tokenInMeta.decimals),
          amountOut: ethers.formatUnits(parsed.args[4] as bigint, tokenOutMeta.decimals),
          timestamp: Number(parsed.args[5]),
          blockNumber: log.blockNumber,
          transactionHash: log.transactionHash,
        })
      } catch { /* not our event */ }
    }

    return trades.reverse()
  }
}
