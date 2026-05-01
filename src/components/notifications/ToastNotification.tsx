'use client'

import React, { useEffect, useState } from 'react'
import { NotificationType } from '@/types'

interface ToastNotificationProps {
  id: string
  type: NotificationType
  title: string
  message: string
  duration?: number
  onClose: (id: string) => void
  onAction?: () => void
  actionLabel?: string
}

const typeStyles = {
  deposit: {
    bg: 'bg-green-50 border-green-200',
    icon: 'text-green-600',
    iconPath: 'M12 2C13.1 2 14 2.9 14 4V6H16C17.1 6 18 6.9 18 8V19C18 20.1 17.1 21 16 21H8C6.9 21 6 20.1 6 19V8C6 6.9 6.9 6 8 6H10V4C10 2.9 10.9 2 12 2M12 4V6H12V4M8 8V19H16V8H8Z'
  },
  milestone: {
    bg: 'bg-blue-50 border-blue-200',
    icon: 'text-blue-600',
    iconPath: 'M5,16L3,5H1V3H4L6,14L7,18H19V16H8L7,15L5,16M19,7V9H17V7H19M15,7V9H13V7H15M11,7V9H9V7H11Z'
  },
  drawdown: {
    bg: 'bg-red-50 border-red-200',
    icon: 'text-red-600',
    iconPath: 'M13,14H11V10H13M13,18H11V16H13M1,21H23L12,2L1,21Z'
  },
  system: {
    bg: 'bg-gray-50 border-gray-200',
    icon: 'text-gray-600',
    iconPath: 'M13,9H11V7H13M13,17H11V11H13M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z'
  },
  error: {
    bg: 'bg-red-50 border-red-300',
    icon: 'text-red-500',
    iconPath: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z'
  }
}

export function ToastNotification({
  id,
  type,
  title,
  message,
  duration = 5000,
  onClose,
  onAction,
  actionLabel
}: ToastNotificationProps) {
  const [isVisible, setIsVisible] = useState(false)
  const [isExiting, setIsExiting] = useState(false)

  const styles = typeStyles[type]

  useEffect(() => {
    // Trigger entrance animation
    const timer = setTimeout(() => setIsVisible(true), 10)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (duration > 0) {
      const timer = setTimeout(() => {
        handleClose()
      }, duration)
      return () => clearTimeout(timer)
    }
  }, [duration])

  const handleClose = () => {
    setIsExiting(true)
    setTimeout(() => {
      onClose(id)
    }, 300) // Match animation duration
  }

  const handleAction = () => {
    if (onAction) {
      onAction()
    }
    handleClose()
  }

  return (
    <div
      className={`
        relative z-50 w-full max-w-md min-w-0
        transform transition-all duration-300 ease-in-out
        ${isVisible && !isExiting 
          ? 'translate-x-0 opacity-100' 
          : 'translate-x-full opacity-0'
        }
      `}
      role="alert"
      aria-live="polite"
    >
      <div className={`
        rounded-lg border shadow-lg p-4 ${styles.bg}
        backdrop-blur-sm
      `}>
        <div className="flex items-start">
          <div className="flex-shrink-0">
            <svg
              className={`h-5 w-5 ${styles.icon}`}
              fill="currentColor"
              viewBox="0 0 24 24"
            >
              <path d={styles.iconPath} />
            </svg>
          </div>
          
          <div className="ml-3 min-w-0 flex-1 overflow-visible">
            <h4 className="text-sm font-medium text-gray-900 break-words">
              {title}
            </h4>
            <p className="mt-1 text-sm text-gray-700 break-words whitespace-pre-wrap">
              {message}
            </p>
            
            {actionLabel && onAction && (
              <div className="mt-3">
                <button
                  onClick={handleAction}
                  className="text-sm font-medium text-blue-600 hover:text-blue-500 focus:outline-none focus:underline"
                >
                  {actionLabel}
                </button>
              </div>
            )}
          </div>
          
          <div className="ml-4 flex-shrink-0">
            <button
              onClick={handleClose}
              className="inline-flex text-gray-400 hover:text-gray-600 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 rounded-md"
              aria-label="Close notification"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}