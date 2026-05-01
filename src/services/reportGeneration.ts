/**
 * Report Generation Service
 * 
 * Provides PDF report generation with charts and metrics.
 * Supports customizable report templates and data visualization.
 * 
 * Requirements: 6.4
 */

import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import html2canvas from 'html2canvas'
import { formatCurrency, formatPercentage } from '@/lib/chart-config'
import { RiskMetrics, PerformanceData, Position, Transaction } from '@/types'

export interface ReportData {
  fundName: string
  reportDate: Date
  reportPeriod: {
    startDate: Date
    endDate: Date
  }
  performance: {
    totalReturn: number
    annualizedReturn: number
    volatility: number
    sharpeRatio: number
    maxDrawdown: number
    nav: number
    aum: number
  }
  positions: Position[]
  transactions: Transaction[]
  riskMetrics: RiskMetrics
  benchmarkComparison?: {
    benchmarkName: string
    benchmarkReturn: number
    alpha: number
    beta: number
    trackingError: number
  }
}

export interface ReportTemplate {
  name: string
  sections: ReportSection[]
  styling: ReportStyling
}

export interface ReportSection {
  type: 'header' | 'summary' | 'performance' | 'positions' | 'transactions' | 'risk' | 'charts' | 'footer'
  title?: string
  includeChart?: boolean
  chartType?: 'line' | 'pie' | 'bar'
  data?: any
}

export interface ReportStyling {
  primaryColor: string
  secondaryColor: string
  fontFamily: string
  fontSize: {
    title: number
    heading: number
    body: number
    caption: number
  }
  margins: {
    top: number
    right: number
    bottom: number
    left: number
  }
}

export class ReportGenerationService {
  private defaultTemplate: ReportTemplate = {
    name: 'Standard Performance Report',
    sections: [
      { type: 'header' },
      { type: 'summary' },
      { type: 'performance', includeChart: true, chartType: 'line' },
      { type: 'positions', includeChart: true, chartType: 'pie' },
      { type: 'risk' },
      { type: 'transactions' },
      { type: 'footer' }
    ],
    styling: {
      primaryColor: '#3B82F6',
      secondaryColor: '#10B981',
      fontFamily: 'helvetica',
      fontSize: {
        title: 20,
        heading: 16,
        body: 12,
        caption: 10
      },
      margins: {
        top: 20,
        right: 20,
        bottom: 20,
        left: 20
      }
    }
  }

  /**
   * Generate PDF report with customizable template
   */
  async generatePDFReport(
    data: ReportData,
    template: ReportTemplate = this.defaultTemplate,
    options: {
      filename?: string
      download?: boolean
      includeCharts?: boolean
    } = {}
  ): Promise<jsPDF> {
    const pdf = new jsPDF('p', 'mm', 'a4')
    const { styling } = template
    let currentY = styling.margins.top

    // Set default font
    pdf.setFont(styling.fontFamily)

    // Process each section
    for (const section of template.sections) {
      currentY = await this.renderSection(pdf, section, data, styling, currentY)
      
      // Add page break if needed
      if (currentY > 250) {
        pdf.addPage()
        currentY = styling.margins.top
      }
    }

    // Download or return PDF
    if (options.download !== false) {
      const filename = options.filename || `${data.fundName}_Report_${this.formatDate(data.reportDate)}.pdf`
      pdf.save(filename)
    }

    return pdf
  }

  /**
   * Render individual report section
   */
  private async renderSection(
    pdf: jsPDF,
    section: ReportSection,
    data: ReportData,
    styling: ReportStyling,
    startY: number
  ): Promise<number> {
    let currentY = startY

    switch (section.type) {
      case 'header':
        currentY = this.renderHeader(pdf, data, styling, currentY)
        break
      case 'summary':
        currentY = this.renderSummary(pdf, data, styling, currentY)
        break
      case 'performance':
        currentY = await this.renderPerformance(pdf, data, styling, currentY, section.includeChart)
        break
      case 'positions':
        currentY = await this.renderPositions(pdf, data, styling, currentY, section.includeChart)
        break
      case 'risk':
        currentY = this.renderRiskMetrics(pdf, data, styling, currentY)
        break
      case 'transactions':
        currentY = this.renderTransactions(pdf, data, styling, currentY)
        break
      case 'footer':
        currentY = this.renderFooter(pdf, data, styling, currentY)
        break
    }

    return currentY + 10 // Add spacing between sections
  }

