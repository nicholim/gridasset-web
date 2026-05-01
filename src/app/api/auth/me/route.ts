import { NextRequest, NextResponse } from 'next/server'
import { verifyToken } from '@/utils/jwt'
import { ApiResponse, User } from '@/types'

/**
 * GET /api/auth/me
 * Get current user information from token
 * 
 * Updated to support wallet-based authentication
 * Requirements: 6.2, 6.3
 */
export async function GET(request: NextRequest) {
  try {
    // Get token from Authorization header or cookie
    const authHeader = request.headers.get('authorization')
    const cookieToken = request.cookies.get('auth-token')?.value
    
    const token = authHeader?.replace('Bearer ', '') || cookieToken
    
    if (!token) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'No token provided'
      }, { status: 401 })
    }
    
    // Verify JWT token and extract payload
    const payload = verifyToken(token, 'access')
    
    if (!payload) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Invalid or expired token'
      }, { status: 401 })
    }
    
    // Create User object from JWT payload
    // The JWT already has the correct role ('fund_manager' or 'investor')
    const user: User = {
      _id: payload.userId,
      email: payload.email,
      role: payload.role, // This is already 'fund_manager' or 'investor'
      createdAt: new Date(payload.iat! * 1000)
    }
    
    return NextResponse.json<ApiResponse<User>>({
      success: true,
      data: user
    })
    
  } catch (error) {
    console.error('Get user error:', error)
    
    const errorMessage = error instanceof Error ? error.message : 'Failed to get user information'
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: errorMessage
    }, { status: 401 })
  }
}

/**
 * OPTIONS /api/auth/me
 * Handle CORS preflight requests
 */
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  })
}