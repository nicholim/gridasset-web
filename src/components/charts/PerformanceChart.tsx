'use client'

import React, { useState, useEffect, useMemo, useCallback } from 'react'
import dynamic from 'next/dynamic'
import { 
  PERFORMANCE_CHART_OPTIONS, 
  CHART_COLORS, 
  generateChartColors,
  formatPercentage,
  formatCurrency 
} from '@/lib/chart-config'

// Dynamically import Chart.js components
const Line = dynamic(() => import('react-chartjs-2').then(mod => mod.Line), { ssr: false })
const Bar = dynamic(() => import('react-chartjs-2').then(mod => mod.Bar), { ssr: false })

export type ChartType = 'line' | 'area' | 'candlestick' | 'bar'
export type TimeRange = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | 'YTD' | 'ALL'

export interface PerformanceDataPoint {
  date: Date
  value: number
  nav?: number
  volume?: number
  high?: number
  low?: number
  open?: number
  close?: number
}

export interface PerformanceChartProps {
  data: PerformanceDataPoint[]
  benchmarkData?: PerformanceDataPoint[]
  chartType?: ChartType
  timeRange?: TimeRange
  title?: string
  height?: number
  showControls?: boolean
  showCrosshair?: boolean
  enableZoom?: boolean
  onTimeRangeChange?: (range: TimeRange) => void
  onChartTypeChange?: (type: ChartType) => void
  onDataPointClick?: (dataPoint: PerformanceDataPoint, index: number) => void
  loading?: boolean
  error?: string
}

const TIME_RANGE_OPTIONS: { value: TimeRange; label: string }[] = [
  { value: '1D', label: '1 Day' },
  { value: '1W', label: '1 Week' },
  { value: '1M', label: '1 Month' },
  { value: '3M', label: '3 Months' },
  { value: '6M', label: '6 Months' },
  { value: '1Y', label: '1 Year' },
  { value: 'YTD', label: 'YTD' },
  { value: 'ALL', label: 'All Time' },
]

const CHART_TYPE_OPTIONS: { value: ChartType; label: string; icon: string }[] = [
  { value: 'line', label: 'Line Chart', icon: '📈' },
  { value: 'area', label: 'Area Chart', icon: '📊' },
  { value: 'bar', label: 'Bar Chart', icon: '📊' },
  { value: 'candlestick', label: 'Candlestick', icon: '🕯️' },
]