  /**
   * Render report header
   */
  private renderHeader(pdf: jsPDF, data: ReportData, styling: ReportStyling, startY: number): number {
    let currentY = startY

    // Title
    pdf.setFontSize(styling.fontSize.title)
    pdf.setTextColor(styling.primaryColor)
    pdf.text('Fund Performance Report', styling.margins.left, currentY)
    currentY += 10

    // Fund name
    pdf.setFontSize(styling.fontSize.heading)
    pdf.setTextColor('#000000')
    pdf.text(data.fundName, styling.margins.left, currentY)
    currentY += 8

    // Report period
    pdf.setFontSize(styling.fontSize.body)
    pdf.setTextColor('#666666')
    const periodText = `Report Period: ${this.formatDate(data.reportPeriod.startDate)} - ${this.formatDate(data.reportPeriod.endDate)}`
    pdf.text(periodText, styling.margins.left, currentY)
    currentY += 6

    // Generated date
    const generatedText = `Generated: ${this.formatDate(data.reportDate)}`
    pdf.text(generatedText, styling.margins.left, currentY)
    currentY += 10

    // Add horizontal line
    pdf.setDrawColor(styling.primaryColor)
    pdf.line(styling.margins.left, currentY, 190, currentY)
    currentY += 5

    return currentY
  }

  /**
   * Render performance summary
   */
  private renderSummary(pdf: jsPDF, data: ReportData, styling: ReportStyling, startY: number): number {
    let currentY = startY

    // Section title
    pdf.setFontSize(styling.fontSize.heading)
    pdf.setTextColor('#000000')
    pdf.text('Performance Summary', styling.margins.left, currentY)
    currentY += 10

    // Key metrics in two columns
    const leftColumn = styling.margins.left
    const rightColumn = 110
    const lineHeight = 6

    pdf.setFontSize(styling.fontSize.body)

    // Left column
    pdf.setTextColor('#333333')
    pdf.text('Total Return:', leftColumn, currentY)
    pdf.setTextColor(data.performance.totalReturn >= 0 ? '#10B981' : '#EF4444')
    pdf.text(formatPercentage(data.performance.totalReturn), leftColumn + 40, currentY)

    pdf.setTextColor('#333333')
    pdf.text('Annualized Return:', leftColumn, currentY + lineHeight)
    pdf.setTextColor(data.performance.annualizedReturn >= 0 ? '#10B981' : '#EF4444')
    pdf.text(formatPercentage(data.performance.annualizedReturn), leftColumn + 40, currentY + lineHeight)

    pdf.setTextColor('#333333')
    pdf.text('Volatility:', leftColumn, currentY + lineHeight * 2)
    pdf.setTextColor('#000000')
    pdf.text(formatPercentage(data.performance.volatility), leftColumn + 40, currentY + lineHeight * 2)

    // Right column
    pdf.setTextColor('#333333')
    pdf.text('Sharpe Ratio:', rightColumn, currentY)
    pdf.setTextColor('#000000')
    pdf.text(data.performance.sharpeRatio.toFixed(2), rightColumn + 40, currentY)

    pdf.text('Max Drawdown:', rightColumn, currentY + lineHeight)
    pdf.setTextColor('#EF4444')
    pdf.text(formatPercentage(data.performance.maxDrawdown), rightColumn + 40, currentY + lineHeight)

    pdf.setTextColor('#333333')
    pdf.text('Current NAV:', rightColumn, currentY + lineHeight * 2)
    pdf.setTextColor('#000000')
    pdf.text(formatCurrency(data.performance.nav), rightColumn + 40, currentY + lineHeight * 2)

    currentY += lineHeight * 3 + 5

    // AUM
    pdf.setFontSize(styling.fontSize.heading)
    pdf.setTextColor('#333333')
    pdf.text('Assets Under Management:', leftColumn, currentY)
    pdf.setTextColor(styling.primaryColor)
    pdf.text(formatCurrency(data.performance.aum), leftColumn + 60, currentY)

    return currentY + 10
  }

