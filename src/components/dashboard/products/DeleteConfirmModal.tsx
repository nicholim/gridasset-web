'use client'

import { useState, useEffect } from 'react'
import type { Product } from '@/types/dashboard'
import ModalPortal, { useLockBodyScroll } from '../ModalPortal'

function DeleteConfirmModal({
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
  const [confirmText, setConfirmText] = useState('')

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

  const canDelete = confirmText === product.name

  const handleDelete = async () => {
    if (!canDelete) return
    setSubmitting(true)
    setError(null)

    try {
      const token = typeof window !== 'undefined'
        ? localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
        : null

      const res = await fetch(`/api/products/${product.vaultAddress}/delete`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })

      const data = await res.json()
      if (res.ok) {
        onConfirm()
      } else {
        setError(data.error ?? 'Failed to delete product')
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
          className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-sm p-5 max-h-[90vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-red-600 dark:text-red-400">Permanently Delete Product</h3>
            <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-400">✕</button>
          </div>
          
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3 mb-4">
            <p className="text-sm text-red-800 dark:text-red-300">
              <span className="font-semibold">Warning:</span> This action cannot be undone. 
              The product will be permanently removed.
            </p>
          </div>

          <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
            To confirm, type <span className="font-mono font-semibold bg-gray-100 dark:bg-gray-700 px-1 rounded">{product.name}</span> below:
        </p>

        <input
          type="text"
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          placeholder="Type product name to confirm"
          className="w-full border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:bg-white dark:focus:bg-gray-600 focus:border-red-500 focus:ring-1 focus:ring-red-500 outline-none mb-4"
        />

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
            onClick={handleDelete}
            disabled={submitting || !canDelete}
            className="flex-1 px-3 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors"
          >
            {submitting ? 'Deleting...' : 'Delete Forever'}
          </button>
        </div>
        </div>
      </div>
    </ModalPortal>
  )
}

export default DeleteConfirmModal
