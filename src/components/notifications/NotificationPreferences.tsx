'use client'

import React, { useState, useEffect } from 'react'
import { useNotifications } from '@/hooks/useNotifications'
import { NotificationPreferences } from '@/types'

interface NotificationPreferencesProps {
  className?: string
}

export function NotificationPreferencesComponent({ className = '' }: NotificationPreferencesProps) {
  const { preferences, updatePreferences, loading, error } = useNotifications()
  const [localPreferences, setLocalPreferences] = useState<NotificationPreferences | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)

  // Sync local state with fetched preferences
  useEffect(() => {
    if (preferences) {
      setLocalPreferences(preferences)
    }
  }, [preferences])

  const handleToggle = (key: keyof Omit<NotificationPreferences, '_id' | 'userId' | 'thresholds'>) => {
    if (!localPreferences) return

    setLocalPreferences(prev => prev ? {
      ...prev,
      [key]: !prev[key]
    } : null)
  }

  const handleThresholdChange = (
    key: keyof NotificationPreferences['thresholds'],
    value: number
  ) => {
    if (!localPreferences) return

    setLocalPreferences(prev => prev ? {
      ...prev,
      thresholds: {
        ...prev.thresholds,
        [key]: value
      }
    } : null)
  }

  const handleSave = async () => {
    if (!localPreferences || !preferences) return

    try {
      setSaving(true)
      setSaveMessage(null)

      await updatePreferences({
        largeDeposits: localPreferences.largeDeposits,
        performanceMilestones: localPreferences.performanceMilestones,
        significantDrawdowns: localPreferences.significantDrawdowns,
        systemAlerts: localPreferences.systemAlerts,
        thresholds: localPreferences.thresholds
      })

      setSaveMessage('Preferences saved successfully!')
      setTimeout(() => setSaveMessage(null), 3000)
    } catch (err) {
      setSaveMessage('Failed to save preferences')
      setTimeout(() => setSaveMessage(null), 3000)
    } finally {
      setSaving(false)
    }
  }

  const hasChanges = localPreferences && preferences && (
    localPreferences.largeDeposits !== preferences.largeDeposits ||
    localPreferences.performanceMilestones !== preferences.performanceMilestones ||
    localPreferences.significantDrawdowns !== preferences.significantDrawdowns ||
    localPreferences.systemAlerts !== preferences.systemAlerts ||
    localPreferences.thresholds.largeDepositAmount !== preferences.thresholds.largeDepositAmount ||
    localPreferences.thresholds.drawdownPercentage !== preferences.thresholds.drawdownPercentage
  )

  if (loading) {
    return (
      <div className={`p-6 ${className}`}>
        <div className="animate-pulse">
          <div className="h-6 bg-gray-200 rounded w-1/3 mb-4"></div>
          <div className="space-y-4">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="flex items-center space-x-3">
                <div className="h-4 w-4 bg-gray-200 rounded"></div>
                <div className="h-4 bg-gray-200 rounded w-1/2"></div>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className={`p-6 ${className}`}>
        <div className="text-red-600">
          <p>Error loading notification preferences: {error}</p>
        </div>
      </div>
    )
  }

  if (!localPreferences) {
    return (
      <div className={`p-6 ${className}`}>
        <p className="text-gray-500">No preferences available</p>
      </div>
    )
  }

  return (
    <div className={`p-6 ${className}`}>
      <div className="max-w-2xl">
        <h2 className="text-lg font-medium text-gray-900 mb-6">Notification Preferences</h2>

        {/* Notification Types */}
        <div className="space-y-6">
          <div>
            <h3 className="text-sm font-medium text-gray-700 mb-4">Notification Types</h3>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <label className="text-sm font-medium text-gray-900">Large Deposits</label>
                  <p className="text-sm text-gray-500">Get notified when deposits exceed your threshold</p>
                </div>
                <button
                  onClick={() => handleToggle('largeDeposits')}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                    localPreferences.largeDeposits ? 'bg-blue-600' : 'bg-gray-200'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      localPreferences.largeDeposits ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <label className="text-sm font-medium text-gray-900">Performance Milestones</label>
                  <p className="text-sm text-gray-500">Get notified when performance targets are reached</p>
                </div>
                <button
                  onClick={() => handleToggle('performanceMilestones')}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                    localPreferences.performanceMilestones ? 'bg-blue-600' : 'bg-gray-200'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      localPreferences.performanceMilestones ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <label className="text-sm font-medium text-gray-900">Significant Drawdowns</label>
                  <p className="text-sm text-gray-500">Get notified when drawdowns exceed your threshold</p>
                </div>
                <button
                  onClick={() => handleToggle('significantDrawdowns')}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                    localPreferences.significantDrawdowns ? 'bg-blue-600' : 'bg-gray-200'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      localPreferences.significantDrawdowns ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <label className="text-sm font-medium text-gray-900">System Alerts</label>
                  <p className="text-sm text-gray-500">Get notified about system updates and maintenance</p>
                </div>
                <button
                  onClick={() => handleToggle('systemAlerts')}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                    localPreferences.systemAlerts ? 'bg-blue-600' : 'bg-gray-200'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      localPreferences.systemAlerts ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* Thresholds */}
          <div>
            <h3 className="text-sm font-medium text-gray-700 mb-4">Notification Thresholds</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-900 mb-2">
                  Large Deposit Amount ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={localPreferences.thresholds.largeDepositAmount}
                  onChange={(e) => handleThresholdChange('largeDepositAmount', Number(e.target.value))}
                  className="block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm"
                  placeholder="100000"
                />
                <p className="mt-1 text-sm text-gray-500">
                  Minimum deposit amount to trigger notifications
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-900 mb-2">
                  Drawdown Percentage (%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={localPreferences.thresholds.drawdownPercentage}
                  onChange={(e) => handleThresholdChange('drawdownPercentage', Number(e.target.value))}
                  className="block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm"
                  placeholder="10"
                />
                <p className="mt-1 text-sm text-gray-500">
                  Minimum drawdown percentage to trigger notifications
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Save Button */}
        <div className="mt-8 flex items-center justify-between">
          <div>
            {saveMessage && (
              <p className={`text-sm ${saveMessage.includes('success') ? 'text-green-600' : 'text-red-600'}`}>
                {saveMessage}
              </p>
            )}
          </div>
          
          <button
            onClick={handleSave}
            disabled={!hasChanges || saving}
            className={`px-4 py-2 text-sm font-medium rounded-md focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 ${
              hasChanges && !saving
                ? 'bg-blue-600 text-white hover:bg-blue-700'
                : 'bg-gray-300 text-gray-500 cursor-not-allowed'
            }`}
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </div>
    </div>
  )
}