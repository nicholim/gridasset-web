/**
 * apiAuth.ts — small helpers for API-route authorization.
 *
 * Why this exists (audit finding C7):
 *   `requireFundManagerAPI` in middleware/auth.ts trusts the `x-user-role`
 *   request header. That header is only overwritten by the top-level
 *   Next.js middleware for routes explicitly listed in ROUTE_PERMISSIONS.
 *   Any route NOT in that list (e.g. /api/private-trade/*) is reachable
 *   with a forged header. We solve that here by re-verifying the JWT via
 *   `getAuthenticatedUser` and checking the role from the token payload,
 *   which the middleware cannot falsify.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/middleware/auth'
import { ApiResponse, UserRole } from '@/types'

export interface AuthedUser {
  _id: string
  role: UserRole
  walletAddress?: string
}

/**
 * Require a signed-in user with one of the allowed roles. On failure returns
 * a fully-formed NextResponse; on success returns the authenticated user.
 *
 * Usage:
 *   const result = await requireRoleFromJwt(request, ['fund_manager'])
 *   if (result instanceof NextResponse) return result
 *   const user = result
 */
export async function requireRoleFromJwt(
  request: NextRequest,
  allowed: UserRole[],
): Promise<NextResponse | AuthedUser> {
  let user: AuthedUser
  try {
    user = (await getAuthenticatedUser(request)) as AuthedUser
  } catch {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Authentication required' },
      { status: 401 },
    )
  }

  if (!allowed.includes(user.role)) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: `Insufficient permissions (role=${user.role})` },
      { status: 403 },
    )
  }

  return user
}

// ─── CORS ───────────────────────────────────────────────────────────────────
//
// Default allow-list: the app's own origin (from NEXT_PUBLIC_APP_URL) plus
// localhost for dev. Public routes can extend this; credentialed routes
// should never fall through to a wildcard.

function parseAllowedOrigins(): string[] {
  const explicit = (process.env.API_CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (explicit.length > 0) return explicit
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
  return [appUrl]
}

/**
 * Pick the CORS Allow-Origin header value for this request. Returns null if
 * the request's Origin is not in the allow-list (handler should then not add
 * the header — that makes the browser's own CORS check reject the response).
 */
export function pickAllowedOrigin(request: NextRequest): string | null {
  const origin = request.headers.get('origin')
  if (!origin) return null

  const allowed = parseAllowedOrigins()

  // In non-production, also accept any localhost/127.0.0.1 origin for DX.
  if (process.env.NODE_ENV !== 'production') {
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return origin
    }
  }

  return allowed.includes(origin) ? origin : null
}

/**
 * Build CORS headers for an OPTIONS preflight response. Returns `null` if the
 * origin is not allowed — call site should respond 403 in that case.
 */
export function corsPreflightHeaders(
  request: NextRequest,
  opts: { methods: string; headers?: string } = { methods: 'GET, POST, OPTIONS' },
): Headers | null {
  const origin = pickAllowedOrigin(request)
  if (!origin) return null
  const h = new Headers({
    'Access-Control-Allow-Origin': origin,
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': opts.methods,
    'Access-Control-Allow-Headers': opts.headers || 'Content-Type, Authorization',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Max-Age': '86400',
  })
  return h
}
