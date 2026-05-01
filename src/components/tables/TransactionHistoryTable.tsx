/**
 * Transaction History Table Component
 * 
 * Sortable, filterable table for displaying transaction history.
 * Includes search, filtering, and pagination functionality.
 * 
 * Requirements: 5.5, 5.6, 5.7, 5.8
 */

'use client'

import React, { useState, useMemo, useCallback } from 'react'
import { Transaction, TransactionType } from '@/types'
import { formatCurrency } from '@/lib/chart-config'

export interface TransactionHistoryTableProps {
  transactions: Transaction[]
  loading?: boolean
  error?: string
  onTransactionClick?: (transaction: Transaction) => void
  showPagination?: boolean
  pageSize?: number
  showFilters?: boolean
}

type SortField = 'timestamp' | 'type' | 'symbol' | 'quantity' | 'price' | 'value' | 'fees'
type SortDirection = 'asc' | 'desc'

interface SortConfig {
  field: SortField
  direction: SortDirection
}

interface FilterConfig {
  type: TransactionType[]
  symbol: string[]
  dateRange: {
    start?: Date
    end?: Date
  }
  valueRange: {
    min?: number
    max?: number
  }
}

const TRANSACTION_TYPE_OPTIONS: { value: TransactionType; label: string; color: string }[] = [
  { value: 'buy', label: 'Buy', color: 'bg-green-100 text-green-800' },
  { value: 'sell', label: 'Sell', color: 'bg-red-100 text-red-800' },
  { value: 'swap', label: 'Swap', color: 'bg-blue-100 text-blue-800' },
  { value: 'deposit', label: 'Deposit', color: 'bg-purple-100 text-purple-800' },
  { value: 'redemption', label: 'Redemption', color: 'bg-orange-100 text-orange-800' },
]

