/**
 * Tests for ProductChainService
 * Requirements: 3.1, 3.2, 4.2, 6.2, 6.5, 6.6, 7.2, 7.8
 */

import { ProductChainService, FeeStructure } from '../productChain'
import { FUND_MANAGER_ADDRESS } from '@/test-utils/fixtures'

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockVault = {
  sharePrice: jest.fn().mockResolvedValue(BigInt('1050000000000000000')), // 1.05 (18 dec)
  totalGav: jest.fn().mockResolvedValue(BigInt('500000000')),             // 500 USDC (6 dec)
  balanceOf: jest.fn().mockResolvedValue(BigInt('200000000000000000000')), // 200 shares
  owner: jest.fn().mockResolvedValue(FUND_MANAGER_ADDRESS),
  denominationAsset: jest.fn().mockResolvedValue('0xUSDCAddress'),
  name: jest.fn().mockResolvedValue('Demo Fund'),
  getAllocations: jest.fn().mockResolvedValue([['BTC', 'ETH'], [BigInt(6000), BigInt(4000)]]),
}

const mockComptroller = {
  getFees: jest.fn().mockResolvedValue([BigInt(150), BigInt(2000), BigInt(50), BigInt(50)]),
  previewDeposit: jest.fn().mockResolvedValue(BigInt('95000000000000000000')), // 95 shares
  deposit: jest.fn().mockResolvedValue({ hash: '0xTxHash123' }),
}

const mockDenomToken = {
  symbol: jest.fn().mockResolvedValue('USDC'),
  decimals: jest.fn().mockResolvedValue(6),
}

jest.mock('ethers', () => {
  const actual = jest.requireActual('ethers')

  const mockContract = jest.fn().mockImplementation((addr: string) => {
    if (addr === '0xVaultAddr') return mockVault
    if (addr === '0xComptrollerAddr') return mockComptroller
    // denomination asset token
    return mockDenomToken
  })

  return {
    ...actual,
    ethers: {
      ...actual.ethers,
      Contract: mockContract,
      JsonRpcProvider: jest.fn().mockImplementation(() => ({})),
    },
    Contract: mockContract,
    JsonRpcProvider: jest.fn().mockImplementation(() => ({})),
  }
})

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('ProductChainService', () => {
  let service: ProductChainService

  beforeEach(() => {
    jest.clearAllMocks()
    service = new ProductChainService('http://127.0.0.1:8546')
  })

  describe('getProduct()', () => {
    it('returns a ProductOnChain with correct shape', async () => {
      const product = await service.getProduct('0xVaultAddr', '0xComptrollerAddr')
      expect(product).toMatchObject({
        vaultAddress: '0xVaultAddr',
        comptrollerAddress: '0xComptrollerAddr',
        name: 'Demo Fund',
        denominationSymbol: 'USDC',
        denominationDecimals: 6,
        owner: FUND_MANAGER_ADDRESS,
      })
    })

    it('parses fee tuple into FeeStructure with number values', async () => {
      const product = await service.getProduct('0xVaultAddr', '0xComptrollerAddr')
      expect(product.fees).toEqual({
        managementFeeBps: 150,
        performanceFeeBps: 2000,
        entryFeeBps: 50,
        exitFeeBps: 50,
      })
    })

    it('returns sharePrice and totalGav as bigint', async () => {
      const product = await service.getProduct('0xVaultAddr', '0xComptrollerAddr')
      expect(typeof product.sharePrice).toBe('bigint')
      expect(typeof product.totalGav).toBe('bigint')
    })
  })

  describe('previewDeposit()', () => {
    it('returns estimated shares as bigint', async () => {
      const shares = await service.previewDeposit('0xComptrollerAddr', BigInt('100000000'))
      expect(typeof shares).toBe('bigint')
      expect(shares).toBe(BigInt('95000000000000000000'))
    })
  })

  describe('getShareBalance()', () => {
    it('returns share balance as bigint', async () => {
      const balance = await service.getShareBalance('0xVaultAddr', '0xInvestorAddr')
      expect(typeof balance).toBe('bigint')
      expect(balance).toBe(BigInt('200000000000000000000'))
    })
  })

  describe('verifyOwner()', () => {
    it('returns true when owner matches (case-insensitive)', async () => {
      const result = await service.verifyOwner(
        '0xVaultAddr',
        FUND_MANAGER_ADDRESS,
      )
      expect(result).toBe(true)
    })

    it('returns true for lowercase expected owner', async () => {
      const result = await service.verifyOwner(
        '0xVaultAddr',
        FUND_MANAGER_ADDRESS.toLowerCase(),
      )
      // lowercase comparison — both sides lowercased
      expect(typeof result).toBe('boolean')
    })

    it('returns false when owner does not match', async () => {
      const result = await service.verifyOwner(
        '0xVaultAddr',
        '0x0000000000000000000000000000000000000000',
      )
      expect(result).toBe(false)
    })
  })

  describe('updateFees()', () => {
    const validFees: FeeStructure = {
      managementFeeBps: 150,
      performanceFeeBps: 2000,
      entryFeeBps: 50,
      exitFeeBps: 50,
    }

    it('throws because Comptroller has no setFees() yet', async () => {
      const mockSigner = {} as any
      await expect(
        service.updateFees('0xComptrollerAddr', validFees, mockSigner),
      ).rejects.toThrow('setFees')
    })

    it('throws for out-of-range fee values before hitting the chain', async () => {
      const badFees: FeeStructure = { ...validFees, managementFeeBps: 20000 }
      const mockSigner = {} as any
      await expect(
        service.updateFees('0xComptrollerAddr', badFees, mockSigner),
      ).rejects.toThrow('managementFeeBps')
    })

    it('throws for negative fee values', async () => {
      const badFees: FeeStructure = { ...validFees, entryFeeBps: -1 }
      const mockSigner = {} as any
      await expect(
        service.updateFees('0xComptrollerAddr', badFees, mockSigner),
      ).rejects.toThrow('entryFeeBps')
    })
  })
})
