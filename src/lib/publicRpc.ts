const DEFAULT_PUBLIC_CHAIN_ID = 11155111

export function getPublicRpcUrl(preferred?: string): string {
  return (
    preferred ||
    (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_LOCAL_RPC_URL) ||
    (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL) ||
    ''
  )
}

export function requirePublicRpcUrl(preferred?: string): string {
  const rpcUrl = getPublicRpcUrl(preferred)
  if (!rpcUrl) {
    throw new Error(
      'Public RPC URL is not set. Define NEXT_PUBLIC_LOCAL_RPC_URL or NEXT_PUBLIC_SEPOLIA_RPC_URL.',
    )
  }
  return rpcUrl
}

export function getPublicChainId(): number {
  const rawChainId =
    (typeof process !== 'undefined' &&
      (process.env.NEXT_PUBLIC_LOCAL_CHAIN_ID ||
        process.env.NEXT_PUBLIC_SEPOLIA_CHAIN_ID)) ||
    String(DEFAULT_PUBLIC_CHAIN_ID)
  const parsedChainId = Number(rawChainId)
  return Number.isFinite(parsedChainId) && parsedChainId > 0
    ? parsedChainId
    : DEFAULT_PUBLIC_CHAIN_ID
}