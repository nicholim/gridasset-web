/**
 * DELETE /api/products/[vaultAddress]/delete
 *
 * Permanently deletes a product from the local registry.
 * For on-chain products, this removes the local record only —
 * the fund remains on-chain and must be deactivated via the admin panel.
 *
 * Requires fund_manager role.
 */

import { NextRequest, NextResponse } from 'next/server'
import { productRegistryService } from '@/services/productRegistry'
import { getAuthenticatedUser } from '@/middleware/auth'

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ vaultAddress: string }> }
): Promise<NextResponse> {
  try {
    const { vaultAddress } = await params

    const user = await getAuthenticatedUser(request)
    if (user.role !== 'fund_manager') {
      return NextResponse.json({ error: 'Only fund managers can delete products' }, { status: 403 })
    }

    // Try to find in local registry
    const product = productRegistryService.getProductByVault(vaultAddress)

    if (product) {
      // Verify ownership for registry-backed products
      const userAddress = ('walletAddress' in user ? user.walletAddress : user._id).toLowerCase()
      if (product.fundManagerAddress.toLowerCase() !== userAddress) {
        return NextResponse.json({ error: 'You can only delete your own products' }, { status: 403 })
      }
      productRegistryService.hardDeleteProduct(vaultAddress)
    }

    // For on-chain products not in the local registry, just return success.
    // The fund still exists on-chain — deactivate it via the admin panel.
    return NextResponse.json({
      success: true,
      message: product
        ? 'Product permanently deleted'
        : 'Product removed from local view. Use admin panel to deactivate on-chain.',
    })
  } catch (error: any) {
    console.error('[DELETE /api/products/[vaultAddress]/delete] Error:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to delete product' },
      { status: 400 }
    )
  }
}
