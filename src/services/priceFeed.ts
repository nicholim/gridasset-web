/**
 * Price Feed Integration Service
 * 
 * Creates service to fetch real-time and historical price data
 * Implements fallback mechanisms for price feed failures
 * 
 * Requirements: 7.4, 7.5
 */

export interface PriceData {
  symbol: string
  price: number
  timestamp: Date
  volume24h?: number
  change24h?: number
  changePercent24h?: number
  marketCap?: number
  source: string
}

export interface HistoricalPriceData {
  symbol: string
  prices: Array<{
    timestamp: Date
    open: number
    high: number
    low: number
    close: number
    volume: number
  }>
  source: string
}

export interface PriceFeedConfig {
  primaryProvider: string
  fallbackProviders: string[]
  updateInterval: number
  retryAttempts: number
  retryDelay: number
  cacheTimeout: number
}

export interface PriceFeedMetrics {
  totalRequests: number
  successfulRequests: number
  failedRequests: number
  averageResponseTime: number
  cacheHitRate: number
  providerUsage: Record<string, number>
}

export abstract class PriceFeedProvider {
  abstract name: string
  abstract supportedSymbols: string[]
  
  abstract getCurrentPrice(symbol: string): Promise<PriceData>
  abstract getHistoricalPrices(symbol: string, from: Date, to: Date): Promise<HistoricalPriceData>
  abstract isHealthy(): Promise<boolean>
}

/**
 * CoinGecko Price Feed Provider
 */
export class CoinGeckoPriceFeedProvider extends PriceFeedProvider {
  name = 'CoinGecko'
  supportedSymbols = ['BTC', 'ETH', 'MATIC', 'USDC', 'USDT', 'DAI']
  private baseUrl = 'https://api.coingecko.com/api/v3'
  private apiKey?: string

  constructor(apiKey?: string) {
    super()
    this.apiKey = apiKey
  }

  async getCurrentPrice(symbol: string): Promise<PriceData> {
    try {
      const coinId = this.symbolToCoinId(symbol)
      const url = `${this.baseUrl}/simple/price?ids=${coinId}&vs_currencies=usd&include_24hr_vol=true&include_24hr_change=true&include_market_cap=true`
      
      const headers: Record<string, string> = {}
      if (this.apiKey) {
        headers['x-cg-demo-api-key'] = this.apiKey
      }

      const response = await fetch(url, { headers })
      
      if (!response.ok) {
        throw new Error(`CoinGecko API error: ${response.status}`)
      }

      const data = await response.json()
      const coinData = data[coinId]

      if (!coinData) {
        throw new Error(`No data found for symbol: ${symbol}`)
      }

      return {
        symbol,
        price: coinData.usd,
        timestamp: new Date(),
        volume24h: coinData.usd_24h_vol,
        change24h: coinData.usd_24h_change,
        changePercent24h: coinData.usd_24h_change,
        marketCap: coinData.usd_market_cap,
        source: this.name
      }
    } catch (error) {
      console.error(`CoinGecko price fetch error for ${symbol}:`, error)
      throw error
    }
  }

  async getHistoricalPrices(symbol: string, from: Date, to: Date): Promise<HistoricalPriceData> {
    try {
      const coinId = this.symbolToCoinId(symbol)
      const fromTimestamp = Math.floor(from.getTime() / 1000)
      const toTimestamp = Math.floor(to.getTime() / 1000)
      
      const url = `${this.baseUrl}/coins/${coinId}/market_chart/range?vs_currency=usd&from=${fromTimestamp}&to=${toTimestamp}`
      
      const headers: Record<string, string> = {}
      if (this.apiKey) {
        headers['x-cg-demo-api-key'] = this.apiKey
      }

      const response = await fetch(url, { headers })
      
      if (!response.ok) {
        throw new Error(`CoinGecko API error: ${response.status}`)
      }

      const data = await response.json()

      const prices = data.prices.map((price: [number, number], index: number) => ({
        timestamp: new Date(price[0]),
        open: price[1],
        high: price[1], // CoinGecko doesn't provide OHLC, using close price
        low: price[1],
        close: price[1],
        volume: data.total_volumes[index] ? data.total_volumes[index][1] : 0
      }))

      return {
        symbol,
        prices,
        source: this.name
      }
    } catch (error) {
      console.error(`CoinGecko historical price fetch error for ${symbol}:`, error)
      throw error
    }
  }

