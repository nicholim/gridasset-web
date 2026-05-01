/**
 * Currency Rate Service
 * 
 * Provides live currency exchange rates using Dzengi API.
 * Falls back to static rates if API is unavailable.
 * 
 * Supported currencies: USD, EUR, GBP, JPY, CHF, AUD, CAD
 */

import { dzengiPriceFeed } from './dzengiPriceFeed'

// Fallback static rates (approximate, updated periodically)
// Only includes currencies supported by Dzengi API
const FALLBACK_RATES: Record<string, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 149.5,
  AUD: 1.53,
}

type RateUpdateCallback = (rates: Record<string, number>) => void

class CurrencyRateService {
  private rates: Record<string, number> = { ...FALLBACK_RATES }
  private subscribers: Set<RateUpdateCallback> = new Set()
  private unsubscribeFromDzengi: (() => void) | null = null
  private lastUpdate: Date | null = null
  private isInitialized = false

  /**
   * Initialize the service and start fetching live rates
   */
  initialize(): void {
    if (this.isInitialized) return
    this.isInitialized = true

    // Subscribe to Dzengi currency rate updates
    this.unsubscribeFromDzengi = dzengiPriceFeed.subscribeToCurrencyRates(
      (rates) => {
        this.handleRateUpdate(rates)
      }
    )

  }

  /**
   * Subscribe to rate updates
   */
  subscribe(callback: RateUpdateCallback): () => void {
    this.subscribers.add(callback)
    
    // Initialize if not already done
    if (!this.isInitialized) {
      this.initialize()
    }
    
    // Immediately call with current rates
    callback(this.rates)
    
    return () => {
      this.subscribers.delete(callback)
    }
  }

  /**
   * Get current rate for a currency (relative to USD)
   */
  getRate(currency: string): number {
    return this.rates[currency.toUpperCase()] ?? FALLBACK_RATES[currency.toUpperCase()] ?? 1
  }

  /**
   * Get all current rates
   */
  getAllRates(): Record<string, number> {
    return { ...this.rates }
  }

  /**
   * Convert amount from USD to target currency
   */
  convertFromUSD(amount: number, targetCurrency: string): number {
    const rate = this.getRate(targetCurrency)
    return amount * rate
  }

  /**
   * Convert amount from source currency to USD
   */
  convertToUSD(amount: number, sourceCurrency: string): number {
    const rate = this.getRate(sourceCurrency)
    return rate > 0 ? amount / rate : amount
  }

  /**
   * Convert amount between any two currencies
   */
  convert(amount: number, fromCurrency: string, toCurrency: string): number {
    const usdAmount = this.convertToUSD(amount, fromCurrency)
    return this.convertFromUSD(usdAmount, toCurrency)
  }

  /**
   * Get last update timestamp
   */
  getLastUpdate(): Date | null {
    return this.lastUpdate
  }

  /**
   * Handle rate update from Dzengi
   */
  private handleRateUpdate(rates: Record<string, number>): void {
    // Dzengi returns rates already in the correct format (relative to USD)
    Object.entries(rates).forEach(([currency, rate]) => {
      this.rates[currency.toUpperCase()] = rate
    })
    
    // Ensure USD is always 1
    this.rates['USD'] = 1
    
    this.lastUpdate = new Date()
    
    // Notify subscribers
    this.notifySubscribers()
  }

  /**
   * Notify all subscribers of rate changes
   */
  private notifySubscribers(): void {
    this.subscribers.forEach(callback => {
      try {
        callback(this.rates)
      } catch (error) {
        console.error('[CurrencyRates] Error in subscriber callback:', error)
      }
    })
  }

  /**
   * Cleanup and disconnect
   */
  disconnect(): void {
    if (this.unsubscribeFromDzengi) {
      this.unsubscribeFromDzengi()
      this.unsubscribeFromDzengi = null
    }
    this.subscribers.clear()
    this.isInitialized = false
  }
}

// Export singleton instance
export const currencyRateService = new CurrencyRateService()

// Export for testing
export { CurrencyRateService }
