import { describe, it, expect, beforeEach } from '@jest/globals'
import { ethers } from 'ethers'
import { WalletAuthService } from '../walletAuth'
import {
  ADMIN_PRIVATE_KEY,
  FUND_MANAGER_PRIVATE_KEY,
  INVESTOR_ADDRESS,
} from '@/test-utils/fixtures'

/**
 * Unit tests for WalletAuthService
 * Tests challenge generation, signature verification, and authentication flow
 */

describe('WalletAuthService', () => {
  let authService: WalletAuthService
  let testWallet: ethers.Wallet

  beforeEach(() => {
    authService = new WalletAuthService()
    // Use Anvil test private key (admin account — any valid key works for basic tests)
    testWallet = new ethers.Wallet(ADMIN_PRIVATE_KEY)
  })

  describe('generateChallenge', () => {
    it('should generate challenge with all required fields', () => {
      const walletAddress = testWallet.address
      const challenge = authService.generateChallenge(walletAddress)

      expect(challenge).toBeDefined()
      expect(challenge.message).toContain(walletAddress)
      expect(challenge.nonce).toBeDefined()
      expect(challenge.timestamp).toBeDefined()
      expect(challenge.expiresAt).toBeInstanceOf(Date)
    })

    it('should generate unique nonces for each challenge', () => {
      const walletAddress = testWallet.address
      const challenge1 = authService.generateChallenge(walletAddress)
      const challenge2 = authService.generateChallenge(walletAddress)

      expect(challenge1.nonce).not.toBe(challenge2.nonce)
    })

    it('should set expiration to 5 minutes in the future', () => {
      const walletAddress = testWallet.address
      const beforeGeneration = Date.now()
      const challenge = authService.generateChallenge(walletAddress)
      const afterGeneration = Date.now()

      const expectedExpiration = beforeGeneration + 5 * 60 * 1000
      const expirationTime = challenge.expiresAt.getTime()

      // Allow 1 second tolerance for test execution time
      expect(expirationTime).toBeGreaterThanOrEqual(expectedExpiration - 1000)
      expect(expirationTime).toBeLessThanOrEqual(afterGeneration + 5 * 60 * 1000 + 1000)
    })

    it('should throw error for invalid wallet address', () => {
      expect(() => {
        authService.generateChallenge('invalid-address')
      }).toThrow('Invalid wallet address format')
    })
  })

  describe('verifySignature', () => {
    it('should verify valid signature and return true', async () => {
      const walletAddress = testWallet.address
      const challenge = authService.generateChallenge(walletAddress)
      const signature = await testWallet.signMessage(challenge.message)

      const isValid = await authService.verifySignature(
        challenge.message,
        signature,
        walletAddress
      )

      expect(isValid).toBe(true)
    })

    it('should reject signature with mismatched address', async () => {
      const walletAddress = testWallet.address
      const challenge = authService.generateChallenge(walletAddress)
      const signature = await testWallet.signMessage(challenge.message)

      // Use different address
      const differentAddress = INVESTOR_ADDRESS

      const isValid = await authService.verifySignature(
        challenge.message,
        signature,
        differentAddress
      )

      expect(isValid).toBe(false)
    })

    it('should reject expired challenge', async () => {
      const walletAddress = testWallet.address
      
      // Create expired challenge (manually set expiration in the past)
      const nonce = crypto.randomUUID()
      const timestamp = new Date(Date.now() - 10 * 60 * 1000).toISOString() // 10 minutes ago
      const expiresAt = new Date(Date.now() - 5 * 60 * 1000).toISOString() // 5 minutes ago
      
      const expiredMessage = `Welcome to Portfolio Management Dashboard

Please sign this message to authenticate.

Wallet: ${walletAddress}
Nonce: ${nonce}
Timestamp: ${timestamp}
Expires: ${expiresAt}

This request will not trigger a blockchain transaction or cost any gas fees.`

      const signature = await testWallet.signMessage(expiredMessage)

      const isValid = await authService.verifySignature(
        expiredMessage,
        signature,
        walletAddress
      )

      expect(isValid).toBe(false)
    })

    it('should be case-insensitive for address comparison', async () => {
      const walletAddress = testWallet.address
      const challenge = authService.generateChallenge(walletAddress)
      const signature = await testWallet.signMessage(challenge.message)

      // Use lowercase address
      const isValid = await authService.verifySignature(
        challenge.message,
        signature,
        walletAddress.toLowerCase()
      )

      expect(isValid).toBe(true)
    })
  })

  describe('authenticate', () => {
    it('should authenticate valid signature and return token', async () => {
      const walletAddress = testWallet.address
      const challenge = authService.generateChallenge(walletAddress)
      const signature = await testWallet.signMessage(challenge.message)

      const authToken = await authService.authenticate(
        walletAddress,
        challenge,
        signature
      )

      expect(authToken).toBeDefined()
      expect(authToken.token).toBeDefined()
      expect(authToken.expiresAt).toBeInstanceOf(Date)
      expect(authToken.user.walletAddress).toBe(walletAddress)
      expect(authToken.user.role).toBeDefined()
    })

    it('should assign fund_manager role for wallet registered as fund_manager in config', async () => {
      // Use the fund manager private key from current appConfig
      const fmWallet = new ethers.Wallet(FUND_MANAGER_PRIVATE_KEY)
      const walletAddress = fmWallet.address
      const challenge = authService.generateChallenge(walletAddress)
      const signature = await fmWallet.signMessage(challenge.message)

      const authToken = await authService.authenticate(
        walletAddress,
        challenge,
        signature
      )

      expect(authToken.user.role).toBe('fund_manager')
    })

    it('should throw error for invalid signature', async () => {
      const walletAddress = testWallet.address
      const challenge = authService.generateChallenge(walletAddress)
      const invalidSignature = '0x' + '0'.repeat(130) // Invalid signature

      await expect(
        authService.authenticate(walletAddress, challenge, invalidSignature)
      ).rejects.toThrow('Signature verification failed')
    })

    it('should throw error for expired challenge', async () => {
      const walletAddress = testWallet.address
      
      // Create expired challenge
      const nonce = crypto.randomUUID()
      const timestamp = new Date(Date.now() - 10 * 60 * 1000).toISOString()
      const expiresAt = new Date(Date.now() - 1000) // Expired 1 second ago
      
      const expiredMessage = `Welcome to Portfolio Management Dashboard

Please sign this message to authenticate.

Wallet: ${walletAddress}
Nonce: ${nonce}
Timestamp: ${timestamp}
Expires: ${expiresAt.toISOString()}

This request will not trigger a blockchain transaction or cost any gas fees.`

      const challenge = {
        message: expiredMessage,
        nonce,
        timestamp,
        expiresAt,
      }

      const signature = await testWallet.signMessage(expiredMessage)

      // The signature verification will fail because the challenge is expired
      // (verifySignature checks expiration before returning)
      await expect(
        authService.authenticate(walletAddress, challenge, signature)
      ).rejects.toThrow('Signature verification failed')
    })
  })

  describe('authorize', () => {
    it('should authorize valid token', async () => {
      const walletAddress = testWallet.address
      const challenge = authService.generateChallenge(walletAddress)
      const signature = await testWallet.signMessage(challenge.message)

      const authToken = await authService.authenticate(
        walletAddress,
        challenge,
        signature
      )

      const user = await authService.authorize(authToken.token)

      expect(user).toBeDefined()
      expect(user.walletAddress).toBe(walletAddress)
      expect(user.role).toBeDefined()
    })

    it('should throw error for invalid token', async () => {
      const invalidToken = 'invalid.token.here'

      await expect(authService.authorize(invalidToken)).rejects.toThrow(
        'Invalid or expired token'
      )
    })
  })

  describe('logout', () => {
    it('should blacklist token on logout', async () => {
      const walletAddress = testWallet.address
      const challenge = authService.generateChallenge(walletAddress)
      const signature = await testWallet.signMessage(challenge.message)

      const authToken = await authService.authenticate(
        walletAddress,
        challenge,
        signature
      )

      // Logout
      await authService.logout(authToken.token)

      // Try to authorize with blacklisted token
      await expect(authService.authorize(authToken.token)).rejects.toThrow(
        'Token has been revoked'
      )
    })
  })

  describe('isValidWalletAddress', () => {
    it('should return true for valid Ethereum address', () => {
      const validAddress = testWallet.address
      expect(authService.isValidWalletAddress(validAddress)).toBe(true)
    })

    it('should return false for invalid address', () => {
      expect(authService.isValidWalletAddress('invalid')).toBe(false)
      expect(authService.isValidWalletAddress('0x123')).toBe(false)
      expect(authService.isValidWalletAddress('')).toBe(false)
    })
  })
})
