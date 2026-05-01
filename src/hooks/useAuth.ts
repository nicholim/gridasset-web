import { useState, useEffect, useCallback } from 'react'
import { clearAllPersistedAcksForWallet } from '@/lib/riskAlertAckStorage'
import { User, LoginCredentials, AuthToken, ApiResponse } from '@/types'
import { walletService } from '@/services/wallet'
import type { WalletUser } from '@/services/walletAuth'

/** Decode JWT payload without verifying signature (client-side routing only). */
function decodeJwtPayload(token: string): { type?: string; email?: string } | null {
  try {
    const parts = token.split('.')
    if (parts.length < 2 || typeof atob === 'undefined') return null
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '==='.slice((base64.length + 3) % 4)
    return JSON.parse(atob(padded)) as { type?: string; email?: string }
  } catch {
    return null
  }
}

/**
 * Authentication hook for React components
 * Provides authentication state management and API calls
 * Updated to support wallet-based authentication
 */

interface AuthState {
  user: User | null
  token: string | null
  isLoading: boolean
  isAuthenticated: boolean
  error: string | null
  // Wallet-specific state
  walletAddress: string | null
  walletType: 'browser' | 'privateKey' | null
}

interface AuthContextType extends AuthState {
  login: (credentials: LoginCredentials) => Promise<void>
  logout: () => Promise<void>
  refreshToken: () => Promise<void>
  clearError: () => void
  // Wallet-specific methods
  connectWallet: () => Promise<void>
  connectWithPrivateKey: (privateKey: string) => Promise<void>
  disconnect: () => Promise<void>
  // Role-based authorization
  hasRole: (role: 'admin' | 'user') => boolean
  hasPermission: (resource: string, action: string) => boolean
}

/**
 * Authentication hook with state management
 * @returns Authentication state and methods
 */
