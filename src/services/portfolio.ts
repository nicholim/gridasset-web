import {
  Position,
  Transaction,
  TimeRange,
  AllocationData,
  AssetClassAllocation,
  NAVData,
  AggregatedPerformance,
} from '@/types'

/**
 * Portfolio Service for Fund Management Dashboard
 *
 * Provides portfolio management functionality.
 * Data is sourced from blockchain services (no MongoDB).
 *
 * Requirements: 2.1, 2.3, 5.1, 5.2
 */

// In-memory stores — populate via blockchain services in production
const positionsStore: Map<string, Position[]> = new Map()
const transactionsStore: Map<string, Transaction[]> = new Map()
const fundsStore: Map<string, { currentNAV: number; investorCount: number; totalAUM: number }> =
  new Map()

export class PortfolioService {
  static async getCurrentPositions(fundId: string): Promise<Position[]> {
    try {
      const positions = positionsStore.get(fundId) || []
      return [...positions].sort((a, b) => b.allocationPercentage - a.allocationPercentage)
    } catch (error) {
      console.error('Error fetching current positions:', error)
      throw new Error('Failed to retrieve current positions')
    }
  }

  static async getTransactionHistory(fundId: string, timeRange: TimeRange): Promise<Transaction[]> {
    try {
      const dateFilter = this.getStartDateForTimeRange(timeRange)
      const transactions = transactionsStore.get(fundId) || []

      const filtered =
        timeRange === 'INCEPTION'
          ? transactions
          : transactions.filter(tx => tx.timestamp >= dateFilter!)

      return [...filtered].sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
    } catch (error) {
      console.error('Error fetching transaction history:', error)
      throw new Error('Failed to retrieve transaction history')
    }
  }

  static async calculateNAV(fundId: string): Promise<NAVData> {
    try {
      const fund = fundsStore.get(fundId)
      if (!fund) throw new Error('Fund not found')

      const positions = await this.getCurrentPositions(fundId)
      const totalValue = positions.reduce((sum, p) => sum + p.currentValue, 0)

      const previousNAV = fund.currentNAV
      const currentNAV = totalValue > 0 ? totalValue / Math.max(fund.investorCount, 1) : fund.currentNAV

      const change = currentNAV - previousNAV
      const changePercent = previousNAV > 0 ? (change / previousNAV) * 100 : 0

      fundsStore.set(fundId, { ...fund, currentNAV, totalAUM: totalValue })

      return { current: currentNAV, previous: previousNAV, change, changePercent, timestamp: new Date() }
    } catch (error) {
      console.error('Error calculating NAV:', error)
      throw new Error('Failed to calculate NAV')
    }
  }

  static async getAssetAllocation(fundId: string): Promise<AllocationData[]> {
    try {
      const positions = await this.getCurrentPositions(fundId)
      const allocationMap = new Map<string, AllocationData>()

      for (const position of positions) {
        const assetClass = position.metadata?.assetClass || 'unknown'
        if (!allocationMap.has(assetClass)) {
          allocationMap.set(assetClass, { assetClass, percentage: 0, value: 0, positions: [] })
        }
        const allocation = allocationMap.get(assetClass)!
        allocation.value += position.currentValue
        allocation.positions.push(position)
      }

      const totalValue = positions.reduce((sum, p) => sum + p.currentValue, 0)

      return Array.from(allocationMap.values())
        .map(a => ({ ...a, percentage: totalValue > 0 ? (a.value / totalValue) * 100 : 0 }))
        .sort((a, b) => b.percentage - a.percentage)
    } catch (error) {
      console.error('Error calculating asset allocation:', error)
      throw new Error('Failed to calculate asset allocation')
    }
  }

  static async getInvestorCount(fundId: string): Promise<number> {
    try {
      const fund = fundsStore.get(fundId)
      if (!fund) throw new Error('Fund not found')
      return fund.investorCount
    } catch (error) {
      console.error('Error fetching investor count:', error)
      throw new Error('Failed to retrieve investor count')
    }
  }

  static async getPositionsByAssetClass(fundId: string): Promise<AssetClassAllocation[]> {
    try {
      const positions = positionsStore.get(fundId) || []
      const classMap = new Map<string, { value: number; count: number }>()

      for (const p of positions) {
        const assetClass = p.metadata?.assetClass || 'unknown'
        const existing = classMap.get(assetClass) || { value: 0, count: 0 }
        existing.value += p.currentValue
        existing.count += 1
        classMap.set(assetClass, existing)
      }

      const totalValue = positions.reduce((sum, p) => sum + p.currentValue, 0)

      return Array.from(classMap.entries())
        .map(([assetClass, data]) => ({
          assetClass,
          percentage: totalValue > 0 ? (data.value / totalValue) * 100 : 0,
          value: data.value,
          count: data.count,
        }))
        .sort((a, b) => b.percentage - a.percentage)
    } catch (error) {
      console.error('Error fetching positions by asset class:', error)
      throw new Error('Failed to retrieve positions by asset class')
    }
  }

