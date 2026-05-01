import { NextRequest, NextResponse } from 'next/server'
import { verifyToken } from '@/utils/jwt'
import { UserRole } from '@/types'

/**
 * Next.js Middleware for Route Protection and Role-Based Access Control
 * 
 * This middleware runs on every request and handles:
 * - Authentication verification for protected routes
 * - Role-based access control for fund manager vs investor routes
 * - Automatic redirects for unauthorized access
 */

// Define route patterns and their access requirements
const ROUTE_PERMISSIONS = {
  // Public routes (no authentication required)
  public: [
    '/',
    '/login',
    '/wallet-login',
    '/api/auth/login',
    '/api/auth/logout',
    '/api/auth/challenge',
    '/api/auth/wallet',
    '/_next',
    '/favicon.ico',
    '/api/health'
  ],
  
  // Routes requiring authentication but no specific role
  authenticated: [
    '/dashboard',
    '/profile',
    '/api/user/profile'
  ],
  
  // Routes requiring fund manager role
  fundManager: [
    '/admin',
    '/funds/create',
    '/funds/manage',
    '/analytics/advanced',
    '/api/admin',
    '/api/funds/create',
    '/api/funds/manage',
    '/api/analytics/advanced',
    '/api/users/list'
  ],
  
  // Routes for investors (read-only access)
  investor: [
    '/portfolio',
    '/performance',
    '/api/portfolio/view',
    '/api/performance/view'
  ]
}

/**
 * Check if a path matches any pattern in the given array
 */
function matchesPattern(path: string, patterns: string[]): boolean {
  return patterns.some(pattern => {
    if (pattern.endsWith('*')) {
      return path.startsWith(pattern.slice(0, -1))
    }
    return path === pattern || path.startsWith(pattern + '/')
  })
}

/**
 * Extract token from request (Authorization header or cookie)
 * Task 9.1: Support both 'authToken' (wallet auth) and 'auth-token' (legacy)
 */
function extractToken(request: NextRequest): string | null {
  // Try Authorization header first
  const authHeader = request.headers.get('authorization')
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7)
  }
  
  // Try wallet auth token cookie (authToken)
  const walletToken = request.cookies.get('authToken')?.value
  if (walletToken) {
    return walletToken
  }
  
  // Try legacy auth token cookie (auth-token)
  const legacyToken = request.cookies.get('auth-token')?.value
  return legacyToken || null
}

/**
 * Get user info from token
 * Task 9.1: Extract wallet address and role from JWT payload
 */
function getUserInfoFromToken(token: string): { role: UserRole; walletAddress: string } | null {
  try {
    const payload = verifyToken(token, 'access')
    if (!payload || !payload.role) {
      return null
    }
    
    // Extract wallet address from userId field (for wallet auth)
    // userId contains the wallet address for wallet-based authentication
    const walletAddress = payload.userId || ''
    
    return {
      role: payload.role,
      walletAddress
    }
  } catch (error) {
    return null
  }
}

/**
 * Create redirect response to login page
 */
function redirectToLogin(request: NextRequest): NextResponse {
  const loginUrl = new URL('/login', request.url)
  loginUrl.searchParams.set('redirect', request.nextUrl.pathname)
  return NextResponse.redirect(loginUrl)
}

/**
 * Create unauthorized response for API routes
 */
function createUnauthorizedResponse(message: string): NextResponse {
  return NextResponse.json({
    success: false,
    error: message
  }, { status: 401 })
}

/**
 * Create forbidden response for insufficient permissions
 */
function createForbiddenResponse(message: string): NextResponse {
  return NextResponse.json({
    success: false,
    error: message
  }, { status: 403 })
}

/**
 * Main middleware function
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  
  // Skip middleware for static files and Next.js internals
  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/static/') ||
    pathname.includes('.') && !pathname.startsWith('/api/')
  ) {
    return NextResponse.next()
  }
  
  // Check if route is public (no authentication required)
  if (matchesPattern(pathname, ROUTE_PERMISSIONS.public)) {
    return NextResponse.next()
  }
  
  // Extract and verify token
  const token = extractToken(request)
  
  if (!token) {
    // No token provided
    if (pathname.startsWith('/api/')) {
      return createUnauthorizedResponse('Authentication required')
    } else {
      return redirectToLogin(request)
    }
  }
  
  // Verify token and get user info
  const userInfo = getUserInfoFromToken(token)
  
  if (!userInfo) {
    // Invalid or expired token
    if (pathname.startsWith('/api/')) {
      return createUnauthorizedResponse('Invalid or expired token')
    } else {
      return redirectToLogin(request)
    }
  }
  
  const { role: userRole, walletAddress } = userInfo

  // Reports UI is for fund managers and investors only (not platform admins)
  if (pathname === '/reports' || pathname.startsWith('/reports/')) {
    if (userRole === 'admin') {
      return NextResponse.redirect(new URL('/dashboard', request.url))
    }
  }
  
  // Check role-based permissions
  
  // Fund manager routes - only fund managers allowed
  if (matchesPattern(pathname, ROUTE_PERMISSIONS.fundManager)) {
    if (userRole !== 'fund_manager') {
      if (pathname.startsWith('/api/')) {
        return createForbiddenResponse('Fund manager access required')
      } else {
        // Redirect to appropriate dashboard based on role
        const dashboardUrl = new URL('/dashboard', request.url)
        return NextResponse.redirect(dashboardUrl)
      }
    }
  }
  
  // Investor routes - both fund managers and investors allowed (fund managers have full access)
  if (matchesPattern(pathname, ROUTE_PERMISSIONS.investor)) {
    if (userRole !== 'fund_manager' && userRole !== 'investor') {
      if (pathname.startsWith('/api/')) {
        return createForbiddenResponse('Investor access required')
      } else {
        return redirectToLogin(request)
      }
    }
  }
  
  // Authenticated routes - any authenticated user allowed
  if (matchesPattern(pathname, ROUTE_PERMISSIONS.authenticated)) {
    // User is already authenticated (token verified above)
    // Add user info to request headers for API routes
    // Task 9.1: Include wallet address in headers
    if (pathname.startsWith('/api/')) {
      const requestHeaders = new Headers(request.headers)
      requestHeaders.set('x-user-role', userRole)
      requestHeaders.set('x-user-token', token)
      requestHeaders.set('x-wallet-address', walletAddress)
      
      return NextResponse.next({
        request: {
          headers: requestHeaders
        }
      })
    }
  }
  
  // Default: allow access for authenticated users
  // Add wallet address header for all API routes
  if (pathname.startsWith('/api/')) {
    const requestHeaders = new Headers(request.headers)
    requestHeaders.set('x-user-role', userRole)
    requestHeaders.set('x-user-token', token)
    requestHeaders.set('x-wallet-address', walletAddress)
    
    return NextResponse.next({
      request: {
        headers: requestHeaders
      }
    })
  }
  
  return NextResponse.next()
}

/**
 * Configure which routes the middleware should run on
 */
export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder files
     */
    '/((?!_next/static|_next/image|favicon.ico|public/).*)',
  ],
}