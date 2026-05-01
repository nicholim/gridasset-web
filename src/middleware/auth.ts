import { NextRequest, NextResponse } from 'next/server'
import { AuthService } from '@/services/auth'
import { walletAuthService } from '@/services/walletAuth'
import { UserRole, ApiResponse } from '@/types'

/**
 * Authentication middleware for API routes
 * Verifies JWT tokens and provides user context
 */

export interface AuthenticatedRequest extends NextRequest {
  user?: {
    _id: string
    email: string
    role: UserRole
    createdAt: Date
    lastLogin?: Date
  }
}

/**
 * Extract token from request
 * @param request - Next.js request object
 * @returns string | null - JWT token or null if not found
 */
function extractToken(request: NextRequest): string | null {
  // Try Authorization header first
  const authHeader = request.headers.get('authorization')
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7)
  }
  
  // Try cookie as fallback
  const cookieToken = request.cookies.get('auth-token')?.value
  return cookieToken || null
}

/**
 * Middleware to require authentication
 * @param request - Next.js request object
 * @returns NextResponse or null to continue
 */
export async function requireAuth(request: NextRequest): Promise<NextResponse | null> {
  try {
    const token = extractToken(request)
    
    if (!token) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Authentication required'
      }, { status: 401 })
    }
    
    // Verify token and get user
    const user = await AuthService.authorize(token)
    
    // Add user to request context (this is conceptual - Next.js doesn't support this directly)
    // In practice, you would pass the user data to your API handlers
    
    return null // Continue to next middleware/handler
    
  } catch (error) {
    console.error('Authentication middleware error:', error)
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: 'Invalid or expired token'
    }, { status: 401 })
  }
}

/**
 * Middleware to require specific role
 * @param requiredRole - Required user role
 * @returns Middleware function
 */
export function requireRole(requiredRole: UserRole) {
  return async (request: NextRequest): Promise<NextResponse | null> => {
    try {
      const token = extractToken(request)
      
      if (!token) {
        return NextResponse.json<ApiResponse<null>>({
          success: false,
          error: 'Authentication required'
        }, { status: 401 })
      }
      
      // Verify token and check role
      const user = await AuthService.authorize(token, requiredRole)
      
      return null // Continue to next middleware/handler
      
    } catch (error) {
      console.error('Role authorization middleware error:', error)
      
      const errorMessage = error instanceof Error ? error.message : 'Access denied'
      const statusCode = errorMessage.includes('Insufficient permissions') ? 403 : 401
      
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: errorMessage
      }, { status: statusCode })
    }
  }
}

/**
 * Middleware to require fund manager role
 */
export const requireFundManager = requireRole('fund_manager')

/**
 * Middleware to optionally authenticate (doesn't fail if no token)
 * @param request - Next.js request object
 * @returns User object or null
 */
export async function optionalAuth(request: NextRequest) {
  try {
    const token = extractToken(request)
    
    if (!token) {
      return null
    }
    
    return await AuthService.authorize(token)
    
  } catch (error) {
    // Silently fail for optional auth
    return null
  }
}

/**
 * Helper function to get authenticated user from request
 * Supports both wallet-based auth (primary) and email-based auth (fallback)
 * @param request - Next.js request object
 * @returns Promise<{ _id: string, role: UserRole, walletAddress?: string }> - Authenticated user
 * @throws Error if not authenticated
 */
export async function getAuthenticatedUser(request: NextRequest) {
  const token = extractToken(request)
  
  if (!token) {
    throw new Error('Authentication required')
  }
  
  // Try wallet auth first (primary auth method)
  try {
    const walletUser = await walletAuthService.authorize(token)
    // Role is already fund_manager or investor from walletAuth
    return {
      _id: walletUser.walletAddress,
      role: walletUser.role,
      walletAddress: walletUser.walletAddress,
    }
  } catch {
    // Fall back to email-based auth
    return await AuthService.authorize(token)
  }
}