  static async getPerformanceAggregation(
    fundId: string,
    timeRange: TimeRange
  ): Promise<AggregatedPerformance> {
    try {
      const transactions = await this.getTransactionHistory(fundId, timeRange)

      if (transactions.length === 0) {
        return {
          totalReturn: 0,
          annualizedReturn: 0,
          volatility: 0,
          sharpeRatio: 0,
          maxDrawdown: 0,
          winRate: 0,
          bestMonth: 0,
          worstMonth: 0,
        }
      }

      const returns = this.calculateReturnsFromTransactions(transactions)
      const totalReturn = returns.reduce((sum, r) => sum + r, 0)
      const avgReturn = returns.length > 0 ? totalReturn / returns.length : 0

      const variance =
        returns.reduce((sum, r) => sum + Math.pow(r - avgReturn, 2), 0) /
        Math.max(returns.length - 1, 1)
      const volatility = Math.sqrt(variance)

      const daysInPeriod = this.getDaysInTimeRange(timeRange)
      const annualizedReturn = daysInPeriod > 0 ? (totalReturn * 365) / daysInPeriod : 0

      const riskFreeRate = 0.02
      const sharpeRatio = volatility > 0 ? (annualizedReturn - riskFreeRate) / volatility : 0
      const maxDrawdown = this.calculateMaxDrawdown(returns)
      const positiveReturns = returns.filter(r => r > 0).length
      const winRate = returns.length > 0 ? (positiveReturns / returns.length) * 100 : 0
      const bestMonth = returns.length > 0 ? Math.max(...returns) : 0
      const worstMonth = returns.length > 0 ? Math.min(...returns) : 0

      return { totalReturn, annualizedReturn, volatility, sharpeRatio, maxDrawdown, winRate, bestMonth, worstMonth }
    } catch (error) {
      console.error('Error calculating performance aggregation:', error)
      throw new Error('Failed to calculate performance aggregation')
    }
  }

  private static getStartDateForTimeRange(timeRange: TimeRange): Date | null {
    const now = new Date()
    switch (timeRange) {
      case '1D': return new Date(now.getTime() - 24 * 60 * 60 * 1000)
      case '1W': return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
      case '1M': return new Date(now.getFullYear(), now.getMonth() - 1, now.getDate())
      case '3M': return new Date(now.getFullYear(), now.getMonth() - 3, now.getDate())
      case '6M': return new Date(now.getFullYear(), now.getMonth() - 6, now.getDate())
      case '1Y': return new Date(now.getFullYear() - 1, now.getMonth(), now.getDate())
      case 'YTD': return new Date(now.getFullYear(), 0, 1)
      case 'INCEPTION': return null
      default: return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
    }
  }

  private static getDaysInTimeRange(timeRange: TimeRange): number {
    switch (timeRange) {
      case '1D': return 1
      case '1W': return 7
      case '1M': return 30
      case '3M': return 90
      case '6M': return 180
      case '1Y': return 365
      case 'YTD': {
        const now = new Date()
        return Math.floor((now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()) / (24 * 60 * 60 * 1000))
      }
      case 'INCEPTION': return 365
      default: return 30
    }
  }

  private static calculateReturnsFromTransactions(transactions: any[]): number[] {
    // Sort ascending by timestamp so returns are computed chronologically
    const sorted = [...transactions].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
    const returns: number[] = []
    let previousValue = 0
    for (const tx of sorted) {
      if (previousValue > 0) {
        returns.push((tx.value - previousValue) / previousValue)
      }
      previousValue = tx.value
    }
    return returns
  }

  private static calculateMaxDrawdown(returns: number[]): number {
    if (returns.length === 0) return 0
    let peak = 0, maxDrawdown = 0, cumulative = 0
    for (const r of returns) {
      cumulative += r
      peak = Math.max(peak, cumulative)
      maxDrawdown = Math.max(maxDrawdown, (peak - cumulative) / Math.max(peak, 1))
    }
    return maxDrawdown * 100
  }

  // Helpers for tests / seeding
  static _setPositions(fundId: string, positions: Position[]) {
    positionsStore.set(fundId, positions)
  }

  static _setTransactions(fundId: string, transactions: Transaction[]) {
    transactionsStore.set(fundId, transactions)
  }

  static _setFund(fundId: string, fund: { currentNAV: number; investorCount: number; totalAUM: number }) {
    fundsStore.set(fundId, fund)
  }
}

export default PortfolioService
