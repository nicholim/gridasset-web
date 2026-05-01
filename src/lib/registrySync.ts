import { ethers } from 'ethers'
import { getSharedProvider } from './rpcProvider'
import { productRegistryService } from '@/services/productRegistry'
import type { AllocationSlice, FeeStructure, ProductRegistryEntry } from '@/services/productRegistry'

const REGISTRY_GET_FUND = [
  'function getFundInfo(address _vault) view returns ((address manager,address vault,address comptroller,address denominationAsset,string fundName,string shareSymbol,uint256 inceptionTimestamp,bool isActive,string[] trackedAssetSymbols,uint16[] allocationsBps))',
]

const COMPTROLLER_FEES_ABI = ['function getFees() view returns (uint16,uint16,uint16,uint16)']

const ERC20_META_ABI = [
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
]

function inferAssetClass(symbol: string): string {
  const u = symbol.toUpperCase()
  if (['USDC', 'USDT', 'DAI'].includes(u)) return 'Stablecoin'
  return 'Cryptocurrency'
}

function inferPriceSource(symbol: string): AllocationSlice['priceSource'] {
  const u = symbol.toUpperCase()
  if (['BTC', 'ETH', 'SOL', 'BNB', 'USDC', 'USDT', 'DAI'].includes(u)) return 'binance'
  if (['VOO', 'TSLA', 'AAPL', 'QQQ', 'SPY', 'IWM', 'VTI', 'NVDA', 'GOOGL', 'AMZN'].includes(u)) return 'dzengi'
  return 'finnhub'
}

/**
 * Upsert app registry metadata from the on-chain FundRegistry for a vault the
 * caller manages. Keeps allowlisted APIs (fees, risk thresholds, allocation
 * metadata) working for funds deployed before registry JSON was updated.
 */
export async function syncVaultToProductRegistryFromChain(
  vaultAddress: string,
  claimManagerAddress: string,
): Promise<boolean> {
  const regAddr = process.env.NEXT_PUBLIC_REGISTRY_ADDRESS?.trim()
  if (!regAddr || !ethers.isAddress(vaultAddress)) return false

  const rpc = process.env.PRODUCT_CHAIN_RPC_URL ?? ''
  const provider = getSharedProvider(rpc)
  const registry = new ethers.Contract(regAddr, REGISTRY_GET_FUND, provider)

  try {
    const fi = await registry.getFundInfo(vaultAddress)
    const manager = (fi.manager as string).toLowerCase()
    if (manager !== claimManagerAddress.toLowerCase()) return false

    const comptroller = fi.comptroller as string
    const feeTuple = (await new ethers.Contract(comptroller, COMPTROLLER_FEES_ABI, provider).getFees()) as [
      bigint,
      bigint,
      bigint,
      bigint,
    ]
    const fees: FeeStructure = {
      managementFeeBps: Number(feeTuple[0]),
      performanceFeeBps: Number(feeTuple[1]),
      entryFeeBps: Number(feeTuple[2]),
      exitFeeBps: Number(feeTuple[3]),
    }

    const symbols = (fi.trackedAssetSymbols || []) as string[]
    const bps = (fi.allocationsBps || []) as bigint[]
    const targetAllocation: AllocationSlice[] = symbols.map((sym, i) => ({
      symbol: String(sym).toUpperCase(),
      targetPct: Number(bps[i] ?? 0n) / 100,
      assetClass: inferAssetClass(sym),
      priceSource: inferPriceSource(sym),
    }))

    const denomAddr = fi.denominationAsset as string
    let denominationSymbol = 'USDC'
    let denominationDecimals = 6
    try {
      const dt = new ethers.Contract(denomAddr, ERC20_META_ABI, provider)
      denominationSymbol = await dt.symbol()
      denominationDecimals = Number(await dt.decimals())
    } catch {
      /* keep defaults */
    }

    const entry: ProductRegistryEntry = {
      fundManagerAddress: fi.manager as string,
      vaultAddress: fi.vault as string,
      comptrollerAddress: comptroller,
      name: (fi.fundName as string) || `Fund ${vaultAddress.slice(0, 8)}`,
      description: '',
      minimumInvestment: '100',
      denominationSymbol,
      denominationDecimals,
      fees,
      targetAllocation,
      active: Boolean(fi.isActive),
    }

    productRegistryService.upsertDeployedProduct(entry)
    return true
  } catch {
    return false
  }
}
