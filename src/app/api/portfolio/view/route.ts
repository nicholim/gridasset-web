import { NextRequest, NextResponse } from 'next/server'
import { requireInvestorOrFundManagerAPI, getUserFromHeaders } from '@/middleware/auth'
import { ApiResponse, Position, NAVData } from '@/types'

/**
 * GET /api/portfolio/view
 * View portfolio data - Investor and Fund Manager access
 */
export async function GET(request: NextRequest) {
  try {
    // Check investor or fund manager authorization
    const authError = await requireInvestorOrFundManagerAPI(request)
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
    
    // Get query parameters
    const { searchParams } = new URL(request.url)
    const fundId = searchParams.get('fundId')
    
    if (!fundId) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Fund ID is required'
      }, { status: 400 })
    }
    
    // Mock portfolio data (in real implementation, fetch from database)
    const positions: Position[] = [
      {
        _id: 'pos_1',
        fundId,
        symbol: 'ETH',
        contractAddress: '0x...',
        quantity: 100,
        costBasis: 2000,
        currentPrice: 2500,
        currentValue: 250000,
        unrealizedPnL: 50000,
        allocationPercentage: 60,
        lastUpdated: new Date(),
        metadata: {
          assetClass: 'Cryptocurrency',
          sector: 'DeFi',
          region: 'Global'
        }
      },
      {
        _id: 'pos_2',
        fundId,
        symbol: 'BTC',
        contractAddress: '0x...',
        quantity: 5,
        costBasis: 40000,
        currentPrice: 45000,
        currentValue: 225000,
        unrealizedPnL: 25000,
        allocationPercentage: 40,
        lastUpdated: new Date(),
        metadata: {
          assetClass: 'Cryptocurrency',
          sector: 'Store of Value',
          region: 'Global'
        }
      }
    ]
    
    const navData: NAVData = {
      current: 1.15,
      previous: 1.12,
      change: 0.03,
      changePercent: 2.68,
      timestamp: new Date()
    }
    
    const portfolioData = {
      positions,
      nav: navData,
      totalValue: positions.reduce((sum, pos) => sum + pos.currentValue, 0),
      totalUnrealizedPnL: positions.reduce((sum, pos) => sum + pos.unrealizedPnL, 0),
      userRole: currentUser.role // Include user role for frontend logic
    }
    
    return NextResponse.json<ApiResponse<typeof portfolioData>>({
      success: true,
      data: portfolioData,
      message: 'Portfolio data retrieved successfully'
    })
    
  } catch (error) {
    console.error('View portfolio error:', error)
    
    const errorMessage = error instanceof Error ? error.message : 'Failed to retrieve portfolio data'
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: errorMessage
    }, { status: 500 })
  }
}

/**
 * OPTIONS /api/portfolio/view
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