import { ProductChainService } from '@/services/productChain'
import { productRegistryService } from '@/services/productRegistry'
import { toAllocationSlices } from '@/lib/allocation'
import type { AllocationSlice } from '@/services/productRegistry'

/**
 * Target allocation for portfolio APIs: **on-chain vault weights first** (real deployed
 * fund), then registry/appConfig slices when the vault has no on-chain allocation yet.
 */
export async function resolvePortfolioTargetAllocation(vaultAddress: string): Promise<AllocationSlice[]> {
  const registrySlices = productRegistryService.getAllocation(vaultAddress)
  const rpc = process.env.PRODUCT_CHAIN_RPC_URL ?? ''
  const chain = new ProductChainService(rpc)
  const onChain = await chain.getAllocation(vaultAddress).catch(() => [])
  if (onChain.length > 0) {
    return toAllocationSlices(onChain, registrySlices)
  }
  return registrySlices
}
