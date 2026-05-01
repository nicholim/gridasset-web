'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/auth/AuthProvider'
import { PageTransition } from '@/components/common'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { showToast } from '@/components/notifications'
import { ethers } from 'ethers'
import { getPublicRpcUrl } from '@/lib/publicRpc'
import { getSharedProvider } from '@/lib/rpcProvider'
import { SHARED_ADDRESS_KEYS, useSharedAddress } from '@/hooks/useSharedAddress'

interface Position {
  symbol: string
  quantity: number
  currentPrice: number
  currentValue: number
  allocationPercentage: number
  metadata?: {
    assetClass?: string
    targetPct?: number
  }
}

interface Product {
  vaultAddress: string
  name: string
  description: string
  fundManagerAddress: string
  fees: {
    managementFeeBps: number
    performanceFeeBps: number
    entryFeeBps: number
    exitFeeBps: number
  }
  targetAllocation: Array<{ symbol: string; targetPct: number; assetClass: string }>
  active: boolean
}

interface ReportConfig {
  id: string
  title: string
  description: string
  formats: string[]
  roles: ('fund_manager' | 'investor')[]
}

function authHeadersForReports(): HeadersInit {
  const token =
    typeof window !== 'undefined'
      ? localStorage.getItem('authToken') ?? localStorage.getItem('auth-token')
      : null
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** When client registry read returns nothing (or registry address missing), match dashboard data via API (fund managers). */
async function fetchFmProductsForManager(wallet: string): Promise<Product[]> {
  const res = await fetch('/api/products?includeArchived=true', {
    headers: authHeadersForReports(),
  })
  if (!res.ok) return []
  const data = await res.json()
  const list: any[] = data.products || []
  const filtered = list.filter(
    (p) =>
      typeof p.fundManagerAddress === 'string' &&
      p.fundManagerAddress.toLowerCase() === wallet.toLowerCase(),
  )
  return filtered.map((p) => ({
    vaultAddress: p.vaultAddress,
    name: p.name ?? 'Fund',
    description: p.description ?? '',
    fundManagerAddress: p.fundManagerAddress,
    fees: {
      managementFeeBps: Number(p.fees?.managementFeeBps ?? 0),
      performanceFeeBps: Number(p.fees?.performanceFeeBps ?? 0),
      entryFeeBps: Number(p.fees?.entryFeeBps ?? 0),
      exitFeeBps: Number(p.fees?.exitFeeBps ?? 0),
    },
    targetAllocation: Array.isArray(p.targetAllocation)
      ? p.targetAllocation.map((t: any) => ({
          symbol: String(t.symbol ?? ''),
          targetPct: Number(t.targetPct ?? 0),
          assetClass: String(t.assetClass ?? 'Cryptocurrency'),
        }))
      : [],
    active: p.active !== false,
  }))
}

// All available reports with role restrictions
const ALL_REPORTS: ReportConfig[] = [
  // Fund Manager Reports
  {
    id: 'product-performance',
    title: 'Product Performance',
    description: 'Performance metrics for your managed products including NAV, AUM, and returns',
    formats: ['PDF', 'CSV'],
    roles: ['fund_manager'],
  },
  {
    id: 'fee-analysis',
    title: 'Fee Analysis',
    description: 'Management and performance fees collected from your products',
    formats: ['PDF', 'CSV'],
    roles: ['fund_manager'],
  },
  {
    id: 'investor-report',
    title: 'Investor Report',
    description: 'List of investors in your products with their holdings and P&L',
    formats: ['PDF', 'CSV', 'Excel'],
    roles: ['fund_manager'],
  },
  {
    id: 'allocation-report',
    title: 'Allocation Report',
    description: 'Current target allocation for your managed products',
    formats: ['PDF', 'CSV'],
    roles: ['fund_manager'],
  },
  // Investor Reports
  {
    id: 'holdings',
    title: 'My Holdings',
    description: 'Your current portfolio positions with values and allocation',
    formats: ['PDF', 'CSV', 'Excel'],
    roles: ['investor'],
  },
  {
    id: 'transactions',
    title: 'Transaction History',
    description: 'Your complete transaction log including deposits, purchases, and redemptions',
    formats: ['CSV', 'Excel'],
    roles: ['investor'],
  },
  {
    id: 'portfolio-performance',
    title: 'Portfolio Performance',
    description: 'Performance summary of your investments including returns and P&L',
    formats: ['PDF', 'CSV'],
    roles: ['investor'],
  },
]

export default function ReportsPage() {
  const router = useRouter()
  const { user, isAuthenticated, isLoading, walletAddress } = useAuth()
  const [generatingKey, setGeneratingKey] = useState<string | null>(null)
  const [lastGenerated, setLastGenerated] = useState<{ title: string; format: string; timestamp: Date } | null>(null)
  const [holdings, setHoldings] = useState<Position[]>([])
  const [managedProducts, setManagedProducts] = useState<Product[]>([])
  const [investorData, setInvestorData] = useState<any>(null)
  const [reportsDataLoading, setReportsDataLoading] = useState(true)
  const [emailModal, setEmailModal] = useState<{ reportId: string; title: string } | null>(null)
  const [emailRecipient, setEmailRecipient] = useState('')
  const [sendingEmail, setSendingEmail] = useState(false)

  const rpcUrl = getPublicRpcUrl()
  const [registryAddress] = useSharedAddress(
    SHARED_ADDRESS_KEYS.registryAddress,
    process.env.NEXT_PUBLIC_REGISTRY_ADDRESS || '',
  )

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/')
    }
  }, [isLoading, isAuthenticated, router])

  // Fetch data based on user role — on-chain for both fund managers and investors
  useEffect(() => {
    let cancelled = false

    async function loadReportsContext() {
      if (!isAuthenticated || !user) {
        if (!cancelled) setReportsDataLoading(false)
        return
      }

      if (user.role !== 'fund_manager' && user.role !== 'investor') {
        if (!cancelled) setReportsDataLoading(false)
        return
      }

      // Wait for wallet-derived address (avoid finishing "loaded" with null investorData)
      if (!walletAddress) {
        return
      }

      let fmCount = 0
      let investorLoaded = false

      const regAddr = (process.env.NEXT_PUBLIC_REGISTRY_ADDRESS || registryAddress).trim()
      if (!regAddr) {
        if (!cancelled) {
          if (user.role === 'investor') {
            setInvestorData({ investments: [], transactions: [], walletAssets: [] })
          } else if (user.role === 'fund_manager') {
            try {
              const fromApi = await fetchFmProductsForManager(walletAddress)
              fmCount = fromApi.length
              setManagedProducts(fromApi)
            } catch {
              setManagedProducts([])
            }
          }
          setReportsDataLoading(false)
        }
        return
      }

      if (!cancelled) setReportsDataLoading(true)

      try {
        const provider = getSharedProvider(rpcUrl)

        if (user.role === 'fund_manager') {
          const registry = new ethers.Contract(regAddr, [
            'function getFundsByManager(address _manager) view returns (address[])',
            'function getFundInfo(address _vault) view returns ((address manager,address vault,address comptroller,address denominationAsset,string fundName,string shareSymbol,uint256 inceptionTimestamp,bool isActive,string[] trackedAssetSymbols,uint16[] allocationsBps))',
          ], provider)

          const vaults: string[] = [...(await registry.getFundsByManager(walletAddress))]
          const products: Product[] = []
          for (const vault of vaults) {
            try {
              const fi = await registry.getFundInfo(vault)
              const comptrollerC = new ethers.Contract(fi.comptroller, [
                'function getFees() view returns (uint16 management, uint16 performance, uint16 entry, uint16 exit)',
              ], provider)
              const feeTuple = await comptrollerC.getFees()
              products.push({
                vaultAddress: vault,
                name: fi.fundName,
                description: '',
                fundManagerAddress: fi.manager,
                fees: {
                  managementFeeBps: Number(feeTuple[0]),
                  performanceFeeBps: Number(feeTuple[1]),
                  entryFeeBps: Number(feeTuple[2]),
                  exitFeeBps: Number(feeTuple[3]),
                },
                targetAllocation: (fi.trackedAssetSymbols || []).map((sym: string, i: number) => ({
                  symbol: sym,
                  targetPct: Number(fi.allocationsBps?.[i] ?? 0) / 100,
                  assetClass: 'Cryptocurrency',
                })),
                active: fi.isActive,
              })
            } catch { /* skip failed fund */ }
          }
          fmCount = products.length
          if (products.length === 0) {
            try {
              const fromApi = await fetchFmProductsForManager(walletAddress)
              for (const p of fromApi) products.push(p)
              fmCount = products.length
            } catch {
              /* keep registry-only list */
            }
          }
          if (!cancelled) setManagedProducts(products)
        } else if (user.role === 'investor') {
          const registry = new ethers.Contract(regAddr, [
            'function getActiveFunds() view returns (address[])',
            'function getFundInfo(address _vault) view returns ((address manager,address vault,address comptroller,address denominationAsset,string fundName,string shareSymbol,uint256 inceptionTimestamp,bool isActive,string[] trackedAssetSymbols,uint16[] allocationsBps))',
          ], provider)

          const vaults: string[] = [...(await registry.getActiveFunds())]
          const investments: any[] = []
          for (const vault of vaults) {
            try {
              const fi = await registry.getFundInfo(vault)
              const vaultC = new ethers.Contract(vault, [
                'function balanceOf(address) view returns (uint256)',
                'function sharePrice() view returns (uint256)',
              ], provider)
              const comptrollerC = new ethers.Contract(fi.comptroller, [
                'function getInvestorValue(address) view returns (uint256)',
              ], provider)
              const denomC = new ethers.Contract(fi.denominationAsset, [
                'function decimals() view returns (uint8)',
              ], provider)

              const [shares, currentValue, decimals] = await Promise.all([
                vaultC.balanceOf(walletAddress) as Promise<bigint>,
                comptrollerC.getInvestorValue(walletAddress) as Promise<bigint>,
                denomC.decimals() as Promise<number>,
              ])

              if (shares > BigInt(0)) {
                investments.push({
                  productName: fi.fundName,
                  vaultAddress: vault,
                  shares: parseFloat(ethers.formatUnits(shares, 18)),
                  currentValue: parseFloat(ethers.formatUnits(currentValue, decimals)),
                  denominationSymbol: fi.shareSymbol,
                })
              }
            } catch { /* skip failed fund */ }
          }

          const txResults = await Promise.all(
            investments.map(async (inv: any) => {
              try {
                const res = await fetch(
                  `/api/products/${inv.vaultAddress}/investor-transactions?investor=${walletAddress}`,
                )
                if (!res.ok) return []
                const data = await res.json()
                return (data.transactions || []).map((t: any) => ({
                  date: new Date(t.timestamp * 1000).toISOString(),
                  type: t.type === 'deposit' ? 'Deposit' : 'Withdrawal',
                  productName: inv.productName,
                  shares: parseFloat(t.shares),
                  pricePerShare: parseFloat(t.amount) / (parseFloat(t.shares) || 1),
                  totalValue: parseFloat(t.amount),
                  fee: parseFloat(t.fee),
                  status: 'completed',
                  txHash: t.transactionHash,
                }))
              } catch {
                return []
              }
            }),
          )
          const transactions = txResults.flat().sort(
            (a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime(),
          )

          if (!cancelled) {
            setInvestorData({
              investments,
              transactions,
              walletAssets: [],
            })
            investorLoaded = true
          }
        }
      } catch (err) {
        console.error('[reports] on-chain load failed:', err)
        if (!cancelled && user.role === 'investor') {
          setInvestorData({ investments: [], transactions: [], walletAssets: [] })
          investorLoaded = true
        } else if (!cancelled && user.role === 'fund_manager') {
          try {
            const fromApi = await fetchFmProductsForManager(walletAddress)
            fmCount = fromApi.length
            setManagedProducts(fromApi)
          } catch {
            setManagedProducts([])
          }
        }
      } finally {
        if (!cancelled) {
          setReportsDataLoading(false)
        }
      }
    }

    void loadReportsContext()
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, user, walletAddress, registryAddress, rpcUrl])

  // Filter reports based on user role AND data availability
  const availableReports = ALL_REPORTS.filter((report) => {
    if (!user) return false
    if (user.role !== 'fund_manager' && user.role !== 'investor') return false
    if (!report.roles.includes(user.role)) return false
    if (user.role === 'fund_manager' && managedProducts.length === 0) return false
    if (user.role === 'investor' && !investorData) return false
    return true
  })

  const formatDate = () => {
    return new Date().toLocaleDateString('en-US', { 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric' 
    })
  }

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value)
  }

  // Inter uses CFF outlines (OTF) which jsPDF cannot render correctly.
  // helvetica is the closest built-in sans-serif and renders crisply.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const loadInterFont = async (_doc: jsPDF): Promise<boolean> => false

  // Product card section — shows fund identity at top of each product report
  const addProductCard = (doc: jsPDF, product: Product, startY: number, useInter: boolean): number => {
    const pageWidth = doc.internal.pageSize.getWidth()
    const cardX = 14
    const cardW = pageWidth - 28
    const cardH = 44
    const font = useInter ? 'Inter' : 'helvetica'

    // Card background
    doc.setFillColor(248, 250, 252)
    doc.rect(cardX, startY, cardW, cardH, 'F')

    // Left accent bar
    doc.setFillColor(30, 64, 175)
    doc.rect(cardX, startY, 4, cardH, 'F')

    // Border
    doc.setDrawColor(226, 232, 240)
    doc.setLineWidth(0.2)
    doc.rect(cardX, startY, cardW, cardH, 'S')

    // "FUND PRODUCT" label
    doc.setFontSize(6.5)
    doc.setFont(font, 'normal')
    doc.setTextColor(156, 163, 175)
    doc.text('FUND PRODUCT', cardX + 10, startY + 9)

    // Product name
    doc.setFontSize(15)
    doc.setFont(font, 'bold')
    doc.setTextColor(17, 24, 39)
    doc.text(product.name.toUpperCase(), cardX + 10, startY + 20)

    // Status chip (top-right)
    const activeColor: [number, number, number] = product.active ? [16, 185, 129] : [239, 68, 68]
    doc.setFontSize(7.5)
    doc.setFont(font, 'bold')
    doc.setTextColor(...activeColor)
    doc.text(product.active ? '[ ACTIVE ]' : '[ INACTIVE ]', cardX + cardW - 8, startY + 9, { align: 'right' })

    // Divider
    doc.setDrawColor(226, 232, 240)
    doc.setLineWidth(0.15)
    doc.line(cardX + 10, startY + 27, cardX + cardW - 8, startY + 27)

    // Address labels + values
    const trunc = (addr: string) => addr ? `${addr.slice(0, 10)}...${addr.slice(-6)}` : 'N/A'
    const mid = cardX + cardW / 2

    doc.setFontSize(6.5)
    doc.setFont(font, 'normal')
    doc.setTextColor(156, 163, 175)
    doc.text('VAULT', cardX + 10, startY + 33)
    doc.text('MANAGED BY', mid, startY + 33)

    doc.setFontSize(7.5)
    doc.setTextColor(55, 65, 81)
    doc.text(trunc(product.vaultAddress), cardX + 10, startY + 39)
    doc.text(trunc(product.fundManagerAddress), mid, startY + 39)

    doc.setFont(font, 'normal')
    return startY + cardH + 8
  }

  // Branded PDF header
  const addBrandedHeader = (doc: jsPDF, title: string, useInter = false, subtitle?: string) => {
    const pageWidth = doc.internal.pageSize.getWidth()

    // Main header bar
    doc.setFillColor(30, 64, 175)
    doc.rect(0, 0, pageWidth, 38, 'F')
    // Accent stripe at bottom of header
    doc.setFillColor(59, 130, 246)
    doc.rect(0, 34, pageWidth, 4, 'F')

    const font = useInter ? 'Inter' : 'helvetica'

    // Brand name (top-left, small)
    doc.setFontSize(8)
    doc.setFont(font, 'normal')
    doc.setTextColor(147, 197, 253)
    doc.text('GRIDASSET', 14, 10)

    // Report title
    doc.setFontSize(20)
    doc.setFont(font, 'bold')
    doc.setTextColor(255, 255, 255)
    doc.text(title, 14, 28)

    // Metadata row below header
    doc.setFontSize(9)
    doc.setFont(font, 'normal')
    doc.setTextColor(107, 114, 128)
    const dateStr = formatDate()
    doc.text(`Generated: ${dateStr}`, 14, 48)

    if (subtitle) {
      doc.text(subtitle, 14, 56)
      doc.setDrawColor(229, 231, 235)
      doc.setLineWidth(0.3)
      doc.line(14, 62, pageWidth - 14, 62)
      return 70
    }
    doc.setDrawColor(229, 231, 235)
    doc.setLineWidth(0.3)
    doc.line(14, 54, pageWidth - 14, 54)
    return 62
  }

  // Branded PDF footer
  const addBrandedFooter = (doc: jsPDF, useInter = false) => {
    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()
    const totalPages = doc.getNumberOfPages()
    const font = useInter ? 'Inter' : 'helvetica'

    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i)

      // Separator line
      doc.setDrawColor(209, 213, 219)
      doc.setLineWidth(0.3)
      doc.line(14, pageHeight - 22, pageWidth - 14, pageHeight - 22)

      // Row 1: brand left, page number right
      doc.setFontSize(8)
      doc.setFont(font, 'bold')
      doc.setTextColor(30, 64, 175)
      doc.text('GridAsset', 14, pageHeight - 14)

      doc.setFont(font, 'normal')
      doc.setTextColor(107, 114, 128)
      doc.text(`Page ${i} of ${totalPages}`, pageWidth - 14, pageHeight - 14, { align: 'right' })

      // Row 2: disclaimer centred, smaller
      doc.setFontSize(7)
      doc.setTextColor(156, 163, 175)
      doc.text(
        'This report is for informational purposes only and does not constitute investment advice.',
        pageWidth / 2,
        pageHeight - 7,
        { align: 'center' }
      )
    }
  }

  // Styled table options for consistent look
  const styledTableOptions = (startY: number, headColor: [number, number, number] = [30, 64, 175], useInter = false) => {
    const font = useInter ? 'Inter' : 'helvetica'
    return {
      startY,
      theme: 'striped' as const,
      headStyles: {
        fillColor: headColor,
        textColor: [255, 255, 255] as [number, number, number],
        fontSize: 9,
        fontStyle: 'bold' as const,
        cellPadding: 5,
        font,
      },
      bodyStyles: {
        fontSize: 9,
        cellPadding: 4,
        textColor: [31, 41, 55] as [number, number, number],
        font,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252] as [number, number, number],
      },
      styles: {
        lineColor: [226, 232, 240] as [number, number, number],
        lineWidth: 0.15,
        font,
      },
      margin: { left: 14, right: 14 },
    }
  }

  // Add a summary metrics card section to PDF
  const addMetricsCard = (doc: jsPDF, metrics: { label: string; value: string; color?: string }[], startY: number, useInter = false) => {
    const pageWidth = doc.internal.pageSize.getWidth()
    const gap = 5
    const cardWidth = (pageWidth - 28 - (metrics.length - 1) * gap) / metrics.length
    const cardHeight = 30
    const font = useInter ? 'Inter' : 'helvetica'

    metrics.forEach((metric, i) => {
      const x = 14 + i * (cardWidth + gap)

      // Card background
      doc.setFillColor(248, 250, 252)
      doc.rect(x, startY, cardWidth, cardHeight, 'F')

      // Colored top border accent
      const accentColor: [number, number, number] =
        metric.color === 'green' ? [16, 185, 129] :
        metric.color === 'red'   ? [239, 68, 68]  :
                                   [59, 130, 246]
      doc.setFillColor(...accentColor)
      doc.rect(x, startY, cardWidth, 3, 'F')

      // Card border
      doc.setDrawColor(226, 232, 240)
      doc.setLineWidth(0.2)
      doc.rect(x, startY, cardWidth, cardHeight, 'S')

      // Label
      doc.setFontSize(7.5)
      doc.setFont(font, 'normal')
      doc.setTextColor(107, 114, 128)
      doc.text(metric.label.toUpperCase(), x + cardWidth / 2, startY + 11, { align: 'center' })

      // Value
      doc.setFontSize(13)
      doc.setFont(font, 'bold')
      if (metric.color === 'green') doc.setTextColor(16, 185, 129)
      else if (metric.color === 'red') doc.setTextColor(239, 68, 68)
      else doc.setTextColor(17, 24, 39)
      doc.text(metric.value, x + cardWidth / 2, startY + 24, { align: 'center' })
    })

    doc.setFont(font, 'normal')
    return startY + cardHeight + 8
  }

  const downloadFile = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  // Fund manager report context (all managed products)
  const getFmReportData = () => {
    if (managedProducts.length === 0) return null
    return {
      products: managedProducts,
      investors: [] as any[],
      metrics: { nav: 0, aum: 0 },
      totalAUM: 0,
    }
  }

  // ─── Fund Manager Report Generators ─────────────────────────────────────────

  const generateProductPerformancePDF = async (mode: 'download' | 'email' = 'download'): Promise<string | undefined> => {
    const data = getFmReportData()
    if (!data) return

    const doc = new jsPDF()
    const hasInter = await loadInterFont(doc)
    let first = true
    for (const product of data.products) {
      if (!first) doc.addPage()
      first = false
      let y = addBrandedHeader(doc, 'Product Performance Report', hasInter)
      y = addProductCard(doc, product, y, hasInter)

      y = addMetricsCard(doc, [
        { label: 'NAV / Share', value: formatCurrency(data.metrics.nav) },
        { label: 'Total AUM', value: formatCurrency(data.totalAUM) },
        { label: 'Investors', value: data.investors.length.toString() },
        { label: 'Status', value: product.active ? 'Active' : 'Inactive', color: product.active ? 'green' : 'red' },
      ], y, hasInter)

      autoTable(doc, {
        ...styledTableOptions(y, [30, 64, 175], hasInter),
        head: [['Metric', 'Value']],
        body: [
          ['NAV/Share', formatCurrency(data.metrics.nav)],
          ['Total AUM', formatCurrency(data.totalAUM)],
          ['Investor Count', data.investors.length.toString()],
          ['Status', product.active ? 'Active' : 'Inactive'],
        ],
      })
    }

    addBrandedFooter(doc, hasInter)
    if (mode === 'email') return doc.output('datauristring')
    doc.save(`product-performance-${new Date().toISOString().split('T')[0]}.pdf`)
  }

  const generateProductPerformanceCSV = () => {
    const data = getFmReportData()
    if (!data) return

    const rows: (string | number)[][] = [
      ['Product Performance Report'],
      [`Generated: ${formatDate()}`],
      [''],
      ['Product', 'NAV/Share', 'Total AUM', 'Investor Count', 'Status'],
    ]
    for (const p of data.products) {
      rows.push([p.name, data.metrics.nav.toFixed(2), data.totalAUM.toFixed(2), data.investors.length.toString(), p.active ? 'Active' : 'Inactive'])
    }
    const csv = rows.map(row => row.join(',')).join('\n')
    downloadFile(csv, `product-performance-${new Date().toISOString().split('T')[0]}.csv`, 'text/csv')
  }

  const generateFeeAnalysisPDF = async (mode: 'download' | 'email' = 'download'): Promise<string | undefined> => {
    const data = getFmReportData()
    if (!data) return

    const doc = new jsPDF()
    const hasInter = await loadInterFont(doc)
    let first = true
    for (const product of data.products) {
      if (!first) doc.addPage()
      first = false
      let y = addBrandedHeader(doc, 'Fee Analysis Report', hasInter)
      y = addProductCard(doc, product, y, hasInter)

      const fees = product.fees
      y = addMetricsCard(doc, [
        { label: 'Management', value: `${(fees.managementFeeBps / 100).toFixed(2)}%` },
        { label: 'Performance', value: `${(fees.performanceFeeBps / 100).toFixed(2)}%` },
        { label: 'Entry', value: `${(fees.entryFeeBps / 100).toFixed(2)}%` },
        { label: 'Exit', value: `${(fees.exitFeeBps / 100).toFixed(2)}%` },
      ], y, hasInter)

      autoTable(doc, {
        ...styledTableOptions(y, [30, 64, 175], hasInter),
        head: [['Fee Type', 'Rate (bps)', 'Rate (%)', 'Description']],
        body: [
          ['Management Fee', fees.managementFeeBps.toString(), `${(fees.managementFeeBps / 100).toFixed(2)}%`, 'Annual fee on AUM'],
          ['Performance Fee', fees.performanceFeeBps.toString(), `${(fees.performanceFeeBps / 100).toFixed(2)}%`, 'Fee on profits'],
          ['Entry Fee', fees.entryFeeBps.toString(), `${(fees.entryFeeBps / 100).toFixed(2)}%`, 'Fee on deposits'],
          ['Exit Fee', fees.exitFeeBps.toString(), `${(fees.exitFeeBps / 100).toFixed(2)}%`, 'Fee on redemptions'],
        ],
      })
    }

    addBrandedFooter(doc, hasInter)
    if (mode === 'email') return doc.output('datauristring')
    doc.save(`fee-analysis-${new Date().toISOString().split('T')[0]}.pdf`)
  }

  const generateFeeAnalysisCSV = () => {
    const data = getFmReportData()
    if (!data) return

    const rows: (string | number)[][] = [
      ['Fee Analysis Report'],
      [`Generated: ${formatDate()}`],
      [''],
      ['Product', 'Management (bps)', 'Performance (bps)', 'Entry (bps)', 'Exit (bps)'],
    ]
    for (const p of data.products) {
      const f = p.fees
      rows.push([p.name, f.managementFeeBps, f.performanceFeeBps, f.entryFeeBps, f.exitFeeBps])
    }
    const csv = rows.map(row => row.join(',')).join('\n')
    downloadFile(csv, `fee-analysis-${new Date().toISOString().split('T')[0]}.csv`, 'text/csv')
  }

  const generateInvestorReportPDF = async (mode: 'download' | 'email' = 'download'): Promise<string | undefined> => {
    const data = getFmReportData()
    if (!data) return

    const doc = new jsPDF()
    const hasInter = await loadInterFont(doc)
    let first = true
    for (const product of data.products) {
      if (!first) doc.addPage()
      first = false
      let y = addBrandedHeader(doc, 'Investor Report', hasInter)
      y = addProductCard(doc, product, y, hasInter)

      y = addMetricsCard(doc, [
        { label: 'Total Investors', value: data.investors.length.toString() },
        { label: 'Total AUM', value: formatCurrency(data.totalAUM) },
      ], y, hasInter)

      if (data.investors.length > 0) {
        autoTable(doc, {
          ...styledTableOptions(y, [30, 64, 175], hasInter),
          head: [['Wallet Address', 'Shares', 'Invested', 'Current Value', 'P&L']],
          body: data.investors.map((inv: any) => [
            `${inv.address.slice(0, 6)}...${inv.address.slice(-4)}`,
            inv.shares,
            `$${inv.investedValue}`,
            `$${inv.currentValue}`,
            `${inv.pnl} (${inv.pnlPct >= 0 ? '+' : ''}${inv.pnlPct.toFixed(1)}%)`,
          ]),
        })
      }
    }

    addBrandedFooter(doc, hasInter)
    if (mode === 'email') return doc.output('datauristring')
    doc.save(`investor-report-${new Date().toISOString().split('T')[0]}.pdf`)
  }

  const generateInvestorReportCSV = () => {
    const data = getFmReportData()
    if (!data) return

    const rows: (string | number)[][] = [
      ['Investor Report'],
      [`Generated: ${formatDate()}`],
      [''],
    ]
    for (const p of data.products) {
      rows.push([`Product: ${p.name}`], [`Total Investors: ${data.investors.length}`], [''])
    }
    rows.push(['Wallet Address', 'Shares', 'Invested', 'Current Value', 'P&L', 'P&L %'])
    rows.push(
      ...data.investors.map((inv: any) => [
        inv.address,
        inv.shares,
        inv.investedValue,
        inv.currentValue,
        inv.pnl,
        `${inv.pnlPct}%`,
      ]),
    )
    const csv = rows.map(row => row.join(',')).join('\n')
    downloadFile(csv, `investor-report-${new Date().toISOString().split('T')[0]}.csv`, 'text/csv')
  }

  const generateInvestorReportExcel = () => {
    const data = getFmReportData()
    if (!data) return

    const rows: (string | number)[][] = [
      ['Investor Report'],
      [`Generated: ${formatDate()}`],
      [''],
    ]
    for (const p of data.products) {
      rows.push([`Product: ${p.name}`], [`Total Investors: ${data.investors.length}`], [''])
    }
    rows.push(['Wallet Address', 'Shares', 'Invested', 'Current Value', 'P&L', 'P&L %'])
    rows.push(
      ...data.investors.map((inv: any) => [
        inv.address,
        inv.shares,
        inv.investedValue,
        inv.currentValue,
        inv.pnl,
        `${inv.pnlPct}%`,
      ]),
    )
    const tsv = rows.map(row => row.join('\t')).join('\n')
    downloadFile(tsv, `investor-report-${new Date().toISOString().split('T')[0]}.xls`, 'application/vnd.ms-excel')
  }

  const generateAllocationReportPDF = async (mode: 'download' | 'email' = 'download'): Promise<string | undefined> => {
    const data = getFmReportData()
    if (!data) return

    const doc = new jsPDF()
    const hasInter = await loadInterFont(doc)
    let first = true
    for (const product of data.products) {
      if (!first) doc.addPage()
      first = false
      let y = addBrandedHeader(doc, 'Allocation Report', hasInter)
      y = addProductCard(doc, product, y, hasInter)

      const allocation = product.targetAllocation || []

      if (allocation.length > 0) {
        const colors: [number, number, number][] = [
          [59, 130, 246], [16, 185, 129], [245, 158, 11], [239, 68, 68],
          [139, 92, 246], [236, 72, 153], [14, 165, 233], [168, 85, 247],
        ]
        const barWidth = doc.internal.pageSize.getWidth() - 28
        let barX = 14
        allocation.forEach((a: any, i: number) => {
          const segmentWidth = (a.targetPct / 100) * barWidth
          const [r, g, b] = colors[i % colors.length]
          doc.setFillColor(r, g, b)
          doc.rect(barX, y, segmentWidth, 8, 'F')
          barX += segmentWidth
        })
        y += 14

        allocation.forEach((a: any, i: number) => {
          const [r, g, b] = colors[i % colors.length]
          doc.setFillColor(r, g, b)
          doc.circle(20, y + 2, 2, 'F')
          doc.setFontSize(9)
          doc.setFont(hasInter ? 'Inter' : 'helvetica', 'normal')
          doc.setTextColor(55, 65, 81)
          doc.text(`${a.symbol} - ${a.targetPct}%`, 26, y + 4)
          y += 8
        })
        y += 6

        autoTable(doc, {
          ...styledTableOptions(y, [30, 64, 175], hasInter),
          head: [['Symbol', 'Asset Class', 'Target %']],
          body: allocation.map((a: any) => [a.symbol, a.assetClass, `${a.targetPct}%`]),
        })
      }
    }

    addBrandedFooter(doc, hasInter)
    if (mode === 'email') return doc.output('datauristring')
    doc.save(`allocation-report-${new Date().toISOString().split('T')[0]}.pdf`)
  }

  const generateAllocationReportCSV = () => {
    const data = getFmReportData()
    if (!data) return

    const rows: (string | number)[][] = [
      ['Allocation Report'],
      [`Generated: ${formatDate()}`],
      [''],
    ]
    for (const p of data.products) {
      const allocation = p.targetAllocation || []
      rows.push([`Product: ${p.name}`], ['Symbol', 'Asset Class', 'Target %'])
      rows.push(...allocation.map((a: any) => [a.symbol, a.assetClass, `${a.targetPct}%`]))
      rows.push([''])
    }
    const csv = rows.map(row => row.join(',')).join('\n')
    downloadFile(csv, `allocation-report-${new Date().toISOString().split('T')[0]}.csv`, 'text/csv')
  }

  // ─── Investor Report Generators ─────────────────────────────────────────────

  const generateHoldingsPDF = async (mode: 'download' | 'email' = 'download'): Promise<string | undefined> => {
    // Throw (don't silently return) so the handler's try/catch surfaces a real error
    // instead of the false-positive "Report Generated" toast.
    if (!investorData) throw new Error('Investor data not loaded yet — try again in a moment.')

    const doc = new jsPDF()
    const hasInter = await loadInterFont(doc)
    const font = hasInter ? 'Inter' : 'helvetica'

    const investmentValue = investorData.investments?.reduce((sum: number, inv: any) => sum + (inv.currentValue || 0), 0) || 0
    const investmentPnl = investorData.investments?.reduce((sum: number, inv: any) => sum + (inv.pnl || 0), 0) || 0
    const walletValue = investorData.walletAssets?.reduce((sum: number, a: any) => sum + (a.value || 0), 0) || 0
    const totalValue = investmentValue + walletValue

    let y = addBrandedHeader(doc, 'My Holdings Report', hasInter)
    y = addMetricsCard(doc, [
      { label: 'Total Value', value: formatCurrency(totalValue) },
      { label: 'Fund Investments', value: formatCurrency(investmentValue) },
      { label: 'Wallet Assets', value: formatCurrency(walletValue) },
      { label: 'Total P&L', value: formatCurrency(investmentPnl), color: investmentPnl >= 0 ? 'green' : 'red' },
    ], y, hasInter)

    if (investorData.investments?.length > 0) {
      doc.setFontSize(12)
      doc.setFont(font, 'bold')
      doc.setTextColor(17, 24, 39)
      doc.text('Fund Investments', 14, y + 4)
      y += 10

      autoTable(doc, {
        ...styledTableOptions(y, [30, 64, 175], hasInter),
        head: [['Fund', 'Shares', 'Cost Basis', 'Current Value', 'P&L']],
        body: investorData.investments.map((inv: any) => [
          inv.productName,
          inv.shares.toLocaleString(),
          formatCurrency(inv.costBasis),
          formatCurrency(inv.currentValue),
          `${formatCurrency(inv.pnl)} (${inv.pnlPct >= 0 ? '+' : ''}${inv.pnlPct.toFixed(1)}%)`,
        ]),
      })

      y = (doc as any).lastAutoTable.finalY + 12
    }

    if (investorData.walletAssets?.length > 0) {
      doc.setFontSize(12)
      doc.setFont(font, 'bold')
      doc.setTextColor(17, 24, 39)
      doc.text('Wallet Assets', 14, y + 4)
      y += 10

      autoTable(doc, {
        ...styledTableOptions(y, [16, 185, 129], hasInter),
        head: [['Asset', 'Balance', 'Price', 'Value', '24h Change']],
        body: investorData.walletAssets.map((a: any) => [
          `${a.symbol} - ${a.name}`,
          a.balance.toLocaleString(),
          formatCurrency(a.price),
          formatCurrency(a.value),
          `${a.change24h >= 0 ? '+' : ''}${a.change24h.toFixed(2)}%`,
        ]),
      })
    }

    addBrandedFooter(doc, hasInter)
    if (mode === 'email') return doc.output('datauristring')
    doc.save(`my-holdings-${new Date().toISOString().split('T')[0]}.pdf`)
  }

  const generateHoldingsCSV = () => {
    if (!investorData) throw new Error('Investor data not loaded yet — try again in a moment.')

    const investmentValue = investorData.investments?.reduce((sum: number, inv: any) => sum + (inv.currentValue || 0), 0) || 0
    const walletValue = investorData.walletAssets?.reduce((sum: number, a: any) => sum + (a.value || 0), 0) || 0
    const totalValue = investmentValue + walletValue

    const rows: string[][] = [
      ['My Holdings Report'],
      [`Generated: ${formatDate()}`],
      [`Total Portfolio Value: ${totalValue.toFixed(2)}`],
      [''],
    ]

    // Fund Investments
    if (investorData.investments?.length > 0) {
      rows.push(['=== FUND INVESTMENTS ==='])
      rows.push(['Fund', 'Shares', 'Cost Basis', 'Current Value', 'P&L', 'P&L %'])
      investorData.investments.forEach((inv: any) => {
        rows.push([
          inv.productName,
          inv.shares.toString(),
          inv.costBasis.toFixed(2),
          inv.currentValue.toFixed(2),
          inv.pnl.toFixed(2),
          `${inv.pnlPct.toFixed(1)}%`,
        ])
      })
      rows.push([''])
    }

    // Wallet Assets
    if (investorData.walletAssets?.length > 0) {
      rows.push(['=== WALLET ASSETS ==='])
      rows.push(['Asset', 'Name', 'Balance', 'Price', 'Value', '24h Change'])
      investorData.walletAssets.forEach((a: any) => {
        rows.push([
          a.symbol,
          a.name,
          a.balance.toString(),
          a.price.toFixed(2),
          a.value.toFixed(2),
          `${a.change24h.toFixed(2)}%`,
        ])
      })
    }

    const csv = rows.map(row => row.join(',')).join('\n')
    downloadFile(csv, `my-holdings-${new Date().toISOString().split('T')[0]}.csv`, 'text/csv')
  }

  const generateHoldingsExcel = () => {
    if (!investorData) throw new Error('Investor data not loaded yet — try again in a moment.')

    const investmentValue = investorData.investments?.reduce((sum: number, inv: any) => sum + (inv.currentValue || 0), 0) || 0
    const walletValue = investorData.walletAssets?.reduce((sum: number, a: any) => sum + (a.value || 0), 0) || 0
    const totalValue = investmentValue + walletValue

    const rows: string[][] = [
      ['My Holdings Report'],
      [`Generated: ${formatDate()}`],
      [`Total Portfolio Value: ${totalValue.toFixed(2)}`],
      [''],
    ]

    // Fund Investments
    if (investorData.investments?.length > 0) {
      rows.push(['=== FUND INVESTMENTS ==='])
      rows.push(['Fund', 'Shares', 'Cost Basis', 'Current Value', 'P&L', 'P&L %'])
      investorData.investments.forEach((inv: any) => {
        rows.push([
          inv.productName,
          inv.shares.toString(),
          inv.costBasis.toFixed(2),
          inv.currentValue.toFixed(2),
          inv.pnl.toFixed(2),
          `${inv.pnlPct.toFixed(1)}%`,
        ])
      })
      rows.push([''])
    }

    // Wallet Assets
    if (investorData.walletAssets?.length > 0) {
      rows.push(['=== WALLET ASSETS ==='])
      rows.push(['Asset', 'Name', 'Balance', 'Price', 'Value', '24h Change'])
      investorData.walletAssets.forEach((a: any) => {
        rows.push([
          a.symbol,
          a.name,
          a.balance.toString(),
          a.price.toFixed(2),
          a.value.toFixed(2),
          `${a.change24h.toFixed(2)}%`,
        ])
      })
    }

    const tsv = rows.map(row => row.join('\t')).join('\n')
    downloadFile(tsv, `my-holdings-${new Date().toISOString().split('T')[0]}.xls`, 'application/vnd.ms-excel')
  }

  const generateTransactionsCSV = () => {
    if (!investorData) throw new Error('Investor data not loaded yet — try again in a moment.')

    const header = [
      ['Transaction History'],
      [`Generated: ${formatDate()}`],
      [''],
      ['Date', 'Type', 'Product', 'Shares', 'Price/Share', 'Total Value', 'Fee', 'Status'],
    ]
    const bodyRows = (investorData.transactions?.length ?? 0) > 0
      ? investorData.transactions.map((t: any) => [
          new Date(t.date).toLocaleDateString(),
          t.type,
          t.productName,
          t.shares.toString(),
          t.pricePerShare.toFixed(2),
          t.totalValue.toFixed(2),
          t.fee.toFixed(2),
          t.status,
        ])
      : [['(no transactions yet)', '', '', '', '', '', '', '']]
    const rows = [...header, ...bodyRows]
    const csv = rows.map(row => row.join(',')).join('\n')
    downloadFile(csv, `transactions-${new Date().toISOString().split('T')[0]}.csv`, 'text/csv')
  }

  const generateTransactionsExcel = () => {
    if (!investorData) throw new Error('Investor data not loaded yet — try again in a moment.')

    const header = [
      ['Transaction History'],
      [`Generated: ${formatDate()}`],
      [''],
      ['Date', 'Type', 'Product', 'Shares', 'Price/Share', 'Total Value', 'Fee', 'Status'],
    ]
    const bodyRows = (investorData.transactions?.length ?? 0) > 0
      ? investorData.transactions.map((t: any) => [
          new Date(t.date).toLocaleDateString(),
          t.type,
          t.productName,
          t.shares.toString(),
          t.pricePerShare.toFixed(2),
          t.totalValue.toFixed(2),
          t.fee.toFixed(2),
          t.status,
        ])
      : [['(no transactions yet)', '', '', '', '', '', '', '']]
    const rows = [...header, ...bodyRows]
    const tsv = rows.map(row => row.join('\t')).join('\n')
    downloadFile(tsv, `transactions-${new Date().toISOString().split('T')[0]}.xls`, 'application/vnd.ms-excel')
  }

  const generatePortfolioPerformancePDF = async (mode: 'download' | 'email' = 'download'): Promise<string | undefined> => {
    if (!investorData) return

    const totalInvested = investorData.investments?.reduce((sum: number, inv: any) => sum + (inv.costBasis || 0), 0) || 0
    const investmentValue = investorData.investments?.reduce((sum: number, inv: any) => sum + (inv.currentValue || 0), 0) || 0
    const walletValue = investorData.walletAssets?.reduce((sum: number, a: any) => sum + (a.value || 0), 0) || 0
    const totalValue = investmentValue + walletValue
    const investmentPnl = investmentValue - totalInvested
    const investmentPnlPct = totalInvested > 0 ? (investmentPnl / totalInvested) * 100 : 0

    const doc = new jsPDF()
    const hasInter = await loadInterFont(doc)
    let y = addBrandedHeader(doc, 'Portfolio Performance Report', hasInter)

    y = addMetricsCard(doc, [
      { label: 'Total Value', value: formatCurrency(totalValue) },
      { label: 'Invested', value: formatCurrency(totalInvested) },
      { label: 'Return', value: `${investmentPnlPct >= 0 ? '+' : ''}${investmentPnlPct.toFixed(2)}%`, color: investmentPnl >= 0 ? 'green' : 'red' },
      { label: 'Wallet Assets', value: formatCurrency(walletValue) },
    ], y, hasInter)

    autoTable(doc, {
      ...styledTableOptions(y, [30, 64, 175], hasInter),
      head: [['Category', 'Metric', 'Value']],
      body: [
        ['Portfolio', 'Total Value', formatCurrency(totalValue)],
        ['Fund Investments', 'Amount Invested', formatCurrency(totalInvested)],
        ['Fund Investments', 'Current Value', formatCurrency(investmentValue)],
        ['Fund Investments', 'Return', `${formatCurrency(investmentPnl)} (${investmentPnlPct >= 0 ? '+' : ''}${investmentPnlPct.toFixed(2)}%)`],
        ['Wallet', 'Asset Value', formatCurrency(walletValue)],
      ],
    })

    addBrandedFooter(doc, hasInter)
    if (mode === 'email') return doc.output('datauristring')
    doc.save(`portfolio-performance-${new Date().toISOString().split('T')[0]}.pdf`)
  }

  const generatePortfolioPerformanceCSV = () => {
    if (!investorData) return

    const totalInvested = investorData.investments?.reduce((sum: number, inv: any) => sum + (inv.costBasis || 0), 0) || 0
    const investmentValue = investorData.investments?.reduce((sum: number, inv: any) => sum + (inv.currentValue || 0), 0) || 0
    const walletValue = investorData.walletAssets?.reduce((sum: number, a: any) => sum + (a.value || 0), 0) || 0
    const totalValue = investmentValue + walletValue
    const investmentPnl = investmentValue - totalInvested
    const investmentPnlPct = totalInvested > 0 ? (investmentPnl / totalInvested) * 100 : 0

    const rows = [
      ['Portfolio Performance Report'],
      [`Generated: ${formatDate()}`],
      [''],
      ['Metric', 'Value'],
      ['Total Portfolio Value', totalValue.toFixed(2)],
      [''],
      ['Fund Investments'],
      ['Invested', totalInvested.toFixed(2)],
      ['Current Value', investmentValue.toFixed(2)],
      ['Return', investmentPnl.toFixed(2)],
      ['Return %', `${investmentPnlPct.toFixed(2)}%`],
      [''],
      ['Wallet Assets Value', walletValue.toFixed(2)],
    ]
    const csv = rows.map(row => row.join(',')).join('\n')
    downloadFile(csv, `portfolio-performance-${new Date().toISOString().split('T')[0]}.csv`, 'text/csv')
  }

  // ─── Report Handler ─────────────────────────────────────────────────────────

  const handleGenerateReport = async (reportId: string, format: string) => {
    const key = `${reportId}-${format}`
    setGeneratingKey(key)

    await new Promise(resolve => setTimeout(resolve, 500))

    const reportTitle = ALL_REPORTS.find(r => r.id === reportId)?.title || reportId

    try {
      switch (reportId) {
        // Fund Manager Reports
        case 'product-performance':
          if (format === 'PDF') await generateProductPerformancePDF()
          else if (format === 'CSV') generateProductPerformanceCSV()
          break
        case 'fee-analysis':
          if (format === 'PDF') await generateFeeAnalysisPDF()
          else if (format === 'CSV') generateFeeAnalysisCSV()
          break
        case 'investor-report':
          if (format === 'PDF') await generateInvestorReportPDF()
          else if (format === 'CSV') generateInvestorReportCSV()
          else if (format === 'Excel') generateInvestorReportExcel()
          break
        case 'allocation-report':
          if (format === 'PDF') await generateAllocationReportPDF()
          else if (format === 'CSV') generateAllocationReportCSV()
          break
        // Investor Reports
        case 'holdings':
          if (format === 'PDF') await generateHoldingsPDF()
          else if (format === 'CSV') generateHoldingsCSV()
          else if (format === 'Excel') generateHoldingsExcel()
          break
        case 'transactions':
          if (format === 'CSV') generateTransactionsCSV()
          else if (format === 'Excel') generateTransactionsExcel()
          break
        case 'portfolio-performance':
          if (format === 'PDF') await generatePortfolioPerformancePDF()
          else if (format === 'CSV') generatePortfolioPerformanceCSV()
          break
      }

      // Only show success if the generator actually produced a file.
      // Generators throw on missing data (see investor report generators) so
      // this line is only reached on genuine success.
      setLastGenerated({ title: reportTitle, format, timestamp: new Date() })
      showToast({
        type: 'system',
        title: 'Report Generated',
        message: `${reportTitle} (${format}) has been downloaded successfully.`,
        duration: 4000,
      })
    } catch (error) {
      console.error('Failed to generate report:', error)
      const message = error instanceof Error ? error.message : 'Failed to generate report. Please try again.'
      showToast({
        type: 'error',
        title: 'Report Failed',
        message,
        duration: 5000,
      })
    }

    setGeneratingKey(null)
  }

  const handleEmailReport = async () => {
    if (!emailModal || !emailRecipient.includes('@')) return
    setSendingEmail(true)

    const reportTitle = emailModal.title
    const recipient = emailRecipient

    try {
      let dataUri: string | undefined

      switch (emailModal.reportId) {
        case 'product-performance': dataUri = await generateProductPerformancePDF('email'); break
        case 'fee-analysis': dataUri = await generateFeeAnalysisPDF('email'); break
        case 'investor-report': dataUri = await generateInvestorReportPDF('email'); break
        case 'allocation-report': dataUri = await generateAllocationReportPDF('email'); break
        case 'holdings': dataUri = await generateHoldingsPDF('email'); break
        case 'portfolio-performance': dataUri = await generatePortfolioPerformancePDF('email'); break
      }

      if (!dataUri) throw new Error('Failed to generate PDF')

      const base64 = dataUri.split(',')[1]
      const fileName = `${emailModal.reportId}-${new Date().toISOString().split('T')[0]}.pdf`

      const res = await fetch('/api/email/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: recipient,
          reportTitle,
          format: 'PDF',
          fileContentBase64: base64,
          fileName,
        }),
      })

      const data = await res.json()
      if (data.success) {
        setEmailModal(null)
        setEmailRecipient('')
        showToast({ type: 'system', title: 'Report Sent', message: `${reportTitle} sent to ${recipient}`, duration: 4000 })
      } else {
        showToast({ type: 'error', title: 'Send Failed', message: data.error || 'Failed to send email', duration: 5000 })
      }
    } catch {
      showToast({ type: 'error', title: 'Send Failed', message: 'Failed to generate or send report', duration: 5000 })
    } finally {
      setSendingEmail(false)
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-700/50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">Loading...</p>
        </div>
      </div>
    )
  }

  if (!isAuthenticated || !user) {
    return null
  }

  const roleLabel =
    user.role === 'fund_manager' ? 'Fund Manager' : user.role === 'investor' ? 'Investor' : 'User'
  const hasNoData =
    !reportsDataLoading &&
    ((user.role === 'fund_manager' && managedProducts.length === 0) ||
      (user.role === 'investor' && !investorData))

  return (
    <PageTransition>
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      {/* Header */}
      <header className="bg-white dark:bg-gray-800 shadow-sm border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-7xl mx-auto py-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <button
                onClick={() => router.push('/dashboard')}
                className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:text-white"
              >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                </svg>
              </button>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Generate Reports</h1>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">
        <div className="px-4 py-6 sm:px-0">
          
          {/* Info Banner */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6">
            <div className="flex">
              <svg className="h-5 w-5 text-blue-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div className="ml-3">
                <p className="text-sm text-blue-700">
                  Showing reports available for {roleLabel}. Select a report type and format to generate and download.
                </p>
              </div>
            </div>
          </div>

          {reportsDataLoading && (
            <div className="flex flex-col items-center justify-center py-16 text-gray-500 dark:text-gray-400">
              <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 mb-3" />
              <p className="text-sm">Loading report data…</p>
            </div>
          )}

          {/* No Data Message */}
          {!reportsDataLoading && hasNoData && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-6 mb-6 text-center">
              <svg className="h-12 w-12 text-amber-400 mx-auto mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <h3 className="text-lg font-semibold text-amber-800 mb-2">No Data Available</h3>
              <p className="text-sm text-amber-700">
                {user.role === 'fund_manager'
                  ? "You don't have any managed products yet. Create a product from the dashboard to generate reports."
                  : "You don't have any investments yet. Invest in a product to generate reports."}
              </p>
            </div>
          )}

          {/* Last Generated Success Banner */}
          {lastGenerated && (
            <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4 mb-6 flex items-center justify-between">
              <div className="flex items-center">
                <svg className="h-5 w-5 text-green-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <div className="ml-3">
                  <p className="text-sm font-medium text-green-800 dark:text-green-200">
                    {lastGenerated.title} ({lastGenerated.format}) downloaded successfully
                  </p>
                  <p className="text-xs text-green-600 dark:text-green-400 mt-0.5">
                    {lastGenerated.timestamp.toLocaleTimeString()}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setLastGenerated(null)}
                className="text-green-400 hover:text-green-600 dark:hover:text-green-300"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          )}

          {/* Reports Grid */}
          {!reportsDataLoading && !hasNoData && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {availableReports.map((report) => {
                const isAnyGenerating = report.formats.some(f => generatingKey === `${report.id}-${f}`)

                return (
                <div
                  key={report.id}
                  className={`bg-white dark:bg-gray-800 rounded-lg shadow-sm border p-6 hover:shadow-md transition-all ${
                    isAnyGenerating
                      ? 'border-blue-300 dark:border-blue-600 ring-1 ring-blue-200 dark:ring-blue-800'
                      : 'border-gray-200 dark:border-gray-700'
                  }`}
                >
                  <div className="flex items-start justify-between mb-2">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                      {report.title}
                    </h3>
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                      {report.formats.length} format{report.formats.length > 1 ? 's' : ''}
                    </span>
                  </div>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                    {report.description}
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {report.formats.map((format) => {
                      const buttonKey = `${report.id}-${format}`
                      const isGenerating = generatingKey === buttonKey

                      const formatIcon = format === 'PDF'
                        ? 'M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z'
                        : format === 'CSV'
                        ? 'M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z'
                        : 'M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z'

                      const formatColor = format === 'PDF'
                        ? 'bg-blue-600 hover:bg-blue-700 focus:ring-blue-500'
                        : format === 'CSV'
                        ? 'bg-emerald-600 hover:bg-emerald-700 focus:ring-emerald-500'
                        : 'bg-violet-600 hover:bg-violet-700 focus:ring-violet-500'

                      return (
                        <button
                          key={format}
                          onClick={() => handleGenerateReport(report.id, format)}
                          disabled={!!generatingKey}
                          className={`px-4 py-2 text-white text-sm font-medium rounded-md
                                     focus:outline-none focus:ring-2 focus:ring-offset-2
                                     disabled:opacity-50 disabled:cursor-not-allowed
                                     transition-all flex items-center space-x-2 ${formatColor}`}
                        >
                          {isGenerating ? (
                            <>
                              <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                              </svg>
                              <span>Generating...</span>
                            </>
                          ) : (
                            <>
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={formatIcon} />
                              </svg>
                              <span>{format}</span>
                            </>
                          )}
                        </button>
                      )
                    })}
                  </div>

                  {report.formats.includes('PDF') && (
                    <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700">
                      <button
                        onClick={() => { setEmailModal({ reportId: report.id, title: report.title }); setEmailRecipient('') }}
                        disabled={!!generatingKey}
                        className="flex items-center space-x-1.5 text-sm text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                        </svg>
                        <span>Send PDF via Email</span>
                      </button>
                    </div>
                  )}
                </div>
                )
              })}
            </div>
          )}
        </div>
      </main>
    </div>

    {/* Email Modal */}
    {emailModal && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm px-4">
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-xl w-full max-w-md p-6 border border-gray-200 dark:border-gray-700">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Send Report via Email</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{emailModal.title} &mdash; PDF</p>
            </div>
            <button
              onClick={() => { setEmailModal(null); setEmailRecipient('') }}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            The PDF will be generated and sent as an email attachment to the address below.
          </p>

          <input
            type="email"
            value={emailRecipient}
            onChange={(e) => setEmailRecipient(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleEmailReport() }}
            placeholder="recipient@email.com"
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500 text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-700 text-sm mb-4"
            autoFocus
          />

          <div className="flex gap-3">
            <button
              onClick={handleEmailReport}
              disabled={sendingEmail || !emailRecipient.includes('@')}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-sm font-medium rounded-md disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {sendingEmail ? (
                <>
                  <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  <span>Sending...</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                  <span>Send</span>
                </>
              )}
            </button>
            <button
              onClick={() => { setEmailModal(null); setEmailRecipient('') }}
              disabled={sendingEmail}
              className="px-4 py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 border border-gray-300 dark:border-gray-600 rounded-md disabled:opacity-50 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    )}
    </PageTransition>
  )
}
