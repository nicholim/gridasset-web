import { NextRequest, NextResponse } from 'next/server'
import { auditLogService } from '@/services/auditLog'
import { getAuthenticatedUser } from '@/middleware/auth'
import { withSecurity } from '@/middleware/security'

async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    // Only fund managers can export audit logs
    if (user.role !== 'fund_manager') {
      return NextResponse.json(
        { error: 'Access denied. Fund manager role required.' },
        { status: 403 }
      )
    }

    const { searchParams } = new URL(request.url)
    
    // Parse query parameters
    const userId = searchParams.get('userId') || undefined
    const userRole = searchParams.get('userRole') as any || undefined
    const action = searchParams.get('action') as any || undefined
    const resource = searchParams.get('resource') || undefined
    const success = searchParams.get('success') ? searchParams.get('success') === 'true' : undefined
    const startDate = searchParams.get('startDate') ? new Date(searchParams.get('startDate')!) : undefined
    const endDate = searchParams.get('endDate') ? new Date(searchParams.get('endDate')!) : undefined

    const csvData = await auditLogService.exportLogs({
      userId,
      userRole,
      action,
      resource,
      success,
      startDate,
      endDate
    })

    // Log the audit log export
    const userEmail = 'email' in user ? user.email : user.walletAddress
    await auditLogService.logDataAccess(
      user._id,
      userEmail,
      user.role,
      'export',
      'audit_logs',
      undefined,
      true,
      request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
      request.headers.get('user-agent') || undefined,
      { 
        exportType: 'csv',
        query: Object.fromEntries(searchParams.entries())
      }
    )

    // Generate filename with timestamp
    const timestamp = new Date().toISOString().split('T')[0]
    const filename = `audit_logs_${timestamp}.csv`

    return new NextResponse(csvData, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename="${filename}"`
      }
    })
  } catch (error) {
    console.error('Error exporting audit logs:', error)
    return NextResponse.json(
      { error: 'Failed to export audit logs' },
      { status: 500 }
    )
  }
}

const secureGET = withSecurity(GET)

export { secureGET as GET }