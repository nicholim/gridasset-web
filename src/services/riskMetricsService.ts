/**
 * Risk Metrics Service
 * 
 * This service provides a high-level interface for calculating comprehensive
 * risk metrics for fund portfolios. It integrates all individual calculation
 * functions and provides methods to calculate complete risk metric sets.
 * 
 * Requirements: 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.12, 3.13, 3.14, 3.15, 3.16
 */

import { RiskMetrics, TimeRange } from '@/types'
import {
  calculateSharpeRatio,
  calculateSortinoRatio,
  calculateInformationRatio,
  calculateCalmarRatio,
  calculateTreynorRatio,
  calculateTrackingError,
  calculateBeta,
  calculateAlpha,
  calculateMaxDrawdown,
  calculateVaR,
  calculateCVaR,
  calculateDownsideDeviation,
  calculateUpCaptureRatio,
  calculateDownCaptureRatio,
  calculateAnnualizedReturn,
  calculateVolatility,
  calculateTotalReturn
} from './riskMetrics'
import { ReturnCalculationService } from './returnCalculations'

export interface RiskMetricsInput {
  fundId: string
  returns: number[]
  benchmarkReturns?: number[]
  riskFreeRate: number
  timeRange: TimeRange
  periodsPerYear?: number
}

export interface RiskMetricsCalculationResult {
  success: boolean
  metrics?: Omit<RiskMetrics, '_id'>
  error?: string
}

/**
 * Risk Metrics Service Class
 */
export class RiskMetricsService {
  private static readonly DEFAULT_PERIODS_PER_YEAR = {
    '1D': 252,    // Daily trading days
    '1W': 52,     // Weekly
    '1M': 12,     // Monthly
    '3M': 4,      // Quarterly
    '6M': 2,      // Semi-annual
    '1Y': 1,      // Annual
    'YTD': 252,   // Year-to-date (daily)
    'INCEPTION': 252 // Since inception (daily)
  }

