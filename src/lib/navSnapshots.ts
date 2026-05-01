import { ethers } from 'ethers'
import { getSharedProvider, retryRpcCall } from './rpcProvider'

const COMPTROLLER_ABI = [
  'function getAllSnapshots() external view returns ((uint256 sharePrice, uint256 totalAssets, uint256 totalSupply, uint256 timestamp)[])',
  'function getSnapshotCount() external view returns (uint256)',
]

const MIN_REAL_DATA_DAYS = 30

export interface DailyNAV {
  date: string       // YYYY-MM-DD UTC
  navPerShare: number
  timestamp: number  // Unix seconds
}

export interface NAVHistory {
  dailyNAVs: DailyNAV[]
  dailyReturns: number[]  // decimal fractions, e.g. 0.012 = +1.2%
  inceptionNAV: number
  currentNAV: number
  snapshotCount: number
  isEstimated: boolean    // true when < MIN_REAL_DATA_DAYS of distinct days
}

function getRpcUrl(): string {
  return process.env.PRODUCT_CHAIN_RPC_URL ?? ''
}

/**
 * Returns the navPerShare of the latest snapshot on or before targetDate.
 * dailyNAVs must be sorted chronologically.
 */
export function navAtDate(dailyNAVs: DailyNAV[], targetDate: Date): number | null {
  const targetStr = targetDate.toISOString().slice(0, 10)
  let result: DailyNAV | null = null
  for (const nav of dailyNAVs) {
    if (nav.date <= targetStr) result = nav
    else break
  }
  return result?.navPerShare ?? null
}

/**
 * Reads all on-chain NAV snapshots from the Comptroller, de-duplicates by
 * calendar day (keeping the last snapshot of each day), and derives the
 * daily return series.
 *
 * getAllSnapshots() is fine for early-stage funds. Once snapshot count grows
 * large (> ~500), switch to paginated getSnapshot(index) calls.
 */
export async function getNavHistory(comptrollerAddress: string): Promise<NAVHistory> {
  const provider = getSharedProvider(getRpcUrl())
  const comptroller = new ethers.Contract(comptrollerAddress, COMPTROLLER_ABI, provider)

  const raw: Array<{ sharePrice: bigint; totalAssets: bigint; totalSupply: bigint; timestamp: bigint }> =
    await retryRpcCall(
      () => comptroller.getAllSnapshots(),
      { label: `Comptroller(${comptrollerAddress.slice(0, 10)}).getAllSnapshots` },
    )

  if (raw.length === 0) {
    return { dailyNAVs: [], dailyReturns: [], inceptionNAV: 1, currentNAV: 1, snapshotCount: 0, isEstimated: true }
  }

  // De-duplicate: last snapshot per UTC calendar day wins (23h cooldown means at most 2 per day)
  const byDay = new Map<string, { navPerShare: number; timestamp: number }>()
  for (const snap of raw) {
    const ts = Number(snap.timestamp)
    const date = new Date(ts * 1000).toISOString().slice(0, 10)
    byDay.set(date, { navPerShare: Number(snap.sharePrice) / 1e18, timestamp: ts })
  }

  const dailyNAVs: DailyNAV[] = Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({ date, ...v }))

  const dailyReturns: number[] = []
  for (let i = 1; i < dailyNAVs.length; i++) {
    dailyReturns.push(dailyNAVs[i].navPerShare / dailyNAVs[i - 1].navPerShare - 1)
  }

  return {
    dailyNAVs,
    dailyReturns,
    inceptionNAV: dailyNAVs[0].navPerShare,
    currentNAV: dailyNAVs[dailyNAVs.length - 1].navPerShare,
    snapshotCount: raw.length,
    isEstimated: dailyNAVs.length < MIN_REAL_DATA_DAYS,
  }
}
