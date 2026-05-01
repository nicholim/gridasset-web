/**
 * GET /api/products
 *
 * Returns all active funds from the on-chain FundRegistry, enriched with
 * live Vault/Comptroller data. Falls back to registry static data when the
 * chain node is unreachable.
 *
 * Requirements: 3.1, 3.2, 6.7, 8.2, 8.3
 */

import { NextRequest, NextResponse } from 'next/server'
import { getActiveFunds, getAllFunds } from '@/lib/onChainRegistry'
import { ProductChainService } from '@/services/productChain'
import { toAllocationSlices } from '@/lib/allocation'
import type { Product } from '@/types/dashboard'

const productChain = new ProductChainService(
  process.env.PRODUCT_CHAIN_RPC_URL ?? '',
)

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url)
    const includeArchived = searchParams.get('includeArchived') === 'true'

    const funds = includeArchived ? await getAllFunds() : await getActiveFunds()

    const results = await Promise.allSettled(
      funds.map(async (fund): Promise<Product> => {
        try {
          const onChain = await productChain.getProduct(
            fund.vaultAddress,
            fund.comptrollerAddress,
          )
          return {
            vaultAddress: fund.vaultAddress,
            comptrollerAddress: fund.comptrollerAddress,
            name: fund.name,
            description: '',
            minimumInvestment: '0',
            fundManagerAddress: fund.fundManagerAddress,
            targetAllocation: toAllocationSlices(
              fund.trackedAssetSymbols.map((symbol, i) => ({
                symbol,
                targetBps: fund.allocationsBps[i] ?? 0,
              })),
            ),
            sharePrice: onChain.sharePrice,
            totalGav: onChain.totalGav,
            denominationAsset: onChain.denominationAsset,
            denominationSymbol: onChain.denominationSymbol,
            denominationDecimals: onChain.denominationDecimals,
            fees: onChain.fees,
            owner: onChain.owner,
            active: fund.isActive,
          }
        } catch {
          // Chain enrichment failed — return what the registry knows
          return {
            vaultAddress: fund.vaultAddress,
            comptrollerAddress: fund.comptrollerAddress,
            name: fund.name,
            description: '',
            minimumInvestment: '0',
            fundManagerAddress: fund.fundManagerAddress,
            targetAllocation: toAllocationSlices(
              fund.trackedAssetSymbols.map((symbol, i) => ({
                symbol,
                targetBps: fund.allocationsBps[i] ?? 0,
              })),
            ),
            sharePrice: BigInt(0),
            totalGav: BigInt(0),
            denominationAsset: fund.denominationAsset,
            denominationSymbol: '',
            denominationDecimals: 18,
            fees: { managementFeeBps: 0, performanceFeeBps: 0, entryFeeBps: 0, exitFeeBps: 0 },
            owner: fund.fundManagerAddress,
            active: fund.isActive,
          }
        }
      }),
    )

    const products: Product[] = results
      .filter((r): r is PromiseFulfilledResult<Product> => r.status === 'fulfilled')
      .map((r) => r.value)

    const body = JSON.stringify(
      {
        products: products.map((p) => ({
          ...p,
          sharePrice: p.sharePrice.toString(),
          totalGav: p.totalGav.toString(),
          denominationDecimals: Number(p.denominationDecimals),
        })),
      },
      (_key, value) => (typeof value === 'bigint' ? value.toString() : value),
    )

    return new NextResponse(body, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (error: any) {
    console.error('[GET /api/products] Error:', error)
    return NextResponse.json({ error: 'Failed to fetch products' }, { status: 500 })
  }
}
