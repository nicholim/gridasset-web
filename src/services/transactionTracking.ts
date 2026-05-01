/**
 * Transaction and Fee Tracking Service
 *
 * Provides comprehensive tracking for all transactions and associated fees.
 * Implements cash flow analysis and net cash flow calculations.
 *
 * Requirements: 4.8, 4.9, 5.5, 5.6, 5.7, 7.6
 */

import { Transaction as TransactionType } from '../types'

export interface TransactionSummary {
  totalTransactions: number
  totalVolume: number
  totalFees: number
  transactionsByType: Record<string, number>
  volumeByType: Record<string, number>
  feesByType: Record<string, number>
}

export interface CashFlowAnalysis {
  netCashFlow: number
  totalInflows: number
  totalOutflows: number
  cashFlowByPeriod: Array<{
    period: string
    inflows: number
    outflows: number
    netFlow: number
  }>
  cashFlowTrend: 'positive' | 'negative' | 'neutral'
}

export interface FeeAnalysis {
  totalTransactionFees: number
  totalGasFees: number
  totalManagementFees: number
  totalPerformanceFees: number
  totalAllFees: number
  feesByCategory: Record<string, number>
  averageFeePerTransaction: number
  feeAsPercentageOfVolume: number
}

export interface TransactionMetrics {
  averageTransactionSize: number
  largestTransaction: number
  smallestTransaction: number
  transactionFrequency: number
  mostActiveAsset: string
  transactionsByTimeOfDay: Record<string, number>
}

// In-memory store
const transactionsStore: Map<string, TransactionType[]> = new Map()
let txCounter = 0

export class TransactionTrackingService {
  async getTransactionSummary(
    fundId: string,
    startDate?: Date,
    endDate?: Date
  ): Promise<TransactionSummary> {
    const transactions = this._getFiltered(fundId, { startDate, endDate })

    const summary: TransactionSummary = {
      totalTransactions: transactions.length,
      totalVolume: 0,
      totalFees: 0,
      transactionsByType: {},
      volumeByType: {},
      feesByType: {},
    }

    transactions.forEach(tx => {
      summary.totalVolume += tx.value
      summary.totalFees += tx.fees + ((tx as any).gasUsed || 0)
      const type = tx.type
      summary.transactionsByType[type] = (summary.transactionsByType[type] || 0) + 1
      summary.volumeByType[type] = (summary.volumeByType[type] || 0) + tx.value
      summary.feesByType[type] = (summary.feesByType[type] || 0) + tx.fees + ((tx as any).gasUsed || 0)
    })

    return summary
  }

  async analyzeCashFlows(
    fundId: string,
    periodType: 'daily' | 'weekly' | 'monthly' | 'quarterly' = 'monthly',
    startDate?: Date,
    endDate?: Date
  ): Promise<CashFlowAnalysis> {
    const cashFlowTransactions = this._getFiltered(fundId, {
      types: ['deposit', 'redemption'],
      startDate,
      endDate,
    }).sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())

    let totalInflows = 0
    let totalOutflows = 0
    const cashFlowByPeriod: CashFlowAnalysis['cashFlowByPeriod'] = []

    const periodGroups = this.groupTransactionsByPeriod(cashFlowTransactions, periodType)

    Object.entries(periodGroups).forEach(([period, txs]) => {
      let periodInflows = 0
      let periodOutflows = 0

      txs.forEach(tx => {
        if (tx.type === 'deposit') {
          periodInflows += tx.value
          totalInflows += tx.value
        } else if (tx.type === 'redemption') {
          periodOutflows += tx.value
          totalOutflows += tx.value
        }
      })

      cashFlowByPeriod.push({ period, inflows: periodInflows, outflows: periodOutflows, netFlow: periodInflows - periodOutflows })
    })

    const netCashFlow = totalInflows - totalOutflows
    const cashFlowTrend = netCashFlow > 0 ? 'positive' : netCashFlow < 0 ? 'negative' : 'neutral'

