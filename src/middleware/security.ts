import { NextRequest, NextResponse } from 'next/server'
import { enforceHTTPS, addSecurityHeaders, checkRateLimit, createRateLimitResponse } from '@/lib/security'

/**
 * Security middleware for HTTPS enforcement and security headers
 * Validates Requirements 9.1, 9.5
 */

/**
 * Apply security middleware to requests
 */
export async function securityMiddleware(request: NextRequest): Promise<NextResponse | null> {
  // Enforce HTTPS
  const httpsRedirect = enforceHTTPS(request)
  if (httpsRedirect) {
    return httpsRedirect
  }

  // Rate limiting for API routes
  if (request.nextUrl.pathname.startsWith('/api/')) {
    const clientIP = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown'
    const userAgent = request.headers.get('user-agent') || 'unknown'
    const identifier = `${clientIP}:${userAgent}`

    // Different rate limits for different endpoints
    let rateLimitConfig = {
      windowMs: 15 * 60 * 1000, // 15 minutes
      maxRequests: 100 // 100 requests per 15 minutes
    }

    // Stricter limits for auth endpoints
    if (request.nextUrl.pathname.startsWith('/api/auth/')) {
      rateLimitConfig = {
        windowMs: 15 * 60 * 1000, // 15 minutes
        maxRequests: 10 // 10 auth requests per 15 minutes
      }
    }

    const rateLimit = checkRateLimit(identifier, rateLimitConfig)
    
    if (!rateLimit.allowed) {
      return createRateLimitResponse(rateLimit.resetTime)
    }

    // Add rate limit headers to response
    const response = NextResponse.next()
    response.headers.set('X-RateLimit-Limit', rateLimitConfig.maxRequests.toString())
    response.headers.set('X-RateLimit-Remaining', rateLimit.remaining.toString())
    response.headers.set('X-RateLimit-Reset', rateLimit.resetTime.toString())
    
    return addSecurityHeaders(response)
  }

  return null
}

/**
 * Wrap API handler with security middleware
 */
export function withSecurity(
  handler: (request: NextRequest, ...args: any[]) => Promise<NextResponse>
) {
  return async (request: NextRequest, ...args: any[]): Promise<NextResponse> => {
    // Apply security middleware
    const securityResponse = await securityMiddleware(request)
    if (securityResponse && securityResponse.status >= 300) {
      return securityResponse
    }

    // Execute the original handler
    const response = await handler(request, ...args)
    
    // Add security headers to the response
    return addSecurityHeaders(response)
  }
}

/**
 * Security configuration for different environments
 */
export const securityConfig = {
  development: {
    enforceHTTPS: false,
    strictCSP: false,
    rateLimiting: false
  },
  production: {
    enforceHTTPS: true,
    strictCSP: true,
    rateLimiting: true
  },
  test: {
    enforceHTTPS: false,
    strictCSP: false,
    rateLimiting: false
  }
}

/**
 * Get current security configuration
 */
export function getSecurityConfig() {
  const env = process.env.NODE_ENV || 'development'
  return securityConfig[env as keyof typeof securityConfig] || securityConfig.development
}