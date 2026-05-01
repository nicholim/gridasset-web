/**
 * Persist fund-manager risk alert acknowledgements so banners/modals do not
 * reappear on every dashboard visit while the same breach class is active.
 * Cleared on logout (see useAuth) per wallet.
 */

const LS_KEY = 'gridasset:fm-risk-ack-v1'

type Severity = 'warning' | 'critical'

interface AckStore {
  [walletLower: string]: Record<string, Severity>
}

function loadStore(): AckStore {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(LS_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as AckStore
  } catch {
    return {}
  }
}

function saveStore(store: AckStore) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LS_KEY, JSON.stringify(store))
  } catch {
    /* ignore quota */
  }
}

function keyVaultMetric(vault: string, metric: string) {
  return `${vault.toLowerCase()}:${metric}`
}

export function readPersistedAck(
  wallet: string | null | undefined,
  vault: string,
  metric: string,
): Severity | undefined {
  if (!wallet) return undefined
  const store = loadStore()
  const w = wallet.toLowerCase()
  return store[w]?.[keyVaultMetric(vault, metric)]
}

export function persistAck(
  wallet: string | null | undefined,
  vault: string,
  metric: string,
  severity: Severity,
) {
  if (!wallet) return
  const store = loadStore()
  const w = wallet.toLowerCase()
  if (!store[w]) store[w] = {}
  store[w][keyVaultMetric(vault, metric)] = severity
  saveStore(store)
}

export function persistAckMany(
  wallet: string | null | undefined,
  entries: { vaultAddress: string; metric: string; severity: Severity }[],
) {
  if (!wallet || entries.length === 0) return
  const store = loadStore()
  const w = wallet.toLowerCase()
  if (!store[w]) store[w] = {}
  for (const e of entries) {
    store[w][keyVaultMetric(e.vaultAddress, e.metric)] = e.severity
  }
  saveStore(store)
}

/** When a metric is no longer in breach, allow future alerts for that vault+metric. */
export function clearPersistedAckIfPresent(
  wallet: string | null | undefined,
  vault: string,
  metric: string,
) {
  if (!wallet) return
  const store = loadStore()
  const w = wallet.toLowerCase()
  const inner = store[w]
  if (!inner) return
  const k = keyVaultMetric(vault, metric)
  if (!(k in inner)) return
  delete inner[k]
  if (Object.keys(inner).length === 0) delete store[w]
  saveStore(store)
}

export function clearAllPersistedAcksForWallet(wallet: string | null | undefined) {
  if (!wallet) return
  const store = loadStore()
  delete store[wallet.toLowerCase()]
  saveStore(store)
}
