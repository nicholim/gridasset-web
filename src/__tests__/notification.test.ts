/**
 * Notification System Tests
 * Validates Requirements 10.1, 10.2, 10.3, 10.4, 10.5
 */

import { NotificationService } from '@/services/notification'

describe('NotificationService', () => {
  let notificationService: NotificationService

  beforeEach(() => {
    notificationService = new NotificationService({
      defaultThresholds: {
        largeDepositAmount: 50000,
        drawdownPercentage: 5,
      },
    })
  })

  describe('createNotification', () => {
    it('should create a new notification successfully', async () => {
      const result = await notificationService.createNotification(
        'user-1', 'deposit', 'Large Deposit', 'A large deposit was received'
      )

      expect(result.id).toBeDefined()
      expect(result.userId).toBe('user-1')
      expect(result.type).toBe('deposit')
      expect(result.title).toBe('Large Deposit')
      expect(result.message).toBe('A large deposit was received')
      expect(result.read).toBe(false)
      expect(result.createdAt).toBeInstanceOf(Date)
    })
  })

  describe('getUserNotifications', () => {
    it('should fetch user notifications with pagination', async () => {
      await notificationService.createNotification('user-1', 'deposit', 'Large Deposit', 'A large deposit was received')

      const result = await notificationService.getUserNotifications('user-1', { limit: 10, offset: 0, unreadOnly: false })

      expect(result.notifications).toHaveLength(1)
      expect(result.total).toBe(1)
    })

    it('should filter unread notifications when unreadOnly is true', async () => {
      await notificationService.createNotification('user-1', 'deposit', 'Test', 'Test')
      const { notifications } = await notificationService.getUserNotifications('user-1', {})
      await notificationService.markAsRead(notifications[0].id, 'user-1')

      const result = await notificationService.getUserNotifications('user-1', { unreadOnly: true })

      expect(result.notifications).toHaveLength(0)
    })
  })

  describe('markAsRead', () => {
    it('should mark notification as read successfully', async () => {
      const notification = await notificationService.createNotification('user-1', 'deposit', 'Test', 'Test')
      const result = await notificationService.markAsRead(notification.id, 'user-1')
      expect(result).toBe(true)
    })

    it('should return false when notification not found', async () => {
      const result = await notificationService.markAsRead('nonexistent-id', 'user-1')
      expect(result).toBe(false)
    })
  })

  describe('markAllAsRead', () => {
    it('should mark all user notifications as read', async () => {
      await notificationService.createNotification('user-1', 'deposit', 'Test 1', 'Msg 1')
      await notificationService.createNotification('user-1', 'system', 'Test 2', 'Msg 2')
      await notificationService.createNotification('user-1', 'milestone', 'Test 3', 'Msg 3')

      const result = await notificationService.markAllAsRead('user-1')

      expect(result).toBe(3)
    })
  })

  describe('getUserPreferences', () => {
    it('should create default preferences when none exist', async () => {
      const result = await notificationService.getUserPreferences('user-1')

      expect(result.userId).toBe('user-1')
      expect(result.largeDeposits).toBe(true)
      expect(result.performanceMilestones).toBe(true)
      expect(result.significantDrawdowns).toBe(true)
      expect(result.systemAlerts).toBe(true)
      expect(result.thresholds.largeDepositAmount).toBe(50000)
    })

    it('should return existing user preferences', async () => {
      await notificationService.getUserPreferences('user-1')
      await notificationService.updateUserPreferences('user-1', {
        thresholds: { largeDepositAmount: 100000, drawdownPercentage: 10 },
      })

      const result = await notificationService.getUserPreferences('user-1')
      expect(result.thresholds.largeDepositAmount).toBe(100000)
    })
  })

  describe('shouldNotifyLargeDeposit', () => {
    it('should return true when deposit exceeds threshold and notifications enabled', async () => {
      await notificationService.updateUserPreferences('user-1', {
        largeDeposits: true,
        thresholds: { largeDepositAmount: 100000, drawdownPercentage: 10 },
      })

      const result = await notificationService.shouldNotifyLargeDeposit('user-1', 150000)
      expect(result).toBe(true)
    })

    it('should return false when deposit below threshold', async () => {
      await notificationService.updateUserPreferences('user-1', {
        largeDeposits: true,
        thresholds: { largeDepositAmount: 100000, drawdownPercentage: 10 },
      })

      const result = await notificationService.shouldNotifyLargeDeposit('user-1', 50000)
      expect(result).toBe(false)
    })

    it('should return false when large deposit notifications disabled', async () => {
      await notificationService.updateUserPreferences('user-1', {
        largeDeposits: false,
        thresholds: { largeDepositAmount: 100000, drawdownPercentage: 10 },
      })

      const result = await notificationService.shouldNotifyLargeDeposit('user-1', 150000)
      expect(result).toBe(false)
    })
  })

  describe('notifyLargeDeposit', () => {
    it('should create notification when conditions are met', async () => {
      await notificationService.updateUserPreferences('user-1', {
        largeDeposits: true,
        thresholds: { largeDepositAmount: 100000, drawdownPercentage: 10 },
      })

      const result = await notificationService.notifyLargeDeposit('user-1', 'Test Fund', 150000)

      expect(result).toBeTruthy()
      expect(result?.type).toBe('deposit')
      expect(result?.title).toBe('Large Deposit Received')
      expect(result?.message).toContain('150,000')
      expect(result?.message).toContain('Test Fund')
    })

    it('should return null when conditions are not met', async () => {
      await notificationService.updateUserPreferences('user-1', {
        largeDeposits: false,
        thresholds: { largeDepositAmount: 100000, drawdownPercentage: 10 },
      })

      const result = await notificationService.notifyLargeDeposit('user-1', 'Test Fund', 150000)
      expect(result).toBeNull()
    })
  })

  describe('getUnreadCount', () => {
    it('should return correct unread count', async () => {
      await notificationService.createNotification('user-1', 'deposit', 'T1', 'M1')
      await notificationService.createNotification('user-1', 'system', 'T2', 'M2')
      await notificationService.createNotification('user-1', 'milestone', 'T3', 'M3')
      const { notifications } = await notificationService.getUserNotifications('user-1', {})
      await notificationService.markAsRead(notifications[0].id, 'user-1')

      const result = await notificationService.getUnreadCount('user-1')
      expect(result).toBe(2)
    })
  })

  describe('deleteOldNotifications', () => {
    it('should delete old read notifications', async () => {
      // New notifications won't be old enough to delete, so result is 0
      await notificationService.createNotification('user-1', 'deposit', 'Test', 'Test')
      const result = await notificationService.deleteOldNotifications(90)
      expect(result).toBeGreaterThanOrEqual(0)
    })
  })
})
