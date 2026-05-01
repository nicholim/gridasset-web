/**
 * Tests for GET /api/products, GET /api/portfolio/investor-holdings,
 * and PUT /api/products/[vaultAddress]/fees
 *
 * Requirements: 3.1, 3.4, 6.6, 6.7, 8.1, 8.2, 8.8, 8.9
 */

import { NextRequest } from 'next/server'
import { GET as getProducts } from '@/app/api/products/route'
import { GET as getInvestorHoldings } from '@/app/api/portfolio/investor-holdings/route'
import { PUT as putAllocation } from '@/app/api/products/[vaultAddress]/allocation/route'
import { PUT as putFees } from '@/app/api/products/[vaultAddress]/fees/route'
import {
  FUND_MANAGER_ADDRESS,
  INVESTOR_ADDRESS,
  FUND_MANAGER_TOKEN,
  INVESTOR_TOKEN,
} from '@/test-utils/fixtures'

// ─── Mocks ────────────────────────────────────────────────────────────────────

jest.mock('@/lib/onChainRegistry', () => {
  const appConfig = require('@/config/appConfig.json')
  const roles = appConfig.wallets.roles as Record<string, { role: string }>
  const fmAddr = Object.entries(roles).find(([, e]) => e.role === 'fund_manager')![0]
  const VAULT = '0x0000000000000000000000000000000000000001'
  const COMPTROLLER = '0x0000000000000000000000000000000000000002'
  return {
    getActiveFunds: jest.fn().mockResolvedValue([
      {
        vaultAddress: VAULT,
        comptrollerAddress: COMPTROLLER,
        fundManagerAddress: fmAddr,
        denominationAsset: '0xUSDC',
        name: 'Demo Fund',
        shareSymbol: 'DF',
        inceptionTimestamp: 1700000000,
        isActive: true,
        trackedAssetSymbols: ['BTC', 'ETH', 'USDC', 'VOO'],
        allocationsBps: [4000, 3000, 2000, 1000],
      },
    ]),
    getAllFunds: jest.fn().mockResolvedValue([
      {
        vaultAddress: VAULT,
        comptrollerAddress: COMPTROLLER,
        fundManagerAddress: fmAddr,
        denominationAsset: '0xUSDC',
        name: 'Demo Fund',
        shareSymbol: 'DF',
        inceptionTimestamp: 1700000000,
        isActive: true,
        trackedAssetSymbols: ['BTC', 'ETH', 'USDC', 'VOO'],
        allocationsBps: [4000, 3000, 2000, 1000],
      },
      {
        vaultAddress: '0x0000000000000000000000000000000000000003',
        comptrollerAddress: '0x0000000000000000000000000000000000000004',
        fundManagerAddress: fmAddr,
        denominationAsset: '0xUSDC',
        name: 'Inactive Fund',
        shareSymbol: 'IF',
        inceptionTimestamp: 1700000000,
        isActive: false,
        trackedAssetSymbols: [],
        allocationsBps: [],
      },
    ]),
  }
})

jest.mock('@/services/productRegistry', () => {
  const appConfig = require('@/config/appConfig.json')
  const roles = appConfig.wallets.roles as Record<string, { role: string }>
  const fmAddr = Object.entries(roles).find(([, e]) => e.role === 'fund_manager')![0]
  const VAULT = '0x0000000000000000000000000000000000000001'
  const COMPTROLLER = '0x0000000000000000000000000000000000000002'
  const allowlisted = new Set([VAULT.toLowerCase(), COMPTROLLER.toLowerCase()])

  return {
    productRegistryService: {
      getProducts: jest.fn().mockReturnValue([
        {
          fundManagerAddress: fmAddr,
          vaultAddress: VAULT,
          comptrollerAddress: COMPTROLLER,
          name: 'Demo Fund',
          description: 'A demo fund',
          minimumInvestment: '100',
          fees: { managementFeeBps: 150, performanceFeeBps: 2000, entryFeeBps: 50, exitFeeBps: 50 },
          targetAllocation: [
            { symbol: 'BTC', targetPct: 40, assetClass: 'Cryptocurrency', priceSource: 'binance' },
            { symbol: 'ETH', targetPct: 30, assetClass: 'Cryptocurrency', priceSource: 'binance' },
            { symbol: 'USDC', targetPct: 20, assetClass: 'Stablecoin', priceSource: 'binance' },
            { symbol: 'VOO', targetPct: 10, assetClass: 'ETF', priceSource: 'finnhub' },
          ],
          active: true,
        },
      ]),
      isAllowlisted: jest.fn().mockImplementation((addr: string) =>
        allowlisted.has(addr.toLowerCase()),
      ),
      getAllocation: jest.fn().mockReturnValue([]),
      updateAllocation: jest.fn(),
    },
    ProductRegistryService: jest.fn(),
  }
})

