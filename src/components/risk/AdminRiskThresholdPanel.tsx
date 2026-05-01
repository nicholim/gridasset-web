'use client'

/**
 * AdminRiskThresholdPanel
 *
 * Admin-only panel for setting the platform-wide risk threshold floor.
 * These values act as the minimum thresholds — fund managers cannot set
 * looser thresholds than these.
 *
 * Rendered as a collapsible section in the admin dashboard.
 */

import { useState, useEffect } from 'react'
import { DEFAULT_RISK_THRESHOLDS } from '@/hooks/useRiskAlerts'
import type { RiskThreshold } from '@/types'

interface ThresholdLevels {
  warningLevel: number
  criticalLevel: number
}

type ThresholdOverrides = Record<string, ThresholdLevels>

function formatDisplay(value: number, unit: 'percentage' | 'ratio' | 'index'): string {
  switch (unit) {
    case 'percentage': return `${(value * 100).toFixed(1)}%`
    case 'ratio': return value.toFixed(2)
    case 'index': return value.toFixed(0)
  }
}

function parseInput(value: string, unit: 'percentage' | 'ratio' | 'index'): number {
  const n = parseFloat(value)
  if (!Number.isFinite(n)) return NaN
  return unit === 'percentage' ? n / 100 : n
}

function toInputValue(value: number, unit: 'percentage' | 'ratio' | 'index'): string {
  return unit === 'percentage' ? (value * 100).toFixed(1) : value.toString()
}

export default function AdminRiskThresholdPanel() {
  const [thresholds, setThresholds] = useState<ThresholdOverrides>({})
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null)

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch('/api/risk-thresholds')
        if (res.ok) {
          const data = await res.json()
          const loaded = data.thresholds ?? {}
          // Fill in any missing metrics from defaults
          const merged: ThresholdOverrides = {}
          for (const t of DEFAULT_RISK_THRESHOLDS) {
            merged[t.metric] = loaded[t.metric] ?? { warningLevel: t.warningLevel, criticalLevel: t.criticalLevel }
          }
          setThresholds(merged)
        }
      } catch {
        // Use defaults
        const initial: ThresholdOverrides = {}
        for (const t of DEFAULT_RISK_THRESHOLDS) {
          initial[t.metric] = { warningLevel: t.warningLevel, criticalLevel: t.criticalLevel }
        }
        setThresholds(initial)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  const handleSave = async () => {
    setSubmitting(true)
    setResult(null)
    try {
      const token = localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
      const res = await fetch('/api/risk-thresholds', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ thresholds }),
      })
      const data = await res.json()
      if (res.ok) {
        setResult({ success: true, message: 'Global risk thresholds updated' })
      } else {
        setResult({ success: false, message: data.error ?? 'Failed to update' })
      }
    } catch (err: any) {
      setResult({ success: false, message: err?.message ?? 'Network error' })
    } finally {
      setSubmitting(false)
    }
  }

  const resetToDefaults = () => {
    const defaults: ThresholdOverrides = {}
    for (const t of DEFAULT_RISK_THRESHOLDS) {
      defaults[t.metric] = { warningLevel: t.warningLevel, criticalLevel: t.criticalLevel }
    }
    setThresholds(defaults)
    setResult(null)
  }

  const updateLevel = (metric: string, field: 'warningLevel' | 'criticalLevel', value: string, unit: RiskThreshold['unit']) => {
    const parsed = parseInput(value, unit)
    if (Number.isFinite(parsed)) {
      setThresholds(prev => ({
        ...prev,
        [metric]: { ...prev[metric], [field]: parsed },
      }))
      setResult(null)
    }
  }

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
      {/* Collapsible header */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <svg className="h-5 w-5 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
          </svg>
          <div>
            <span className="text-sm font-semibold text-gray-900 dark:text-white">Platform Risk Threshold Floor</span>
            <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
              Minimum thresholds for all funds. Fund managers can tighten but not loosen.
            </p>
          </div>
        </div>
        <svg
          className={`h-4 w-4 text-gray-400 transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Body */}
      {expanded && (
        <div className="px-5 pb-5 border-t border-gray-200 dark:border-gray-700">
          {loading ? (
            <div className="py-6 text-center text-sm text-gray-400">Loading thresholds...</div>
          ) : (
            <>
              <div className="space-y-3 mt-4">
                {DEFAULT_RISK_THRESHOLDS.map(t => {
                  const current = thresholds[t.metric]
                  if (!current) return null

                  return (
                    <div key={t.metric} className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm font-medium text-gray-900 dark:text-white">{t.label}</span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded ${t.higherIsBad ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'}`}>
                          {t.higherIsBad ? 'Higher = riskier' : 'Lower = riskier'}
                        </span>
                      </div>
                      <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-2">{t.description}</p>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-medium text-amber-600 dark:text-amber-400 mb-0.5 uppercase">
                            Warning {t.unit === 'percentage' ? '(%)' : `(${t.unit})`}
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={toInputValue(current.warningLevel, t.unit)}
                            onChange={(e) => updateLevel(t.metric, 'warningLevel', e.target.value, t.unit)}
                            className="w-full border border-gray-200 dark:border-gray-600 rounded px-2 py-1.5 text-sm text-gray-900 dark:text-white bg-white dark:bg-gray-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-medium text-red-600 dark:text-red-400 mb-0.5 uppercase">
                            Critical {t.unit === 'percentage' ? '(%)' : `(${t.unit})`}
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={toInputValue(current.criticalLevel, t.unit)}
                            onChange={(e) => updateLevel(t.metric, 'criticalLevel', e.target.value, t.unit)}
                            className="w-full border border-gray-200 dark:border-gray-600 rounded px-2 py-1.5 text-sm text-gray-900 dark:text-white bg-white dark:bg-gray-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>

              {result && (
                <p role="alert" className={`text-xs mt-3 ${result.success ? 'text-green-600' : 'text-red-600'}`}>
                  {result.message}
                </p>
              )}

              <div className="flex gap-3 mt-4">
                <button
                  onClick={resetToDefaults}
                  className="px-3 py-2 text-xs font-medium text-gray-600 dark:text-gray-400 border border-gray-200 dark:border-gray-700 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                >
                  Reset to Defaults
                </button>
                <button
                  onClick={handleSave}
                  disabled={submitting}
                  className="flex-1 px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
                >
                  {submitting ? 'Saving...' : 'Save Global Thresholds'}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
