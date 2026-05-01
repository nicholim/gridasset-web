/**
 * GET /api/products/[vaultAddress]/trades
 *
 * Returns the on-chain trade history for a product by querying Trade events
 * emitted by its Comptroller contract.
 *
 * Resolves the comptroller address directly from the on-chain FundRegistry
 * so this works even when appConfig.json products array is empty.
 *
 * Query params:
 *   fromBlock – optional starting block (default: 0)
 */

import { NextRequest, NextResponse } from 'next/server'
import { ProductChainService } from '@/services/productChain'
import { getFundByVault } from '@/lib/onChainRegistry'

const productChain = new ProductChainService(
  process.env.PRODUCT_CHAIN_RPC_URL ?? '',
)

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ vaultAddress: string }> },
): Promise<NextResponse> {
  const { vaultAddress } = await params

  const fund = await getFundByVault(vaultAddress)
  if (!fund) {
    return NextResponse.json(
      { error: 'Product not found in on-chain registry' },
      { status: 404 },
    )
  }

  const { searchParams } = new URL(request.url)
  const fromBlock = Number(searchParams.get('fromBlock') || '0')

  try {
    const trades = await productChain.getTradeHistory(
      fund.comptrollerAddress,
      fromBlock,
    )
    return NextResponse.json({ trades })
  } catch (error: any) {
    console.error('[GET trades] Error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch trade history' },
      { status: 500 },
    )
  }
}
