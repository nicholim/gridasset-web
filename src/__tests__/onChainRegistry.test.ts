/**
 * Tests for the on-chain registry helper.
 *
 * These tests mock ethers to verify that:
 * - getActiveFunds / getAllFunds / getFundByVault call the right contract methods
 * - Results are correctly mapped to OnChainFundInfo
 * - Missing registry address throws
 * - getFundByVault returns null on revert
 */

import { ethers } from 'ethers'

// Mock env before importing the module
const MOCK_REGISTRY = '0x1234567890abcdef1234567890abcdef12345678'
const MOCK_RPC = 'http://mock-rpc:8545'

beforeAll(() => {
  process.env.NEXT_PUBLIC_REGISTRY_ADDRESS = MOCK_REGISTRY
  process.env.PRODUCT_CHAIN_RPC_URL = MOCK_RPC
})

afterAll(() => {
  delete process.env.NEXT_PUBLIC_REGISTRY_ADDRESS
  delete process.env.PRODUCT_CHAIN_RPC_URL
})

// Mock ethers
jest.mock('ethers', () => {
  const actual = jest.requireActual('ethers')
  const mockContract = {
    getActiveFunds: jest.fn(),
    getFundInfo: jest.fn(),
    getFundCount: jest.fn(),
    fundList: jest.fn(),
    getFundsByManager: jest.fn(),
  }
  return {
    ...actual,
    ethers: {
      ...actual.ethers,
      JsonRpcProvider: jest.fn().mockImplementation(() => ({})),
      Contract: jest.fn().mockImplementation(() => mockContract),
    },
    __mockContract: mockContract,
  }
})

const { __mockContract: mockContract } = jest.requireMock('ethers')

// Import after mocking
import {
  getActiveFunds,
  getAllFunds,
  getFundByVault,
  getFundsByManager,
} from '@/lib/onChainRegistry'

const SAMPLE_FUND_INFO = {
  manager: '0xManagerAddress',
  comptroller: '0xComptrollerAddress',
  denominationAsset: '0xUSDCAddress',
  fundName: 'Test Fund',
  shareSymbol: 'TF',
  inceptionTimestamp: BigInt(1700000000),
  isActive: true,
  trackedAssetSymbols: ['BTC', 'ETH'],
  allocationsBps: [BigInt(6000), BigInt(4000)],
}

beforeEach(() => {
  jest.clearAllMocks()
})

describe('getActiveFunds', () => {
  it('returns mapped fund info for each active vault', async () => {
    const vaultAddr = '0xVaultAddress'
    mockContract.getActiveFunds.mockResolvedValue([vaultAddr])
    mockContract.getFundInfo.mockResolvedValue(SAMPLE_FUND_INFO)

    const funds = await getActiveFunds()

    expect(funds).toHaveLength(1)
    expect(funds[0]).toEqual({
      vaultAddress: vaultAddr,
      comptrollerAddress: '0xComptrollerAddress',
      fundManagerAddress: '0xManagerAddress',
      denominationAsset: '0xUSDCAddress',
      name: 'Test Fund',
      shareSymbol: 'TF',
      inceptionTimestamp: 1700000000,
      isActive: true,
      trackedAssetSymbols: ['BTC', 'ETH'],
      allocationsBps: [6000, 4000],
    })
  })

  it('skips funds that fail to fetch info', async () => {
    mockContract.getActiveFunds.mockResolvedValue(['0xGood', '0xBad'])
    mockContract.getFundInfo
      .mockResolvedValueOnce(SAMPLE_FUND_INFO)
      .mockRejectedValueOnce(new Error('FundNotFound'))

    const funds = await getActiveFunds()
    expect(funds).toHaveLength(1)
  })

  it('throws when registry address is not configured', async () => {
    const original = process.env.NEXT_PUBLIC_REGISTRY_ADDRESS
    try {
      process.env.NEXT_PUBLIC_REGISTRY_ADDRESS = ''
      await expect(getActiveFunds()).rejects.toThrow('not configured')
    } finally {
      process.env.NEXT_PUBLIC_REGISTRY_ADDRESS = original
    }
  })
})

describe('getFundByVault', () => {
  it('returns fund info for a valid vault', async () => {
    mockContract.getFundInfo.mockResolvedValue(SAMPLE_FUND_INFO)

    const fund = await getFundByVault('0xVault')
    expect(fund).not.toBeNull()
    expect(fund!.name).toBe('Test Fund')
  })

  it('returns null when fund not found', async () => {
    mockContract.getFundInfo.mockRejectedValue(new Error('FundNotFound'))

    const fund = await getFundByVault('0xBadVault')
    expect(fund).toBeNull()
  })

  it('returns null when registry address is empty', async () => {
    const original = process.env.NEXT_PUBLIC_REGISTRY_ADDRESS
    process.env.NEXT_PUBLIC_REGISTRY_ADDRESS = ''

    const fund = await getFundByVault('0xVault')
    expect(fund).toBeNull()

    process.env.NEXT_PUBLIC_REGISTRY_ADDRESS = original
  })
})

describe('getAllFunds', () => {
  it('iterates fundList by count', async () => {
    mockContract.getFundCount.mockResolvedValue(BigInt(2))
    mockContract.fundList
      .mockResolvedValueOnce('0xVault1')
      .mockResolvedValueOnce('0xVault2')
    mockContract.getFundInfo.mockResolvedValue(SAMPLE_FUND_INFO)

    const funds = await getAllFunds()
    expect(funds).toHaveLength(2)
    expect(mockContract.fundList).toHaveBeenCalledTimes(2)
  })
})

describe('getFundsByManager', () => {
  it('returns funds for a specific manager', async () => {
    mockContract.getFundsByManager.mockResolvedValue(['0xVault1'])
    mockContract.getFundInfo.mockResolvedValue(SAMPLE_FUND_INFO)

    const funds = await getFundsByManager('0xManager')
    expect(funds).toHaveLength(1)
  })
})
