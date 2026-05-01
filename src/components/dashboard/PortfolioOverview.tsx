'use client'

/**
 * Portfolio Overview Component
 * 
 * Real-time display of key portfolio metrics including NAV, AUM, and investor count.
 * Creates asset allocation visualization with progress bars.
 * 
 * Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
 */

import React, { useState, useEffect } from 'react'
import { binancePriceFeed } from '@/services/binancePriceFeed'
import { dzengiPriceFeed } from '@/services/dzengiPriceFeed'
import { 
  PriceChange, 
  getCryptoIconWithFallback,
  formatCurrency,
  formatPercentage,
  formatPrice,
  getFlashClass as getFlashClassUtil,
  FLASH_DURATION_MS
} from '@/lib/priceUtils'

interface PortfolioOverviewProps {
  fundId: string
  className?: string
}

interface PortfolioMetrics {
  nav: number
  aum: number
  investorCount: number
  inceptionDate: string
  sinceInceptionReturn: number
  dailyChange: number
  dailyChangePercent: number
}

interface AssetAllocation {
  symbol: string
  value: number
  quantity?: number
  price?: number
  percentage: number
  change24h: number
  assetClass: string
}

const defaultMetrics: PortfolioMetrics = {
  nav: 0,
  aum: 0,
  investorCount: 0,
  inceptionDate: '',
  sinceInceptionReturn: 0,
  dailyChange: 0,
  dailyChangePercent: 0
}

