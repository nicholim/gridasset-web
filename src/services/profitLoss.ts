import { Position, Transaction, TimeRange } from '@/types'
import PortfolioService from '@/services/portfolio'

/**
 * Profit and Loss Calculation Service
 * 
 * Calculates realized vs unrealized P&L
 * Provides P&L breakdown by time period and position
 * 
 * Requirements: 4.5, 4.6, 4.7, 5.4
 */

export interface PnLBreakdown {
  realizedPnL: number
  unrealizedPnL: number
  totalPnL: number
  realizedGains: number
  realizedLosses: number
  unrealizedGains: number
  unrealizedLosses: number
}

export interface PositionPnL extends PnLBreakdown {
  symbol: string
  assetClass: string
  quantity: number
  costBasis: number
  currentPrice: number
  currentValue: number
}

export interface TimePeriodPnL extends PnLBreakdown {
  period: string
  startDate: Date
  endDate: Date
  transactions: Transaction[]
}

export interface PnLSummary {
  overall: PnLBreakdown
  byPosition: PositionPnL[]
  byTimePeriod: TimePeriodPnL[]
  byAssetClass: {
    assetClass: string
    pnl: PnLBreakdown
  }[]
}

export class ProfitLossService {
  
  /**
   * Calculate comprehensive P&L breakdown for a fund
   * @param fundId - The fund identifier
   * @param timeRange - Time range for P&L calculation
   * @returns Complete P&L summary
   */
  static async calculatePnLSummary(fundId: string, timeRange: TimeRange): Promise<PnLSummary> {
    try {
      // Get current positions and transactions
      const positions = await PortfolioService.getCurrentPositions(fundId)
      const transactions = await PortfolioService.getTransactionHistory(fundId, timeRange)

      // Calculate P&L by position
      const byPosition = await Promise.all(
        positions.map(position => this.calculatePositionPnL(position, transactions))
      )

      // Calculate P&L by time period
      const byTimePeriod = this.calculateTimePeriodPnL(transactions, timeRange)

      // Calculate P&L by asset class
      const byAssetClass = this.calculateAssetClassPnL(byPosition)

      // Calculate overall P&L
      const overall = this.calculateOverallPnL(byPosition)

      return {
        overall,
        byPosition: byPosition.sort((a, b) => b.totalPnL - a.totalPnL),
        byTimePeriod,
        byAssetClass: byAssetClass.sort((a, b) => b.pnl.totalPnL - a.pnl.totalPnL)
      }
    } catch (error) {
      console.error('Error calculating P&L summary:', error)
      throw new Error('Failed to calculate P&L summary')
    }
  }

  /**
   * Calculate P&L for a specific position
   * @param position - Position data
   * @param transactions - All transactions
   * @returns Position P&L breakdown
   */
  private static async calculatePositionPnL(position: Position, transactions: Transaction[]): Promise<PositionPnL> {
    // Filter transactions for this position
    const positionTransactions = transactions.filter(tx => tx.symbol === position.symbol)

    // Calculate realized P&L from completed transactions
    const realizedPnL = this.calculateRealizedPnL(positionTransactions)

    // Unrealized P&L is already in the position data
    const unrealizedPnL = position.unrealizedPnL

    // Separate gains and losses
    const realizedGains = Math.max(0, realizedPnL)
    const realizedLosses = Math.min(0, realizedPnL)
    const unrealizedGains = Math.max(0, unrealizedPnL)
    const unrealizedLosses = Math.min(0, unrealizedPnL)

    const totalPnL = realizedPnL + unrealizedPnL

    return {
      symbol: position.symbol,
      assetClass: position.metadata?.assetClass || 'unknown',
      quantity: position.quantity,
      costBasis: position.costBasis,
      currentPrice: position.currentPrice,
      currentValue: position.currentValue,
      realizedPnL,
      unrealizedPnL,
      totalPnL,
      realizedGains,
      realizedLosses,
      unrealizedGains,
      unrealizedLosses
    }
  }

  /**
   * Calculate realized P&L from transactions
   * @param transactions - Transactions for a specific asset
   * @returns Realized P&L amount
   */
  private static calculateRealizedPnL(transactions: Transaction[]): number {
    let realizedPnL = 0
    let costBasisQueue: { quantity: number; price: number }[] = []

    // Sort transactions by timestamp
    const sortedTransactions = transactions.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())

