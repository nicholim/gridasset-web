/**
 * GET /api/products/[vaultAddress]/investor-transactions
 *
 * Returns on-chain Deposit and Redeem events for a product's Comptroller,
 * optionally filtered to a single investor address.
 *
 * Resolves the comptroller address directly from the on-chain FundRegistry
 * so this works even when appConfig.json products array is empty.
 *
 * Query params:
 *   investor  – wallet address to filter by (optional; omit for all)
 *   fromBlock – starting block number (default: 0)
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
  const investor = searchParams.get('investor') || undefined
  const fromBlock = Number(searchParams.get('fromBlock') || '0')

  try {
    const transactions = await productChain.getInvestorTransactions(
      fund.comptrollerAddress,
      investor,
      fromBlock,
    )
    return NextResponse.json({ transactions })
  } catch (error: any) {
    console.error('[GET investor-transactions] Error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch investor transactions' },
      { status: 500 },
    )
  }
}
