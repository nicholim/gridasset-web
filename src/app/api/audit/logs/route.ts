import { NextRequest, NextResponse } from 'next/server'
import { auditLogService } from '@/services/auditLog'
import { getAuthenticatedUser } from '@/middleware/auth'
import { withSecurity } from '@/middleware/security'

async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    // Only fund managers can view audit logs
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
    const limit = parseInt(searchParams.get('limit') || '50')
    const offset = parseInt(searchParams.get('offset') || '0')

    const result = await auditLogService.queryLogs({
      userId,
      userRole,
      action,
      resource,
      success,
      startDate,
      endDate,
      limit,
      offset
    })

    // Log the audit log access
    const userEmail = 'email' in user ? user.email : user.walletAddress
    await auditLogService.logDataAccess(
      user._id,
      userEmail,
      user.role,
      'view',
      'audit_logs',
      undefined,
      true,
      request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
      request.headers.get('user-agent') || undefined,
      { query: Object.fromEntries(searchParams.entries()) }
    )

    return NextResponse.json(result)
  } catch (error) {
    console.error('Error fetching audit logs:', error)
    return NextResponse.json(
      { error: 'Failed to fetch audit logs' },
      { status: 500 }
    )
  }
}

async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    const body = await request.json()
    const { action, resource, resourceId, details, success = true, errorMessage } = body

    if (!action || !resource) {
      return NextResponse.json(
        { error: 'Action and resource are required' },
        { status: 400 }
      )
    }

    const auditLog = await auditLogService.logAction({
      userId: user._id,
      userEmail: 'email' in user ? user.email : user.walletAddress,
      userRole: user.role,
      action,
      resource,
      resourceId,
      details,
      success,
      errorMessage,
      ipAddress: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
      userAgent: request.headers.get('user-agent') || undefined
    })

    return NextResponse.json(auditLog, { status: 201 })
  } catch (error) {
    console.error('Error creating audit log:', error)
    return NextResponse.json(
      { error: 'Failed to create audit log' },
      { status: 500 }
    )
  }
}

const secureGET = withSecurity(GET)
const securePOST = withSecurity(POST)

export { secureGET as GET, securePOST as POST }