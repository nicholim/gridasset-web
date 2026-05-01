'use client'

import React, { createContext, useContext } from 'react'
import { useAuthState } from '@/hooks/useAuth'
import { User, LoginCredentials } from '@/types'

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

// Create authentication context
const AuthContext = createContext<AuthContextType | undefined>(undefined)

/**
 * Custom hook to use authentication context
 * @returns AuthContextType - Authentication context
 */
export function useAuth(): AuthContextType {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

/**
 * Authentication provider component
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuthState()

  return (
    <AuthContext.Provider value={auth}>
      {children}
    </AuthContext.Provider>
  )
}

export default AuthProvider