export const TransactionHistoryTable: React.FC<TransactionHistoryTableProps> = ({
  transactions,
  loading = false,
  error,
  onTransactionClick,
  showPagination = true,
  pageSize = 20,
  showFilters = true,
}) => {
  const [searchTerm, setSearchTerm] = useState('')
  const [sortConfig, setSortConfig] = useState<SortConfig>({ field: 'timestamp', direction: 'desc' })
  const [currentPage, setCurrentPage] = useState(1)
  const [filters, setFilters] = useState<FilterConfig>({
    type: [],
    symbol: [],
    dateRange: {},
    valueRange: {},
  })
  const [showFilterPanel, setShowFilterPanel] = useState(false)

  // Get unique symbols for filter options
  const uniqueSymbols = useMemo(() => {
    const symbols = new Set(transactions.map(tx => tx.symbol))
    return Array.from(symbols).sort()
  }, [transactions])

  // Filter transactions
  const filteredTransactions = useMemo(() => {
    let filtered = transactions

    // Search filter
    if (searchTerm) {
      const term = searchTerm.toLowerCase()
      filtered = filtered.filter(tx => 
        tx.symbol.toLowerCase().includes(term) ||
        tx.type.toLowerCase().includes(term) ||
        tx.transactionHash?.toLowerCase().includes(term)
      )
    }

    // Type filter
    if (filters.type.length > 0) {
      filtered = filtered.filter(tx => filters.type.includes(tx.type))
    }

    // Symbol filter
    if (filters.symbol.length > 0) {
      filtered = filtered.filter(tx => filters.symbol.includes(tx.symbol))
    }

    // Date range filter
    if (filters.dateRange.start || filters.dateRange.end) {
      filtered = filtered.filter(tx => {
        const txDate = new Date(tx.timestamp)
        if (filters.dateRange.start && txDate < filters.dateRange.start) return false
        if (filters.dateRange.end && txDate > filters.dateRange.end) return false
        return true
      })
    }

    // Value range filter
    if (filters.valueRange.min !== undefined || filters.valueRange.max !== undefined) {
      filtered = filtered.filter(tx => {
        if (filters.valueRange.min !== undefined && tx.value < filters.valueRange.min) return false
        if (filters.valueRange.max !== undefined && tx.value > filters.valueRange.max) return false
        return true
      })
    }

    return filtered
  }, [transactions, searchTerm, filters])

  // Sort transactions
  const sortedTransactions = useMemo(() => {
    const sorted = [...filteredTransactions].sort((a, b) => {
      let aValue: number | string | Date
      let bValue: number | string | Date

      switch (sortConfig.field) {
        case 'timestamp':
          aValue = new Date(a.timestamp)
          bValue = new Date(b.timestamp)
          break
        case 'type':
          aValue = a.type
          bValue = b.type
          break
        case 'symbol':
          aValue = a.symbol
          bValue = b.symbol
          break
        case 'quantity':
          aValue = a.quantity
          bValue = b.quantity
          break
        case 'price':
          aValue = a.price
          bValue = b.price
          break
        case 'value':
          aValue = a.value
          bValue = b.value
          break
        case 'fees':
          aValue = a.fees + (a.gasUsed || 0)
          bValue = b.fees + (b.gasUsed || 0)
          break
        default:
          aValue = 0
          bValue = 0
      }

      if (aValue instanceof Date && bValue instanceof Date) {
        return sortConfig.direction === 'asc' 
          ? aValue.getTime() - bValue.getTime()
          : bValue.getTime() - aValue.getTime()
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
  }, [filteredTransactions, sortConfig])

  // Paginate transactions
  const paginatedTransactions = useMemo(() => {
    if (!showPagination) return sortedTransactions

    const startIndex = (currentPage - 1) * pageSize
    const endIndex = startIndex + pageSize
    return sortedTransactions.slice(startIndex, endIndex)
  }, [sortedTransactions, currentPage, pageSize, showPagination])

  // Calculate pagination info
  const totalPages = Math.ceil(sortedTransactions.length / pageSize)
  const startItem = (currentPage - 1) * pageSize + 1
  const endItem = Math.min(currentPage * pageSize, sortedTransactions.length)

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
    setCurrentPage(1)
  }, [])

  // Handle filter change
  const handleFilterChange = useCallback((newFilters: Partial<FilterConfig>) => {
    setFilters(prev => ({ ...prev, ...newFilters }))
    setCurrentPage(1)
  }, [])

  // Handle page change
  const handlePageChange = useCallback((page: number) => {
    setCurrentPage(page)
  }, [])

  // Clear filters
  const clearFilters = useCallback(() => {
    setFilters({
      type: [],
      symbol: [],
      dateRange: {},
      valueRange: {},
    })
    setSearchTerm('')
    setCurrentPage(1)
  }, [])

  // Render sort icon
  const renderSortIcon = (field: SortField) => {
    if (sortConfig.field !== field) {
      return <span className="text-gray-400">↕️</span>
    }
    return sortConfig.direction === 'asc' ? 
      <span className="text-blue-600">↑</span> : 
      <span className="text-blue-600">↓</span>
  }

  // Format transaction type badge
  const getTypeConfig = (type: TransactionType) => {
    return TRANSACTION_TYPE_OPTIONS.find(option => option.value === type) || 
           { value: type, label: type, color: 'bg-gray-100 text-gray-800' }
  }

  if (loading) {
    return (
      <div className="w-full bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="animate-pulse">
          <div className="h-6 bg-gray-200 rounded w-1/4 mb-4"></div>
          <div className="space-y-3">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="h-16 bg-gray-200 rounded"></div>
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
          <div className="text-red-500 text-lg font-medium mb-2">Error Loading Transactions</div>
          <div className="text-gray-600">{error}</div>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full bg-white rounded-lg shadow-sm border border-gray-200">
      {/* Header with search and filters */}
      <div className="p-6 border-b border-gray-200">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <h3 className="text-lg font-semibold text-gray-900">Transaction History</h3>
            
            <div className="flex items-center gap-4">
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search transactions..."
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
              
              {showFilters && (
                <button
                  onClick={() => setShowFilterPanel(!showFilterPanel)}
                  className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
                >
                  Filters
                </button>
              )}
              
              <div className="text-sm text-gray-500">
                {sortedTransactions.length} transactions
              </div>
            </div>
          </div>

          {/* Filter Panel */}
          {showFilters && showFilterPanel && (
            <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Transaction Type Filter */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Transaction Type
                  </label>
                  <div className="space-y-2">
                    {TRANSACTION_TYPE_OPTIONS.map((option) => (
                      <label key={option.value} className="flex items-center">
                        <input
                          type="checkbox"
                          checked={filters.type.includes(option.value)}
                          onChange={(e) => {
                            const newTypes = e.target.checked
                              ? [...filters.type, option.value]
                              : filters.type.filter(t => t !== option.value)
                            handleFilterChange({ type: newTypes })
                          }}
                          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="ml-2 text-sm text-gray-700">{option.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Symbol Filter */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Asset
                  </label>
                  <div className="max-h-32 overflow-y-auto space-y-2">
                    {uniqueSymbols.map((symbol) => (
                      <label key={symbol} className="flex items-center">
                        <input
                          type="checkbox"
                          checked={filters.symbol.includes(symbol)}
                          onChange={(e) => {
                            const newSymbols = e.target.checked
                              ? [...filters.symbol, symbol]
                              : filters.symbol.filter(s => s !== symbol)
                            handleFilterChange({ symbol: newSymbols })
                          }}
                          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="ml-2 text-sm text-gray-700">{symbol}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Date Range Filter */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Date Range
                  </label>
                  <div className="space-y-2">
                    <input
                      type="date"
                      value={filters.dateRange.start?.toISOString().split('T')[0] || ''}
                      onChange={(e) => {
                        const start = e.target.value ? new Date(e.target.value) : undefined
                        handleFilterChange({ 
                          dateRange: { ...filters.dateRange, start }
                        })
                      }}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                      placeholder="Start date"
                    />
                    <input
                      type="date"
                      value={filters.dateRange.end?.toISOString().split('T')[0] || ''}
                      onChange={(e) => {
                        const end = e.target.value ? new Date(e.target.value) : undefined
                        handleFilterChange({ 
                          dateRange: { ...filters.dateRange, end }
                        })
                      }}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                      placeholder="End date"
                    />
                  </div>
                </div>

                {/* Value Range Filter */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Value Range
                  </label>
                  <div className="space-y-2">
                    <input
                      type="number"
                      value={filters.valueRange.min || ''}
                      onChange={(e) => {
                        const min = e.target.value ? Number(e.target.value) : undefined
                        handleFilterChange({ 
                          valueRange: { ...filters.valueRange, min }
                        })
                      }}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                      placeholder="Min value"
                    />
                    <input
                      type="number"
                      value={filters.valueRange.max || ''}
                      onChange={(e) => {
                        const max = e.target.value ? Number(e.target.value) : undefined
                        handleFilterChange({ 
                          valueRange: { ...filters.valueRange, max }
                        })
                      }}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                      placeholder="Max value"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  onClick={clearFilters}
                  className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
                >
                  Clear Filters
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50">
            <tr>
              <th 
                className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('timestamp')}
              >
                <div className="flex items-center gap-1">
                  Date {renderSortIcon('timestamp')}
                </div>
              </th>
              <th 
                className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('type')}
              >
                <div className="flex items-center gap-1">
                  Type {renderSortIcon('type')}
                </div>
              </th>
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
                onClick={() => handleSort('price')}
              >
                <div className="flex items-center justify-end gap-1">
                  Price {renderSortIcon('price')}
                </div>
              </th>
              <th 
                className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('value')}
              >
                <div className="flex items-center justify-end gap-1">
                  Value {renderSortIcon('value')}
                </div>
              </th>
              <th 
                className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                onClick={() => handleSort('fees')}
              >
                <div className="flex items-center justify-end gap-1">
                  Fees {renderSortIcon('fees')}
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {paginatedTransactions.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-12 text-center text-gray-500">
                  {searchTerm || Object.values(filters).some(f => Array.isArray(f) ? f.length > 0 : Object.keys(f).length > 0) 
                    ? 'No transactions found matching your criteria' 
                    : 'No transactions to display'}
                </td>
              </tr>
            ) : (
              paginatedTransactions.map((transaction) => {
                const typeConfig = getTypeConfig(transaction.type)
                const totalFees = transaction.fees + (transaction.gasUsed || 0)

                return (
                  <tr 
                    key={transaction._id}
                    className={`hover:bg-gray-50 ${onTransactionClick ? 'cursor-pointer' : ''}`}
                    onClick={() => onTransactionClick?.(transaction)}
                  >
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                      <div>
                        {new Date(transaction.timestamp).toLocaleDateString()}
                      </div>
                      <div className="text-xs text-gray-500">
                        {new Date(transaction.timestamp).toLocaleTimeString()}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${typeConfig.color}`}>
                        {typeConfig.label}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                      {transaction.symbol}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm text-gray-900">
                      {transaction.quantity.toLocaleString(undefined, { 
                        minimumFractionDigits: 0, 
                        maximumFractionDigits: 8 
                      })}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm text-gray-900">
                      {formatCurrency(transaction.price)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium text-gray-900">
                      {formatCurrency(transaction.value)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm text-gray-900">
                      {formatCurrency(totalFees)}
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
              Showing {startItem} to {endItem} of {sortedTransactions.length} results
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

export default TransactionHistoryTable