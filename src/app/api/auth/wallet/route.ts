import { NextRequest, NextResponse } from 'next/server'
import { walletAuthService, Challenge, AuthToken } from '@/services/walletAuth'
import { ApiResponse } from '@/types'

/**
 * POST /api/auth/wallet
 * Authenticate user with wallet signature
 * 
 * Requirements: 3.2, 3.5, 3.6, 3.7, 3.8, 6.1, 6.2, 6.3, 6.4, 6.8, 9.1
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { walletAddress, challenge, signature } = body
    
    // Validate request body
    if (!walletAddress || !challenge || !signature) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Wallet address, challenge, and signature are required'
      }, { status: 400 })
    }
    
    // Validate wallet address format (Requirement 9.1)
    if (!walletAuthService.isValidWalletAddress(walletAddress)) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Invalid wallet address format'
      }, { status: 400 })
    }
    
    // Validate challenge structure
    if (!challenge.message || !challenge.nonce || !challenge.timestamp || !challenge.expiresAt) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Invalid challenge format'
      }, { status: 400 })
    }
    
    // Convert expiresAt string to Date if needed
    const challengeWithDate: Challenge = {
      ...challenge,
      expiresAt: new Date(challenge.expiresAt)
    }
    
    // Authenticate user (Requirements 3.5, 3.6, 3.7, 3.8, 6.1, 6.2, 6.3, 6.4)
    const authToken = await walletAuthService.authenticate(
      walletAddress,
      challengeWithDate,
      signature
    )
    
    // Create response with secure cookie
    const response = NextResponse.json<ApiResponse<AuthToken>>({
      success: true,
      data: authToken,
      message: 'Authentication successful'
    })
    
    // Set secure HTTP-only cookie for token (Requirement 6.8)
    response.cookies.set('auth-token', authToken.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 24 * 60 * 60, // 24 hours
      path: '/'
    })
    
    return response
    
  } catch (error) {
    console.error('Wallet authentication error:', error)
    
    const errorMessage = error instanceof Error ? error.message : 'Authentication failed'
    
    // Determine appropriate status code based on error
    let statusCode = 401
    if (errorMessage.includes('expired')) {
      statusCode = 401
    } else if (errorMessage.includes('Invalid')) {
      statusCode = 400
    }
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: errorMessage
    }, { status: statusCode })
  }
}

/**
 * OPTIONS /api/auth/wallet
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
