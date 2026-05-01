/**
 * Shared types for the investor dashboard feature.
 * Requirements: 3.1, 3.2, 6.2
 */

import type { FeeStructure, AllocationSlice } from '@/services/productRegistry'

export type { FeeStructure, AllocationSlice }

/**
 * A fully-enriched product combining registry metadata with live on-chain data.
 */
export interface Product {
  // From appConfig.json
  vaultAddress: string
  comptrollerAddress: string
  name: string
  description: string
  minimumInvestment: string
  fundManagerAddress: string
  targetAllocation: AllocationSlice[]

  // From on-chain (Product_Chain)
  sharePrice: bigint
  totalGav: bigint
  denominationAsset: string
  denominationSymbol: string
  denominationDecimals: number
  fees: FeeStructure
  owner: string
  active: boolean
  /**
   * On-chain fund id registered in FundRegistry / used by PrivateTradeManager.
   * Defaults to 1 for the Sepolia demo deployment (single fund).
   */
  fundId?: number
}
