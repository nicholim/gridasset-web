import { NextRequest, NextResponse } from 'next/server'
import { ApiResponse } from '@/types'

/**
 * GET /api/health
 * Health check endpoint - Public access
 */
export async function GET(request: NextRequest) {
  try {
    const healthData = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      version: '1.0.0',
      services: {
        auth: 'operational',
        database: 'operational', // In real implementation, check actual database
        blockchain: 'operational' // In real implementation, check blockchain connection
      }
    }
    
    return NextResponse.json<ApiResponse<typeof healthData>>({
      success: true,
      data: healthData,
      message: 'Service is healthy'
    })
    
  } catch (error) {
    console.error('Health check error:', error)
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: 'Service unhealthy'
    }, { status: 500 })
  }
}

/**
 * OPTIONS /api/health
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