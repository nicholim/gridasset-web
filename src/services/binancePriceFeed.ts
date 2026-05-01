/**
 * Binance WebSocket Price Feed Service
 * 
 * Connects to Binance WebSocket API for real-time cryptocurrency price updates.
 * Supports multiple symbols with automatic reconnection and error handling.
 * 
 * Documentation: https://developers.binance.com/docs/binance-spot-api-docs/web-socket-streams
 */

type PriceUpdateCallback = (symbol: string, price: number, change24h: number) => void

interface TickerData {
  e: string // Event type
  E: number // Event time
  s: string // Symbol
  c: string // Current price
  p: string // Price change
  P: string // Price change percent
  w: string // Weighted average price
  o: string // Open price
  h: string // High price
  l: string // Low price
  v: string // Total traded base asset volume
  q: string // Total traded quote asset volume
}

class BinancePriceFeedService {
  private ws: WebSocket | null = null
  private reconnectTimeout: NodeJS.Timeout | null = null
  private subscribers: Map<string, Set<PriceUpdateCallback>> = new Map()
  private currentPrices: Map<string, { price: number; change24h: number }> = new Map()
  private subscribedSymbols: Set<string> = new Set()
  private reconnectAttempts = 0
  private maxReconnectAttempts = 10
  private reconnectDelay = 3000
  private isConnecting = false

  /**
   * Subscribe to price updates for a specific symbol
   */
  subscribe(symbol: string, callback: PriceUpdateCallback): () => void {
    const normalizedSymbol = symbol.toUpperCase()
    
    if (!this.subscribers.has(normalizedSymbol)) {
      this.subscribers.set(normalizedSymbol, new Set())
    }
    
    this.subscribers.get(normalizedSymbol)!.add(callback)
    
    // Add to subscribed symbols and reconnect if needed
    if (!this.subscribedSymbols.has(normalizedSymbol)) {
      this.subscribedSymbols.add(normalizedSymbol)
      
      // If already connected, we need to reconnect with new symbols
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.reconnect()
      } else if (!this.isConnecting) {
        this.connect()
      }
    }
    
    // Return current price immediately if available
    const currentPrice = this.currentPrices.get(normalizedSymbol)
    if (currentPrice) {
      callback(normalizedSymbol, currentPrice.price, currentPrice.change24h)
    }
    
    // Return unsubscribe function
    return () => {
      const callbacks = this.subscribers.get(normalizedSymbol)
      if (callbacks) {
        callbacks.delete(callback)
        if (callbacks.size === 0) {
          this.subscribers.delete(normalizedSymbol)
          this.subscribedSymbols.delete(normalizedSymbol)
        }
      }
    }
  }

  /**
   * Get current price for a symbol (synchronous)
   */
  getCurrentPrice(symbol: string): { price: number; change24h: number } | null {
    return this.currentPrices.get(symbol.toUpperCase()) || null
  }

  /**
   * Connect to Binance WebSocket
   */
  private connect(): void {
    if (this.isConnecting || (this.ws && this.ws.readyState === WebSocket.OPEN)) {
      return
    }

    if (this.subscribedSymbols.size === 0) {
      return
    }

    this.isConnecting = true

    try {
      // Build stream URL with all subscribed symbols
      // Format: btcusdt@ticker/ethusdt@ticker/solusdt@ticker
      const streams = Array.from(this.subscribedSymbols)
        .map(symbol => `${symbol.toLowerCase()}@ticker`)
        .join('/')
      
      const wsUrl = `wss://stream.binance.com:9443/stream?streams=${streams}`
      this.ws = new WebSocket(wsUrl)

      this.ws.onopen = () => {
        this.isConnecting = false
        this.reconnectAttempts = 0
      }

      this.ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data)
          
          // Binance combined stream format: { stream: "btcusdt@ticker", data: {...} }
          if (message.data) {
            this.handleTickerUpdate(message.data)
          }
        } catch (error) {
          console.error('[Binance] Error parsing message:', error)
        }
      }

      this.ws.onerror = () => {
        // WebSocket error events don't contain useful info - the close event will follow
        // Only log if we're not intentionally reconnecting
        if (!this.isConnecting) {
          console.warn('[Binance] WebSocket connection error (will attempt reconnect)')
        }
        this.isConnecting = false
      }

      this.ws.onclose = () => {
        this.isConnecting = false
        this.ws = null
        
        // Only reconnect if we still have subscribers
        if (this.subscribedSymbols.size > 0) {
          this.scheduleReconnect()
        }
      }
    } catch (error) {
      console.error('[Binance] Connection error:', error)
      this.isConnecting = false
      this.scheduleReconnect()
    }
  }

  /**
   * Handle ticker update from Binance
   */
  private handleTickerUpdate(data: TickerData): void {
    const symbol = data.s // e.g., "BTCUSDT"
    const price = parseFloat(data.c) // Current price
    const change24h = parseFloat(data.P) // 24h change percentage
    
    // Store current price
    this.currentPrices.set(symbol, { price, change24h })
    
    // Notify all subscribers for this symbol
    const callbacks = this.subscribers.get(symbol)
    if (callbacks) {
      callbacks.forEach(callback => {
        try {
          callback(symbol, price, change24h)
        } catch (error) {
          console.error('[Binance] Error in subscriber callback:', error)
        }
      })
    }
  }

  /**
   * Schedule reconnection attempt
   */
  private scheduleReconnect(): void {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout)
    }

    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('[Binance] Max reconnection attempts reached')
      return
    }

    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts)
    this.reconnectAttempts++
    this.reconnectTimeout = setTimeout(() => {
      this.connect()
    }, delay)
  }

  /**
   * Reconnect with current subscriptions
   */
  private reconnect(): void {
    // Reset attempts on intentional reconnect (e.g. new symbol added)
    this.reconnectAttempts = 0
    if (this.ws) {
      this.ws.close()
    }
    this.connect()
  }

  /**
   * Disconnect from Binance WebSocket
   */
  disconnect(): void {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout)
      this.reconnectTimeout = null
    }

    if (this.ws) {
      this.ws.close()
      this.ws = null
    }

    this.subscribers.clear()
    this.currentPrices.clear()
    this.subscribedSymbols.clear()
    this.reconnectAttempts = 0
    this.isConnecting = false
  }

  /**
   * Check if service is connected
   */
  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN
  }
}

// Export singleton instance
export const binancePriceFeed = new BinancePriceFeedService()

// Export for testing
export { BinancePriceFeedService }
