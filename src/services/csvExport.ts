/**
 * CSV Export Service
 * 
 * Provides CSV export functionality for transaction history,
 * performance data, and portfolio positions.
 * 
 * Requirements: 6.5
 */

import { Transaction, Position, PerformanceData, RiskMetrics } from '@/types'

export interface CSVExportOptions {
  filename?: string
  delimiter?: string
  includeHeaders?: boolean
  dateFormat?: 'ISO' | 'US' | 'EU'
  download?: boolean
}

export interface ExportValidationResult {
  isValid: boolean
  errors: string[]
  warnings: string[]
  recordCount: number
}

export class CSVExportService {
  private defaultOptions: CSVExportOptions = {
    delimiter: ',',
    includeHeaders: true,
    dateFormat: 'US',
    download: true
  }

  /**
   * Export transactions to CSV
   */
  async exportTransactions(
    transactions: Transaction[],
    options: CSVExportOptions = {}
  ): Promise<string> {
    const opts = { ...this.defaultOptions, ...options }
    
    // Validate data
    const validation = this.validateTransactionData(transactions)
    if (!validation.isValid) {
      throw new Error(`Export validation failed: ${validation.errors.join(', ')}`)
    }

    // Define headers
    const headers = [
      'Date',
      'Time',
      'Type',
      'Symbol',
      'Quantity',
      'Price',
      'Value',
      'Fees',
      'Gas Used',
      'Transaction Hash',
      'Block Number',
      'Network',
      'Confirmations'
    ]

    // Convert data to CSV rows
    const rows = transactions.map(tx => [
      this.formatDate(tx.timestamp, opts.dateFormat!),
      this.formatTime(tx.timestamp),
      tx.type,
      tx.symbol,
      tx.quantity.toString(),
      tx.price.toString(),
      tx.value.toString(),
      tx.fees.toString(),
      tx.gasUsed?.toString() || '',
      tx.transactionHash || '',
      tx.blockNumber?.toString() || '',
      tx.blockchainData?.network || '',
      tx.blockchainData?.confirmations?.toString() || ''
    ])

    // Generate CSV content
    const csvContent = this.generateCSVContent(headers, rows, opts)
    
    // Download if requested
    if (opts.download) {
      const filename = opts.filename || `transactions_${this.getTimestamp()}.csv`
      this.downloadCSV(csvContent, filename)
    }

    return csvContent
  }

  /**
   * Export positions to CSV
   */
  async exportPositions(
    positions: Position[],
    options: CSVExportOptions = {}
  ): Promise<string> {
    const opts = { ...this.defaultOptions, ...options }
    
    // Validate data
    const validation = this.validatePositionData(positions)
    if (!validation.isValid) {
      throw new Error(`Export validation failed: ${validation.errors.join(', ')}`)
    }

    // Define headers
    const headers = [
      'Symbol',
      'Asset Class',
      'Sector',
      'Region',
      'Contract Address',
      'Quantity',
      'Cost Basis',
      'Current Price',
      'Current Value',
      'Unrealized P&L',
      'Unrealized P&L %',
      'Allocation %',
      'Last Updated'
    ]

    // Convert data to CSV rows
    const rows = positions.map(position => {
      const unrealizedPnLPercent = position.costBasis > 0 
        ? ((position.currentPrice - position.costBasis) / position.costBasis) 
        : 0

      return [
        position.symbol,
        position.metadata?.assetClass || '',
        position.metadata?.sector || '',
        position.metadata?.region || '',
        position.contractAddress || '',
        position.quantity.toString(),
        position.costBasis.toString(),
        position.currentPrice.toString(),
        position.currentValue.toString(),
        position.unrealizedPnL.toString(),
        unrealizedPnLPercent.toString(),
        (position.allocationPercentage / 100).toString(),
        this.formatDateTime(position.lastUpdated, opts.dateFormat!)
      ]
    })

    // Generate CSV content
    const csvContent = this.generateCSVContent(headers, rows, opts)
    
    // Download if requested
    if (opts.download) {
      const filename = opts.filename || `positions_${this.getTimestamp()}.csv`
      this.downloadCSV(csvContent, filename)
    }

    return csvContent
  }

  /**
   * Export performance data to CSV
   */
  async exportPerformanceData(
    performanceData: PerformanceData[],
    options: CSVExportOptions = {}
  ): Promise<string> {
    const opts = { ...this.defaultOptions, ...options }
    
    // Validate data
    const validation = this.validatePerformanceData(performanceData)
    if (!validation.isValid) {
      throw new Error(`Export validation failed: ${validation.errors.join(', ')}`)
    }

    // Define headers
    const headers = [
      'Date',
      'NAV',
      'Total Return',
      'Daily Return',
      'Cumulative Return',
      'Volatility',
      'Benchmark Return',
      'Excess Return',
      'AUM'
    ]

    // Convert data to CSV rows
    const rows = performanceData.map(data => [
      this.formatDate(data.date, opts.dateFormat!),
      data.nav.toString(),
      data.totalReturn.toString(),
      data.dailyReturn?.toString() || '',
      data.cumulativeReturn?.toString() || '',
      data.riskMetrics?.volatility?.toString() || '',
      data.benchmarkReturn?.toString() || '',
      (data.benchmarkReturn && data.totalReturn) ? (data.totalReturn - data.benchmarkReturn).toString() : '',
      data.aum?.toString() || '',
      '' // investorCount not available in PerformanceData
    ])

    // Generate CSV content
    const csvContent = this.generateCSVContent(headers, rows, opts)
    
    // Download if requested
    if (opts.download) {
      const filename = opts.filename || `performance_${this.getTimestamp()}.csv`
      this.downloadCSV(csvContent, filename)
    }

    return csvContent
  }

