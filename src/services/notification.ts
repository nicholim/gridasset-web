import { Notification, NotificationPreferences, NotificationType } from '@/types'
import { emailService } from '@/services/emailService'
import type { EmailTemplateData } from '@/services/emailService'

export interface NotificationThresholds {
  largeDepositAmount: number
  drawdownPercentage: number
}

export interface NotificationServiceConfig {
  defaultThresholds: NotificationThresholds
  enableRealTimeDelivery?: boolean
}

// In-memory email preferences store (mirrors localStorage on client)
// In production, this would be backed by a database.
const emailPreferencesStore: Map<string, { enabled: boolean; email: string }> = new Map()

export class NotificationService {
  private config: NotificationServiceConfig
  private notificationsStore: Map<string, Notification[]> = new Map()
  private preferencesStore: Map<string, NotificationPreferences> = new Map()
  private counter = 0

  constructor(config?: Partial<NotificationServiceConfig>) {
    this.config = {
      defaultThresholds: {
        largeDepositAmount: 100000,
        drawdownPercentage: 10,
      },
      enableRealTimeDelivery: true,
      ...config,
    }
  }

  async createNotification(
    userId: string,
    type: NotificationType,
    title: string,
    message: string
  ): Promise<Notification> {
    const notification: Notification = {
      id: `notification-${++this.counter}`,
      userId,
      type,
      title,
      message,
      read: false,
      createdAt: new Date(),
    }

    const userNotifications = this.notificationsStore.get(userId) || []
    userNotifications.push(notification)
    this.notificationsStore.set(userId, userNotifications)

    return notification
  }

  async getUserNotifications(
    userId: string,
    options: { limit?: number; offset?: number; unreadOnly?: boolean } = {}
  ): Promise<{ notifications: Notification[]; total: number }> {
    const { limit = 20, offset = 0, unreadOnly = false } = options
    let userNotifications = this.notificationsStore.get(userId) || []

    if (unreadOnly) {
      userNotifications = userNotifications.filter(n => !n.read)
    }

    const sorted = [...userNotifications].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
    )