export const PerformanceChart: React.FC<PerformanceChartProps> = ({
  data,
  benchmarkData,
  chartType = 'line',
  timeRange = '1M',
  title = 'Performance Chart',
  height = 400,
  showControls = true,
  showCrosshair = true,
  enableZoom = true,
  onTimeRangeChange,
  onChartTypeChange,
  onDataPointClick,
  loading = false,
  error,
}) => {
  const [selectedTimeRange, setSelectedTimeRange] = useState<TimeRange>(timeRange)
  const [selectedChartType, setSelectedChartType] = useState<ChartType>(chartType)
  const [isZoomed, setIsZoomed] = useState(false)
  const [chartReady, setChartReady] = useState(false)

  // Register Chart.js components on client side
  useEffect(() => {
    if (typeof window !== 'undefined') {
      import('chart.js').then((ChartJS) => {
        ChartJS.Chart.register(
          ChartJS.CategoryScale,
          ChartJS.LinearScale,
          ChartJS.PointElement,
          ChartJS.LineElement,
          ChartJS.BarElement,
          ChartJS.Title,
          ChartJS.Tooltip,
          ChartJS.Legend,
          ChartJS.Filler,
          ChartJS.TimeScale
        )
        
        // Register plugins if available
        Promise.all([
          import('chartjs-plugin-zoom').catch(() => null),
          import('chartjs-plugin-crosshair').catch(() => null)
        ]).then(([zoomPlugin, crosshairPlugin]) => {
          if (zoomPlugin?.default) ChartJS.Chart.register(zoomPlugin.default)
          if (crosshairPlugin?.default) ChartJS.Chart.register(crosshairPlugin.default)
          setChartReady(true)
        })
      })
    }
  }, [])

  // Filter data based on time range
  const filteredData = useMemo(() => {
    if (!data.length) return []

    const now = new Date()
    let startDate: Date

    switch (selectedTimeRange) {
      case '1D':
        startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000)
        break
      case '1W':
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
        break
      case '1M':
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
        break
      case '3M':
        startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000)
        break
      case '6M':
        startDate = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000)
        break
      case '1Y':
        startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000)
        break
      case 'YTD':
        startDate = new Date(now.getFullYear(), 0, 1)
        break
      case 'ALL':
      default:
        return data
    }

    return data.filter(point => point.date >= startDate)
  }, [data, selectedTimeRange])

  // Filter benchmark data
  const filteredBenchmarkData = useMemo(() => {
    if (!benchmarkData?.length) return []

    const now = new Date()
    let startDate: Date

    switch (selectedTimeRange) {
      case '1D':
        startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000)
        break
      case '1W':
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
        break
      case '1M':
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
        break
      case '3M':
        startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000)
        break
      case '6M':
        startDate = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000)
        break
      case '1Y':
        startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000)
        break
      case 'YTD':
        startDate = new Date(now.getFullYear(), 0, 1)
        break
      case 'ALL':
      default:
        return benchmarkData
    }

    return benchmarkData.filter(point => point.date >= startDate)
  }, [benchmarkData, selectedTimeRange])

  // Prepare chart data
  const chartData = useMemo(() => {
    const datasets: any[] = []

    // Main performance dataset
    if (filteredData.length > 0) {
      const mainDataset = {
        label: 'Fund Performance',
        data: filteredData.map(point => ({
          x: point.date,
          y: point.value,
        })),
        borderColor: CHART_COLORS.primary,
        backgroundColor: selectedChartType === 'area' 
          ? `${CHART_COLORS.primary}20` 
          : CHART_COLORS.primary,
        fill: selectedChartType === 'area',
        tension: 0.4,
        pointRadius: selectedChartType === 'line' ? 2 : 0,
        pointHoverRadius: 6,
        borderWidth: 2,
      }

      datasets.push(mainDataset)
    }

    // Benchmark dataset
    if (filteredBenchmarkData.length > 0) {
      const benchmarkDataset = {
        label: 'Benchmark',
        data: filteredBenchmarkData.map(point => ({
          x: point.date,
          y: point.value,
        })),
        borderColor: CHART_COLORS.secondary,
        backgroundColor: `${CHART_COLORS.secondary}20`,
        fill: false,
        tension: 0.4,
        pointRadius: 1,
        pointHoverRadius: 4,
        borderWidth: 1,
        borderDash: [5, 5],
      }

      datasets.push(benchmarkDataset)
    }

    return {
      datasets,
    }
  }, [filteredData, filteredBenchmarkData, selectedChartType])

  // Chart options with zoom and crosshair
  const chartOptions = useMemo(() => {
    const baseOptions = { ...PERFORMANCE_CHART_OPTIONS } as any

    // Add zoom configuration
    if (enableZoom) {
      baseOptions.plugins = {
        ...baseOptions.plugins,
        zoom: {
          zoom: {
            wheel: {
              enabled: true,
            },
            pinch: {
              enabled: true,
            },
            mode: 'x',
            onZoomComplete: () => {
              setIsZoomed(true)
            },
          },
          pan: {
            enabled: true,
            mode: 'x',
          },
        },
      }
    }

    // Add crosshair configuration
    if (showCrosshair) {
      baseOptions.plugins = {
        ...baseOptions.plugins,
        crosshair: {
          line: {
            color: CHART_COLORS.muted,
            width: 1,
          },
          sync: {
            enabled: false,
          },
          zoom: {
            enabled: false,
          },
        },
      }
    }

    // Add click handler
    baseOptions.onClick = (event: any, elements: any[]) => {
      if (elements.length > 0 && onDataPointClick) {
        const element = elements[0]
        const dataPoint = filteredData[element.index]
        if (dataPoint) {
          onDataPointClick(dataPoint, element.index)
        }
      }
    }

    return baseOptions
  }, [enableZoom, showCrosshair, onDataPointClick, filteredData])

  // Handle time range change
  const handleTimeRangeChange = useCallback((range: TimeRange) => {
    setSelectedTimeRange(range)
    onTimeRangeChange?.(range)
  }, [onTimeRangeChange])

  // Handle chart type change
  const handleChartTypeChange = useCallback((type: ChartType) => {
    setSelectedChartType(type)
    onChartTypeChange?.(type)
  }, [onChartTypeChange])

  // Reset zoom
  const handleResetZoom = useCallback(() => {
    setIsZoomed(false)
    // Chart.js zoom reset would be called here
  }, [])

  if (loading) {
    return (
      <div className="w-full bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="animate-pulse">
          <div className="h-6 bg-gray-200 rounded w-1/4 mb-4"></div>
          <div className="h-64 bg-gray-200 rounded"></div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="w-full bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="text-center py-8">
          <div className="text-red-500 text-lg font-medium mb-2">Chart Error</div>
          <div className="text-gray-600">{error}</div>
        </div>
      </div>
    )
  }

  if (!data.length) {
    return (
      <div className="w-full bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="text-center py-8">
          <div className="text-gray-500 text-lg font-medium mb-2">No Data Available</div>
          <div className="text-gray-400">No performance data to display</div>
        </div>
      </div>
    )
  }

  if (!chartReady) {
    return (
      <div className="w-full bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="animate-pulse">
          <div className="h-6 bg-gray-200 rounded w-1/4 mb-4"></div>
          <div className="h-64 bg-gray-200 rounded"></div>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full bg-white rounded-lg shadow-sm border border-gray-200">
      {/* Header with title and controls */}
      <div className="p-6 border-b border-gray-200">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
          
          {showControls && (
            <div className="flex flex-col sm:flex-row gap-3">
              {/* Chart Type Selector */}
              <div className="flex rounded-lg border border-gray-300 overflow-hidden">
                {CHART_TYPE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    onClick={() => handleChartTypeChange(option.value)}
                    className={`px-3 py-2 text-sm font-medium transition-colors ${
                      selectedChartType === option.value
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                    title={option.label}
                  >
                    <span className="hidden sm:inline">{option.icon}</span>
                    <span className="sm:hidden">{option.label}</span>
                  </button>
                ))}
              </div>

              {/* Time Range Selector */}
              <div className="flex rounded-lg border border-gray-300 overflow-hidden">
                {TIME_RANGE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    onClick={() => handleTimeRangeChange(option.value)}
                    className={`px-3 py-2 text-sm font-medium transition-colors ${
                      selectedTimeRange === option.value
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    {option.value}
                  </button>
                ))}
              </div>

              {/* Reset Zoom Button */}
              {isZoomed && (
                <button
                  onClick={handleResetZoom}
                  className="px-3 py-2 text-sm font-medium text-blue-600 border border-blue-600 rounded-lg hover:bg-blue-50 transition-colors"
                >
                  Reset Zoom
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Chart Container */}
      <div className="p-6">
        <div style={{ height: `${height}px` }}>
          {selectedChartType === 'bar' ? (
            <Bar data={chartData} options={chartOptions} />
          ) : (
            <Line data={chartData} options={chartOptions} />
          )}
        </div>
      </div>

      {/* Chart Statistics */}
      {filteredData.length > 0 && (
        <div className="px-6 pb-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-gray-200">
            <div className="text-center">
              <div className="text-sm text-gray-500">Current</div>
              <div className="text-lg font-semibold text-gray-900">
                {formatPercentage(filteredData[filteredData.length - 1]?.value || 0)}
              </div>
            </div>
            <div className="text-center">
              <div className="text-sm text-gray-500">Period Return</div>
              <div className="text-lg font-semibold text-gray-900">
                {formatPercentage(
                  (filteredData[filteredData.length - 1]?.value || 0) - 
                  (filteredData[0]?.value || 0)
                )}
              </div>
            </div>
            <div className="text-center">
              <div className="text-sm text-gray-500">Max</div>
              <div className="text-lg font-semibold text-green-600">
                {formatPercentage(Math.max(...filteredData.map(d => d.value)))}
              </div>
            </div>
            <div className="text-center">
              <div className="text-sm text-gray-500">Min</div>
              <div className="text-lg font-semibold text-red-600">
                {formatPercentage(Math.min(...filteredData.map(d => d.value)))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default PerformanceChart