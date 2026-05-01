import {
  buildTokenRegistry,
  computeRebalanceTrades,
  fetchSpotPrices,
} from '@/lib/rebalance'
import { TOKENS_LIST_STORAGE_KEY } from '@/lib/sharedStorage'

describe('rebalance tokenized asset support', () => {
  const originalEnv = { ...process.env }
  const originalWindow = globalThis.window

  beforeEach(() => {
    jest.restoreAllMocks()
    process.env = { ...originalEnv }
    delete (globalThis as { window?: Window }).window
  })

  afterAll(() => {
    process.env = originalEnv
    if (originalWindow) {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
      })
    }
  })

  it('includes fixed tokenized assets in the token registry', () => {
    process.env.NEXT_PUBLIC_MOCK_AAPL_ADDRESS = '0x00000000000000000000000000000000000000a1'
    process.env.NEXT_PUBLIC_MOCK_TSLA_ADDRESS = '0x00000000000000000000000000000000000000a2'
    process.env.NEXT_PUBLIC_MOCK_NVDA_ADDRESS = '0x00000000000000000000000000000000000000a3'
    process.env.NEXT_PUBLIC_MOCK_VOO_ADDRESS = '0x00000000000000000000000000000000000000a4'
    process.env.NEXT_PUBLIC_MOCK_QQQ_ADDRESS = '0x00000000000000000000000000000000000000a5'

    const registry = buildTokenRegistry()

    expect(registry.AAPL).toEqual({
      address: '0x00000000000000000000000000000000000000a1',
      decimals: 18,
    })
    expect(registry.TSLA.address).toBe('0x00000000000000000000000000000000000000a2')
    expect(registry.NVDA.address).toBe('0x00000000000000000000000000000000000000a3')
    expect(registry.VOO.address).toBe('0x00000000000000000000000000000000000000a4')
    expect(registry.QQQ.address).toBe('0x00000000000000000000000000000000000000a5')
  })

  it('plans rebalance trades for supported tokenized assets', () => {
    process.env.NEXT_PUBLIC_MOCK_USDC_ADDRESS = '0x00000000000000000000000000000000000000b1'
    process.env.NEXT_PUBLIC_MOCK_AAPL_ADDRESS = '0x00000000000000000000000000000000000000a1'

    const registry = buildTokenRegistry()
    const trades = computeRebalanceTrades(
      [
        {
          symbol: 'USDC',
          quantity: 1000,
          currentPrice: 1,
          currentValue: 1000,
        },
      ],
      [
        { symbol: 'AAPL', targetPct: 50, assetClass: 'Tokenized Asset', priceSource: 'dzengi' },
        { symbol: 'USDC', targetPct: 50, assetClass: 'Stablecoin', priceSource: 'binance' },
      ],
      1000,
      'USDC',
      registry,
      { AAPL: 200, USDC: 1 },
    )

    expect(trades).toHaveLength(1)
    expect(trades[0]).toMatchObject({
      symbol: 'AAPL',
      side: 'buy',
      tokenIn: '0x00000000000000000000000000000000000000b1',
      tokenOut: '0x00000000000000000000000000000000000000a1',
      estimatedValueUsd: 500,
    })
  })

  it('prefers persisted token addresses from localStorage after deployment', () => {
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: jest.fn((key: string) => {
            if (key === TOKENS_LIST_STORAGE_KEY) {
              return JSON.stringify([
                { address: '0x0000000000000000000000000000000000000aa1', symbol: 'AAPL', decimals: 18 },
              ])
            }
            return null
          }),
        },
      },
      configurable: true,
    })

    delete process.env.NEXT_PUBLIC_MOCK_AAPL_ADDRESS

    const registry = buildTokenRegistry()

    expect(registry.AAPL).toEqual({
      address: '0x0000000000000000000000000000000000000aa1',
      decimals: 18,
    })
  })

  it('fetches tokenized asset prices from Dzengi', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      { ok: true, json: async () => ({ bidPrice: '178.50' }) } as unknown as Response,
    )

    const prices = await fetchSpotPrices(['AAPL'])

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api-adapter.dzengi.com/api/v2/ticker/24hr?symbol=AAPL.',
    )
    expect(prices.AAPL).toBe(178.5)
  })
})