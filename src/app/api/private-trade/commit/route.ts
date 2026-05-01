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
const MAX_EXPIRY_WINDOW = 256n

/**
 * POST /api/private-trade/commit
 *
 * Validates commit parameters server-side before the browser wallet signs.
 * Does NOT submit the transaction — the browser wallet does that so the
 * private key never touches the server.
 *
 * Body: { commitment: string, fundId: string, comptroller?: string, expiryBlocks?: number }
 * Returns: { commitment, fundId, comptroller, expireBlock, currentBlock }
 */
export async function POST(request: NextRequest) {
  try {
    // Re-verify the JWT and check the role from the token payload — do NOT
    // trust the x-user-role header (which the top-level middleware only
    // overwrites for routes in ROUTE_PERMISSIONS; /api/private-trade/* is
    // not one of them, so the header is attacker-controlled here).
    const auth = await requireRoleFromJwt(request, ['fund_manager'])
    if (auth instanceof NextResponse) return auth
    const user = auth

    const body = await request.json()
    const { commitment, fundId, expiryBlocks = 200 } = body
    const comptroller = body.comptroller ?? PRIVATE_TRADE_ADDRESSES.comptroller

    // Validate required fields
    if (!commitment || !fundId) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Missing required fields: commitment, fundId' },
        { status: 400 },
      )
    }

    // Validate commitment is a valid bytes32
    if (!/^0x[0-9a-fA-F]{64}$/.test(commitment)) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'commitment must be a 0x-prefixed 32-byte hex string' },
        { status: 400 },
      )
    }

    // Validate expiry window (MAX_EXPIRY_WINDOW = 256 blocks on PTM)
    const expiryBlocksN = BigInt(expiryBlocks)
    if (expiryBlocksN <= 0n || expiryBlocksN > MAX_EXPIRY_WINDOW) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: `expiryBlocks must be between 1 and ${MAX_EXPIRY_WINDOW}` },
        { status: 400 },
      )
    }

    // Fetch current block from Sepolia
    const provider = getSharedProvider(SEPOLIA_RPC)
    const currentBlock = await retryRpcCall(
      () => provider.getBlockNumber(),
      { label: 'getBlockNumber' },
    )
    const expireBlock = BigInt(currentBlock) + expiryBlocksN

    // Check commitment doesn't already exist on-chain
    const ptm = new ethers.Contract(
      PRIVATE_TRADE_ADDRESSES.privateTradeManager,
      PRIVATE_TRADE_MANAGER_ABI,
      provider,
    )
    const existing = await retryRpcCall(
      () => ptm.commitments(commitment),
      { label: 'checkExistingCommitment' },
    )
    if (existing.manager !== ethers.ZeroAddress) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Commitment already exists on-chain' },
        { status: 409 },
      )
    }

    return NextResponse.json<ApiResponse<object>>({
      success: true,
      data: {
        commitment,
        fundId: fundId.toString(),
        comptroller,
        expireBlock: expireBlock.toString(),
        currentBlock,
      },
      message: 'Commitment parameters validated — ready to sign and submit',
    })
  } catch (error) {
    console.error('[POST /api/private-trade/commit]', error)
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 },
    )
  }
}

export async function OPTIONS(request: NextRequest) {
  const headers = corsPreflightHeaders(request, { methods: 'POST, OPTIONS' })
  if (!headers) {
    return new NextResponse(null, { status: 403 })
  }
  return new NextResponse(null, { status: 204, headers })
}