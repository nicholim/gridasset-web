'use client'

/**
 * RiskThresholdConfigPanel
 *
 * Modal for fund managers to configure per-product risk alert thresholds.
 * Thresholds can only be tightened relative to the admin floor — loosening
 * is rejected by the API with a clear error message.
 *
 * Shows the admin floor as reference so the fund manager knows the bounds.
 */

import { useState, useEffect } from 'react'
import { ModalPortal } from '@/components/common/ModalPortal'
import type { Product } from '@/types/dashboard'
import { DEFAULT_RISK_THRESHOLDS } from '@/hooks/useRiskAlerts'
import type { RiskThreshold } from '@/types'

interface ThresholdLevels {
  warningLevel: number
  criticalLevel: number
}

type ThresholdOverrides = Record<string, ThresholdLevels>

interface RiskThresholdConfigPanelProps {
  product: Product
  onClose: () => void
  onSaved?: () => void
}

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

export default function RiskThresholdConfigPanel({
  product,
  onClose,
  onSaved,
}: RiskThresholdConfigPanelProps) {
  const [adminFloor, setAdminFloor] = useState<ThresholdOverrides>({})
  const [overrides, setOverrides] = useState<ThresholdOverrides>({})
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null)

  // Fetch current thresholds
  useEffect(() => {
    async function load() {
      try {
        const token = localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
        const res = await fetch(`/api/products/${product.vaultAddress}/risk-thresholds`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
        if (res.ok) {
          const data = await res.json()
          setAdminFloor(data.adminFloor ?? {})

          // Initialize overrides: use existing per-product values, or fall back to admin floor / defaults
          const initial: ThresholdOverrides = {}
          for (const t of DEFAULT_RISK_THRESHOLDS) {
            const existing = data.productOverrides?.[t.metric]
            const admin = data.adminFloor?.[t.metric]
            initial[t.metric] = existing ?? admin ?? { warningLevel: t.warningLevel, criticalLevel: t.criticalLevel }
          }
          setOverrides(initial)
        } else {
          const initial: ThresholdOverrides = {}
          for (const t of DEFAULT_RISK_THRESHOLDS) {
            initial[t.metric] = { warningLevel: t.warningLevel, criticalLevel: t.criticalLevel }
          }
          setOverrides(initial)
        }
      } catch {
        // Use defaults
        const initial: ThresholdOverrides = {}
        for (const t of DEFAULT_RISK_THRESHOLDS) {
          initial[t.metric] = { warningLevel: t.warningLevel, criticalLevel: t.criticalLevel }
        }
        setOverrides(initial)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [product.vaultAddress])

  // Lock body scroll
  useEffect(() => {
    const scrollY = window.scrollY
    document.body.style.overflow = 'hidden'
    document.body.style.position = 'fixed'
    document.body.style.top = `-${scrollY}px`
    document.body.style.width = '100%'
    return () => {
      document.body.style.overflow = ''
      document.body.style.position = ''
      document.body.style.top = ''
      document.body.style.width = ''
      window.scrollTo(0, scrollY)
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setResult(null)
    try {
      const token = localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
      const res = await fetch(`/api/products/${product.vaultAddress}/risk-thresholds`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ overrides }),
      })
      const data = await res.json()
      if (res.ok) {
        setResult({ success: true, message: 'Risk thresholds updated successfully' })
        onSaved?.()
      } else {
        setResult({ success: false, message: data.error ?? 'Failed to update thresholds' })
      }
    } catch (err: any) {
      setResult({ success: false, message: err?.message ?? 'Network error' })
    } finally {
      setSubmitting(false)
    }
  }

  const updateLevel = (metric: string, field: 'warningLevel' | 'criticalLevel', value: string, unit: RiskThreshold['unit']) => {
    const parsed = parseInput(value, unit)
    if (Number.isFinite(parsed)) {
      setOverrides(prev => ({
        ...prev,
        [metric]: { ...prev[metric], [field]: parsed },
      }))
    }
  }

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-xl shadow-xl w-full max-w-lg max-h-[80vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex justify-between items-center px-5 py-4 border-b border-gray-200 dark:border-gray-700">
          <div>
            <h3 className="font-semibold text-gray-900 dark:text-white">Risk Thresholds — {product.name}</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Set stricter thresholds for this fund. Cannot be looser than admin floor.
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-lg">
            ✕
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center justify-center py-8 text-sm text-gray-400">Loading...</div>
          ) : (
            <div className="space-y-4">
              {DEFAULT_RISK_THRESHOLDS.map(t => {
                const current = overrides[t.metric]
                const floor = adminFloor[t.metric]
                if (!current) return null

                return (
                  <div key={t.metric} className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium text-gray-900 dark:text-white">{t.label}</span>
                      {floor && (
                        <span className="text-[10px] text-gray-400 dark:text-gray-500">
                          Admin floor: {formatDisplay(floor.warningLevel, t.unit)} / {formatDisplay(floor.criticalLevel, t.unit)}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-2">{t.description}</p>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] font-medium text-amber-600 dark:text-amber-400 mb-0.5 uppercase">
                          Warning
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={toInputValue(current.warningLevel, t.unit)}
                          onChange={(e) => updateLevel(t.metric, 'warningLevel', e.target.value, t.unit)}
                          className="w-full border border-gray-200 dark:border-gray-600 rounded px-2 py-1.5 text-sm text-gray-900 dark:text-white bg-white dark:bg-gray-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                        />
                        <span className="text-[10px] text-gray-400">{t.unit === 'percentage' ? '%' : t.unit}</span>
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-red-600 dark:text-red-400 mb-0.5 uppercase">
                          Critical
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={toInputValue(current.criticalLevel, t.unit)}
                          onChange={(e) => updateLevel(t.metric, 'criticalLevel', e.target.value, t.unit)}
                          className="w-full border border-gray-200 dark:border-gray-600 rounded px-2 py-1.5 text-sm text-gray-900 dark:text-white bg-white dark:bg-gray-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                        />
                        <span className="text-[10px] text-gray-400">{t.unit === 'percentage' ? '%' : t.unit}</span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {result && (
            <p role="alert" className={`text-xs mt-3 ${result.success ? 'text-green-600' : 'text-red-600'}`}>
              {result.message}
            </p>
          )}
        </form>

        {/* Footer */}
        <div className="flex gap-3 px-5 py-4 border-t border-gray-200 dark:border-gray-700">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 rounded-lg bg-gray-50 hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting || loading}
            className="flex-1 px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {submitting ? 'Saving...' : 'Save Thresholds'}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  )
}
