'use client'

import { useState, useEffect, useRef } from 'react'

// Known symbols database
const KNOWN_SYMBOLS = {
  crypto: ['BTC', 'ETH', 'USDC', 'USDT', 'BNB', 'SOL', 'ADA', 'AVAX', 'DOT', 'MATIC'],
  stocks: ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'TSLA', 'NVDA', 'META', 'NFLX', 'AMD', 'INTC'],
  etfs: ['SPY', 'QQQ', 'VOO', 'VTI', 'IWM', 'DIA', 'EEM', 'GLD', 'TLT', 'AGG'],
}

interface SymbolAutocompleteProps {
  value: string
  onChange: (value: string, assetClass: string, priceSource: string) => void
  className?: string
}

export default function SymbolAutocomplete({ value, onChange, className }: SymbolAutocompleteProps) {
  const [suggestions, setSuggestions] = useState<Array<{ symbol: string; type: string }>>([])
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)

  // Auto-detect asset class and price source
  const detectAssetInfo = (symbol: string): { assetClass: string; priceSource: string } => {
    const upper = symbol.toUpperCase()
    
    if (KNOWN_SYMBOLS.crypto.includes(upper)) {
      return { assetClass: 'Cryptocurrency', priceSource: 'binance' }
    }
    if (KNOWN_SYMBOLS.stocks.includes(upper)) {
      return { assetClass: 'Tokenized Asset', priceSource: 'dzengi' }
    }
    if (KNOWN_SYMBOLS.etfs.includes(upper)) {
      return { assetClass: 'Tokenized Asset', priceSource: 'dzengi' }
    }
    
    // Default to crypto if unknown
    return { assetClass: 'Cryptocurrency', priceSource: 'binance' }
  }

  useEffect(() => {
    if (value.length >= 2) {
      const upper = value.toUpperCase()
      const matches: Array<{ symbol: string; type: string }> = []
      
      // Search in all categories
      KNOWN_SYMBOLS.crypto.forEach(sym => {
        if (sym.includes(upper)) matches.push({ symbol: sym, type: 'Crypto' })
      })
      KNOWN_SYMBOLS.stocks.forEach(sym => {
        if (sym.includes(upper)) matches.push({ symbol: sym, type: 'Stock' })
      })
      KNOWN_SYMBOLS.etfs.forEach(sym => {
        if (sym.includes(upper)) matches.push({ symbol: sym, type: 'ETF' })
      })
      
      setSuggestions(matches.slice(0, 8))
      setSelectedIndex(0)
    } else {
      setShowSuggestions(false)
      setSuggestions([])
    }
  }, [value])

  // Click outside to close
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        inputRef.current &&
        !inputRef.current.contains(e.target as Node)
      ) {
        setShowSuggestions(false)
      }
    }
    
    const handleScroll = () => {
      // Close dropdown on scroll to avoid positioning issues
      setShowSuggestions(false)
    }
    
    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('scroll', handleScroll, true)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [])

  const handleSelect = (symbol: string) => {
    const { assetClass, priceSource } = detectAssetInfo(symbol)
    onChange(symbol, assetClass, priceSource)
    setShowSuggestions(false)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showSuggestions) return
    
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex(prev => (prev + 1) % suggestions.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex(prev => (prev - 1 + suggestions.length) % suggestions.length)
    } else if (e.key === 'Enter' && suggestions.length > 0) {
      e.preventDefault()
      handleSelect(suggestions[selectedIndex].symbol)
    } else if (e.key === 'Escape') {
      setShowSuggestions(false)
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        placeholder="Symbol (e.g., BTC, AAPL)"
        value={value}
        onChange={(e) => {
          const upper = e.target.value.toUpperCase()
          const { assetClass, priceSource } = detectAssetInfo(upper)
          onChange(upper, assetClass, priceSource)
          // Show suggestions as user types if there are matches
          if (upper.length >= 2) {
            setShowSuggestions(true)
          }
        }}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          // Show suggestions on focus if value is long enough and there are suggestions
          if (value.length >= 2 && suggestions.length > 0) {
            setShowSuggestions(true)
          }
        }}
        className={className}
        autoComplete="off"
      />
      
      {showSuggestions && suggestions.length > 0 && (
        <div
          ref={dropdownRef}
          className="fixed z-[100] bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg shadow-lg max-h-48 overflow-y-auto"
          style={{
            top: inputRef.current ? inputRef.current.getBoundingClientRect().bottom + window.scrollY + 4 : 0,
            left: inputRef.current ? inputRef.current.getBoundingClientRect().left + window.scrollX : 0,
            width: inputRef.current ? inputRef.current.offsetWidth : 'auto'
          }}
        >
          {suggestions.map((item, index) => (
            <button
              key={item.symbol}
              type="button"
              onClick={() => handleSelect(item.symbol)}
              className={`w-full text-left px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors ${
                index === selectedIndex ? 'bg-gray-100 dark:bg-gray-600' : ''
              }`}
            >
              <span className="font-medium text-gray-900 dark:text-white">{item.symbol}</span>
              <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">({item.type})</span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