  /**
   * Export risk metrics to CSV
   */
  async exportRiskMetrics(
    riskMetrics: RiskMetrics[],
    options: CSVExportOptions = {}
  ): Promise<string> {
    const opts = { ...this.defaultOptions, ...options }
    
    // Define headers
    const headers = [
      'Date',
      'Time Range',
      'Total Return',
      'Annualized Return',
      'Volatility',
      'Sharpe Ratio',
      'Sortino Ratio',
      'Calmar Ratio',
      'Treynor Ratio',
      'Information Ratio',
      'Max Drawdown',
      'Tracking Error',
      'Beta',
      'Alpha',
      'VaR 95%',
      'VaR 99%',
      'CVaR 95%',
      'CVaR 99%',
      'Downside Deviation',
      'Up Capture Ratio',
      'Down Capture Ratio'
    ]

    // Convert data to CSV rows
    const rows = riskMetrics.map(metrics => [
      this.formatDate(metrics.calculatedAt, opts.dateFormat!),
      metrics.timeRange,
      metrics.totalReturn.toString(),
      metrics.annualizedReturn.toString(),
      metrics.volatility.toString(),
      metrics.sharpeRatio.toString(),
      metrics.sortinoRatio.toString(),
      metrics.calmarRatio.toString(),
      metrics.treynorRatio.toString(),
      metrics.informationRatio.toString(),
      metrics.maxDrawdown.toString(),
      metrics.trackingError.toString(),
      metrics.beta.toString(),
      metrics.alpha.toString(),
      metrics.var95.toString(),
      metrics.var99.toString(),
      metrics.cvar95.toString(),
      metrics.cvar99.toString(),
      metrics.downsideDeviation.toString(),
      metrics.upCaptureRatio.toString(),
      metrics.downCaptureRatio.toString()
    ])

    // Generate CSV content
    const csvContent = this.generateCSVContent(headers, rows, opts)
    
    // Download if requested
    if (opts.download) {
      const filename = opts.filename || `risk_metrics_${this.getTimestamp()}.csv`
      this.downloadCSV(csvContent, filename)
    }

    return csvContent
  }

  /**
   * Export custom data to CSV
   */
  async exportCustomData(
    data: Record<string, any>[],
    headers: string[],
    options: CSVExportOptions = {}
  ): Promise<string> {
    const opts = { ...this.defaultOptions, ...options }
    
    // Convert data to CSV rows
    const rows = data.map(item => 
      headers.map(header => {
        const value = item[header]
        return value !== null && value !== undefined ? String(value) : ''
      })
    )

    // Generate CSV content
    const csvContent = this.generateCSVContent(headers, rows, opts)
    
    // Download if requested
    if (opts.download) {
      const filename = opts.filename || `export_${this.getTimestamp()}.csv`
      this.downloadCSV(csvContent, filename)
    }

    return csvContent
  }

