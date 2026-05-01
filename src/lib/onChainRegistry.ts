/**
 * onChainRegistry
 *
 * Shared helper that reads fund metadata directly from the on-chain
 * FundRegistry contract. Used by API routes so the source of truth is
 * always the chain, not appConfig.json.
 */

import { ethers } from 'ethers'
import { getSharedProvider, retryRpcCall } from './rpcProvider'

const REGISTRY_ABI = [
  'function getActiveFunds() view returns (address[])',
  'function getFundInfo(address _vault) view returns ((address manager, address vault, address comptroller, address denominationAsset, string fundName, string shareSymbol, uint256 inceptionTimestamp, bool isActive, string[] trackedAssetSymbols, uint16[] allocationsBps))',
  'function getFundsByManager(address _manager) view returns (address[])',
  'function fundList(uint256) view returns (address)',
  'function getFundCount() view returns (uint256)',
]

export interface OnChainFundInfo {
  vaultAddress: string
  comptrollerAddress: string
  fundManagerAddress: string
  denominationAsset: string
  name: string
  shareSymbol: string
  inceptionTimestamp: number
  isActive: boolean
  trackedAssetSymbols: string[]
  allocationsBps: number[]
}

function getRegistryAddress(): string {
  return (process.env.NEXT_PUBLIC_REGISTRY_ADDRESS ?? '').trim()
}

function getRpcUrl(): string {
  return process.env.PRODUCT_CHAIN_RPC_URL ?? ''
}

// ─── Active funds cache ─────────────────────────────────────────────────────
// Re-fetched at most once every 30 seconds to avoid hammering the RPC.

let _activeFundsCache: OnChainFundInfo[] | null = null
let _activeFundsCacheTime = 0
let _activeFundsCacheAddr: string | null = null
const CACHE_TTL_MS = 30_000

/**
 * Fetch all active funds from the on-chain registry.
 * Results are cached for 30 seconds per registry address.
 */
export async function getActiveFunds(): Promise<OnChainFundInfo[]> {
  const registryAddr = getRegistryAddress()
  if (!registryAddr) throw new Error('NEXT_PUBLIC_REGISTRY_ADDRESS is not configured')

  const now = Date.now()
  if (
    _activeFundsCache &&
    now - _activeFundsCacheTime < CACHE_TTL_MS &&
    _activeFundsCacheAddr === registryAddr
  ) {
    return _activeFundsCache
  }

  const provider = getSharedProvider(getRpcUrl())
  const registry = new ethers.Contract(registryAddr, REGISTRY_ABI, provider)

  const vaults: string[] = await retryRpcCall(
    () => registry.getActiveFunds(),
    { label: 'FundRegistry.getActiveFunds' },
  )

  const results = await Promise.allSettled(
    vaults.map((vault) =>
      retryRpcCall(() => getFundInfo(vault, registry), { label: `getFundInfo(${vault.slice(0, 10)})` }),
    ),
  )

  const funds = results
    .filter((r): r is PromiseFulfilledResult<OnChainFundInfo> => r.status === 'fulfilled')
    .map((r) => r.value)

  _activeFundsCache = funds
  _activeFundsCacheTime = now
  _activeFundsCacheAddr = registryAddr

  return funds
}

/**
 * Fetch all funds (active + inactive) from the on-chain registry.
 */
export async function getAllFunds(): Promise<OnChainFundInfo[]> {
  const registryAddr = getRegistryAddress()
  if (!registryAddr) throw new Error('NEXT_PUBLIC_REGISTRY_ADDRESS is not configured')

  const provider = getSharedProvider(getRpcUrl())
  const registry = new ethers.Contract(registryAddr, REGISTRY_ABI, provider)

  const count: bigint = await registry.getFundCount()
  const vaults: string[] = []
  for (let i = 0; i < Number(count); i++) {
    vaults.push(await registry.fundList(i))
  }

  const results = await Promise.allSettled(
    vaults.map((vault) => getFundInfo(vault, registry)),
  )

  return results
    .filter((r): r is PromiseFulfilledResult<OnChainFundInfo> => r.status === 'fulfilled')
    .map((r) => r.value)
}

/**
 * Fetch a single fund's info by vault address.
 */
export async function getFundByVault(vaultAddress: string): Promise<OnChainFundInfo | null> {
  const registryAddr = getRegistryAddress()
  if (!registryAddr) return null

  const provider = getSharedProvider(getRpcUrl())
  const registry = new ethers.Contract(registryAddr, REGISTRY_ABI, provider)

  try {
    return await getFundInfo(vaultAddress, registry)
  } catch {
    return null
  }
}

/**
 * Fetch funds managed by a specific address.
 */
export async function getFundsByManager(managerAddress: string): Promise<OnChainFundInfo[]> {
  const registryAddr = getRegistryAddress()
  if (!registryAddr) throw new Error('NEXT_PUBLIC_REGISTRY_ADDRESS is not configured')

  const provider = getSharedProvider(getRpcUrl())
  const registry = new ethers.Contract(registryAddr, REGISTRY_ABI, provider)

  const vaults: string[] = await registry.getFundsByManager(managerAddress)

  const results = await Promise.allSettled(
    vaults.map((vault) => getFundInfo(vault, registry)),
  )

  return results
    .filter((r): r is PromiseFulfilledResult<OnChainFundInfo> => r.status === 'fulfilled')
    .map((r) => r.value)
}

// ─── Internal ─────────────────────────────────────────────────────────────────

async function getFundInfo(
  vaultAddress: string,
  registry: ethers.Contract,
): Promise<OnChainFundInfo> {
  const fi = await registry.getFundInfo(vaultAddress)
  return {
    vaultAddress,
    comptrollerAddress: fi.comptroller as string,
    fundManagerAddress: fi.manager as string,
    denominationAsset: fi.denominationAsset as string,
    name: fi.fundName as string,
    shareSymbol: fi.shareSymbol as string,
    inceptionTimestamp: Number(fi.inceptionTimestamp),
    isActive: fi.isActive as boolean,
    trackedAssetSymbols: [...(fi.trackedAssetSymbols as string[])],
    allocationsBps: [...(fi.allocationsBps as bigint[])].map(Number),
  }
}
