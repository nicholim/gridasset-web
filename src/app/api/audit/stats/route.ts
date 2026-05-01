import { NextRequest, NextResponse } from 'next/server'
import { auditLogService } from '@/services/auditLog'
import { getAuthenticatedUser } from '@/middleware/auth'
import { withSecurity } from '@/middleware/security'

async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    // Only fund managers can view audit statistics
    if (user.role !== 'fund_manager') {
      return NextResponse.json(
        { error: 'Access denied. Fund manager role required.' },
        { status: 403 }
      )
    }

    const { searchParams } = new URL(request.url)
    
    // Parse date range (default to last 30 days)
    const endDate = searchParams.get('endDate') ? new Date(searchParams.get('endDate')!) : new Date()
    const startDate = searchParams.get('startDate') 
      ? new Date(searchParams.get('startDate')!) 
      : new Date(endDate.getTime() - 30 * 24 * 60 * 60 * 1000) // 30 days ago

    const stats = await auditLogService.getAuditStats({
      startDate,
      endDate
    })

    // Log the audit stats access
    const userEmail = 'email' in user ? user.email : user.walletAddress
    await auditLogService.logDataAccess(
      user._id,
      userEmail,
      user.role,
      'view',
      'audit_stats',
      undefined,
      true,
      request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
      request.headers.get('user-agent') || undefined,
      { startDate: startDate.toISOString(), endDate: endDate.toISOString() }
    )

    return NextResponse.json(stats)
  } catch (error) {
    console.error('Error fetching audit statistics:', error)
    return NextResponse.json(
      { error: 'Failed to fetch audit statistics' },
      { status: 500 }
    )
  }
}

const secureGET = withSecurity(GET)

export { secureGET as GET }