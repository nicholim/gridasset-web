import { ethers } from 'ethers'
import { generateAccessToken, verifyToken, createBlacklistEntry } from '@/utils/jwt'
import { roleRegistry } from './roleRegistry'

/**
 * Wallet Authentication Service
 * 
 * Handles challenge-response authentication flow for wallet-based authentication.
 * Generates challenges, verifies signatures, and manages JWT session tokens.
 * 
 * Requirements: 3.1, 3.2, 3.3, 3.5, 3.6, 3.7, 3.8, 4.3, 4.4, 5.4, 6.1, 6.2, 6.3, 6.4, 6.5, 6.7
 */

// Challenge expiration time in minutes
const CHALLENGE_EXPIRATION_MINUTES = parseInt(
  process.env.CHALLENGE_EXPIRATION_MINUTES || '5',
  10
)

export interface Challenge {
  message: string
  nonce: string
  timestamp: string
  expiresAt: Date
}

export interface WalletUser {
  walletAddress: string
  role: 'admin' | 'fund_manager' | 'investor'
  connectedAt: Date
  lastActivity?: Date
}

export interface AuthToken {
  token: string
  expiresAt: Date
  user: WalletUser
}

// Token blacklist for logout functionality
const tokenBlacklist = new Set<string>()

/**
 * WalletAuthService class
 * Manages wallet-based authentication with challenge-response flow
 */
export class WalletAuthService {
  /**
   * Generate authentication challenge
   * Requirement 3.1: Generate unique Challenge_Message with timestamp and nonce
   * Requirement 3.2: Include current timestamp in ISO 8601 format
   * Requirement 3.3: Include random nonce value
   */
  generateChallenge(walletAddress: string): Challenge {
    // Validate wallet address format
    if (!ethers.isAddress(walletAddress)) {
      throw new Error('Invalid wallet address format')
    }

    // Generate unique nonce using crypto.randomUUID()
    const nonce = crypto.randomUUID()

    // Create timestamp in ISO 8601 format
    const timestamp = new Date().toISOString()

    // Calculate expiration time (5 minutes from now)
    const expiresAt = new Date(Date.now() + CHALLENGE_EXPIRATION_MINUTES * 60 * 1000)

    // Format challenge message according to design template
    const message = this.formatChallengeMessage(
      walletAddress,
      nonce,
      timestamp,
      expiresAt.toISOString()
    )

    return {
      message,
      nonce,
      timestamp,
      expiresAt,
    }
  }

  /**
   * Format challenge message according to design template
   * Creates a human-readable message that users will sign
   */
  private formatChallengeMessage(
    walletAddress: string,
    nonce: string,
    timestamp: string,
    expiresAt: string
  ): string {
    return `Welcome to Portfolio Management Dashboard

Please sign this message to authenticate.

Wallet: ${walletAddress}
Nonce: ${nonce}
Timestamp: ${timestamp}
Expires: ${expiresAt}

This request will not trigger a blockchain transaction or cost any gas fees.`
  }

  /**
   * Verify signature and recover address
   * Requirement 3.5: Recover Wallet_Address from Signature
   * Requirement 3.6: Proceed when recovered address matches claimed address
   * Requirement 3.7: Reject when addresses don't match
   * Requirement 3.8: Reject challenges older than 5 minutes
   * Requirement 4.3: Use ethers.verifyMessage function
   * Requirement 4.4: Recover wallet address from message and signature
   */
  async verifySignature(
    message: string,
    signature: string,
    expectedAddress: string
  ): Promise<boolean> {
    try {
      // Validate expected address format
      if (!ethers.isAddress(expectedAddress)) {
        console.warn('Invalid expected address format:', expectedAddress)
        return false
      }

      // Parse challenge message to check expiration
      const expirationMatch = message.match(/Expires: (.+)/)
      if (expirationMatch) {
        const expiresAt = new Date(expirationMatch[1])
        const now = new Date()

        // Requirement 3.8: Reject challenges older than 5 minutes
        if (now > expiresAt) {
          console.warn('Challenge expired:', {
            expiresAt: expiresAt.toISOString(),
            now: now.toISOString(),
          })
          return false
        }
      }

      // Recover address from signature using ethers.verifyMessage
      const recoveredAddress = ethers.verifyMessage(message, signature)

      // Compare recovered address with expected address (case-insensitive)
      const isValid =
        recoveredAddress.toLowerCase() === expectedAddress.toLowerCase()

      if (!isValid) {
        console.warn('Address mismatch:', {
          expected: expectedAddress,
          recovered: recoveredAddress,
        })
      }

      return isValid
    } catch (error) {
      console.error('Signature verification error:', error)
      return false
    }
  }

