/**
 * Shared utilities for live price updates and crypto icons
 * 
 * Consolidates common functionality used across dashboard components
 * for Binance WebSocket integration and price display.
 */

import React from 'react'
import { TokenBTC, TokenETH, TokenSOL, TokenUSDC, TokenUSDT } from '@web3icons/react'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PriceChange {
  [symbol: string]: {
    direction: 'up' | 'down' | 'neutral'
    timestamp: number
  }
}

// ─── Constants ────────────────────────────────────────────────────────────────

/** Stablecoins that don't need live price updates (pegged to $1) */
export const STABLECOINS = ['USDC', 'USDT', 'DAI', 'BUSD', 'TUSD', 'USDP', 'GUSD', 'FRAX']

/** Cryptocurrencies with icon support */
export const SUPPORTED_CRYPTO_ICONS = ['BTC', 'ETH', 'SOL', 'USDC', 'USDT', 'BNB', 'ADA', 'DOT', 'MATIC', 'AVAX']

/** 
 * Known stock/ETF symbols that should use Logo.dev API
 * Logo.dev supports most US stocks and ETFs automatically via ticker symbol
 */
export const KNOWN_STOCK_SYMBOLS = [
  // Major Stocks
  'TSLA', 'AAPL', 'GOOGL', 'GOOG', 'MSFT', 'AMZN', 'META', 'NVDA', 'AMD', 'NFLX',
  'DIS', 'PYPL', 'INTC', 'CSCO', 'ORCL', 'IBM', 'CRM', 'ADBE', 'UBER', 'LYFT',
  'SPOT', 'SQ', 'SHOP', 'COIN', 'HOOD', 'PLTR', 'SNOW', 'ZM', 'TWLO', 'NET',
  'DDOG', 'MDB', 'CRWD', 'OKTA', 'ZS', 'BA', 'JPM', 'GS', 'MS', 'V', 'MA',
  'WMT', 'TGT', 'COST', 'HD', 'NKE', 'SBUX', 'MCD', 'KO', 'PEP', 'JNJ', 'PFE',
  'MRNA', 'UNH', 'XOM', 'CVX',
  
  // ETFs
  'VOO', 'VTI', 'VEA', 'VWO', 'VNQ', 'BND', 'VXUS', 'VGT', 'VIG', 'VYM',
  'SPY', 'IVV', 'QQQ', 'DIA', 'IWM', 'EFA', 'EEM', 'AGG', 'LQD', 'HYG',
  'TLT', 'GLD', 'SLV', 'USO', 'ARKK', 'ARKW', 'ARKG', 'ARKF', 'ARKQ',
]

/** Flash animation duration in milliseconds */
export const FLASH_DURATION_MS = 1000

// ─── Helper Functions ─────────────────────────────────────────────────────────

/**
 * Check if a symbol is a stablecoin (doesn't need live pricing)
 */
export function isStablecoin(symbol: string): boolean {
  return STABLECOINS.includes(symbol.toUpperCase())
}

/**
 * Check if a symbol has icon support
 */
export function hasCryptoIcon(symbol: string): boolean {
  return SUPPORTED_CRYPTO_ICONS.includes(symbol.toUpperCase())
}

/**
 * Get the Binance trading pair symbol (e.g., "ETH" -> "ETHUSDT")
 */
export function toBinanceSymbol(symbol: string): string {
  return `${symbol.toUpperCase()}USDT`
}

/**
 * Extract base symbol from Binance pair (e.g., "ETHUSDT" -> "ETH")
 */
export function fromBinanceSymbol(binanceSymbol: string): string {
  return binanceSymbol.replace('USDT', '')
}

/**
 * Get flash animation CSS class based on price change direction
 */
export function getFlashClass(
  symbol: string,
  priceChanges: PriceChange,
  flashDuration: number = FLASH_DURATION_MS
): string {
  const change = priceChanges[symbol.toUpperCase()]
  if (!change || Date.now() - change.timestamp > flashDuration) {
    return ''
  }
  
  if (change.direction === 'up') {
    return 'animate-flash-green'
  } else if (change.direction === 'down') {
    return 'animate-flash-red'
  }
  return ''
}

/**
 * Determine price change direction
 */
