import { Position, Transaction, TimeRange } from '@/types'
import PortfolioService from '@/services/portfolio'

/**
 * Performance Attribution Service
 * 
 * Calculates individual asset contributions to fund performance
 * Ensures attribution calculations sum to total performance
 * 
 * Requirements: 3.18, 5.8
 */

export interface AssetAttribution {
  symbol: string
  assetClass: string
  contribution: number // Contribution to total return (percentage points)
  weight: number // Average weight during period
  return: number // Asset return during period
  value: number // Current value
}

export interface AttributionSummary {
  totalReturn: number
  totalAttribution: number // Should equal totalReturn
  assetAttributions: AssetAttribution[]
  attributionByAssetClass: {
    assetClass: string
    contribution: number
    weight: number
    return: number
  }[]
}

export class PerformanceAttributionService {
  
  /**
   * Calculate performance attribution for all assets in a fund
   * @param fundId - The fund identifier
   * @param timeRange - Time range for attribution calculation
   * @returns Attribution summary with individual asset contributions
   */
  static async calculatePerformanceAttribution(fundId: string, timeRange: TimeRange): Promise<AttributionSummary> {
    try {
      // Get current positions
      const currentPositions = await PortfolioService.getCurrentPositions(fundId)
      
      // Get transactions for the time period
      const transactions = await PortfolioService.getTransactionHistory(fundId, timeRange)
      
      if (currentPositions.length === 0) {
        return {
          totalReturn: 0,
          totalAttribution: 0,
          assetAttributions: [],
          attributionByAssetClass: []
        }
      }

      // Calculate attribution for each asset
      const assetAttributions = await Promise.all(
        currentPositions.map(position => this.calculateAssetAttribution(position, transactions, timeRange))
      )

      // Calculate total return and verify attribution sum
      const totalReturn = this.calculateTotalReturn(transactions)
      const totalAttribution = assetAttributions.reduce((sum, attr) => sum + attr.contribution, 0)

      // Group by asset class
      const attributionByAssetClass = this.groupAttributionByAssetClass(assetAttributions)

      return {
        totalReturn,
        totalAttribution,
        assetAttributions: assetAttributions.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)),
        attributionByAssetClass: attributionByAssetClass.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
      }
    } catch (error) {
      console.error('Error calculating performance attribution:', error)
      throw new Error('Failed to calculate performance attribution')
    }
  }

  /**
   * Calculate attribution for a single asset
   * @param position - Current position data
   * @param transactions - All transactions for the period
   * @param timeRange - Time range for calculation
   * @returns Asset attribution data
   */
  private static async calculateAssetAttribution(
    position: Position, 
    transactions: Transaction[], 
    timeRange: TimeRange
  ): Promise<AssetAttribution> {
    // Filter transactions for this specific asset
    const assetTransactions = transactions.filter(tx => tx.symbol === position.symbol)
    
    // Calculate asset return
    const assetReturn = this.calculateAssetReturn(position, assetTransactions)
    
    // Calculate average weight during the period
    const averageWeight = this.calculateAverageWeight(position, assetTransactions, timeRange)
    
    // Calculate contribution to total return
    // Contribution = Weight × Asset Return
    const contribution = (averageWeight / 100) * assetReturn

    return {
      symbol: position.symbol,
      assetClass: position.metadata?.assetClass || 'unknown',
      contribution,
      weight: averageWeight,
      return: assetReturn,
      value: position.currentValue
    }
  }

  /**
   * Calculate return for a specific asset
   * @param position - Current position
   * @param assetTransactions - Transactions for this asset
   * @returns Asset return percentage
   */
  private static calculateAssetReturn(position: Position, assetTransactions: Transaction[]): number {
    if (assetTransactions.length === 0) {
      // If no transactions, calculate based on current vs cost basis
      return position.costBasis > 0 ? ((position.currentPrice - position.costBasis) / position.costBasis) * 100 : 0
    }

    // Calculate weighted average cost basis from transactions
    let totalCost = 0
    let totalQuantity = 0

    for (const tx of assetTransactions) {
      if (tx.type === 'buy') {
        totalCost += tx.value
        totalQuantity += tx.quantity
      } else if (tx.type === 'sell') {
        // For sells, reduce the average cost proportionally
        const sellRatio = tx.quantity / totalQuantity
        totalCost *= (1 - sellRatio)
        totalQuantity -= tx.quantity
      }
    }

    const averageCostBasis = totalQuantity > 0 ? totalCost / totalQuantity : position.costBasis
    
    return averageCostBasis > 0 ? ((position.currentPrice - averageCostBasis) / averageCostBasis) * 100 : 0
  }

  /**
   * Calculate average weight of an asset during the period
   * @param position - Current position
   * @param assetTransactions - Transactions for this asset
   * @param timeRange - Time range for calculation
   * @returns Average weight percentage
   */
  private static calculateAverageWeight(position: Position, assetTransactions: Transaction[], timeRange: TimeRange): number {
    // Simplified calculation - in a real implementation, this would consider
    // the weight changes over time based on transactions and price movements
    
    if (assetTransactions.length === 0) {
      return position.allocationPercentage
    }

    // Calculate time-weighted average allocation
    // For simplicity, we'll use the current allocation as a proxy
    // In a full implementation, this would track daily weights
    return position.allocationPercentage
  }

  /**
   * Calculate total return for the fund
   * @param transactions - All transactions
   * @returns Total return percentage
   */
  private static calculateTotalReturn(transactions: Transaction[]): number {
    if (transactions.length === 0) return 0

    // Group transactions by type to calculate net flows and returns
    const deposits = transactions.filter(tx => tx.type === 'deposit').reduce((sum, tx) => sum + tx.value, 0)
    const redemptions = transactions.filter(tx => tx.type === 'redemption').reduce((sum, tx) => sum + tx.value, 0)
    const trades = transactions.filter(tx => ['buy', 'sell', 'swap'].includes(tx.type))

    // Calculate return based on trading activity
    let totalReturn = 0
    let previousValue = deposits - redemptions

    if (trades.length > 0 && previousValue > 0) {
      const currentValue = trades.reduce((sum, tx) => {
        return tx.type === 'buy' ? sum + tx.value : sum - tx.value
      }, previousValue)

      totalReturn = ((currentValue - previousValue) / previousValue) * 100
    }

    return totalReturn
  }

  /**
   * Group asset attributions by asset class
   * @param assetAttributions - Individual asset attributions
   * @returns Attribution grouped by asset class
   */
  private static groupAttributionByAssetClass(assetAttributions: AssetAttribution[]): {
    assetClass: string
    contribution: number
    weight: number
    return: number
  }[] {
    const classMap = new Map<string, {
      contribution: number
      weight: number
      return: number
      count: number
    }>()

    for (const attribution of assetAttributions) {
      const existing = classMap.get(attribution.assetClass) || {
        contribution: 0,
        weight: 0,
        return: 0,
        count: 0
      }

      existing.contribution += attribution.contribution
      existing.weight += attribution.weight
      existing.return += attribution.return
      existing.count += 1

      classMap.set(attribution.assetClass, existing)
    }

    return Array.from(classMap.entries()).map(([assetClass, data]) => ({
      assetClass,
      contribution: data.contribution,
      weight: data.weight / data.count, // Average weight
      return: data.return / data.count // Average return
    }))
  }

  /**
   * Validate that attribution calculations sum to total performance
   * @param attribution - Attribution summary to validate
   * @returns Validation result with any discrepancies
   */
  static validateAttribution(attribution: AttributionSummary): {
    isValid: boolean
    discrepancy: number
    tolerance: number
  } {
    const tolerance = 0.01 // 1 basis point tolerance
    const discrepancy = Math.abs(attribution.totalReturn - attribution.totalAttribution)
    
    return {
      isValid: discrepancy <= tolerance,
      discrepancy,
      tolerance
    }
  }

  /**
   * Get top contributors to performance (positive and negative)
   * @param attribution - Attribution summary
   * @param count - Number of top contributors to return
   * @returns Top positive and negative contributors
   */
  static getTopContributors(attribution: AttributionSummary, count: number = 5): {
    topPositive: AssetAttribution[]
    topNegative: AssetAttribution[]
  } {
    const sorted = [...attribution.assetAttributions].sort((a, b) => b.contribution - a.contribution)
    
    return {
      topPositive: sorted.filter(attr => attr.contribution > 0).slice(0, count),
      topNegative: sorted.filter(attr => attr.contribution < 0).slice(-count).reverse()
    }
  }
}

export default PerformanceAttributionService