  /**
   * Authenticate user with wallet signature
   * Requirement 3.5: Verify signature and recover address
   * Requirement 3.6: Proceed with authorization when addresses match
   * Requirement 5.4: Include role in Session_Token
   * Requirement 6.1: Generate Session_Token on successful authentication
   * Requirement 6.2: Include Wallet_Address in token
   * Requirement 6.3: Include role in token
   * Requirement 6.4: Include expiration timestamp in token
   * Requirement 6.5: Token valid for 24 hours
   */
  async authenticate(
    walletAddress: string,
    challenge: Challenge,
    signature: string
  ): Promise<AuthToken> {
    // Verify signature and recover address
    const isValid = await this.verifySignature(
      challenge.message,
      signature,
      walletAddress
    )

    if (!isValid) {
      throw new Error('Signature verification failed')
    }

    // Check challenge expiration
    const now = new Date()
    if (now > challenge.expiresAt) {
      throw new Error('Authentication challenge expired')
    }

    // Retrieve user role from role registry
    const role = await roleRegistry.getRole(walletAddress)

    // Create wallet user object
    const user: WalletUser = {
      walletAddress,
      role,
      connectedAt: new Date(),
    }

    // Generate JWT token with wallet address and role
    // Token expiration is set to 24 hours by the JWT utility
    const authToken = this.generateWalletToken(user)

    return authToken
  }

  /**
   * Generate JWT token for wallet user
   * Uses existing JWT utilities with wallet-specific payload
   */
  private generateWalletToken(user: WalletUser): AuthToken {
    // Create a user object compatible with existing JWT utilities
    // Role is already 'admin', 'fund_manager', or 'investor' from roleRegistry
    const jwtUser = {
      _id: user.walletAddress, // Use wallet address as user ID
      email: '', // Not used for wallet auth
      role: user.role, // Role from roleRegistry (admin, fund_manager, or investor)
      createdAt: user.connectedAt,
    }

    // Generate access token using existing JWT utility
    const token = generateAccessToken(jwtUser)

    return {
      token: token.token,
      expiresAt: token.expiresAt,
      user,
    }
  }

  /**
   * Authorize user with JWT token
   * Requirement 6.7: Use JWT format for Session_Tokens
   * Verifies token and optionally checks required role
   */
  async authorize(
    token: string,
    requiredRole?: 'fund_manager' | 'investor'
  ): Promise<WalletUser> {
    // Check if token is blacklisted
    if (tokenBlacklist.has(token)) {
      throw new Error('Token has been revoked')
    }

    // Verify JWT token
    const payload = verifyToken(token, 'access')

    if (!payload) {
      throw new Error('Invalid or expired token')
    }

    // Extract wallet address from token (stored in userId field)
    const walletAddress = payload.userId
    
    // Role from JWT (admin, fund_manager, or investor)
    const role = payload.role as 'admin' | 'fund_manager' | 'investor'

    // Check required role if specified
    if (requiredRole && role !== requiredRole && role !== 'fund_manager') {
      throw new Error('Insufficient permissions')
    }

    // Return wallet user with role from JWT token
    return {
      walletAddress,
      role,
      connectedAt: new Date(payload.iat! * 1000),
      lastActivity: new Date(),
    }
  }

  /**
   * Logout user and blacklist token
   * Adds token to blacklist to prevent reuse
   */
  async logout(token: string): Promise<void> {
    // Create blacklist entry
    const entry = createBlacklistEntry(token)

    if (entry) {
      // Add token to blacklist
      tokenBlacklist.add(token)

      // Clean up expired tokens from blacklist
      this.cleanupBlacklist()
    }
  }

  /**
   * Clean up expired tokens from blacklist
   * Removes tokens that have already expired
   */
  private cleanupBlacklist(): void {
    const now = new Date()

    // Note: In production, this should be done with a proper storage mechanism
    // that supports TTL (like Redis). For now, we keep it simple.
    // The blacklist will grow until the server restarts.
  }

  /**
   * Validate wallet address format
   * Requirement 9.1: Validate all Wallet_Address formats before processing
   */
  isValidWalletAddress(address: string): boolean {
    return ethers.isAddress(address)
  }
}

// Export singleton instance
export const walletAuthService = new WalletAuthService()

export default walletAuthService
