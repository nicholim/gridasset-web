/**
 * ProductRegistryService
 *
 * Reads the static product registry config from unified appConfig.json
 * and exposes helpers for product discovery, manager-scoped lookups, and
 * contract address allowlist enforcement.
 *
 * Now supports persisting runtime-created products back to appConfig.json.
 *
 * Requirements: 3.1, 6.2, 8.2, 8.3
 */

import appConfig from '../config/appConfig.json'
import { loadProductsFromS3, saveProductsToS3 } from '@/lib/productsConfig'

export interface FeeStructure {
  managementFeeBps: number  // e.g. 150 = 1.5%
  performanceFeeBps: number // e.g. 2000 = 20%
  entryFeeBps: number       // e.g. 50 = 0.5%
  exitFeeBps: number        // e.g. 50 = 0.5%
}

export interface AllocationSlice {
  symbol: string       // e.g. "BTC"
  targetPct: number    // 0–100, must sum to 100 across all slices
  assetClass: string   // e.g. "Cryptocurrency", "ETF", "Stablecoin"
  priceSource: 'binance' | 'finnhub' | 'dzengi'
}

/** Per-metric threshold override: warningLevel and criticalLevel */
export interface ThresholdLevels {
  warningLevel: number
  criticalLevel: number
}

/** Map of metric name → threshold levels */
export type RiskThresholdOverrides = Record<string, ThresholdLevels>

export interface ProductRegistryEntry {
  fundManagerAddress: string
  vaultAddress: string
  comptrollerAddress: string
  name: string
  description: string
  minimumInvestment: string  // human-readable, e.g. "100"
  denominationSymbol?: string  // e.g. "USDC", "USDT", "ETH"
  denominationDecimals?: number  // e.g. 6 for USDC, 18 for ETH
  fees: FeeStructure
  targetAllocation: AllocationSlice[]
  active: boolean
  /** Fund-manager-set risk threshold overrides (must be stricter than admin floor) */
  riskThresholdOverrides?: RiskThresholdOverrides
}

/**
 * Normalise an Ethereum address to lowercase for case-insensitive comparison.
 */
function normalise(address: string): string {
  return address.toLowerCase()
}

/** In-memory allocation overrides set by fund managers at runtime. */
const allocationOverrides: Map<string, AllocationSlice[]> = new Map()

/** In-memory product store for runtime additions/modifications */
let runtimeProducts: ProductRegistryEntry[] = []
let runtimeProductsInitialized = false

/** Monotonically incrementing counter to ensure generated addresses are unique within a process. */
let _addrSeq = 0

/** Promise that resolves once the S3 bootstrap load is complete (or skipped). */
let _s3InitPromise: Promise<void> | null = null

/**
 * Kick off a one-time background load from S3 to override the bundled config.
 * Called at module load; subsequent calls return the same promise.
 */
function ensureS3Init(): Promise<void> {
  if (_s3InitPromise) return _s3InitPromise
  _s3InitPromise = (async () => {
    try {
      const loaded = await loadProductsFromS3()
      if (loaded !== null) {
        runtimeProducts = loaded
      }
    } catch (err) {
      console.warn('[ProductRegistry] S3 init failed, using bundled config:', err)
    }
  })()
  return _s3InitPromise
}

/** Fire-and-forget S3 write — in-memory state is always updated synchronously. */
function persistProducts(): void {
  saveProductsToS3(runtimeProducts).catch(err =>
    console.error('[ProductRegistry] S3 persist failed:', err)
  )
}

// Kick off S3 bootstrap load at module initialisation time so it completes
// before the first user request arrives (Next.js takes a few seconds to start).
ensureS3Init()

export class ProductRegistryService {
  private readonly entries: ProductRegistryEntry[]

  /** Set of all known vault + comptroller addresses (lowercase) for O(1) allowlist checks. */
  private readonly allowlist: Set<string>

  constructor() {
    // Cast the JSON import to the expected shape (from unified appConfig.json)
    this.entries = (appConfig.products as ProductRegistryEntry[]) ?? []

    // Initialize runtime products from config on first load
    if (!runtimeProductsInitialized) {
      runtimeProducts = [...this.entries]
      runtimeProductsInitialized = true
    }

    this.allowlist = new Set<string>()
    for (const entry of this.getAllProducts()) {
      this.allowlist.add(normalise(entry.vaultAddress))
      this.allowlist.add(normalise(entry.comptrollerAddress))
    }
  }