  /**
   * Validate transaction data for export
   */
  private validateTransactionData(transactions: Transaction[]): ExportValidationResult {
    const errors: string[] = []
    const warnings: string[] = []

    if (!transactions || transactions.length === 0) {
      errors.push('No transaction data provided')
      return { isValid: false, errors, warnings, recordCount: 0 }
    }

    // Check for required fields
    transactions.forEach((tx, index) => {
      if (!tx.symbol) {
        errors.push(`Transaction ${index + 1}: Missing symbol`)
      }
      if (!tx.type) {
        errors.push(`Transaction ${index + 1}: Missing transaction type`)
      }
      if (tx.quantity === undefined || tx.quantity === null) {
        errors.push(`Transaction ${index + 1}: Missing quantity`)
      }
      if (tx.price === undefined || tx.price === null) {
        errors.push(`Transaction ${index + 1}: Missing price`)
      }
      if (!tx.timestamp) {
        errors.push(`Transaction ${index + 1}: Missing timestamp`)
      }

      // Warnings for optional fields
      if (!tx.transactionHash && tx.blockNumber) {
        warnings.push(`Transaction ${index + 1}: Block number provided without transaction hash`)
      }
    })

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
      recordCount: transactions.length
    }
  }

  /**
   * Validate position data for export
   */
  private validatePositionData(positions: Position[]): ExportValidationResult {
    const errors: string[] = []
    const warnings: string[] = []

    if (!positions || positions.length === 0) {
      errors.push('No position data provided')
      return { isValid: false, errors, warnings, recordCount: 0 }
    }

    positions.forEach((position, index) => {
      if (!position.symbol) {
        errors.push(`Position ${index + 1}: Missing symbol`)
      }
      if (position.quantity === undefined || position.quantity === null) {
        errors.push(`Position ${index + 1}: Missing quantity`)
      }
      if (position.currentPrice === undefined || position.currentPrice === null) {
        errors.push(`Position ${index + 1}: Missing current price`)
      }
    })

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
      recordCount: positions.length
    }
  }

  /**
   * Validate performance data for export
   */
  private validatePerformanceData(performanceData: PerformanceData[]): ExportValidationResult {
    const errors: string[] = []
    const warnings: string[] = []

    if (!performanceData || performanceData.length === 0) {
      errors.push('No performance data provided')
      return { isValid: false, errors, warnings, recordCount: 0 }
    }

    performanceData.forEach((data, index) => {
      if (!data.date) {
        errors.push(`Performance data ${index + 1}: Missing date`)
      }
      if (data.nav === undefined || data.nav === null) {
        errors.push(`Performance data ${index + 1}: Missing NAV`)
      }
      if (data.totalReturn === undefined || data.totalReturn === null) {
        errors.push(`Performance data ${index + 1}: Missing total return`)
      }
    })

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
      recordCount: performanceData.length
    }
  }

  /**
   * Generate CSV content from headers and rows
   */
  private generateCSVContent(
    headers: string[],
    rows: string[][],
    options: CSVExportOptions
  ): string {
    const { delimiter, includeHeaders } = options
    const lines: string[] = []

    // Add headers if requested
    if (includeHeaders) {
      lines.push(this.escapeCSVRow(headers, delimiter!))
    }

    // Add data rows
    rows.forEach(row => {
      lines.push(this.escapeCSVRow(row, delimiter!))
    })

    return lines.join('\n')
  }

  /**
   * Escape CSV row with proper quoting and delimiter handling
   */
  private escapeCSVRow(row: string[], delimiter: string): string {
    return row.map(field => {
      // Convert to string and handle null/undefined
      const str = field === null || field === undefined ? '' : String(field)
      
      // Quote field if it contains delimiter, quotes, or newlines
      if (str.includes(delimiter) || str.includes('"') || str.includes('\n') || str.includes('\r')) {
        return `"${str.replace(/"/g, '""')}"`
      }
      
      return str
    }).join(delimiter)
  }

  /**
   * Download CSV content as file
   */
  private downloadCSV(content: string, filename: string): void {
    // Create blob with UTF-8 BOM for Excel compatibility
    const BOM = '\uFEFF'
    const blob = new Blob([BOM + content], { type: 'text/csv;charset=utf-8;' })
    
    // Create download link
    const link = document.createElement('a')
    const url = URL.createObjectURL(blob)
    
    link.setAttribute('href', url)
    link.setAttribute('download', filename)
    link.style.visibility = 'hidden'
    
    // Trigger download
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    
    // Clean up
    URL.revokeObjectURL(url)
  }

  /**
   * Format date based on specified format
   */
  private formatDate(date: Date, format: 'ISO' | 'US' | 'EU'): string {
    switch (format) {
      case 'ISO':
        return date.toISOString().split('T')[0]
      case 'EU':
        return date.toLocaleDateString('en-GB')
      case 'US':
      default:
        return date.toLocaleDateString('en-US')
    }
  }

  /**
   * Format time from date
   */
  private formatTime(date: Date): string {
    return date.toLocaleTimeString('en-US', { hour12: false })
  }

  /**
   * Format date and time
   */
  private formatDateTime(date: Date, dateFormat: 'ISO' | 'US' | 'EU'): string {
    return `${this.formatDate(date, dateFormat)} ${this.formatTime(date)}`
  }

  /**
   * Get current timestamp for filenames
   */
  private getTimestamp(): string {
    return new Date().toISOString().replace(/[:.]/g, '-').split('T')[0]
  }

  /**
   * Get export summary statistics
   */
  getExportSummary(data: any[]): {
    recordCount: number
    estimatedFileSize: string
    exportTime: string
  } {
    const recordCount = data.length
    const avgRecordSize = 200 // Estimated bytes per record
    const estimatedBytes = recordCount * avgRecordSize
    
    let estimatedFileSize: string
    if (estimatedBytes < 1024) {
      estimatedFileSize = `${estimatedBytes} B`
    } else if (estimatedBytes < 1024 * 1024) {
      estimatedFileSize = `${(estimatedBytes / 1024).toFixed(1)} KB`
    } else {
      estimatedFileSize = `${(estimatedBytes / (1024 * 1024)).toFixed(1)} MB`
    }

    return {
      recordCount,
      estimatedFileSize,
      exportTime: new Date().toISOString()
    }
  }
}

// Export singleton instance
export const csvExportService = new CSVExportService()