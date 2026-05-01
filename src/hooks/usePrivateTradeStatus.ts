'use client'

import { useState, useEffect, useRef } from 'react'
import type { CommitmentState } from '@/lib/privateTrade'

export type TradeLifecycleStatus =
  | 'committed'
  | 'executable'
  | 'executed'
  | 'revealable'
  | 'revealed'
  | 'expired'

export interface PrivateTradeStatusResult {
  status: TradeLifecycleStatus | null
  state: CommitmentState | null
  loading: boolean
  error: string | null
}

/**
 * Poll /api/private-trade/status every 10 s while status is 'committed' or
 * 'executable'. Stops automatically when status becomes terminal
 * ('executed', 'revealable', 'revealed', 'expired').
 *
 * Pass null for commitment to disable polling entirely.
 */
export function usePrivateTradeStatus(
  commitment: string | null,
): PrivateTradeStatusResult {
  const [status, setStatus] = useState<TradeLifecycleStatus | null>(null)
  const [state, setState] = useState<CommitmentState | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Keep a ref so the interval callback always sees the latest status value
  const statusRef = useRef<TradeLifecycleStatus | null>(null)
  statusRef.current = status

  useEffect(() => {
    if (!commitment) {
      setStatus(null)
      setState(null)
      setError(null)
      setLoading(false)
      return
    }

    let cancelled = false

    async function fetchStatus() {
      if (cancelled) return
      setLoading(true)
      try {
        const res = await fetch(
          `/api/private-trade/status?commitment=${encodeURIComponent(commitment!)}`,
        )
        if (cancelled) return
        if (!res.ok) {
          const body = await res.json().catch(() => ({}))
          throw new Error(body?.error ?? `HTTP ${res.status}`)
        }
        const json = await res.json()
        if (cancelled) return
        const data = json.data
        setStatus(data.lifecycleStatus)
        setError(null)
        // Reconstruct CommitmentState-shaped object from the API payload
        setState({
          committedAt:  BigInt(data.committedAt  ?? 0),
          expireBlock:  BigInt(data.expireBlock  ?? 0),
          revealBlock:  BigInt(data.revealBlock  ?? 0),
          spent:        Boolean(data.spent),
          revealed:     Boolean(data.revealed),
          manager:      data.manager     ?? '',
          comptroller:  data.comptroller ?? '',
          fundId:       BigInt(data.fundId ?? 0),
        })
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    // Fetch immediately, then poll
    fetchStatus()

    const POLL_TERMINAL = new Set<TradeLifecycleStatus>([
      'executed',
      'revealable',
      'revealed',
      'expired',
    ])

    const timer = setInterval(() => {
      // Stop polling once we reach a terminal state
      if (statusRef.current && POLL_TERMINAL.has(statusRef.current)) {
        clearInterval(timer)
        return
      }
      fetchStatus()
    }, 10_000)

    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [commitment])

  return { status, state, loading, error }
}
