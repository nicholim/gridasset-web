import { PortfolioService } from '@/services/portfolio'
import { TimeRange } from '@/types'

describe('PortfolioService', () => {
  const mockFundId = 'fund_123'

  beforeEach(() => {
    PortfolioService._setPositions(mockFundId, [])
    PortfolioService._setTransactions(mockFundId, [])
    PortfolioService._setFund(mockFundId, { currentNAV: 100, investorCount: 10, totalAUM: 1000000 })
  })

  describe('getCurrentPositions', () => {
    it('should return current positions sorted by allocation percentage', async () => {
      const mockPositions = [
        { _id: 'pos_1', fundId: mockFundId, symbol: 'BTC', quantity: 1.5, costBasis: 45000, currentPrice: 50000, currentValue: 75000, unrealizedPnL: 7500, allocationPercentage: 60, lastUpdated: new Date(), metadata: { assetClass: 'crypto' } },
        { _id: 'pos_2', fundId: mockFundId, symbol: 'ETH', quantity: 10, costBasis: 3000, currentPrice: 3500, currentValue: 35000, unrealizedPnL: 5000, allocationPercentage: 40, lastUpdated: new Date(), metadata: { assetClass: 'crypto' } },
      ]
      PortfolioService._setPositions(mockFundId, mockPositions as any)
      const result = await PortfolioService.getCurrentPositions(mockFundId)
      expect(result).toHaveLength(2)
      expect(result[0].symbol).toBe('BTC')
      expect(result[0].allocationPercentage).toBe(60)
    })

    it('should handle empty positions', async () => {
      const result = await PortfolioService.getCurrentPositions(mockFundId)
      expect(result).toHaveLength(0)
    })
  })

  describe('getTransactionHistory', () => {
    it('should return transactions within time range', async () => {
      const mockTransactions = [
        { _id: 'tx_1', fundId: mockFundId, type: 'buy', symbol: 'BTC', quantity: 1, price: 50000, value: 50000, fees: 100, timestamp: new Date() },
        { _id: 'tx_2', fundId: mockFundId, type: 'sell', symbol: 'ETH', quantity: 5, price: 3500, value: 17500, fees: 50, timestamp: new Date() },
      ]
      PortfolioService._setTransactions(mockFundId, mockTransactions as any)
      const result = await PortfolioService.getTransactionHistory(mockFundId, '1M')
      expect(result).toHaveLength(2)
    })

    it('should handle different time ranges', async () => {
      const ranges: TimeRange[] = ['1D', '1W', '1Y', 'YTD', 'INCEPTION']
      for (const range of ranges) {
        await expect(PortfolioService.getTransactionHistory(mockFundId, range)).resolves.toBeDefined()
      }
    })
  })

  describe('calculateNAV', () => {
    it('should calculate NAV correctly', async () => {
      PortfolioService._setPositions(mockFundId, [
        { currentValue: 600000, allocationPercentage: 60 } as any,
        { currentValue: 400000, allocationPercentage: 40 } as any,
      ])
      const result = await PortfolioService.calculateNAV(mockFundId)
      expect(result.current).toBe(100000)
      expect(result.previous).toBe(100)
      expect(result.change).toBe(99900)
    })

    it('should handle fund not found', async () => {
      await expect(PortfolioService.calculateNAV('nonexistent_fund')).rejects.toThrow('Failed to calculate NAV')
    })

    it('should handle zero investor count', async () => {
      PortfolioService._setFund(mockFundId, { currentNAV: 100, investorCount: 0, totalAUM: 1000000 })
      PortfolioService._setPositions(mockFundId, [{ currentValue: 1000000 } as any])
      const result = await PortfolioService.calculateNAV(mockFundId)
      expect(result.current).toBe(1000000)
    })
  })

  describe('getAssetAllocation', () => {
    it('should calculate asset allocation correctly', async () => {
      PortfolioService._setPositions(mockFundId, [
        { _id: 'pos_1', currentValue: 600000, metadata: { assetClass: 'crypto' } } as any,
        { _id: 'pos_2', currentValue: 300000, metadata: { assetClass: 'crypto' } } as any,
        { _id: 'pos_3', currentValue: 100000, metadata: { assetClass: 'equity' } } as any,
      ])
      const result = await PortfolioService.getAssetAllocation(mockFundId)
      expect(result).toHaveLength(2)
      expect(result[0].assetClass).toBe('crypto')
      expect(result[0].percentage).toBe(90)
      expect(result[0].value).toBe(900000)
      expect(result[0].positions).toHaveLength(2)
      expect(result[1].assetClass).toBe('equity')
      expect(result[1].percentage).toBe(10)
    })

    it('should handle positions without asset class metadata', async () => {
      PortfolioService._setPositions(mockFundId, [
        { _id: 'pos_1', currentValue: 500000, metadata: {} } as any,
        { _id: 'pos_2', currentValue: 500000 } as any,
      ])
      const result = await PortfolioService.getAssetAllocation(mockFundId)
      expect(result).toHaveLength(1)
      expect(result[0].assetClass).toBe('unknown')
      expect(result[0].percentage).toBe(100)
      expect(result[0].positions).toHaveLength(2)
    })

    it('should handle empty positions', async () => {
      const result = await PortfolioService.getAssetAllocation(mockFundId)
      expect(result).toHaveLength(0)
    })
  })

  describe('getInvestorCount', () => {
    it('should return investor count', async () => {
      PortfolioService._setFund(mockFundId, { currentNAV: 100, investorCount: 25, totalAUM: 1000000 })
      const result = await PortfolioService.getInvestorCount(mockFundId)
      expect(result).toBe(25)
    })

    it('should handle fund not found', async () => {
      await expect(PortfolioService.getInvestorCount('nonexistent_fund')).rejects.toThrow('Failed to retrieve investor count')
    })
  })

  describe('getPositionsByAssetClass', () => {
    it('should aggregate positions by asset class', async () => {
      PortfolioService._setPositions(mockFundId, [
        { currentValue: 400000, allocationPercentage: 40, metadata: { assetClass: 'crypto' } } as any,
        { currentValue: 400000, allocationPercentage: 40, metadata: { assetClass: 'crypto' } } as any,
        { currentValue: 200000, allocationPercentage: 20, metadata: { assetClass: 'equity' } } as any,
      ])
      const result = await PortfolioService.getPositionsByAssetClass(mockFundId)
      expect(result).toHaveLength(2)
      expect(result[0].assetClass).toBe('crypto')
      expect(result[0].percentage).toBe(80)
      expect(result[0].value).toBe(800000)
      expect(result[0].count).toBe(2)
      expect(result[1].assetClass).toBe('equity')
      expect(result[1].percentage).toBe(20)
    })

    it('should handle empty positions', async () => {
      const result = await PortfolioService.getPositionsByAssetClass(mockFundId)
      expect(result).toHaveLength(0)
    })
  })

  describe('getPerformanceAggregation', () => {
    it('should calculate performance metrics', async () => {
      PortfolioService._setTransactions(mockFundId, [
        { _id: 'tx_1', value: 100000, timestamp: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000) } as any,
        { _id: 'tx_2', value: 110000, timestamp: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) } as any,
        { _id: 'tx_3', value: 105000, timestamp: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) } as any,
      ])
      const result = await PortfolioService.getPerformanceAggregation(mockFundId, '1M')
      expect(result.totalReturn).toBeCloseTo(0.05, 2)
      expect(result.volatility).toBeGreaterThan(0)
      expect(result.winRate).toBeGreaterThan(0)
      expect(result.bestMonth).toBeGreaterThan(0)
      expect(result.worstMonth).toBeLessThan(0)
    })

    it('should handle no transactions', async () => {
      const result = await PortfolioService.getPerformanceAggregation(mockFundId, '1M')
      expect(result.totalReturn).toBe(0)
      expect(result.annualizedReturn).toBe(0)
      expect(result.volatility).toBe(0)
      expect(result.sharpeRatio).toBe(0)
      expect(result.maxDrawdown).toBe(0)
      expect(result.winRate).toBe(0)
      expect(result.bestMonth).toBe(0)
      expect(result.worstMonth).toBe(0)
    })
  })

  describe('Edge Cases and Error Handling', () => {
    it('should handle invalid time ranges gracefully', async () => {
      await expect(PortfolioService.getTransactionHistory(mockFundId, 'INVALID' as TimeRange)).resolves.toBeDefined()
    })
  })
})
