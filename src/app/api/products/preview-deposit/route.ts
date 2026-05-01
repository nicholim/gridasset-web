import { NextRequest, NextResponse } from 'next/server'
import { ethers } from 'ethers'
import { getSharedProvider } from '@/lib/rpcProvider'

const COMPTROLLER_ABI = [
  'function sharePrice() external view returns (uint256)',
  'function vault() external view returns (address)',
]

const VAULT_ABI = [
  'function totalSupply() external view returns (uint256)',
]

const RPC =
  process.env.PRODUCT_CHAIN_RPC_URL ||
  process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL ||
  ''

/**
 * GET /api/products/preview-deposit?comptroller=0x...&amount=<wei>
 *
 * Returns estimated shares for a given deposit amount using the current share price.
 * Formula: shares = amount * 1e18 / sharePrice
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const comptrollerAddress = searchParams.get('comptroller')
    const amountStr = searchParams.get('amount')

    if (!comptrollerAddress || !/^0x[0-9a-fA-F]{40}$/.test(comptrollerAddress)) {
      return NextResponse.json({ error: 'Invalid comptroller address' }, { status: 400 })
    }
    if (!amountStr || isNaN(Number(amountStr)) || BigInt(amountStr) <= 0n) {
      return NextResponse.json({ error: 'Invalid amount' }, { status: 400 })
    }

    const provider = getSharedProvider(RPC)
    const comptroller = new ethers.Contract(comptrollerAddress, COMPTROLLER_ABI, provider)

    const sharePrice: bigint = await comptroller.sharePrice()

    // shares = amount * 1e18 / sharePrice
    const amount = BigInt(amountStr)
    const shares = sharePrice > 0n
      ? (amount * 10n ** 18n) / sharePrice
      : amount  // 1:1 if no share price yet (fresh fund)

    return NextResponse.json({ shares: shares.toString() })
  } catch (error) {
    console.error('[GET /api/products/preview-deposit]', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 },
    )
  }
}
