'use client'

import { useState } from 'react'
import Link from 'next/link'
import WalletLoginForm from '@/components/auth/WalletLoginForm'
import type { WalletUser } from '@/services/walletAuth'

/**
 * Wallet Login Test Page
 * 
 * A dedicated test page for wallet authentication functionality.
 * This page allows testing the wallet login flow without modifying
 * the existing login page.
 */
export default function WalletLoginPage() {
  const [authSuccess, setAuthSuccess] = useState(false)
  const [authenticatedUser, setAuthenticatedUser] = useState<WalletUser | null>(null)

  const handleSuccess = (user: WalletUser) => {
    setAuthSuccess(true)
    setAuthenticatedUser(user)
  }

  const handleError = (error: Error) => {
    console.error('Authentication error:', error)
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">
            Wallet Authentication Test
          </h1>
          <p className="text-gray-600">
            Test the wallet login functionality
          </p>
        </div>

        {/* Success Message */}
        {authSuccess && authenticatedUser && (
          <div className="mb-6 bg-green-50 border-2 border-green-200 rounded-lg p-6 shadow-md">
            <div className="flex items-start">
              <svg 
                className="h-6 w-6 text-green-500 mt-0.5 flex-shrink-0" 
                fill="none" 
                viewBox="0 0 24 24" 
                stroke="currentColor"
              >
                <path 
                  strokeLinecap="round" 
                  strokeLinejoin="round" 
                  strokeWidth={2} 
                  d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" 
                />
              </svg>
              <div className="ml-3">
                <h3 className="text-lg font-semibold text-green-800 mb-2">
                  Authentication Successful!
                </h3>
                <div className="text-sm text-green-700 space-y-1">
                  <p>
                    <span className="font-medium">Address:</span>{' '}
                    <span className="font-mono">{authenticatedUser.walletAddress}</span>
                  </p>
                  <p>
                    <span className="font-medium">Role:</span>{' '}
                    {authenticatedUser.role}
                  </p>
                  <p>
                    <span className="font-medium">Connected At:</span>{' '}
                    {new Date(authenticatedUser.connectedAt).toLocaleString()}
                  </p>
                </div>
                <p className="mt-3 text-sm text-green-600">
                  Redirecting to dashboard...
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Wallet Login Form */}
        {!authSuccess && (
          <WalletLoginForm
            onSuccess={handleSuccess}
            onError={handleError}
          />
        )}

        {/* Navigation Links */}
        <div className="mt-8 text-center space-y-3">
          <Link 
            href="/"
            className="block text-sm text-blue-600 hover:text-blue-800 font-medium transition-colors"
          >
            ← Back to Main Page
          </Link>
          
          {authSuccess && (
            <Link 
              href="/dashboard"
              className="block text-sm text-green-600 hover:text-green-800 font-medium transition-colors"
            >
              Go to Dashboard →
            </Link>
          )}
        </div>

        {/* Test Info */}
        <div className="mt-8 bg-white rounded-lg shadow-md p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-3">
            Test Information
          </h2>
          <div className="text-sm text-gray-600 space-y-2">
            <p>
              This page is for testing wallet authentication functionality:
            </p>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>Connect with browser wallet (MetaMask, etc.)</li>
              <li>Or use private key for development testing</li>
              <li>Sign authentication challenge</li>
              <li>View success message with user details</li>
              <li>Automatic redirect to dashboard</li>
            </ul>
            <p className="mt-4 text-xs text-gray-500 italic">
              Note: This is a test page and does not replace the main login page.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
