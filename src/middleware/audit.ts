import { NextRequest, NextResponse } from 'next/server'
import { auditLogService } from '@/services/auditLog'
import { getAuthenticatedUser, optionalAuth } from '@/middleware/auth'
import { AuditLogAction } from '@/types'

/**
 * Audit middleware for automatic logging of API requests
 * Validates Requirement 9.2
 */

interface AuditConfig {
  action?: AuditLogAction
  resource?: string
  logSuccess?: boolean
  logFailure?: boolean
  includeRequestBody?: boolean
  includeResponseBody?: boolean
}

/**
 * Extract resource and action from request path
 */
function extractResourceAndAction(pathname: string, method: string): {
  resource: string
  action: AuditLogAction
} {
  const pathParts = pathname.split('/').filter(Boolean)
  
  // Remove 'api' from path parts
  if (pathParts[0] === 'api') {
    pathParts.shift()
  }

  let resource = pathParts.join('/')
  let action: AuditLogAction

  // Map HTTP methods to audit actions
  switch (method.toUpperCase()) {
    case 'GET':
      action = 'view'
      break
    case 'POST':
      action = 'create'
      break
    case 'PUT':
    case 'PATCH':
      action = 'update'
      break
    case 'DELETE':
      action = 'delete'
      break
    default:
      action = 'view'
  }

  // Special cases for specific endpoints
  if (pathname.includes('/export')) {
    action = 'export'
  } else if (pathname.includes('/auth/login')) {
    resource = 'authentication'
    action = 'login'
  } else if (pathname.includes('/auth/logout')) {
    resource = 'authentication'
    action = 'logout'
  } else if (pathname.includes('/auth/refresh')) {
    resource = 'authentication'
    action = 'refresh_token'
  }

  return { resource, action }
}

/**
 * Audit middleware wrapper for API routes
 */
export function withAudit(
  handler: (request: NextRequest, ...args: any[]) => Promise<NextResponse>,
  config: AuditConfig = {}
) {
  return async (request: NextRequest, ...args: any[]): Promise<NextResponse> => {
    const startTime = Date.now()
    let response: NextResponse
    let success = true
    let errorMessage: string | undefined

    try {
      // Execute the original handler
      response = await handler(request, ...args)
      success = response.status < 400
    } catch (error) {
      success = false
      errorMessage = error instanceof Error ? error.message : 'Unknown error'
      
      // Create error response
      response = NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      )
    }

    // Log the request if configured to do so
    const shouldLog = (success && config.logSuccess !== false) || 
                     (!success && config.logFailure !== false)

    if (shouldLog) {
      try {
        // Try to get authenticated user, but don't fail if not authenticated
        const user = await optionalAuth(request)
        
        if (user) {
          const { resource, action } = config.resource && config.action 
            ? { resource: config.resource, action: config.action }
            : extractResourceAndAction(request.nextUrl.pathname, request.method)

          // Extract resource ID from URL if present
          const pathParts = request.nextUrl.pathname.split('/').filter(Boolean)
          const resourceId = pathParts.length > 2 && pathParts[pathParts.length - 1].match(/^[a-f\d]{24}$/i)
            ? pathParts[pathParts.length - 1]
            : undefined

          // Prepare audit details
          const details: Record<string, any> = {
            method: request.method,
            path: request.nextUrl.pathname,
            query: Object.fromEntries(request.nextUrl.searchParams.entries()),
            statusCode: response.status,
            responseTime: Date.now() - startTime
          }

          // Include request body if configured and not sensitive
          if (config.includeRequestBody && request.method !== 'GET') {
            try {
              const body = await request.clone().json()
              // Remove sensitive fields
              const sanitizedBody = { ...body }
              const sensitiveFields = ['password', 'token', 'secret', 'key']
              for (const field of sensitiveFields) {
                if (sanitizedBody[field]) {
                  sanitizedBody[field] = '[REDACTED]'
                }
              }
              details.requestBody = sanitizedBody
            } catch {
              // Ignore if body is not JSON
            }
          }

          // Log the action
          await auditLogService.logAction({
            userId: user._id,
            userEmail: user.email,
            userRole: user.role,
            action,
            resource,
            resourceId,
            details,
            success,
            errorMessage,
            ipAddress: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
            userAgent: request.headers.get('user-agent') || undefined
          })
        } else if (!success) {
          // Log failed requests even without authentication
          const { resource, action } = extractResourceAndAction(request.nextUrl.pathname, request.method)
          
          await auditLogService.logAction({
            userId: 'anonymous',
            userEmail: 'anonymous',
            userRole: 'investor', // Default role for anonymous users
            action,
            resource,
            details: {
              method: request.method,
              path: request.nextUrl.pathname,
              statusCode: response.status,
              responseTime: Date.now() - startTime
            },
            success,
            errorMessage,
            ipAddress: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
            userAgent: request.headers.get('user-agent') || undefined
          })
        }
      } catch (auditError) {
        // Don't fail the request if audit logging fails
        console.error('Audit logging error:', auditError)
      }
    }

    return response
  }
}

/**
 * Middleware for automatic audit logging of all API requests
 */
export async function auditMiddleware(request: NextRequest): Promise<NextResponse | null> {
  // Only audit API routes
  if (!request.nextUrl.pathname.startsWith('/api/')) {
    return null
  }

  // Skip audit logging for health checks and non-sensitive endpoints
  const skipPaths = ['/api/health']
  if (skipPaths.some(path => request.nextUrl.pathname.startsWith(path))) {
    return null
  }

  // This middleware just sets up the context, actual logging happens in withAudit
  return null
}

/**
 * Log authentication events
 */
export async function logAuthEvent(
  request: NextRequest,
  userId: string,
  userEmail: string,
  userRole: any,
  action: 'login' | 'logout' | 'refresh_token' | 'failed_login',
  success: boolean,
  errorMessage?: string
) {
  try {
    await auditLogService.logAuth(
      userId,
      userEmail,
      userRole,
      action,
      success,
      request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
      request.headers.get('user-agent') || undefined,
      errorMessage
    )
  } catch (error) {
    console.error('Failed to log auth event:', error)
  }
}