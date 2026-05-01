/**
 * Asset Holdings Table Component
 * 
 * Sortable, filterable table for displaying fund positions and holdings.
 * Includes search functionality and pagination.
 * 
 * Requirements: 5.1, 5.2, 5.3, 5.4
 */

'use client'

import React, { useState, useMemo, useCallback } from 'react'
import { Position } from '@/types'
import { formatCurrency, formatPercentage } from '@/lib/chart-config'
import { TokenBTC, TokenETH, TokenSOL, TokenUSDC } from '@web3icons/react'

export interface AssetHoldingsTableProps {
  positions: Position[]
  loading?: boolean
  error?: string
  onPositionClick?: (position: Position) => void
  showPagination?: boolean
  pageSize?: number
}

type SortField = 'symbol' | 'quantity' | 'currentPrice' | 'marketValue' | 'allocation' | 'unrealizedPnL'
type SortDirection = 'asc' | 'desc'

interface SortConfig {
  field: SortField
  direction: SortDirection
}

export const AssetHoldingsTable: React.FC<AssetHoldingsTableProps> = ({
  positions,
  loading = false,
  error,
  onPositionClick,
  showPagination = true,
  pageSize = 10,
}) => {
  const [searchTerm, setSearchTerm] = useState('')
  const [sortConfig, setSortConfig] = useState<SortConfig>({ field: 'marketValue', direction: 'desc' })
  const [currentPage, setCurrentPage] = useState(1)

  // Calculate total portfolio value for allocation percentages
  const totalPortfolioValue = useMemo(() => {
    return positions.reduce((total, position) => {
      return total + position.currentValue
    }, 0)
  }, [positions])

  // Filter positions based on search term
  const filteredPositions = useMemo(() => {
    if (!searchTerm) return positions

    const term = searchTerm.toLowerCase()
    return positions.filter(position => 
      position.symbol.toLowerCase().includes(term) ||
      position.metadata?.assetClass?.toLowerCase().includes(term) ||
      position.metadata?.sector?.toLowerCase().includes(term)
    )
  }, [positions, searchTerm])

  // Sort positions
  const sortedPositions = useMemo(() => {
    const sorted = [...filteredPositions].sort((a, b) => {
      let aValue: number | string
      let bValue: number | string

      switch (sortConfig.field) {
        case 'symbol':
          aValue = a.symbol
          bValue = b.symbol
          break
        case 'quantity':
          aValue = a.quantity
          bValue = b.quantity
          break
        case 'currentPrice':
          aValue = a.currentPrice
          bValue = b.currentPrice
          break
        case 'marketValue':
          aValue = a.currentValue
          bValue = b.currentValue
          break
        case 'allocation':
          aValue = a.allocationPercentage
          bValue = b.allocationPercentage
          break
        case 'unrealizedPnL':
          aValue = a.unrealizedPnL
          bValue = b.unrealizedPnL
          break
        default:
          aValue = 0
          bValue = 0
      }

      if (typeof aValue === 'string' && typeof bValue === 'string') {
        return sortConfig.direction === 'asc' 
          ? aValue.localeCompare(bValue)
          : bValue.localeCompare(aValue)
      }

      const numA = Number(aValue)
      const numB = Number(bValue)
      
      return sortConfig.direction === 'asc' ? numA - numB : numB - numA
    })

    return sorted
  }, [filteredPositions, sortConfig, totalPortfolioValue])

  // Paginate positions
  const paginatedPositions = useMemo(() => {
    if (!showPagination) return sortedPositions

    const startIndex = (currentPage - 1) * pageSize
    const endIndex = startIndex + pageSize
    return sortedPositions.slice(startIndex, endIndex)
  }, [sortedPositions, currentPage, pageSize, showPagination])

  // Calculate pagination info
  const totalPages = Math.ceil(sortedPositions.length / pageSize)
  const startItem = (currentPage - 1) * pageSize + 1
  const endItem = Math.min(currentPage * pageSize, sortedPositions.length)

  // Handle sort
  const handleSort = useCallback((field: SortField) => {
    setSortConfig(prev => ({
      field,
      direction: prev.field === field && prev.direction === 'asc' ? 'desc' : 'asc'
    }))
  }, [])

  // Handle search
  const handleSearch = useCallback((term: string) => {
    setSearchTerm(term)
    setCurrentPage(1) // Reset to first page when searching
  }, [])

  // Handle page change
  const handlePageChange = useCallback((page: number) => {
    setCurrentPage(page)
  }, [])

  // Check if asset is a cryptocurrency (has icon support)
  const isCryptocurrency = (symbol: string): boolean => {
    const cryptoSymbols = ['BTC', 'ETH', 'SOL', 'USDC', 'USDT', 'BNB', 'ADA', 'DOT', 'MATIC', 'AVAX', 'LINK', 'UNI', 'ATOM', 'XRP', 'DOGE']
    return cryptoSymbols.includes(symbol.toUpperCase())
  }

  // Get crypto icon component
  const getCryptoIcon = (symbol: string, size: number = 40) => {
    const iconProps = { size, variant: 'branded' as const }
    
    switch (symbol.toUpperCase()) {
      case 'BTC':
        return <TokenBTC {...iconProps} />
      case 'ETH':
        return <TokenETH {...iconProps} />
      case 'SOL':
        return <TokenSOL {...iconProps} />
      case 'USDC':
        return <TokenUSDC {...iconProps} />
      default:
        return null
    }
  }

  // Render sort icon
  const renderSortIcon = (field: SortField) => {
    if (sortConfig.field !== field) {
      return <span className="text-gray-400">↕️</span>
    }
    return sortConfig.direction === 'asc' ? 
      <span className="text-blue-600">↑</span> : 
      <span className="text-blue-600">↓</span>
  }

  if (loading) {
    return (
      <div className="w-full bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="animate-pulse">
          <div className="h-6 bg-gray-200 rounded w-1/4 mb-4"></div>
          <div className="space-y-3">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-12 bg-gray-200 rounded"></div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="w-full bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="text-center py-8">
          <div className="text-red-500 text-lg font-medium mb-2">Error Loading Holdings</div>
          <div className="text-gray-600">{error}</div>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full bg-white rounded-lg shadow-sm border border-gray-200">
      {/* Header with search */}
      <div className="p-6 border-b border-gray-200">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <h3 className="text-lg font-semibold text-gray-900">Asset Holdings</h3>
          
          <div className="flex items-center gap-4">
            <div className="relative">
              <input
                type="text"
                placeholder="Search assets..."
                value={searchTerm}
                onChange={(e) => handleSearch(e.target.value)}
                className="pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <svg className="h-5 w-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </div>
            </div>
            
            <div className="text-sm text-gray-500">
              {sortedPositions.length} assets
            </div>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50">
            <tr>
              <th 
                className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('symbol')}
              >
                <div className="flex items-center gap-1">
                  Asset {renderSortIcon('symbol')}
                </div>
              </th>
              <th 
                className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('quantity')}
              >
                <div className="flex items-center justify-end gap-1">
                  Quantity {renderSortIcon('quantity')}
                </div>
              </th>
              <th 
                className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('currentPrice')}
              >
                <div className="flex items-center justify-end gap-1">
                  Price {renderSortIcon('currentPrice')}
                </div>
              </th>
              <th 
                className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('marketValue')}
              >
                <div className="flex items-center justify-end gap-1">
                  Market Value {renderSortIcon('marketValue')}
                </div>
              </th>
              <th 
                className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('allocation')}
              >
                <div className="flex items-center justify-end gap-1">
                  Allocation {renderSortIcon('allocation')}
                </div>
              </th>
              <th 
                className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('unrealizedPnL')}
              >
                <div className="flex items-center justify-end gap-1">
                  Unrealized P&L {renderSortIcon('unrealizedPnL')}
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {paginatedPositions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-12 text-center text-gray-500">
                  {searchTerm ? 'No assets found matching your search' : 'No holdings to display'}
                </td>
              </tr>
            ) : (
              paginatedPositions.map((position) => {
                const marketValue = position.currentValue
                const allocation = position.allocationPercentage / 100 // Convert percentage to decimal
                const unrealizedPnL = position.unrealizedPnL
                const pnlPercentage = position.costBasis > 0 ? 
                  ((position.currentPrice - position.costBasis) / position.costBasis) : 0

                return (
                  <tr 
                    key={`${position.fundId}-${position.symbol}`}
                    className={`hover:bg-gray-50 ${onPositionClick ? 'cursor-pointer' : ''}`}
                    onClick={() => onPositionClick?.(position)}
                  >
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        <div className="flex-shrink-0 h-10 w-10">
                          {isCryptocurrency(position.symbol) ? (
                            getCryptoIcon(position.symbol, 40)
                          ) : (
                            <div className="h-10 w-10 rounded-full bg-gradient-to-br from-purple-400 to-indigo-600 flex items-center justify-center">
                              <span className="text-sm font-bold text-white">
                                {position.symbol.slice(0, 2)}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="ml-4">
                          <div className="text-sm font-medium text-gray-900">
                            {position.symbol}
                          </div>
                          {position.metadata?.assetClass && (
                            <div className="text-sm text-gray-500">
                              {position.metadata.assetClass}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm text-gray-900">
                      {position.quantity.toLocaleString(undefined, { 
                        minimumFractionDigits: 0, 
                        maximumFractionDigits: 8 
                      })}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm text-gray-900">
                      {formatCurrency(position.currentPrice)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium text-gray-900">
                      {formatCurrency(marketValue)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm text-gray-900">
                      {formatPercentage(allocation)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm">
                      <div className={`font-medium ${unrealizedPnL >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {formatCurrency(unrealizedPnL)}
                      </div>
                      <div className={`text-xs ${pnlPercentage >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                        {formatPercentage(pnlPercentage)}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {showPagination && totalPages > 1 && (
        <div className="px-6 py-4 border-t border-gray-200">
          <div className="flex items-center justify-between">
            <div className="text-sm text-gray-700">
              Showing {startItem} to {endItem} of {sortedPositions.length} results
            </div>
            
            <div className="flex items-center gap-2">
              <button
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage === 1}
                className="px-3 py-2 text-sm font-medium text-gray-500 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Previous
              </button>
              
              {[...Array(totalPages)].map((_, i) => {
                const page = i + 1
                const isCurrentPage = page === currentPage
                
                // Show first page, last page, current page, and pages around current
                if (
                  page === 1 || 
                  page === totalPages || 
                  (page >= currentPage - 1 && page <= currentPage + 1)
                ) {
                  return (
                    <button
                      key={page}
                      onClick={() => handlePageChange(page)}
                      className={`px-3 py-2 text-sm font-medium rounded-md ${
                        isCurrentPage
                          ? 'bg-blue-600 text-white'
                          : 'text-gray-500 bg-white border border-gray-300 hover:bg-gray-50'
                      }`}
                    >
                      {page}
                    </button>
                  )
                } else if (
                  page === currentPage - 2 || 
                  page === currentPage + 2
                ) {
                  return (
                    <span key={page} className="px-2 py-2 text-sm text-gray-400">
                      ...
                    </span>
                  )
                }
                return null
              })}
              
              <button
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage === totalPages}
                className="px-3 py-2 text-sm font-medium text-gray-500 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default AssetHoldingsTable