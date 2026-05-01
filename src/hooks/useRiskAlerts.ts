'use client'

/**
 * useRiskAlerts Hook
 *
 * Monitors live risk metrics for managed products and fires alerts when
 * configurable thresholds are breached.
 *
 * Two-tier threshold system:
 *   1. Admin floor — platform-wide minimums set in appConfig.json via
 *      PUT /api/risk-thresholds (admin only). Cannot be loosened by fund managers.
 *   2. Per-product overrides — fund managers can tighten thresholds for their
 *      own funds via PUT /api/products/[vault]/risk-thresholds. The API validates
 *      overrides are stricter than the admin floor.
 *
 * Merge priority: per-product override > admin floor > hardcoded defaults
 *
 * Thresholds are calibrated for crypto hedge funds:
 *   - Max Drawdown: Warning 15%, Critical 30% (prime brokers margin-call at 25-35%)
 *   - Volatility: Warning 40%, Critical 80% (BTC alone = 60-80%)
 *   - VaR 95%: Warning 3%, Critical 7% (traditional = 2%)
 *   - HHI: Warning 2500, Critical 5000 (DOJ/FTC standard)
 *   - Sharpe/Sortino: Warning <0.5/<0.8, Critical <0 (CFA Institute)
 *
 * Requirements: Risk monitoring & liquidation prevention
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import type { RiskThreshold, RiskAlert, RiskAlertSeverity } from '@/types'
import type { RiskSnapshot } from '@/components/dashboard/ProductRiskMetrics'
import {
  clearPersistedAckIfPresent,
  persistAck,
  persistAckMany,
  readPersistedAck,
} from '@/lib/riskAlertAckStorage'

// ─── Default Thresholds (Crypto Fund Calibration) ──────────────────────────

export const DEFAULT_RISK_THRESHOLDS: RiskThreshold[] = [
  {
    metric: 'maxDrawdown',
    label: 'Maximum Drawdown',
    warningLevel: 0.15,
    criticalLevel: 0.30,
    higherIsBad: true,
    unit: 'percentage',
    description: 'Peak-to-trough portfolio decline. Prime brokers typically force-liquidate at 25-35% for crypto funds.',
  },
  {
    metric: 'volatility',
    label: 'Annualized Volatility',
    warningLevel: 0.40,
    criticalLevel: 0.80,
    higherIsBad: true,
    unit: 'percentage',
    description: 'Portfolio return variability. Crypto markets average 60-80% for single assets; a diversified fund should be lower.',
  },
  {
    metric: 'var95',
    label: 'Value at Risk (95%)',
    warningLevel: 0.03,
    criticalLevel: 0.07,
    higherIsBad: true,
    unit: 'percentage',
    description: 'Maximum expected daily loss at 95% confidence. Traditional funds flag at 2%; crypto at 3-5% is standard.',
  },
  {
    metric: 'var99',
    label: 'Value at Risk (99%)',
    warningLevel: 0.05,
    criticalLevel: 0.10,
    higherIsBad: true,
    unit: 'percentage',
    description: 'Maximum expected daily loss at 99% confidence. Tail risk indicator for extreme market conditions.',
  },
  {
    metric: 'hhi',
    label: 'Concentration Risk (HHI)',
    warningLevel: 2500,
    criticalLevel: 5000,
    higherIsBad: true,
    unit: 'index',
    description: 'Herfindahl-Hirschman Index. DOJ standard: <1500 diversified, 1500-2500 moderate, >2500 concentrated.',
  },
  {
    metric: 'sharpeRatio',
    label: 'Sharpe Ratio',
    warningLevel: 0.5,
    criticalLevel: 0,
    higherIsBad: false,
    unit: 'ratio',
    description: 'Risk-adjusted return. Below 0.5 = sub-par for a fund; below 0 = destroying value vs risk-free rate.',
  },
  {
    metric: 'sortinoRatio',
    label: 'Sortino Ratio',
    warningLevel: 0.8,
    criticalLevel: 0,
    higherIsBad: false,
    unit: 'ratio',
    description: 'Downside risk-adjusted return. Below 0.8 = poor downside management; below 0 = negative risk-adjusted returns.',
  },
]

// Re-export for convenience
export type { RiskSnapshot }

export interface ProductRiskState {
  vaultAddress: string
  productName: string
  risk: RiskSnapshot | null
  alerts: RiskAlert[]
}

// ─── Threshold override types (mirrors productRegistry types) ──────────────

interface ThresholdLevels {
  warningLevel: number
  criticalLevel: number
}

type ThresholdOverrides = Record<string, ThresholdLevels>

// ─── Recommendations by metric ─────────────────────────────────────────────

const RECOMMENDATIONS: Record<string, { warning: string; critical: string }> = {
  maxDrawdown: {
    warning: 'Consider reducing position sizes or increasing hedging. Review portfolio for correlated assets that amplify drawdowns.',
    critical: 'IMMEDIATE ACTION REQUIRED: Reduce exposure aggressively. Consider moving to stablecoins. Drawdown at this level risks investor redemptions and potential liquidation.',
  },
  volatility: {
    warning: 'Portfolio volatility is elevated. Consider rebalancing toward lower-volatility assets or reducing leverage.',
    critical: 'Extreme volatility detected. Shift allocation toward stablecoins and hedged positions. This level may trigger prime broker margin requirements.',
  },
  var95: {
    warning: 'Daily loss potential is elevated. Review position sizing and correlation exposure.',
    critical: 'Daily loss risk is extreme. Reduce concentrated positions and increase cash/stablecoin allocation immediately.',
  },
  var99: {
    warning: 'Tail risk is elevated. Ensure adequate liquidity reserves for potential extreme market moves.',
    critical: 'Severe tail risk exposure. Fund is vulnerable to catastrophic loss in a market crash. Implement protective hedges immediately.',
  },
  hhi: {
    warning: 'Portfolio is moderately concentrated. Consider diversifying across more assets or rebalancing weights.',
    critical: 'Dangerously concentrated portfolio. A single asset failure could devastate the fund. Diversify immediately.',
  },
  sharpeRatio: {
    warning: 'Risk-adjusted returns are sub-par. Review whether current positions justify their risk level.',
    critical: 'Fund is destroying value relative to the risk-free rate. Fundamental strategy review is needed — consider de-risking.',
  },
  sortinoRatio: {
    warning: 'Downside risk management is weak. Review stop-loss levels and hedging strategies.',
    critical: 'Severe downside risk exposure. The fund is generating negative risk-adjusted returns. Immediate de-risking recommended.',
  },
}

// ─── Threshold merging helper ──────────────────────────────────────────────

/**
 * Merge thresholds: per-product override > admin floor > hardcoded defaults.
 * Returns a new RiskThreshold[] with the most specific levels applied.
 */
