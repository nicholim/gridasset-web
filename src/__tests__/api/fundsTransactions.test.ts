/**
 * Tests for GET /api/funds/transactions
 *
 * Verifies:
 * - Returns 400 when neither investor nor manager is provided
 * - Investor mode: returns transactions across all active funds
 * - Manager mode: returns trades for managed funds only
 * - Handles RPC failures gracefully (skips failed funds, returns partial results)
 * - Processes funds sequentially (not in parallel)
 */

import { NextRequest } from 'next/server'

// ─── Mocks ───────────────────────────────────────────────────────────────────

const mockGetActiveFunds = jest.fn()

jest.mock('@/lib/onChainRegistry', () => ({
  getActiveFunds: (...args: any[]) => mockGetActiveFunds(...args),
}))

const mockGetInvestorTransactions = jest.fn()
const mockGetTradeHistory = jest.fn()

jest.mock('@/services/productChain', () => {
  return {
    ProductChainService: jest.fn().mockImplementation(() => ({
      getInvestorTransactions: (...args: any[]) => mockGetInvestorTransactions(...args),
      getTradeHistory: (...args: any[]) => mockGetTradeHistory(...args),
    })),
  }
})

import { GET } from '@/app/api/funds/transactions/route'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeRequest(params: Record<string, string>) {
  const url = new URL('http://localhost:3000/api/funds/transactions')
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return new NextRequest(url)
}

const FUND_A = {
  vaultAddress: '0xVaultA',
  comptrollerAddress: '0xCompA',
  fundManagerAddress: '0xManager1',
  denominationAsset: '0xUSDC',
  name: 'Fund A',
  shareSymbol: 'FA',
  inceptionTimestamp: 1700000000,
  isActive: true,
  trackedAssetSymbols: ['BTC'],
  allocationsBps: [10000],
}

const FUND_B = {
  vaultAddress: '0xVaultB',
  comptrollerAddress: '0xCompB',
  fundManagerAddress: '0xManager2',
  denominationAsset: '0xDAI',
  name: 'Fund B',
  shareSymbol: 'FB',
  inceptionTimestamp: 1700000000,
  isActive: true,
  trackedAssetSymbols: ['ETH'],
  allocationsBps: [10000],
}

// ─── Tests ───────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks()
  mockGetActiveFunds.mockResolvedValue([FUND_A, FUND_B])
})

describe('GET /api/funds/transactions', () => {
  it('returns 400 when no investor or manager param', async () => {
    const res = await GET(makeRequest({}))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/investor.*manager/i)
  })

  it('returns investor transactions across all funds', async () => {
    const depositTx = {
      type: 'deposit' as const,
      investor: '0xInvestor',
      amount: '100.0',
      shares: '100.0',
      timestamp: 1700001000,
    }
    const redeemTx = {
      type: 'withdrawal' as const,
      investor: '0xInvestor',
      amount: '50.0',
      shares: '50.0',
      timestamp: 1700002000,
    }

    mockGetInvestorTransactions
      .mockResolvedValueOnce([depositTx])  // Fund A
      .mockResolvedValueOnce([redeemTx])   // Fund B

    const res = await GET(makeRequest({ investor: '0xInvestor' }))
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.transactions).toHaveLength(2)
    // Should be sorted newest first
    expect(body.transactions[0].timestamp).toBe(1700002000)
    expect(body.transactions[1].timestamp).toBe(1700001000)
    // Should have productName attached
    expect(body.transactions[0].productName).toBe('Fund B')
    expect(body.transactions[1].productName).toBe('Fund A')
  })

  it('returns manager trades only for their funds', async () => {
    const trade = {
      tokenInSymbol: 'USDC',
      tokenOutSymbol: 'ETH',
      amountIn: '1000',
      amountOut: '0.5',
      timestamp: 1700003000,
    }

    mockGetTradeHistory.mockResolvedValue([trade])

    const res = await GET(makeRequest({ manager: '0xManager1' }))
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.trades).toHaveLength(1)
    expect(body.trades[0].productName).toBe('Fund A')

    // Should only call getTradeHistory for Manager1's fund (Fund A), not Fund B
    expect(mockGetTradeHistory).toHaveBeenCalledTimes(1)
    expect(mockGetTradeHistory).toHaveBeenCalledWith('0xCompA', 1700000000)
  })

  it('skips funds that fail and returns partial results', async () => {
    mockGetInvestorTransactions
      .mockRejectedValueOnce(new Error('RPC timeout'))  // Fund A fails
      .mockResolvedValueOnce([{ type: 'deposit', timestamp: 1700001000 }])  // Fund B succeeds

    const res = await GET(makeRequest({ investor: '0xInvestor' }))
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.transactions).toHaveLength(1)
    expect(body.transactions[0].productName).toBe('Fund B')
  })

  it('returns empty array when no funds have transactions', async () => {
    mockGetInvestorTransactions.mockResolvedValue([])

    const res = await GET(makeRequest({ investor: '0xInvestor' }))
    const body = await res.json()
    expect(body.transactions).toEqual([])
  })

  it('processes funds sequentially (not in parallel)', async () => {
    const callOrder: string[] = []

    mockGetInvestorTransactions.mockImplementation(async (comptroller: string) => {
      callOrder.push(`start-${comptroller}`)
      await new Promise((r) => setTimeout(r, 10))
      callOrder.push(`end-${comptroller}`)
      return []
    })

    await GET(makeRequest({ investor: '0xInvestor' }))

    // Sequential: start-A, end-A, start-B, end-B
    // Parallel would be: start-A, start-B, end-A, end-B
    expect(callOrder).toEqual([
      'start-0xCompA',
      'end-0xCompA',
      'start-0xCompB',
      'end-0xCompB',
    ])
  })
})