  /**
   * Calculate comprehensive risk metrics for a fund
   * 
   * @param input Risk metrics calculation input parameters
   * @returns Complete risk metrics calculation result
   */
  static calculateRiskMetrics(input: RiskMetricsInput): RiskMetricsCalculationResult {
    try {
      const {
        fundId,
        returns,
        benchmarkReturns,
        riskFreeRate,
        timeRange,
        periodsPerYear = this.DEFAULT_PERIODS_PER_YEAR[timeRange]
      } = input

      // Validate inputs
      if (!fundId || returns.length === 0) {
        return {
          success: false,
          error: 'Invalid input: fundId and returns are required'
        }
      }

      if (!Number.isFinite(riskFreeRate)) {
        return {
          success: false,
          error: 'Invalid risk-free rate'
        }
      }

      if (benchmarkReturns && benchmarkReturns.length !== returns.length) {
        return {
          success: false,
          error: 'Benchmark returns length must match portfolio returns length'
        }
      }

      // Calculate basic return metrics
      const totalReturn = calculateTotalReturn(returns)
      const annualizedReturn = calculateAnnualizedReturn(returns, periodsPerYear)
      const volatility = calculateVolatility(returns, periodsPerYear)

      // Calculate risk-adjusted ratios
      const sharpeRatio = calculateSharpeRatio(returns, riskFreeRate)
      const sortinoRatio = calculateSortinoRatio(returns, riskFreeRate)
      const calmarRatio = calculateCalmarRatio(returns, periodsPerYear)

      // Calculate risk measures
      const maxDrawdown = calculateMaxDrawdown(returns)
      const var95 = calculateVaR(returns, 0.95)
      const var99 = calculateVaR(returns, 0.99)
      const cvar95 = calculateCVaR(returns, 0.95)
      const cvar99 = calculateCVaR(returns, 0.99)
      const downsideDeviation = calculateDownsideDeviation(returns, riskFreeRate)

      // Initialize benchmark-dependent metrics with default values
      let informationRatio = NaN
      let treynorRatio = NaN
      let trackingError = NaN
      let beta = NaN
      let alpha = NaN
      let upCaptureRatio = NaN
      let downCaptureRatio = NaN

      // Calculate benchmark-dependent metrics if benchmark data is available
      if (benchmarkReturns && benchmarkReturns.length > 0) {
        informationRatio = calculateInformationRatio(returns, benchmarkReturns)
        treynorRatio = calculateTreynorRatio(returns, benchmarkReturns, riskFreeRate)
        trackingError = calculateTrackingError(returns, benchmarkReturns)
        beta = calculateBeta(returns, benchmarkReturns)
        alpha = calculateAlpha(returns, benchmarkReturns, riskFreeRate)
        upCaptureRatio = calculateUpCaptureRatio(returns, benchmarkReturns)
        downCaptureRatio = calculateDownCaptureRatio(returns, benchmarkReturns)
      }

      const metrics: Omit<RiskMetrics, '_id'> = {
        fundId,
        timeRange,
        calculatedAt: new Date(),
        
        // Return metrics
        totalReturn,
        annualizedReturn,
        volatility,
        
        // Risk-adjusted ratios
        sharpeRatio,
        sortinoRatio,
        calmarRatio,
        treynorRatio,
        informationRatio,
        
        // Risk measures
        maxDrawdown,
        trackingError,
        beta,
        alpha,
        var95,
        var99,
        cvar95,
        cvar99,
        downsideDeviation,
        upCaptureRatio,
        downCaptureRatio
      }

      return {
        success: true,
        metrics
      }

    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred'
      }
    }
  }

  /**
   * Calculate risk metrics for multiple time ranges
   * 
   * @param fundId Fund identifier
   * @param returns Array of returns
   * @param benchmarkReturns Optional benchmark returns
   * @param riskFreeRate Risk-free rate
   * @param timeRanges Array of time ranges to calculate
   * @returns Map of time range to risk metrics
   */
  static calculateMultipleTimeRanges(
    fundId: string,
    returns: number[],
    benchmarkReturns: number[] | undefined,
    riskFreeRate: number,
    timeRanges: TimeRange[]
  ): Map<TimeRange, RiskMetricsCalculationResult> {
    const results = new Map<TimeRange, RiskMetricsCalculationResult>()

    for (const timeRange of timeRanges) {
      const result = this.calculateRiskMetrics({
        fundId,
        returns,
        benchmarkReturns,
        riskFreeRate,
        timeRange
      })
      results.set(timeRange, result)
    }

    return results
  }

  /**
   * Validate risk metrics calculation inputs
   * 
   * @param input Risk metrics input to validate
   * @returns Validation result with error message if invalid
   */
  static validateInput(input: RiskMetricsInput): { valid: boolean; error?: string } {
    if (!input.fundId || input.fundId.trim().length === 0) {
      return { valid: false, error: 'Fund ID is required' }
    }

    if (!input.returns || input.returns.length === 0) {
      return { valid: false, error: 'Returns array is required and cannot be empty' }
    }

    if (input.returns.some(ret => !Number.isFinite(ret))) {
      return { valid: false, error: 'All returns must be finite numbers' }
    }

    if (!Number.isFinite(input.riskFreeRate)) {
      return { valid: false, error: 'Risk-free rate must be a finite number' }
    }

    if (input.benchmarkReturns) {
      if (input.benchmarkReturns.length !== input.returns.length) {
        return { valid: false, error: 'Benchmark returns length must match portfolio returns length' }
      }

      if (input.benchmarkReturns.some(ret => !Number.isFinite(ret))) {
        return { valid: false, error: 'All benchmark returns must be finite numbers' }
      }
    }

    const validTimeRanges: TimeRange[] = ['1D', '1W', '1M', '3M', '6M', '1Y', 'YTD', 'INCEPTION']
    if (!validTimeRanges.includes(input.timeRange)) {
      return { valid: false, error: 'Invalid time range' }
    }

    if (input.periodsPerYear !== undefined && (!Number.isFinite(input.periodsPerYear) || input.periodsPerYear <= 0)) {
      return { valid: false, error: 'Periods per year must be a positive finite number' }
    }

    return { valid: true }
  }

  /**
   * Get default periods per year for a given time range
   * 
   * @param timeRange Time range
   * @returns Default periods per year
   */
  static getDefaultPeriodsPerYear(timeRange: TimeRange): number {
    return this.DEFAULT_PERIODS_PER_YEAR[timeRange]
  }

  /**
   * Format risk metrics for display
   * 
   * @param metrics Risk metrics to format
   * @returns Formatted metrics with appropriate precision
   */
  static formatMetrics(metrics: RiskMetrics): Record<string, string> {
    const formatPercentage = (value: number, decimals: number = 2): string => {
      if (!Number.isFinite(value)) return 'N/A'
      return `${(value * 100).toFixed(decimals)}%`
    }

    const formatRatio = (value: number, decimals: number = 3): string => {
      if (!Number.isFinite(value)) return 'N/A'
      return value.toFixed(decimals)
    }

    return {
      // Return metrics
      totalReturn: formatPercentage(metrics.totalReturn),
      annualizedReturn: formatPercentage(metrics.annualizedReturn),
      volatility: formatPercentage(metrics.volatility),
      
      // Risk-adjusted ratios
      sharpeRatio: formatRatio(metrics.sharpeRatio),
      sortinoRatio: formatRatio(metrics.sortinoRatio),
      calmarRatio: formatRatio(metrics.calmarRatio),
      treynorRatio: formatRatio(metrics.treynorRatio),
      informationRatio: formatRatio(metrics.informationRatio),
      
      // Risk measures
      maxDrawdown: formatPercentage(metrics.maxDrawdown),
      trackingError: formatPercentage(metrics.trackingError),
      beta: formatRatio(metrics.beta),
      alpha: formatPercentage(metrics.alpha),
      var95: formatPercentage(metrics.var95),
      var99: formatPercentage(metrics.var99),
      cvar95: formatPercentage(metrics.cvar95),
      cvar99: formatPercentage(metrics.cvar99),
      downsideDeviation: formatPercentage(metrics.downsideDeviation),
      upCaptureRatio: formatRatio(metrics.upCaptureRatio),
      downCaptureRatio: formatRatio(metrics.downCaptureRatio)
    }
  }

  /**
   * Calculate returns for all time periods using the return calculation service
   * 
   * @param fundId Fund identifier
   * @param dailyReturns Array of daily returns
   * @param inceptionDate Fund inception date
   * @param dates Optional array of dates corresponding to returns
   * @returns Map of time ranges to return calculation results
   */
  static calculateAllPeriodReturns(
    fundId: string,
    dailyReturns: number[],
    inceptionDate: Date,
    dates?: Date[]
  ) {
    return ReturnCalculationService.calculateAllPeriodReturns(
      dailyReturns,
      inceptionDate,
      dates
    )
  }

  /**
   * Calculate returns for a specific time period
   * 
   * @param timeRange Time period to calculate returns for
   * @param dailyReturns Array of daily returns
   * @param inceptionDate Fund inception date (for INCEPTION period)
   * @param dates Optional array of dates corresponding to returns
   * @returns Return calculation result for the specified period
   */
  static calculateReturnsForTimeRange(
    timeRange: TimeRange,
    dailyReturns: number[],
    inceptionDate?: Date,
    dates?: Date[]
  ) {
    // Validate input
    const validation = ReturnCalculationService.validateInput({ 
      returns: dailyReturns, 
      dates 
    })
    
    if (!validation.valid) {
      throw new Error(validation.error)
    }

    switch (timeRange) {
      case '1D':
        return ReturnCalculationService.calculateDailyReturns(dailyReturns, dates)
      case '1W':
        return ReturnCalculationService.calculateWeeklyReturns(dailyReturns, dates)
      case '1M':
        return ReturnCalculationService.calculateMonthlyReturns(dailyReturns, dates)
      case '3M':
        return ReturnCalculationService.calculateQuarterlyReturns(dailyReturns, dates)
      case '1Y':
        return ReturnCalculationService.calculateYearlyReturns(dailyReturns, dates)
      case 'YTD':
        return ReturnCalculationService.calculateYearToDateReturns(dailyReturns, dates)
      case 'INCEPTION':
        if (!inceptionDate) {
          throw new Error('Inception date is required for INCEPTION time range')
        }
        return ReturnCalculationService.calculateSinceInceptionReturns(dailyReturns, inceptionDate, dates)
      default:
        throw new Error(`Unsupported time range: ${timeRange}`)
    }
  }

  /**
   * Compare risk metrics between two funds or time periods
   * 
   * @param metrics1 First set of metrics
   * @param metrics2 Second set of metrics
   * @returns Comparison result showing differences
   */
  static compareMetrics(
    metrics1: RiskMetrics,
    metrics2: RiskMetrics
  ): Record<string, { value1: number; value2: number; difference: number; percentChange: number }> {
    const compare = (val1: number, val2: number) => ({
      value1: val1,
      value2: val2,
      difference: val2 - val1,
      percentChange: val1 !== 0 ? ((val2 - val1) / Math.abs(val1)) * 100 : NaN
    })

    return {
      totalReturn: compare(metrics1.totalReturn, metrics2.totalReturn),
      annualizedReturn: compare(metrics1.annualizedReturn, metrics2.annualizedReturn),
      volatility: compare(metrics1.volatility, metrics2.volatility),
      sharpeRatio: compare(metrics1.sharpeRatio, metrics2.sharpeRatio),
      sortinoRatio: compare(metrics1.sortinoRatio, metrics2.sortinoRatio),
      calmarRatio: compare(metrics1.calmarRatio, metrics2.calmarRatio),
      treynorRatio: compare(metrics1.treynorRatio, metrics2.treynorRatio),
      informationRatio: compare(metrics1.informationRatio, metrics2.informationRatio),
      maxDrawdown: compare(metrics1.maxDrawdown, metrics2.maxDrawdown),
      trackingError: compare(metrics1.trackingError, metrics2.trackingError),
      beta: compare(metrics1.beta, metrics2.beta),
      alpha: compare(metrics1.alpha, metrics2.alpha),
      var95: compare(metrics1.var95, metrics2.var95),
      var99: compare(metrics1.var99, metrics2.var99),
      cvar95: compare(metrics1.cvar95, metrics2.cvar95),
      cvar99: compare(metrics1.cvar99, metrics2.cvar99),
      downsideDeviation: compare(metrics1.downsideDeviation, metrics2.downsideDeviation),
      upCaptureRatio: compare(metrics1.upCaptureRatio, metrics2.upCaptureRatio),
      downCaptureRatio: compare(metrics1.downCaptureRatio, metrics2.downCaptureRatio)
    }
  }
}

export default RiskMetricsService