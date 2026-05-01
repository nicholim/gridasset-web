/**
 * Custom hook for live cryptocurrency price updates via Binance WebSocket
 * 
 * Provides a reusable pattern for subscribing to real-time price feeds
 * with automatic connection management and price change tracking.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { binancePriceFeed } from '@/services/binancePriceFeed'
import { 
  PriceChange, 
  isStablecoin, 
  toBinanceSymbol, 
  fromBinanceSymbol,
  getPriceDirection,
  FLASH_DURATION_MS 
} from '@/lib/priceUtils'

interface UseLivePricesOptions {
  /** Symbols to subscribe to (e.g., ['ETH', 'BTC']) */
  symbols: string[]
  /** Callback when price updates */
  onPriceUpdate?: (symbol: string, price: number, change24h: number) => void
  /** Whether to skip stablecoins (default: true) */
  skipStablecoins?: boolean
}

interface UseLivePricesResult {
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
 * Hook for subscribing to live cryptocurrency prices
 */
export function useLivePrices({
  symbols,
  onPriceUpdate,
  skipStablecoins = true
}: UseLivePricesOptions): UseLivePricesResult {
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

  // Filter symbols based on options
  const filteredSymbols = skipStablecoins
    ? symbols.filter(s => !isStablecoin(s))
    : symbols

  // Stable key for the dependency array — only re-subscribe when the
  // actual symbol list changes, not on every render.
  const symbolsKey = filteredSymbols.sort().join(',')

  useEffect(() => {
    if (!symbolsKey) return

    const activeSymbols = symbolsKey.split(',')

    // Check connection status periodically
    const checkConnection = setInterval(() => {
      setIsConnected(binancePriceFeed.isConnected())
    }, 2000)

    // Subscribe to price updates for each symbol
    const unsubscribeFunctions = activeSymbols.map(symbol => {
      const binanceSymbol = toBinanceSymbol(symbol)
      
      return binancePriceFeed.subscribe(binanceSymbol, (sym, price, change24h) => {
        const assetSymbol = fromBinanceSymbol(sym)
        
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
