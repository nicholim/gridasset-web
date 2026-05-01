export const SHARED_STORAGE_EVENT = 'vault:shared-storage-update'

export const SHARED_ADDRESS_KEYS = {
  registryAddress: 'vault:registry-address',
  factoryAddress: 'vault:factory-address',
  denominationAsset: 'vault:denomination-asset',
  privateKey: 'vault:private-key',
  privateTradeManagerAddress: 'vault:private-trade-manager-address',
  privateTradeExchangeAdapterAddress: 'vault:private-trade-exchange-adapter-address',
  privateTradeVerifierAddress: 'vault:private-trade-verifier-address',
  privateTradeComptrollerAddress: 'vault:private-trade-comptroller-address',
} as const

export const TOKENS_LIST_STORAGE_KEY = 'vault:tokens-list'

export interface StoredTokenInfo {
  address: string
  symbol: string
  decimals: number
}

export function readSharedStorageValue(storageKey: string, fallbackValue = ''): string {
  if (typeof window === 'undefined') return fallbackValue
  return window.localStorage.getItem(storageKey) ?? fallbackValue
}

export function writeSharedStorageValue(storageKey: string, nextValue: string): void {
  if (typeof window === 'undefined') return

  if (nextValue) {
    window.localStorage.setItem(storageKey, nextValue)
  } else {
    window.localStorage.removeItem(storageKey)
  }

  window.dispatchEvent(
    new CustomEvent(SHARED_STORAGE_EVENT, {
      detail: { key: storageKey, value: nextValue },
    }),
  )
}

export function readStoredTokensList(): StoredTokenInfo[] {
  if (typeof window === 'undefined') return []

  try {
    const stored = window.localStorage.getItem(TOKENS_LIST_STORAGE_KEY)
    if (!stored) return []

    const parsed = JSON.parse(stored)
    if (!Array.isArray(parsed)) return []

    return parsed.filter((token): token is StoredTokenInfo => {
      return (
        typeof token?.address === 'string' &&
        typeof token?.symbol === 'string' &&
        typeof token?.decimals === 'number'
      )
    })
  } catch {
    return []
  }
}