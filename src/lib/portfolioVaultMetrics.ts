import { ethers } from 'ethers'
import { ProductChainService } from '@/services/productChain'
import { productRegistryService } from '@/services/productRegistry'

const VAULT_COMPTROLLER_ABI = ['function comptroller() view returns (address)']

const DEPOSIT_EVENT_ABI = [
  'event Deposit(address indexed investor,address indexed asset,uint256 amount,uint256 shares)',
]

/**
 * Read vault AUM (denomination units → human float), NAV per share (sharePrice / 1e18),
 * and approximate unique depositor count from Comptroller Deposit logs.
 */
export async function readVaultPortfolioBasics(vaultAddress: string): Promise<{
  aumHuman: number
  navHuman: number
  uniqueDepositors: number
} | null> {
  if (!ethers.isAddress(vaultAddress)) return null

  const rpc = process.env.PRODUCT_CHAIN_RPC_URL ?? ''
  const provider = new ethers.JsonRpcProvider(rpc)
  const registry = productRegistryService.getProductByVault(vaultAddress)
  let comptroller = registry?.comptrollerAddress

  if (!comptroller || !ethers.isAddress(comptroller) || comptroller === ethers.ZeroAddress) {
    try {
      const v = new ethers.Contract(vaultAddress, VAULT_COMPTROLLER_ABI, provider)
      comptroller = (await v.comptroller()) as string
    } catch {
      return null
    }
  }

  if (!comptroller || comptroller === ethers.ZeroAddress) return null

  const chain = new ProductChainService(rpc)
  let onChain
  try {
    onChain = await chain.getProduct(vaultAddress, comptroller)
  } catch {
    return null
  }

  const dd = onChain.denominationDecimals
  const aumHuman = Number(onChain.totalGav) / 10 ** dd
  const navHuman = Number(onChain.sharePrice) / 1e18

  let uniqueDepositors = 0
  try {
    const c = new ethers.Contract(comptroller, DEPOSIT_EVENT_ABI, provider)
    const logs = await c.queryFilter(c.filters.Deposit(), 0, 'latest')
    const seen = new Set<string>()
    for (const log of logs) {
      if (!('args' in log) || !log.args) continue
      const inv = log.args[0] as string
      if (typeof inv === 'string') seen.add(inv.toLowerCase())
    }
    uniqueDepositors = seen.size
  } catch {
    uniqueDepositors = aumHuman > 0 ? 1 : 0
  }


  return { aumHuman, navHuman, uniqueDepositors }
}
