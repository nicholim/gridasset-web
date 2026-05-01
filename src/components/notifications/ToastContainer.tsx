'use client'

import React, { useState, useCallback, useEffect } from 'react'
import { ToastNotification } from './ToastNotification'
import { NotificationType } from '@/types'

interface ToastData {
  id: string
  type: NotificationType
  title: string
  message: string
  duration?: number
  actionLabel?: string
  onAction?: () => void
}

interface ToastContainerProps {
  maxToasts?: number
}

let toastId = 0

// Global toast management
const toastListeners: ((toast: ToastData) => void)[] = []

export function showToast(toast: Omit<ToastData, 'id'>) {
  const id = `toast-${++toastId}`
  const toastWithId = { ...toast, id }
  
  toastListeners.forEach(listener => listener(toastWithId))
}

export function ToastContainer({ maxToasts = 5 }: ToastContainerProps) {
  const [toasts, setToasts] = useState<ToastData[]>([])

  const addToast = useCallback((toast: ToastData) => {
    setToasts(prev => {
      const newToasts = [toast, ...prev]
      // Limit number of toasts
      return newToasts.slice(0, maxToasts)
    })
  }, [maxToasts])

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(toast => toast.id !== id))
  }, [])

  // Register global toast listener
  useEffect(() => {
    toastListeners.push(addToast)
    
    return () => {
      const index = toastListeners.indexOf(addToast)
      if (index > -1) {
        toastListeners.splice(index, 1)
      }
    }
  }, [addToast])

  return (
    <div className="fixed top-4 right-4 z-[100] flex w-[min(100vw-2rem,28rem)] max-w-lg flex-col items-stretch gap-2 pointer-events-none sm:right-4 sm:top-4 sm:w-[min(100vw-2rem,32rem)]">
      {toasts.map((toast, index) => (
        <div
          key={toast.id}
          className="pointer-events-auto"
          style={{
            transform: `translateY(${index * 8}px)`,
            zIndex: 50 - index
          }}
        >
          <ToastNotification
            id={toast.id}
            type={toast.type}
            title={toast.title}
            message={toast.message}
            duration={toast.duration}
            onClose={removeToast}
            onAction={toast.onAction}
            actionLabel={toast.actionLabel}
          />
        </div>
      ))}
    </div>
  )
}