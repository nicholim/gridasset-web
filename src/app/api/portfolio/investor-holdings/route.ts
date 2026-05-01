/**
 * GET /api/portfolio/investor-holdings?walletAddress=0x...
 *
 * Returns Main_Chain holdings for a given wallet address.
 * Requires `investor` role JWT.
 *
 * Requirements: 2.1, 2.2, 2.3, 2.8, 8.1
 */

import { NextRequest, NextResponse } from 'next/server'
import { ethers } from 'ethers'
import { requireRole } from '@/middleware/auth'
import { MainChainService } from '@/services/mainChain'

// Known tokens on Main_Chain — extend as needed
const KNOWN_TOKENS = (process.env.MAIN_CHAIN_KNOWN_TOKENS ?? '')
  .split(',')
  .filter(Boolean)
  .map((t) => {
    const [address, symbol] = t.split(':')
    return { address, symbol }
  })

const mainChain = new MainChainService({
  name: process.env.MAIN_CHAIN_NAME ?? 'localhost',
  rpcUrl: process.env.PRODUCT_CHAIN_RPC_URL ?? '',
  chainId: Number(process.env.MAIN_CHAIN_ID ?? 31337),
  blockExplorer: process.env.MAIN_CHAIN_EXPLORER ?? '',
  nativeCurrency: {
    name: process.env.MAIN_CHAIN_NATIVE_NAME ?? 'Ether',
    symbol: process.env.MAIN_CHAIN_NATIVE_SYMBOL ?? 'ETH',
    decimals: 18,
  },
})

export async function GET(request: NextRequest): Promise<NextResponse> {
  // Require investor role (Req 8.1)
  const authError = await requireRole('investor')(request)
  if (authError) return authError

  const { searchParams } = new URL(request.url)
  const walletAddress = searchParams.get('walletAddress')

  if (!walletAddress) {
    return NextResponse.json(
      { error: 'walletAddress query parameter is required' },
      { status: 400 },
    )
  }

  // Validate checksummed address
  if (!ethers.isAddress(walletAddress)) {
    return NextResponse.json(
      { error: 'Invalid wallet address' },
      { status: 400 },
    )
  }

  try {
    const holdings = await mainChain.getInvestorHoldings(walletAddress, KNOWN_TOKENS)
    // Serialize bigint fields as strings for JSON transport
    const serialized = holdings.map((h) => ({
      ...h,
      rawBalance: h.rawBalance.toString(),
    }))
    return NextResponse.json({ holdings: serialized })
  } catch (error) {
    console.error('[GET /api/portfolio/investor-holdings] Error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch holdings' },
      { status: 500 },
    )
  }
}