export function getPriceDirection(
  oldPrice: number,
  newPrice: number
): 'up' | 'down' | 'neutral' {
  if (newPrice > oldPrice) return 'up'
  if (newPrice < oldPrice) return 'down'
  return 'neutral'
}

/**
 * Get crypto icon component by symbol
 * Returns null if no icon is available for the symbol
 */
export function getCryptoIcon(symbol: string, size: number = 32): React.ReactElement | null {
  const iconProps = { size, variant: 'branded' as const }
  
  switch (symbol.toUpperCase()) {
    case 'BTC':
      return React.createElement(TokenBTC, iconProps)
    case 'ETH':
      return React.createElement(TokenETH, iconProps)
    case 'SOL':
      return React.createElement(TokenSOL, iconProps)
    case 'USDC':
      return React.createElement(TokenUSDC, iconProps)
    case 'USDT':
      return React.createElement(TokenUSDT, iconProps)
    default:
      return null
  }
}

/**
 * Check if a symbol is a stock/ETF with logo support
 */
export function hasStockLogo(symbol: string): boolean {
  return KNOWN_STOCK_SYMBOLS.includes(symbol.toUpperCase())
}

/**
 * Get Elbstream Logo API URL for any asset (stock/ETF/crypto)
 */
export function getStockLogoUrl(symbol: string, format: 'svg' | 'png' = 'png', size: number = 128): string {
  const baseUrl = 'https://api.elbstream.com/logos'
  
  // Check if it's a known crypto symbol (use crypto endpoint for better results)
  const cryptoSymbols = ['BTC', 'ETH', 'SOL', 'USDC', 'USDT', 'BNB', 'ADA', 'DOT', 'MATIC', 'AVAX', 'DOGE', 'XRP', 'LTC', 'LINK', 'UNI']
  const upperSymbol = symbol.toUpperCase()
  
  if (cryptoSymbols.includes(upperSymbol)) {
    const url = `${baseUrl}/crypto/${upperSymbol}`
    return format === 'svg' ? url : `${url}?format=${format}&size=${size}`
  }
  
  // Default to symbol endpoint for stocks/ETFs
  const url = `${baseUrl}/symbol/${upperSymbol}`
  return format === 'svg' ? url : `${url}?format=${format}&size=${size}`
}

/**
 * Get crypto icon with fallback for unknown symbols
 * Now supports both crypto icons and stock/ETF company logos via Elbstream API
 */
export function getCryptoIconWithFallback(
  symbol: string,
  size: number = 32,
  fallbackClassName: string = 'w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center text-xs font-bold text-gray-600'
): React.ReactElement {
  // First try crypto icon
  const icon = getCryptoIcon(symbol, size)
  if (icon) return icon
  
  // Then try stock/ETF logo from Elbstream
  if (hasStockLogo(symbol)) {
    const logoUrl = getStockLogoUrl(symbol, 'png', size * 2) // 2x for retina
    return React.createElement('img', {
      src: logoUrl,
      alt: `${symbol} logo`,
      width: size,
      height: size,
      className: 'rounded-lg object-contain bg-white',
      style: { width: size, height: size },
      onError: (e: React.SyntheticEvent<HTMLImageElement>) => {
        // On error, replace with fallback
        const target = e.currentTarget
        target.style.display = 'none'
        const fallback = document.createElement('div')
        fallback.className = fallbackClassName
        fallback.textContent = symbol.slice(0, 2).toUpperCase()
        target.parentNode?.insertBefore(fallback, target)
      }
    })
  }
  
  // Fallback: gray circle with symbol initials
  return React.createElement('div', { className: fallbackClassName }, symbol.slice(0, 2).toUpperCase())
}

// ─── Formatting Functions ─────────────────────────────────────────────────────

/**
 * Format currency value
 */
export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value)
}

/**
 * Format percentage value (input is already in percentage form, e.g., 2.5 for 2.5%)
 */
export function formatPercentage(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'percent',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value / 100)
}

/**
 * Format price with appropriate decimal places based on magnitude
 */
export function formatPrice(price: number): string {
  if (price >= 1000) {
    return formatCurrency(price)
  } else if (price >= 1) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 4
    }).format(price)
  } else {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 4,
      maximumFractionDigits: 6
    }).format(price)
  }
}