    return { netCashFlow, totalInflows, totalOutflows, cashFlowByPeriod, cashFlowTrend }
  }

  async analyzeFees(fundId: string, startDate?: Date, endDate?: Date): Promise<FeeAnalysis> {
    const transactions = this._getFiltered(fundId, { startDate, endDate })

    let totalTransactionFees = 0
    let totalGasFees = 0
    let totalVolume = 0
    const feesByCategory: Record<string, number> = { transaction: 0, gas: 0, management: 0, performance: 0 }

    transactions.forEach(tx => {
      totalTransactionFees += tx.fees
      totalGasFees += (tx as any).gasUsed || 0
      totalVolume += tx.value
      feesByCategory.transaction += tx.fees
      feesByCategory.gas += (tx as any).gasUsed || 0
    })

    const totalManagementFees = 0
    const totalPerformanceFees = 0
    const totalAllFees = totalTransactionFees + totalGasFees + totalManagementFees + totalPerformanceFees
    const averageFeePerTransaction = transactions.length > 0 ? totalAllFees / transactions.length : 0
    const feeAsPercentageOfVolume = totalVolume > 0 ? (totalAllFees / totalVolume) * 100 : 0

    return {
      totalTransactionFees,
      totalGasFees,
      totalManagementFees,
      totalPerformanceFees,
      totalAllFees,
      feesByCategory,
      averageFeePerTransaction,
      feeAsPercentageOfVolume,
    }
  }

  async getTransactionMetrics(fundId: string, startDate?: Date, endDate?: Date): Promise<TransactionMetrics> {
    const transactions = this._getFiltered(fundId, { startDate, endDate })

    if (transactions.length === 0) {
      return { averageTransactionSize: 0, largestTransaction: 0, smallestTransaction: 0, transactionFrequency: 0, mostActiveAsset: '', transactionsByTimeOfDay: {} }
    }

    const values = transactions.map(tx => tx.value)
    const averageTransactionSize = values.reduce((s, v) => s + v, 0) / transactions.length
    const largestTransaction = Math.max(...values)
    const smallestTransaction = Math.min(...values)

    const dateRange = startDate && endDate
      ? (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)
      : 30
    const transactionFrequency = transactions.length / dateRange

    const assetCounts: Record<string, number> = {}
    const timeOfDayCounts: Record<string, number> = {}

    transactions.forEach(tx => {
      assetCounts[(tx as any).symbol] = (assetCounts[(tx as any).symbol] || 0) + 1
      const hour = tx.timestamp.getHours()
      const slot = `${hour}:00-${hour + 1}:00`
      timeOfDayCounts[slot] = (timeOfDayCounts[slot] || 0) + 1
    })

    const mostActiveAsset = Object.entries(assetCounts).sort(([, a], [, b]) => b - a)[0]?.[0] || ''

    return { averageTransactionSize, largestTransaction, smallestTransaction, transactionFrequency, mostActiveAsset, transactionsByTimeOfDay: timeOfDayCounts }
  }

  async recordTransaction(transactionData: {
    fundId: string
    type: 'buy' | 'sell' | 'swap' | 'deposit' | 'redemption'
    symbol: string
    quantity: number
    price: number
    value: number
    fees: number
    gasUsed?: number
    blockNumber?: number
    transactionHash?: string
    timestamp?: Date
    blockchainData?: { network: string; confirmations: number; gasPrice: number }
  }): Promise<TransactionType> {
    const tx = {
      ...transactionData,
      _id: `tx-${++txCounter}`,
      timestamp: transactionData.timestamp || new Date(),
    } as any

    const fundTxs = transactionsStore.get(transactionData.fundId) || []
    fundTxs.push(tx)
    transactionsStore.set(transactionData.fundId, fundTxs)

    return tx
  }

  async getCashFlowTrends(
    fundId: string,
    periodType: 'daily' | 'weekly' | 'monthly' = 'monthly',
    periods: number = 12
  ): Promise<Array<{ period: string; netCashFlow: number; cumulativeCashFlow: number; inflowsCount: number; outflowsCount: number }>> {
    const endDate = new Date()
    const startDate = new Date()

    switch (periodType) {
      case 'daily': startDate.setDate(endDate.getDate() - periods); break
      case 'weekly': startDate.setDate(endDate.getDate() - periods * 7); break
      case 'monthly': startDate.setMonth(endDate.getMonth() - periods); break
    }

    const cashFlowAnalysis = await this.analyzeCashFlows(fundId, periodType, startDate, endDate)

    let cumulativeCashFlow = 0
    return cashFlowAnalysis.cashFlowByPeriod.map(period => {
      cumulativeCashFlow += period.netFlow
      return {
        period: period.period,
        netCashFlow: period.netFlow,
        cumulativeCashFlow,
        inflowsCount: period.inflows > 0 ? 1 : 0,
        outflowsCount: period.outflows > 0 ? 1 : 0,
      }
    })
  }

  groupTransactionsByPeriod(
    transactions: TransactionType[],
    periodType: 'daily' | 'weekly' | 'monthly' | 'quarterly'
  ): Record<string, TransactionType[]> {
    const groups: Record<string, TransactionType[]> = {}

    transactions.forEach(tx => {
      const date = tx.timestamp
      let periodKey: string

      switch (periodType) {
        case 'daily':
          periodKey = date.toISOString().split('T')[0]
          break
        case 'weekly': {
          const weekStart = new Date(date)
          weekStart.setDate(date.getDate() - date.getDay())
          periodKey = `Week of ${weekStart.toISOString().split('T')[0]}`
          break
        }
        case 'monthly':
          periodKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
          break
        case 'quarterly': {
          const quarter = Math.floor(date.getMonth() / 3) + 1
          periodKey = `${date.getFullYear()}-Q${quarter}`
          break
        }
        default:
          periodKey = date.toISOString().split('T')[0]
      }

      if (!groups[periodKey]) groups[periodKey] = []
      groups[periodKey].push(tx)
    })

    return groups
  }

  async getTransactionHistory(
    fundId: string,
    filters: {
      type?: string[]
      symbol?: string[]
      minValue?: number
      maxValue?: number
      startDate?: Date
      endDate?: Date
      limit?: number
      offset?: number
      sortBy?: 'timestamp' | 'value' | 'fees'
      sortOrder?: 'asc' | 'desc'
    } = {}
  ): Promise<{ transactions: TransactionType[]; totalCount: number; hasMore: boolean }> {
    let transactions = this._getFiltered(fundId, {
      types: filters.type,
      startDate: filters.startDate,
      endDate: filters.endDate,
    })

    if (filters.symbol && filters.symbol.length > 0) {
      transactions = transactions.filter(tx => filters.symbol!.includes((tx as any).symbol))
    }

    if (filters.minValue !== undefined) {
      transactions = transactions.filter(tx => tx.value >= filters.minValue!)
    }

    if (filters.maxValue !== undefined) {
      transactions = transactions.filter(tx => tx.value <= filters.maxValue!)
    }

    const sortBy = filters.sortBy || 'timestamp'
    const sortOrder = filters.sortOrder === 'asc' ? 1 : -1
    transactions = transactions.sort((a, b) => {
      const aVal = sortBy === 'timestamp' ? a.timestamp.getTime() : (a as any)[sortBy]
      const bVal = sortBy === 'timestamp' ? b.timestamp.getTime() : (b as any)[sortBy]
      return (aVal - bVal) * sortOrder
    })

    const totalCount = transactions.length
    const offset = filters.offset || 0
    const paginated = filters.limit ? transactions.slice(offset, offset + filters.limit) : transactions.slice(offset)

    return { transactions: paginated, totalCount, hasMore: offset + paginated.length < totalCount }
  }

  private _getFiltered(
    fundId: string,
    opts: { types?: string[]; startDate?: Date; endDate?: Date } = {}
  ): TransactionType[] {
    let txs = transactionsStore.get(fundId) || []

    if (opts.types && opts.types.length > 0) {
      txs = txs.filter(tx => opts.types!.includes(tx.type))
    }

    if (opts.startDate) txs = txs.filter(tx => tx.timestamp >= opts.startDate!)
    if (opts.endDate) txs = txs.filter(tx => tx.timestamp <= opts.endDate!)

    return txs
  }

  // Test helper
  _setTransactions(fundId: string, transactions: TransactionType[]) {
    transactionsStore.set(fundId, transactions)
  }
}

export const transactionTrackingService = new TransactionTrackingService()
