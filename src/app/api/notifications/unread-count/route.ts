import { NextRequest, NextResponse } from 'next/server'
import { notificationService } from '@/services/notification'
import { getAuthenticatedUser } from '@/middleware/auth'

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    const unreadCount = await notificationService.getUnreadCount(user._id)

    return NextResponse.json({ unreadCount })
  } catch (error) {
    console.error('Error fetching unread count:', error)
    return NextResponse.json(
      { error: 'Failed to fetch unread count' },
      { status: 500 }
    )
  }
}