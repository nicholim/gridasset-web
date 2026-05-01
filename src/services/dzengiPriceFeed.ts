/**
 * Dzengi Price Feed Service (REST API Polling)
 * 
 * Fetches real-time tokenized asset prices and currency rates from Dzengi REST API.
 * Uses polling instead of WebSocket for reliability and simplicity.
 * 
 * Documentation: https://dzengi.com/general-public-api-market-data-information
 * 
 * Key features:
 * - No API key required for public market data
 * - Polls every 5 seconds for live price updates
 * - Supports tokenized stocks/ETFs (VOO., TSLA., AAPL., etc.)
 * - Supports forex pairs (EUR/USD, GBP/USD, JPY/USD, etc.)
 * - Auto-cleanup when no subscribers
 */

type PriceUpdateCallback = (symbol: string, price: number, change24h: number) => void
type CurrencyRateCallback = (rates: Record<string, number>) => void

interface DzengiConfig {
  useDemo?: boolean
}

class DzengiPriceFeedService {
  private priceUpdateInterval: NodeJS.Timeout | null = null
  private currencyUpdateInterval: NodeJS.Timeout | null = null
  private subscribers: Map<string, Set<PriceUpdateCallback>> = new Map()
  private currencySubscribers: Set<CurrencyRateCallback> = new Set()
  private currentPrices: Map<string, { price: number; change24h: number }> = new Map()
  private currencyRates: Map<string, number> = new Map()
  private subscribedSymbols: Set<string> = new Set()
  private config: DzengiConfig = {}

  // Base URLs for REST API
  private readonly LIVE_REST_URL = 'https://api-adapter.dzengi.com/api/v2'
  private readonly DEMO_REST_URL = 'https://demo-api-adapter.dzengi.com/api/v2'
  
  // Supported currency pairs
  // Note: Some pairs are inverted (USD/JPY instead of JPY/USD)
  private readonly CURRENCY_PAIRS = [
    { pair: 'EUR/USD', currency: 'EUR', inverted: false },
    { pair: 'GBP/USD', currency: 'GBP', inverted: false },
    { pair: 'USD/JPY', currency: 'JPY', inverted: true },
    { pair: 'AUD/USD', currency: 'AUD', inverted: false },
  ]

  /**
   * Configure the service
   */
  configure(config: DzengiConfig): void {
    this.config = config
  }

  /**
   * Subscribe to price updates for a tokenized asset
   * Symbol format: 'VOO.' for tokenized ETFs, 'AAPL.' for stocks
   */
  subscribe(symbol: string, callback: PriceUpdateCallback): () => void {
    const normalizedSymbol = this.normalizeSymbol(symbol)
    
    if (!this.subscribers.has(normalizedSymbol)) {
      this.subscribers.set(normalizedSymbol, new Set())
    }
    
    this.subscribers.get(normalizedSymbol)!.add(callback)
    
    if (!this.subscribedSymbols.has(normalizedSymbol)) {
      this.subscribedSymbols.add(normalizedSymbol)
      
      // Start polling if not already started
      if (!this.priceUpdateInterval) {
        this.startPriceUpdateInterval()
      }
      
      // Fetch initial price immediately
      this.fetchPriceForSymbol(normalizedSymbol)
    }
    
    // Return current price immediately if available
    const currentPrice = this.currentPrices.get(normalizedSymbol)
    if (currentPrice) {
      callback(normalizedSymbol, currentPrice.price, currentPrice.change24h)
    }
    
    return () => {
      const callbacks = this.subscribers.get(normalizedSymbol)
      if (callbacks) {
        callbacks.delete(callback)
        if (callbacks.size === 0) {
          this.subscribers.delete(normalizedSymbol)
          this.subscribedSymbols.delete(normalizedSymbol)
          
          // Stop polling if no more subscribers
          if (this.subscribedSymbols.size === 0) {
            this.stopPriceUpdateInterval()
          }
        }
      }
    }
  }

  /**
   * Subscribe to currency rate updates
   */
  subscribeToCurrencyRates(callback: CurrencyRateCallback): () => void {
    this.currencySubscribers.add(callback)
    
    // Start polling if not already started
    if (!this.currencyUpdateInterval) {
      this.startCurrencyUpdateInterval()
    }
    
    // Return current rates immediately if available
    if (this.currencyRates.size > 0) {
      callback(Object.fromEntries(this.currencyRates))
    }
    
    return () => {
      this.currencySubscribers.delete(callback)
      
      // Stop polling if no more subscribers
      if (this.currencySubscribers.size === 0) {
        this.stopCurrencyUpdateInterval()
      }
    }
  }

  /**
   * Get current price for a symbol (synchronous)
   */
  getCurrentPrice(symbol: string): { price: number; change24h: number } | null {
    return this.currentPrices.get(this.normalizeSymbol(symbol)) || null
  }

  /**
   * Normalize symbol to Dzengi format
   * Tokenized assets use format: 'VOO.' or 'AAPL.'
   */
  private normalizeSymbol(symbol: string): string {
    const upper = symbol.toUpperCase()
    // If it's already in Dzengi format (ends with .), return as-is
    if (upper.endsWith('.')) return upper
    // For tokenized stocks/ETFs, append '.'
    return `${upper}.`
  }

  /**
   * Fetch price for a single symbol from REST API
   */
  private async fetchPriceForSymbol(symbol: string): Promise<void> {
    try {
      const baseUrl = this.config.useDemo ? this.DEMO_REST_URL : this.LIVE_REST_URL
      const response = await fetch(`${baseUrl}/ticker/24hr?symbol=${symbol}`)
      
      if (!response.ok) {
        console.error(`[Dzengi] Error fetching ${symbol}:`, response.status)
        return
      }
      
      const data = await response.json()
      this.handlePriceUpdate(data)
    } catch (error) {
      console.error(`[Dzengi] Exception fetching ${symbol}:`, error)
    }
  }

