/**
 * GET  /api/products/[vaultAddress]/risk-thresholds  — read per-product overrides + admin floor
 * PUT  /api/products/[vaultAddress]/risk-thresholds  — update per-product overrides (fund_manager only)
 *
 * Fund managers can tighten thresholds but not loosen them below the admin floor.
 */

import { NextRequest, NextResponse } from 'next/server'
import { ethers } from 'ethers'
import { getAuthenticatedUser } from '@/middleware/auth'
import { productRegistryService } from '@/services/productRegistry'
import type { RiskThresholdOverrides } from '@/services/productRegistry'
import { DEFAULT_RISK_THRESHOLDS } from '@/hooks/useRiskAlerts'
import { ProductChainService } from '@/services/productChain'
import { syncVaultToProductRegistryFromChain } from '@/lib/registrySync'

type Params = { params: Promise<{ vaultAddress: string }> }

const productChain = new ProductChainService(
  process.env.PRODUCT_CHAIN_RPC_URL ?? '',
)

export async function GET(_req: NextRequest, { params }: Params): Promise<NextResponse> {
  const { vaultAddress } = await params

  if (!ethers.isAddress(vaultAddress)) {
    return NextResponse.json({ error: 'Invalid vault address' }, { status: 400 })
  }

  return NextResponse.json({
    adminFloor: productRegistryService.getGlobalRiskThresholds(),
    productOverrides: productRegistryService.isAllowlisted(vaultAddress)
      ? productRegistryService.getProductRiskThresholds(vaultAddress) ?? null
      : null,
  })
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
    return NextResponse.json({ error: 'Wallet does not match vault owner' }, { status: 403 })
  }

  if (!productRegistryService.isAllowlisted(vaultAddress)) {
    const synced = await syncVaultToProductRegistryFromChain(vaultAddress, walletAddress)
    if (!synced || !productRegistryService.isAllowlisted(vaultAddress)) {
      return NextResponse.json({ error: 'Vault not found' }, { status: 404 })
    }
  }

  let overrides: RiskThresholdOverrides
  try {
    const body = await request.json()
    overrides = body.overrides
    if (!overrides || typeof overrides !== 'object') throw new Error('Invalid body')
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  // Build metric metadata for validation
  const metricMeta: Record<string, { higherIsBad: boolean }> = {}
  for (const t of DEFAULT_RISK_THRESHOLDS) {
    metricMeta[t.metric] = { higherIsBad: t.higherIsBad }
  }

  try {
    productRegistryService.updateProductRiskThresholds(vaultAddress, overrides, metricMeta)
    return NextResponse.json({ success: true, overrides })
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message ?? 'Failed to update risk thresholds' },
      { status: 400 },
    )
  }
}
