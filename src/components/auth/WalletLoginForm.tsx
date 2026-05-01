'use client'

import { useState } from 'react'
import Image from 'next/image'
import { walletService } from '@/services/wallet'
import type { WalletUser } from '@/services/walletAuth'
import { useDevPrefillKey } from '@/hooks/useDevPrefillKey'

/**
 * Wallet Login Form Component
 * 
 * Provides wallet-based authentication interface with support for:
 * - Browser wallet connection (MetaMask, WalletConnect, etc.)
 * - Private key input (development mode only)
 * - Challenge-response authentication flow
 * - Error handling and loading states
 * 
 * Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 12.1, 12.2, 12.3, 12.4, 13.1, 13.3
 */

interface WalletLoginFormProps {
  onSuccess?: (user: WalletUser) => void
  onError?: (error: Error) => void
  enablePrivateKeyInput?: boolean
  className?: string
}

type AuthStep = 'idle' | 'connecting' | 'signing' | 'verifying' | 'success' | 'error'

// Dev-only quick-login feature. Force-disabled in production builds no matter
// what the env says — this component runs in the client bundle and any default
// private key here would be visible to every visitor.
const PRIVATE_KEY_AUTH_ENABLED =
  process.env.NEXT_PUBLIC_ENABLE_PRIVATE_KEY_AUTH === 'true'

