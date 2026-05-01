'use client'

/**
 * RiskAlertModal
 *
 * Full-screen modal that appears when critical risk thresholds are breached.
 * Requires explicit acknowledgment from the fund manager before it can be
 * dismissed — this ensures they are aware of the liquidation risk.
 *
 * Displays:
 *   - Severity level (warning / critical)
 *   - Which metrics triggered the alert with current vs threshold values
 *   - Recommended actions for each breached metric
 *   - Timestamp of when the alert was triggered
 */

import React, { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { RiskAlert } from '@/types'

interface RiskAlertModalProps {
  alerts: RiskAlert[]
  onAcknowledge: (alertId: string) => void
  onAcknowledgeAll: () => void
  onDismiss: (alertId: string) => void
  onClose: () => void
}

function formatValue(value: number, unit: 'percentage' | 'ratio' | 'index'): string {
  switch (unit) {
    case 'percentage':
      return `${(value * 100).toFixed(2)}%`
    case 'ratio':
      return value.toFixed(3)
    case 'index':
      return value.toFixed(0)
  }
}

function SeverityIcon({ severity }: { severity: 'warning' | 'critical' }) {
  if (severity === 'critical') {
    return (
      <svg className="h-8 w-8 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
      </svg>
    )
  }
  return (
    <svg className="h-8 w-8 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M12 2a10 10 0 100 20 10 10 0 000-20z" />
    </svg>
  )
}

export default function RiskAlertModal({
  alerts,
  onAcknowledge,
  onAcknowledgeAll,
  onDismiss,
  onClose,
}: RiskAlertModalProps) {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    return () => setMounted(false)
  }, [])

  if (!mounted || alerts.length === 0) return null

  const criticalAlerts = alerts.filter(a => a.severity === 'critical' && !a.acknowledged)
  const warningAlerts = alerts.filter(a => a.severity === 'warning' && !a.acknowledged)
  const acknowledgedAlerts = alerts.filter(a => a.acknowledged)
  const unacknowledgedCount = criticalAlerts.length + warningAlerts.length

  const hasCritical = criticalAlerts.length > 0
  const borderColor = hasCritical ? 'border-red-500' : 'border-amber-500'
  const headerBg = hasCritical ? 'bg-red-50 dark:bg-red-900/30' : 'bg-amber-50 dark:bg-amber-900/30'
  const headerText = hasCritical ? 'text-red-800 dark:text-red-200' : 'text-amber-800 dark:text-amber-200'

  const modal = (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={unacknowledgedCount === 0 ? onClose : undefined}
      />

      {/* Modal */}
      <div className={`relative w-full max-w-2xl max-h-[85vh] flex flex-col rounded-xl border-2 ${borderColor} bg-white dark:bg-gray-800 shadow-2xl overflow-hidden`}>
        {/* Header */}
        <div className={`flex items-center gap-3 px-6 py-4 ${headerBg} border-b ${borderColor}`}>
          <SeverityIcon severity={hasCritical ? 'critical' : 'warning'} />
          <div className="flex-1">
            <h2 className={`text-lg font-bold ${headerText}`}>
              {hasCritical ? 'Critical Risk Alert' : 'Risk Warning'}
            </h2>
            <p className={`text-sm ${hasCritical ? 'text-red-600 dark:text-red-300' : 'text-amber-600 dark:text-amber-300'}`}>
              {criticalAlerts.length > 0 && `${criticalAlerts.length} critical`}
              {criticalAlerts.length > 0 && warningAlerts.length > 0 && ' · '}
              {warningAlerts.length > 0 && `${warningAlerts.length} warning`}
              {acknowledgedAlerts.length > 0 && ` · ${acknowledgedAlerts.length} acknowledged`}
            </p>
          </div>
          {unacknowledgedCount === 0 && (
            <button
              onClick={onClose}
              className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
              aria-label="Close"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {/* Alert List */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {/* Critical alerts first */}
          {criticalAlerts.map(alert => (
            <AlertCard key={alert.id} alert={alert} onAcknowledge={onAcknowledge} onDismiss={onDismiss} />
          ))}

          {/* Then warnings */}
          {warningAlerts.map(alert => (
            <AlertCard key={alert.id} alert={alert} onAcknowledge={onAcknowledge} onDismiss={onDismiss} />
          ))}

          {/* Acknowledged (collapsed) */}
          {acknowledgedAlerts.length > 0 && (
            <details className="mt-2">
              <summary className="text-sm text-gray-500 dark:text-gray-400 cursor-pointer hover:text-gray-700 dark:hover:text-gray-300">
                {acknowledgedAlerts.length} acknowledged alert{acknowledgedAlerts.length > 1 ? 's' : ''}
              </summary>
              <div className="mt-2 space-y-3 opacity-60">
                {acknowledgedAlerts.map(alert => (
                  <AlertCard key={alert.id} alert={alert} onAcknowledge={onAcknowledge} onDismiss={onDismiss} />
                ))}
              </div>
            </details>
          )}
        </div>

        {/* Footer */}
        <div className={`flex items-center justify-between gap-3 px-6 py-4 border-t border-gray-200 dark:border-gray-700 ${headerBg}`}>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {unacknowledgedCount > 0
              ? 'You must acknowledge all alerts before closing.'
              : 'All alerts acknowledged. You may close this dialog.'}
          </p>
          <div className="flex gap-2">
            {unacknowledgedCount > 0 && (
              <button
                onClick={onAcknowledgeAll}
                className={`px-4 py-2 text-sm font-medium rounded-lg text-white ${
                  hasCritical
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                } transition-colors`}
              >
                I Acknowledge All ({unacknowledgedCount})
              </button>
            )}
            {unacknowledgedCount === 0 && (
              <button
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-gray-600 hover:bg-gray-700 text-white transition-colors"
              >
                Close
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )

  return createPortal(modal, document.body)
}

// ─── Alert Card Sub-component ──────────────────────────────────────────────

function AlertCard({
  alert,
  onAcknowledge,
  onDismiss,
}: {
  alert: RiskAlert
  onAcknowledge: (id: string) => void
  onDismiss: (id: string) => void
}) {
  const isCritical = alert.severity === 'critical'
  const cardBorder = isCritical ? 'border-red-300 dark:border-red-700' : 'border-amber-300 dark:border-amber-700'
  const cardBg = isCritical ? 'bg-red-50 dark:bg-red-900/20' : 'bg-amber-50 dark:bg-amber-900/20'
  const badgeBg = isCritical ? 'bg-red-100 text-red-800 dark:bg-red-800 dark:text-red-200' : 'bg-amber-100 text-amber-800 dark:bg-amber-800 dark:text-amber-200'

  return (
    <div className={`rounded-lg border ${cardBorder} ${cardBg} p-4`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          {/* Header row */}
          <div className="flex items-center gap-2 mb-2">
            <span className={`text-xs font-bold uppercase px-2 py-0.5 rounded ${badgeBg}`}>
              {alert.severity}
            </span>
            <span className="text-sm font-semibold text-gray-900 dark:text-white">
              {alert.metricLabel}
            </span>
            <span className="text-xs text-gray-500 dark:text-gray-400">
              — {alert.productName}
            </span>
          </div>

          {/* Values */}
          <div className="flex items-center gap-4 mb-2">
            <div>
              <span className="text-xs text-gray-500 dark:text-gray-400">Current: </span>
              <span className={`text-sm font-bold ${isCritical ? 'text-red-700 dark:text-red-300' : 'text-amber-700 dark:text-amber-300'}`}>
                {formatValue(alert.currentValue, alert.unit)}
              </span>
            </div>
            <div>
              <span className="text-xs text-gray-500 dark:text-gray-400">Threshold: </span>
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {formatValue(alert.threshold, alert.unit)}
              </span>
            </div>
          </div>

          {/* Description */}
          <p className="text-xs text-gray-600 dark:text-gray-400 mb-2">
            {alert.description}
          </p>

          {/* Recommendation */}
          <div className={`text-xs p-2 rounded ${isCritical ? 'bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-200' : 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200'}`}>
            <span className="font-semibold">Recommendation: </span>
            {alert.recommendation}
          </div>

          {/* Timestamp */}
          <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-2">
            Triggered at {alert.triggeredAt.toLocaleTimeString()}
          </p>
        </div>

        {/* Action buttons */}
        <div className="flex flex-col gap-1 flex-shrink-0">
          {!alert.acknowledged && (
            <button
              onClick={() => onAcknowledge(alert.id)}
              className={`text-xs px-3 py-1.5 rounded font-medium transition-colors ${
                isCritical
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-amber-600 hover:bg-amber-700 text-white'
              }`}
            >
              Acknowledge
            </button>
          )}
          {alert.acknowledged && (
            <button
              onClick={() => onDismiss(alert.id)}
              className="text-xs px-3 py-1.5 rounded font-medium bg-gray-200 dark:bg-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-500 transition-colors"
            >
              Dismiss
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
