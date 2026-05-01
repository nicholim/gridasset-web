'use client'

import { useState, useEffect } from 'react'
import { ethers } from 'ethers'
import { getSharedProvider } from '@/lib/rpcProvider'
import {
  PRIVATE_TRADE_ADDRESSES,
  PRIVATE_TRADE_MANAGER_ABI,
} from '@/lib/privateTrade'

interface RevealedTrade {
  commitment: string
  tokenIn: string
  tokenOut: string
  amountIn: string
  amountOut: string
}

interface Props {
  rpcUrl: string
  hideWhenEmpty?: boolean
}

function formatEth(raw: bigint): string {
  const divisor = 10n ** 18n
  const whole   = raw / divisor
  const frac    = raw % divisor
  const fracStr = frac.toString().padStart(18, '0').replace(/0+$/, '').slice(0, 6) || '0'
  return `${whole}.${fracStr}`
}

function shortHex(hex: string): string {
  return `${hex.slice(0, 10)}…${hex.slice(-6)}`
}

function toAddressDisplay(uint256: bigint): string {
  const hex = uint256.toString(16).padStart(40, '0')
  return `0x${hex}`
}

export default function PrivateTradeRevealViewer({ rpcUrl, hideWhenEmpty = false }: Props) {
  const [trades,  setTrades]  = useState<RevealedTrade[]>([])
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function fetchEvents() {
      setLoading(true)
      setError(null)
      try {
        const provider = getSharedProvider(rpcUrl)
        const ptm = new ethers.Contract(
          PRIVATE_TRADE_ADDRESSES.privateTradeManager,
          PRIVATE_TRADE_MANAGER_ABI,
          provider,
        )

        // Limit to last 10 000 blocks to avoid Alchemy timeout on free tier
        const latestBlock = await provider.getBlockNumber()
        const fromBlock   = Math.max(0, latestBlock - 10_000)

        const filter = ptm.filters.TradeRevealed()
        const events = await ptm.queryFilter(filter, fromBlock, 'latest')

        if (cancelled) return

        const parsed: RevealedTrade[] = events.map(raw => {
          // ethers v6 returns EventLog for known events
          const log = raw as ethers.EventLog
          const args = log.args
          return {
            commitment: args[0] as string,
            tokenIn:    toAddressDisplay(args[2] as bigint),
            tokenOut:   toAddressDisplay(args[3] as bigint),
            amountIn:   formatEth(args[4] as bigint),
            amountOut:  formatEth(args[5] as bigint),
          }
        })

        setTrades(parsed.reverse()) // most-recent first
      } catch (err) {
        if (!cancelled) {
          const e = err as { message?: string }
          setError(e?.message ?? 'Failed to load events')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchEvents()
    return () => { cancelled = true }
  }, [rpcUrl])

  if (hideWhenEmpty && !loading && !error && trades.length === 0) return null

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5">
      <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">
        Revealed Private Trades
      </h3>

      {loading && (
        <p className="text-sm text-gray-500 dark:text-gray-400">Loading events…</p>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {!loading && !error && trades.length === 0 && (
        <p className="text-sm text-gray-400 dark:text-gray-500">No trades revealed yet.</p>
      )}

      {!loading && !error && trades.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                <th className="pb-2 pr-4 font-medium">Commitment</th>
                <th className="pb-2 pr-4 font-medium">Token In</th>
                <th className="pb-2 pr-4 font-medium">Token Out</th>
                <th className="pb-2 pr-4 font-medium">Amount In</th>
                <th className="pb-2 font-medium">Amount Out</th>
              </tr>
            </thead>
            <tbody>
              {trades.map(t => (
                <tr
                  key={t.commitment}
                  className="border-b border-gray-100 dark:border-gray-700 last:border-0"
                >
                  <td className="py-2 pr-4 font-mono text-gray-700 dark:text-gray-300">
                    {shortHex(t.commitment)}
                  </td>
                  <td className="py-2 pr-4 font-mono text-gray-600 dark:text-gray-400">
                    {shortHex(t.tokenIn)}
                  </td>
                  <td className="py-2 pr-4 font-mono text-gray-600 dark:text-gray-400">
                    {shortHex(t.tokenOut)}
                  </td>
                  <td className="py-2 pr-4 text-gray-700 dark:text-gray-300">
                    {t.amountIn}
                  </td>
                  <td className="py-2 text-gray-700 dark:text-gray-300">
                    {t.amountOut}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
