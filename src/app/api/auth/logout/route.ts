import { NextRequest, NextResponse } from 'next/server'
import { walletAuthService } from '@/services/walletAuth'
import { ApiResponse } from '@/types'

/**
 * POST /api/auth/logout
 * Logout user by blacklisting token and clearing cookies
 * 
 * Updated to support wallet-based authentication
 * Requirements: 6.8
 */
export async function POST(request: NextRequest) {
  try {
    // Get token from Authorization header or cookies (check both cookie names)
    const authHeader = request.headers.get('authorization')
    const cookieToken = request.cookies.get('auth-token')?.value
    const walletCookieToken = request.cookies.get('authToken')?.value
    
    const token = authHeader?.replace('Bearer ', '') || cookieToken || walletCookieToken
    
    if (!token) {
      // Even without a token, still clear cookies and return success
      // This handles edge cases where token is already expired/invalid
      const response = NextResponse.json<ApiResponse<null>>({
        success: true,
        message: 'Logout successful (no active session)'
      })
      
      const cookieOptions = {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict' as const,
        maxAge: 0,
        path: '/'
      }
      
      response.cookies.set('auth-token', '', cookieOptions)
      response.cookies.set('authToken', '', cookieOptions)
      
      return response
    }
    
    // Logout user (blacklist token) - works with wallet-based tokens
    await walletAuthService.logout(token)
    
    // Create response
    const response = NextResponse.json<ApiResponse<null>>({
      success: true,
      message: 'Logout successful'
    })
    
    // Clear ALL auth cookies (both naming conventions for compatibility)
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict' as const,
      maxAge: 0,
      path: '/'
    }
    
    // Clear auth-token cookie (legacy/standard)
    response.cookies.set('auth-token', '', cookieOptions)
    
    // Clear authToken cookie (wallet auth)
    response.cookies.set('authToken', '', cookieOptions)
    
    return response
    
  } catch (error) {
    console.error('Logout error:', error)
    
    const errorMessage = error instanceof Error ? error.message : 'Logout failed'
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: errorMessage
    }, { status: 500 })
  }
}

/**
 * OPTIONS /api/auth/logout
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