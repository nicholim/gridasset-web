'use client'

import React, { useState, useRef, useEffect } from 'react'
import { Notification, NotificationType } from '@/types'
import { useNotifications } from '@/hooks/useNotifications'

interface NotificationCenterProps {
  className?: string
}

const typeIcons = {
  deposit: 'M12 2C13.1 2 14 2.9 14 4V6H16C17.1 6 18 6.9 18 8V19C18 20.1 17.1 21 16 21H8C6.9 21 6 20.1 6 19V8C6 6.9 6.9 6 8 6H10V4C10 2.9 10.9 2 12 2M12 4V6H12V4M8 8V19H16V8H8Z',
  milestone: 'M5,16L3,5H1V3H4L6,14L7,18H19V16H8L7,15L5,16M19,7V9H17V7H19M15,7V9H13V7H15M11,7V9H9V7H11Z',
  drawdown: 'M13,14H11V10H13M13,18H11V16H13M1,21H23L12,2L1,21Z',
  system: 'M13,9H11V7H13M13,17H11V11H13M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z',
  error: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z',
}

const typeColors = {
  deposit: 'text-green-600',
  milestone: 'text-blue-600',
  drawdown: 'text-red-600',
  system: 'text-gray-600',
  error: 'text-red-500',
}

function NotificationItem({ 
  notification, 
  onMarkAsRead 
}: { 
  notification: Notification
  onMarkAsRead: (id: string) => void 
}) {
  const handleClick = () => {
    if (!notification.read) {
      onMarkAsRead(notification.id)
    }
  }

  const formatDate = (date: Date) => {
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    const diffMins = Math.floor(diffMs / 60000)
    const diffHours = Math.floor(diffMs / 3600000)
    const diffDays = Math.floor(diffMs / 86400000)

    if (diffMins < 1) return 'Just now'
    if (diffMins < 60) return `${diffMins}m ago`
    if (diffHours < 24) return `${diffHours}h ago`
    if (diffDays < 7) return `${diffDays}d ago`
    return date.toLocaleDateString()
  }

  return (
    <div
      onClick={handleClick}
      className={`
        p-4 border-b border-gray-100 dark:border-gray-700 cursor-pointer transition-colors
        hover:bg-gray-50 dark:hover:bg-gray-700 ${!notification.read ? 'bg-blue-50 dark:bg-blue-900/20' : ''}
      `}
    >
      <div className="flex items-start space-x-3">
        <div className={`flex-shrink-0 ${typeColors[notification.type]}`}>
          <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
            <path d={typeIcons[notification.type]} />
          </svg>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between">
            <h4 className={`text-sm font-medium ${!notification.read ? 'text-gray-900 dark:text-white' : 'text-gray-700 dark:text-gray-300'}`}>
              {notification.title}
            </h4>
            {!notification.read && (
              <div className="w-2 h-2 bg-blue-600 rounded-full flex-shrink-0 ml-2" />
            )}
          </div>

          <p className={`mt-1 text-sm ${!notification.read ? 'text-gray-700 dark:text-gray-300' : 'text-gray-500 dark:text-gray-400'}`}>
            {notification.message}
          </p>

          <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">
            {formatDate(new Date(notification.createdAt))}
          </p>
        </div>
      </div>
    </div>
  )
}

export function NotificationCenter({ className = '' }: NotificationCenterProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [showUnreadOnly, setShowUnreadOnly] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  
  const {
    notifications,
    unreadCount,
    loading,
    error,
    fetchNotifications,
    markAsRead,
    markAllAsRead
  } = useNotifications()

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleToggle = () => {
    setIsOpen(!isOpen)
    if (!isOpen) {
      // Refresh notifications when opening
      fetchNotifications({ unreadOnly: showUnreadOnly })
    }
  }

  const handleFilterToggle = () => {
    const newShowUnreadOnly = !showUnreadOnly
    setShowUnreadOnly(newShowUnreadOnly)
    fetchNotifications({ unreadOnly: newShowUnreadOnly })
  }

  const handleMarkAllAsRead = async () => {
    await markAllAsRead()
    if (showUnreadOnly) {
      // Refresh to hide read notifications
      fetchNotifications({ unreadOnly: true })
    }
  }

  const displayedNotifications = showUnreadOnly 
    ? notifications.filter(n => !n.read)
    : notifications

  return (
    <div className={`relative ${className}`} ref={dropdownRef}>
      {/* Notification Bell Button */}
      <button
        onClick={handleToggle}
        className="relative p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded-md"
        aria-label={`Notifications ${unreadCount > 0 ? `(${unreadCount} unread)` : ''}`}
      >
        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
        
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 h-5 w-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Notification Dropdown */}
      {isOpen && (
        <div className="absolute right-0 mt-2 w-96 bg-white dark:bg-gray-800 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700 z-50">
          {/* Header */}
          <div className="p-4 border-b border-gray-100 dark:border-gray-700">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-medium text-gray-900 dark:text-white">Notifications</h3>
              <div className="flex items-center space-x-2">
                <button
                  onClick={handleFilterToggle}
                  className={`text-sm px-2 py-1 rounded ${
                    showUnreadOnly
                      ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {showUnreadOnly ? 'Show All' : 'Unread Only'}
                </button>

                {unreadCount > 0 && (
                  <button
                    onClick={handleMarkAllAsRead}
                    className="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-500"
                  >
                    Mark All Read
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Content */}
          <div className="max-h-96 overflow-y-auto">
            {loading && (
              <div className="p-4 text-center text-gray-500 dark:text-gray-400">
                <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600 mx-auto"></div>
                <p className="mt-2 text-sm">Loading notifications...</p>
              </div>
            )}

            {error && (
              <div className="p-4 text-center text-red-600 dark:text-red-400">
                <p className="text-sm">{error}</p>
              </div>
            )}

            {!loading && !error && displayedNotifications.length === 0 && (
              <div className="p-8 text-center text-gray-500 dark:text-gray-400">
                <svg className="h-12 w-12 mx-auto text-gray-300 dark:text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                <p className="mt-2 text-sm">
                  {showUnreadOnly ? 'No unread notifications' : 'No notifications yet'}
                </p>
              </div>
            )}

            {!loading && !error && displayedNotifications.map((notification) => (
              <NotificationItem
                key={notification.id}
                notification={notification}
                onMarkAsRead={markAsRead}
              />
            ))}
          </div>

          {/* Footer */}
          {displayedNotifications.length > 0 && (
            <div className="p-3 border-t border-gray-100 dark:border-gray-700 text-center">
              <button
                onClick={() => {
                  setIsOpen(false)
                }}
                className="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-500"
              >
                View All Notifications
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}