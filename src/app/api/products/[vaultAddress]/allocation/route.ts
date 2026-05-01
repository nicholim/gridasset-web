/**
 * GET  /api/products/[vaultAddress]/allocation  — read current target allocation
 * PUT  /api/products/[vaultAddress]/allocation  — update target allocation (fund_manager only)
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/middleware/auth'
import { ProductChainService } from '@/services/productChain'
import { productRegistryService } from '@/services/productRegistry'
import { syncVaultToProductRegistryFromChain } from '@/lib/registrySync'
import type { AllocationSlice } from '@/services/productRegistry'

type Params = { params: Promise<{ vaultAddress: string }> }

const productChain = new ProductChainService(
  process.env.PRODUCT_CHAIN_RPC_URL ?? 'http://127.0.0.1:8545',
)

export async function GET(_req: NextRequest, { params }: Params): Promise<NextResponse> {
  const { vaultAddress } = await params
  if (!productRegistryService.isAllowlisted(vaultAddress)) {
    return NextResponse.json({ error: 'Vault not found' }, { status: 404 })
  }
  return NextResponse.json({ allocation: productRegistryService.getAllocation(vaultAddress) })
}

export async function PUT(request: NextRequest, { params }: Params): Promise<NextResponse> {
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

  let allocation: AllocationSlice[]
  try {
    const body = await request.json()
    allocation = body.allocation as AllocationSlice[]
    if (!Array.isArray(allocation) || allocation.length === 0) throw new Error('Invalid body')
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  try {
    productRegistryService.updateAllocation(vaultAddress, allocation)
    return NextResponse.json({ success: true, allocation })
  } catch (err: any) {
    const message = err?.message ?? 'Failed to update allocation'
    return NextResponse.json(
      { error: message },
      { status: message === 'Vault not found in registry' ? 404 : 400 },
    )
  }
}
