'use client'

import { useState, useEffect } from 'react'
import type { Product, FeeStructure } from '@/types/dashboard'
import ModalPortal, { useLockBodyScroll } from '../ModalPortal'

function FeeConfigPanel({
  product,
  onClose,
}: {
  product: Product
  onClose: () => void
}) {
  const [fees, setFees] = useState<FeeStructure>({ ...product.fees })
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setResult(null)
    try {
      const token = typeof window !== 'undefined'
        ? localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
        : null
      const res = await fetch(`/api/products/${product.vaultAddress}/fees`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ fees }),
      })
      const data = await res.json()
      if (res.ok) {
        setResult({ success: true, message: 'Fees updated successfully' })
      } else {
        setResult({ success: false, message: data.error ?? 'Failed to update fees' })
      }
    } catch (err: any) {
      setResult({ success: false, message: err?.message ?? 'Network error' })
    } finally {
      setSubmitting(false)
    }
  }

  const feeField = (label: string, key: keyof FeeStructure) => (
    <div key={key}>
      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{label} (bps)</label>
      <input
        type="number"
        min={0}
        max={10000}
        value={fees[key]}
        onChange={(e) => setFees((f) => ({ ...f, [key]: Number(e.target.value) }))}
        className="w-full border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:bg-white dark:focus:bg-gray-600 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none transition-colors"
      />
    </div>
  )

  return (
    <ModalPortal>
      <div 
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        onClick={onClose}
      >
        <div 
          className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-sm p-5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-white">Edit Fees — {product.name}</h3>
            <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-400">✕</button>
          </div>
          <form onSubmit={handleSubmit} className="space-y-3">
          {feeField('Management', 'managementFeeBps')}
          {feeField('Performance', 'performanceFeeBps')}
          {feeField('Entry', 'entryFeeBps')}
          {feeField('Exit', 'exitFeeBps')}
          {result && (
            <p role="alert" className={`text-xs ${result.success ? 'text-green-600' : 'text-red-600'}`}>
              {result.message}
            </p>
          )}
          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose} className="flex-1 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 rounded-lg bg-gray-50 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors">
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {submitting ? 'Saving…' : 'Save'}
            </button>
          </div>
          </form>
        </div>
      </div>
    </ModalPortal>
  )
}

export default FeeConfigPanel