  /**
   * Fetch prices for all subscribed symbols
   */
  private async fetchAllPrices(): Promise<void> {
    const promises = Array.from(this.subscribedSymbols).map(symbol =>
      this.fetchPriceForSymbol(symbol)
    )
    await Promise.all(promises)
  }

  /**
   * Handle price update from REST API
   * Dzengi ticker format: { symbol, lastPrice, bidPrice, askPrice, priceChangePercent, ... }
   * 
   * For portfolio valuation, we use bidPrice (what you could sell for)
   * since it represents the realistic liquidation value of holdings.
   */
  private handlePriceUpdate(data: any): void {
    if (!data || !data.symbol) {
      console.warn('[Dzengi] Received data without symbol:', data)
      return
    }
    
    const symbol = data.symbol.toUpperCase()
    
    // Use bidPrice for portfolio valuation (realistic sell price)
    // Fallback to lastPrice if bidPrice not available
    const price = parseFloat(data.bidPrice || data.lastPrice || data.close || '0')
    const change24h = parseFloat(data.priceChangePercent || '0')
    
    if (price === 0) {
      console.warn('[Dzengi] Received zero price for:', symbol)
      return
    }
    
    this.currentPrices.set(symbol, { price, change24h })
    
    // Notify subscribers
    const callbacks = this.subscribers.get(symbol)
    if (callbacks) {
      callbacks.forEach(callback => {
        try {
          callback(symbol, price, change24h)
        } catch (error) {
          console.error('[Dzengi] Error in subscriber callback:', error)
        }
      })
    }
  }

  /**
   * Start price update interval (polls every 5 seconds)
   */
  private startPriceUpdateInterval(): void {
    this.stopPriceUpdateInterval()
    
    // Fetch immediately
    this.fetchAllPrices()
    
    // Then poll every 5 seconds
    this.priceUpdateInterval = setInterval(() => {
      this.fetchAllPrices()
    }, 5000)
    
  }

  /**
   * Stop price update interval
   */
  private stopPriceUpdateInterval(): void {
    if (this.priceUpdateInterval) {
      clearInterval(this.priceUpdateInterval)
      this.priceUpdateInterval = null
    }
  }

  /**
   * Fetch currency rate for a forex pair
   */
  private async fetchCurrencyRate(pairConfig: { pair: string; currency: string; inverted: boolean }): Promise<void> {
    try {
      const baseUrl = this.config.useDemo ? this.DEMO_REST_URL : this.LIVE_REST_URL
      const response = await fetch(`${baseUrl}/ticker/24hr?symbol=${pairConfig.pair}`)
      
      if (!response.ok) {
        console.error(`[Dzengi] Error fetching ${pairConfig.pair}:`, response.status)
        return
      }
      
      const data = await response.json()
      const price = parseFloat(data.bidPrice || data.lastPrice || '0')
      
      if (price > 0) {
        // If inverted (USD/JPY), we need to invert the rate to get JPY per USD
        const rate = pairConfig.inverted ? price : price
        this.currencyRates.set(pairConfig.currency, rate)
      }
    } catch (error) {
      console.error(`[Dzengi] Exception fetching ${pairConfig.pair}:`, error)
    }
  }

  /**
   * Fetch all currency rates
   */
  private async fetchAllCurrencyRates(): Promise<void> {
    const promises = this.CURRENCY_PAIRS.map(config => this.fetchCurrencyRate(config))
    await Promise.all(promises)
    
    // Always ensure USD is 1
    this.currencyRates.set('USD', 1)
    
    // Notify subscribers
    this.currencySubscribers.forEach(callback => {
      try {
        callback(Object.fromEntries(this.currencyRates))
      } catch (error) {
        console.error('[Dzengi] Error in currency callback:', error)
      }
    })
  }

  /**
   * Start currency update interval (polls every 30 seconds)
   */
  private startCurrencyUpdateInterval(): void {
    this.stopCurrencyUpdateInterval()
    
    // Fetch immediately
    this.fetchAllCurrencyRates()
    
    // Then poll every 30 seconds (currency rates change slower than asset prices)
    this.currencyUpdateInterval = setInterval(() => {
      this.fetchAllCurrencyRates()
    }, 30000)
    
  }

  /**
   * Stop currency update interval
   */
  private stopCurrencyUpdateInterval(): void {
    if (this.currencyUpdateInterval) {
      clearInterval(this.currencyUpdateInterval)
      this.currencyUpdateInterval = null
    }
  }

  /**
   * Disconnect and cleanup
   */
  disconnect(): void {
    this.stopPriceUpdateInterval()
    this.stopCurrencyUpdateInterval()
    this.subscribers.clear()
    this.currencySubscribers.clear()
    this.currentPrices.clear()
    this.currencyRates.clear()
    this.subscribedSymbols.clear()
  }

  /**
   * Check if service is active (has subscribers)
   */
  isConnected(): boolean {
    return this.priceUpdateInterval !== null
  }
}

// Export singleton instance
export const dzengiPriceFeed = new DzengiPriceFeedService()

// Auto-configure from environment variables if available
if (typeof window === 'undefined') {
  // Server-side: use process.env
  dzengiPriceFeed.configure({
    useDemo: process.env.DZENGI_USE_DEMO === 'true'
  })
} else {
  // Client-side: use live endpoint by default
  dzengiPriceFeed.configure({
    useDemo: false
  })
}

// Export for testing
export { DzengiPriceFeedService }
