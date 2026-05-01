'use client'
import { useEffect, useState } from 'react'

// Fetches the dev default private key from the server.
// Returns '' in production (the API route enforces this server-side).
// Only fetches when NEXT_PUBLIC_ENABLE_PRIVATE_KEY_AUTH is true to avoid
// an unnecessary request on every page load in prod.
export function useDevPrefillKey(): string {
  const [key, setKey] = useState('')

  useEffect(() => {
    if (process.env.NEXT_PUBLIC_ENABLE_PRIVATE_KEY_AUTH !== 'true') return
    fetch('/api/dev/prefill-key')
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.key) setKey(data.key) })
      .catch(() => {})
  }, [])

  return key
}
