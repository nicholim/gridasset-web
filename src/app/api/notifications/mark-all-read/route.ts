import { NextRequest, NextResponse } from 'next/server'
import { notificationService } from '@/services/notification'
import { getAuthenticatedUser } from '@/middleware/auth'

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    const markedCount = await notificationService.markAllAsRead(user._id)

    return NextResponse.json({ 
      success: true, 
      markedCount 
    })
  } catch (error) {
    console.error('Error marking all notifications as read:', error)
    return NextResponse.json(
      { error: 'Failed to mark notifications as read' },
      { status: 500 }
    )
  }
}