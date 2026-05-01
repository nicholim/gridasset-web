'use client'

import { useAuth } from '@/components/auth/AuthProvider'
import { formatDate } from '@/utils'

/**
 * User profile component
 * Displays authenticated user information and logout functionality
 */

interface UserProfileProps {
  className?: string
}

export default function UserProfile({ className = '' }: UserProfileProps) {
  const { user, logout, isLoading } = useAuth()

  if (!user) {
    return null
  }

  const handleLogout = async () => {
    try {
      await logout()
    } catch (error) {
      console.error('Logout failed:', error)
    }
  }

  const getRoleBadgeColor = (role: string) => {
    switch (role) {
      case 'fund_manager':
        return 'bg-blue-100 text-blue-800'
      case 'investor':
        return 'bg-green-100 text-green-800'
      default:
        return 'bg-gray-100 text-gray-800'
    }
  }

  const getRoleDisplayName = (role: string) => {
    switch (role) {
      case 'fund_manager':
        return 'Fund Manager'
      case 'investor':
        return 'Investor'
      default:
        return role
    }
  }

  return (
    <div className={`bg-white shadow-lg rounded-lg p-6 ${className}`}>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-xl font-semibold text-gray-900">User Profile</h2>
        <button
          onClick={handleLogout}
          disabled={isLoading}
          className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 
                     rounded-md focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500
                     disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
        >
          {isLoading ? 'Signing out...' : 'Sign Out'}
        </button>
      </div>

      <div className="space-y-4">
        {/* User Avatar */}
        <div className="flex items-center space-x-4">
          <div className="h-16 w-16 bg-gray-300 rounded-full flex items-center justify-center">
            <svg className="h-8 w-8 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} 
                    d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          </div>
          <div>
            <h3 className="text-lg font-medium text-gray-900">{user.email}</h3>
            <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${getRoleBadgeColor(user.role)}`}>
              {getRoleDisplayName(user.role)}
            </span>
          </div>
        </div>

        {/* User Details */}
        <div className="grid grid-cols-1 gap-4">
          <div className="bg-gray-50 p-4 rounded-md">
            <dt className="text-sm font-medium text-gray-500">Email Address</dt>
            <dd className="mt-1 text-sm text-gray-900">{user.email}</dd>
          </div>

          <div className="bg-gray-50 p-4 rounded-md">
            <dt className="text-sm font-medium text-gray-500">Role</dt>
            <dd className="mt-1 text-sm text-gray-900">{getRoleDisplayName(user.role)}</dd>
          </div>

          <div className="bg-gray-50 p-4 rounded-md">
            <dt className="text-sm font-medium text-gray-500">Account Created</dt>
            <dd className="mt-1 text-sm text-gray-900">{formatDate(user.createdAt, 'long')}</dd>
          </div>

          {user.lastLogin && (
            <div className="bg-gray-50 p-4 rounded-md">
              <dt className="text-sm font-medium text-gray-500">Last Login</dt>
              <dd className="mt-1 text-sm text-gray-900">{formatDate(user.lastLogin, 'time')}</dd>
            </div>
          )}
        </div>

        {/* Role-specific Information */}
        {user.role === 'fund_manager' && (
          <div className="bg-blue-50 border border-blue-200 rounded-md p-4">
            <div className="flex">
              <svg className="h-5 w-5 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} 
                      d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div className="ml-3">
                <h4 className="text-sm font-medium text-blue-800">Fund Manager Access</h4>
                <p className="text-sm text-blue-700 mt-1">
                  You have full access to all fund management features including analytics, 
                  portfolio management, and administrative functions.
                </p>
              </div>
            </div>
          </div>
        )}

        {user.role === 'investor' && (
          <div className="bg-green-50 border border-green-200 rounded-md p-4">
            <div className="flex">
              <svg className="h-5 w-5 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} 
                      d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div className="ml-3">
                <h4 className="text-sm font-medium text-green-800">Investor Access</h4>
                <p className="text-sm text-green-700 mt-1">
                  You have read-only access to fund performance data, portfolio information, 
                  and investment analytics.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}