  /**
   * Render performance section with optional chart
   */
  private async renderPerformance(
    pdf: jsPDF,
    data: ReportData,
    styling: ReportStyling,
    startY: number,
    includeChart: boolean = false
  ): Promise<number> {
    let currentY = startY

    // Section title
    pdf.setFontSize(styling.fontSize.heading)
    pdf.setTextColor('#000000')
    pdf.text('Performance Analysis', styling.margins.left, currentY)
    currentY += 10

    // Benchmark comparison if available
    if (data.benchmarkComparison) {
      const benchmark = data.benchmarkComparison
      
      pdf.setFontSize(styling.fontSize.body)
      pdf.setTextColor('#333333')
      pdf.text(`vs ${benchmark.benchmarkName}:`, styling.margins.left, currentY)
      currentY += 6

      const leftCol = styling.margins.left + 10
      pdf.text('Alpha:', leftCol, currentY)
      pdf.setTextColor(benchmark.alpha >= 0 ? '#10B981' : '#EF4444')
      pdf.text(formatPercentage(benchmark.alpha), leftCol + 30, currentY)

      pdf.setTextColor('#333333')
      pdf.text('Beta:', leftCol + 80, currentY)
      pdf.setTextColor('#000000')
      pdf.text(benchmark.beta.toFixed(2), leftCol + 100, currentY)

      currentY += 6
      pdf.setTextColor('#333333')
      pdf.text('Tracking Error:', leftCol, currentY)
      pdf.setTextColor('#000000')
      pdf.text(formatPercentage(benchmark.trackingError), leftCol + 30, currentY)

      currentY += 10
    }

    // Chart placeholder (would integrate with actual chart rendering)
    if (includeChart) {
      pdf.setFontSize(styling.fontSize.caption)
      pdf.setTextColor('#666666')
      pdf.text('[Performance Chart would be rendered here]', styling.margins.left, currentY)
      currentY += 30 // Space for chart
    }

    return currentY
  }

  /**
   * Render positions section with optional chart
   */
  private async renderPositions(
    pdf: jsPDF,
    data: ReportData,
    styling: ReportStyling,
    startY: number,
    includeChart: boolean = false
  ): Promise<number> {
    let currentY = startY

    // Section title
    pdf.setFontSize(styling.fontSize.heading)
    pdf.setTextColor('#000000')
    pdf.text('Portfolio Holdings', styling.margins.left, currentY)
    currentY += 10

    // Positions table
    const tableData = data.positions.slice(0, 10).map(position => [
      position.symbol,
      position.quantity.toLocaleString(undefined, { maximumFractionDigits: 4 }),
      formatCurrency(position.currentPrice),
      formatCurrency(position.currentValue),
      formatPercentage(position.allocationPercentage / 100),
      formatCurrency(position.unrealizedPnL)
    ])

    autoTable(pdf, {
      startY: currentY,
      head: [['Asset', 'Quantity', 'Price', 'Value', 'Allocation', 'P&L']],
      body: tableData,
      theme: 'grid',
      headStyles: {
        fillColor: styling.primaryColor,
        textColor: '#FFFFFF',
        fontSize: styling.fontSize.body
      },
      bodyStyles: {
        fontSize: styling.fontSize.body - 1
      },
      columnStyles: {
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' }
      }
    })

    currentY = (pdf as any).lastAutoTable.finalY + 10

    // Chart placeholder
    if (includeChart) {
      pdf.setFontSize(styling.fontSize.caption)
      pdf.setTextColor('#666666')
      pdf.text('[Asset Allocation Chart would be rendered here]', styling.margins.left, currentY)
      currentY += 30
    }

    return currentY
  }

  /**
   * Render risk metrics section
   */
  private renderRiskMetrics(pdf: jsPDF, data: ReportData, styling: ReportStyling, startY: number): number {
    let currentY = startY

    // Section title
    pdf.setFontSize(styling.fontSize.heading)
    pdf.setTextColor('#000000')
    pdf.text('Risk Analysis', styling.margins.left, currentY)
    currentY += 10

    const metrics = data.riskMetrics
    const leftCol = styling.margins.left
    const rightCol = 110
    const lineHeight = 6

    pdf.setFontSize(styling.fontSize.body)
    pdf.setTextColor('#333333')

    // Left column
    pdf.text('Sortino Ratio:', leftCol, currentY)
    pdf.setTextColor('#000000')
    pdf.text(metrics.sortinoRatio.toFixed(2), leftCol + 40, currentY)

    pdf.setTextColor('#333333')
    pdf.text('Calmar Ratio:', leftCol, currentY + lineHeight)
    pdf.setTextColor('#000000')
    pdf.text(metrics.calmarRatio.toFixed(2), leftCol + 40, currentY + lineHeight)

    pdf.setTextColor('#333333')
    pdf.text('VaR (95%):', leftCol, currentY + lineHeight * 2)
    pdf.setTextColor('#EF4444')
    pdf.text(formatPercentage(metrics.var95), leftCol + 40, currentY + lineHeight * 2)

    // Right column
    pdf.setTextColor('#333333')
    pdf.text('CVaR (95%):', rightCol, currentY)
    pdf.setTextColor('#EF4444')
    pdf.text(formatPercentage(metrics.cvar95), rightCol + 40, currentY)

    pdf.setTextColor('#333333')
    pdf.text('Up Capture:', rightCol, currentY + lineHeight)
    pdf.setTextColor('#10B981')
    pdf.text(formatPercentage(metrics.upCaptureRatio), rightCol + 40, currentY + lineHeight)

    pdf.text('Down Capture:', rightCol, currentY + lineHeight * 2)
    pdf.setTextColor('#EF4444')
    pdf.text(formatPercentage(metrics.downCaptureRatio), rightCol + 40, currentY + lineHeight * 2)

    return currentY + lineHeight * 3 + 5
  }

