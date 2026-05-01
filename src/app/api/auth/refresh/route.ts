import { NextRequest, NextResponse } from 'next/server'
import { AuthService } from '@/services/auth'
import { ApiResponse, AuthToken } from '@/types'

/**
 * POST /api/auth/refresh
 * Refresh access token using refresh token
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { refreshToken } = body
    
    if (!refreshToken) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Refresh token is required'
      }, { status: 400 })
    }
    
    // Refresh token
    const newAuthToken = await AuthService.refreshToken(refreshToken)
    
    // Create response
    const response = NextResponse.json<ApiResponse<AuthToken>>({
      success: true,
      data: newAuthToken,
      message: 'Token refreshed successfully'
    })
    
    // Update auth cookie with new token
    response.cookies.set('auth-token', newAuthToken.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 24 * 60 * 60, // 24 hours
      path: '/'
    })
    
    return response
    
  } catch (error) {
    console.error('Token refresh error:', error)
    
    const errorMessage = error instanceof Error ? error.message : 'Token refresh failed'
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: errorMessage
    }, { status: 401 })
  }
}

/**
 * OPTIONS /api/auth/refresh
 * Handle CORS preflight requests
 */
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  })
}