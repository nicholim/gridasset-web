'use client'

/**
 * Exchange Rate Display Component
 * 
 * Shows live exchange rate from USD to selected currency
 * Updates in real-time from Dzengi API
 */

import { useSettings } from '@/hooks/useSettings'

export default function ExchangeRateDisplay() {
  const { settings, currencyRates } = useSettings()
  
  // Don't show for USD
  if (settings.currency === 'USD') {
    return null
  }
  
  const rate = currencyRates[settings.currency]
  
  if (!rate || rate === 1) {
    return null
  }
  
  return (
    <div className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1">
      <span className="inline-flex items-center">
        {/* Currency exchange icon */}
        <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
        </svg>
        1 USD = {rate.toFixed(4)} {settings.currency}
      </span>
      <span className="text-green-500 dark:text-green-400 text-[10px]">● Live</span>
    </div>
  )
}
