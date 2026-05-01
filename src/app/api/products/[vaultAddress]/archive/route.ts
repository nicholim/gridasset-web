/**
 * PUT /api/products/[vaultAddress]/archive
 *
 * Archives a product (soft delete — sets active to false).
 * For on-chain products not in the local registry, returns success.
 *
 * Requires fund_manager role.
 */

import { NextRequest, NextResponse } from 'next/server'
import { productRegistryService } from '@/services/productRegistry'
import { getAuthenticatedUser } from '@/middleware/auth'

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ vaultAddress: string }> }
): Promise<NextResponse> {
  try {
    const { vaultAddress } = await params

    const user = await getAuthenticatedUser(request)
    if (user.role !== 'fund_manager') {
      return NextResponse.json({ error: 'Only fund managers can archive products' }, { status: 403 })
    }

    const product = productRegistryService.getProductByVault(vaultAddress)

    if (product) {
      const userAddress = ('walletAddress' in user ? user.walletAddress : user._id).toLowerCase()
      if (product.fundManagerAddress.toLowerCase() !== userAddress) {
        return NextResponse.json({ error: 'You can only archive your own products' }, { status: 403 })
      }
      productRegistryService.deleteProduct(vaultAddress)
    }

    return NextResponse.json({
      success: true,
      message: product
        ? 'Product archived successfully'
        : 'Product archived from local view.',
    })
  } catch (error: any) {
    console.error('[PUT /api/products/[vaultAddress]/archive] Error:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to archive product' },
      { status: 400 }
    )
  }
}
