import { NextRequest, NextResponse } from 'next/server'
import { requireRoleFromJwt, corsPreflightHeaders } from '@/lib/apiAuth'
import { ApiResponse } from '@/types'
import { ethers } from 'ethers'
import { getSharedProvider, retryRpcCall } from '@/lib/rpcProvider'
import { PRIVATE_TRADE_MANAGER_ABI, PRIVATE_TRADE_ADDRESSES } from '@/lib/privateTrade'

const SEPOLIA_RPC =
  process.env.PRODUCT_CHAIN_RPC_URL ||
  process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL ||
  ''

/**
 * GET /api/private-trade/status?commitment=0x...
 *
 * Returns the on-chain CommitmentState for a given commitment hash,
 * plus human-readable lifecycle status.
 */
export async function GET(request: NextRequest) {
  try {
    // Re-verify JWT directly — the x-user-role header is not safe for routes
    // outside ROUTE_PERMISSIONS (see apiAuth.ts rationale).
    // Investors can also query lifecycle state of a commitment hash (it's
    // public info once the commit tx is mined), so both roles are allowed.
    const auth = await requireRoleFromJwt(request, ['fund_manager', 'investor'])
    if (auth instanceof NextResponse) return auth

    const { searchParams } = new URL(request.url)
    const commitment = searchParams.get('commitment')

    if (!commitment || !/^0x[0-9a-fA-F]{64}$/.test(commitment)) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'commitment query param must be a valid bytes32 hex string' },
        { status: 400 },
      )
    }

    const provider = getSharedProvider(SEPOLIA_RPC)
    const currentBlock = await retryRpcCall(() => provider.getBlockNumber(), { label: 'getBlockNumber' })

    const ptm = new ethers.Contract(
      PRIVATE_TRADE_ADDRESSES.privateTradeManager,
      PRIVATE_TRADE_MANAGER_ABI,
      provider,
    )

    const state = await retryRpcCall(
      () => ptm.commitments(commitment),
      { label: 'getCommitmentState' },
    )

    if (state.manager === ethers.ZeroAddress) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Commitment not found on-chain' },
        { status: 404 },
      )
    }

    // Derive human-readable lifecycle status
    let lifecycleStatus: 'committed' | 'executable' | 'expired' | 'executed' | 'revealable' | 'revealed'
    if (state.revealed) {
      lifecycleStatus = 'revealed'
    } else if (state.spent) {
      lifecycleStatus = BigInt(currentBlock) >= state.revealBlock ? 'revealable' : 'executed'
    } else if (BigInt(currentBlock) > state.expireBlock) {
      lifecycleStatus = 'expired'
    } else {
      lifecycleStatus = BigInt(currentBlock) <= state.expireBlock ? 'executable' : 'committed'
    }

    return NextResponse.json<ApiResponse<object>>({
      success: true,
      data: {
        commitment,
        manager:         state.manager,
        comptroller:     state.comptroller,
        fundId:          state.fundId.toString(),
        committedAt:     state.committedAt.toString(),
        expireBlock:     state.expireBlock.toString(),
        revealBlock:     state.revealBlock.toString(),
        spent:           state.spent,
        revealed:        state.revealed,
        currentBlock,
        lifecycleStatus,
        blocksUntilExpiry: state.spent ? null : Math.max(0, Number(state.expireBlock) - currentBlock),
        blocksUntilReveal: state.spent && !state.revealed
          ? Math.max(0, Number(state.revealBlock) - currentBlock)
          : null,
      },
    })
  } catch (error) {
    console.error('[GET /api/private-trade/status]', error)
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 },
    )
  }
}

export async function OPTIONS(request: NextRequest) {
  const headers = corsPreflightHeaders(request, { methods: 'GET, OPTIONS' })
  if (!headers) {
    return new NextResponse(null, { status: 403 })
  }
  return new NextResponse(null, { status: 204, headers })
}