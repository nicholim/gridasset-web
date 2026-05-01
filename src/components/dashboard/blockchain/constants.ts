import { ethers } from 'ethers'
import appConfig from '@/config/appConfig.json'

// ─── Types ────────────────────────────────────────────────────────────────────

export type ArtifactEntry = { abi: any; bytecode: any }

export type TokenInfo = {
  address: string
  symbol: string
  decimals: number
}

export type FactorySummary = {
  owner: string
  registry: string
  whitelistEnabled: boolean
  deployedFundCount: number
  deployedVaults: string[]
}

export type RegistryFundInfo = {
  manager: string; vault: string; comptroller: string; denominationAsset: string
  fundName: string; shareSymbol: string; inceptionTimestamp: bigint | number | string; isActive: boolean
}

export type AnvilAccount = {
  label: string
  pk: string
  address: string
  description?: string
}

// ─── Anvil Accounts (from appConfig.json) ────────────────────────────────────

export const ANVIL_ACCOUNTS: AnvilAccount[] = (appConfig as any).anvilAccounts ?? []

// ─── ABIs ─────────────────────────────────────────────────────────────────────

export const DEFAULT_FACTORY_ABI = [
  'function createFund(address _denominationAsset,string _fundName,string _shareSymbol,uint16 _managementFeeBps,uint16 _performanceFeeBps,uint16 _entryFeeBps,uint16 _exitFeeBps) returns (address,address)',
  'function owner() view returns (address)',
  'function registry() view returns (address)',
  'function allowDenominationAsset(address _asset)',
  'function disallowDenominationAsset(address _asset)',
  'function allowedDenominationAssets(address) view returns (bool)',
  'function setDenominationWhitelistEnabled(bool _enabled)',
  'function denominationWhitelistEnabled() view returns (bool)',
  'function getDeployedFundCount() view returns (uint256)',
  'function deployedVaults(uint256) view returns (address)',
  'event FundCreated(address indexed manager,address indexed vault,address indexed comptroller,address denominationAsset,string fundName,string shareSymbol,uint256 timestamp)',
  'error ZeroAddress()',
  'error DenominationAssetNotAllowed()',
  'error EmptyName()',
  'error EmptySymbol()',
  'error EmptyAllocation()',
  'error AllocationLengthMismatch()',
  'error AllocationMustSumTo10000()',
]

export const DEFAULT_REGISTRY_ABI = [
  'function authoriseDeployer(address _deployer)',
]

export const REGISTRY_FULL_ABI = [
  'function owner() view returns (address)',
  'function authorisedDeployers(address) view returns (bool)',
  'function authoriseDeployer(address _deployer)',
  'function revokeDeployer(address _deployer)',
  'function registerFund(address _vault,address _comptroller,address _manager,address _denomAsset,string _fundName,string _shareSymbol)',
  'function deactivateFund(address _vault)',
  'function reactivateFund(address _vault)',
  'function getFundCount() view returns (uint256)',
  'function getFundInfo(address _vault) view returns ((address manager,address vault,address comptroller,address denominationAsset,string fundName,string shareSymbol,uint256 inceptionTimestamp,bool isActive))',
  'function getFundsByManager(address _manager) view returns (address[])',
  'function getFundsPaginated(uint256 _offset,uint256 _limit) view returns (address[])',
  'function getActiveFunds() view returns (address[])',
  'error NotAuthorisedDeployer()',
  'error FundAlreadyRegistered()',
  'error FundNotFound()',
  'error ZeroAddress()',
  'error OnlyManagerOrOwner()',
  'error EmptyAllocation()',
  'error AllocationLengthMismatch()',
  'error AllocationMustSumTo10000()',
]

export const REGISTRY_READ_ABI = [
  'function getActiveFunds() view returns (address[])',
  'function getFundInfo(address _vault) view returns ((address manager,address vault,address comptroller,address denominationAsset,string fundName,string shareSymbol,uint256 inceptionTimestamp,bool isActive))',
]

export const VAULT_READ_ABI = [
  'function sharePrice() view returns (uint256)',
  'function totalGav() view returns (uint256)',
]

export const COMPTROLLER_READ_ABI = [
  'function getFees() view returns (uint16 management, uint16 performance, uint16 entry, uint16 exit)',
  'function previewDeposit(uint256 amount) view returns (uint256)',
  'function previewRedeem(uint256 shares) view returns (uint256 amount)',
  'function getSharePrice() view returns (uint256)',
  'function getTotalAssets() view returns (uint256)',
  'function getShareBalance(address investor) view returns (uint256)',
  'function getInvestorValue(address investor) view returns (uint256)',
  'error ZeroAmount()',
  'error InsufficientShares()',
  'error TransferFailed()',
  'error PriceFeedRegistryNotSet()',
]

export const ERC20_READ_ABI = [
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
]

export const ASSET_CLASSES = ['Cryptocurrency', 'Stablecoin', 'ETF', 'Stock', 'Tokenized Asset']

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function shortAddress(value: string | null | undefined) {
  if (!value) return '—'
  return `${value.slice(0, 6)}...${value.slice(-4)}`
}

const CONTRACT_ERROR_MESSAGES: Record<string, string> = {
  ZeroAddress: 'A required address is missing or zero',
  ZeroAmount: 'Amount must be greater than zero',
  FundAlreadyRegistered: 'This fund is already registered',
  FundNotFound: 'Fund not found in registry',
  NotAuthorisedDeployer: 'This address is not an authorised deployer',
  OnlyManagerOrOwner: 'Only the fund manager or owner can perform this action',
  DenominationAssetNotAllowed: 'This asset is not on the allowed denomination list',
  EmptyName: 'Fund name cannot be empty',
  EmptySymbol: 'Share symbol cannot be empty',
  EmptyAllocation: 'Allocation list cannot be empty',
  AllocationLengthMismatch: 'Asset list and allocation list must have the same length',
  AllocationMustSumTo10000: 'Allocations must add up to 100% (10000 bps)',
  InsufficientShares: 'Insufficient share balance to redeem',
  TransferFailed: 'Token transfer failed',
  PriceFeedRegistryNotSet: 'Price feed registry is not configured',
  OnlyComptroller: 'Only the comptroller can call this function',
  ETHTransferFailed: 'ETH transfer failed',
}

export function normaliseError(error: unknown): string {
  if (typeof error === 'string') return error
  if (error && typeof error === 'object') {
    const e = error as { revert?: { name?: string }; shortMessage?: string; reason?: string; message?: string }
    const errorName = e.revert?.name
    if (errorName && CONTRACT_ERROR_MESSAGES[errorName]) {
      return CONTRACT_ERROR_MESSAGES[errorName]
    }
    return e.shortMessage || e.reason || e.message || 'Unknown error'
  }
  return 'Unknown error'
}

export function parseUint16(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 65535)
    throw new Error(`${label} must be between 0 and 65535 bps`)
  return Math.trunc(value)
}

export function emptyRegistryFundInfo(): RegistryFundInfo {
  return { manager: '', vault: '', comptroller: '', denominationAsset: '', fundName: '', shareSymbol: '', inceptionTimestamp: 0, isActive: false }
}

export function formatRegistryTimestamp(timestamp: bigint | number | string) {
  const value = typeof timestamp === 'bigint' ? Number(timestamp) : Number(timestamp)
  if (!Number.isFinite(value) || value <= 0) return '—'
  return new Date(value * 1000).toLocaleString()
}