export function useAuthState(): AuthContextType {
  const [state, setState] = useState<AuthState>({
    user: null,
    token: null,
    isLoading: true,
    isAuthenticated: false,
    error: null,
    walletAddress: null,
    walletType: null,
  })

  /**
   * Clear error state
   */
  const clearError = useCallback(() => {
    setState(prev => ({ ...prev, error: null }))
  }, [])

  /**
   * Set loading state
   */
  const setLoading = useCallback((isLoading: boolean) => {
    setState(prev => ({ ...prev, isLoading }))
  }, [])

  /**
   * Set error state
   */
  const setError = useCallback((error: string) => {
    setState(prev => ({ ...prev, error, isLoading: false }))
  }, [])

  /**
   * Set authenticated user
   */
  const setUser = useCallback((user: User | null, token: string | null = null) => {
    // Extract wallet info from user if available
    let walletAddress: string | null = null
    let walletType: 'browser' | 'privateKey' | null = null

    if (user && user._id && user._id.startsWith('0x')) {
      // User ID is a wallet address
      walletAddress = user._id
      // Determine wallet type from stored info or default to browser
      walletType = walletService.getWalletType() || 'browser'
    }

    setState(prev => ({
      ...prev,
      user,
      token: token || prev.token,
      isAuthenticated: !!user,
      isLoading: false,
      error: null,
      walletAddress,
      walletType,
    }))
  }, [])

  /**
   * Login user with credentials
   */
  const login = useCallback(async (credentials: LoginCredentials) => {
    try {
      setLoading(true)
      clearError()

      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(credentials),
      })

      const result: ApiResponse<AuthToken> = await response.json()

      if (!result.success || !result.data) {
        throw new Error(result.error || 'Login failed')
      }

      const { user, token } = result.data
      setUser(user, token)

      // Store token in localStorage for persistence
      if (typeof window !== 'undefined') {
        localStorage.setItem('auth-token', token)
      }

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Login failed'
      setError(errorMessage)
      throw error
    }
  }, [setLoading, clearError, setUser, setError])

  /**
   * Logout user
   * Clears all tokens (JWT, localStorage, cookies) and disconnects wallet
   */
  const logout = useCallback(async () => {
    try {
      setLoading(true)

      // Call logout API to blacklist token and clear server-side cookie
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Authorization': state.token ? `Bearer ${state.token}` : '',
        },
        credentials: 'include', // Ensure cookies are sent/cleared
      })

    } catch (error) {
      console.error('Logout API error:', error)
      // Continue with local logout even if API fails
    } finally {
      // Disconnect wallet if connected
      try {
        await walletService.disconnectWallet()
      } catch (walletError) {
        console.error('Wallet disconnect error:', walletError)
        // Continue with logout even if wallet disconnect fails
      }

      // Clear local state
      const addr = state.walletAddress
      clearAllPersistedAcksForWallet(addr)
      setUser(null, null)

      // Clear ALL auth-related items from localStorage
      if (typeof window !== 'undefined') {
        localStorage.removeItem('authToken')
        localStorage.removeItem('auth-token')
        localStorage.removeItem('user')
        // Clear any wallet-related cached data
        localStorage.removeItem('walletAddress')
        localStorage.removeItem('walletType')
      }
    }
  }, [state.token, state.walletAddress, setLoading, setUser])

  /**
   * Refresh authentication token
   */
  const refreshToken = useCallback(async () => {
    try {
      // Check both token keys for backward compatibility
      const storedToken = typeof window !== 'undefined' 
        ? (localStorage.getItem('authToken') || localStorage.getItem('auth-token'))
        : null

      if (!storedToken) {
        throw new Error('No token to refresh')
      }

      const decoded = decodeJwtPayload(storedToken)
      if (decoded?.type === 'access' && (!decoded.email || decoded.email === '')) {
        return
      }

      const response = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refreshToken: storedToken }),
      })

      const result: ApiResponse<AuthToken> = await response.json()

      if (!result.success || !result.data) {
        throw new Error(result.error || 'Token refresh failed')
      }

      const { user, token } = result.data
      setUser(user, token)

      // Update stored token (use authToken for wallet auth)
      if (typeof window !== 'undefined') {
        localStorage.setItem('authToken', token)
        localStorage.setItem('auth-token', token) // Keep both for compatibility
      }

    } catch (error) {
      console.error('Token refresh error:', error)
      // If refresh fails, logout user
      await logout()
    }
  }, [setUser, logout])

  /**
   * Get current user from API
   */
  const getCurrentUser = useCallback(async () => {
    try {
      // Check both token keys for backward compatibility
      // Wallet auth uses 'authToken', old auth uses 'auth-token'
      const storedToken = typeof window !== 'undefined' 
        ? (localStorage.getItem('authToken') || localStorage.getItem('auth-token'))
        : null

      if (!storedToken) {
        setLoading(false)
        return
      }

      const response = await fetch('/api/auth/me', {
        headers: {
          'Authorization': `Bearer ${storedToken}`,
        },
      })

      const result: ApiResponse<User> = await response.json()

      if (!result.success || !result.data) {
        // Token is invalid, clear both possible keys
        if (typeof window !== 'undefined') {
          localStorage.removeItem('authToken')
          localStorage.removeItem('auth-token')
        }
        setUser(null, null)
        return
      }

      setUser(result.data, storedToken)

    } catch (error) {
      console.error('Get current user error:', error)
      setUser(null, null)
    }
  }, [setUser, setLoading])

  /**
   * Initialize authentication state on mount
   */
  useEffect(() => {
    getCurrentUser()
  }, [getCurrentUser])

  /**
   * Set up token refresh interval
   */
  useEffect(() => {
    if (!state.isAuthenticated || !state.token) {
      return
    }

    // Check if token needs refresh every 5 minutes
    const interval = setInterval(() => {
      // This is a simplified check - in production you might want to
      // decode the JWT to check expiration time
      refreshToken()
    }, 5 * 60 * 1000) // 5 minutes

    return () => clearInterval(interval)
  }, [state.isAuthenticated, state.token, refreshToken])

  /**
   * Set up wallet account change detection
   * Task 7.3: Listen for wallet account changes
   */
  useEffect(() => {
    if (!state.isAuthenticated || state.walletType !== 'browser') {
      return
    }

    // Register callback for account changes
    const handleAccountChanged = async (newAddress: string) => {
      // Log out user when account changes
      // This ensures security - user must re-authenticate with new account
      await logout()
    }

    walletService.onAccountChanged(handleAccountChanged)

    // Cleanup is handled by walletService when disconnecting
    return () => {
      // No explicit cleanup needed - walletService manages listeners
    }
  }, [state.isAuthenticated, state.walletType, logout])

  /**
   * Connect wallet (browser wallet like MetaMask)
   * Task 7.2: Implement wallet authentication methods
   */
  const connectWallet = useCallback(async () => {
    try {
      setLoading(true)
      clearError()

      // Connect to browser wallet
      const walletAddress = await walletService.connectBrowserWallet()

      // Request authentication challenge
      const challengeResponse = await fetch('/api/auth/challenge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ walletAddress }),
      })

      const challengeResult = await challengeResponse.json()

      if (!challengeResult.success || !challengeResult.data) {
        throw new Error(challengeResult.error || 'Failed to get challenge')
      }

      const { challenge } = challengeResult.data

      // Sign challenge with wallet
      const signature = await walletService.signMessage(challenge.message)

      // Authenticate with signature
      const authResponse = await fetch('/api/auth/wallet', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          walletAddress,
          challenge,
          signature,
        }),
      })

      const authResult = await authResponse.json()

      if (!authResult.success || !authResult.data) {
        throw new Error(authResult.error || 'Authentication failed')
      }

      const { user, token } = authResult.data

      // Store token
      if (typeof window !== 'undefined') {
        localStorage.setItem('authToken', token)
      }

      // Update state
      setUser(user, token)

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Wallet connection failed'
      setError(errorMessage)
      
      // Clean up wallet connection on error
      await walletService.disconnectWallet()
      
      throw error
    }
  }, [setLoading, clearError, setUser, setError])

  /**
   * Connect with private key (development only)
   * Task 7.2: Implement wallet authentication methods
   */
  const connectWithPrivateKey = useCallback(async (privateKey: string) => {
    try {
      setLoading(true)
      clearError()

      // Connect with private key
      const walletAddress = await walletService.connectWithPrivateKey(privateKey)

      // Request authentication challenge
      const challengeResponse = await fetch('/api/auth/challenge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ walletAddress }),
      })

      const challengeResult = await challengeResponse.json()

      if (!challengeResult.success || !challengeResult.data) {
        throw new Error(challengeResult.error || 'Failed to get challenge')
      }

      const { challenge } = challengeResult.data

      // Sign challenge with private key
      const signature = await walletService.signMessage(challenge.message)

      // Authenticate with signature
      const authResponse = await fetch('/api/auth/wallet', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          walletAddress,
          challenge,
          signature,
        }),
      })

      const authResult = await authResponse.json()

      if (!authResult.success || !authResult.data) {
        throw new Error(authResult.error || 'Authentication failed')
      }

      const { user, token } = authResult.data

      // Store token
      if (typeof window !== 'undefined') {
        localStorage.setItem('authToken', token)
      }

      // Update state
      setUser(user, token)

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Private key authentication failed'
      setError(errorMessage)
      
      // Clean up wallet connection on error
      await walletService.disconnectWallet()
      
      throw error
    }
  }, [setLoading, clearError, setUser, setError])

  /**
   * Disconnect wallet
   * Task 7.2: Implement wallet authentication methods
   */
  const disconnect = useCallback(async () => {
    try {
      // Disconnect wallet service
      await walletService.disconnectWallet()
      
      // Logout user (clears tokens and state)
      await logout()
    } catch (error) {
      console.error('Disconnect error:', error)
      // Force logout even if disconnect fails
      await logout()
    }
  }, [logout])

  /**
   * Check if user has specific role
   * Task 7.4: Preserve role-based authorization logic
   */
  const hasRole = useCallback((role: 'admin' | 'user'): boolean => {
    if (!state.user) {
      return false
    }

    // Map wallet auth roles to system roles
    // 'admin' maps to 'admin' role
    // 'user' maps to any authenticated role
    
    if (role === 'admin') {
      return state.user.role === 'admin'
    }

    if (role === 'user') {
      return state.user.role === 'investor' || state.user.role === 'fund_manager' || state.user.role === 'admin'
    }

    return false
  }, [state.user])

  /**
   * Check if user has permission for resource and action
   * Task 7.4: Preserve role-based authorization logic
   */
  const hasPermission = useCallback((resource: string, action: string): boolean => {
    if (!state.user) {
      return false
    }

    // Admin has all permissions
    if (state.user.role === 'admin') {
      return true
    }

    // Fund manager has fund management permissions
    if (state.user.role === 'fund_manager') {
      return true
    }

    // Define permission rules for investors
    const investorPermissions: Record<string, string[]> = {
      portfolio: ['read'],
      holdings: ['read'],
      transactions: ['read'],
      performance: ['read'],
      risk: ['read'],
    }

    // Check if investor has permission
    if (state.user.role === 'investor') {
      const allowedActions = investorPermissions[resource]
      return allowedActions ? allowedActions.includes(action) : false
    }

    return false
  }, [state.user])

  return {
    ...state,
    login,
    logout,
    refreshToken,
    clearError,
    connectWallet,
    connectWithPrivateKey,
    disconnect,
    hasRole,
    hasPermission,
  }
}

/**
 * Hook to check if user has specific role
 */
export function useRole(requiredRole?: 'fund_manager' | 'investor'): boolean {
  // This would need to be used within AuthProvider context
  // For now, return false as a placeholder
  return false
}

/**
 * Hook to check if user is fund manager
 */
export function useIsFundManager(): boolean {
  return useRole('fund_manager')
}

/**
 * Hook to check if user is investor
 */
export function useIsInvestor(): boolean {
  return useRole('investor')
}

export default {
  useAuthState,
  useRole,
  useIsFundManager,
  useIsInvestor,
}