/**
 * Helper function to check if user has permission for resource
 * @param request - Next.js request object
 * @param resource - Resource identifier
 * @param action - Action to perform
 * @returns Promise<boolean> - True if authorized
 */
export async function hasPermission(
  request: NextRequest,
  resource: string,
  action: 'read' | 'write' | 'admin' = 'read'
): Promise<boolean> {
  try {
    const token = extractToken(request)
    
    if (!token) {
      return false
    }
    
    return await AuthService.hasPermission(token, resource, action)
    
  } catch (error) {
    return false
  }
}

/**
 * Get user from request headers (set by Next.js middleware)
 * @param request - Next.js request object
 * @returns User object or null
 */
export async function getUserFromHeaders(request: NextRequest) {
  try {
    const userRole = request.headers.get('x-user-role') as UserRole
    const token = request.headers.get('x-user-token')
    
    if (!token || !userRole) {
      return null
    }
    
    return await AuthService.authorize(token)
    
  } catch (error) {
    return null
  }
}

/**
 * Middleware for API routes that require fund manager role
 * @param request - Next.js request object
 * @returns NextResponse or null to continue
 */
export async function requireFundManagerAPI(request: NextRequest): Promise<NextResponse | null> {
  try {
    const userRole = request.headers.get('x-user-role') as UserRole
    
    if (!userRole) {
      // No user role header means no authentication
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Authentication required'
      }, { status: 401 })
    }
    
    if (userRole !== 'fund_manager' && userRole !== 'admin') {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Fund manager or admin access required'
      }, { status: 403 })
    }
    
    return null // Continue to handler
    
  } catch (error) {
    console.error('Fund manager middleware error:', error)
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: 'Authorization failed'
    }, { status: 401 })
  }
}

/**
 * Middleware for API routes that require investor or fund manager role
 * @param request - Next.js request object
 * @returns NextResponse or null to continue
 */
export async function requireInvestorOrFundManagerAPI(request: NextRequest): Promise<NextResponse | null> {
  try {
    const userRole = request.headers.get('x-user-role') as UserRole
    
    if (userRole !== 'fund_manager' && userRole !== 'investor' && userRole !== 'admin') {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Investor or fund manager access required'
      }, { status: 403 })
    }
    
    return null // Continue to handler
    
  } catch (error) {
    console.error('Investor/Fund manager middleware error:', error)
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: 'Authorization failed'
    }, { status: 401 })
  }
}

/**
 * Create error response for authentication failures
 * @param message - Error message
 * @param status - HTTP status code
 * @returns NextResponse with error
 */
export function createAuthErrorResponse(message: string, status = 401): NextResponse {
  return NextResponse.json<ApiResponse<null>>({
    success: false,
    error: message
  }, { status })
}

/**
 * Wrapper function to apply authentication middleware to API handlers
 * @param handler - API route handler
 * @param options - Middleware options
 * @returns Wrapped handler with authentication
 */
export function withAuth(
  handler: (request: NextRequest, user: any) => Promise<NextResponse>,
  options: {
    requiredRole?: UserRole
    optional?: boolean
  } = {}
) {
  return async (request: NextRequest): Promise<NextResponse> => {
    try {
      const token = extractToken(request)
      
      if (!token) {
        if (options.optional) {
          return handler(request, null)
        }
        return createAuthErrorResponse('Authentication required')
      }
      
      const user = await AuthService.authorize(token, options.requiredRole)
      return handler(request, user)
      
    } catch (error) {
      console.error('Auth wrapper error:', error)
      
      const errorMessage = error instanceof Error ? error.message : 'Authentication failed'
      const statusCode = errorMessage.includes('Insufficient permissions') ? 403 : 401
      
      return createAuthErrorResponse(errorMessage, statusCode)
    }
  }
}

export default {
  requireAuth,
  requireRole,
  requireFundManager,
  optionalAuth,
  getAuthenticatedUser,
  hasPermission,
  getUserFromHeaders,
  requireFundManagerAPI,
  requireInvestorOrFundManagerAPI,
  createAuthErrorResponse,
  withAuth,
}