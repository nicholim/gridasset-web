import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'

/**
 * Security utilities for HTTPS enforcement and data encryption
 * Validates Requirements 9.1, 9.5
 */

// Encryption configuration
const ENCRYPTION_ALGORITHM = 'aes-256-gcm'
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex')
const IV_LENGTH = 12 // For GCM, this should be 12 bytes

export interface EncryptedData {
  encrypted: string
  iv: string
  authTag: string
}

/**
 * Encrypt sensitive data using AES-256-GCM
 */
export function encryptData(text: string): EncryptedData {
  try {
    const key = Buffer.from(ENCRYPTION_KEY, 'hex')
    const iv = crypto.randomBytes(IV_LENGTH)
    const cipher = crypto.createCipheriv(ENCRYPTION_ALGORITHM, key, iv)
    
    let encrypted = cipher.update(text, 'utf8', 'hex')
    encrypted += cipher.final('hex')
    
    const authTag = cipher.getAuthTag()
    
    return {
      encrypted,
      iv: iv.toString('hex'),
      authTag: authTag.toString('hex')
    }
  } catch (error) {
    console.error('Encryption error:', error)
    throw new Error('Failed to encrypt data')
  }
}

/**
 * Decrypt sensitive data using AES-256-GCM
 */
export function decryptData(encryptedData: EncryptedData): string {
  try {
    const key = Buffer.from(ENCRYPTION_KEY, 'hex')
    const iv = Buffer.from(encryptedData.iv, 'hex')
    const authTag = Buffer.from(encryptedData.authTag, 'hex')
    
    const decipher = crypto.createDecipheriv(ENCRYPTION_ALGORITHM, key, iv)
    decipher.setAuthTag(authTag)
    
    let decrypted = decipher.update(encryptedData.encrypted, 'hex', 'utf8')
    decrypted += decipher.final('utf8')
    
    return decrypted
  } catch (error) {
    console.error('Decryption error:', error)
    throw new Error('Failed to decrypt data')
  }
}

/**
 * Hash sensitive data using SHA-256
 */
export function hashData(data: string, salt?: string): string {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex')
  const hash = crypto.createHash('sha256')
  hash.update(data + actualSalt)
  return hash.digest('hex')
}

/**
 * Generate a secure random token
 */
export function generateSecureToken(length: number = 32): string {
  return crypto.randomBytes(length).toString('hex')
}

/**
 * Validate HTTPS enforcement
 */
export function enforceHTTPS(request: NextRequest): NextResponse | null {
  // Skip HTTPS enforcement in development
  if (process.env.NODE_ENV === 'development') {
    return null
  }

  const protocol = request.headers.get('x-forwarded-proto') || 'http'
  const host = request.headers.get('host')
  
  if (protocol !== 'https') {
    const httpsUrl = `https://${host}${request.nextUrl.pathname}${request.nextUrl.search}`
    return NextResponse.redirect(httpsUrl, 301)
  }
  
  return null
}

/**
 * Add security headers to response
 */
export function addSecurityHeaders(response: NextResponse): NextResponse {
  // HTTPS Strict Transport Security
  response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload')
  
  // Content Security Policy
  response.headers.set('Content-Security-Policy', 
    "default-src 'self'; " +
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
    "style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: https:; " +
    "font-src 'self' data:; " +
    "connect-src 'self' https: wss:; " +
    "frame-ancestors 'none';"
  )
  
  // X-Frame-Options
  response.headers.set('X-Frame-Options', 'DENY')
  
  // X-Content-Type-Options
  response.headers.set('X-Content-Type-Options', 'nosniff')
  
  // X-XSS-Protection
  response.headers.set('X-XSS-Protection', '1; mode=block')
  
  // Referrer Policy
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  
  // Permissions Policy
  response.headers.set('Permissions-Policy', 
    'camera=(), microphone=(), geolocation=(), payment=()'
  )
  
  return response
}

/**
 * Sanitize user input to prevent XSS
 */
export function sanitizeInput(input: string): string {
  if (typeof input !== 'string') {
    return ''
  }
  
  return input
    .replace(/<[^>]*>/g, '') // Remove all HTML tags
    .replace(/javascript:/gi, '') // Remove javascript: protocol
    .replace(/on\w+\s*=\s*[^"\s]*(?:"[^"]*")?[^\s]*/gi, '') // Remove event handlers
    .trim()
}

/**
 * Validate and sanitize API input
 */
export function validateApiInput(data: any, allowedFields: string[]): any {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid input data')
  }
  
  const sanitized: any = {}
  
  for (const field of allowedFields) {
    if (data.hasOwnProperty(field)) {
      const value = data[field]
      
      if (typeof value === 'string') {
        sanitized[field] = sanitizeInput(value)
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        sanitized[field] = value
      } else if (Array.isArray(value)) {
        sanitized[field] = value.map(item => 
          typeof item === 'string' ? sanitizeInput(item) : item
        )
      } else if (value && typeof value === 'object') {
        // Recursively sanitize nested objects
        sanitized[field] = validateApiInput(value, Object.keys(value))
      }
    }
  }
  
  return sanitized
}

/**
 * Rate limiting configuration
 */
export interface RateLimitConfig {
  windowMs: number // Time window in milliseconds
  maxRequests: number // Maximum requests per window
  skipSuccessfulRequests?: boolean
  skipFailedRequests?: boolean
}

// In-memory rate limiting store (use Redis in production)
const rateLimitStore = new Map<string, { count: number; resetTime: number }>()

/**
 * Simple rate limiting implementation
 */
export function checkRateLimit(
  identifier: string, 
  config: RateLimitConfig
): { allowed: boolean; remaining: number; resetTime: number } {
  const now = Date.now()
  const key = `rate_limit:${identifier}`
  
  let record = rateLimitStore.get(key)
  
  // Reset if window has expired
  if (!record || now >= record.resetTime) {
    record = {
      count: 1, // Start with 1 for the current request
      resetTime: now + config.windowMs
    }
    rateLimitStore.set(key, record)
  } else {
    // Increment count for existing window
    record.count++
    rateLimitStore.set(key, record)
  }
  
  const allowed = record.count <= config.maxRequests
  const remaining = Math.max(0, config.maxRequests - record.count)
  
  return {
    allowed,
    remaining,
    resetTime: record.resetTime
  }
}

/**
 * Create rate limit response
 */
export function createRateLimitResponse(resetTime: number): NextResponse {
  const response = NextResponse.json(
    { error: 'Too many requests' },
    { status: 429 }
  )
  
  response.headers.set('Retry-After', Math.ceil((resetTime - Date.now()) / 1000).toString())
  response.headers.set('X-RateLimit-Reset', resetTime.toString())
  
  return response
}

/**
 * Clear rate limit store (for testing purposes)
 */
export function clearRateLimitStore(): void {
  rateLimitStore.clear()
}