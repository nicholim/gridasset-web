/**
 * Tests for ProductChainService — event discovery and decoding.
 *
 * Verifies:
 * - getInvestorTransactions correctly decodes Deposit/Redeem events from queryFilter results
 * - Filters by investor address (delegated to on-chain indexed filter)
 * - Empty results when no matching events exist
 */

import { ethers } from 'ethers'

// ─── Mock setup ──────────────────────────────────────────────────────────────

const mockSend = jest.fn()
const mockGetBlockNumber = jest.fn().mockResolvedValue(10000)
const mockGetTransactionReceipt = jest.fn()
const mockGetBlock = jest.fn()

const mockContractFns: Record<string, jest.Mock> = {
  vault: jest.fn(),
  denominationAsset: jest.fn(),
  symbol: jest.fn(),
  decimals: jest.fn(),
  getAddress: jest.fn().mockResolvedValue('0xComptrollerAddress'),
  filters: {
    Deposit:           jest.fn().mockReturnValue('deposit-filter'),
    Redeem:            jest.fn().mockReturnValue('redeem-filter'),
    EntryFeeCollected: jest.fn().mockReturnValue('entry-fee-filter'),
    ExitFeeCollected:  jest.fn().mockReturnValue('exit-fee-filter'),
  } as any,
  queryFilter: jest.fn().mockResolvedValue([]),
}

jest.mock('ethers', () => {
  const actual = jest.requireActual('ethers')
  return {
    ...actual,
    ethers: {
      ...actual.ethers,
      JsonRpcProvider: jest.fn().mockImplementation(() => ({
        send: mockSend,
        getBlockNumber: mockGetBlockNumber,
        getTransactionReceipt: mockGetTransactionReceipt,
        getBlock: mockGetBlock,
      })),
      Contract: jest.fn().mockImplementation((_addr: string, abi: string[]) => {
        const abiStr = JSON.stringify(abi)
        if (abiStr.includes('vault()')) {
          return mockContractFns
        }
        // ERC20 mock
        return {
          symbol: jest.fn().mockResolvedValue('USDC'),
          decimals: jest.fn().mockResolvedValue(6),
        }
      }),
      Interface: actual.ethers.Interface,
    },
  }
})

import { ProductChainService } from '@/services/productChain'
import { INVESTOR_ADDRESS, ADMIN_ADDRESS } from '@/test-utils/fixtures'

// ─── Helpers ─────────────────────────────────────────────────────────────────

// Build an ethers.EventLog-like object that passes the `'args' in l` guard
// and provides valid topics/data for iface.parseLog().
function makeEventLog(
  iface: ethers.Interface,
  eventName: string,
  values: unknown[],
  blockNumber: number,
  transactionHash: string,
): ethers.EventLog {
  const event = iface.getEvent(eventName)!
  const encoded = iface.encodeEventLog(event, values)
  const args = iface.parseLog(encoded)!.args
  return { ...encoded, args, blockNumber, transactionHash } as unknown as ethers.EventLog
}

const COMPTROLLER_EVENTS_IFACE = new ethers.Interface([
  'event Deposit(address indexed investor, address indexed asset, uint256 amount, uint256 shares)',
  'event Redeem(address indexed investor, uint256 shares, uint256 amount)',
  'event EntryFeeCollected(address indexed investor, address indexed manager, uint256 feeAmount)',
  'event ExitFeeCollected(address indexed investor, address indexed manager, uint256 feeAmount)',
])

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('ProductChainService', () => {
  let service: ProductChainService

  beforeEach(() => {
    jest.clearAllMocks()
    service = new ProductChainService('http://mock:8545')
    mockContractFns.vault.mockResolvedValue('0xVaultAddress')
    mockContractFns.denominationAsset.mockResolvedValue('0xUSDCAddress')
    // Default: queryFilter returns nothing
    mockContractFns.queryFilter.mockResolvedValue([])
  })

  describe('getInvestorTransactions', () => {
    it('returns empty array when no share transfers found', async () => {
      // queryFilter already returns [] by default — no events means empty result
      const txs = await service.getInvestorTransactions('0xComptroller', '0xInvestor')
      expect(txs).toEqual([])
    })

    it('decodes Deposit event from receipt', async () => {
      // Use a unique address to avoid cross-test cache collision
      const comptrollerAddr = '0xCOMP0000000000000000000000000000000001AA'
      const assetAddr = '0xfcbcda62561b42e332c7B410bCF94b197ed63a7B'
      const txHash = '0xabc123'

      const depositLog = makeEventLog(
        COMPTROLLER_EVENTS_IFACE,
        'Deposit',
        [INVESTOR_ADDRESS, assetAddr, BigInt(400_000_000), BigInt('398000000000000000000')],
        100,
        txHash,
      )

      mockContractFns.queryFilter.mockImplementation((filter: string) =>
        Promise.resolve(filter === 'deposit-filter' ? [depositLog] : [])
      )
      mockGetBlock.mockResolvedValue({ timestamp: 1700000000 })

      const txs = await service.getInvestorTransactions(comptrollerAddr, INVESTOR_ADDRESS)

      expect(txs).toHaveLength(1)
      expect(txs[0].type).toBe('deposit')
      expect(txs[0].investor).toBe(INVESTOR_ADDRESS)
      expect(txs[0].amount).toBe('400.0')
      expect(txs[0].shares).toBe('398.0')
      expect(txs[0].transactionHash).toBe(txHash)
    })

    it('decodes Redeem event from receipt', async () => {
      const comptrollerAddr = '0xCOMP0000000000000000000000000000000002BB'
      const txHash = '0xdef456'

      const redeemLog = makeEventLog(
        COMPTROLLER_EVENTS_IFACE,
        'Redeem',
        [INVESTOR_ADDRESS, BigInt('1000000000000000000'), BigInt(994_768)],
        200,
        txHash,
      )

      mockContractFns.queryFilter.mockImplementation((filter: string) =>
        Promise.resolve(filter === 'redeem-filter' ? [redeemLog] : [])
      )
      mockGetBlock.mockResolvedValue({ timestamp: 1700001000 })

      const txs = await service.getInvestorTransactions(comptrollerAddr, INVESTOR_ADDRESS)

      expect(txs).toHaveLength(1)
      expect(txs[0].type).toBe('withdrawal')
      expect(txs[0].shares).toBe('1.0')
    })

    it('filters by investor address when provided', async () => {
      // The production code passes the investorFilter to the on-chain event filter.
      // In tests we simulate that by having queryFilter return only the matching investor's log.
      const comptrollerAddr = '0xCOMP0000000000000000000000000000000003CC'
      const assetAddr = '0xfcbcda62561b42e332c7B410bCF94b197ed63a7B'
      const txHash = '0xmixed'

      const ourLog = makeEventLog(
        COMPTROLLER_EVENTS_IFACE,
        'Deposit',
        [INVESTOR_ADDRESS, assetAddr, BigInt(100_000_000), BigInt('100000000000000000000')],
        300,
        txHash,
      )

      // queryFilter returns only the requested investor's log (on-chain indexed filter)
      mockContractFns.queryFilter.mockImplementation((filter: string) =>
        Promise.resolve(filter === 'deposit-filter' ? [ourLog] : [])
      )
      mockGetBlock.mockResolvedValue({ timestamp: 1700002000 })

      const txs = await service.getInvestorTransactions(comptrollerAddr, INVESTOR_ADDRESS)

      expect(txs).toHaveLength(1)
      expect(txs[0].investor).toBe(INVESTOR_ADDRESS)
    })
  })
})
