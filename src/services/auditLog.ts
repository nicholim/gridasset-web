import { AuditLog, AuditLogAction, UserRole } from '@/types'

export interface AuditLogEntry {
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

export interface AuditLogQuery {
  userId?: string
  userRole?: UserRole
  action?: AuditLogAction
  resource?: string
  success?: boolean
  startDate?: Date
  endDate?: Date
  limit?: number
  offset?: number
}

export class AuditLogService {
  private logs: AuditLog[] = []
  private counter = 0
  async logAction(entry: Omit<AuditLogEntry, 'timestamp'>): Promise<AuditLog> {
    const log: AuditLog = {
      id: `audit-log-${++this.counter}`,
      ...entry,
      timestamp: new Date(),
    }

    this.logs.push(log)
    return log
  }

  async queryLogs(query: AuditLogQuery): Promise<{
    logs: AuditLog[]
    total: number
    hasMore: boolean
  }> {
    const {
      userId,
      userRole,
      action,
      resource,
      success,
      startDate,
      endDate,
      limit = 50,
      offset = 0,
    } = query

    let filtered = this.logs.filter(log => {
      if (userId && log.userId !== userId) return false
      if (userRole && log.userRole !== userRole) return false
      if (action && log.action !== action) return false
      if (resource && log.resource !== resource) return false
      if (typeof success === 'boolean' && log.success !== success) return false
      if (startDate && log.timestamp < startDate) return false
      if (endDate && log.timestamp > endDate) return false
      return true
    })

    filtered = filtered.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())

    const total = filtered.length
    const paginated = filtered.slice(offset, offset + limit)

    return {
      logs: paginated,
      total,
      hasMore: offset + limit < total,
    }
  }

  async logAuth(
    userId: string,
    userEmail: string,
    userRole: UserRole,
    action: 'login' | 'logout' | 'refresh_token' | 'failed_login',
    success: boolean,
    ipAddress?: string,
    userAgent?: string,
    errorMessage?: string
  ): Promise<AuditLog> {
    return this.logAction({
      userId,
      userEmail,
      userRole,
      action: action as AuditLogAction,
      resource: 'authentication',
      success,
      ipAddress,
      userAgent,
      errorMessage,
    })
  }

  async logDataAccess(
    userId: string,
    userEmail: string,
    userRole: UserRole,
    action: 'view' | 'export',
    resource: string,
    resourceId?: string,
    success: boolean = true,
    ipAddress?: string,
    userAgent?: string,
    details?: Record<string, any>
  ): Promise<AuditLog> {
    return this.logAction({
      userId,
      userEmail,
      userRole,
      action: action as AuditLogAction,
      resource,
      resourceId,
      details,
      success,
      ipAddress,
      userAgent,
    })
  }

  async logDataModification(
    userId: string,
    userEmail: string,
    userRole: UserRole,
    action: 'create' | 'update' | 'delete',
    resource: string,
    resourceId?: string,
    details?: Record<string, any>,
    success: boolean = true,
    ipAddress?: string,
    userAgent?: string,
    errorMessage?: string
  ): Promise<AuditLog> {
    return this.logAction({
      userId,
      userEmail,
      userRole,
      action: action as AuditLogAction,
      resource,
      resourceId,
      details,
      success,
      ipAddress,
      userAgent,
      errorMessage,
    })
  }

  async logConfigChange(
    userId: string,
    userEmail: string,
    userRole: UserRole,
    resource: string,
    oldValue: any,
    newValue: any,
    success: boolean = true,
    ipAddress?: string,
    userAgent?: string
  ): Promise<AuditLog> {
    return this.logAction({
      userId,
      userEmail,
      userRole,
      action: 'update',
      resource,
      details: { oldValue, newValue, changeType: 'configuration' },
      success,
      ipAddress,
      userAgent,
    })
  }

  async logSecurityEvent(
    userId: string,
    userEmail: string,
    userRole: UserRole,
    action: string,
    details: Record<string, any>,
    success: boolean,
    ipAddress?: string,
    userAgent?: string,
    errorMessage?: string
  ): Promise<AuditLog> {
    return this.logAction({
      userId,
      userEmail,
      userRole,
      action: action as AuditLogAction,
      resource: 'security',
      details,
      success,
      ipAddress,
      userAgent,
      errorMessage,
    })
  }

  async getAuditStats(timeRange: { startDate: Date; endDate: Date }): Promise<{
    totalActions: number
    successfulActions: number
    failedActions: number
    uniqueUsers: number
    actionsByType: Record<string, number>
    actionsByResource: Record<string, number>
  }> {
    const { startDate, endDate } = timeRange
    const filtered = this.logs.filter(
      log => log.timestamp >= startDate && log.timestamp <= endDate
    )

    const actionsByType: Record<string, number> = {}
    const actionsByResource: Record<string, number> = {}
    const uniqueUserSet = new Set<string>()

    for (const log of filtered) {
      uniqueUserSet.add(log.userId)
      actionsByType[log.action] = (actionsByType[log.action] || 0) + 1
      actionsByResource[log.resource] = (actionsByResource[log.resource] || 0) + 1
    }

    return {
      totalActions: filtered.length,
      successfulActions: filtered.filter(l => l.success).length,
      failedActions: filtered.filter(l => !l.success).length,
      uniqueUsers: uniqueUserSet.size,
      actionsByType,
      actionsByResource,
    }
  }

  async cleanupOldLogs(retentionDays: number = 365): Promise<number> {
    const cutoffDate = new Date()
    cutoffDate.setDate(cutoffDate.getDate() - retentionDays)

    const before = this.logs.length
    const toKeep = this.logs.filter(log => log.timestamp >= cutoffDate)
    const deleted = before - toKeep.length
    this.logs.length = 0
    this.logs.push(...toKeep)
    return deleted
  }

  async exportLogs(query: AuditLogQuery): Promise<string> {
    const { logs } = await this.queryLogs({ ...query, limit: 10000 })

    const headers = [
      'Timestamp',
      'User Email',
      'User Role',
      'Action',
      'Resource',
      'Resource ID',
      'Success',
      'IP Address',
      'User Agent',
      'Error Message',
      'Details',
    ]

    const csvRows = [
      headers.join(','),
      ...logs.map(log =>
        [
          log.timestamp.toISOString(),
          `"${log.userEmail}"`,
          log.userRole,
          log.action,
          log.resource,
          log.resourceId || '',
          log.success.toString(),
          log.ipAddress || '',
          `"${log.userAgent || ''}"`,
          `"${log.errorMessage || ''}"`,
          `"${JSON.stringify(log.details || {})}"`,
        ].join(',')
      ),
    ]

    return csvRows.join('\n')
  }
}

export const auditLogService = new AuditLogService()
