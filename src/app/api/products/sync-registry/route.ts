/**
 * POST /api/products/sync-registry
 *
 * Fund manager: upsert local product registry from on-chain FundRegistry for a
 * vault they manage (fixes allowlist for fees / risk / allocation metadata).
 */

import { NextRequest, NextResponse } from 'next/server'
import { ethers } from 'ethers'
import { getAuthenticatedUser } from '@/middleware/auth'
import { syncVaultToProductRegistryFromChain } from '@/lib/registrySync'

export async function POST(request: NextRequest): Promise<NextResponse> {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>>
  try {
    user = await getAuthenticatedUser(request)
  } catch {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  if (user.role !== 'fund_manager') {
    return NextResponse.json({ error: 'Fund manager access required' }, { status: 403 })
  }

  const walletAddress = (user as { walletAddress?: string }).walletAddress ?? user._id
  if (!walletAddress) {
    return NextResponse.json({ error: 'Wallet address missing from session' }, { status: 400 })
  }

  let vaultAddress: string
  try {
    const body = await request.json()
    vaultAddress = body.vaultAddress
    if (!vaultAddress || !ethers.isAddress(vaultAddress)) {
      throw new Error('Invalid vault')
    }
  } catch {
    return NextResponse.json({ error: 'vaultAddress required' }, { status: 400 })
  }

  const ok = await syncVaultToProductRegistryFromChain(vaultAddress, walletAddress.toLowerCase())
  if (!ok) {
    return NextResponse.json(
      { error: 'Could not sync vault — verify registry address, RPC, and that you manage this fund' },
      { status: 404 },
    )
  }

  return NextResponse.json({ success: true, vaultAddress })
}
