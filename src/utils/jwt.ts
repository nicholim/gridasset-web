import jwt, { SignOptions, VerifyOptions } from 'jsonwebtoken'
import { User, AuthToken } from '@/types'

/**
 * JWT token utilities for secure authentication
 * Handles token generation, verification, and management
 */

// JWT configuration
//
// SECURITY: JWT_SECRET must be set and >= 32 chars. We deliberately reject
// empty/short secrets at first use (not at import time, to avoid breaking
// build-time code that imports this module for types). Any attempt to sign
// or verify a token with a missing/weak secret throws loudly so ops notice
// immediately instead of silently running with a world-known fallback.
const MIN_SECRET_LENGTH = 32
const getJWTSecret = (): string => {
  const secret = process.env.JWT_SECRET
  if (!secret) {
    throw new Error(
      'JWT_SECRET is not set. Generate one with `node -e "console.log(require(\'crypto\').randomBytes(64).toString(\'hex\'))"` and add it to your environment before starting the server.',
    )
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be at least ${MIN_SECRET_LENGTH} characters long (got ${secret.length}). Regenerate a longer one.`,
    )
  }
  // Reject the placeholder value that used to live here as a fallback.
  if (secret === 'your-super-secret-jwt-key-change-in-production') {
    throw new Error(
      'JWT_SECRET is set to the placeholder value. Generate a real secret and update your environment.',
    )
  }
  return secret
}
const getJWTExpiresIn = () => process.env.JWT_EXPIRES_IN || '24h'
const getJWTRefreshExpiresIn = () => process.env.JWT_REFRESH_EXPIRES_IN || '7d'

// Token types
export type TokenType = 'access' | 'refresh'

export interface JWTPayload {
  userId: string
  email: string
  role: 'fund_manager' | 'investor' | 'admin'
  type: TokenType
  iat?: number
  exp?: number
}

/**
 * Generate JWT access token
 * @param user - User object to encode in token
 * @returns AuthToken object with token and expiration
 */
export function generateAccessToken(user: User): AuthToken {
  const payload: JWTPayload = {
    userId: user._id,
    email: user.email,
    role: user.role,
    type: 'access'
  }
  
  const options: SignOptions = {
    expiresIn: getJWTExpiresIn(),
    issuer: 'fund-management-dashboard',
    audience: 'fund-management-users'
  } as SignOptions
  
  const token = jwt.sign(payload, getJWTSecret() as string, options)
  
  // Calculate expiration date
  const decoded = jwt.decode(token) as any
  const expiresAt = new Date(decoded.exp * 1000)
  
  return {
    token,
    expiresAt,
    user
  }
}

/**
 * Generate JWT refresh token
 * @param user - User object to encode in token
 * @returns string - Refresh token
 */
export function generateRefreshToken(user: User): string {
  const payload: JWTPayload = {
    userId: user._id,
    email: user.email,
    role: user.role,
    type: 'refresh'
  }
  
  const options: SignOptions = {
    expiresIn: getJWTRefreshExpiresIn(),
    issuer: 'fund-management-dashboard',
    audience: 'fund-management-users'
  } as SignOptions
  
  return jwt.sign(payload, getJWTSecret() as string, options)
}

/**
 * Verify and decode JWT token
 * @param token - JWT token to verify
 * @param expectedType - Expected token type ('access' or 'refresh')
 * @returns JWTPayload if valid, null if invalid
 */
export function verifyToken(token: string, expectedType: TokenType = 'access'): JWTPayload | null {
  try {
    const decoded = jwt.verify(token, getJWTSecret() as string, {
      issuer: 'fund-management-dashboard',
      audience: 'fund-management-users'
    }) as JWTPayload
    
    // Verify token type matches expected
    if (decoded.type !== expectedType) {
      console.warn(`Token type mismatch: expected ${expectedType}, got ${decoded.type}`)
      return null
    }
    
    return decoded
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      console.warn('Token expired:', error.message)
    } else if (error instanceof jwt.JsonWebTokenError) {
      console.warn('Invalid token:', error.message)
    } else {
      console.error('Token verification error:', error)
    }
    return null
  }
}

/**
 * Check if token is expired
 * @param token - JWT token to check
 * @returns boolean - True if expired, false if valid
 */
export function isTokenExpired(token: string): boolean {
  try {
    const decoded = jwt.decode(token) as any
    if (!decoded || !decoded.exp) {
      return true
    }
    
    const currentTime = Math.floor(Date.now() / 1000)
    return decoded.exp < currentTime
  } catch (error) {
    return true
  }
}

/**
 * Get token expiration date
 * @param token - JWT token
 * @returns Date object or null if invalid
 */
export function getTokenExpiration(token: string): Date | null {
  try {
    const decoded = jwt.decode(token) as any
    if (!decoded || !decoded.exp) {
      return null
    }
    
    return new Date(decoded.exp * 1000)
  } catch (error) {
    return null
  }
}

/**
 * Get time until token expires
 * @param token - JWT token
 * @returns number - Milliseconds until expiration, or 0 if expired/invalid
 */
export function getTimeUntilExpiration(token: string): number {
  const expiration = getTokenExpiration(token)
  if (!expiration) {
    return 0
  }
  
  const timeUntilExpiration = expiration.getTime() - Date.now()
  return Math.max(0, timeUntilExpiration)
}

/**
 * Check if token needs refresh (expires within threshold)
 * @param token - JWT token to check
 * @param thresholdMinutes - Minutes before expiration to consider refresh needed
 * @returns boolean - True if refresh needed
 */
export function needsRefresh(token: string, thresholdMinutes = 15): boolean {
  const timeUntilExpiration = getTimeUntilExpiration(token)
  const thresholdMs = thresholdMinutes * 60 * 1000
  
  return timeUntilExpiration > 0 && timeUntilExpiration <= thresholdMs
}

/**
 * Extract user information from token without verification
 * @param token - JWT token
 * @returns Partial user info or null
 */
export function extractUserFromToken(token: string): Partial<User> | null {
  try {
    const decoded = jwt.decode(token) as JWTPayload
    if (!decoded) {
      return null
    }
    
    return {
      _id: decoded.userId,
      email: decoded.email,
      role: decoded.role
    }
  } catch (error) {
    return null
  }
}

/**
 * Generate token pair (access + refresh)
 * @param user - User object
 * @returns Object with access and refresh tokens
 */
export function generateTokenPair(user: User): {
  accessToken: AuthToken
  refreshToken: string
} {
  return {
    accessToken: generateAccessToken(user),
    refreshToken: generateRefreshToken(user)
  }
}

/**
 * Validate JWT secret configuration
 * @returns boolean - True if properly configured
 */
export function validateJWTConfig(): boolean {
  try {
    // getJWTSecret already throws on missing/weak/placeholder secrets.
    getJWTSecret()
    return true
  } catch (err) {
    console.error((err as Error).message)
    return false
  }
}

/**
 * Create a blacklist token entry (for logout)
 * @param token - Token to blacklist
 * @returns Object with token info for blacklist storage
 */
export function createBlacklistEntry(token: string): {
  token: string
  expiresAt: Date
  createdAt: Date
} | null {
  const expiration = getTokenExpiration(token)
  if (!expiration) {
    return null
  }
  
  return {
    token,
    expiresAt: expiration,
    createdAt: new Date()
  }
}

export default {
  generateAccessToken,
  generateRefreshToken,
  verifyToken,
  isTokenExpired,
  getTokenExpiration,
  getTimeUntilExpiration,
  needsRefresh,
  extractUserFromToken,
  generateTokenPair,
  validateJWTConfig,
  createBlacklistEntry,
}