function mergeThresholds(
  defaults: RiskThreshold[],
  adminFloor: ThresholdOverrides | null,
  productOverrides: ThresholdOverrides | null,
): RiskThreshold[] {
  return defaults.map(t => {
    let { warningLevel, criticalLevel } = t
    const admin = adminFloor?.[t.metric]
    const product = productOverrides?.[t.metric]

    // Apply admin floor first
    if (admin) {
      warningLevel = admin.warningLevel
      criticalLevel = admin.criticalLevel
    }

    // Apply per-product override (already validated to be stricter by the API)
    if (product) {
      warningLevel = product.warningLevel
      criticalLevel = product.criticalLevel
    }

    return { ...t, warningLevel, criticalLevel }
  })
}

// ─── Hook ──────────────────────────────────────────────────────────────────

interface UseRiskAlertsOptions {
  /** Minimum seconds between re-triggering the same alert at the same severity */
  cooldownSeconds?: number
  /** When set, acknowledgements are restored across visits (localStorage). */
  walletAddress?: string | null
}

interface UseRiskAlertsReturn {
  alerts: RiskAlert[]
  criticalAlerts: RiskAlert[]
  warningAlerts: RiskAlert[]
  hasUnacknowledgedCritical: boolean
  acknowledgeAlert: (alertId: string) => void
  acknowledgeAll: () => void
  dismissAlert: (alertId: string) => void
  updateRiskSnapshot: (vaultAddress: string, productName: string, snapshot: RiskSnapshot) => void
  /** The effective thresholds (defaults, possibly overridden by admin floor) */
  thresholds: RiskThreshold[]
  /** Admin floor loaded from API */
  adminFloor: ThresholdOverrides | null
  /** Per-product overrides loaded from API, keyed by vault address */
  productOverrides: Map<string, ThresholdOverrides>
  /** Fetch per-product overrides for a vault (called by ManagedProductCard) */
  loadProductOverrides: (vaultAddress: string) => void
  /** Refresh admin floor from API */
  refreshAdminFloor: () => void
}

