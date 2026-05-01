/**
 * Fee Calculation Service
 * 
 * Implements management fee and performance fee calculations for fund management.
 * Provides fee projection functionality based on current performance.
 * 
 * Requirements: 4.1, 4.2, 4.3, 4.4
 */

export interface FeeCalculationResult {
  managementFee: number;
  performanceFee: number;
  totalFees: number;
  projectedAnnualFees: number;
}

export interface FeeProjection {
  timeframe: 'monthly' | 'quarterly' | 'annual';
  projectedManagementFee: number;
  projectedPerformanceFee: number;
  projectedTotalFees: number;
  assumptions: {
    averageAUM: number;
    projectedReturn: number;
    managementFeeRate: number;
    performanceFeeRate: number;
  };
}

export interface FeeBreakdown {
  period: string;
  startDate: Date;
  endDate: Date;
  averageAUM: number;
  managementFee: number;
  performanceFee: number;
  totalReturn: number;
  highWaterMark: number;
}

export class FeeCalculationService {
  /**
   * Calculate management fees for a given period
   * Management fees are typically calculated as a percentage of AUM
   */
  calculateManagementFee(
    averageAUM: number,
    managementFeeRate: number,
    periodInDays: number
  ): number {
    if (averageAUM < 0 || managementFeeRate < 0 || periodInDays <= 0) {
      throw new Error('Invalid input parameters for management fee calculation');
    }

    // Convert annual rate to daily rate and calculate for the period
    const dailyRate = managementFeeRate / 365;
    return averageAUM * dailyRate * periodInDays;
  }

  /**
   * Calculate performance fees based on returns above high water mark
   * Performance fees are only charged on profits above the previous high water mark
   */
  calculatePerformanceFee(
    currentNAV: number,
    highWaterMark: number,
    performanceFeeRate: number,
    totalShares: number
  ): number {
    if (currentNAV < 0 || highWaterMark < 0 || performanceFeeRate < 0 || totalShares <= 0) {
      throw new Error('Invalid input parameters for performance fee calculation');
    }

    // Only charge performance fee if current NAV exceeds high water mark
    if (currentNAV <= highWaterMark) {
      return 0;
    }

    const profitPerShare = currentNAV - highWaterMark;
    const totalProfit = profitPerShare * totalShares;
    return totalProfit * performanceFeeRate;
  }

  /**
   * Calculate total fees for a specific period
   */
  calculatePeriodFees(
    averageAUM: number,
    currentNAV: number,
    highWaterMark: number,
    totalShares: number,
    managementFeeRate: number,
    performanceFeeRate: number,
    periodInDays: number
  ): FeeCalculationResult {
    const managementFee = this.calculateManagementFee(
      averageAUM,
      managementFeeRate,
      periodInDays
    );

    const performanceFee = this.calculatePerformanceFee(
      currentNAV,
      highWaterMark,
      performanceFeeRate,
      totalShares
    );

    const totalFees = managementFee + performanceFee;

    // Project annual fees based on current period
    const annualMultiplier = 365 / periodInDays;
    const projectedAnnualFees = totalFees * annualMultiplier;

    return {
      managementFee,
      performanceFee,
      totalFees,
      projectedAnnualFees
    };
  }

  /**
   * Project future fees based on current performance and assumptions
   */
  projectFees(
    currentAUM: number,
    currentNAV: number,
    highWaterMark: number,
    totalShares: number,
    managementFeeRate: number,
    performanceFeeRate: number,
    projectedAnnualReturn: number,
    timeframe: 'monthly' | 'quarterly' | 'annual' = 'annual'
  ): FeeProjection {
    if (currentAUM < 0 || projectedAnnualReturn < -1) {
      throw new Error('Invalid input parameters for fee projection');
    }

    const timeframeDays = {
      monthly: 30,
      quarterly: 90,
      annual: 365
    };

    const periodDays = timeframeDays[timeframe];
    const periodReturn = projectedAnnualReturn * (periodDays / 365);
    
    // Project NAV based on expected return
    const projectedNAV = currentNAV * (1 + periodReturn);
    
    // Assume AUM grows with performance (simplified assumption)
    const projectedAUM = currentAUM * (1 + periodReturn);
    const averageAUM = (currentAUM + projectedAUM) / 2;

    const projectedManagementFee = this.calculateManagementFee(
      averageAUM,
      managementFeeRate,
      periodDays
    );

    const projectedPerformanceFee = this.calculatePerformanceFee(
      projectedNAV,
      highWaterMark,
      performanceFeeRate,
      totalShares
    );

    return {
      timeframe,
      projectedManagementFee,
      projectedPerformanceFee,
      projectedTotalFees: projectedManagementFee + projectedPerformanceFee,
      assumptions: {
        averageAUM,
        projectedReturn: periodReturn,
        managementFeeRate,
        performanceFeeRate
      }
    };
  }

