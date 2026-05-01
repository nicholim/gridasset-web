'use client'

/**
 * AssetIcon component
 * 
 * Displays icons for various asset types:
 * - Crypto: Uses @web3icons/react for BTC, ETH, SOL, USDC, USDT
 * - Stocks/ETFs: Uses Elbstream Logo API
 * - Fallback: Gray circle with symbol initials
 * 
 */

import { useState } from 'react'
import { TokenBTC, TokenETH, TokenSOL, TokenUSDC, TokenUSDT } from '@web3icons/react'
import { KNOWN_STOCK_SYMBOLS } from '@/lib/priceUtils'

interface AssetIconProps {
  symbol: string
  size?: number
  className?: string
}

function getStockLogoUrl(symbol: string, size: number = 128): string {
  const baseUrl = 'https://api.elbstream.com/logos'
  const upperSymbol = symbol.toUpperCase()
  
  // Check if it's a known crypto symbol (use crypto endpoint)
  const cryptoSymbols = ['BTC', 'ETH', 'SOL', 'USDC', 'USDT', 'BNB', 'ADA', 'DOT', 'MATIC', 'AVAX', 'DOGE', 'XRP', 'LTC', 'LINK', 'UNI']
  
  if (cryptoSymbols.includes(upperSymbol)) {
    return `${baseUrl}/crypto/${upperSymbol}?format=png&size=${size}`
  }
  
  // Default to symbol endpoint for stocks/ETFs
  return `${baseUrl}/symbol/${upperSymbol}?format=png&size=${size}`
}

/**
 * Crypto icon component using @web3icons/react
 */
function CryptoIcon({ symbol, size }: { symbol: string; size: number }) {
  const iconProps = { size, variant: 'branded' as const }
  
  switch (symbol.toUpperCase()) {
    case 'BTC':
      return <TokenBTC {...iconProps} />
    case 'ETH':
      return <TokenETH {...iconProps} />
    case 'SOL':
      return <TokenSOL {...iconProps} />
    case 'USDC':
      return <TokenUSDC {...iconProps} />
    case 'USDT':
      return <TokenUSDT {...iconProps} />
    default:
      return null
  }
}

/**
 * Fallback icon with symbol initials
 */
function FallbackIcon({ symbol, size }: { symbol: string; size: number }) {
  const fontSize = size < 24 ? 'text-[10px]' : size < 32 ? 'text-xs' : 'text-sm'
  
  return (
    <div 
      className={`rounded-full bg-gray-200 dark:bg-gray-600 flex items-center justify-center ${fontSize} font-bold text-gray-600 dark:text-gray-300`}
      style={{ width: size, height: size }}
    >
      {symbol.slice(0, 2).toUpperCase()}
    </div>
  )
}

/**
 * AssetIcon - displays appropriate icon for any asset type
 */
export default function AssetIcon({ symbol, size = 32, className = '' }: AssetIconProps) {
  const [imageError, setImageError] = useState(false)
  const upperSymbol = symbol.toUpperCase()
  
  // Try crypto icon first
  const cryptoIcon = <CryptoIcon symbol={upperSymbol} size={size} />
  if (cryptoIcon.type !== null) {
    return <span className={className}>{cryptoIcon}</span>
  }
  
  // Try stock/ETF logo from Elbstream
  const isKnownStock = KNOWN_STOCK_SYMBOLS.includes(upperSymbol)
  if (isKnownStock && !imageError) {
    const logoUrl = getStockLogoUrl(upperSymbol, size * 2) // 2x for retina
    return (
      <span className={className}>
        <img
          src={logoUrl}
          alt={`${symbol} logo`}
          width={size}
          height={size}
          className="rounded-lg object-contain bg-white"
          style={{ width: size, height: size }}
          onError={() => setImageError(true)}
        />
      </span>
    )
  }
  
  // Fallback
  return (
    <span className={className}>
      <FallbackIcon symbol={upperSymbol} size={size} />
    </span>
  )
}
