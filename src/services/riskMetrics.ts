/**
 * Risk Metrics Calculation Service
 * 
 * This service implements comprehensive financial risk metrics calculations
 * according to standard financial formulas. All functions handle edge cases
 * and return NaN for invalid inputs to maintain mathematical correctness.
 * 
 * Requirements: 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.12, 3.13, 3.14, 3.15, 3.16
 */

/**
 * Statistical utility functions
 */

/**
 * Calculate the mean (average) of an array of numbers
 */
export function calculateMean(values: number[]): number {
  if (values.length === 0) return NaN
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

/**
 * Calculate the standard deviation of an array of numbers
 */
export function calculateStandardDeviation(values: number[]): number {
  if (values.length <= 1) return NaN
  
  const mean = calculateMean(values)
  if (!Number.isFinite(mean)) return NaN
  
  const squaredDifferences = values.map(value => Math.pow(value - mean, 2))
  const variance = calculateMean(squaredDifferences)
  
  return Math.sqrt(variance)
}

/**
 * Calculate covariance between two arrays of numbers
 */
export function calculateCovariance(x: number[], y: number[]): number {
  if (x.length !== y.length || x.length === 0) return NaN
  
  const meanX = calculateMean(x)
  const meanY = calculateMean(y)
  
  if (!Number.isFinite(meanX) || !Number.isFinite(meanY)) return NaN
  
  const covariance = x.reduce((sum, xi, i) => {
    return sum + (xi - meanX) * (y[i] - meanY)
  }, 0) / (x.length - 1)
  
  return covariance
}

/**
 * Calculate correlation coefficient between two arrays
 */
export function calculateCorrelation(x: number[], y: number[]): number {
  const covariance = calculateCovariance(x, y)
  const stdX = calculateStandardDeviation(x)
  const stdY = calculateStandardDeviation(y)
  
  if (!Number.isFinite(covariance) || !Number.isFinite(stdX) || !Number.isFinite(stdY) || stdX === 0 || stdY === 0) {
    return NaN
  }
  
  return covariance / (stdX * stdY)
}

/**
 * Sort array and return value at given percentile (0-100)
 */
export function calculatePercentile(values: number[], percentile: number): number {
  if (values.length === 0 || percentile < 0 || percentile > 100) return NaN
  
  const sorted = [...values].sort((a, b) => a - b)
  const index = (percentile / 100) * (sorted.length - 1)
  
  if (Number.isInteger(index)) {
    return sorted[index]
  } else {
    const lower = Math.floor(index)
    const upper = Math.ceil(index)
    const weight = index - lower
    return sorted[lower] * (1 - weight) + sorted[upper] * weight
  }
}

/**
 * Risk-Adjusted Return Ratios
 */

/**
 * Calculate Sharpe Ratio
 * Formula: (Portfolio Return - Risk-Free Rate) / Portfolio Volatility
 * 
 * @param returns Array of portfolio returns (as decimals, e.g., 0.05 for 5%)
 * @param riskFreeRate Risk-free rate (as decimal, e.g., 0.02 for 2%)
 * @returns Sharpe ratio
 */
export function calculateSharpeRatio(returns: number[], riskFreeRate: number): number {
  if (returns.length === 0 || !Number.isFinite(riskFreeRate)) return NaN
  
  const portfolioReturn = calculateMean(returns)
  const volatility = calculateStandardDeviation(returns)
  
  if (!Number.isFinite(portfolioReturn) || !Number.isFinite(volatility) || volatility === 0) {
    return NaN
  }
  
  return (portfolioReturn - riskFreeRate) / volatility
}

/**
 * Calculate Sortino Ratio
 * Formula: (Portfolio Return - Target Return) / Downside Deviation
 * 
 * @param returns Array of portfolio returns
 * @param targetReturn Target return (typically risk-free rate or minimum acceptable return)
 * @returns Sortino ratio
 */
export function calculateSortinoRatio(returns: number[], targetReturn: number): number {
  if (returns.length === 0 || !Number.isFinite(targetReturn)) return NaN
  
  const portfolioReturn = calculateMean(returns)
  const downsideDeviation = calculateDownsideDeviation(returns, targetReturn)
  
  if (!Number.isFinite(portfolioReturn) || !Number.isFinite(downsideDeviation) || downsideDeviation === 0) {
    return NaN
  }
  
  return (portfolioReturn - targetReturn) / downsideDeviation
}

/**
 * Calculate Information Ratio
 * Formula: (Portfolio Return - Benchmark Return) / Tracking Error
 * 
 * @param portfolioReturns Array of portfolio returns
 * @param benchmarkReturns Array of benchmark returns
 * @returns Information ratio
 */
export function calculateInformationRatio(portfolioReturns: number[], benchmarkReturns: number[]): number {
  if (portfolioReturns.length !== benchmarkReturns.length || portfolioReturns.length === 0) {
    return NaN
  }
  
  const activeReturns = portfolioReturns.map((ret, i) => ret - benchmarkReturns[i])
  const activeReturn = calculateMean(activeReturns)
  const trackingError = calculateStandardDeviation(activeReturns)
  
  if (!Number.isFinite(activeReturn) || !Number.isFinite(trackingError) || trackingError === 0) {
    return NaN
  }
  
  return activeReturn / trackingError
}

/**
 * Calculate Calmar Ratio
 * Formula: Annualized Return / Maximum Drawdown (absolute value)
 * 
 * @param returns Array of portfolio returns
 * @param periodsPerYear Number of periods per year (252 for daily, 12 for monthly, etc.)
 * @returns Calmar ratio
 */
export function calculateCalmarRatio(returns: number[], periodsPerYear: number = 252): number {
  if (returns.length === 0 || !Number.isFinite(periodsPerYear) || periodsPerYear <= 0) {
    return NaN
  }
  
  const annualizedReturn = calculateAnnualizedReturn(returns, periodsPerYear)
  const maxDrawdown = calculateMaxDrawdown(returns)
  
  if (!Number.isFinite(annualizedReturn) || !Number.isFinite(maxDrawdown) || maxDrawdown === 0) {
    return NaN
  }
  
  return annualizedReturn / Math.abs(maxDrawdown)
}

/**
 * Calculate Treynor Ratio
 * Formula: (Portfolio Return - Risk-Free Rate) / Beta
 * 
 * @param portfolioReturns Array of portfolio returns
 * @param marketReturns Array of market returns
 * @param riskFreeRate Risk-free rate
 * @returns Treynor ratio
 */
export function calculateTreynorRatio(portfolioReturns: number[], marketReturns: number[], riskFreeRate: number): number {
  if (portfolioReturns.length !== marketReturns.length || portfolioReturns.length === 0 || !Number.isFinite(riskFreeRate)) {
    return NaN
  }
  
  const portfolioReturn = calculateMean(portfolioReturns)
  const beta = calculateBeta(portfolioReturns, marketReturns)
  
  if (!Number.isFinite(portfolioReturn) || !Number.isFinite(beta) || beta === 0) {
    return NaN
  }
  
  return (portfolioReturn - riskFreeRate) / beta
}

/**
 * Risk Measures
 */

/**
 * Calculate Tracking Error
 * Formula: Standard deviation of (Portfolio Returns - Benchmark Returns)
 * 
 * @param portfolioReturns Array of portfolio returns
 * @param benchmarkReturns Array of benchmark returns
 * @returns Tracking error
 */
export function calculateTrackingError(portfolioReturns: number[], benchmarkReturns: number[]): number {
  if (portfolioReturns.length !== benchmarkReturns.length || portfolioReturns.length === 0) {
    return NaN
  }
  
  const activeReturns = portfolioReturns.map((ret, i) => ret - benchmarkReturns[i])
  return calculateStandardDeviation(activeReturns)
}

/**
 * Calculate Beta
 * Formula: Covariance(Portfolio, Market) / Variance(Market)
 * 
 * @param portfolioReturns Array of portfolio returns
 * @param marketReturns Array of market returns
 * @returns Beta coefficient
 */
export function calculateBeta(portfolioReturns: number[], marketReturns: number[]): number {
  if (portfolioReturns.length !== marketReturns.length || portfolioReturns.length === 0) {
    return NaN
  }
  
  const covariance = calculateCovariance(portfolioReturns, marketReturns)
  const marketVariance = Math.pow(calculateStandardDeviation(marketReturns), 2)
  
  if (!Number.isFinite(covariance) || !Number.isFinite(marketVariance) || marketVariance === 0) {
    return NaN
  }
  
  return covariance / marketVariance
}

/**
 * Calculate Alpha
 * Formula: Portfolio Return - (Risk-Free Rate + Beta * (Market Return - Risk-Free Rate))
 * 
 * @param portfolioReturns Array of portfolio returns
 * @param marketReturns Array of market returns
 * @param riskFreeRate Risk-free rate
 * @returns Alpha
 */
export function calculateAlpha(portfolioReturns: number[], marketReturns: number[], riskFreeRate: number): number {
  if (portfolioReturns.length !== marketReturns.length || portfolioReturns.length === 0 || !Number.isFinite(riskFreeRate)) {
    return NaN
  }
  
  const portfolioReturn = calculateMean(portfolioReturns)
  const marketReturn = calculateMean(marketReturns)
  const beta = calculateBeta(portfolioReturns, marketReturns)
  
  if (!Number.isFinite(portfolioReturn) || !Number.isFinite(marketReturn) || !Number.isFinite(beta)) {
    return NaN
  }
  
  return portfolioReturn - (riskFreeRate + beta * (marketReturn - riskFreeRate))
}

/**
 * Calculate Maximum Drawdown
 * Formula: (Trough Value - Peak Value) / Peak Value
 * 
 * @param returns Array of returns to calculate cumulative values from
 * @returns Maximum drawdown (negative value)
 */
export function calculateMaxDrawdown(returns: number[]): number {
  if (returns.length === 0) return NaN
  
  // Convert returns to cumulative values starting from 1
  const cumulativeValues = [1]
  for (let i = 0; i < returns.length; i++) {
    cumulativeValues.push(cumulativeValues[i] * (1 + returns[i]))
  }
  
  let maxDrawdown = 0
  let peak = cumulativeValues[0]
  
  for (let i = 1; i < cumulativeValues.length; i++) {
    if (cumulativeValues[i] > peak) {
      peak = cumulativeValues[i]
    }
    
    const drawdown = (cumulativeValues[i] - peak) / peak
    if (drawdown < maxDrawdown) {
      maxDrawdown = drawdown
    }
  }
  
  return maxDrawdown
}

/**
 * Calculate Value at Risk (VaR)
 * Formula: Percentile of returns distribution
 * 
 * @param returns Array of returns
 * @param confidenceLevel Confidence level (e.g., 0.95 for 95%)
 * @returns VaR (negative value representing potential loss)
 */
export function calculateVaR(returns: number[], confidenceLevel: number): number {
  if (returns.length === 0 || confidenceLevel <= 0 || confidenceLevel >= 1) {
    return NaN
  }
  
  const percentile = (1 - confidenceLevel) * 100
  return calculatePercentile(returns, percentile)
}

/**
 * Calculate Conditional Value at Risk (CVaR)
 * Formula: Expected value of returns below VaR threshold
 * 
 * @param returns Array of returns
 * @param confidenceLevel Confidence level (e.g., 0.95 for 95%)
 * @returns CVaR (negative value representing expected loss beyond VaR)
 */
export function calculateCVaR(returns: number[], confidenceLevel: number): number {
  if (returns.length === 0 || confidenceLevel <= 0 || confidenceLevel >= 1) {
    return NaN
  }
  
  const varValue = calculateVaR(returns, confidenceLevel)
  if (!Number.isFinite(varValue)) return NaN
  
  const belowVaR = returns.filter(ret => ret <= varValue)
  if (belowVaR.length === 0) return varValue
  
  return calculateMean(belowVaR)
}

/**
 * Calculate Downside Deviation
 * Formula: Standard deviation of returns below target return
 * 
 * @param returns Array of returns
 * @param targetReturn Target return threshold
 * @returns Downside deviation
 */
export function calculateDownsideDeviation(returns: number[], targetReturn: number): number {
  if (returns.length === 0 || !Number.isFinite(targetReturn)) return NaN
  
  const downsideReturns = returns.filter(ret => ret < targetReturn)
  if (downsideReturns.length === 0) return 0
  
  const downsideVariance = downsideReturns.reduce((sum, ret) => {
    return sum + Math.pow(ret - targetReturn, 2)
  }, 0) / downsideReturns.length
  
  return Math.sqrt(downsideVariance)
}

/**
 * Capture Ratios
 */

/**
 * Calculate Up Capture Ratio
 * Formula: Average portfolio return in up markets / Average benchmark return in up markets
 * 
 * @param portfolioReturns Array of portfolio returns
 * @param benchmarkReturns Array of benchmark returns
 * @returns Up capture ratio
 */
export function calculateUpCaptureRatio(portfolioReturns: number[], benchmarkReturns: number[]): number {
  if (portfolioReturns.length !== benchmarkReturns.length || portfolioReturns.length === 0) {
    return NaN
  }
  
  const upMarkets = benchmarkReturns
    .map((benchRet, i) => ({ portfolio: portfolioReturns[i], benchmark: benchRet }))
    .filter(pair => pair.benchmark > 0)
  
  if (upMarkets.length === 0) return NaN
  
  const avgPortfolioUpReturn = calculateMean(upMarkets.map(pair => pair.portfolio))
  const avgBenchmarkUpReturn = calculateMean(upMarkets.map(pair => pair.benchmark))
  
  if (!Number.isFinite(avgPortfolioUpReturn) || !Number.isFinite(avgBenchmarkUpReturn) || avgBenchmarkUpReturn === 0) {
    return NaN
  }
  
  return avgPortfolioUpReturn / avgBenchmarkUpReturn
}

/**
 * Calculate Down Capture Ratio
 * Formula: Average portfolio return in down markets / Average benchmark return in down markets
 * 
 * @param portfolioReturns Array of portfolio returns
 * @param benchmarkReturns Array of benchmark returns
 * @returns Down capture ratio
 */
export function calculateDownCaptureRatio(portfolioReturns: number[], benchmarkReturns: number[]): number {
  if (portfolioReturns.length !== benchmarkReturns.length || portfolioReturns.length === 0) {
    return NaN
  }
  
  const downMarkets = benchmarkReturns
    .map((benchRet, i) => ({ portfolio: portfolioReturns[i], benchmark: benchRet }))
    .filter(pair => pair.benchmark < 0)
  
  if (downMarkets.length === 0) return NaN
  
  const avgPortfolioDownReturn = calculateMean(downMarkets.map(pair => pair.portfolio))
  const avgBenchmarkDownReturn = calculateMean(downMarkets.map(pair => pair.benchmark))
  
  if (!Number.isFinite(avgPortfolioDownReturn) || !Number.isFinite(avgBenchmarkDownReturn) || avgBenchmarkDownReturn === 0) {
    return NaN
  }
  
  return avgPortfolioDownReturn / avgBenchmarkDownReturn
}

/**
 * Additional Utility Functions
 */

/**
 * Calculate annualized return from periodic returns
 * 
 * @param returns Array of periodic returns
 * @param periodsPerYear Number of periods per year
 * @returns Annualized return
 */
export function calculateAnnualizedReturn(returns: number[], periodsPerYear: number = 252): number {
  if (returns.length === 0 || !Number.isFinite(periodsPerYear) || periodsPerYear <= 0) {
    return NaN
  }
  
  const totalReturn = returns.reduce((product, ret) => product * (1 + ret), 1)
  const periods = returns.length
  
  if (totalReturn <= 0 || periods === 0) return NaN
  
  return Math.pow(totalReturn, periodsPerYear / periods) - 1
}

/**
 * Calculate volatility (annualized standard deviation)
 * 
 * @param returns Array of periodic returns
 * @param periodsPerYear Number of periods per year
 * @returns Annualized volatility
 */
export function calculateVolatility(returns: number[], periodsPerYear: number = 252): number {
  if (returns.length === 0 || !Number.isFinite(periodsPerYear) || periodsPerYear <= 0) {
    return NaN
  }
  
  const stdDev = calculateStandardDeviation(returns)
  if (!Number.isFinite(stdDev)) return NaN
  
  return stdDev * Math.sqrt(periodsPerYear)
}

/**
 * Calculate total return from array of periodic returns
 * 
 * @param returns Array of periodic returns
 * @returns Total return
 */
export function calculateTotalReturn(returns: number[]): number {
  if (returns.length === 0) return NaN
  
  return returns.reduce((product, ret) => product * (1 + ret), 1) - 1
}