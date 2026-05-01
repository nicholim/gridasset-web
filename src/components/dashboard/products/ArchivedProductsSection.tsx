'use client'

import { useState } from 'react'
import type { Product } from '@/types/dashboard'

function ArchivedProductsSection({
  products,
  onReactivate,
  onDelete,
}: {
  products: Product[]
  onReactivate: (product: Product) => void
  onDelete: (product: Product) => void
}) {
  const [expanded, setExpanded] = useState(false)

  if (products.length === 0) return null

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-5 py-4 flex justify-between items-center text-left hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
      >
        <div>
          <h3 className="text-base font-semibold text-gray-700 dark:text-gray-300">Archived Products</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{products.length} archived product{products.length !== 1 ? 's' : ''}</p>
        </div>
        <span className="text-gray-400 dark:text-gray-500 text-lg">{expanded ? '▲' : '▼'}</span>
      </button>

      {expanded && (
        <div className="border-t border-gray-200 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-700">
          {products.map((product) => (
            <div key={product.vaultAddress} className="px-5 py-4 bg-white dark:bg-gray-800">
              <div className="flex justify-between items-start">
                <div>
                  <p className="font-medium text-gray-900 dark:text-white">{product.name}</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{product.description}</p>
                  <div className="flex gap-2 mt-2">
                    {product.targetAllocation?.slice(0, 3).map((slice) => (
                      <span
                        key={slice.symbol}
                        className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 dark:text-gray-400"
                      >
                        {slice.symbol} {slice.targetPct}%
                      </span>
                    ))}
                    {(product.targetAllocation?.length ?? 0) > 3 && (
                      <span className="text-xs text-gray-400 dark:text-gray-500">+{(product.targetAllocation?.length ?? 0) - 3} more</span>
                    )}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => onReactivate(product)}
                    className="px-3 py-1.5 text-sm font-medium text-emerald-600 border border-emerald-600 rounded-lg hover:bg-emerald-50 transition-colors"
                  >
                    Reactivate
                  </button>
                  <button
                    onClick={() => onDelete(product)}
                    className="px-3 py-1.5 text-sm font-medium text-red-600 border border-red-600 rounded-lg hover:bg-red-50 transition-colors"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default ArchivedProductsSection
