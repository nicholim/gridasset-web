import { NextRequest, NextResponse } from 'next/server'
import { emailService } from '@/services/emailService'
import { getAuthenticatedUser } from '@/middleware/auth'
import { ApiResponse } from '@/types'

export async function POST(request: NextRequest) {
  try {
    // Require authentication and admin role
    const user = await getAuthenticatedUser(request)

    if (user.role !== 'admin') {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Admin access required' },
        { status: 403 }
      )
    }

    // First verify the Postmark connection
    const connectionResult = await emailService.testConnection()
    if (!connectionResult.success) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: `Postmark connection failed: ${connectionResult.error}`,
        },
        { status: 502 }
      )
    }

    // Optionally send a test email if a recipient is provided
    const body = await request.json().catch(() => ({}))
    const testRecipient = (body as Record<string, unknown>).to as string | undefined

    if (testRecipient) {
      if (typeof testRecipient !== 'string' || !testRecipient.includes('@')) {
        return NextResponse.json<ApiResponse<null>>(
          { success: false, error: 'Invalid test email address' },
          { status: 400 }
        )
      }

      const sendResult = await emailService.sendTemplatedEmail(testRecipient, {
        type: 'system_alert',
        data: {
          recipientName: 'Admin',
          alertTitle: 'Test Email',
          alertMessage:
            'This is a test email to verify that Postmark email delivery is configured correctly. If you are reading this, the integration is working.',
          severity: 'info',
        },
      })

      if (!sendResult.success) {
        return NextResponse.json<ApiResponse<null>>(
          { success: false, error: `Test email failed: ${sendResult.error}` },
          { status: 502 }
        )
      }

      return NextResponse.json<
        ApiResponse<{ serverName: string | undefined; messageId: string | undefined }>
      >({
        success: true,
        data: {
          serverName: connectionResult.serverName,
          messageId: sendResult.messageId,
        },
        message: `Postmark connected (server: ${connectionResult.serverName}). Test email sent to ${testRecipient}.`,
      })
    }

    // Connection-only test (no email sent)
    return NextResponse.json<ApiResponse<{ serverName: string | undefined }>>({
      success: true,
      data: { serverName: connectionResult.serverName },
      message: `Postmark connected successfully (server: ${connectionResult.serverName}).`,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal server error'

    if (message === 'Authentication required') {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: message },
        { status: 401 }
      )
    }

    console.error('[POST /api/email/test] Error:', error)
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to test email configuration' },
      { status: 500 }
    )
  }
}