    return {
      notifications: sorted.slice(offset, offset + limit),
      total: sorted.length,
    }
  }

  async markAsRead(notificationId: string, userId: string): Promise<boolean> {
    const userNotifications = this.notificationsStore.get(userId) || []
    const notification = userNotifications.find(n => n.id === notificationId)

    if (!notification) return false

    notification.read = true
    return true
  }

  async markAllAsRead(userId: string): Promise<number> {
    const userNotifications = this.notificationsStore.get(userId) || []
    let count = 0

    for (const n of userNotifications) {
      if (!n.read) {
        n.read = true
        count++
      }
    }

    return count
  }

  async getUserPreferences(userId: string): Promise<NotificationPreferences> {
    let preferences = this.preferencesStore.get(userId)

    if (!preferences) {
      preferences = await this.createDefaultPreferences(userId)
    }

    return preferences
  }

  async updateUserPreferences(
    userId: string,
    updates: Partial<Omit<NotificationPreferences, '_id' | 'userId'>>
  ): Promise<NotificationPreferences> {
    const existing = await this.getUserPreferences(userId)
    const updated: NotificationPreferences = { ...existing, ...updates }
    this.preferencesStore.set(userId, updated)
    return updated
  }

  private async createDefaultPreferences(userId: string): Promise<NotificationPreferences> {
    const preferences: NotificationPreferences = {
      _id: `pref-${userId}`,
      userId,
      largeDeposits: true,
      performanceMilestones: true,
      significantDrawdowns: true,
      systemAlerts: true,
      thresholds: this.config.defaultThresholds,
    }

    this.preferencesStore.set(userId, preferences)
    return preferences
  }

  async shouldNotifyLargeDeposit(userId: string, depositAmount: number): Promise<boolean> {
    const preferences = await this.getUserPreferences(userId)
    return preferences.largeDeposits && depositAmount >= preferences.thresholds.largeDepositAmount
  }

  async shouldNotifyDrawdown(userId: string, drawdownPercentage: number): Promise<boolean> {
    const preferences = await this.getUserPreferences(userId)
    return (
      preferences.significantDrawdowns &&
      drawdownPercentage >= preferences.thresholds.drawdownPercentage
    )
  }

  async notifyLargeDeposit(
    userId: string,
    fundName: string,
    depositAmount: number
  ): Promise<Notification | null> {
    if (!(await this.shouldNotifyLargeDeposit(userId, depositAmount))) return null

    const title = 'Large Deposit Received'
    const message = `A deposit of $${depositAmount.toLocaleString()} has been made to ${fundName}.`
    const notification = await this.createNotification(userId, 'deposit', title, message)

    this.trySendEmail(userId, {
      type: 'large_deposit',
      data: {
        recipientName: userId,
        fundName,
        depositAmount,
        date: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
      },
    })

    return notification
  }

  async notifyPerformanceMilestone(
    userId: string,
    fundName: string,
    milestone: string,
    currentReturn: number
  ): Promise<Notification | null> {
    const preferences = await this.getUserPreferences(userId)
    if (!preferences.performanceMilestones) return null

    const title = 'Performance Milestone Reached'
    const message = `${fundName} has reached ${milestone} with a return of ${(currentReturn * 100).toFixed(2)}%.`
    const notification = await this.createNotification(userId, 'milestone', title, message)

    this.trySendEmail(userId, {
      type: 'performance_milestone',
      data: {
        recipientName: userId,
        fundName,
        milestone,
        currentReturn,
        period: 'Current period',
      },
    })

    return notification
  }

  async notifySignificantDrawdown(
    userId: string,
    fundName: string,
    drawdownPercentage: number
  ): Promise<Notification | null> {
    if (!(await this.shouldNotifyDrawdown(userId, drawdownPercentage))) return null

    const title = 'Significant Drawdown Alert'
    const message = `${fundName} has experienced a drawdown of ${drawdownPercentage.toFixed(2)}%.`
    const notification = await this.createNotification(userId, 'drawdown', title, message)

    this.trySendEmail(userId, {
      type: 'significant_drawdown',
      data: {
        recipientName: userId,
        fundName,
        drawdownPercentage,
        currentNAV: 0,
        previousNAV: 0,
      },
    })

    return notification
  }

  async notifySystemAlert(
    userId: string,
    alertTitle: string,
    alertMessage: string
  ): Promise<Notification | null> {
    const preferences = await this.getUserPreferences(userId)
    if (!preferences.systemAlerts) return null
    const notification = await this.createNotification(userId, 'system', alertTitle, alertMessage)

    this.trySendEmail(userId, {
      type: 'system_alert',
      data: {
        recipientName: userId,
        alertTitle,
        alertMessage,
        severity: 'info',
      },
    })

    return notification
  }

  async getUnreadCount(userId: string): Promise<number> {
    const userNotifications = this.notificationsStore.get(userId) || []
    return userNotifications.filter(n => !n.read).length
  }

  // ─── Email Preference Management ──────────────────────────────────────────

  setUserEmailPreference(userId: string, enabled: boolean, email: string) {
    emailPreferencesStore.set(userId, { enabled, email })
  }

  getUserEmailPreference(userId: string): { enabled: boolean; email: string } | null {
    return emailPreferencesStore.get(userId) || null
  }

  /**
   * Send an email for a notification if the user has email enabled.
   * Fails silently — email is best-effort, never blocks in-app notifications.
   */
  private async trySendEmail(
    userId: string,
    templateData: EmailTemplateData
  ): Promise<void> {
    try {
      const pref = emailPreferencesStore.get(userId)
      if (!pref?.enabled || !pref.email) return

      await emailService.sendTemplatedEmail(pref.email, templateData)
    } catch (err) {
      // Email is best-effort — log and continue
      console.warn('[NotificationService] Email delivery failed:', err)
    }
  }

  async deleteOldNotifications(daysOld: number = 90): Promise<number> {
    const cutoffDate = new Date()
    cutoffDate.setDate(cutoffDate.getDate() - daysOld)

    let deleted = 0
    for (const [userId, notifications] of this.notificationsStore.entries()) {
      const before = notifications.length
      const filtered = notifications.filter(
        n => !(n.read && n.createdAt < cutoffDate)
      )
      deleted += before - filtered.length
      this.notificationsStore.set(userId, filtered)
    }

    return deleted
  }
}

export const notificationService = new NotificationService()