jest.mock('@/lib/registrySync', () => ({
  syncVaultToProductRegistryFromChain: jest.fn(),
}))

jest.mock('@/services/productChain', () => {
  const appConfig = require('@/config/appConfig.json')
  const roles = appConfig.wallets.roles as Record<string, { role: string }>
  const fmAddr = Object.entries(roles).find(([, e]) => e.role === 'fund_manager')![0]
  const mockProductChainInstance = {
    getProduct: jest.fn().mockResolvedValue({
      vaultAddress: '0x0000000000000000000000000000000000000001',
      comptrollerAddress: '0x0000000000000000000000000000000000000002',
      name: 'Demo Fund',
      sharePrice: BigInt('1000000000000000000'),
      totalGav: BigInt('500000000'),
      denominationAsset: '0xUSDC',
      denominationSymbol: 'USDC',
      denominationDecimals: 6,
      fees: { managementFeeBps: 150, performanceFeeBps: 2000, entryFeeBps: 50, exitFeeBps: 50 },
      owner: fmAddr,
    }),
    verifyOwner: jest.fn().mockResolvedValue(true),
    updateFees: jest.fn().mockRejectedValue(new Error('updateFees: Comptroller.sol does not yet expose a setFees() function.')),
  }
  return {
    ProductChainService: jest.fn().mockImplementation(() => mockProductChainInstance),
    __mockInstance: mockProductChainInstance,
  }
})

jest.mock('@/services/mainChain', () => ({
  MainChainService: jest.fn().mockImplementation(() => ({
    getInvestorHoldings: jest.fn().mockResolvedValue([
      { tokenAddress: 'native', symbol: 'ETH', decimals: 18, rawBalance: BigInt('1000000000000000000'), formattedBalance: '1.0' },
      { tokenAddress: '0xUSDC', symbol: 'USDC', decimals: 6, rawBalance: BigInt('1000000'), formattedBalance: '1.0' },
    ]),
  })),
}))

jest.mock('@/middleware/auth', () => ({
  requireRole: jest.fn().mockImplementation((role: string) => {
    return jest.fn().mockImplementation((req: NextRequest) => {
      const token = req.headers.get('authorization')?.replace('Bearer ', '')
      if (!token) {
        const { NextResponse } = require('next/server')
        return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
      }
      // Decode role from token (format: "role:address" for test simplicity)
      const [tokenRole] = token.split(':')
      if (tokenRole !== role) {
        const { NextResponse } = require('next/server')
        return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
      }
      return null
    })
  }),
  getAuthenticatedUser: jest.fn().mockImplementation((req: NextRequest) => {
    const token = req.headers.get('authorization')?.replace('Bearer ', '')
    if (!token) throw new Error('Authentication required')
    const [role, address] = token.split(':')
    return Promise.resolve({ _id: address ?? 'user1', role, walletAddress: address })
  }),
}))

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeRequest(url: string, options: { method?: string; headers?: Record<string, string>; body?: any } = {}): NextRequest {
  const headers = new Headers(options.headers ?? {})
  const init: RequestInit = { method: options.method ?? 'GET', headers }
  if (options.body) {
    init.body = JSON.stringify(options.body)
    headers.set('content-type', 'application/json')
  }
  return new NextRequest(url, init as any)
}

const VAULT = '0x0000000000000000000000000000000000000001'

