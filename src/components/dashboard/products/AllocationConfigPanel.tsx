'use client'

import { useState, useEffect } from 'react'
import type { Product, AllocationSlice } from '@/types/dashboard'
import ModalPortal, { useLockBodyScroll } from '../ModalPortal'
import SymbolAutocomplete from '../SymbolAutocomplete'
import { ASSET_CLASSES } from '../blockchain/constants'

function AllocationConfigPanel({
  product,
  onClose,
  onSaved,
  submittingLabel,
}: {
  product: Product
  onClose: () => void
  onSaved: (allocation: AllocationSlice[]) => void
  submittingLabel?: string
}) {
  const [rows, setRows] = useState<AllocationSlice[]>(
    product.targetAllocation && product.targetAllocation.length > 0
      ? product.targetAllocation.map((s) => ({ ...s }))
      : [{ symbol: '', targetPct: 100, assetClass: 'Cryptocurrency', priceSource: 'binance' }],
  )
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null)

  // Lock body scroll when modal is open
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

  const total = rows.reduce((sum, r) => sum + (Number(r.targetPct) || 0), 0)
  const totalOk = Math.abs(total - 100) < 0.01

  const updateRow = (index: number, patch: Partial<AllocationSlice>) => {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  }

  const addRow = () =>
    setRows((prev) => [
      ...prev,
      { symbol: '', targetPct: 0, assetClass: 'Cryptocurrency', priceSource: 'binance' },
    ])

  const removeRow = (index: number) =>
    setRows((prev) => prev.filter((_, i) => i !== index))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!totalOk) return
    setSubmitting(true)
    setResult(null)
    try {
      const token = typeof window !== 'undefined'
        ? localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
        : null
      const res = await fetch(`/api/products/${product.vaultAddress}/allocation`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ allocation: rows }),
      })
      const data = await res.json()
      if (res.ok) {
        setResult({ success: true, message: 'Allocation updated successfully' })
        onSaved(rows)
      } else {
        setResult({ success: false, message: data.error ?? 'Failed to update allocation' })
      }
    } catch (err: any) {
      setResult({ success: false, message: err?.message ?? 'Network error' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <ModalPortal>
      <div 
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        onClick={onClose}
      >
        <div 
          className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-2xl p-5 max-h-[90vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-white">Edit Allocation — {product.name}</h3>
            <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-400">✕</button>
          </div>

        <form onSubmit={handleSubmit}>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">Type 2+ letters for suggestions. Price source auto-detected.</p>
          
          {/* Column Headers */}
          <div className="grid grid-cols-[2fr_50px_1fr_24px] gap-2 mb-1.5 px-1">
            <span className="text-xs font-medium text-gray-600 dark:text-gray-400">Asset Symbol</span>
            <span className="text-xs font-medium text-gray-600 dark:text-gray-400 text-center">%</span>
            <span className="text-xs font-medium text-gray-600 dark:text-gray-400">Type</span>
            <span></span>
          </div>

          {/* Rows */}
          <div className="space-y-1.5">
            {rows.map((row, i) => (
              <div key={i} className="grid grid-cols-[2fr_50px_1fr_24px] gap-2 items-center">
                <SymbolAutocomplete
                  value={row.symbol}
                  onChange={(symbol, assetClass, priceSource) => {
                    updateRow(i, { symbol, assetClass, priceSource: priceSource as AllocationSlice['priceSource'] })
                  }}
                  className="border border-gray-200 dark:border-gray-700 rounded px-2 py-1.5 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:bg-white dark:focus:bg-gray-600 focus:border-blue-500 outline-none uppercase"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.01}
                  value={row.targetPct}
                  onChange={(e) => updateRow(i, { targetPct: parseFloat(e.target.value) || 0 })}
                  className="border border-gray-200 dark:border-gray-700 rounded px-2 py-1.5 text-sm text-center text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:bg-white dark:focus:bg-gray-600 focus:border-blue-500 outline-none"
                  required
                />
                <select
                  value={row.assetClass}
                  onChange={(e) => updateRow(i, { assetClass: e.target.value })}
                  className="border border-gray-200 dark:border-gray-700 rounded px-1.5 py-1.5 text-xs text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:bg-white dark:focus:bg-gray-600 focus:border-blue-500 outline-none"
                >
                  {ASSET_CLASSES.map((ac) => (
                    <option key={ac} value={ac}>{ac}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => removeRow(i)}
                  disabled={rows.length === 1}
                  aria-label={`Remove ${row.symbol}`}
                  className="text-gray-400 dark:text-gray-500 hover:text-red-500 disabled:opacity-30 text-lg leading-none"
                >
                  ×
                </button>
              </div>
            ))}
          </div>

          {/* Add row */}
          <button
            type="button"
            onClick={addRow}
            className="mt-3 text-xs text-blue-600 hover:underline"
          >
            + Add asset
          </button>

          {/* Total indicator */}
          <div className={`mt-3 text-sm font-medium ${totalOk ? 'text-green-600' : 'text-red-600'}`}>
            Total: {total.toFixed(2)}% {totalOk ? '✓' : '(must equal 100%)'}
          </div>

          {result && (
            <p role="alert" className={`mt-2 text-xs ${result.success ? 'text-green-600' : 'text-red-600'}`}>
              {result.message}
            </p>
          )}

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 rounded-lg bg-gray-50 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !totalOk}
              className="flex-1 px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {submitting ? (submittingLabel ?? 'Saving…') : 'Save Allocation'}
            </button>
          </div>
        </form>
        </div>
      </div>
    </ModalPortal>
  )
}

export default AllocationConfigPanel
