/**
 * Custom hook for live tokenized asset price updates via Dzengi WebSocket
 * 
 * Provides a reusable pattern for subscribing to real-time price feeds
 * for tokenized stocks, ETFs, and other traditional assets.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { dzengiPriceFeed } from '@/services/dzengiPriceFeed'
import { 
  PriceChange, 
  getPriceDirection,
  FLASH_DURATION_MS 
} from '@/lib/priceUtils'

interface UseDzengiPricesOptions {
  /** Symbols to subscribe to (e.g., ['VOO', 'AAPL']) */
  symbols: string[]
  /** Callback when price updates */
  onPriceUpdate?: (symbol: string, price: number, change24h: number) => void
}

interface UseDzengiPricesResult {
  /** Whether WebSocket is connected */
  isConnected: boolean
  /** Last update timestamp */
  lastUpdated: Date | null
  /** Price change tracking for flash animations */
  priceChanges: PriceChange
  /** Get flash class for a symbol */
  getFlashClass: (symbol: string) => string
}

/**
 * Convert symbol to Dzengi format
 * Tokenized assets use format: 'VOO.' or 'AAPL.'
 */
function toDzengiSymbol(symbol: string): string {
  const upper = symbol.toUpperCase()
  if (upper.endsWith('.')) return upper
  return `${upper}.`
}

/**
 * Convert Dzengi symbol back to standard format
 */
function fromDzengiSymbol(symbol: string): string {
  return symbol.replace(/\.$/, '').toUpperCase()
}

/**
 * Hook for subscribing to live tokenized asset prices via Dzengi
 */
export function useDzengiPrices({
  symbols,
  onPriceUpdate
}: UseDzengiPricesOptions): UseDzengiPricesResult {
  const [isConnected, setIsConnected] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [priceChanges, setPriceChanges] = useState<PriceChange>({})
  
  // Track previous prices for direction detection
  const previousPrices = useRef<Map<string, number>>(new Map())

  // Stabilise the callback ref so it never triggers the effect to re-run
  const onPriceUpdateRef = useRef(onPriceUpdate)
  useEffect(() => {
    onPriceUpdateRef.current = onPriceUpdate
  })

  // Stable key — only re-subscribe when the actual symbol list changes
  const symbolsKey = [...symbols].sort().join(',')

  useEffect(() => {
    if (!symbolsKey) return

    const activeSymbols = symbolsKey.split(',')

    // Check connection status periodically
    const checkConnection = setInterval(() => {
      setIsConnected(dzengiPriceFeed.isConnected())
    }, 2000)

    // Subscribe to price updates for each symbol
    const unsubscribeFunctions = activeSymbols.map(symbol => {
      const dzengiSymbol = toDzengiSymbol(symbol)
      
      return dzengiPriceFeed.subscribe(dzengiSymbol, (sym, price, change24h) => {
        const assetSymbol = fromDzengiSymbol(sym)
        
        // Track price direction for flash animation
        const prevPrice = previousPrices.current.get(assetSymbol)
        if (prevPrice !== undefined) {
          const direction = getPriceDirection(prevPrice, price)
          
          setPriceChanges(prev => ({
            ...prev,
            [assetSymbol]: {
              direction,
              timestamp: Date.now()
            }
          }))
        }
        
        // Store current price for next comparison
        previousPrices.current.set(assetSymbol, price)
        
        // Call user callback via stable ref
        onPriceUpdateRef.current?.(assetSymbol, price, change24h)
        
        setLastUpdated(new Date())
      })
    })

    // Cleanup: unsubscribe from all price feeds
    return () => {
      clearInterval(checkConnection)
      unsubscribeFunctions.forEach(unsubscribe => unsubscribe())
    }
  }, [symbolsKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Get flash class for a symbol
  const getFlashClass = useCallback((symbol: string): string => {
    const change = priceChanges[symbol.toUpperCase()]
    if (!change || Date.now() - change.timestamp > FLASH_DURATION_MS) {
      return ''
    }
    
    if (change.direction === 'up') {
      return 'animate-flash-green'
    } else if (change.direction === 'down') {
      return 'animate-flash-red'
    }
    return ''
  }, [priceChanges])

  return {
    isConnected,
    lastUpdated,
    priceChanges,
    getFlashClass
  }
}
