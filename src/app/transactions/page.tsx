'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/auth/AuthProvider'
import { PageTransition } from '@/components/common'
import type { TradeEvent, InvestorTransactionEvent } from '@/services/productChain'

// ─── Types ──────────────────────────────────────────────────────────────────

interface FundOption {
  name: string
  comptrollerAddress: string
  fundManagerAddress: string
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function TransactionsPage() {
  const router = useRouter()
  const { user, isAuthenticated, isLoading, walletAddress } = useAuth()

  // Fund list for the picker
  const [funds, setFunds] = useState<FundOption[]>([])
  const [fundsLoading, setFundsLoading] = useState(true)
  const [selectedFund, setSelectedFund] = useState<string>('') // comptroller address or 'all'

  // Fund manager: trade history
  const [trades, setTrades] = useState<(TradeEvent & { productName: string })[]>([])
  // Investor: deposit/withdrawal history
  const [investorTxs, setInvestorTxs] = useState<(InvestorTransactionEvent & { productName: string })[]>([])

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<string>('all')

  const isFundManager = user?.role === 'fund_manager' || user?.role === 'admin'

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/')
    }
  }, [isLoading, isAuthenticated, router])

  // Fetch fund list on mount (lightweight — uses cached registry data)
  useEffect(() => {
    if (!isAuthenticated || !walletAddress || !user) return

    const fetchFunds = async () => {
      setFundsLoading(true)
      try {
        const res = await fetch('/api/products')
        if (!res.ok) throw new Error('Failed to fetch products')
        const data = await res.json()
        const mapped: FundOption[] = (data.products ?? []).map((p: any) => ({
          name: p.name,
          comptrollerAddress: p.comptrollerAddress,
          fundManagerAddress: String(p.fundManagerAddress ?? ''),
        }))

        // Trade history API only returns comptroller swaps for funds where
        // fundManagerAddress === manager wallet. The products API lists every
        // active fund — restrict the picker so FMs do not pick others' funds
        // and see an empty table (investor flow already scopes by investor wallet).
        const w = walletAddress.toLowerCase()
        const fundList =
          isFundManager
            ? mapped.filter((f) => f.fundManagerAddress.toLowerCase() === w)
            : mapped

        setFunds(fundList)
        setSelectedFund((prev) => {
          if (fundList.length === 0) return ''
          if (fundList.length === 1) return fundList[0].comptrollerAddress
          const stillValid =
            prev === 'all' || (prev !== '' && fundList.some((f) => f.comptrollerAddress === prev))
          return stillValid ? prev : ''
        })
      } catch (err: any) {
        setError('Failed to load fund list')
      } finally {
        setFundsLoading(false)
      }
    }

    void fetchFunds()
  }, [isAuthenticated, walletAddress, user, isFundManager])

  // Fetch transactions when a fund is selected
  const fetchTransactions = useCallback(async (comptroller?: string) => {
    if (!walletAddress) return
    setLoading(true)
    setError(null)

    const fundParam = comptroller && comptroller !== 'all'
      ? `&comptroller=${comptroller}`
      : ''

    try {
      if (isFundManager) {
        const res = await fetch(`/api/funds/transactions?manager=${walletAddress}${fundParam}`)
        if (!res.ok) throw new Error('Failed to fetch trade history')
        const data = await res.json()
        if (data.warning) console.warn('[transactions]', data.warning)
        setTrades((data.trades as (TradeEvent & { productName: string })[])
          .sort((a, b) => b.timestamp - a.timestamp))
      } else {
        const res = await fetch(`/api/funds/transactions?investor=${walletAddress}${fundParam}`)
        if (!res.ok) throw new Error('Failed to fetch transactions')
        const data = await res.json()
        if (data.warning) console.warn('[transactions]', data.warning)
        setInvestorTxs((data.transactions as (InvestorTransactionEvent & { productName: string })[])
          .sort((a, b) => b.timestamp - a.timestamp))
      }
    } catch (err: any) {
      setError(err.message ?? 'Failed to load transaction history')
    } finally {
      setLoading(false)
    }
  }, [walletAddress, isFundManager])

  // Trigger fetch when fund selection changes
  useEffect(() => {
    if (selectedFund) {
      fetchTransactions(selectedFund)
    }
  }, [selectedFund, fetchTransactions])

  // Filtered investor transactions
  const filteredInvestorTxs = filter === 'all'
    ? investorTxs
    : investorTxs.filter((tx) => tx.type === filter)

  const formatDate = (unixTimestamp: number) => {
    const date = new Date(unixTimestamp * 1000)
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const formatAddress = (address: string) => {
    return `${address.slice(0, 6)}...${address.slice(-4)}`
  }

  const formatAmount = (amount: string) => {
    const num = parseFloat(amount)
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`
    if (num >= 1_000) return `${(num / 1_000).toFixed(2)}K`
    if (num >= 1) return num.toFixed(4)
    return num.toPrecision(4)
  }

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'deposit': return 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
      case 'withdrawal': return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'
      default: return 'bg-gray-100 text-gray-800'
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-700/50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">Loading...</p>
        </div>
      </div>
    )
  }

  if (!isAuthenticated || !user) {
    return null
  }

  return (
    <PageTransition>
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      {/* Header */}
      <header className="bg-white dark:bg-gray-800 shadow-sm border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-7xl mx-auto py-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <button
                onClick={() => router.push('/dashboard')}
                className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:text-white"
              >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                </svg>
              </button>
              <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
                  {isFundManager ? 'Trade History' : 'My Transactions'}
                </h1>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                  {isFundManager
                    ? 'On-chain trades executed by your products'
                    : 'Your fund deposits and withdrawals'
                  }
                </p>
              </div>
            </div>
            <button
              onClick={() => fetchTransactions(selectedFund)}
              disabled={loading || !selectedFund}
              className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md hover:bg-gray-50 dark:hover:bg-gray-600 disabled:opacity-50"
            >
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">
        <div className="px-4 py-6 sm:px-0">

          {/* Error state */}
          {error && (
            <div className="mb-6 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
              <p className="text-red-700 dark:text-red-400 text-sm">{error}</p>
            </div>
          )}

          {/* Fund Picker */}
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4 mb-6">
            <div className="flex flex-wrap items-center gap-4">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Select Fund
              </label>
              {fundsLoading ? (
                <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                  Loading funds...
                </div>
              ) : (
                <select
                  value={selectedFund}
                  onChange={(e) => setSelectedFund(e.target.value)}
                  className="flex-1 max-w-md px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="">-- Select a fund --</option>
                  {funds.length > 1 && (
                    <option value="all">All Funds</option>
                  )}
                  {funds.map((fund) => (
                    <option key={fund.comptrollerAddress} value={fund.comptrollerAddress}>
                      {fund.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {!fundsLoading && isFundManager && funds.length === 0 && (
              <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">
                No active funds in the registry show you as fund manager for this wallet. Trade
                history only loads for funds you manage; create or register a product for this
                address.
              </p>
            )}
          </div>

          {/* Prompt to select a fund */}
          {!selectedFund && !fundsLoading && (
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 px-5 py-12 text-center">
              <p className="text-gray-500 dark:text-gray-400">Select a fund above to view transactions</p>
            </div>
          )}

          {/* ── Investor View: Deposits & Withdrawals ── */}
          {!isFundManager && selectedFund && (
            <>
              {/* Type Filters */}
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4 mb-6">
                <div className="flex flex-wrap gap-2">
                  {(['all', 'deposit', 'withdrawal'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => setFilter(f)}
                      className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                        filter === f
                          ? 'bg-blue-600 text-white'
                          : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                      }`}
                    >
                      {f === 'all' ? 'All' : f === 'deposit' ? 'Deposits' : 'Withdrawals'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white">My Fund Transactions</h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                    {loading
                      ? 'Fetching on-chain events...'
                      : `${filteredInvestorTxs.length} transaction${filteredInvestorTxs.length !== 1 ? 's' : ''}`
                    }
                  </p>
                </div>

                {loading ? (
                  <div className="px-5 py-12 text-center">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
                    <p className="mt-3 text-gray-500 dark:text-gray-400 text-sm">Querying blockchain events...</p>
                  </div>
                ) : filteredInvestorTxs.length === 0 ? (
                  <div className="px-5 py-12 text-center">
                    <p className="text-gray-500 dark:text-gray-400">No transactions found</p>
                    <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
                      Your fund deposits and withdrawals will appear here
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                      <thead className="bg-gray-50 dark:bg-gray-700/50">
                        <tr>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Date</th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Type</th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Fund</th>
                          <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Amount</th>
                          <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Shares</th>
                          <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Fee</th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Tx Hash</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                        {filteredInvestorTxs.map((tx, idx) => (
                          <tr key={`${tx.transactionHash}-${idx}`} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                              {formatDate(tx.timestamp)}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap">
                              <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${getTypeColor(tx.type)}`}>
                                {tx.type === 'deposit' ? 'Deposit' : 'Withdrawal'}
                              </span>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 dark:text-white">
                              {tx.productName}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-right font-mono">
                              <span className={tx.type === 'deposit' ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                                {tx.type === 'deposit' ? '+' : '-'}{formatAmount(tx.amount)} {tx.assetSymbol}
                              </span>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white text-right font-mono">
                              {formatAmount(tx.shares)}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400 text-right font-mono">
                              {parseFloat(tx.fee) > 0 ? `${formatAmount(tx.fee)} ${tx.assetSymbol}` : '—'}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm">
                              <span
                                className="text-blue-600 dark:text-blue-400 font-mono cursor-default"
                                title={tx.transactionHash}
                              >
                                {formatAddress(tx.transactionHash)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ── Fund Manager View: Trade History ── */}
          {isFundManager && selectedFund && (
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Fund Trades</h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                  {loading
                    ? 'Fetching on-chain events...'
                    : `${trades.length} trade${trades.length !== 1 ? 's' : ''}`
                  }
                </p>
              </div>

              {loading ? (
                <div className="px-5 py-12 text-center">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
                  <p className="mt-3 text-gray-500 dark:text-gray-400 text-sm">Querying blockchain events...</p>
                </div>
              ) : trades.length === 0 ? (
                <div className="px-5 py-12 text-center">
                  <p className="text-gray-500 dark:text-gray-400">No trades found</p>
                  <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
                    Trades executed via the Comptroller will appear here
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                    <thead className="bg-gray-50 dark:bg-gray-700/50">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Date</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Product</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Swap</th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Amount In</th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Amount Out</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Adapter</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Tx Hash</th>
                      </tr>
                    </thead>
                    <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                      {trades.map((trade, idx) => (
                        <tr key={`${trade.transactionHash}-${idx}`} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                            {formatDate(trade.timestamp)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 dark:text-white">
                            {trade.productName}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300">
                              {trade.tokenInSymbol} &rarr; {trade.tokenOutSymbol}
                            </span>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-red-600 dark:text-red-400 text-right font-mono">
                            -{formatAmount(trade.amountIn)} {trade.tokenInSymbol}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-green-600 dark:text-green-400 text-right font-mono">
                            +{formatAmount(trade.amountOut)} {trade.tokenOutSymbol}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 dark:text-gray-400 font-mono">
                            {formatAddress(trade.adapter)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm">
                            <span
                              className="text-blue-600 dark:text-blue-400 font-mono cursor-default"
                              title={trade.transactionHash}
                            >
                              {formatAddress(trade.transactionHash)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

        </div>
      </main>
    </div>
    </PageTransition>
  )
}
