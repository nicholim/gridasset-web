'use client'

import { useState, useEffect } from 'react'

interface InvestorData {
  address: string
  shares: string
  investedValue: string
  currentValue: string
  pnl: string
  pnlPct: number
}

function InvestorListTable({ vaultAddress }: { vaultAddress: string }) {
  const [investors, setInvestors] = useState<InvestorData[]>([])
  const [investorLoading, setInvestorLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function loadInvestors() {
      setInvestorLoading(true)
      try {
        const token = typeof window !== 'undefined'
          ? localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
          : null
        const res = await fetch(`/api/products/${vaultAddress}/investors`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
        if (res.ok) {
          const data = await res.json()
          if (!cancelled) setInvestors(data.investors ?? [])
        }
        // Non-2xx responses (endpoint not yet implemented) → stay empty
      } catch {
        // Network error or endpoint absent — stay empty, no console noise needed
      } finally {
        if (!cancelled) setInvestorLoading(false)
      }
    }
    loadInvestors()
    return () => { cancelled = true }
  }, [vaultAddress])

  const totalInvestors = investors.length
  const totalAUM = investors.reduce((sum, inv) => {
    const val = parseFloat(inv.currentValue.replace(/,/g, ''))
    return sum + (isNaN(val) ? 0 : val)
  }, 0)

  return (
    <>
      {/* Header */}
      <div className="flex justify-between items-center px-5 py-4 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/30">
        <div>
          <h4 className="text-sm font-semibold text-gray-900 dark:text-white">Investors</h4>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            {totalInvestors} investor{totalInvestors !== 1 ? 's' : ''} • ${totalAUM.toLocaleString()} AUM
          </p>
        </div>
      </div>

      {investorLoading ? (
        <div className="px-5 py-6 text-center border-t border-gray-200 dark:border-gray-700">
          <p className="text-sm text-gray-400 dark:text-gray-500 animate-pulse">Loading investors…</p>
        </div>
      ) : investors.length === 0 ? (
        <div className="px-5 py-6 text-center border-t border-gray-200 dark:border-gray-700">
          <p className="text-sm text-gray-500 dark:text-gray-400">No investors yet</p>
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Investors will appear here once they purchase shares</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 dark:bg-gray-700/50 text-left">
                <th className="px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Wallet Address</th>
                <th className="px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide text-right">Shares</th>
                <th className="px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide text-right">Invested</th>
                <th className="px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide text-right">Current Value</th>
                <th className="px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide text-right">P&L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {investors.map((investor) => (
                <tr key={investor.address} className="hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                  <td className="px-5 py-3">
                    <span className="font-mono text-xs text-gray-700 dark:text-gray-300">
                      {investor.address.slice(0, 6)}…{investor.address.slice(-4)}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right font-medium text-gray-900 dark:text-white">{investor.shares}</td>
                  <td className="px-5 py-3 text-right text-gray-600 dark:text-gray-400">${investor.investedValue}</td>
                  <td className="px-5 py-3 text-right font-medium text-gray-900 dark:text-white">${investor.currentValue}</td>
                  <td className="px-5 py-3 text-right">
                    <span className={`font-medium ${investor.pnlPct >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                      ${investor.pnl} ({investor.pnlPct >= 0 ? '+' : ''}{investor.pnlPct.toFixed(1)}%)
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

export default InvestorListTable
