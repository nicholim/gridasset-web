import { NextRequest, NextResponse } from 'next/server'
import { notificationService } from '@/services/notification'
import { getAuthenticatedUser } from '@/middleware/auth'

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    const preferences = await notificationService.getUserPreferences(user._id)

    return NextResponse.json(preferences)
  } catch (error) {
    console.error('Error fetching notification preferences:', error)
    return NextResponse.json(
      { error: 'Failed to fetch notification preferences' },
      { status: 500 }
    )
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    const body = await request.json()
    const {
      largeDeposits,
      performanceMilestones,
      significantDrawdowns,
      systemAlerts,
      thresholds
    } = body

    // Validate thresholds if provided
    if (thresholds) {
      if (thresholds.largeDepositAmount !== undefined) {
        if (typeof thresholds.largeDepositAmount !== 'number' || thresholds.largeDepositAmount < 0) {
          return NextResponse.json(
            { error: 'Large deposit amount must be a non-negative number' },
            { status: 400 }
          )
        }
      }

      if (thresholds.drawdownPercentage !== undefined) {
        if (typeof thresholds.drawdownPercentage !== 'number' || 
            thresholds.drawdownPercentage < 0 || 
            thresholds.drawdownPercentage > 100) {
          return NextResponse.json(
            { error: 'Drawdown percentage must be between 0 and 100' },
            { status: 400 }
          )
        }
      }
    }

    const updates: any = {}
    if (typeof largeDeposits === 'boolean') updates.largeDeposits = largeDeposits
    if (typeof performanceMilestones === 'boolean') updates.performanceMilestones = performanceMilestones
    if (typeof significantDrawdowns === 'boolean') updates.significantDrawdowns = significantDrawdowns
    if (typeof systemAlerts === 'boolean') updates.systemAlerts = systemAlerts
    if (thresholds) updates.thresholds = thresholds

    const updatedPreferences = await notificationService.updateUserPreferences(
      user._id,
      updates
    )

    return NextResponse.json(updatedPreferences)
  } catch (error) {
    console.error('Error updating notification preferences:', error)
    return NextResponse.json(
      { error: 'Failed to update notification preferences' },
      { status: 500 }
    )
  }
}