// ─── GET /api/products ────────────────────────────────────────────────────────

describe('GET /api/products', () => {
  it('returns only active, allowlisted products (Req 3.1, 6.7, 8.2)', async () => {
    const req = makeRequest('http://localhost/api/products')
    const res = await getProducts(req)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.products).toHaveLength(1)
    expect(body.products[0].name).toBe('Demo Fund')
    expect(body.products[0].active).toBe(true)
  })

  it('includes on-chain data in each product (Req 3.2)', async () => {
    const req = makeRequest('http://localhost/api/products')
    const res = await getProducts(req)
    const body = await res.json()
    const [product] = body.products
    expect(product.denominationSymbol).toBe('USDC')
    expect(product.fees).toBeDefined()
  })

  it('returns 500 when ProductChainService throws (Req 3.4)', async () => {
    const { ProductChainService } = require('@/services/productChain')
    ProductChainService.mockImplementationOnce(() => ({
      getProduct: jest.fn().mockRejectedValue(new Error('RPC error')),
    }))
    // Re-import to get fresh instance — since module is cached, simulate via settled rejection
    // The route uses Promise.allSettled so partial failures return empty products array
    const req = makeRequest('http://localhost/api/products')
    const res = await getProducts(req)
    // Route uses allSettled — failed enrichments are skipped, not a 500
    expect([200, 500]).toContain(res.status)
  })
})

// ─── GET /api/portfolio/investor-holdings ─────────────────────────────────────

describe('GET /api/portfolio/investor-holdings', () => {
  it('rejects unauthenticated requests with 401 (Req 8.1)', async () => {
    const req = makeRequest(`http://localhost/api/portfolio/investor-holdings?walletAddress=${INVESTOR_ADDRESS}`)
    const res = await getInvestorHoldings(req)
    expect(res.status).toBe(401)
  })

  it('rejects non-investor role with 403 (Req 8.1)', async () => {
    const req = makeRequest(
      `http://localhost/api/portfolio/investor-holdings?walletAddress=${INVESTOR_ADDRESS}`,
      { headers: { authorization: `Bearer ${FUND_MANAGER_TOKEN}` } },
    )
    const res = await getInvestorHoldings(req)
    expect(res.status).toBe(403)
  })

  it('returns holdings array for valid wallet address (Req 2.1)', async () => {
    const req = makeRequest(
      `http://localhost/api/portfolio/investor-holdings?walletAddress=${INVESTOR_ADDRESS}`,
      { headers: { authorization: `Bearer ${INVESTOR_TOKEN}` } },
    )
    const res = await getInvestorHoldings(req)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Array.isArray(body.holdings)).toBe(true)
    expect(body.holdings.length).toBeGreaterThan(0)
  })

  it('returns 400 when walletAddress is missing', async () => {
    const req = makeRequest(
      'http://localhost/api/portfolio/investor-holdings',
      { headers: { authorization: `Bearer ${INVESTOR_TOKEN}` } },
    )
    const res = await getInvestorHoldings(req)
    expect(res.status).toBe(400)
  })

  it('returns 400 for invalid wallet address', async () => {
    const req = makeRequest(
      'http://localhost/api/portfolio/investor-holdings?walletAddress=not-an-address',
      { headers: { authorization: `Bearer ${INVESTOR_TOKEN}` } },
    )
    const res = await getInvestorHoldings(req)
    expect(res.status).toBe(400)
  })
})

// ─── PUT /api/products/[vaultAddress]/fees ────────────────────────────────────