  /**
   * Awaits the one-time S3 bootstrap load. API routes that serve product lists
   * should call this before reading to guarantee they see S3-persisted state.
   */
  async ensureInitialized(): Promise<void> {
    await ensureS3Init()
    // Refresh allowlist after S3 data has landed
    this.refreshAllowlist()
  }

  /**
   * Returns all products (config + runtime additions).
   */
  private getAllProducts(): ProductRegistryEntry[] {
    return runtimeProducts
  }

  /**
   * Refresh allowlist after adding new products
   */
  private refreshAllowlist(): void {
    this.allowlist.clear()
    for (const entry of this.getAllProducts()) {
      this.allowlist.add(normalise(entry.vaultAddress))
      this.allowlist.add(normalise(entry.comptrollerAddress))
    }
  }

  /**
   * Returns all registry entries regardless of active status.
   * Callers are responsible for filtering by `active` if needed.
   *
   * Requirement 3.1
   */
  getProducts(): ProductRegistryEntry[] {
    return [...this.getAllProducts()]
  }

  /**
   * Returns all registry entries whose fundManagerAddress matches the
   * provided address (case-insensitive).
   *
   * Requirement 6.2
   */
  getProductsByManager(managerAddress: string): ProductRegistryEntry[] {
    const normalised = normalise(managerAddress)
    return this.getAllProducts().filter(
      (e) => normalise(e.fundManagerAddress) === normalised
    )
  }

  /**
   * Returns a single product by vault address.
   */
  getProductByVault(vaultAddress: string): ProductRegistryEntry | undefined {
    return this.getAllProducts().find(
      (e) => normalise(e.vaultAddress) === normalise(vaultAddress)
    )
  }

  /**
   * Returns true if the given vault or comptroller address is present in the
   * registry (i.e. is a known, platform-approved contract address).
   *
   * Requirements 8.2, 8.3
   */
  isAllowlisted(address: string): boolean {
    return this.allowlist.has(normalise(address))
  }

  /**
   * Returns the current target allocation for a vault.
   * Returns the in-memory override if one has been set, otherwise the
   * value from appConfig.json.
   */
  getAllocation(vaultAddress: string): AllocationSlice[] {
    const key = normalise(vaultAddress)
    if (allocationOverrides.has(key)) {
      return allocationOverrides.get(key)!
    }
    const entry = this.getAllProducts().find(e => normalise(e.vaultAddress) === key)
    return entry?.targetAllocation ?? []
  }

  /**
   * Persists a new target allocation for a vault in memory.
   * Validates that percentages sum to 100 and each is in [0, 100].
   *
   * @throws if validation fails
   */
  updateAllocation(vaultAddress: string, allocation: AllocationSlice[]): void {
    if (!this.isAllowlisted(vaultAddress)) {
      throw new Error('Vault not found in registry')
    }
    if (allocation.length === 0) {
      throw new Error('Allocation must have at least one asset')
    }
    for (const slice of allocation) {
      if (slice.targetPct < 0 || slice.targetPct > 100) {
        throw new Error(`Invalid targetPct for ${slice.symbol}: must be 0–100`)
      }
    }
    const total = allocation.reduce((sum, s) => sum + s.targetPct, 0)
    if (Math.abs(total - 100) > 0.01) {
      throw new Error(`Allocation percentages must sum to 100 (got ${total.toFixed(2)})`)
    }
    allocationOverrides.set(normalise(vaultAddress), allocation)
  }

