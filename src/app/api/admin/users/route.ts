import { NextRequest, NextResponse } from 'next/server'
import { AuthService } from '@/services/auth'
import { requireFundManagerAPI, getUserFromHeaders } from '@/middleware/auth'
import { ApiResponse, User } from '@/types'

/**
 * GET /api/admin/users
 * List all users - Fund Manager only
 */
export async function GET(request: NextRequest) {
  try {
    // Check fund manager authorization
    const authError = await requireFundManagerAPI(request)
    if (authError) {
      return authError
    }
    
    // Get authenticated user from headers
    const currentUser = await getUserFromHeaders(request)
    if (!currentUser) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Authentication failed'
      }, { status: 401 })
    }
    
    // Get user token from headers for service call
    const token = request.headers.get('x-user-token')
    if (!token) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Token not found'
      }, { status: 401 })
    }
    
    // List all users
    const users = await AuthService.listUsers(token)
    
    return NextResponse.json<ApiResponse<User[]>>({
      success: true,
      data: users,
      message: 'Users retrieved successfully'
    })
    
  } catch (error) {
    console.error('List users error:', error)
    
    const errorMessage = error instanceof Error ? error.message : 'Failed to retrieve users'
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: errorMessage
    }, { status: 500 })
  }
}

/**
 * OPTIONS /api/admin/users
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