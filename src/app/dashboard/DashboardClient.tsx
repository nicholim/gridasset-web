'use client'

import { useEffect, useState, useRef } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/auth/AuthProvider'
import InvestorDashboard from '@/components/dashboard/InvestorDashboard'
import FundManagerDashboard from '@/components/dashboard/FundManagerDashboard'
import AdminDashboard from '@/components/dashboard/AdminDashboard'
import { NotificationCenter } from '@/components/notifications'
import { PageTransition } from '@/components/common'

type ArtifactEntry = { abi: any; bytecode: any }

interface Props {
  initialArtifacts?: Record<string, ArtifactEntry>
}

export default function DashboardClient({ initialArtifacts = {} }: Props) {
  const router = useRouter()
  const { user, isAuthenticated, isLoading, logout, walletAddress } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // Close menu when clicking outside
  useEffect(() => {
    if (!menuOpen) return
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [menuOpen])

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/')
    }
  }, [isLoading, isAuthenticated, router])

  const handleLogout = async () => {
    await logout()
    router.push('/')
  }

  const formatAddress = (address: string): string => {
    return `${address.slice(0, 6)}...${address.slice(-4)}`
  }

  const getRoleBadgeColor = (role: string) => {
    if (role === 'admin') return 'bg-amber-100 text-amber-800'
    return role === 'fund_manager' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'
  }

  const getRoleDisplayName = (role: string) => {
    if (role === 'admin') return 'Admin'
    return role === 'fund_manager' ? 'Fund Manager' : 'Investor'
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">Loading dashboard...</p>
        </div>
      </div>
    )
  }

  if (!isAuthenticated || !user) {
    return null
  }

  const isFundManager = user.role === 'fund_manager'
  const isAdmin = user.role === 'admin'

  return (
    <PageTransition>
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
        {/* Header */}
        <header className="bg-white dark:bg-gray-800 shadow-sm border-b border-gray-200 dark:border-gray-700 sticky top-0 z-10">
          <div className="max-w-7xl mx-auto py-4 px-4 sm:px-6 lg:px-8">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-3">
                <Image
                  src="/gridasset-logo.png"
                  alt="GridAsset"
                  width={40}
                  height={40}
                  className="rounded-md"
                  priority
                />
                <div>
                  <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
                    GridAsset
                  </h1>
                  {walletAddress && (
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 font-mono">
                      {formatAddress(walletAddress)}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center space-x-4">
                {user.role && (
                  <span className={`inline-flex px-3 py-1 text-sm font-semibold rounded-full ${getRoleBadgeColor(user.role)}`}>
                    {getRoleDisplayName(user.role)}
                  </span>
                )}
                {!isAdmin && <NotificationCenter />}
                <div className="relative" ref={menuRef}>
                  <button
                    onClick={() => setMenuOpen(open => !open)}
                    aria-expanded={menuOpen}
                    className="px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-md focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-gray-300 transition-colors"
                  >
                    ☰ Menu
                  </button>

                  {menuOpen && (
                    <div className="absolute right-0 mt-2 w-56 bg-white text-gray-800 border border-gray-300 rounded-md shadow-lg ring-1 ring-black ring-opacity-5 z-20">
                      {!isAdmin && (
                        <>
                          <button
                            onClick={() => { setMenuOpen(false); router.push('/transactions') }}
                            className="w-full text-left px-4 py-2 hover:bg-gray-100 text-gray-700"
                          >
                            Transactions
                          </button>
                          <button
                            onClick={() => { setMenuOpen(false); router.push('/reports') }}
                            className="w-full text-left px-4 py-2 hover:bg-gray-100 text-gray-700"
                          >
                            Reports
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => { setMenuOpen(false); router.push('/settings') }}
                        className="w-full text-left px-4 py-2 hover:bg-gray-100 text-gray-700"
                      >
                        Settings
                      </button>
                    </div>
                  )}
                </div>

                <button
                  onClick={handleLogout}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 
                             rounded-md focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500
                             transition-colors"
                >
                  Sign Out
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">
          <div className="px-4 py-6 sm:px-0 space-y-6">

            {/* Role-differentiated dashboard view (Req 6.1) */}
            {isAdmin ? (
              <AdminDashboard
                walletAddress={walletAddress ?? ''}
                initialArtifacts={initialArtifacts}
              />
            ) : isFundManager ? (
              <FundManagerDashboard
                walletAddress={walletAddress ?? ''}
                initialArtifacts={initialArtifacts}
              />
            ) : (
              <InvestorDashboard walletAddress={walletAddress ?? ''} />
            )}

            {/* Quick Actions */}
            <div className="bg-white dark:bg-gray-800 shadow-sm rounded-lg p-6 border border-gray-200 dark:border-gray-700">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Quick Actions</h2>
              <div className={`grid grid-cols-1 ${isAdmin ? 'md:grid-cols-1 max-w-sm' : 'md:grid-cols-3'} gap-4`}>
                {!isAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => router.push('/transactions')}
                      className="block w-full text-left p-4 bg-gray-50 dark:bg-gray-700/50 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors border border-gray-200 dark:border-gray-600"
                    >
                      <div className="flex items-center">
                        <span className="text-2xl mr-3">💳</span>
                        <div>
                          <h3 className="text-sm font-medium text-gray-900 dark:text-white">View Transactions</h3>
                          <p className="text-xs text-gray-500 dark:text-gray-400">Transaction history</p>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => router.push('/reports')}
                      className="block w-full text-left p-4 bg-gray-50 dark:bg-gray-700/50 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors border border-gray-200 dark:border-gray-600"
                    >
                      <div className="flex items-center">
                        <span className="text-2xl mr-3">📄</span>
                        <div>
                          <h3 className="text-sm font-medium text-gray-900 dark:text-white">Generate Report</h3>
                          <p className="text-xs text-gray-500 dark:text-gray-400">Export data</p>
                        </div>
                      </div>
                    </button>
                  </>
                )}

                <a
                  href="/settings"
                  className="block p-4 bg-gray-50 dark:bg-gray-700/50 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors border border-gray-200 dark:border-gray-600"
                >
                  <div className="flex items-center">
                    <span className="text-2xl mr-3">⚙️</span>
                    <div>
                      <h3 className="text-sm font-medium text-gray-900 dark:text-white">Settings</h3>
                      <p className="text-xs text-gray-500 dark:text-gray-400">{isAdmin ? 'Theme & blockchain preferences' : 'Account settings'}</p>
                    </div>
                  </div>
                </a>
              </div>
            </div>

          </div>
        </main>
      </div>
    </PageTransition>
  )
}
