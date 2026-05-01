/**
 * GET /api/products/[vaultAddress]/investors
 *
 * Returns all current investors for a fund by scanning Comptroller Deposit/Redeem
 * events and reading live share balances from the Vault.
 *
 * Response:
 *   { investors: InvestorRow[] }
 *
 * InvestorRow:
 *   address        – wallet address
 *   shares         – formatted share balance (18-decimal)
 *   investedValue  – net amount deposited in denomination asset (deposits − redeems)
 *   currentValue   – current share value in denomination asset
 *   pnl            – currentValue − investedValue
 *   pnlPct         – pnl / investedValue × 100 (0 if investedValue is 0)
 */

import { NextRequest, NextResponse } from 'next/server'
import { ethers } from 'ethers'
import { getSharedProvider, retryRpcCall } from '@/lib/rpcProvider'
import { getFundByVault } from '@/lib/onChainRegistry'

const RPC_URL =
  process.env.PRODUCT_CHAIN_RPC_URL ||
  ''

// Public Sepolia RPC for event scanning (avoids Alchemy eth_getLogs range limits)
const PUBLIC_RPC = 'https://ethereum-sepolia-rpc.publicnode.com'

const COMPTROLLER_ABI = [
  'function denominationAsset() view returns (address)',
  'function getShareBalance(address investor) view returns (uint256)',
  'function getInvestorValue(address investor) view returns (uint256)',
  'event Deposit(address indexed investor, address indexed asset, uint256 amount, uint256 shares)',
  'event Redeem(address indexed investor, uint256 shares, uint256 amount)',
]

const ERC20_ABI = [
  'function decimals() view returns (uint8)',
]

function fmt(raw: bigint, decimals: number, maxDp = 2): string {
  const formatted = ethers.formatUnits(raw, decimals)
  const n = parseFloat(formatted)
  return n.toLocaleString('en-US', { minimumFractionDigits: maxDp, maximumFractionDigits: maxDp })
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ vaultAddress: string }> },
): Promise<NextResponse> {
  const { vaultAddress } = await params

  const fund = await getFundByVault(vaultAddress)
  if (!fund) {
    return NextResponse.json({ error: 'Fund not found in on-chain registry' }, { status: 404 })
  }

  const { comptrollerAddress, denominationAsset } = fund

  try {
    // Use public RPC for event scanning; paid RPC for balance reads
    const eventProvider = new ethers.JsonRpcProvider(PUBLIC_RPC, undefined, { staticNetwork: true })
    const readProvider = getSharedProvider(RPC_URL)

    const comptrollerEvents = new ethers.Contract(comptrollerAddress, COMPTROLLER_ABI, eventProvider)
    const comptrollerRead   = new ethers.Contract(comptrollerAddress, COMPTROLLER_ABI, readProvider)
    const denomToken        = new ethers.Contract(denominationAsset, ERC20_ABI, readProvider)

    // Scan last 200 000 blocks (covers ~4 weeks on Sepolia)
    const latestBlock = await retryRpcCall(() => readProvider.getBlockNumber())
    const fromBlock = Math.max(0, latestBlock - 200_000)

    // Query Deposit and Redeem events in parallel
    const [depositLogs, redeemLogs, denomDecimals] = await Promise.all([
      retryRpcCall(() => comptrollerEvents.queryFilter(comptrollerEvents.filters.Deposit(), fromBlock, 'latest')) as Promise<ethers.EventLog[]>,
      retryRpcCall(() => comptrollerEvents.queryFilter(comptrollerEvents.filters.Redeem(), fromBlock, 'latest')) as Promise<ethers.EventLog[]>,
      retryRpcCall(() => denomToken.decimals()) as Promise<bigint>,
    ])

    const decimals = Number(denomDecimals)

    // Build net-deposited map per investor
    const netDeposited = new Map<string, bigint>()

    for (const log of depositLogs) {
      const investor = log.args[0] as string
      const amount   = log.args[2] as bigint
      netDeposited.set(investor, (netDeposited.get(investor) ?? 0n) + amount)
    }
    for (const log of redeemLogs) {
      const investor = log.args[0] as string
      const amount   = log.args[2] as bigint
      netDeposited.set(investor, (netDeposited.get(investor) ?? 0n) - amount)
    }

    if (netDeposited.size === 0) {
      return NextResponse.json({ investors: [] })
    }

    // Read live share balances and current values in parallel
    const addresses = [...netDeposited.keys()]
    const rows = await Promise.all(
      addresses.map(async (addr) => {
        const [sharesBig, currentValueBig] = await Promise.all([
          retryRpcCall(() => comptrollerRead.getShareBalance(addr)) as Promise<bigint>,
          retryRpcCall(() => comptrollerRead.getInvestorValue(addr)) as Promise<bigint>,
        ])
        return { addr, sharesBig, currentValueBig }
      }),
    )

    const investors = rows
      .filter(r => r.sharesBig > 0n)
      .map(({ addr, sharesBig, currentValueBig }) => {
        const invested    = netDeposited.get(addr) ?? 0n
        const pnlBig      = currentValueBig - invested
        const pnlPct      = invested > 0n
          ? Number((pnlBig * 10000n) / invested) / 100
          : 0

        return {
          address:        addr,
          shares:         parseFloat(ethers.formatUnits(sharesBig, 18)).toFixed(6),
          investedValue:  fmt(invested < 0n ? 0n : invested, decimals),
          currentValue:   fmt(currentValueBig, decimals),
          pnl:            pnlBig < 0n ? '-' + fmt(-pnlBig, decimals) : fmt(pnlBig, decimals),
          pnlPct:         pnlBig < 0n ? -Math.abs(pnlPct) : pnlPct,
        }
      })

    return NextResponse.json({ investors })
  } catch (err) {
    console.error('[GET investors] Error:', err)
    return NextResponse.json({ error: 'Failed to fetch investors' }, { status: 500 })
  }
}