    for (const tx of sortedTransactions) {
      if (tx.type === 'buy') {
        // Add to cost basis queue (FIFO)
        costBasisQueue.push({ quantity: tx.quantity, price: tx.price })
      } else if (tx.type === 'sell') {
        // Calculate realized P&L using FIFO method
        let remainingToSell = tx.quantity
        
        while (remainingToSell > 0 && costBasisQueue.length > 0) {
          const oldestBuy = costBasisQueue[0]
          const quantityToSell = Math.min(remainingToSell, oldestBuy.quantity)
          
          // Calculate P&L for this portion
          const pnl = quantityToSell * (tx.price - oldestBuy.price)
          realizedPnL += pnl
          
          // Update quantities
          remainingToSell -= quantityToSell
          oldestBuy.quantity -= quantityToSell
          
          // Remove from queue if fully sold
          if (oldestBuy.quantity === 0) {
            costBasisQueue.shift()
          }
        }
      }
    }

    return realizedPnL
  }

  /**
   * Calculate P&L breakdown by time periods
   * @param transactions - All transactions
   * @param timeRange - Overall time range
   * @returns P&L by time periods
   */
  private static calculateTimePeriodPnL(transactions: Transaction[], timeRange: TimeRange): TimePeriodPnL[] {
    if (transactions.length === 0) return []

    // Create time periods based on the range
    const periods = this.createTimePeriods(timeRange)
    
    return periods.map(period => {
      const periodTransactions = transactions.filter(tx => 
        tx.timestamp >= period.startDate && tx.timestamp <= period.endDate
      )

      const pnlBreakdown = this.calculateTransactionsPnL(periodTransactions)

      return {
        period: period.period,
        startDate: period.startDate,
        endDate: period.endDate,
        transactions: periodTransactions,
        ...pnlBreakdown
      }
    })
  }

  /**
   * Calculate P&L from a set of transactions
   * @param transactions - Transactions to analyze
   * @returns P&L breakdown
   */
  private static calculateTransactionsPnL(transactions: Transaction[]): PnLBreakdown {
    let realizedPnL = 0
    let unrealizedPnL = 0

    // Group by symbol and calculate P&L
    const symbolGroups = new Map<string, Transaction[]>()
    
    for (const tx of transactions) {
      if (!symbolGroups.has(tx.symbol)) {
        symbolGroups.set(tx.symbol, [])
      }
      symbolGroups.get(tx.symbol)!.push(tx)
    }

    // Calculate realized P&L for each symbol
    for (const [symbol, symbolTxs] of symbolGroups) {
      realizedPnL += this.calculateRealizedPnL(symbolTxs)
    }

    // For this simplified implementation, unrealized P&L in time periods
    // would require price data at period boundaries
    unrealizedPnL = 0

    const totalPnL = realizedPnL + unrealizedPnL
    const realizedGains = Math.max(0, realizedPnL)
    const realizedLosses = Math.min(0, realizedPnL)
    const unrealizedGains = Math.max(0, unrealizedPnL)
    const unrealizedLosses = Math.min(0, unrealizedPnL)

    return {
      realizedPnL,
      unrealizedPnL,
      totalPnL,
      realizedGains,
      realizedLosses,
      unrealizedGains,
      unrealizedLosses
    }
  }

  /**
   * Calculate P&L by asset class
   * @param positionPnLs - P&L data for all positions
   * @returns P&L grouped by asset class
   */
  private static calculateAssetClassPnL(positionPnLs: PositionPnL[]): {
    assetClass: string
    pnl: PnLBreakdown
  }[] {
    const classMap = new Map<string, PnLBreakdown>()

    for (const positionPnL of positionPnLs) {
      const existing = classMap.get(positionPnL.assetClass) || {
        realizedPnL: 0,
        unrealizedPnL: 0,
        totalPnL: 0,
        realizedGains: 0,
        realizedLosses: 0,
        unrealizedGains: 0,
        unrealizedLosses: 0
      }

      existing.realizedPnL += positionPnL.realizedPnL
      existing.unrealizedPnL += positionPnL.unrealizedPnL
      existing.totalPnL += positionPnL.totalPnL
      existing.realizedGains += positionPnL.realizedGains
      existing.realizedLosses += positionPnL.realizedLosses
      existing.unrealizedGains += positionPnL.unrealizedGains
      existing.unrealizedLosses += positionPnL.unrealizedLosses

      classMap.set(positionPnL.assetClass, existing)
    }

    return Array.from(classMap.entries()).map(([assetClass, pnl]) => ({
      assetClass,
      pnl
    }))
  }

  /**
   * Calculate overall P&L from position P&Ls
   * @param positionPnLs - P&L data for all positions
   * @returns Overall P&L breakdown
   */
  private static calculateOverallPnL(positionPnLs: PositionPnL[]): PnLBreakdown {
    return positionPnLs.reduce((overall, positionPnL) => ({
      realizedPnL: overall.realizedPnL + positionPnL.realizedPnL,
      unrealizedPnL: overall.unrealizedPnL + positionPnL.unrealizedPnL,
      totalPnL: overall.totalPnL + positionPnL.totalPnL,
      realizedGains: overall.realizedGains + positionPnL.realizedGains,
      realizedLosses: overall.realizedLosses + positionPnL.realizedLosses,
      unrealizedGains: overall.unrealizedGains + positionPnL.unrealizedGains,
      unrealizedLosses: overall.unrealizedLosses + positionPnL.unrealizedLosses
    }), {
      realizedPnL: 0,
      unrealizedPnL: 0,
      totalPnL: 0,
      realizedGains: 0,
      realizedLosses: 0,
      unrealizedGains: 0,
      unrealizedLosses: 0
    })
  }

  /**
   * Create time periods for P&L analysis
   * @param timeRange - Overall time range
   * @returns Array of time periods
   */
  private static createTimePeriods(timeRange: TimeRange): {
    period: string
    startDate: Date
    endDate: Date
  }[] {
    const now = new Date()
    const periods: { period: string; startDate: Date; endDate: Date }[] = []

    switch (timeRange) {
      case '1D':
        periods.push({
          period: 'Today',
          startDate: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
          endDate: now
        })
        break
      
      case '1W':
        // Create daily periods for the week
        for (let i = 6; i >= 0; i--) {
          const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000)
          periods.push({
            period: date.toLocaleDateString(),
            startDate: new Date(date.getFullYear(), date.getMonth(), date.getDate()),
            endDate: new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59)
          })
        }
        break
      
      case '1M':
        // Create weekly periods for the month
        for (let i = 3; i >= 0; i--) {
          const endDate = new Date(now.getTime() - i * 7 * 24 * 60 * 60 * 1000)
          const startDate = new Date(endDate.getTime() - 6 * 24 * 60 * 60 * 1000)
          periods.push({
            period: `Week ${4 - i}`,
            startDate,
            endDate
          })
        }
        break
      
      default:
        // For longer periods, create monthly periods
        const monthsBack = timeRange === '3M' ? 3 : timeRange === '6M' ? 6 : 12
        for (let i = monthsBack - 1; i >= 0; i--) {
          const endDate = new Date(now.getFullYear(), now.getMonth() - i, 0)
          const startDate = new Date(now.getFullYear(), now.getMonth() - i - 1, 1)
          periods.push({
            period: startDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long' }),
            startDate,
            endDate
          })
        }
    }

    return periods
  }

  /**
   * Get P&L statistics
   * @param pnlSummary - P&L summary data
   * @returns P&L statistics
   */
  static getPnLStatistics(pnlSummary: PnLSummary): {
    winRate: number
    profitFactor: number
    averageWin: number
    averageLoss: number
    largestWin: number
    largestLoss: number
    totalTrades: number
  } {
    const positions = pnlSummary.byPosition
    const winners = positions.filter(p => p.totalPnL > 0)
    const losers = positions.filter(p => p.totalPnL < 0)

    const winRate = positions.length > 0 ? (winners.length / positions.length) * 100 : 0
    const totalGains = winners.reduce((sum, p) => sum + p.totalPnL, 0)
    const totalLosses = Math.abs(losers.reduce((sum, p) => sum + p.totalPnL, 0))
    const profitFactor = totalLosses > 0 ? totalGains / totalLosses : totalGains > 0 ? Infinity : 0

    const averageWin = winners.length > 0 ? totalGains / winners.length : 0
    const averageLoss = losers.length > 0 ? totalLosses / losers.length : 0

    const largestWin = winners.length > 0 ? Math.max(...winners.map(p => p.totalPnL)) : 0
    const largestLoss = losers.length > 0 ? Math.min(...losers.map(p => p.totalPnL)) : 0

    return {
      winRate,
      profitFactor,
      averageWin,
      averageLoss,
      largestWin,
      largestLoss,
      totalTrades: positions.length
    }
  }
}

export default ProfitLossService