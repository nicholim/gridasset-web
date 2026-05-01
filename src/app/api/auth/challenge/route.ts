import { NextRequest, NextResponse } from 'next/server'
import { walletAuthService, Challenge } from '@/services/walletAuth'
import { ApiResponse } from '@/types'

/**
 * POST /api/auth/challenge
 * Generate authentication challenge for wallet address
 * 
 * Requirements: 3.1, 3.2, 3.3, 9.1
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { walletAddress } = body
    
    // Validate request body
    if (!walletAddress) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Wallet address is required'
      }, { status: 400 })
    }
    
    // Validate wallet address format (Requirement 9.1)
    if (!walletAuthService.isValidWalletAddress(walletAddress)) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Invalid wallet address format'
      }, { status: 400 })
    }
    
    // Generate challenge (Requirements 3.1, 3.2, 3.3)
    const challenge = walletAuthService.generateChallenge(walletAddress)
    
    return NextResponse.json<ApiResponse<Challenge>>({
      success: true,
      data: challenge
    })
    
  } catch (error) {
    console.error('Challenge generation error:', error)
    
    const errorMessage = error instanceof Error ? error.message : 'Failed to generate challenge'
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: errorMessage
    }, { status: 500 })
  }
}

/**
 * OPTIONS /api/auth/challenge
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