  /**
   * Creates a new product in the runtime store.
   * Generates placeholder vault/comptroller addresses for MVP.
   * 
   * @throws if validation fails or product already exists
   */
  createProduct(product: Omit<ProductRegistryEntry, 'vaultAddress' | 'comptrollerAddress'> & { 
    vaultAddress?: string
    comptrollerAddress?: string 
  }): ProductRegistryEntry {
    // Validate required fields
    if (!product.name?.trim()) {
      throw new Error('Product name is required')
    }
    if (!product.fundManagerAddress) {
      throw new Error('Fund manager address is required')
    }
    if (!product.fees) {
      throw new Error('Fee structure is required')
    }

    // Generate placeholder addresses if not provided (used by tests and seed data).
    // Date.now() + _addrSeq ensures uniqueness even when called multiple times
    // within the same millisecond (e.g. in rapid test suites).
    const base = Date.now() + _addrSeq
    _addrSeq += 2
    const vaultAddress = product.vaultAddress || `0x${base.toString(16).padStart(40, '0')}`
    const comptrollerAddress = product.comptrollerAddress || `0x${(base + 1).toString(16).padStart(40, '0')}`

    // Check for duplicate vault address
    if (this.getAllProducts().some(p => normalise(p.vaultAddress) === normalise(vaultAddress))) {
      throw new Error('Product with this vault address already exists')
    }

    // Validate allocation if provided
    if (product.targetAllocation && product.targetAllocation.length > 0) {
      const total = product.targetAllocation.reduce((sum, s) => sum + s.targetPct, 0)
      if (Math.abs(total - 100) > 0.01) {
        throw new Error(`Allocation percentages must sum to 100 (got ${total.toFixed(2)})`)
      }
    }

    const newProduct: ProductRegistryEntry = {
      vaultAddress,
      comptrollerAddress,
      fundManagerAddress: product.fundManagerAddress,
      name: product.name.trim(),
      description: product.description?.trim() || '',
      minimumInvestment: product.minimumInvestment || '100',
      denominationSymbol: product.denominationSymbol || 'USDC',
      denominationDecimals: product.denominationDecimals ?? 6,
      fees: {
        managementFeeBps: product.fees.managementFeeBps ?? 150,
        performanceFeeBps: product.fees.performanceFeeBps ?? 2000,
        entryFeeBps: product.fees.entryFeeBps ?? 50,
        exitFeeBps: product.fees.exitFeeBps ?? 50,
      },
      targetAllocation: product.targetAllocation || [],
      active: product.active ?? true,
    }

    runtimeProducts.push(newProduct)
    this.refreshAllowlist()
    
    // Persist to appConfig.json
    persistProducts()

    return newProduct
  }

  /**
   * Insert or merge a deployed on-chain product into the runtime registry and
   * persist (used after factory deploy or when syncing from chain).
   */
  upsertDeployedProduct(entry: ProductRegistryEntry): ProductRegistryEntry {
    const norm = normalise(entry.vaultAddress)
    const index = runtimeProducts.findIndex((p) => normalise(p.vaultAddress) === norm)
    if (index === -1) {
      runtimeProducts.push(entry)
    } else {
      const existing = runtimeProducts[index]
      runtimeProducts[index] = {
        ...existing,
        ...entry,
        vaultAddress: existing.vaultAddress,
        comptrollerAddress: existing.comptrollerAddress,
      }
    }
    this.refreshAllowlist()
    persistProducts()
    const updated = this.getProductByVault(entry.vaultAddress)
    if (!updated) throw new Error('Failed to upsert product')
    return updated
  }

  /**
   * Updates an existing product's details.
   * 
   * @throws if product not found or validation fails
   */
  updateProduct(vaultAddress: string, updates: Partial<Omit<ProductRegistryEntry, 'vaultAddress' | 'comptrollerAddress'>>): ProductRegistryEntry {
    const index = runtimeProducts.findIndex(p => normalise(p.vaultAddress) === normalise(vaultAddress))
    if (index === -1) {
      throw new Error('Product not found')
    }

    const existing = runtimeProducts[index]

    // Validate allocation if being updated
    if (updates.targetAllocation && updates.targetAllocation.length > 0) {
      const total = updates.targetAllocation.reduce((sum, s) => sum + s.targetPct, 0)
      if (Math.abs(total - 100) > 0.01) {
        throw new Error(`Allocation percentages must sum to 100 (got ${total.toFixed(2)})`)
      }
    }

    const updated: ProductRegistryEntry = {
      ...existing,
      ...updates,
      // Preserve immutable fields
      vaultAddress: existing.vaultAddress,
      comptrollerAddress: existing.comptrollerAddress,
    }

    runtimeProducts[index] = updated
    
    // Persist to appConfig.json
    persistProducts()
    
    return updated
  }

  /**
   * Soft deletes a product by setting active to false.
   * 
   * @throws if product not found
   */
  deleteProduct(vaultAddress: string): void {
    const index = runtimeProducts.findIndex(p => normalise(p.vaultAddress) === normalise(vaultAddress))
    if (index === -1) {
      throw new Error('Product not found')
    }

    // Soft delete - set active to false
    runtimeProducts[index] = {
      ...runtimeProducts[index],
      active: false,
    }
    
    // Persist to appConfig.json
    persistProducts()
  }

