'use client'

import { useState, useEffect, useRef } from 'react'
import { ethers } from 'ethers'
import { revealTrade } from '@/lib/privateTrade'
import { usePrivateTradeStatus } from '@/hooks/usePrivateTradeStatus'
import {
  loadPendingReveals,
  saveRevealPreimage,
  removeRevealPreimage,
  type StoredReveal,
} from '@/lib/pendingReveals'
import { encryptReveals, decryptReveals } from '@/lib/revealCrypto'

function normaliseError(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { shortMessage?: string; reason?: string; message?: string }
    return e.shortMessage ?? e.reason ?? e.message ?? 'Unknown error'
  }
  return String(err)
}

// ─── Single row ───────────────────────────────────────────────────────────────

function RevealRow({
  reveal,
  signer,
  onRevealed,
}: {
  reveal: StoredReveal
  signer: ethers.Wallet
  onRevealed: (commitmentHex: string) => void
}) {
  const { status, loading: statusLoading } = usePrivateTradeStatus(reveal.commitmentHex)
  const [revealing, setRevealing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const canReveal = status === 'revealable'
  const isRevealed = status === 'revealed'

  useEffect(() => {
    if (isRevealed) onRevealed(reveal.commitmentHex)
  }, [isRevealed, reveal.commitmentHex, onRevealed])

  async function handleReveal() {
    setRevealing(true)
    setError(null)
    try {
      const tx = await revealTrade(signer, {
        commitmentHash: reveal.commitmentHex,
        tokenIn:   BigInt(reveal.tokenIn),
        tokenOut:  BigInt(reveal.tokenOut),
        amountIn:  BigInt(reveal.amountIn),
        amountOut: BigInt(reveal.amountOut),
        salt:      BigInt(reveal.salt),
      })
      await tx.wait()
      onRevealed(reveal.commitmentHex)
    } catch (err) {
      setError(normaliseError(err))
    } finally {
      setRevealing(false)
    }
  }

  return (
    <div className="flex items-start justify-between gap-3 py-2.5 border-b border-purple-100 dark:border-purple-800/40 last:border-0">
      <div className="space-y-1 min-w-0">
        <p className="text-xs font-mono text-gray-700 dark:text-gray-300 truncate">
          {reveal.commitmentHex.slice(0, 10)}…{reveal.commitmentHex.slice(-6)}
        </p>
        {statusLoading && !status && (
          <span className="text-[10px] text-gray-400">Checking status…</span>
        )}
        {status && (
          <span className={`inline-block text-[10px] px-1.5 py-px rounded font-medium ${
            canReveal
              ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
              : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
          }`}>
            {status}
          </span>
        )}
        {!canReveal && status && status !== 'expired' && status !== 'revealed' && (
          <p className="text-[10px] text-gray-400 dark:text-gray-500">
            Waiting for reveal delay…
          </p>
        )}
        {error && <p className="text-xs text-red-600 dark:text-red-400 break-all">{error}</p>}
      </div>
      <button
        type="button"
        onClick={() => void handleReveal()}
        disabled={!canReveal || revealing}
        className="shrink-0 px-3 py-1 text-xs font-medium text-white bg-purple-600 hover:bg-purple-700 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {revealing ? 'Revealing…' : 'Reveal'}
      </button>
    </div>
  )
}

// ─── Panel ────────────────────────────────────────────────────────────────────

export default function RevealTradePanel({ signer }: { signer: ethers.Wallet }) {
  const [reveals, setReveals]       = useState<StoredReveal[]>([])
  const [cryptoError, setCryptoError] = useState<string | null>(null)
  const [cryptoBusy,  setCryptoBusy]  = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setReveals(loadPendingReveals())
  }, [])

  function handleRevealed(commitmentHex: string) {
    removeRevealPreimage(commitmentHex)
    setReveals(prev => prev.filter(r => r.commitmentHex !== commitmentHex))
  }

  // ── Encrypted download ────────────────────────────────────────────────────

  async function handleDownload() {
    setCryptoError(null)
    setCryptoBusy(true)
    try {
      const encrypted = await encryptReveals(signer.privateKey, reveals)
      const blob = new Blob([encrypted], { type: 'application/json' })
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      a.href     = url
      a.download = `zk-reveals-${Date.now()}.enc.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setCryptoError('Download failed: ' + normaliseError(err))
    } finally {
      setCryptoBusy(false)
    }
  }

  // ── Encrypted upload ──────────────────────────────────────────────────────

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setCryptoError(null)
    setCryptoBusy(true)
    try {
      const text = await file.text()
      const loaded = await decryptReveals(signer.privateKey, text)
      // Merge into existing — skip duplicates
      let updated = [...reveals]
      for (const r of loaded) {
        if (!updated.some(x => x.commitmentHex === r.commitmentHex)) {
          updated = [...updated, r]
          saveRevealPreimage(r)
        }
      }
      setReveals(updated)
    } catch {
      setCryptoError('Could not decrypt backup. Make sure you are using the same private key that created it.')
    } finally {
      setCryptoBusy(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  if (reveals.length === 0) {
    // Still show upload option so manager can restore from backup
    return (
      <div className="rounded-xl border border-purple-200 dark:border-purple-700 bg-purple-50 dark:bg-purple-900/10 px-5 py-4 space-y-2">
        <p className="text-xs font-semibold text-purple-700 dark:text-purple-400 uppercase tracking-wide">
          Pending Reveals
        </p>
        <p className="text-xs text-purple-500 dark:text-purple-500">
          No pending reveals. Restore from an encrypted backup file if you have one.
        </p>
        <label className="inline-flex items-center gap-1.5 cursor-pointer px-3 py-1.5 text-xs font-medium text-purple-700 dark:text-purple-400 border border-purple-300 dark:border-purple-600 rounded hover:bg-purple-100 dark:hover:bg-purple-900/30 transition-colors">
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
          </svg>
          Restore backup
          <input ref={fileInputRef} type="file" accept=".json" className="sr-only" onChange={handleFileChange} />
        </label>
        {cryptoError && <p className="text-xs text-red-600 dark:text-red-400">{cryptoError}</p>}
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-purple-200 dark:border-purple-700 bg-purple-50 dark:bg-purple-900/10 px-5 py-4 space-y-3">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-purple-700 dark:text-purple-400 uppercase tracking-wide">
            Pending Reveals
          </p>
          <p className="text-xs text-purple-600 dark:text-purple-500 mt-0.5">
            Publish trade details on-chain so investors can verify each trade matched its commitment.
          </p>
        </div>
        {/* Backup actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={cryptoBusy}
            title="Download encrypted backup (only decryptable with your private key)"
            className="p-1.5 text-purple-600 dark:text-purple-400 hover:bg-purple-100 dark:hover:bg-purple-900/30 rounded transition-colors disabled:opacity-40"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
          </button>
          <label
            title="Restore from encrypted backup"
            className="p-1.5 text-purple-600 dark:text-purple-400 hover:bg-purple-100 dark:hover:bg-purple-900/30 rounded transition-colors cursor-pointer"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
            <input ref={fileInputRef} type="file" accept=".json" className="sr-only" onChange={handleFileChange} />
          </label>
        </div>
      </div>

      {cryptoError && (
        <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded p-2">
          {cryptoError}
        </p>
      )}

      {/* Rows */}
      <div>
        {reveals.map(r => (
          <RevealRow
            key={r.commitmentHex}
            reveal={r}
            signer={signer}
            onRevealed={handleRevealed}
          />
        ))}
      </div>

      <p className="text-[10px] text-purple-500 dark:text-purple-600">
        Download keeps an encrypted backup readable only with your private key. Store it safely — losing the preimage makes this trade permanently unrevealable.
      </p>
    </div>
  )
}
