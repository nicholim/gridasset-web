import { NextRequest, NextResponse } from 'next/server'
import { emailService, EmailTemplateData } from '@/services/emailService'
import { getAuthenticatedUser } from '@/middleware/auth'
import { ApiResponse } from '@/types'

const VALID_TEMPLATE_TYPES = [
  'large_deposit',
  'performance_milestone',
  'significant_drawdown',
  'system_alert',
  'welcome',
] as const

export async function POST(request: NextRequest) {
  try {
    // Require authentication
    const user = await getAuthenticatedUser(request)

    const body = await request.json()
    const { to, type, data } = body

    // Validate required fields
    if (!to || !type || !data) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Missing required fields: to, type, data' },
        { status: 400 }
      )
    }

    // Validate email format
    if (typeof to !== 'string' || !to.includes('@')) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Invalid email address' },
        { status: 400 }
      )
    }

    // Validate template type
    if (!VALID_TEMPLATE_TYPES.includes(type)) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: `Invalid template type. Must be one of: ${VALID_TEMPLATE_TYPES.join(', ')}`,
        },
        { status: 400 }
      )
    }

    const template: EmailTemplateData = { type, data } as EmailTemplateData
    const result = await emailService.sendTemplatedEmail(to, template)

    if (!result.success) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: result.error || 'Failed to send email' },
        { status: 502 }
      )
    }

    return NextResponse.json<ApiResponse<{ messageId: string | undefined }>>({
      success: true,
      data: { messageId: result.messageId },
      message: 'Email sent successfully',
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal server error'

    // Auth errors
    if (message === 'Authentication required') {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: message },
        { status: 401 }
      )
    }

    console.error('[POST /api/email/send] Error:', error)
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to send email' },
      { status: 500 }
    )
  }
}
