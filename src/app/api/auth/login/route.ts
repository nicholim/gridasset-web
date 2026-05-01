import { NextRequest, NextResponse } from 'next/server'
import { AuthService } from '@/services/auth'
import { LoginCredentials, ApiResponse, AuthToken } from '@/types'
import { generateSecurePassword } from '@/utils/password'
import { ethers } from 'ethers'

const LOCAL_RPC = process.env.PRODUCT_CHAIN_RPC_URL || ''

interface ContractLoginPayload {
  type: 'contract'
  address: string
  message: string
  signature: string
  contractAddress?: string
}

/**
 * POST /api/auth/login
 * Authenticate user with email and password
 */
export async function POST(request: NextRequest) {
  try {
    // Initialize auth service if not already done/ for in-memory testing purpose
    await AuthService.initializeAuthService()
    
    const body = await request.json() as LoginCredentials
    
    // Validate request body
    if (!body.email || !body.password) {
      return NextResponse.json<ApiResponse<null>>({
        success: false,
        error: 'Email and password are required'
      }, { status: 400 })
    }
    
    // If payload indicates contract-based authentication, handle separately
    let authToken: AuthToken

    if ((body as any).type === 'contract') {
      authToken = await authenticateWithContract(body as unknown as ContractLoginPayload)
    } else {
      // Authenticate user with email/password
      authToken = await AuthService.authenticate(body)
    }
    
    // Create response with secure cookie
    const response = NextResponse.json<ApiResponse<AuthToken>>({
      success: true,
      data: authToken,
      message: 'Login successful'
    })
    
    // Set secure HTTP-only cookie for token
    response.cookies.set('auth-token', authToken.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 24 * 60 * 60, // 24 hours
      path: '/'
    })
    
    return response
    
  } catch (error) {
    console.error('Login error:', error)
    
    const errorMessage = error instanceof Error ? error.message : 'Authentication failed'
    
    return NextResponse.json<ApiResponse<null>>({
      success: false,
      error: errorMessage
    }, { status: 401 })
  }
}

/**
 * OPTIONS /api/auth/login
 * Handle CORS preflight requests
 */
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  })
}

/**
 * Authenticate using a signed message from a wallet (Anvil/local)
 * - Verifies signature recovers the provided address
 * - Optionally checks on-chain balance at `contractAddress` (ERC-20 `balanceOf`)
 * - Creates or reuses an in-memory user for the address and returns an AuthToken
 */
async function authenticateWithContract(payload: ContractLoginPayload): Promise<AuthToken> {
  const { address, message, signature, contractAddress } = payload

  if (!address || !message || !signature) {
    throw new Error('address, message and signature are required for contract authentication')
  }

  if (!ethers.isAddress(address)) {
    throw new Error('Invalid Ethereum address')
  }

  // Recover address from signature
  let recovered: string
  try {
    recovered = ethers.verifyMessage(message, signature)
  } catch (err) {
    throw new Error('Failed to verify signature')
  }

  if (recovered.toLowerCase() !== address.toLowerCase()) {
    throw new Error('Signature does not match address')
  }

  // Optional on-chain check: verify the address has a non-zero balanceOf at the provided contract
  if (contractAddress) {
    if (!ethers.isAddress(contractAddress)) {
      throw new Error('Invalid contractAddress')
    }

    const provider = new ethers.JsonRpcProvider(LOCAL_RPC)
    const erc20 = new ethers.Contract(contractAddress, ['function balanceOf(address) view returns (uint256)'], provider)

    try {
      const balance = await erc20.balanceOf(address)
      const bn = BigInt(balance.toString())
      if (bn === BigInt(0)) {
        throw new Error('On-chain check failed: address has zero balance at contract')
      }
    } catch (err) {
      throw new Error('On-chain contract check failed')
    }
  }

  // Create or reuse in-memory user record keyed by address
  const email = `${address.toLowerCase()}@wallet.local`
  let user = await AuthService.getUserByEmail(email)
  let password: string

  if (!user) {
    // Generate a secure password for the account (not exposed to user)
    password = generateSecurePassword(16)
    await AuthService.createUser(email, password, 'investor')
  } else {
    // If user exists we don't have stored password; create a random one and update to ensure we can authenticate
    password = generateSecurePassword(16)
    await AuthService.updatePassword(user._id, password, password).catch(() => {
      // If update fails (e.g., cannot verify current password), create a new user entry instead
      // Note: In-memory store - recreate
      // This is a best-effort approach for local/dev usage
      // eslint-disable-next-line no-console
      console.warn('Could not update existing user password; creating new user record for address')
      // createUser will throw if user exists; we skip in that case
    })
  }

  // Authenticate via AuthService to generate token
  const token = await AuthService.authenticate({ email, password } as any)

  return token
}