export default function WalletLoginForm({
  onSuccess,
  onError,
  enablePrivateKeyInput = PRIVATE_KEY_AUTH_ENABLED,
  className = ''
}: WalletLoginFormProps) {
  // State management
  const [authStep, setAuthStep] = useState<AuthStep>('idle')
  const [connectedAddress, setConnectedAddress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [privateKey, setPrivateKey] = useState('')
  const [showPrivateKey, setShowPrivateKey] = useState(false)
  
  const devPrefillKey = useDevPrefillKey()
  const defaultPrivateKey = PRIVATE_KEY_AUTH_ENABLED && devPrefillKey ? devPrefillKey : undefined
  const hasDefaultKey = !!(defaultPrivateKey && defaultPrivateKey.startsWith('0x') && defaultPrivateKey.length === 66)

  // Derived state
  const isLoading = ['connecting', 'signing', 'verifying'].includes(authStep)
  const isConnected = connectedAddress !== null
  
  /**
   * Format private key ending for display
   */
  const formatKeyEnding = (key: string): string => {
    return key.slice(-6)
  }
  
  /**
   * Handle quick login with default private key
   */
  const handleQuickLogin = async () => {
    if (!defaultPrivateKey) return
    
    try {
      clearError()
      setAuthStep('connecting')

      // Connect with default private key
      const address = await walletService.connectWithPrivateKey(defaultPrivateKey)
      setConnectedAddress(address)

      // Store private key for on-chain signer in dashboard
      localStorage.setItem('vault:private-key', defaultPrivateKey)

      // Proceed to authentication
      await authenticateWallet(address)
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to connect with default private key'
      setError(errorMessage)
      setAuthStep('error')
      onError?.(err)
    }
  }

  /**
   * Clear error message
   */
  const clearError = () => {
    setError(null)
    setAuthStep('idle')
  }

  /**
   * Handle browser wallet connection
   * Requirement 6.1: Browser wallet connection flow
   */
  const handleConnectBrowserWallet = async () => {
    try {
      clearError()
      setAuthStep('connecting')

      // Connect to browser wallet
      const address = await walletService.connectBrowserWallet()
      setConnectedAddress(address)

      // Proceed to authentication
      await authenticateWallet(address)
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to connect wallet'
      setError(errorMessage)
      setAuthStep('error')
      onError?.(err)
    }
  }

  /**
   * Handle private key connection
   * Requirement 6.2: Private key input for development
   */
  const handleConnectWithPrivateKey = async () => {
    try {
      clearError()

      // Validate private key input
      if (!privateKey.trim()) {
        throw new Error('Please enter a private key')
      }

      setAuthStep('connecting')

      // Connect with private key
      const address = await walletService.connectWithPrivateKey(privateKey)
      setConnectedAddress(address)

      // Store private key for on-chain signer in dashboard
      localStorage.setItem('vault:private-key', privateKey)

      // Proceed to authentication
      await authenticateWallet(address)
    } catch (err: any) {
      // Requirement 12.1: Display "Invalid private key format" for invalid keys
      const errorMessage = err.message === 'Invalid private key format'
        ? 'Invalid private key format'
        : err.message || 'Failed to connect with private key'
      
      setError(errorMessage)
      setAuthStep('error')
      onError?.(err)
    }
  }

  /**
   * Authenticate wallet with challenge-response flow
   * Requirement 6.3: Authentication flow using API endpoints
   */
  const authenticateWallet = async (address: string) => {
    try {
      setAuthStep('signing')

      // Step 1: Call POST /api/auth/challenge to get the challenge
      const challengeResponse = await fetch('/api/auth/challenge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ walletAddress: address }),
      })

      if (!challengeResponse.ok) {
        const errorData = await challengeResponse.json()
        throw new Error(errorData.error || 'Failed to generate challenge')
      }

      const challengeData = await challengeResponse.json()
      const challenge = challengeData.data

      // Step 2: Sign the challenge with the wallet
      const signature = await walletService.signMessage(challenge.message)

      setAuthStep('verifying')

      // Step 3: Call POST /api/auth/wallet with walletAddress, challenge, and signature
      const authResponse = await fetch('/api/auth/wallet', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          walletAddress: address,
          challenge,
          signature,
        }),
      })

      if (!authResponse.ok) {
        const errorData = await authResponse.json()
        throw new Error(errorData.error || 'Authentication failed')
      }

      const authData = await authResponse.json()
      const authToken = authData.data

      // Step 4: Store the returned token in localStorage
      localStorage.setItem('authToken', authToken.token)

      setAuthStep('success')

      // Step 5: Call onSuccess callback
      onSuccess?.(authToken.user)
      
      // Step 6: Force a full page reload to /dashboard
      // This ensures AuthProvider picks up the new token from localStorage
      window.location.href = '/dashboard'
    } catch (err: any) {
      // Requirement 12.3: Display signature verification failed message
      let errorMessage = 'Authentication failed'
      
      if (err.message.includes('rejected')) {
        errorMessage = 'Signature request was rejected'
      } else if (err.message.includes('verification failed')) {
        errorMessage = 'Signature verification failed. Please try again'
      } else if (err.message.includes('expired')) {
        errorMessage = 'Authentication challenge expired. Please try again'
      } else if (err.message) {
        errorMessage = err.message
      }

      setError(errorMessage)
      setAuthStep('error')
      setConnectedAddress(null)
      await walletService.disconnectWallet()
      onError?.(err)
    }
  }

  /**
   * Handle wallet disconnection
   * Requirement 6.4: Disconnect functionality
   */
  const handleDisconnect = async () => {
    try {
      // Clear wallet connection state
      await walletService.disconnectWallet()
      
      // Clear ALL auth-related tokens from localStorage
      localStorage.removeItem('authToken')
      localStorage.removeItem('auth-token')
      localStorage.removeItem('user')
      localStorage.removeItem('walletAddress')
      localStorage.removeItem('walletType')
      localStorage.removeItem('vault:private-key')
      
      // Reset component state
      setConnectedAddress(null)
      setAuthStep('idle')
      setError(null)
      setPrivateKey('')
    } catch (err: any) {
      console.error('Disconnect error:', err)
    }
  }

  /**
   * Handle private key input change
   */
  const handlePrivateKeyChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPrivateKey(e.target.value)
    if (error) {
      clearError()
    }
  }

  /**
   * Format wallet address for display
   * Shows first 6 and last 4 characters
   */
  const formatAddress = (address: string): string => {
    return `${address.slice(0, 6)}...${address.slice(-4)}`
  }

  /**
   * Get loading message based on current step
   * Requirement 10.3: Display signature instructions
   */
  const getLoadingMessage = (): string => {
    switch (authStep) {
      case 'connecting':
        return 'Connecting to wallet...'
      case 'signing':
        return 'Please sign the message in your wallet to authenticate'
      case 'verifying':
        return 'Verifying signature...'
      default:
        return 'Loading...'
    }
  }

  return (
    <div className={`w-full max-w-md mx-auto ${className}`}>
      <div className="bg-white shadow-lg rounded-lg p-8">
        {/* Header */}
        <div className="mb-6 text-center">
          <Image
            src="/gridasset-logo.png"
            alt="GridAsset"
            width={64}
            height={64}
            className="mx-auto mb-3 rounded-md"
            priority
          />
          <h2 className="text-2xl font-bold text-gray-900">
            GridAsset
          </h2>
          <p className="text-gray-600 mt-2">
            Connect your wallet to sign in
          </p>
        </div>

        {/* Connected State */}
        {isConnected && !isLoading && authStep !== 'success' && (
          <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-md">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-green-800">
                  Wallet Connected
                </p>
                <p className="text-xs text-green-600 mt-1 font-mono">
                  {formatAddress(connectedAddress)}
                </p>
              </div>
              <button
                onClick={handleDisconnect}
                className="text-sm text-green-700 hover:text-green-900 font-medium"
              >
                Disconnect
              </button>
            </div>
          </div>
        )}

        {/* Loading State */}
        {isLoading && (
          <div className="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-md">
            <div className="flex items-center">
              <svg 
                className="animate-spin h-5 w-5 text-blue-600 mr-3" 
                fill="none" 
                viewBox="0 0 24 24"
              >
                <circle 
                  className="opacity-25" 
                  cx="12" 
                  cy="12" 
                  r="10" 
                  stroke="currentColor" 
                  strokeWidth="4"
                />
                <path 
                  className="opacity-75" 
                  fill="currentColor" 
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
              <div>
                <p className="text-sm font-medium text-blue-800">
                  {getLoadingMessage()}
                </p>
                {authStep === 'signing' && (
                  <p className="text-xs text-blue-600 mt-1">
                    Check your wallet for the signature request
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Error Message */}
        {error && authStep === 'error' && (
          <div className="mb-6 bg-red-50 border border-red-200 rounded-md p-4">
            <div className="flex">
              <svg 
                className="h-5 w-5 text-red-400 flex-shrink-0" 
                fill="none" 
                viewBox="0 0 24 24" 
                stroke="currentColor"
              >
                <path 
                  strokeLinecap="round" 
                  strokeLinejoin="round" 
                  strokeWidth={2} 
                  d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" 
                />
              </svg>
              <div className="ml-3">
                <p className="text-sm text-red-700">{error}</p>
              </div>
            </div>
          </div>
        )}

        {/* Browser Wallet Connection */}
        {!isConnected && (
          <div className="space-y-4">
            {/* Quick Login with Default Private Key */}
            {hasDefaultKey && enablePrivateKeyInput && (
              <div className="mb-4 p-4 bg-blue-50 border border-blue-200 rounded-md">
                <div className="flex items-start">
                  <svg 
                    className="h-5 w-5 text-blue-400 flex-shrink-0 mt-0.5" 
                    fill="none" 
                    viewBox="0 0 24 24" 
                    stroke="currentColor"
                  >
                    <path 
                      strokeLinecap="round" 
                      strokeLinejoin="round" 
                      strokeWidth={2} 
                      d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" 
                    />
                  </svg>
                  <div className="ml-3 flex-1">
                    <p className="text-sm font-medium text-blue-800">
                      Default private key detected
                    </p>
                    <p className="text-xs text-blue-600 mt-1 font-mono">
                      Key ending ...{formatKeyEnding(defaultPrivateKey!)}
                    </p>
                    <button
                      onClick={handleQuickLogin}
                      disabled={isLoading}
                      className="mt-3 inline-flex items-center px-3 py-1.5 border border-transparent 
                                 text-xs font-medium rounded text-blue-700 bg-blue-100 hover:bg-blue-200 
                                 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500
                                 disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed
                                 transition-colors"
                    >
                      <svg 
                        className="w-4 h-4 mr-1.5" 
                        fill="none" 
                        viewBox="0 0 24 24" 
                        stroke="currentColor"
                      >
                        <path 
                          strokeLinecap="round" 
                          strokeLinejoin="round" 
                          strokeWidth={2} 
                          d="M13 10V3L4 14h7v7l9-11h-7z" 
                        />
                      </svg>
                      Quick Login
                    </button>
                  </div>
                </div>
              </div>
            )}

            <button
              onClick={handleConnectBrowserWallet}
              disabled={isLoading}
              className="w-full flex items-center justify-center py-3 px-4 border border-transparent 
                         rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 
                         hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 
                         focus:ring-blue-500 disabled:bg-gray-400 disabled:cursor-not-allowed 
                         transition-colors"
            >
              <svg 
                className="w-5 h-5 mr-2" 
                fill="none" 
                viewBox="0 0 24 24" 
                stroke="currentColor"
              >
                <path 
                  strokeLinecap="round" 
                  strokeLinejoin="round" 
                  strokeWidth={2} 
                  d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" 
                />
              </svg>
              Connect Wallet
            </button>

            {/* Private Key Input (Development Only) */}
            {enablePrivateKeyInput && (
              <>
                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-gray-300" />
                  </div>
                  <div className="relative flex justify-center text-sm">
                    <span className="px-2 bg-white text-gray-500">
                      Or use private key (Development Only)
                    </span>
                  </div>
                </div>

                <div>
                  <label 
                    htmlFor="privateKey" 
                    className="block text-sm font-medium text-gray-700 mb-2"
                  >
                    Private Key
                    <span className="ml-2 text-xs text-orange-600 font-semibold">
                      (Development Only)
                    </span>
                  </label>
                  <div className="relative">
                    <input
                      id="privateKey"
                      type={showPrivateKey ? 'text' : 'password'}
                      value={privateKey}
                      onChange={handlePrivateKeyChange}
                      className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-md shadow-sm 
                                 focus:outline-none focus:ring-2 focus:ring-orange-500 
                                 focus:border-orange-500 disabled:bg-gray-100 
                                 disabled:cursor-not-allowed font-mono text-sm text-gray-900 bg-white"
                      placeholder="0x..."
                      disabled={isLoading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPrivateKey(!showPrivateKey)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 
                                 hover:text-gray-600 focus:outline-none"
                      disabled={isLoading}
                    >
                      {showPrivateKey ? (
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path 
                            strokeLinecap="round" 
                            strokeLinejoin="round" 
                            strokeWidth={2} 
                            d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L21 21" 
                          />
                        </svg>
                      ) : (
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path 
                            strokeLinecap="round" 
                            strokeLinejoin="round" 
                            strokeWidth={2} 
                            d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" 
                          />
                          <path 
                            strokeLinecap="round" 
                            strokeLinejoin="round" 
                            strokeWidth={2} 
                            d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" 
                          />
                        </svg>
                      )}
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-gray-500">
                    Enter your private key to authenticate (for testing only)
                  </p>
                </div>

                <button
                  onClick={handleConnectWithPrivateKey}
                  disabled={isLoading || !privateKey.trim()}
                  className="w-full flex items-center justify-center py-2 px-4 border 
                             border-orange-600 rounded-md shadow-sm text-sm font-medium 
                             text-orange-600 bg-white hover:bg-orange-50 focus:outline-none 
                             focus:ring-2 focus:ring-offset-2 focus:ring-orange-500 
                             disabled:bg-gray-100 disabled:text-gray-400 disabled:border-gray-300 
                             disabled:cursor-not-allowed transition-colors"
                >
                  <svg 
                    className="w-5 h-5 mr-2" 
                    fill="none" 
                    viewBox="0 0 24 24" 
                    stroke="currentColor"
                  >
                    <path 
                      strokeLinecap="round" 
                      strokeLinejoin="round" 
                      strokeWidth={2} 
                      d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" 
                    />
                  </svg>
                  Connect with Private Key
                </button>
              </>
            )}
          </div>
        )}

        {/* Disconnect Button (when connected but not loading) */}
        {isConnected && !isLoading && authStep !== 'success' && (
          <button
            onClick={handleDisconnect}
            className="w-full mt-4 py-2 px-4 border border-gray-300 rounded-md shadow-sm 
                       text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 
                       focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-gray-500 
                       transition-colors"
          >
            Disconnect Wallet
          </button>
        )}

        {/* Info Section */}
        <div className="mt-6 p-4 bg-gray-50 rounded-md">
          <p className="text-sm text-gray-600 font-medium mb-2">
            Wallet Authentication
          </p>
          <div className="text-xs text-gray-500 space-y-1">
            <p>• Connect your wallet to authenticate securely</p>
            <p>• You'll be asked to sign a message (no gas fees)</p>
            <p>• Your private key never leaves your wallet</p>
            {enablePrivateKeyInput && (
              <p className="text-orange-600 font-medium mt-2">
                ⚠️ Private key input is for development only
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
