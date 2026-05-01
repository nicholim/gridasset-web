'use client'

import { useEffect, useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import dynamic from 'next/dynamic'
import { useAuth } from '@/components/auth/AuthProvider'
import { PageTransition } from '@/components/common'
import type { AllocationSlice } from '@/services/productRegistry'

// Dynamic imports to prevent SSR issues with Chart.js
const PortfolioOverview = dynamic(() => import('@/components/dashboard/PortfolioOverview'), {
  ssr: false,
  loading: () => <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6 animate-pulse"><div className="h-64 bg-gray-200 dark:bg-gray-700 rounded"></div></div>
})

const ProductRiskMetrics = dynamic(() => import('@/components/dashboard/ProductRiskMetrics'), {
  ssr: false,
  loading: () => <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6 animate-pulse"><div className="h-48 bg-gray-200 dark:bg-gray-700 rounded"></div></div>
})

const PerformanceSummaryCard = dynamic(() => import('@/components/dashboard/PerformanceSummaryCard'), {
  ssr: false,
  loading: () => <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6 animate-pulse"><div className="h-36 bg-gray-200 dark:bg-gray-700 rounded"></div></div>
})

export default function ProductDetailPage() {
  const router = useRouter()
  const params = useParams()
  const vaultAddress = params.vaultAddress as string
  const { user, isAuthenticated, isLoading } = useAuth()

  const [productName, setProductName] = useState<string>('Product Details')
  const [targetAllocation, setTargetAllocation] = useState<AllocationSlice[]>([])

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/')
    }
  }, [isLoading, isAuthenticated, router])

  // Fetch product info including allocation
  useEffect(() => {
    if (!vaultAddress) return

    // Try fetching from the products API (DB/config-backed products)
    fetch('/api/products')
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        const product = data?.products?.find((p: any) =>
          p.vaultAddress.toLowerCase() === vaultAddress.toLowerCase()
        )
        if (product) {
          setProductName(product.name)
          if (product.targetAllocation?.length > 0) {
            setTargetAllocation(product.targetAllocation)
          }
        }
      })
      .catch(() => {})
  }, [vaultAddress])

  const formatAddress = (address: string): string =>
    `${address.slice(0, 6)}...${address.slice(-4)}`

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">Loading...</p>
        </div>
      </div>
    )
  }

  if (!isAuthenticated || !user) return null

  return (
    <PageTransition>
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
        {/* Header */}
        <header className="bg-white dark:bg-gray-800 shadow-sm border-b border-gray-200 dark:border-gray-700 sticky top-0 z-10">
          <div className="max-w-7xl mx-auto py-4 px-4 sm:px-6 lg:px-8">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-4">
                <button
                  onClick={() => router.push('/dashboard')}
                  className="inline-flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg transition-colors"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                  </svg>
                  Back to Dashboard
                </button>
                <div>
                  <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{productName}</h1>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 font-mono">
                    {formatAddress(vaultAddress)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="max-w-7xl mx-auto py-6 px-4 sm:px-6 lg:px-8">
          <div className="space-y-6">
            {/* Portfolio Overview - shows fund's holdings with live prices */}
            <PortfolioOverview fundId={vaultAddress} />

            {/* Historical NAV-based performance summary */}
            <PerformanceSummaryCard fundId={vaultAddress} />

            {/* Risk Metrics — live from on-chain price feeds */}
            {targetAllocation.length > 0 && (
              <ProductRiskMetrics
                vaultAddress={vaultAddress}
                targetAllocation={targetAllocation}
                pollIntervalMs={30000}
              />
            )}
          </div>
        </main>
      </div>
    </PageTransition>
  )
}
