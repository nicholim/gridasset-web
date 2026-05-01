/**
 * PUT /api/products/[vaultAddress]/reactivate
 *
 * Reactivates an archived product (sets active to true).
 * Requires fund_manager role and ownership of the product.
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

    // Authenticate and authorize
    const user = await getAuthenticatedUser(request)
    if (user.role !== 'fund_manager') {
      return NextResponse.json({ error: 'Only fund managers can reactivate products' }, { status: 403 })
    }

    // Check product exists and user owns it
    const product = productRegistryService.getProductByVault(vaultAddress)
    if (!product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    }

    const userAddress = ('walletAddress' in user ? user.walletAddress : user._id).toLowerCase()
    if (product.fundManagerAddress.toLowerCase() !== userAddress) {
      return NextResponse.json({ error: 'You can only reactivate your own products' }, { status: 403 })
    }

    // Reactivate the product
    productRegistryService.reactivateProduct(vaultAddress)

    return NextResponse.json({
      success: true,
      message: 'Product reactivated successfully',
    })
  } catch (error: any) {
    console.error('[PUT /api/products/[vaultAddress]/reactivate] Error:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to reactivate product' },
      { status: 400 }
    )
  }
}
