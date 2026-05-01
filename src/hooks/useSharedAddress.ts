"use client"

import { useCallback, useEffect, useState } from 'react'
import {
  SHARED_ADDRESS_KEYS,
  SHARED_STORAGE_EVENT,
  TOKENS_LIST_STORAGE_KEY,
  readSharedStorageValue,
  writeSharedStorageValue,
} from '@/lib/sharedStorage'

export function useSharedAddress(storageKey: string, fallbackValue = '') {
  const [value, setValue] = useState<string>(fallbackValue)

  useEffect(() => {
    const nextValue = readSharedStorageValue(storageKey, fallbackValue)
    setValue(nextValue)

    if (!window.localStorage.getItem(storageKey) && fallbackValue) {
      window.localStorage.setItem(storageKey, fallbackValue)
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key === storageKey) {
        setValue(event.newValue ?? '')
      }
    }

    const handleSharedUpdate = (event: Event) => {
      const customEvent = event as CustomEvent<{ key?: string; value?: string }>
      if (customEvent.detail?.key === storageKey) {
        setValue(customEvent.detail.value ?? '')
      }
    }

    window.addEventListener('storage', handleStorage)
    window.addEventListener(SHARED_STORAGE_EVENT, handleSharedUpdate as EventListener)

    return () => {
      window.removeEventListener('storage', handleStorage)
      window.removeEventListener(SHARED_STORAGE_EVENT, handleSharedUpdate as EventListener)
    }
  }, [fallbackValue, storageKey])

  const updateValue = useCallback((nextValue: string) => {
    setValue(nextValue)

    writeSharedStorageValue(storageKey, nextValue)
  }, [storageKey])

  return [value, updateValue] as const
}

export { SHARED_ADDRESS_KEYS, TOKENS_LIST_STORAGE_KEY }
