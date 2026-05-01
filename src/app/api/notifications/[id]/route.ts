import { NextRequest, NextResponse } from 'next/server'
import { notificationService } from '@/services/notification'
import { getAuthenticatedUser } from '@/middleware/auth'

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(request)
    const { id } = await params

    const body = await request.json()
    const { read } = body

    if (typeof read !== 'boolean') {
      return NextResponse.json(
        { error: 'Read status must be a boolean' },
        { status: 400 }
      )
    }

    if (read) {
      const success = await notificationService.markAsRead(id, user._id)
      if (!success) {
        return NextResponse.json(
          { error: 'Notification not found or access denied' },
          { status: 404 }
        )
      }
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error updating notification:', error)
    return NextResponse.json(
      { error: 'Failed to update notification' },
      { status: 500 }
    )
  }
}