  /**
   * Permanently removes a product from the runtime store.
   * Use with caution - prefer deleteProduct() for soft delete.
   * 
   * @throws if product not found
   */
  hardDeleteProduct(vaultAddress: string): void {
    const index = runtimeProducts.findIndex(p => normalise(p.vaultAddress) === normalise(vaultAddress))
    if (index === -1) {
      throw new Error('Product not found')
    }

    runtimeProducts.splice(index, 1)
    this.refreshAllowlist()
    
    // Persist to appConfig.json
    persistProducts()
  }

  /**
   * Reactivates a soft-deleted product.
   * 
   * @throws if product not found
   */
  reactivateProduct(vaultAddress: string): void {
    const index = runtimeProducts.findIndex(p => normalise(p.vaultAddress) === normalise(vaultAddress))
    if (index === -1) {
      throw new Error('Product not found')
    }

    runtimeProducts[index] = {
      ...runtimeProducts[index],
      active: true,
    }
    
    // Persist to appConfig.json
    persistProducts()
  }

  // ─── Risk Threshold Management ─────────────────────────────────────────────

  /**
   * Returns the admin-set global risk threshold floor from appConfig.json.
   */
  getGlobalRiskThresholds(): RiskThresholdOverrides {
    return (appConfig as any).riskThresholds?.thresholds ?? {}
  }

  /**
   * Updates the admin-set global risk threshold floor (in-memory only).
   * Thresholds reset on container restart; configure defaults in appConfig.json.
   */
  updateGlobalRiskThresholds(thresholds: RiskThresholdOverrides): void {
    if (typeof window !== 'undefined') {
      throw new Error('Cannot update global thresholds from client-side')
    }
    // In-memory update only — appConfig.json is read-only inside Docker
    ;(appConfig as any).riskThresholds = {
      ...((appConfig as any).riskThresholds ?? {}),
      thresholds,
    }
  }

  /**
   * Returns per-product risk threshold overrides (set by fund manager).
   */
  getProductRiskThresholds(vaultAddress: string): RiskThresholdOverrides | undefined {
    const product = runtimeProducts.find(p => normalise(p.vaultAddress) === normalise(vaultAddress))
    return product?.riskThresholdOverrides
  }

  /**
   * Updates per-product risk threshold overrides.
   * Validates that overrides are stricter than the admin floor.
   *
   * For "higherIsBad" metrics (drawdown, vol, VaR, HHI):
   *   override must be <= admin floor (triggers earlier)
   * For "lowerIsBad" metrics (Sharpe, Sortino):
   *   override must be >= admin floor (triggers earlier)
   */
  updateProductRiskThresholds(
    vaultAddress: string,
    overrides: RiskThresholdOverrides,
    metricMeta: Record<string, { higherIsBad: boolean }>,
  ): void {
    const index = runtimeProducts.findIndex(p => normalise(p.vaultAddress) === normalise(vaultAddress))
    if (index === -1) {
      throw new Error('Product not found')
    }

    const globalThresholds = this.getGlobalRiskThresholds()

    // Validate each override is stricter than admin floor
    for (const [metric, levels] of Object.entries(overrides)) {
      const adminLevels = globalThresholds[metric]
      if (!adminLevels) continue // no admin floor for this metric, allow any value

      const meta = metricMeta[metric]
      if (!meta) continue

      if (meta.higherIsBad) {
        // For higherIsBad: stricter = lower threshold (triggers sooner)
        if (levels.warningLevel > adminLevels.warningLevel) {
          throw new Error(
            `${metric} warning level (${levels.warningLevel}) cannot be looser than admin floor (${adminLevels.warningLevel})`
          )
        }
        if (levels.criticalLevel > adminLevels.criticalLevel) {
          throw new Error(
            `${metric} critical level (${levels.criticalLevel}) cannot be looser than admin floor (${adminLevels.criticalLevel})`
          )
        }
      } else {
        // For lowerIsBad: stricter = higher threshold (triggers sooner)
        if (levels.warningLevel < adminLevels.warningLevel) {
          throw new Error(
            `${metric} warning level (${levels.warningLevel}) cannot be looser than admin floor (${adminLevels.warningLevel})`
          )
        }
        if (levels.criticalLevel < adminLevels.criticalLevel) {
          throw new Error(
            `${metric} critical level (${levels.criticalLevel}) cannot be looser than admin floor (${adminLevels.criticalLevel})`
          )
        }
      }
    }

    runtimeProducts[index] = {
      ...runtimeProducts[index],
      riskThresholdOverrides: overrides,
    }

    persistProducts()
  }
}

// Singleton instance for use across the application
export const productRegistryService = new ProductRegistryService()

export default productRegistryService
