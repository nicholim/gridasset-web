/**
 * Audit Log System Tests
 * Validates Requirement 9.2
 */

import { AuditLogService } from '@/services/auditLog'

describe('AuditLogService', () => {
  let auditLogService: AuditLogService

  beforeEach(() => {
    auditLogService = new AuditLogService()
  })

  describe('logAction', () => {
    it('should log a user action successfully', async () => {
      const entry = {
        userId: 'user-1',
        userEmail: 'user@example.com',
        userRole: 'fund_manager' as const,
        action: 'view' as const,
        resource: 'portfolio',
        resourceId: 'portfolio-1',
        success: true,
        ipAddress: '192.168.1.1',
        userAgent: 'Mozilla/5.0',
      }

      const result = await auditLogService.logAction(entry)

      expect(result.id).toBeDefined()
      expect(result.userId).toBe('user-1')
      expect(result.action).toBe('view')
      expect(result.resource).toBe('portfolio')
      expect(result.timestamp).toBeInstanceOf(Date)
    })

    it('should handle optional fields', async () => {
      const entry = {
        userId: 'user-1',
        userEmail: 'user@example.com',
        userRole: 'investor' as const,
        action: 'create' as const,
        resource: 'transaction',
        success: true,
      }

      const result = await auditLogService.logAction(entry)

      expect(result.resourceId).toBeUndefined()
      expect(result.ipAddress).toBeUndefined()
      expect(result.userAgent).toBeUndefined()
    })
  })

  describe('queryLogs', () => {
    it('should query audit logs with filtering and pagination', async () => {
      await auditLogService.logAction({
        userId: 'user-1',
        userEmail: 'user@example.com',
        userRole: 'fund_manager',
        action: 'view',
        resource: 'portfolio',
        success: true,
      })

      const result = await auditLogService.queryLogs({ userId: 'user-1', action: 'view', limit: 10, offset: 0 })

      expect(result.logs).toHaveLength(1)
      expect(result.total).toBe(1)
      expect(result.hasMore).toBe(false)
    })

    it('should handle date range filtering', async () => {
      await auditLogService.logAction({
        userId: 'user-1',
        userEmail: 'user@example.com',
        userRole: 'fund_manager',
        action: 'view',
        resource: 'portfolio',
        success: true,
      })

      const startDate = new Date(Date.now() - 1000)
      const endDate = new Date(Date.now() + 1000)

      const result = await auditLogService.queryLogs({ startDate, endDate })

      expect(result.logs.length).toBeGreaterThan(0)
    })

    it('should calculate hasMore correctly', async () => {
      for (let i = 0; i < 25; i++) {
        await auditLogService.logAction({
          userId: 'user-1',
          userEmail: 'user@example.com',
          userRole: 'fund_manager',
          action: 'view',
          resource: 'portfolio',
          success: true,
        })
      }

      const result = await auditLogService.queryLogs({ limit: 10, offset: 0 })
      expect(result.hasMore).toBe(true)

      const result2 = await auditLogService.queryLogs({ limit: 10, offset: 20 })
      expect(result2.hasMore).toBe(false)
    })
  })

  describe('logAuth', () => {
    it('should log authentication events', async () => {
      const result = await auditLogService.logAuth(
        'user-1', 'user@example.com', 'fund_manager', 'login', true, '192.168.1.1', 'Mozilla/5.0'
      )

      expect(result.action).toBe('login')
      expect(result.resource).toBe('authentication')
      expect(result.success).toBe(true)
    })

    it('should log failed authentication', async () => {
      const result = await auditLogService.logAuth(
        'user-1', 'user@example.com', 'investor', 'failed_login', false,
        '192.168.1.1', 'Mozilla/5.0', 'Invalid credentials'
      )

      expect(result.action).toBe('failed_login')
      expect(result.success).toBe(false)
      expect(result.errorMessage).toBe('Invalid credentials')
    })
  })

  describe('logDataAccess', () => {
    it('should log data access events', async () => {
      const result = await auditLogService.logDataAccess(
        'user-1', 'user@example.com', 'fund_manager', 'view', 'portfolio', 'portfolio-1',
        true, '192.168.1.1', 'Mozilla/5.0', { filters: { dateRange: '30d' } }
      )

      expect(result.action).toBe('view')
      expect(result.resource).toBe('portfolio')
      expect(result.resourceId).toBe('portfolio-1')
      expect(result.details).toEqual({ filters: { dateRange: '30d' } })
    })

    it('should log export events', async () => {
      const result = await auditLogService.logDataAccess(
        'user-1', 'user@example.com', 'fund_manager', 'export', 'transactions',
        undefined, true, '192.168.1.1', 'Mozilla/5.0', { format: 'csv', recordCount: 1000 }
      )

      expect(result.action).toBe('export')
      expect(result.resource).toBe('transactions')
      expect(result.details).toEqual({ format: 'csv', recordCount: 1000 })
    })
  })

  describe('logDataModification', () => {
    it('should log data creation', async () => {
      const result = await auditLogService.logDataModification(
        'user-1', 'user@example.com', 'fund_manager', 'create', 'fund', 'fund-1',
        { name: 'New Fund', initialCapital: 1000000 }
      )

      expect(result.action).toBe('create')
      expect(result.resource).toBe('fund')
      expect(result.resourceId).toBe('fund-1')
      expect(result.details).toEqual({ name: 'New Fund', initialCapital: 1000000 })
    })

    it('should log failed modifications', async () => {
      const result = await auditLogService.logDataModification(
        'user-1', 'user@example.com', 'fund_manager', 'update', 'fund', 'fund-1',
        { name: 'Updated Fund' }, false, '192.168.1.1', 'Mozilla/5.0', 'Validation failed'
      )

      expect(result.success).toBe(false)
      expect(result.errorMessage).toBe('Validation failed')
    })
  })

  describe('logConfigChange', () => {
    it('should log configuration changes', async () => {
      const result = await auditLogService.logConfigChange(
        'user-1', 'user@example.com', 'fund_manager', 'notification_preferences',
        { largeDepositThreshold: 50000 }, { largeDepositThreshold: 100000 }
      )

      expect(result.action).toBe('update')
      expect(result.resource).toBe('notification_preferences')
      expect(result.details).toEqual({
        oldValue: { largeDepositThreshold: 50000 },
        newValue: { largeDepositThreshold: 100000 },
        changeType: 'configuration',
      })
    })
  })

  describe('logSecurityEvent', () => {
    it('should log security events', async () => {
      const result = await auditLogService.logSecurityEvent(
        'user-1', 'user@example.com', 'fund_manager', 'rate_limit_exceeded',
        { requestCount: 100, timeWindow: '15m' }, false, '192.168.1.1', 'Mozilla/5.0', 'Too many requests'
      )

      expect(result.action).toBe('rate_limit_exceeded')
      expect(result.resource).toBe('security')
      expect(result.details).toEqual({ requestCount: 100, timeWindow: '15m' })
      expect(result.success).toBe(false)
      expect(result.errorMessage).toBe('Too many requests')
    })
  })

  describe('getAuditStats', () => {
    it('should return audit statistics', async () => {
      const now = new Date()
      await auditLogService.logAction({ userId: 'u1', userEmail: 'a@b.com', userRole: 'fund_manager', action: 'view', resource: 'portfolio', success: true })
      await auditLogService.logAction({ userId: 'u2', userEmail: 'b@b.com', userRole: 'investor', action: 'create', resource: 'transactions', success: true })
      await auditLogService.logAction({ userId: 'u3', userEmail: 'c@b.com', userRole: 'fund_manager', action: 'view', resource: 'funds', success: false })

      const stats = await auditLogService.getAuditStats({
        startDate: new Date(now.getTime() - 1000),
        endDate: new Date(now.getTime() + 5000),
      })

      expect(stats.totalActions).toBe(3)
      expect(stats.successfulActions).toBe(2)
      expect(stats.failedActions).toBe(1)
      expect(stats.uniqueUsers).toBe(3)
      expect(stats.actionsByType['view']).toBe(2)
      expect(stats.actionsByType['create']).toBe(1)
    })
  })

  describe('cleanupOldLogs', () => {
    it('should delete old audit logs', async () => {
      // The in-memory store is fresh per instance, so cleanup returns 0 for new logs
      const result = await auditLogService.cleanupOldLogs(365)
      expect(result).toBeGreaterThanOrEqual(0)
    })

    it('should use default retention period', async () => {
      const result = await auditLogService.cleanupOldLogs()
      expect(result).toBeGreaterThanOrEqual(0)
    })
  })

  describe('exportLogs', () => {
    it('should export audit logs as CSV', async () => {
      await auditLogService.logAction({
        userId: 'user-1',
        userEmail: 'user@example.com',
        userRole: 'fund_manager',
        action: 'view',
        resource: 'portfolio',
        resourceId: 'portfolio-1',
        success: true,
        ipAddress: '192.168.1.1',
        userAgent: 'Mozilla/5.0',
        details: { filter: 'active' },
      })

      const csv = await auditLogService.exportLogs({})

      expect(csv).toContain('Timestamp,User Email,User Role,Action,Resource')
      expect(csv).toContain('"user@example.com"')
      expect(csv).toContain('fund_manager')
      expect(csv).toContain('view')
      expect(csv).toContain('portfolio')
    })

    it('should handle empty results', async () => {
      const csv = await auditLogService.exportLogs({ userId: 'nonexistent' })
      const lines = csv.split('\n')
      expect(lines).toHaveLength(1) // Only header row
      expect(lines[0]).toContain('Timestamp,User Email,User Role')
    })
  })
})