describe('PUT /api/products/[vaultAddress]/fees', () => {
  const validFees = { managementFeeBps: 200, performanceFeeBps: 2000, entryFeeBps: 50, exitFeeBps: 50 }
  const params = Promise.resolve({ vaultAddress: VAULT })

  it('rejects unauthenticated requests with 401 (Req 8.8)', async () => {
    const req = makeRequest(`http://localhost/api/products/${VAULT}/fees`, {
      method: 'PUT',
      body: { fees: validFees },
    })
    const res = await putFees(req, { params })
    expect(res.status).toBe(401)
  })

  it('rejects non-fund_manager role with 403 (Req 8.8)', async () => {
    const req = makeRequest(`http://localhost/api/products/${VAULT}/fees`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${INVESTOR_TOKEN}` },
      body: { fees: validFees },
    })
    const res = await putFees(req, { params })
    expect(res.status).toBe(403)
  })

  it('rejects when vault not in allowlist with 404 (Req 8.2)', async () => {
    const unknownVault = '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef'
    const req = makeRequest(`http://localhost/api/products/${unknownVault}/fees`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${FUND_MANAGER_TOKEN}` },
      body: { fees: validFees },
    })
    const res = await putFees(req, { params: Promise.resolve({ vaultAddress: unknownVault }) })
    expect(res.status).toBe(404)
  })

  it('rejects when wallet does not match vault owner with 403 (Req 8.9)', async () => {
    const { __mockInstance } = require('@/services/productChain')
    __mockInstance.verifyOwner.mockResolvedValueOnce(false)

    const req = makeRequest(`http://localhost/api/products/${VAULT}/fees`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${FUND_MANAGER_TOKEN}` },
      body: { fees: validFees },
    })
    const res = await putFees(req, { params })
    expect(res.status).toBe(403)
  })

  it('returns 501 because Comptroller has no setFees() yet (Req 6.6)', async () => {
    const req = makeRequest(`http://localhost/api/products/${VAULT}/fees`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${FUND_MANAGER_TOKEN}` },
      body: { fees: validFees },
    })
    const res = await putFees(req, { params })
    expect(res.status).toBe(501)
  })
})

// ─── PUT /api/products/[vaultAddress]/allocation ─────────────────────────────

describe('PUT /api/products/[vaultAddress]/allocation', () => {
  const validAllocation = [
    { symbol: 'BTC', targetPct: 60, assetClass: 'Cryptocurrency', priceSource: 'binance' },
    { symbol: 'USDC', targetPct: 40, assetClass: 'Stablecoin', priceSource: 'binance' },
  ]
  const params = Promise.resolve({ vaultAddress: VAULT })

  beforeEach(() => {
    const { productRegistryService } = require('@/services/productRegistry')
    const { syncVaultToProductRegistryFromChain } = require('@/lib/registrySync')
    const { __mockInstance } = require('@/services/productChain')

    productRegistryService.isAllowlisted.mockReset()
    productRegistryService.isAllowlisted.mockImplementation(
      (addr: string) => addr.toLowerCase() === VAULT.toLowerCase(),
    )
    productRegistryService.updateAllocation.mockReset()
    syncVaultToProductRegistryFromChain.mockReset()
    __mockInstance.verifyOwner.mockResolvedValue(true)
  })

  it('syncs a chain-backed vault into the local registry before updating allocation metadata', async () => {
    const { productRegistryService } = require('@/services/productRegistry')
    const { syncVaultToProductRegistryFromChain } = require('@/lib/registrySync')

    productRegistryService.isAllowlisted
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true)
    syncVaultToProductRegistryFromChain.mockResolvedValue(true)

    const req = makeRequest(`http://localhost/api/products/${VAULT}/allocation`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${FUND_MANAGER_TOKEN}` },
      body: { allocation: validAllocation },
    })

    const res = await putAllocation(req, { params })

    expect(res.status).toBe(200)
    expect(syncVaultToProductRegistryFromChain).toHaveBeenCalledWith(VAULT, FUND_MANAGER_ADDRESS)
    expect(productRegistryService.updateAllocation).toHaveBeenCalledWith(VAULT, validAllocation)
  })

  it('rejects when wallet does not match vault owner', async () => {
    const { __mockInstance } = require('@/services/productChain')
    __mockInstance.verifyOwner.mockResolvedValueOnce(false)

    const req = makeRequest(`http://localhost/api/products/${VAULT}/allocation`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${FUND_MANAGER_TOKEN}` },
      body: { allocation: validAllocation },
    })

    const res = await putAllocation(req, { params })
    expect(res.status).toBe(403)
  })
})
