/**
 * GET  /api/risk-thresholds  — read admin-set global risk threshold floor
 * PUT  /api/risk-thresholds  — update global risk threshold floor (admin only)
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/middleware/auth'
import { productRegistryService } from '@/services/productRegistry'
import type { RiskThresholdOverrides } from '@/services/productRegistry'

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    thresholds: productRegistryService.getGlobalRiskThresholds(),
  })
}

export async function PUT(request: NextRequest): Promise<NextResponse> {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>>
  try {
    user = await getAuthenticatedUser(request)
  } catch {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  if (user.role !== 'admin') {
    return NextResponse.json({ error: 'Admin access required' }, { status: 403 })
  }

  let thresholds: RiskThresholdOverrides
  try {
    const body = await request.json()
    thresholds = body.thresholds
    if (!thresholds || typeof thresholds !== 'object') throw new Error('Invalid body')
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  try {
    productRegistryService.updateGlobalRiskThresholds(thresholds)
    return NextResponse.json({ success: true, thresholds })
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message ?? 'Failed to update global risk thresholds' },
      { status: 400 },
    )
  }
}