  async isHealthy(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/ping`)
      return response.ok
    } catch {
      return false
    }
  }

  private symbolToCoinId(symbol: string): string {
    const mapping: Record<string, string> = {
      'BTC': 'bitcoin',
      'ETH': 'ethereum',
      'MATIC': 'matic-network',
      'USDC': 'usd-coin',
      'USDT': 'tether',
      'DAI': 'dai'
    }
    return mapping[symbol.toUpperCase()] || symbol.toLowerCase()
  }
}

/**
 * Mock Price Feed Provider (for testing/development)
 */
export class MockPriceFeedProvider extends PriceFeedProvider {
  name = 'Mock'
  supportedSymbols = ['BTC', 'ETH', 'MATIC', 'USDC', 'USDT', 'DAI']
  private mockPrices: Record<string, number> = {
    'BTC': 50000,
    'ETH': 3000,
    'MATIC': 1.5,
    'USDC': 1.0,
    'USDT': 1.0,
    'DAI': 1.0
  }

  async getCurrentPrice(symbol: string): Promise<PriceData> {
    // Simulate API delay
    await new Promise(resolve => setTimeout(resolve, 100))

    const basePrice = this.mockPrices[symbol.toUpperCase()]
    if (!basePrice) {
      throw new Error(`Unsupported symbol: ${symbol}`)
    }

    // Add some random variation
    const variation = (Math.random() - 0.5) * 0.1 // ±5% variation
    const price = basePrice * (1 + variation)

    return {
      symbol,
      price,
      timestamp: new Date(),
      volume24h: Math.random() * 1000000,
      change24h: (Math.random() - 0.5) * 1000,
      changePercent24h: (Math.random() - 0.5) * 10,
      marketCap: price * 21000000, // Mock market cap
      source: this.name
    }
  }

  async getHistoricalPrices(symbol: string, from: Date, to: Date): Promise<HistoricalPriceData> {
    // Simulate API delay
    await new Promise(resolve => setTimeout(resolve, 200))

    const basePrice = this.mockPrices[symbol.toUpperCase()]
    if (!basePrice) {
      throw new Error(`Unsupported symbol: ${symbol}`)
    }

    const prices = []
    const dayMs = 24 * 60 * 60 * 1000
    let currentDate = new Date(from)

    while (currentDate <= to) {
      const variation = (Math.random() - 0.5) * 0.2 // ±10% variation
      const price = basePrice * (1 + variation)
      
      prices.push({
        timestamp: new Date(currentDate),
        open: price * 0.99,
        high: price * 1.02,
        low: price * 0.98,
        close: price,
        volume: Math.random() * 100000
      })

      currentDate = new Date(currentDate.getTime() + dayMs)
    }

    return {
      symbol,
      prices,
      source: this.name
    }
  }

  async isHealthy(): Promise<boolean> {
    return true
  }
}

/**
 * Price Feed Service with fallback mechanisms
 */
export class PriceFeedService {
  private providers: PriceFeedProvider[]
  private config: PriceFeedConfig
  private cache: Map<string, { data: PriceData; timestamp: Date }> = new Map()
  private metrics: PriceFeedMetrics = {
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    averageResponseTime: 0,
    cacheHitRate: 0,
    providerUsage: {}
  }
  private updateInterval?: NodeJS.Timeout

  constructor(providers: PriceFeedProvider[], config: PriceFeedConfig) {
    this.providers = providers
    this.config = config
    
    // Initialize provider usage metrics
    providers.forEach(provider => {
      this.metrics.providerUsage[provider.name] = 0
    })
  }

  /**
   * Get current price with fallback mechanism
   * @param symbol - Asset symbol
   * @returns Price data
   */
  async getCurrentPrice(symbol: string): Promise<PriceData> {
    const startTime = Date.now()
    this.metrics.totalRequests++

    // Check cache first
    const cached = this.getCachedPrice(symbol)
    if (cached) {
      this.updateMetrics(startTime, true, true)
      return cached
    }

    // Try providers in order
    for (const provider of this.providers) {
      if (!provider.supportedSymbols.includes(symbol.toUpperCase())) {
        continue
      }

      try {
        const price = await this.fetchWithRetry(provider, symbol)
        this.cachePrice(symbol, price)
        this.metrics.providerUsage[provider.name]++
        this.updateMetrics(startTime, true, false)
        return price
      } catch (error) {
        console.warn(`Provider ${provider.name} failed for ${symbol}:`, error)
        continue
      }
    }

    this.metrics.failedRequests++
    throw new Error(`Failed to fetch price for ${symbol} from all providers`)
  }

  /**
   * Get historical prices with fallback mechanism
   * @param symbol - Asset symbol
   * @param from - Start date
   * @param to - End date
   * @returns Historical price data
   */
  async getHistoricalPrices(symbol: string, from: Date, to: Date): Promise<HistoricalPriceData> {
    const startTime = Date.now()
    this.metrics.totalRequests++

    // Try providers in order
    for (const provider of this.providers) {
      if (!provider.supportedSymbols.includes(symbol.toUpperCase())) {
        continue
      }

      try {
        const data = await provider.getHistoricalPrices(symbol, from, to)
        this.metrics.providerUsage[provider.name]++
        this.updateMetrics(startTime, true, false)
        return data
      } catch (error) {
        console.warn(`Provider ${provider.name} failed for historical ${symbol}:`, error)
        continue
      }
    }

    this.metrics.failedRequests++
    throw new Error(`Failed to fetch historical prices for ${symbol} from all providers`)
  }

  /**
   * Get multiple current prices
   * @param symbols - Array of asset symbols
   * @returns Array of price data
   */
  async getMultiplePrices(symbols: string[]): Promise<PriceData[]> {
    const promises = symbols.map(symbol => 
      this.getCurrentPrice(symbol).catch(error => {
        console.error(`Failed to fetch price for ${symbol}:`, error)
        return null
      })
    )

    const results = await Promise.all(promises)
    return results.filter((price): price is PriceData => price !== null)
  }

  /**
   * Start automatic price updates
   * @param symbols - Symbols to update
   * @param callback - Callback for price updates
   */
  startPriceUpdates(symbols: string[], callback: (prices: PriceData[]) => void): void {
    if (this.updateInterval) {
      clearInterval(this.updateInterval)
    }

    this.updateInterval = setInterval(async () => {
      try {
        const prices = await this.getMultiplePrices(symbols)
        callback(prices)
      } catch (error) {
        console.error('Price update error:', error)
      }
    }, this.config.updateInterval)

  }

  /**
   * Stop automatic price updates
   */
  stopPriceUpdates(): void {
    if (this.updateInterval) {
      clearInterval(this.updateInterval)
      this.updateInterval = undefined
    }
  }

  /**
   * Check provider health
   * @returns Provider health status
   */
  async checkProviderHealth(): Promise<Record<string, boolean>> {
    const healthChecks = await Promise.all(
      this.providers.map(async provider => ({
        name: provider.name,
        healthy: await provider.isHealthy().catch(() => false)
      }))
    )

    return healthChecks.reduce((acc, check) => {
      acc[check.name] = check.healthy
      return acc
    }, {} as Record<string, boolean>)
  }

  /**
   * Get service metrics
   * @returns Current metrics
   */
  getMetrics(): PriceFeedMetrics {
    return { ...this.metrics }
  }

  /**
   * Clear price cache
   */
  clearCache(): void {
    this.cache.clear()
  }

  /**
   * Get cached price if valid
   * @param symbol - Asset symbol
   * @returns Cached price data or null
   */
  private getCachedPrice(symbol: string): PriceData | null {
    const cached = this.cache.get(symbol.toUpperCase())
    if (!cached) return null

    const age = Date.now() - cached.timestamp.getTime()
    if (age > this.config.cacheTimeout) {
      this.cache.delete(symbol.toUpperCase())
      return null
    }

    return cached.data
  }

  /**
   * Cache price data
   * @param symbol - Asset symbol
   * @param price - Price data
   */
  private cachePrice(symbol: string, price: PriceData): void {
    this.cache.set(symbol.toUpperCase(), {
      data: price,
      timestamp: new Date()
    })
  }

  /**
   * Fetch price with retry mechanism
   * @param provider - Price feed provider
   * @param symbol - Asset symbol
   * @returns Price data
   */
  private async fetchWithRetry(provider: PriceFeedProvider, symbol: string): Promise<PriceData> {
    let lastError: Error | null = null

    for (let attempt = 1; attempt <= this.config.retryAttempts; attempt++) {
      try {
        return await provider.getCurrentPrice(symbol)
      } catch (error) {
        lastError = error as Error
        
        if (attempt < this.config.retryAttempts) {
          await new Promise(resolve => setTimeout(resolve, this.config.retryDelay * attempt))
        }
      }
    }

    throw lastError || new Error('Max retry attempts reached')
  }

  /**
   * Update service metrics
   * @param startTime - Request start time
   * @param success - Whether request was successful
   * @param fromCache - Whether data came from cache
   */
  private updateMetrics(startTime: number, success: boolean, fromCache: boolean): void {
    const responseTime = Date.now() - startTime
    
    if (success) {
      this.metrics.successfulRequests++
    }

    // Update average response time
    const totalRequests = this.metrics.successfulRequests + this.metrics.failedRequests
    this.metrics.averageResponseTime = 
      (this.metrics.averageResponseTime * (totalRequests - 1) + responseTime) / totalRequests

    // Update cache hit rate
    const cacheHits = fromCache ? 1 : 0
    this.metrics.cacheHitRate = 
      (this.metrics.cacheHitRate * (this.metrics.totalRequests - 1) + cacheHits) / this.metrics.totalRequests
  }

  /**
   * Shutdown price feed service
   */
  shutdown(): void {
    this.stopPriceUpdates()
    this.clearCache()
  }
}

// Default price feed configuration
export const DEFAULT_PRICE_FEED_CONFIG: PriceFeedConfig = {
  primaryProvider: 'CoinGecko',
  fallbackProviders: ['Mock'],
  updateInterval: 30000, // 30 seconds
  retryAttempts: 3,
  retryDelay: 1000, // 1 second
  cacheTimeout: 60000 // 1 minute
}

export default PriceFeedService