/**
 * GET /api/funds/transactions
 *
 * Returns investor transactions (Deposit + Redeem events) or fund manager
 * trade history. Supports querying a single fund (fast) or all funds.
 *
 * Query params:
 *   investor     – investor wallet address (for investor view)
 *   manager      – fund manager wallet address (for fund manager view)
 *   comptroller  – (optional) filter to a single fund by comptroller address.
 *                  When omitted, queries all active funds (slower).
 */

import { NextRequest, NextResponse } from 'next/server'
import { getActiveFunds } from '@/lib/onChainRegistry'
import { ProductChainService } from '@/services/productChain'

const productChain = new ProductChainService(
  process.env.PRODUCT_CHAIN_RPC_URL ?? '',
)

export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(request.url)
  const investor = searchParams.get('investor') || undefined
  const manager = searchParams.get('manager') || undefined
  const comptrollerFilter = searchParams.get('comptroller') || undefined

  if (!investor && !manager) {
    return NextResponse.json(
      { error: 'Provide either investor or manager query param' },
      { status: 400 },
    )
  }

  try {
    // Fetch active funds (cached 30s in onChainRegistry)
    let allFunds
    try {
      allFunds = await getActiveFunds()
    } catch (err: any) {
      console.warn('[GET /api/funds/transactions] Failed to fetch active funds:', err.message)
      return NextResponse.json(
        manager ? { trades: [], warning: 'Could not reach blockchain node' }
                : { transactions: [], warning: 'Could not reach blockchain node' },
      )
    }

    // Narrow to a single fund if comptroller filter is provided
    const targetFunds = comptrollerFilter
      ? allFunds.filter(f => f.comptrollerAddress.toLowerCase() === comptrollerFilter.toLowerCase())
      : allFunds

    if (manager) {
      const managedFunds = targetFunds.filter(
        (f) => f.fundManagerAddress.toLowerCase() === manager.toLowerCase(),
      )

      const trades: any[] = []
      for (const fund of managedFunds) {
        try {
          const result = await productChain.getTradeHistory(
            fund.comptrollerAddress,
            fund.inceptionTimestamp,
          )
          trades.push(...result.map((t) => ({ ...t, productName: fund.name })))
        } catch (err: any) {
          console.warn(`[transactions] Skipping trade history for ${fund.name}:`, err.message)
        }
      }

      trades.sort((a, b) => b.timestamp - a.timestamp)
      return NextResponse.json({ trades })
    }

    // Investor mode: query only the target fund(s)
    const transactions: any[] = []
    for (const fund of targetFunds) {
      try {
        const txs = await productChain.getInvestorTransactions(
          fund.comptrollerAddress,
          investor,
          fund.inceptionTimestamp,
        )
        transactions.push(...txs.map((t) => ({ ...t, productName: fund.name })))
      } catch (err: any) {
        console.warn(`[transactions] Skipping investor txs for ${fund.name}:`, err.message)
      }
    }

    transactions.sort((a, b) => b.timestamp - a.timestamp)
    return NextResponse.json({ transactions })
  } catch (error: any) {
    console.error('[GET /api/funds/transactions] Error:', error)
    return NextResponse.json(
      { error: error.message ?? 'Failed to fetch transactions' },
      { status: 500 },
    )
  }
}