export function useRiskAlerts(options: UseRiskAlertsOptions = {}): UseRiskAlertsReturn {
  const { cooldownSeconds = 300, walletAddress = null } = options

  const [alerts, setAlerts] = useState<RiskAlert[]>([])
  const [adminFloor, setAdminFloor] = useState<ThresholdOverrides | null>(null)
  const [productOverridesMap, setProductOverridesMap] = useState<Map<string, ThresholdOverrides>>(new Map())
  const lastTriggered = useRef<Map<string, { severity: RiskAlertSeverity; at: number }>>(new Map())
  // Tracks the last-observed severity per metric so we only fire on transitions (edge-trigger).
  const lastSeverity = useRef<Map<string, RiskAlertSeverity | null>>(new Map())

  // Fetch admin floor on mount
  const fetchAdminFloor = useCallback(async () => {
    try {
      const res = await fetch('/api/risk-thresholds')
      if (res.ok) {
        const data = await res.json()
        setAdminFloor(data.thresholds ?? null)
      }
    } catch {
      // Fall back to hardcoded defaults silently
    }
  }, [])

  useEffect(() => { fetchAdminFloor() }, [fetchAdminFloor])

  // Load per-product overrides
  const loadProductOverrides = useCallback(async (vaultAddress: string) => {
    try {
      const token = typeof window !== 'undefined'
        ? localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
        : null
      const res = await fetch(`/api/products/${vaultAddress}/risk-thresholds`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (res.ok) {
        const data = await res.json()
        if (data.productOverrides) {
          setProductOverridesMap(prev => {
            const next = new Map(prev)
            next.set(vaultAddress.toLowerCase(), data.productOverrides)
            return next
          })
        }
      }
    } catch {
      // Silently ignore — use defaults
    }
  }, [])

  // Compute effective thresholds (admin floor applied to defaults)
  const effectiveBaseThresholds = mergeThresholds(DEFAULT_RISK_THRESHOLDS, adminFloor, null)

  const evaluateThresholds = useCallback(
    (vaultAddress: string, productName: string, snapshot: RiskSnapshot) => {
      const now = Date.now()
      const newAlerts: RiskAlert[] = []

      // Some metrics produce misleading zeros before enough price history exists:
      //   - volatility/sharpe/sortino: stddev requires ≥2 returns, so they're 0 with 1 return
      //     → sharpe/sortino critical threshold is 0, so they'd fire false critical alerts
      //   - var95/var99: valueAtRisk() explicitly returns 0 when length < 2
      // maxDrawdown and hhi are meaningful from the first data point and are NOT gated.
      const needsTwoReturns = new Set(['sharpeRatio', 'sortinoRatio', 'volatility', 'var95', 'var99'])
      const needsOneReturn = new Set(['maxDrawdown'])
      const hasOneReturn = snapshot.dailyReturns.length >= 1
      const hasTwoReturns = snapshot.dailyReturns.length >= 2

      // Get per-product overrides for this vault
      const productOverrides = productOverridesMap.get(vaultAddress.toLowerCase()) ?? null

      // Merge: defaults + admin floor + per-product overrides
      const thresholds = mergeThresholds(DEFAULT_RISK_THRESHOLDS, adminFloor, productOverrides)

      for (const threshold of thresholds) {
        // Skip metrics that produce false zeros without enough price history
        if (needsTwoReturns.has(threshold.metric) && !hasTwoReturns) continue
        if (needsOneReturn.has(threshold.metric) && !hasOneReturn) continue

        const value = snapshot[threshold.metric as keyof RiskSnapshot] as number
        if (value === undefined || value === null || !Number.isFinite(value)) continue

        let severity: RiskAlertSeverity | null = null

        if (threshold.higherIsBad) {
          if (value >= threshold.criticalLevel) severity = 'critical'
          else if (value >= threshold.warningLevel) severity = 'warning'
        } else {
          if (value <= threshold.criticalLevel) severity = 'critical'
          else if (value <= threshold.warningLevel) severity = 'warning'
        }

        const edgeKey = `${vaultAddress}:${threshold.metric}`

        if (!severity) {
          // Metric back inside safe band — clear so next breach fires fresh
          lastSeverity.current.set(edgeKey, null)
          if (walletAddress) {
            clearPersistedAckIfPresent(walletAddress, vaultAddress, threshold.metric)
          }
          continue
        }

        // Edge-trigger: only fire when severity changes (null→warning, warning→critical, etc.)
        const prevSeverity = lastSeverity.current.get(edgeKey) ?? null
        if (prevSeverity === severity) continue

        // Soft jitter guard: suppress re-fire within 60s even on edge (handles threshold oscillation)
        const last = lastTriggered.current.get(edgeKey)
        if (last && last.severity === severity && now - last.at < 60_000) continue

        lastSeverity.current.set(edgeKey, severity)
        lastTriggered.current.set(edgeKey, { severity, at: now })

        const recommendations = RECOMMENDATIONS[threshold.metric]
        newAlerts.push({
          id: `${vaultAddress}-${threshold.metric}-${now}`,
          productName,
          vaultAddress,
          metric: threshold.metric,
          metricLabel: threshold.label,
          currentValue: value,
          threshold: severity === 'critical' ? threshold.criticalLevel : threshold.warningLevel,
          severity,
          unit: threshold.unit,
          description: threshold.description,
          recommendation: severity === 'critical'
            ? (recommendations?.critical ?? 'Take immediate action to reduce risk.')
            : (recommendations?.warning ?? 'Monitor closely and consider adjusting positions.'),
          triggeredAt: new Date(),
          acknowledged: false,
        })
      }

      if (newAlerts.length > 0) {
        setAlerts(prev => {
          const replaceKeys = new Set(newAlerts.map(a => `${a.vaultAddress}:${a.metric}`))
          const prevByKey = new Map(prev.map(a => [`${a.vaultAddress}:${a.metric}`, a]))
          const filtered = prev.filter(a => !replaceKeys.has(`${a.vaultAddress}:${a.metric}`))
          const merged = newAlerts.map(n => {
            const old = prevByKey.get(`${n.vaultAddress}:${n.metric}`)
            if (old?.acknowledged && old.severity === n.severity) {
              return { ...n, acknowledged: true }
            }
            const persisted = readPersistedAck(walletAddress, n.vaultAddress, n.metric)
            if (persisted === n.severity) {
              return { ...n, acknowledged: true }
            }
            return n
          })
          return [...filtered, ...merged]
        })
      }
    },
    [adminFloor, productOverridesMap, cooldownSeconds, walletAddress],
  )

  const updateRiskSnapshot = useCallback(
    (vaultAddress: string, productName: string, snapshot: RiskSnapshot) => {
      evaluateThresholds(vaultAddress, productName, snapshot)
    },
    [evaluateThresholds],
  )

  const acknowledgeAlert = useCallback((alertId: string) => {
    setAlerts(prev => {
      const target = prev.find(a => a.id === alertId)
      if (target && walletAddress) {
        persistAck(walletAddress, target.vaultAddress, target.metric, target.severity)
      }
      return prev.map(a => (a.id === alertId ? { ...a, acknowledged: true } : a))
    })
  }, [walletAddress])

  const acknowledgeAll = useCallback(() => {
    setAlerts(prev => {
      if (walletAddress) {
        const toStore = prev
          .filter(a => !a.acknowledged)
          .map(a => ({
            vaultAddress: a.vaultAddress,
            metric: a.metric,
            severity: a.severity,
          }))
        persistAckMany(walletAddress, toStore)
      }
      return prev.map(a => ({ ...a, acknowledged: true }))
    })
  }, [walletAddress])

  const dismissAlert = useCallback((alertId: string) => {
    setAlerts(prev => prev.filter(a => a.id !== alertId))
  }, [])

  const criticalAlerts = alerts.filter(a => a.severity === 'critical')
  const warningAlerts = alerts.filter(a => a.severity === 'warning')
  const hasUnacknowledgedCritical = criticalAlerts.some(a => !a.acknowledged)

  return {
    alerts,
    criticalAlerts,
    warningAlerts,
    hasUnacknowledgedCritical,
    acknowledgeAlert,
    acknowledgeAll,
    dismissAlert,
    updateRiskSnapshot,
    thresholds: effectiveBaseThresholds,
    adminFloor,
    productOverrides: productOverridesMap,
    loadProductOverrides,
    refreshAdminFloor: fetchAdminFloor,
  }
}
