/**
 * Tests for MainChainService
 * Requirements: 2.1, 2.2, 2.3, 2.8, 7.1, 7.3
 */

import { MainChainService, TokenConfig } from '../mainChain'
import { ethers } from 'ethers'
import { INVESTOR_ADDRESS } from '@/test-utils/fixtures'

// ─── Mocks ────────────────────────────────────────────────────────────────────

jest.mock('ethers', () => {
  const actual = jest.requireActual('ethers')

  const mockContract = jest.fn().mockImplementation((_addr: string, _abi: any, _provider: any) => ({
    balanceOf: jest.fn().mockResolvedValue(BigInt('1000000')),   // 1 USDC (6 dec)
    decimals: jest.fn().mockResolvedValue(6),
    symbol: jest.fn().mockResolvedValue('USDC'),
  }))

  const mockProvider = {
    getBalance: jest.fn().mockResolvedValue(BigInt('1000000000000000000')), // 1 ETH
  }

  return {
    ...actual,
    ethers: {
      ...actual.ethers,
      Contract: mockContract,
      JsonRpcProvider: jest.fn().mockImplementation(() => mockProvider),
      formatUnits: actual.ethers.formatUnits,
    },
    // also export top-level for `import { ethers } from 'ethers'`
    Contract: mockContract,
    JsonRpcProvider: jest.fn().mockImplementation(() => mockProvider),
    formatUnits: actual.ethers.formatUnits,
  }
})

// ─── Helpers ─────────────────────────────────────────────────────────────────

const NETWORK_CONFIG = {
  name: 'localhost',
  rpcUrl: 'http://127.0.0.1:8545',
  chainId: 31337,
  blockExplorer: '',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
}

const WALLET = INVESTOR_ADDRESS

const KNOWN_TOKENS: TokenConfig[] = [
  { address: '0xTokenA', symbol: 'USDC' },
  { address: '0xTokenB', symbol: 'WETH' },
]

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('MainChainService', () => {
  let service: MainChainService

  beforeEach(() => {
    jest.clearAllMocks()
    service = new MainChainService(NETWORK_CONFIG)
  })

  describe('getNativeBalance()', () => {
    it('returns a native holding with correct shape', async () => {
      const holding = await service.getNativeBalance(WALLET)
      expect(holding.tokenAddress).toBe('native')
      expect(holding.symbol).toBe('ETH')
      expect(holding.decimals).toBe(18)
      expect(typeof holding.rawBalance).toBe('bigint')
      expect(typeof holding.formattedBalance).toBe('string')
    })

    it('formats 1 ETH (18 decimals) as "1.0"', async () => {
      const holding = await service.getNativeBalance(WALLET)
      expect(holding.formattedBalance).toBe('1.0')
    })
  })

  describe('getTokenBalance()', () => {
    it('returns a token holding with correct shape', async () => {
      const holding = await service.getTokenBalance(WALLET, '0xTokenA')
      expect(holding.tokenAddress).toBe('0xTokenA')
      expect(holding.symbol).toBe('USDC')
      expect(holding.decimals).toBe(6)
      expect(typeof holding.rawBalance).toBe('bigint')
      expect(typeof holding.formattedBalance).toBe('string')
    })

    it('formats 1_000_000 raw units at 6 decimals as "1.0"', async () => {
      const holding = await service.getTokenBalance(WALLET, '0xTokenA')
      expect(holding.formattedBalance).toBe('1.0')
    })
  })

  describe('getInvestorHoldings()', () => {
    it('returns exactly knownTokens.length + 1 entries (Req 2.2, 2.3)', async () => {
      const holdings = await service.getInvestorHoldings(WALLET, KNOWN_TOKENS)
      expect(holdings).toHaveLength(KNOWN_TOKENS.length + 1)
    })

    it('first entry is the native holding', async () => {
      const holdings = await service.getInvestorHoldings(WALLET, KNOWN_TOKENS)
      expect(holdings[0].tokenAddress).toBe('native')
    })

    it('has no duplicate tokenAddress entries', async () => {
      const holdings = await service.getInvestorHoldings(WALLET, KNOWN_TOKENS)
      const addresses = holdings.map((h) => h.tokenAddress)
      const unique = new Set(addresses)
      expect(unique.size).toBe(addresses.length)
    })

    it('returns empty-balance fallback when a token call fails', async () => {
      // Make the second token call throw
      const { Contract } = require('ethers')
      const failingContract = {
        balanceOf: jest.fn().mockRejectedValue(new Error('RPC error')),
        decimals: jest.fn().mockRejectedValue(new Error('RPC error')),
        symbol: jest.fn().mockRejectedValue(new Error('RPC error')),
      }
      Contract.mockImplementationOnce(() => ({
        balanceOf: jest.fn().mockResolvedValue(BigInt('1000000')),
        decimals: jest.fn().mockResolvedValue(6),
        symbol: jest.fn().mockResolvedValue('USDC'),
      }))
      Contract.mockImplementationOnce(() => failingContract)

      const tokens: TokenConfig[] = [
        { address: '0xGood', symbol: 'USDC' },
        { address: '0xBad', symbol: 'FAIL' },
      ]
      const holdings = await service.getInvestorHoldings(WALLET, tokens)
      // Should still return 3 entries (native + 2 tokens)
      expect(holdings).toHaveLength(3)
      const failHolding = holdings.find((h) => h.tokenAddress === '0xBad')
      expect(failHolding).toBeDefined()
      expect(failHolding!.rawBalance).toBe(BigInt(0))
    })

    it('works with an empty token list (only native)', async () => {
      const holdings = await service.getInvestorHoldings(WALLET, [])
      expect(holdings).toHaveLength(1)
      expect(holdings[0].tokenAddress).toBe('native')
    })
  })
})