  /**
   * Render recent transactions
   */
  private renderTransactions(pdf: jsPDF, data: ReportData, styling: ReportStyling, startY: number): number {
    let currentY = startY

    // Section title
    pdf.setFontSize(styling.fontSize.heading)
    pdf.setTextColor('#000000')
    pdf.text('Recent Transactions', styling.margins.left, currentY)
    currentY += 10

    // Recent transactions table (last 10)
    const recentTransactions = data.transactions
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 10)

    const tableData = recentTransactions.map(tx => [
      this.formatDate(tx.timestamp),
      tx.type.toUpperCase(),
      tx.symbol,
      tx.quantity.toLocaleString(undefined, { maximumFractionDigits: 4 }),
      formatCurrency(tx.price),
      formatCurrency(tx.value)
    ])

    autoTable(pdf, {
      startY: currentY,
      head: [['Date', 'Type', 'Asset', 'Quantity', 'Price', 'Value']],
      body: tableData,
      theme: 'grid',
      headStyles: {
        fillColor: styling.secondaryColor,
        textColor: '#FFFFFF',
        fontSize: styling.fontSize.body
      },
      bodyStyles: {
        fontSize: styling.fontSize.body - 1
      },
      columnStyles: {
        4: { halign: 'right' },
        5: { halign: 'right' }
      }
    })

    return (pdf as any).lastAutoTable.finalY + 10
  }

  /**
   * Render report footer
   */
  private renderFooter(pdf: jsPDF, data: ReportData, styling: ReportStyling, startY: number): number {
    const pageHeight = pdf.internal.pageSize.height
    const footerY = pageHeight - styling.margins.bottom

    pdf.setFontSize(styling.fontSize.caption)
    pdf.setTextColor('#666666')
    
    // Disclaimer
    const disclaimer = 'This report is for informational purposes only and does not constitute investment advice.'
    pdf.text(disclaimer, styling.margins.left, footerY - 10)
    
    // Page number
    const pageNum = `Page ${pdf.getCurrentPageInfo().pageNumber}`
    pdf.text(pageNum, 190 - pdf.getTextWidth(pageNum), footerY - 10)

    return footerY
  }

  /**
   * Create custom report template
   */
  createCustomTemplate(
    name: string,
    sections: ReportSection[],
    styling?: Partial<ReportStyling>
  ): ReportTemplate {
    return {
      name,
      sections,
      styling: {
        ...this.defaultTemplate.styling,
        ...styling
      }
    }
  }

  /**
   * Get available report templates
   */
  getAvailableTemplates(): ReportTemplate[] {
    return [
      this.defaultTemplate,
      this.createCustomTemplate(
        'Executive Summary',
        [
          { type: 'header' },
          { type: 'summary' },
          { type: 'performance', includeChart: true },
          { type: 'risk' },
          { type: 'footer' }
        ]
      ),
      this.createCustomTemplate(
        'Detailed Analysis',
        [
          { type: 'header' },
          { type: 'summary' },
          { type: 'performance', includeChart: true },
          { type: 'positions', includeChart: true },
          { type: 'risk' },
          { type: 'transactions' },
          { type: 'footer' }
        ]
      )
    ]
  }

  /**
   * Format date for display
   */
  private formatDate(date: Date): string {
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    })
  }
}

// Export singleton instance
export const reportGenerationService = new ReportGenerationService()