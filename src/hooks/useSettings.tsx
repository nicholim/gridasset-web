'use client'

import { useState, useEffect, useCallback, createContext, useContext } from 'react'

const SETTINGS_KEY = 'portfolio-mgmt-settings'

export interface Settings {
  // Channels
  browserNotifications: boolean
  emailNotifications: boolean
  emailAddress?: string
  // Alert types
  performanceAlerts: boolean
  depositAlerts: boolean
  drawdownAlerts: boolean
  // Display
  currency: string
  dateFormat: string
  theme: string
  // Thresholds
  drawdownThreshold: string
  depositThreshold: string
  performanceThreshold: string
  // Admin-specific settings
  defaultRpcUrl?: string
  defaultChainId?: string
  autoExpandSetup?: boolean
  verboseDeployLogs?: boolean
}

export const defaultSettings: Settings = {
  browserNotifications: false,
  emailNotifications: false,
  performanceAlerts: true,
  depositAlerts: true,
  drawdownAlerts: true,
  currency: 'USD',
  dateFormat: 'MM/DD/YYYY',
  theme: 'light',
  drawdownThreshold: '10',
  depositThreshold: '100000',
  performanceThreshold: '5',
}

// Currency symbols and fallback conversion rates (used when live rates unavailable)
// Only includes currencies supported by Dzengi API
export const CURRENCY_CONFIG: Record<string, { symbol: string; rate: number }> = {
  USD: { symbol: '$', rate: 1 },
  EUR: { symbol: '€', rate: 0.92 },
  GBP: { symbol: '£', rate: 0.79 },
  JPY: { symbol: '¥', rate: 149.5 },
  AUD: { symbol: 'A$', rate: 1.53 },
}

interface SettingsContextType {
  settings: Settings
  updateSettings: (newSettings: Partial<Settings>) => void
  formatCurrency: (value: number) => string
  formatDate: (date: Date | string) => string
  isLoaded: boolean
  currencyRates: Record<string, number>
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined)

export function useSettings(): SettingsContextType {
  const context = useContext(SettingsContext)
  if (context === undefined) {
    // Return a default implementation if used outside provider
    return useSettingsState()
  }
  return context
}

export function useSettingsState(): SettingsContextType {
  const [settings, setSettings] = useState<Settings>(defaultSettings)
  const [isLoaded, setIsLoaded] = useState(false)
  const [currencyRates, setCurrencyRates] = useState<Record<string, number>>({
    USD: 1,
    EUR: 0.92,
    GBP: 0.79,
    JPY: 149.5,
    AUD: 1.53,
  })

  // Load settings from localStorage on mount
  useEffect(() => {
    if (typeof window === 'undefined') return

    try {
      const stored = localStorage.getItem(SETTINGS_KEY)
      if (stored) {
        const parsed = JSON.parse(stored)
        setSettings({ ...defaultSettings, ...parsed })
      }
    } catch (e) {
      console.error('Failed to load settings:', e)
    }
    setIsLoaded(true)
  }, [])

  // Subscribe to live currency rates (lazy load to avoid SSR issues)
  useEffect(() => {
    if (typeof window === 'undefined') return

    let unsubscribe: (() => void) | null = null

    // Dynamically import to avoid SSR issues with WebSocket
    import('@/services/currencyRates').then(({ currencyRateService }) => {
      unsubscribe = currencyRateService.subscribe((rates) => {
        setCurrencyRates(rates)
      })
    }).catch((error) => {
      console.warn('Failed to load currency rate service:', error)
    })

    return () => {
      if (unsubscribe) {
        unsubscribe()
      }
    }
  }, [])

  // Apply theme when settings change
  useEffect(() => {
    if (!isLoaded || typeof window === 'undefined') return

    const root = document.documentElement
    if (settings.theme === 'dark') {
      root.classList.add('dark')
    } else if (settings.theme === 'light') {
      root.classList.remove('dark')
    } else {
      // Auto - follow system preference
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      if (prefersDark) {
        root.classList.add('dark')
      } else {
        root.classList.remove('dark')
      }
    }
  }, [settings.theme, isLoaded])

  const updateSettings = useCallback((newSettings: Partial<Settings>) => {
    setSettings(prev => {
      const updated = { ...prev, ...newSettings }
      // Save to localStorage
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(updated))
        } catch (e) {
          console.error('Failed to save settings:', e)
        }
      }
      return updated
    })
  }, [])

  const formatCurrency = useCallback((value: number): string => {
    const config = CURRENCY_CONFIG[settings.currency] || CURRENCY_CONFIG.USD
    // Use live rate if available, otherwise fall back to static rate
    const rate = currencyRates[settings.currency] ?? config.rate
    const convertedValue = value * rate
    
    // Format based on currency
    if (settings.currency === 'JPY') {
      return `${config.symbol}${Math.round(convertedValue).toLocaleString()}`
    }
    
    return `${config.symbol}${convertedValue.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  }, [settings.currency, currencyRates])

  const formatDate = useCallback((date: Date | string): string => {
    const d = typeof date === 'string' ? new Date(date) : date
    
    if (isNaN(d.getTime())) return 'Invalid date'

    const day = d.getDate().toString().padStart(2, '0')
    const month = (d.getMonth() + 1).toString().padStart(2, '0')
    const year = d.getFullYear()

    switch (settings.dateFormat) {
      case 'DD/MM/YYYY':
        return `${day}/${month}/${year}`
      case 'YYYY-MM-DD':
        return `${year}-${month}-${day}`
      case 'MM/DD/YYYY':
      default:
        return `${month}/${day}/${year}`
    }
  }, [settings.dateFormat])

  return {
    settings,
    updateSettings,
    formatCurrency,
    formatDate,
    isLoaded,
    currencyRates,
  }
}

// Provider component for app-wide settings
export { SettingsContext }

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const settingsState = useSettingsState()

  return (
    <SettingsContext.Provider value={settingsState}>
      {children}
    </SettingsContext.Provider>
  )
}
