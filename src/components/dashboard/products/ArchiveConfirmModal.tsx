'use client'

import { useState, useEffect } from 'react'
import type { Product } from '@/types/dashboard'
import ModalPortal, { useLockBodyScroll } from '../ModalPortal'

function ArchiveConfirmModal({
  product,
  onClose,
  onConfirm,
}: {
  product: Product
  onClose: () => void
  onConfirm: () => void
}) {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  const handleArchive = async () => {
    setSubmitting(true)
    setError(null)

    try {
      const token = typeof window !== 'undefined'
        ? localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
        : null

      const res = await fetch(`/api/products/${product.vaultAddress}/archive`, {
        method: 'PUT',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })

      const data = await res.json()
      if (res.ok) {
        onConfirm()
      } else {
        setError(data.error ?? 'Failed to archive product')
      }
    } catch (err: any) {
      setError(err?.message ?? 'Network error')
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
          className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-sm p-5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-white">Archive Product</h3>
            <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-400">✕</button>
          </div>
          
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Are you sure you want to archive <span className="font-semibold">{product.name}</span>? 
            This will hide it from investors but you can reactivate it later.
          </p>

          {error && (
            <p role="alert" className="text-sm text-red-600 mb-4">{error}</p>
          )}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 rounded-lg bg-gray-50 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleArchive}
            disabled={submitting}
            className="flex-1 px-3 py-2 text-sm font-medium text-white bg-amber-600 rounded-lg hover:bg-amber-700 disabled:opacity-50 transition-colors"
          >
            {submitting ? 'Archiving...' : 'Archive'}
          </button>
        </div>
        </div>
      </div>
    </ModalPortal>
  )
}

export default ArchiveConfirmModal
