/**
 * Shared RPC Provider with Rate-Limit Retry
 *
 * - Singleton provider (avoids duplicate eth_chainId calls)
 * - staticNetwork: true (skips auto-detect on construction)
 * - Automatic retry with backoff on 429 errors
 * - Sequential fetch helper to avoid bursting Alchemy's free tier
 *
 * All RPC traffic goes through Alchemy Sepolia (free tier: ~330 CU/s).
 * Every extra provider instance adds eth_chainId overhead, so reuse is critical.
 */

import { ethers } from 'ethers'
import { requirePublicRpcUrl } from './publicRpc'

let _provider: ethers.JsonRpcProvider | null = null
let _currentUrl: string | null = null

/**
 * Get or create a shared JsonRpcProvider.
 * Reuses the same instance for the same URL to avoid duplicate
 * eth_chainId calls and connection overhead on Alchemy.
 */
export function getSharedProvider(rpcUrl?: string): ethers.JsonRpcProvider {
  const url = requirePublicRpcUrl(rpcUrl)

  if (_provider && _currentUrl === url) {
    return _provider
  }

  // Destroy previous provider to free resources
  if (_provider) {
    _provider.destroy()
  }

  _provider = new ethers.JsonRpcProvider(url, undefined, {
    staticNetwork: true,
  })
  _currentUrl = url

  return _provider
}

/**
 * Retry an async RPC call with exponential backoff.
 * Retries on CALL_EXCEPTION (transient Alchemy empty responses),
 * rate-limit (429), and network errors.
 */
export async function retryRpcCall<T>(
  fn: () => Promise<T>,
  { maxRetries = 3, baseDelayMs = 500, label = 'rpc call' } = {},
): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn()
    } catch (err: any) {
      lastError = err
      const code = err?.code ?? ''
      const message = err?.message ?? ''
      const isRetryable =
        code === 'CALL_EXCEPTION' ||
        code === 'NETWORK_ERROR' ||
        code === 'SERVER_ERROR' ||
        code === 'TIMEOUT' ||
        message.includes('429') ||
        message.includes('rate') ||
        message.includes('failed to detect network')

      if (!isRetryable || attempt === maxRetries) break

      const delay = baseDelayMs * Math.pow(2, attempt)
      console.warn(`[retryRpcCall] ${label} attempt ${attempt + 1} failed (${code}), retrying in ${delay}ms`)
      await new Promise(resolve => setTimeout(resolve, delay))
    }
  }
  throw lastError
}

/**
 * Process an array of items sequentially with a delay between each.
 * Retries failed items (up to 2 retries with exponential backoff) to handle
 * Alchemy 429 rate-limit errors that would otherwise cause partial results.
 *
 * @param items     Array of inputs
 * @param fn        Async function to call for each item
 * @param delayMs   Delay between items (default 200ms)
 * @returns         Array of results (settled — includes both fulfilled and rejected)
 */
export async function sequentialFetch<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  delayMs = 200,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = []
  const MAX_RETRIES = 2

  for (const item of items) {
    let lastError: unknown
    let succeeded = false

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const value = await fn(item)
        results.push({ status: 'fulfilled', value })
        succeeded = true
        break
      } catch (reason) {
        lastError = reason
        // On 429 or rate-limit errors, wait longer before retrying
        const backoff = delayMs * Math.pow(2, attempt + 1)
        await new Promise(resolve => setTimeout(resolve, backoff))
      }
    }

    if (!succeeded) {
      results.push({ status: 'rejected', reason: lastError })
    }

    // Pause between items to stay under rate limit
    if (delayMs > 0) {
      await new Promise(resolve => setTimeout(resolve, delayMs))
    }
  }

  return results
}
