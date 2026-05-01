/**
 * Services Export Index
 */

// Authentication and authorization
export { default as AuthService } from './auth'

// Financial calculations
export { default as RiskMetricsService } from './riskMetricsService'
export { default as ReturnCalculationService } from './returnCalculations'
export { default as PortfolioService } from './portfolio'
export { default as PerformanceAttributionService } from './performanceAttribution'
export { default as ProfitLossService } from './profitLoss'

// Blockchain and external data
export { webSocketService } from './websocket'
export { default as PriceFeedService } from './priceFeed'

// Transaction and fee management
export { feeCalculationService } from './feeCalculation'
export { transactionTrackingService } from './transactionTracking'

// Data export
export { reportGenerationService } from './reportGeneration'
export { csvExportService } from './csvExport'
export { notificationService } from './notification'
export { auditLogService } from './auditLog'

// Types
export type { 
  ReportData, 
  ReportTemplate, 
  ReportSection, 
  ReportStyling 
} from './reportGeneration'

export type { 
  CSVExportOptions, 
  ExportValidationResult 
} from './csvExport'