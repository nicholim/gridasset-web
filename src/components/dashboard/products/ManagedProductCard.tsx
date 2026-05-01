'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { ethers } from 'ethers'
import type { Product } from '@/types/dashboard'
import InvestorListTable from './InvestorListTable'
import { formatBps } from '@/lib/format'

function ManagedProductCard({
  product,
  onEditFees,
  onEditAllocation,
  onArchive,
  onDelete,
}: {
  product: Product
  onEditFees: (product: Product) => void
  onEditAllocation: (product: Product) => void
  onArchive: (product: Product) => void
  onDelete: (product: Product) => void
}) {
  const router = useRouter()
  const formatFee = formatBps

  // Live AUM state - calculated from investor holdings with live prices
  const [liveAUM, setLiveAUM] = useState<number | null>(null)
  const [liveNAV, setLiveNAV] = useState<number | null>(null)
  const [navFlash, setNavFlash] = useState<'up' | 'down' | null>(null)
  const [holdings, setHoldings] = useState<any[]>([])

  // Fetch initial holdings data
  useEffect(() => {
    const fetchLiveData = async () => {
      try {
        const token = typeof window !== 'undefined'
          ? localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
          : null

        const res = await fetch(`/api/portfolio/holdings/${product.vaultAddress}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })

        if (res.ok) {
          const data = await res.json()
          setHoldings(data)
          const totalValue = data.reduce((sum: number, h: any) => sum + (h.currentValue || 0), 0)
          setLiveAUM(totalValue)
          setLiveNAV(totalValue / 1000)
        }
      } catch (err) {
        console.error('Failed to fetch live AUM:', err)
      }
    }

    fetchLiveData()
  }, [product.vaultAddress])

  // Subscribe to Binance WebSocket for real-time price updates
  useEffect(() => {
    if (holdings.length === 0) return

    // Import binancePriceFeed dynamically to avoid SSR issues
    let unsubscribes: (() => void)[] = []

    import('@/services/binancePriceFeed').then(({ binancePriceFeed }) => {
      const cryptoSymbols = holdings
        .filter((h: any) => h.metadata?.assetClass === 'Cryptocurrency' && h.symbol !== 'USDC')
        .map((h: any) => `${h.symbol}USDT`)

      if (cryptoSymbols.length === 0) return

      unsubscribes = cryptoSymbols.map((symbol: string) => {
        return binancePriceFeed.subscribe(symbol, (sym, price) => {
          const assetSymbol = sym.replace('USDT', '')

          setHoldings(prev => {
            const updated = prev.map(h => {
              if (h.symbol === assetSymbol) {
                return { ...h, currentPrice: price, currentValue: h.quantity * price }
              }
              return h
            })

            const newTotal = updated.reduce((sum, h) => sum + (h.currentValue || 0), 0)
            const newNAV = newTotal / 1000

            // Trigger flash animation on NAV change
            setLiveNAV(current => {
              if (current !== null && Math.abs(newNAV - current) > 0.001) {
                setNavFlash(newNAV > current ? 'up' : 'down')
                setTimeout(() => setNavFlash(null), 500)
              }
              return newNAV
            })

            setLiveAUM(newTotal)

            return updated
          })
        })
      })
    })

    return () => {
      unsubscribes.forEach(unsub => unsub())
    }
  }, [holdings.length])

  // Use live values if available, otherwise fallback to chain values
  const isChainConnected = product.sharePrice > BigInt(0)

  const displayNAV = liveNAV !== null
    ? liveNAV.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : isChainConnected
      ? ethers.formatUnits(product.sharePrice, 18)
      : '0.00'

  const displayAUM = liveAUM !== null
    ? liveAUM.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : isChainConnected
      ? ethers.formatUnits(product.totalGav, product.denominationDecimals)
      : '0.00'

  // Flash animation class for NAV
  const navFlashClass = navFlash === 'up'
    ? 'bg-green-100'
    : navFlash === 'down'
      ? 'bg-red-100'
      : 'bg-white'

  const handleViewDetails = () => {
    router.push(`/products/${product.vaultAddress}`)
  }

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex justify-between items-start px-5 pt-5 pb-3">
        <div>
          <p className="text-lg font-bold text-gray-900 dark:text-white">{product.name}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{product.description}</p>
        </div>
        <span
          className={`text-xs px-2.5 py-1 rounded-full font-semibold ${
            product.active
              ? 'bg-emerald-100 text-emerald-700'
              : 'bg-gray-100 text-gray-500'
          }`}
        >
          {product.active ? 'Active' : 'Inactive'}
        </span>
      </div>

      {/* Stats grid - improved layout */}
      <div className="px-5 py-4 border-t border-gray-200 dark:border-gray-700">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
            <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">Denomination</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">{product.denominationSymbol || '—'}</p>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">Investment currency</p>
          </div>
          <div className={`bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 transition-colors duration-300 ${navFlashClass}`}>
            <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">NAV/Share</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">${displayNAV}</p>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">Net Asset Value</p>
          </div>
          <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
            <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">Total AUM</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">${displayAUM}</p>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">Assets Under Management</p>
          </div>
          <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
            <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">Min. Investment</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">{product.minimumInvestment} {product.denominationSymbol}</p>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">Required minimum</p>
          </div>
        </div>
      </div>

      {/* Target allocation */}
      {product.targetAllocation && product.targetAllocation.length > 0 && (
        <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700">
          <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">Target Allocation</p>
          <div className="flex flex-wrap gap-2">
            {product.targetAllocation.map((slice) => (
              <span
                key={slice.symbol}
                className="text-xs px-2.5 py-1 rounded-full bg-blue-100 text-blue-700 font-medium"
              >
                {slice.symbol} {slice.targetPct}%
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Fee Structure */}
      <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700">
        <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">Fee Structure</p>
        <div className="grid grid-cols-4 gap-2">
          {[
            { label: 'Management', value: formatFee(product.fees.managementFeeBps), desc: 'Annual' },
            { label: 'Performance', value: formatFee(product.fees.performanceFeeBps), desc: 'On profits' },
            { label: 'Entry', value: formatFee(product.fees.entryFeeBps), desc: 'On deposit' },
            { label: 'Exit', value: formatFee(product.fees.exitFeeBps), desc: 'On withdrawal' },
          ].map(({ label, value, desc }) => (
            <div key={label} className="text-center bg-gray-50 dark:bg-gray-700 rounded-lg py-2 px-1">
              <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
              <p className="text-base font-semibold text-gray-900 dark:text-white">{value}</p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500">{desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700 flex justify-between items-center">
        <div className="flex gap-4">
          <button
            onClick={() => onEditFees(product)}
            className="text-sm font-medium text-blue-600 hover:text-blue-700 transition-colors"
          >
            Edit fees
          </button>
          <button
            onClick={() => onEditAllocation(product)}
            className="text-sm font-medium text-blue-600 hover:text-blue-700 transition-colors"
          >
            Edit allocation
          </button>
          <button
            onClick={() => onArchive(product)}
            className="text-sm font-medium text-amber-600 hover:text-amber-700 transition-colors"
          >
            Archive
          </button>
          <button
            onClick={() => onDelete(product)}
            className="text-sm font-medium text-red-600 hover:text-red-700 transition-colors"
          >
            Delete
          </button>
        </div>
        <button
          onClick={handleViewDetails}
          className="px-3 py-1.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
        >
          View Details
        </button>
      </div>

      {/* Investors Section */}
      <InvestorListTable vaultAddress={product.vaultAddress} />
    </div>
  )
}

export default ManagedProductCard
