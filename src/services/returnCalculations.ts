/**
 * Return Calculation Service
 * 
 * This service implements comprehensive return calculations for different time periods
 * as required by the fund management dashboard. It provides functions to calculate
 * daily, weekly, monthly, quarterly, yearly, and since inception returns.
 * 
 * Requirements: 3.1, 3.11
 */

import { TimeRange, PerformanceData } from '@/types'
import { calculateMean, calculateStandardDeviation } from './riskMetrics'

/**
 * Interface for return calculation results
 */
export interface ReturnCalculationResult {
  period: TimeRange
  totalReturn: number
  annualizedReturn: number
  volatility: number
  standardDeviation: number
  periodCount: number
  startDate?: Date
  endDate?: Date
}

/**
 * Interface for return calculation input
 */
export interface ReturnCalculationInput {
  returns: number[]
  dates?: Date[]
  inceptionDate?: Date
  periodsPerYear?: number
}

/**
 * Return Calculation Service Class
 */
export class ReturnCalculationService {
  
  /**
   * Default periods per year for different time ranges
   */
  private static readonly PERIODS_PER_YEAR = {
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
   * Calculate returns for a specific time period
   * 
   * @param timeRange Time period to calculate returns for
   * @param input Return calculation input data
   * @returns Return calculation result
   */
  static calculateReturnsForPeriod(
    timeRange: TimeRange,
    input: ReturnCalculationInput
  ): ReturnCalculationResult {
    const { returns, dates, inceptionDate, periodsPerYear } = input
    
    if (returns.length === 0) {
      throw new Error('Returns array cannot be empty')
    }

    const effectivePeriodsPerYear = periodsPerYear || this.PERIODS_PER_YEAR[timeRange]
    
    // Calculate basic metrics
    const totalReturn = this.calculateTotalReturn(returns)
    const annualizedReturn = this.calculateAnnualizedReturn(returns, effectivePeriodsPerYear)
    const volatility = this.calculateVolatility(returns, effectivePeriodsPerYear)
    const standardDeviation = calculateStandardDeviation(returns)

    // Determine date range
    let startDate: Date | undefined
    let endDate: Date | undefined
    
    if (dates && dates.length === returns.length) {
      startDate = dates[0]
      endDate = dates[dates.length - 1]
    }

    return {
      period: timeRange,
      totalReturn,
      annualizedReturn,
      volatility,
      standardDeviation,
      periodCount: returns.length,
      startDate,
      endDate
    }
  }

  /**
   * Calculate daily returns
   * 
   * @param dailyReturns Array of daily returns
   * @param dates Optional array of dates corresponding to returns
   * @returns Daily return calculation result
   */
  static calculateDailyReturns(
    dailyReturns: number[],
    dates?: Date[]
  ): ReturnCalculationResult {
    return this.calculateReturnsForPeriod('1D', {
      returns: dailyReturns,
      dates,
      periodsPerYear: 252
    })
  }

  /**
   * Calculate weekly returns from daily returns
   * 
   * @param dailyReturns Array of daily returns
   * @param dates Optional array of dates corresponding to daily returns
   * @returns Weekly return calculation result
   */
  static calculateWeeklyReturns(
    dailyReturns: number[],
    dates?: Date[]
  ): ReturnCalculationResult {
    const weeklyReturns = this.aggregateReturnsToWeekly(dailyReturns, dates)
    
    return this.calculateReturnsForPeriod('1W', {
      returns: weeklyReturns.returns,
      dates: weeklyReturns.dates,
      periodsPerYear: 52
    })
  }

  /**
   * Calculate monthly returns from daily returns
   * 
   * @param dailyReturns Array of daily returns
   * @param dates Optional array of dates corresponding to daily returns
   * @returns Monthly return calculation result
   */
  static calculateMonthlyReturns(
    dailyReturns: number[],
    dates?: Date[]
  ): ReturnCalculationResult {
    const monthlyReturns = this.aggregateReturnsToMonthly(dailyReturns, dates)
    
    return this.calculateReturnsForPeriod('1M', {
      returns: monthlyReturns.returns,
      dates: monthlyReturns.dates,
      periodsPerYear: 12
    })
  }

  /**
   * Calculate quarterly returns from daily returns
   * 
   * @param dailyReturns Array of daily returns
   * @param dates Optional array of dates corresponding to daily returns
   * @returns Quarterly return calculation result
   */
  static calculateQuarterlyReturns(
    dailyReturns: number[],
    dates?: Date[]
  ): ReturnCalculationResult {
    const quarterlyReturns = this.aggregateReturnsToQuarterly(dailyReturns, dates)
    
    return this.calculateReturnsForPeriod('3M', {
      returns: quarterlyReturns.returns,
      dates: quarterlyReturns.dates,
      periodsPerYear: 4
    })
  }

  /**
   * Calculate yearly returns from daily returns
   * 
   * @param dailyReturns Array of daily returns
   * @param dates Optional array of dates corresponding to daily returns
   * @returns Yearly return calculation result
   */
  static calculateYearlyReturns(
    dailyReturns: number[],
    dates?: Date[]
  ): ReturnCalculationResult {
    const yearlyReturns = this.aggregateReturnsToYearly(dailyReturns, dates)
    
    return this.calculateReturnsForPeriod('1Y', {
      returns: yearlyReturns.returns,
      dates: yearlyReturns.dates,
      periodsPerYear: 1
    })
  }

  /**
   * Calculate since inception returns
   * 
   * @param dailyReturns Array of daily returns since inception
   * @param inceptionDate Fund inception date
   * @param dates Optional array of dates corresponding to daily returns
   * @returns Since inception return calculation result
   */
  static calculateSinceInceptionReturns(
    dailyReturns: number[],
    inceptionDate: Date,
    dates?: Date[]
  ): ReturnCalculationResult {
    return this.calculateReturnsForPeriod('INCEPTION', {
      returns: dailyReturns,
      dates,
      inceptionDate,
      periodsPerYear: 252
    })
  }

  /**
   * Calculate year-to-date returns
   * 
   * @param dailyReturns Array of daily returns for the current year
   * @param dates Optional array of dates corresponding to daily returns
   * @returns Year-to-date return calculation result
   */
  static calculateYearToDateReturns(
    dailyReturns: number[],
    dates?: Date[]
  ): ReturnCalculationResult {
    return this.calculateReturnsForPeriod('YTD', {
      returns: dailyReturns,
      dates,
      periodsPerYear: 252
    })
  }

  /**
   * Calculate returns for all time periods
   * 
   * @param dailyReturns Array of daily returns
   * @param inceptionDate Fund inception date
   * @param dates Optional array of dates corresponding to daily returns
   * @returns Map of time ranges to return calculation results
   */
  static calculateAllPeriodReturns(
    dailyReturns: number[],
    inceptionDate: Date,
    dates?: Date[]
  ): Map<TimeRange, ReturnCalculationResult> {
    const results = new Map<TimeRange, ReturnCalculationResult>()

    try {
      // Daily returns
      results.set('1D', this.calculateDailyReturns(dailyReturns, dates))
      
      // Weekly returns
      results.set('1W', this.calculateWeeklyReturns(dailyReturns, dates))
      
      // Monthly returns
      results.set('1M', this.calculateMonthlyReturns(dailyReturns, dates))
      
      // Quarterly returns
      results.set('3M', this.calculateQuarterlyReturns(dailyReturns, dates))
      
      // Yearly returns
      results.set('1Y', this.calculateYearlyReturns(dailyReturns, dates))
      
      // Since inception returns
      results.set('INCEPTION', this.calculateSinceInceptionReturns(dailyReturns, inceptionDate, dates))
      
      // Year-to-date returns (filter for current year)
      if (dates && dates.length > 0) {
        const currentYear = new Date().getFullYear()
        const ytdData = this.filterReturnsForYear(dailyReturns, dates, currentYear)
        if (ytdData.returns.length > 0) {
          results.set('YTD', this.calculateYearToDateReturns(ytdData.returns, ytdData.dates))
        }
      }
      
    } catch (error) {
      console.error('Error calculating returns for all periods:', error)
    }

    return results
  }

  /**
   * Private helper methods for aggregating returns
   */

  /**
   * Aggregate daily returns to weekly returns
   */
  private static aggregateReturnsToWeekly(
    dailyReturns: number[],
    dates?: Date[]
  ): { returns: number[]; dates?: Date[] } {
    if (!dates || dates.length !== dailyReturns.length) {
      // If no dates provided, assume consecutive daily returns and group by 5-day periods
      const weeklyReturns: number[] = []
      for (let i = 0; i < dailyReturns.length; i += 5) {
        const weekReturns = dailyReturns.slice(i, i + 5)
        const weeklyReturn = this.compoundReturns(weekReturns)
        weeklyReturns.push(weeklyReturn)
      }
      return { returns: weeklyReturns }
    }

    // Group by calendar weeks
    const weeklyData = new Map<string, { returns: number[]; endDate: Date }>()
    
    for (let i = 0; i < dailyReturns.length; i++) {
      const date = dates[i]
      const weekKey = this.getWeekKey(date)
      
      if (!weeklyData.has(weekKey)) {
        weeklyData.set(weekKey, { returns: [], endDate: date })
      }
      
      weeklyData.get(weekKey)!.returns.push(dailyReturns[i])
      weeklyData.get(weekKey)!.endDate = date
    }

    const weeklyReturns: number[] = []
    const weeklyDates: Date[] = []
    
    for (const [, data] of weeklyData) {
      weeklyReturns.push(this.compoundReturns(data.returns))
      weeklyDates.push(data.endDate)
    }

    return { returns: weeklyReturns, dates: weeklyDates }
  }

  /**
   * Aggregate daily returns to monthly returns
   */
  private static aggregateReturnsToMonthly(
    dailyReturns: number[],
    dates?: Date[]
  ): { returns: number[]; dates?: Date[] } {
    if (!dates || dates.length !== dailyReturns.length) {
      // If no dates provided, assume consecutive daily returns and group by 21-day periods (approximate month)
      const monthlyReturns: number[] = []
      for (let i = 0; i < dailyReturns.length; i += 21) {
        const monthReturns = dailyReturns.slice(i, i + 21)
        const monthlyReturn = this.compoundReturns(monthReturns)
        monthlyReturns.push(monthlyReturn)
      }
      return { returns: monthlyReturns }
    }

    // Group by calendar months
    const monthlyData = new Map<string, { returns: number[]; endDate: Date }>()
    
    for (let i = 0; i < dailyReturns.length; i++) {
      const date = dates[i]
      const monthKey = `${date.getFullYear()}-${date.getMonth()}`
      
      if (!monthlyData.has(monthKey)) {
        monthlyData.set(monthKey, { returns: [], endDate: date })
      }
      
      monthlyData.get(monthKey)!.returns.push(dailyReturns[i])
      monthlyData.get(monthKey)!.endDate = date
    }

    const monthlyReturns: number[] = []
    const monthlyDates: Date[] = []
    
    for (const [, data] of monthlyData) {
      monthlyReturns.push(this.compoundReturns(data.returns))
      monthlyDates.push(data.endDate)
    }

    return { returns: monthlyReturns, dates: monthlyDates }
  }

  /**
   * Aggregate daily returns to quarterly returns
   */
  private static aggregateReturnsToQuarterly(
    dailyReturns: number[],
    dates?: Date[]
  ): { returns: number[]; dates?: Date[] } {
    if (!dates || dates.length !== dailyReturns.length) {
      // If no dates provided, assume consecutive daily returns and group by 63-day periods (approximate quarter)
      const quarterlyReturns: number[] = []
      for (let i = 0; i < dailyReturns.length; i += 63) {
        const quarterReturns = dailyReturns.slice(i, i + 63)
        const quarterlyReturn = this.compoundReturns(quarterReturns)
        quarterlyReturns.push(quarterlyReturn)
      }
      return { returns: quarterlyReturns }
    }

    // Group by calendar quarters
    const quarterlyData = new Map<string, { returns: number[]; endDate: Date }>()
    
    for (let i = 0; i < dailyReturns.length; i++) {
      const date = dates[i]
      const quarter = Math.floor(date.getMonth() / 3)
      const quarterKey = `${date.getFullYear()}-Q${quarter + 1}`
      
      if (!quarterlyData.has(quarterKey)) {
        quarterlyData.set(quarterKey, { returns: [], endDate: date })
      }
      
      quarterlyData.get(quarterKey)!.returns.push(dailyReturns[i])
      quarterlyData.get(quarterKey)!.endDate = date
    }

    const quarterlyReturns: number[] = []
    const quarterlyDates: Date[] = []
    
    for (const [, data] of quarterlyData) {
      quarterlyReturns.push(this.compoundReturns(data.returns))
      quarterlyDates.push(data.endDate)
    }

    return { returns: quarterlyReturns, dates: quarterlyDates }
  }

  /**
   * Aggregate daily returns to yearly returns
   */
  private static aggregateReturnsToYearly(
    dailyReturns: number[],
    dates?: Date[]
  ): { returns: number[]; dates?: Date[] } {
    if (!dates || dates.length !== dailyReturns.length) {
      // If no dates provided, assume consecutive daily returns and group by 252-day periods (trading year)
      const yearlyReturns: number[] = []
      for (let i = 0; i < dailyReturns.length; i += 252) {
        const yearReturns = dailyReturns.slice(i, i + 252)
        const yearlyReturn = this.compoundReturns(yearReturns)
        yearlyReturns.push(yearlyReturn)
      }
      return { returns: yearlyReturns }
    }

    // Group by calendar years
    const yearlyData = new Map<number, { returns: number[]; endDate: Date }>()
    
    for (let i = 0; i < dailyReturns.length; i++) {
      const date = dates[i]
      const year = date.getFullYear()
      
      if (!yearlyData.has(year)) {
        yearlyData.set(year, { returns: [], endDate: date })
      }
      
      yearlyData.get(year)!.returns.push(dailyReturns[i])
      yearlyData.get(year)!.endDate = date
    }

    const yearlyReturns: number[] = []
    const yearlyDates: Date[] = []
    
    for (const [, data] of yearlyData) {
      yearlyReturns.push(this.compoundReturns(data.returns))
      yearlyDates.push(data.endDate)
    }

    return { returns: yearlyReturns, dates: yearlyDates }
  }

  /**
   * Filter returns for a specific year (for YTD calculations)
   */
  private static filterReturnsForYear(
    dailyReturns: number[],
    dates: Date[],
    year: number
  ): { returns: number[]; dates: Date[] } {
    const filteredReturns: number[] = []
    const filteredDates: Date[] = []
    
    for (let i = 0; i < dailyReturns.length; i++) {
      if (dates[i].getFullYear() === year) {
        filteredReturns.push(dailyReturns[i])
        filteredDates.push(dates[i])
      }
    }
    
    return { returns: filteredReturns, dates: filteredDates }
  }

  /**
   * Utility methods
   */

  /**
   * Calculate total return from array of periodic returns
   */
  private static calculateTotalReturn(returns: number[]): number {
    if (returns.length === 0) return NaN
    return returns.reduce((product, ret) => product * (1 + ret), 1) - 1
  }

  /**
   * Calculate annualized return from periodic returns
   */
  private static calculateAnnualizedReturn(returns: number[], periodsPerYear: number): number {
    if (returns.length === 0 || !Number.isFinite(periodsPerYear) || periodsPerYear <= 0) {
      return NaN
    }
    
    const totalReturn = this.calculateTotalReturn(returns)
    const periods = returns.length
    
    if (!Number.isFinite(totalReturn) || totalReturn <= -1 || periods === 0) return NaN
    
    return Math.pow(1 + totalReturn, periodsPerYear / periods) - 1
  }

  /**
   * Calculate volatility (annualized standard deviation)
   */
  private static calculateVolatility(returns: number[], periodsPerYear: number): number {
    if (returns.length === 0 || !Number.isFinite(periodsPerYear) || periodsPerYear <= 0) {
      return NaN
    }
    
    const stdDev = calculateStandardDeviation(returns)
    if (!Number.isFinite(stdDev)) return 0 // Return 0 instead of NaN for edge cases
    
    return stdDev * Math.sqrt(periodsPerYear)
  }

  /**
   * Compound an array of returns into a single return
   */
  private static compoundReturns(returns: number[]): number {
    return returns.reduce((product, ret) => product * (1 + ret), 1) - 1
  }

  /**
   * Get week key for grouping (ISO week)
   */
  private static getWeekKey(date: Date): string {
    const year = date.getFullYear()
    const week = this.getISOWeek(date)
    return `${year}-W${week}`
  }

  /**
   * Get ISO week number
   */
  private static getISOWeek(date: Date): number {
    const target = new Date(date.valueOf())
    const dayNr = (date.getDay() + 6) % 7
    target.setDate(target.getDate() - dayNr + 3)
    const firstThursday = target.valueOf()
    target.setMonth(0, 1)
    if (target.getDay() !== 4) {
      target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7)
    }
    return 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000)
  }

  /**
   * Validate return calculation input
   */
  static validateInput(input: ReturnCalculationInput): { valid: boolean; error?: string } {
    if (!input.returns || input.returns.length === 0) {
      return { valid: false, error: 'Returns array is required and cannot be empty' }
    }

    if (input.returns.some(ret => !Number.isFinite(ret))) {
      return { valid: false, error: 'All returns must be finite numbers' }
    }

    if (input.dates && input.dates.length !== input.returns.length) {
      return { valid: false, error: 'Dates array length must match returns array length' }
    }

    if (input.periodsPerYear !== undefined && (!Number.isFinite(input.periodsPerYear) || input.periodsPerYear <= 0)) {
      return { valid: false, error: 'Periods per year must be a positive finite number' }
    }

    return { valid: true }
  }

  /**
   * Format return calculation results for display
   */
  static formatResults(result: ReturnCalculationResult): Record<string, string> {
    const formatPercentage = (value: number, decimals: number = 2): string => {
      if (!Number.isFinite(value)) return 'N/A'
      return `${(value * 100).toFixed(decimals)}%`
    }

    const formatNumber = (value: number, decimals: number = 4): string => {
      if (!Number.isFinite(value)) return 'N/A'
      return value.toFixed(decimals)
    }

    return {
      period: result.period,
      totalReturn: formatPercentage(result.totalReturn),
      annualizedReturn: formatPercentage(result.annualizedReturn),
      volatility: formatPercentage(result.volatility),
      standardDeviation: formatNumber(result.standardDeviation),
      periodCount: result.periodCount.toString(),
      startDate: result.startDate?.toISOString().split('T')[0] || 'N/A',
      endDate: result.endDate?.toISOString().split('T')[0] || 'N/A'
    }
  }
}

export default ReturnCalculationService