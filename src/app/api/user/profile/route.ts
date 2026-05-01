import { NextRequest, NextResponse } from 'next/server'
import { getUserFromHeaders } from '@/middleware/auth'
import { ApiResponse, User } from '@/types'

/**
 * GET /api/user/profile
 * Get current user profile - Any authenticated user
 */
export async function GET(request: NextRequest) {
  try {
    // Get authenticated user from headers (set by Next.js middleware)
    const currentUser = await getUserFromHeaders(request)
    
    if (!currentUser) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Authentication required'
      }, { status: 401 })
    }
    
    // Return user profile (excluding sensitive data)
    const userProfile: User = {
      _id: currentUser._id,
      email: currentUser.email,
      role: currentUser.role,
      createdAt: currentUser.createdAt,
      lastLogin: currentUser.lastLogin
    }
    
    return NextResponse.json<ApiResponse<User>>({
      success: true,
      data: userProfile,
      message: 'Profile retrieved successfully'
    })
    
  } catch (error) {
    console.error('Get profile error:', error)
    
    const errorMessage = error instanceof Error ? error.message : 'Failed to retrieve profile'
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: errorMessage
    }, { status: 500 })
  }
}

/**
 * PUT /api/user/profile
 * Update user profile - Any authenticated user
 */
export async function PUT(request: NextRequest) {
  try {
    // Get authenticated user from headers
    const currentUser = await getUserFromHeaders(request)
    
    if (!currentUser) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Authentication required'
      }, { status: 401 })
    }
    
    // Parse request body
    const body = await request.json()
    
    // For this demo, we'll only allow updating non-sensitive fields
    // In a real implementation, you would update the database
    const allowedUpdates = ['displayName', 'preferences']
    const updates = Object.keys(body).reduce((acc, key) => {
      if (allowedUpdates.includes(key)) {
        acc[key] = body[key]
      }
      return acc
    }, {} as any)
    

    // Return updated profile (mock response)
    const updatedProfile: User = {
      ...currentUser,
      // In real implementation, merge with database updates
    }
    
    return NextResponse.json<ApiResponse<User>>({
      success: true,
      data: updatedProfile,
      message: 'Profile updated successfully'
    })
    
  } catch (error) {
    console.error('Update profile error:', error)
    
    const errorMessage = error instanceof Error ? error.message : 'Failed to update profile'
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: errorMessage
    }, { status: 500 })
  }
}

/**
 * OPTIONS /api/user/profile
 * Handle CORS preflight requests
 */
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  })
}