  /**
   * Calculate fee breakdown for multiple periods
   */
  calculateFeeBreakdown(
    periods: Array<{
      startDate: Date;
      endDate: Date;
      startingAUM: number;
      endingAUM: number;
      startingNAV: number;
      endingNAV: number;
      highWaterMark: number;
      totalShares: number;
    }>,
    managementFeeRate: number,
    performanceFeeRate: number
  ): FeeBreakdown[] {
    return periods.map(period => {
      const periodInDays = Math.ceil(
        (period.endDate.getTime() - period.startDate.getTime()) / (1000 * 60 * 60 * 24)
      );
      
      const averageAUM = (period.startingAUM + period.endingAUM) / 2;
      const totalReturn = (period.endingNAV - period.startingNAV) / period.startingNAV;

      const fees = this.calculatePeriodFees(
        averageAUM,
        period.endingNAV,
        period.highWaterMark,
        period.totalShares,
        managementFeeRate,
        performanceFeeRate,
        periodInDays
      );

      return {
        period: `${period.startDate.toISOString().split('T')[0]} to ${period.endDate.toISOString().split('T')[0]}`,
        startDate: period.startDate,
        endDate: period.endDate,
        averageAUM,
        managementFee: fees.managementFee,
        performanceFee: fees.performanceFee,
        totalReturn,
        highWaterMark: period.highWaterMark
      };
    });
  }

  /**
   * Calculate high water mark for performance fee calculations
   */
  calculateHighWaterMark(historicalNAVs: Array<{ date: Date; nav: number }>): number {
    if (historicalNAVs.length === 0) {
      throw new Error('No historical NAV data provided');
    }

    // Sort by date to ensure chronological order
    const sortedNAVs = historicalNAVs.sort((a, b) => a.date.getTime() - b.date.getTime());
    
    // High water mark is the highest NAV achieved to date
    return Math.max(...sortedNAVs.map(nav => nav.nav));
  }

  /**
   * Calculate total fees paid to date
   */
  calculateTotalFeesPaid(feeHistory: FeeBreakdown[]): {
    totalManagementFees: number;
    totalPerformanceFees: number;
    totalAllFees: number;
    feesByYear: Record<string, { management: number; performance: number; total: number }>;
  } {
    const totalManagementFees = feeHistory.reduce((sum, fee) => sum + fee.managementFee, 0);
    const totalPerformanceFees = feeHistory.reduce((sum, fee) => sum + fee.performanceFee, 0);
    const totalAllFees = totalManagementFees + totalPerformanceFees;

    // Group fees by year
    const feesByYear: Record<string, { management: number; performance: number; total: number }> = {};
    
    feeHistory.forEach(fee => {
      const year = fee.startDate.getFullYear().toString();
      if (!feesByYear[year]) {
        feesByYear[year] = { management: 0, performance: 0, total: 0 };
      }
      feesByYear[year].management += fee.managementFee;
      feesByYear[year].performance += fee.performanceFee;
      feesByYear[year].total += fee.managementFee + fee.performanceFee;
    });

    return {
      totalManagementFees,
      totalPerformanceFees,
      totalAllFees,
      feesByYear
    };
  }
}

// Export singleton instance
export const feeCalculationService = new FeeCalculationService();