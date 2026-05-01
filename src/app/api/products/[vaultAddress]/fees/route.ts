/**
 * PUT /api/products/[vaultAddress]/fees
 *
 * Allows a fund manager to update the fee structure for their vault.
 * Requires `fund_manager` role JWT and wallet ownership of the vault.
 *
 * Requirements: 6.6, 8.8, 8.9
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/middleware/auth'
import { ProductChainService } from '@/services/productChain'
import { productRegistryService } from '@/services/productRegistry'
import { syncVaultToProductRegistryFromChain } from '@/lib/registrySync'
import type { FeeStructure } from '@/services/productRegistry'

const productChain = new ProductChainService(
  process.env.PRODUCT_CHAIN_RPC_URL ?? 'http://127.0.0.1:8546',
)

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ vaultAddress: string }> },
): Promise<NextResponse> {
  // Require fund_manager role (Req 8.8)
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>>
  try {
    user = await getAuthenticatedUser(request)
  } catch {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  if (user.role !== 'fund_manager') {
    return NextResponse.json({ error: 'Fund manager access required' }, { status: 403 })
  }

  const { vaultAddress } = await params

  const walletAddress = (user as { walletAddress?: string }).walletAddress ?? user._id

  const isOwner = await productChain.verifyOwner(vaultAddress, walletAddress).catch(() => false)
  if (!isOwner) {
    return NextResponse.json(
      { error: 'Wallet does not match vault owner' },
      { status: 403 },
    )
  }

  if (!productRegistryService.isAllowlisted(vaultAddress)) {
    const synced = await syncVaultToProductRegistryFromChain(vaultAddress, walletAddress)
    if (!synced || !productRegistryService.isAllowlisted(vaultAddress)) {
      return NextResponse.json({ error: 'Vault not found in registry' }, { status: 404 })
    }
  }

  let fees: FeeStructure
  try {
    const body = await request.json()
    fees = body.fees as FeeStructure
    if (
      fees == null ||
      typeof fees.managementFeeBps !== 'number' ||
      typeof fees.performanceFeeBps !== 'number' ||
      typeof fees.entryFeeBps !== 'number' ||
      typeof fees.exitFeeBps !== 'number'
    ) {
      throw new Error('Invalid fee structure')
    }
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  try {
    // updateFees requires a signer — in production the signer comes from WalletService.
    // The API route itself cannot sign; it validates and delegates to the client.
    // For now, return 501 with a clear message until client-side signing is wired up.
    await productChain.updateFees(vaultAddress, fees, null as any)
    return NextResponse.json({ success: true, fees })
  } catch (error: any) {
    const message: string = error?.message ?? 'Failed to update fees'
    // updateFees throws because Comptroller has no setFees() yet
    if (message.includes('setFees')) {
      return NextResponse.json({ error: message }, { status: 501 })
    }
    if (message.includes('Invalid fee value')) {
      return NextResponse.json({ error: message }, { status: 400 })
    }
    console.error('[PUT /api/products/[vaultAddress]/fees] Error:', error)
    return NextResponse.json({ error: 'Failed to update fees' }, { status: 500 })
  }
}
