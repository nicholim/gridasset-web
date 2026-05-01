// Core Data Types for Fund Management Dashboard

export type UserRole = 'fund_manager' | 'investor' | 'admin'

export type TimeRange = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | 'YTD' | 'INCEPTION'

export type ChartType = 'line' | 'candlestick' | 'area'

export type TransactionType = 'buy' | 'sell' | 'swap' | 'deposit' | 'redemption'

export type NotificationType = 'deposit' | 'milestone' | 'drawdown' | 'system' | 'error'

// User Interface
export interface User {
  _id: string
  email: string
  role: UserRole
  createdAt: Date
  lastLogin?: Date
}

export interface LoginCredentials {
  email: string
  password: string
}

export interface AuthToken {
  token: string
  expiresAt: Date
  user: User
}

// Fund Data Models
export interface Fund {
  _id: string
  name: string
  contractAddress: string
  inceptionDate: Date
  managementFee: number // Annual percentage
  performanceFee: number // Percentage of profits
  totalAUM: number
  currentNAV: number
  investorCount: number
  benchmarkId?: string
  metadata?: {
    description?: string
    strategy?: string
    riskLevel?: number
  }
}

export interface Position {
  _id: string
  fundId: string
  symbol: string
  contractAddress?: string
  quantity: number
  costBasis: number
  currentPrice: number
  currentValue: number
  unrealizedPnL: number
  allocationPercentage: number
  lastUpdated: Date
  metadata?: {
    assetClass?: string
    sector?: string
    region?: string
  }
}

export interface Transaction {
  _id: string
  fundId: string
  type: TransactionType
  symbol: string
  quantity: number
  price: number
  value: number
  fees: number
  gasUsed?: number
  blockNumber?: number
  transactionHash?: string
  timestamp: Date
  blockchainData?: {
    network: string
    confirmations: number
    gasPrice: number
  }
}

export interface PerformanceData {
  _id: string
  fundId: string
  date: Date
  nav: number
  totalReturn: number
  dailyReturn: number
  cumulativeReturn: number
  benchmarkReturn?: number
  aum: number
  riskMetrics?: {
    volatility: number
    sharpeRatio: number
    maxDrawdown: number
  }
}

// Risk Metrics
export interface RiskMetrics {
  _id: string
  fundId: string
  timeRange: TimeRange
  calculatedAt: Date
  
  // Return metrics
  totalReturn: number
  annualizedReturn: number
  volatility: number
  
  // Risk-adjusted ratios
  sharpeRatio: number
  sortinoRatio: number
  calmarRatio: number
  treynorRatio: number
  informationRatio: number
  
  // Risk measures
  maxDrawdown: number
  trackingError: number
  beta: number
  alpha: number
  var95: number
  var99: number
  cvar95: number
  cvar99: number
  downsideDeviation: number
  upCaptureRatio: number
  downCaptureRatio: number
}

// Asset Allocation
export interface AllocationData {
  assetClass: string
  percentage: number
  value: number
  positions: Position[]
}

export interface AssetClassAllocation {
  assetClass: string
  percentage: number
  value: number
  count: number
}

// NAV Data
export interface NAVData {
  current: number
  previous: number
  change: number
  changePercent: number
  timestamp: Date
}

// Aggregated Performance
export interface AggregatedPerformance {
  totalReturn: number
  annualizedReturn: number
  volatility: number
  sharpeRatio: number
  maxDrawdown: number
  winRate: number
  bestMonth: number
  worstMonth: number
}

// WebSocket Events
export interface WebSocketEvents {
  'portfolio.nav.update': { fundId: string; nav: number; timestamp: number }
  'portfolio.allocation.update': { fundId: string; allocation: AllocationData[] }
  'price.update': { symbol: string; price: number; timestamp: number }
  'transaction.new': { fundId: string; transaction: Transaction }
  'notification': { userId: string; type: NotificationType; message: string }
}

// API Response Types
export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
  message?: string
}

// Chart Data Types
export interface ChartDataPoint {
  x: Date | string | number
  y: number
}

export interface ChartData {
  labels: string[]
  datasets: {
    label: string
    data: number[]
    borderColor?: string
    backgroundColor?: string
    fill?: boolean
  }[]
}

// Notification Types
export interface Notification {
  id: string
  userId: string
  type: NotificationType
  title: string
  message: string
  read: boolean
  createdAt: Date
}

export interface NotificationPreferences {
  _id: string
  userId: string
  largeDeposits: boolean
  performanceMilestones: boolean
  significantDrawdowns: boolean
  systemAlerts: boolean
  thresholds: {
    largeDepositAmount: number
    drawdownPercentage: number
  }
}

// Risk Alert Types
export type RiskAlertSeverity = 'warning' | 'critical'

export interface RiskThreshold {
  metric: string
  label: string
  warningLevel: number
  criticalLevel: number
  /** true = alert when value exceeds threshold, false = alert when value falls below */
  higherIsBad: boolean
  unit: 'percentage' | 'ratio' | 'index'
  description: string
}

export interface RiskAlert {
  id: string
  productName: string
  vaultAddress: string
  metric: string
  metricLabel: string
  currentValue: number
  threshold: number
  severity: RiskAlertSeverity
  unit: 'percentage' | 'ratio' | 'index'
  description: string
  recommendation: string
  triggeredAt: Date
  acknowledged: boolean
}

// Export and Report Types
export interface ReportConfig {
  fundId: string
  timeRange: TimeRange
  includeCharts: boolean
  includeMetrics: boolean
  includeTransactions: boolean
}

export interface ExportData {
  type: 'pdf' | 'csv'
  data: any
  filename: string
}

// Audit Log Types
export type AuditLogAction = 
  | 'login'
  | 'logout' 
  | 'refresh_token'
  | 'failed_login'
  | 'view'
  | 'create'
  | 'update'
  | 'delete'
  | 'export'
  | 'import'
  | 'approve'
  | 'reject'
  | 'configure'

export interface AuditLog {
  id: string
  userId: string
  userEmail: string
  userRole: UserRole
  action: AuditLogAction
  resource: string
  resourceId?: string
  details?: Record<string, any>
  ipAddress?: string
  userAgent?: string
  success: boolean
  errorMessage?: string
  timestamp: Date
}

// Error Types
export interface AppError {
  code: string
  message: string
  details?: any

}

// Component Props Types
export interface DashboardLayoutProps {
  userRole: UserRole
  fundId: string
  children: React.ReactNode
}

export interface PortfolioOverviewProps {
  fundId: string
  timeRange: TimeRange
}

export interface RiskMetricsProps {
  fundId: string
  timeRange: TimeRange
  benchmarkId?: string
}

export interface PerformanceChartProps {
  data: PerformanceData[]
  chartType: ChartType
  timeRange: TimeRange
}

export interface AssetHoldingsProps {
  fundId: string
  viewType: 'current' | 'historical'
}