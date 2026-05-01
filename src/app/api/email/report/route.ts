import { NextRequest, NextResponse } from 'next/server'
import { emailService } from '@/services/emailService'
import { getAuthenticatedUser } from '@/middleware/auth'
import { ApiResponse } from '@/types'

export async function POST(request: NextRequest) {
  try {
    // Require authentication (any role can send their own reports)
    const user = await getAuthenticatedUser(request)

    const body = await request.json()
    const { to, reportTitle, format, fileContentBase64, fileName } = body

    // Validate required fields
    if (!to || !reportTitle || !format || !fileContentBase64 || !fileName) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Missing required fields: to, reportTitle, format, fileContentBase64, fileName' },
        { status: 400 }
      )
    }

    if (typeof to !== 'string' || !to.includes('@')) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Invalid email address' },
        { status: 400 }
      )
    }

    if (typeof fileContentBase64 !== 'string' || fileContentBase64.length === 0) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Invalid file content' },
        { status: 400 }
      )
    }

    const result = await emailService.sendReportEmail({
      to,
      reportTitle,
      format,
      fileContentBase64,
      fileName,
      senderWallet: (user as any).walletAddress ?? (user as any)._id,
    })

    if (!result.success) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: result.error || 'Failed to send report email' },
        { status: 502 }
      )
    }

    return NextResponse.json<ApiResponse<{ messageId: string | undefined }>>({
      success: true,
      data: { messageId: result.messageId },
      message: `Report sent to ${to}`,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal server error'

    if (message === 'Authentication required') {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: message },
        { status: 401 }
      )
    }

    console.error('[POST /api/email/report] Error:', error)
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to send report email' },
      { status: 500 }
    )
  }
}