export default function PortfolioOverview({ fundId, className = '' }: PortfolioOverviewProps) {
  const [metrics, setMetrics] = useState<PortfolioMetrics>(defaultMetrics)
  const [allocation, setAllocation] = useState<AssetAllocation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [wsConnected, setWsConnected] = useState(false)
  const [priceChanges, setPriceChanges] = useState<PriceChange>({})

  // Fetch initial portfolio data
  useEffect(() => {
    const fetchPortfolioData = async () => {
      try {
        setLoading(true)
        setError(null)

        // Get auth token from localStorage
        const token = typeof window !== 'undefined' 
          ? (localStorage.getItem('authToken') || localStorage.getItem('auth-token'))
          : null

        const headers: HeadersInit = {}
        if (token) {
          headers['Authorization'] = `Bearer ${token}`
        }

        // Fetch portfolio metrics
        const metricsResponse = await fetch(`/api/portfolio/metrics/${fundId}`, { headers })
        if (!metricsResponse.ok) {
          throw new Error('Failed to fetch portfolio metrics')
        }
        const metricsData = await metricsResponse.json()
        setMetrics(metricsData)

        // Fetch asset allocation
        const allocationResponse = await fetch(`/api/portfolio/allocation/${fundId}`, { headers })
        if (!allocationResponse.ok) {
          throw new Error('Failed to fetch asset allocation')
        }
        const allocationData = await allocationResponse.json()
        setAllocation(allocationData)

        setLastUpdated(new Date())
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load portfolio data')
      } finally {
        setLoading(false)
      }
    }

    if (fundId) {
      fetchPortfolioData()
    }
  }, [fundId])

  // Set up real-time price updates via Binance WebSocket
  useEffect(() => {
    if (!fundId || allocation.length === 0) return

    // Extract unique crypto symbols (exclude stablecoins)
    const cryptoSymbols = allocation
      .filter(asset => asset.symbol !== 'USDC' && asset.assetClass === 'Cryptocurrency')
      .map(asset => `${asset.symbol}USDT`)

    if (cryptoSymbols.length === 0) return

    // Check connection status periodically
    const checkConnection = setInterval(() => {
      setWsConnected(binancePriceFeed.isConnected())
    }, 1000)

    // Subscribe to price updates for each symbol
    const unsubscribeFunctions = cryptoSymbols.map(symbol => {
      return binancePriceFeed.subscribe(symbol, (sym, price, change24h) => {
        const assetSymbol = sym.replace('USDT', '')
        
        // Track price direction for flash animation
        setAllocation(prev => {
          const currentAsset = prev.find(a => a.symbol === assetSymbol)
          if (currentAsset && currentAsset.price) {
            const direction = price > currentAsset.price ? 'up' : price < currentAsset.price ? 'down' : 'neutral'
            
            setPriceChanges(changes => ({
              ...changes,
              [assetSymbol]: {
                direction,
                timestamp: Date.now()
              }
            }))
          }
          
          // Update allocation with new price
          const updated = prev.map(asset => {
            if (asset.symbol === assetSymbol) {
              const newValue = (asset.quantity || 0) * price
              return {
                ...asset,
                value: newValue,
                price,
                change24h
              }
            }
            return asset
          })

          // Recalculate percentages
          const totalValue = updated.reduce((sum, asset) => sum + asset.value, 0)
          return updated.map(asset => ({
            ...asset,
            percentage: totalValue > 0 ? (asset.value / totalValue) * 100 : 0
          }))
        })

        setLastUpdated(new Date())
      })
    })

    // Subscribe to Dzengi for tokenized assets (stocks/ETFs)
    const tokenizedAssets = allocation
      .filter(asset => asset.assetClass === 'Tokenized Asset')
      .map(asset => asset.symbol)

    const dzengiUnsubscribeFunctions = tokenizedAssets.map(symbol => {
      return dzengiPriceFeed.subscribe(symbol, (sym, price, change24h) => {
        // Track price direction for flash animation
        setAllocation(prev => {
          const currentAsset = prev.find(a => a.symbol === sym)
          if (currentAsset && currentAsset.price) {
            const direction = price > currentAsset.price ? 'up' : price < currentAsset.price ? 'down' : 'neutral'
            
            setPriceChanges(changes => ({
              ...changes,
              [sym]: {
                direction,
                timestamp: Date.now()
              }
            }))
          }
          
          // Update allocation with new price
          const updated = prev.map(asset => {
            if (asset.symbol === sym) {
              const newValue = (asset.quantity || 0) * price
              return {
                ...asset,
                value: newValue,
                price,
                change24h
              }
            }
            return asset
          })

          // Recalculate percentages
          const totalValue = updated.reduce((sum, asset) => sum + asset.value, 0)
          return updated.map(asset => ({
            ...asset,
            percentage: totalValue > 0 ? (asset.value / totalValue) * 100 : 0
          }))
        })

        setLastUpdated(new Date())
      })
    })

    // Cleanup: unsubscribe from all price feeds
    return () => {
      clearInterval(checkConnection)
      unsubscribeFunctions.forEach(unsubscribe => unsubscribe())
      dzengiUnsubscribeFunctions.forEach(unsubscribe => unsubscribe())
    }
  }, [fundId, allocation.length])

  // Generate colors for allocation visualization
  const generateColors = (count: number) => {
    const colors = [
      '#3B82F6', '#EF4444', '#10B981', '#F59E0B', '#8B5CF6',
      '#EC4899', '#06B6D4', '#84CC16', '#F97316', '#6366F1'
    ]
    return colors.slice(0, count)
  }

  // Get flash animation class for price changes (uses shared utility)
  const getFlashClass = (symbol: string): string => {
    return getFlashClassUtil(symbol, priceChanges, FLASH_DURATION_MS)
  }

  // Get flash animation class for AUM
  if (loading) {
    return (
      <div className={`bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6 ${className}`}>
        <div className="animate-pulse">
          <div className="h-6 bg-gray-200 dark:bg-gray-700 rounded w-1/3 mb-4"></div>
          <div className="grid grid-cols-2 gap-4 mb-6">
            <div className="h-20 bg-gray-200 dark:bg-gray-700 rounded"></div>
            <div className="h-20 bg-gray-200 dark:bg-gray-700 rounded"></div>
          </div>
          <div className="h-64 bg-gray-200 dark:bg-gray-700 rounded"></div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className={`bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6 ${className}`}>
        <div className="text-center">
          <div className="text-red-500 dark:text-red-400 text-lg mb-2">⚠️</div>
          <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">Error Loading Portfolio</h3>
          <p className="text-gray-600 dark:text-gray-400 mb-4">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
          >
            Retry
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className={`bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 ${className}`}>
      {/* Header */}
      <div className="p-6 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Portfolio Overview</h2>
            {wsConnected && (
              <span className="flex items-center gap-1 text-xs text-green-600 dark:text-green-400">
                <span className="w-2 h-2 bg-green-600 dark:bg-green-400 rounded-full animate-pulse"></span>
                Live
              </span>
            )}
          </div>
          {lastUpdated && (
            <span className="text-xs text-gray-500">
              Updated {lastUpdated.toLocaleTimeString()}
            </span>
          )}
        </div>
      </div>

      {/* Key Metrics */}
      <div className="p-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {/* NAV */}
          <div className="text-center">
            <div className="text-2xl font-bold text-gray-900 dark:text-white">
              {formatCurrency(metrics.nav)}
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400">NAV per Share</div>
            <div className={`text-xs mt-1 ${
              metrics.dailyChangePercent >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'
            }`}>
              {metrics.dailyChangePercent >= 0 ? '↗' : '↘'} {formatPercentage(Math.abs(metrics.dailyChangePercent))}
            </div>
          </div>

          {/* AUM */}
          <div className="text-center">
            <div className="text-2xl font-bold text-gray-900 dark:text-white transition-all duration-200">
              {formatCurrency(metrics.aum)}
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400">Total AUM</div>
            <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              {formatCurrency(metrics.dailyChange)} today
            </div>
          </div>

          {/* Investors */}
          <div className="text-center">
            <div className="text-2xl font-bold text-gray-900 dark:text-white">
              {metrics.investorCount.toLocaleString()}
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400">Active Investors</div>
          </div>

          {/* Since Inception */}
          <div className="text-center">
            <div className="text-2xl font-bold text-gray-900 dark:text-white">
              {formatPercentage(metrics.sinceInceptionReturn)}
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400">Since Inception</div>
            {metrics.inceptionDate && (
              <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                {new Date(metrics.inceptionDate).toLocaleDateString()}
              </div>
            )}
          </div>
        </div>

        {/* Asset Allocation */}
        {allocation.length > 0 && (
          <div>
            <h3 className="text-md font-medium text-gray-900 dark:text-white mb-4">Asset Allocation</h3>
            
            {/* Visual Allocation Bars */}
            <div className="mb-6">
              <div className="space-y-3">
                {allocation.map((asset, index) => (
                  <div key={asset.symbol}>
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center">
                        <div 
                          className="w-3 h-3 rounded-full mr-2"
                          style={{ backgroundColor: generateColors(allocation.length)[index] }}
                        ></div>
                        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{asset.symbol}</span>
                      </div>
                      <span className="text-sm text-gray-600 dark:text-gray-400">{formatPercentage(asset.percentage)}</span>
                    </div>
                    <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                      <div
                        className="h-2 rounded-full transition-all duration-300"
                        style={{
                          width: `${asset.percentage}%`,
                          backgroundColor: generateColors(allocation.length)[index]
                        }}
                      ></div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Allocation Table */}
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                <thead className="bg-gray-50 dark:bg-gray-700/50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                      Asset
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                      Price
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                      Value
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                      Allocation
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                      24h Change
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                  {allocation.map((asset, index) => (
                    <tr key={asset.symbol} className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center">
                          <div className="mr-3">
                            {getCryptoIconWithFallback(asset.symbol, 32)}
                          </div>
                          <div>
                            <div className="text-sm font-medium text-gray-900 dark:text-white">{asset.symbol}</div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">{asset.assetClass}</div>
                          </div>
                        </div>
                      </td>
                      <td className={`px-4 py-3 whitespace-nowrap text-right text-sm font-mono transition-all duration-200 ${getFlashClass(asset.symbol)}`}>
                        {asset.price ? (
                          <span className="font-semibold text-gray-900 dark:text-white">
                            {formatPrice(asset.price)}
                          </span>
                        ) : (
                          <span className="text-gray-500 dark:text-gray-400">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-right text-sm text-gray-900 dark:text-white transition-all duration-300">
                        {formatCurrency(asset.value)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-right text-sm text-gray-900 dark:text-white transition-all duration-300">
                        {formatPercentage(asset.percentage)}
                      </td>
                      <td className={`px-4 py-3 whitespace-nowrap text-right text-sm font-semibold transition-colors duration-200 ${
                        asset.change24h >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'
                      }`}>
                        <span className="inline-flex items-center">
                          {asset.change24h >= 0 ? (
                            <svg className="w-4 h-4 mr-1" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M5.293 9.707a1 1 0 010-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 01-1.414 1.414L11 7.414V15a1 1 0 11-2 0V7.414L6.707 9.707a1 1 0 01-1.414 0z" clipRule="evenodd" />
                            </svg>
                          ) : (
                            <svg className="w-4 h-4 mr-1" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M14.707 10.293a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 111.414-1.414L9 12.586V5a1 1 0 012 0v7.586l2.293-2.293a1 1 0 011.414 0z" clipRule="evenodd" />
                            </svg>
                          )}
                          {formatPercentage(Math.abs(asset.change24h))}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}