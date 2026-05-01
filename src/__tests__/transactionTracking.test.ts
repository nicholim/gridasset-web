/**
 * Transaction Tracking Service Tests
 */

import { TransactionTrackingService } from '../services/transactionTracking'

describe('TransactionTrackingService', () => {
  let service: TransactionTrackingService

  beforeEach(() => {
    service = new TransactionTrackingService()
  })

  const fundId = 'fund1'

  describe('getTransactionSummary', () => {
    it('should calculate transaction summary correctly', async () => {
      service._setTransactions(fundId, [
        { fundId, type: 'buy', symbol: 'ETH', value: 10000, fees: 50, gasUsed: 25, timestamp: new Date('2023-01-01') } as any,
        { fundId, type: 'sell', symbol: 'BTC', value: 15000, fees: 75, gasUsed: 30, timestamp: new Date('2023-01-02') } as any,
        { fundId, type: 'buy', symbol: 'ETH', value: 8000, fees: 40, gasUsed: 20, timestamp: new Date('2023-01-03') } as any,
      ])

      const summary = await service.getTransactionSummary(fundId)

      expect(summary.totalTransactions).toBe(3)
      expect(summary.totalVolume).toBe(33000)
      expect(summary.totalFees).toBe(240) // (50+25) + (75+30) + (40+20)
      expect(summary.transactionsByType.buy).toBe(2)
      expect(summary.transactionsByType.sell).toBe(1)
      expect(summary.volumeByType.buy).toBe(18000)
      expect(summary.volumeByType.sell).toBe(15000)
    })

    it('should handle empty transaction list', async () => {
      service._setTransactions(fundId, [])
      const summary = await service.getTransactionSummary(fundId)
      expect(summary.totalTransactions).toBe(0)
      expect(summary.totalVolume).toBe(0)
      expect(summary.totalFees).toBe(0)
      expect(Object.keys(summary.transactionsByType)).toHaveLength(0)
    })

    it('should apply date filters correctly', async () => {
      service._setTransactions(fundId, [
        { fundId, type: 'buy', symbol: 'ETH', value: 10000, fees: 50, gasUsed: 0, timestamp: new Date('2023-01-15') } as any,
        { fundId, type: 'buy', symbol: 'ETH', value: 5000, fees: 25, gasUsed: 0, timestamp: new Date('2023-03-15') } as any,
      ])

      const summary = await service.getTransactionSummary(fundId, new Date('2023-01-01'), new Date('2023-01-31'))
      expect(summary.totalTransactions).toBe(1)
      expect(summary.totalVolume).toBe(10000)
    })
  })

  describe('analyzeCashFlows', () => {
    it('should analyze cash flows correctly', async () => {
      service._setTransactions(fundId, [
        { fundId, type: 'deposit', value: 100000, fees: 0, timestamp: new Date('2023-01-15') } as any,
        { fundId, type: 'deposit', value: 50000, fees: 0, timestamp: new Date('2023-02-15') } as any,
        { fundId, type: 'redemption', value: 30000, fees: 0, timestamp: new Date('2023-03-15') } as any,
      ])

      const analysis = await service.analyzeCashFlows(fundId, 'monthly')

      expect(analysis.totalInflows).toBe(150000)
      expect(analysis.totalOutflows).toBe(30000)
      expect(analysis.netCashFlow).toBe(120000)
      expect(analysis.cashFlowTrend).toBe('positive')
      expect(analysis.cashFlowByPeriod.length).toBeGreaterThan(0)
    })

    it('should identify negative cash flow trend', async () => {
      service._setTransactions(fundId, [
        { fundId, type: 'deposit', value: 50000, fees: 0, timestamp: new Date('2023-01-15') } as any,
        { fundId, type: 'redemption', value: 80000, fees: 0, timestamp: new Date('2023-02-15') } as any,
      ])

      const analysis = await service.analyzeCashFlows(fundId, 'monthly')
      expect(analysis.totalInflows).toBe(50000)
      expect(analysis.totalOutflows).toBe(80000)
      expect(analysis.netCashFlow).toBe(-30000)
      expect(analysis.cashFlowTrend).toBe('negative')
    })

    it('should identify neutral cash flow trend', async () => {
      service._setTransactions(fundId, [
        { fundId, type: 'deposit', value: 50000, fees: 0, timestamp: new Date('2023-01-15') } as any,
        { fundId, type: 'redemption', value: 50000, fees: 0, timestamp: new Date('2023-02-15') } as any,
      ])

      const analysis = await service.analyzeCashFlows(fundId, 'monthly')
      expect(analysis.netCashFlow).toBe(0)
      expect(analysis.cashFlowTrend).toBe('neutral')
    })
  })

  describe('analyzeFees', () => {
    it('should analyze fees correctly', async () => {
      service._setTransactions(fundId, [
        { fundId, type: 'buy', value: 10000, fees: 50, gasUsed: 25, timestamp: new Date() } as any,
        { fundId, type: 'sell', value: 15000, fees: 75, gasUsed: 30, timestamp: new Date() } as any,
      ])

      const analysis = await service.analyzeFees(fundId)
      expect(analysis.totalTransactionFees).toBe(125)
      expect(analysis.totalGasFees).toBe(55)
      expect(analysis.totalAllFees).toBe(180)
      expect(analysis.averageFeePerTransaction).toBe(90)
      expect(analysis.feeAsPercentageOfVolume).toBeCloseTo(0.72, 2)
    })

    it('should handle zero transactions', async () => {
      service._setTransactions(fundId, [])
      const analysis = await service.analyzeFees(fundId)
      expect(analysis.totalTransactionFees).toBe(0)
      expect(analysis.totalGasFees).toBe(0)
      expect(analysis.totalAllFees).toBe(0)
      expect(analysis.averageFeePerTransaction).toBe(0)
      expect(analysis.feeAsPercentageOfVolume).toBe(0)
    })
  })

  describe('getTransactionMetrics', () => {
    it('should calculate transaction metrics correctly', async () => {
      service._setTransactions(fundId, [
        { fundId, symbol: 'ETH', value: 10000, fees: 0, timestamp: new Date('2023-01-01T10:00:00Z') } as any,
        { fundId, symbol: 'BTC', value: 15000, fees: 0, timestamp: new Date('2023-01-02T14:00:00Z') } as any,
        { fundId, symbol: 'ETH', value: 8000, fees: 0, timestamp: new Date('2023-01-03T10:00:00Z') } as any,
      ])

      const metrics = await service.getTransactionMetrics(fundId)
      expect(metrics.averageTransactionSize).toBeCloseTo(11000, 2)
      expect(metrics.largestTransaction).toBe(15000)
      expect(metrics.smallestTransaction).toBe(8000)
      expect(metrics.mostActiveAsset).toBe('ETH')
      expect(Object.keys(metrics.transactionsByTimeOfDay).length).toBeGreaterThan(0)
    })

    it('should handle empty transaction list', async () => {
      service._setTransactions(fundId, [])
      const metrics = await service.getTransactionMetrics(fundId)
      expect(metrics.averageTransactionSize).toBe(0)
      expect(metrics.largestTransaction).toBe(0)
      expect(metrics.smallestTransaction).toBe(0)
      expect(metrics.mostActiveAsset).toBe('')
      expect(Object.keys(metrics.transactionsByTimeOfDay)).toHaveLength(0)
    })
  })

  describe('recordTransaction', () => {
    it('should record a new transaction', async () => {
      const transactionData = {
        fundId,
        type: 'buy' as const,
        symbol: 'ETH',
        quantity: 10,
        price: 2000,
        value: 20000,
        fees: 100,
        gasUsed: 50,
      }

      const result = await service.recordTransaction(transactionData)
      expect(result).toBeDefined()
      expect(result.value).toBe(20000)
      expect(result.fees).toBe(100)
    })
  })

  describe('getCashFlowTrends', () => {
    it('should calculate cash flow trends correctly', async () => {
      jest.spyOn(service, 'analyzeCashFlows').mockResolvedValue({
        netCashFlow: 120000,
        totalInflows: 150000,
        totalOutflows: 30000,
        cashFlowByPeriod: [
          { period: '2023-01', inflows: 100000, outflows: 0, netFlow: 100000 },
          { period: '2023-02', inflows: 50000, outflows: 30000, netFlow: 20000 },
        ],
        cashFlowTrend: 'positive',
      })

      const trends = await service.getCashFlowTrends(fundId, 'monthly', 2)
      expect(trends).toHaveLength(2)
      expect(trends[0].period).toBe('2023-01')
      expect(trends[0].netCashFlow).toBe(100000)
      expect(trends[0].cumulativeCashFlow).toBe(100000)
      expect(trends[1].period).toBe('2023-02')
      expect(trends[1].netCashFlow).toBe(20000)
      expect(trends[1].cumulativeCashFlow).toBe(120000)
    })
  })

  describe('getTransactionHistory', () => {
    it('should get transaction history with filters', async () => {
      service._setTransactions(fundId, [
        { fundId, type: 'buy', symbol: 'ETH', value: 10000, fees: 0, timestamp: new Date() } as any,
        { fundId, type: 'sell', symbol: 'BTC', value: 15000, fees: 0, timestamp: new Date() } as any,
      ])

      const result = await service.getTransactionHistory(fundId, { type: ['buy', 'sell'], limit: 10, offset: 0, sortBy: 'timestamp', sortOrder: 'desc' })
      expect(result.transactions).toHaveLength(2)
      expect(result.totalCount).toBe(2)
      expect(result.hasMore).toBe(false)
    })

    it('should apply value range filters', async () => {
      service._setTransactions(fundId, [
        { fundId, type: 'buy', symbol: 'ETH', value: 3000, fees: 0, timestamp: new Date() } as any,
        { fundId, type: 'buy', symbol: 'ETH', value: 10000, fees: 0, timestamp: new Date() } as any,
        { fundId, type: 'buy', symbol: 'ETH', value: 25000, fees: 0, timestamp: new Date() } as any,
      ])

      const result = await service.getTransactionHistory(fundId, { minValue: 5000, maxValue: 20000 })
      expect(result.transactions).toHaveLength(1)
      expect(result.transactions[0].value).toBe(10000)
    })

    it('should apply date range filters', async () => {
      service._setTransactions(fundId, [
        { fundId, type: 'buy', symbol: 'ETH', value: 10000, fees: 0, timestamp: new Date('2023-01-15') } as any,
        { fundId, type: 'buy', symbol: 'ETH', value: 5000, fees: 0, timestamp: new Date('2023-06-15') } as any,
      ])

      const result = await service.getTransactionHistory(fundId, { startDate: new Date('2023-01-01'), endDate: new Date('2023-01-31') })
      expect(result.transactions).toHaveLength(1)
      expect(result.transactions[0].value).toBe(10000)
    })
  })

  describe('groupTransactionsByPeriod', () => {
    it('should group transactions by daily periods', () => {
      const transactions = [
        { timestamp: new Date('2023-01-01T10:00:00Z') },
        { timestamp: new Date('2023-01-01T15:00:00Z') },
        { timestamp: new Date('2023-01-02T12:00:00Z') },
      ] as any[]

      const groups = service.groupTransactionsByPeriod(transactions, 'daily')
      expect(Object.keys(groups)).toHaveLength(2)
      expect(groups['2023-01-01']).toHaveLength(2)
      expect(groups['2023-01-02']).toHaveLength(1)
    })

    it('should group transactions by monthly periods', () => {
      const transactions = [
        { timestamp: new Date('2023-01-15T10:00:00Z') },
        { timestamp: new Date('2023-01-25T15:00:00Z') },
        { timestamp: new Date('2023-02-10T12:00:00Z') },
      ] as any[]

      const groups = service.groupTransactionsByPeriod(transactions, 'monthly')
      expect(Object.keys(groups)).toHaveLength(2)
      expect(groups['2023-01']).toHaveLength(2)
      expect(groups['2023-02']).toHaveLength(1)
    })

    it('should group transactions by quarterly periods', () => {
      const transactions = [
        { timestamp: new Date('2023-01-15T10:00:00Z') },
        { timestamp: new Date('2023-03-25T15:00:00Z') },
        { timestamp: new Date('2023-04-10T12:00:00Z') },
      ] as any[]

      const groups = service.groupTransactionsByPeriod(transactions, 'quarterly')
      expect(Object.keys(groups)).toHaveLength(2)
      expect(groups['2023-Q1']).toHaveLength(2)
      expect(groups['2023-Q2']).toHaveLength(1)
    })
  })
})
