/**
 * privateTrade.ts — client-side helpers for the ZK private trade lifecycle.
 *
 * Contracts (Sepolia, deployed 2026-04-23):
 *   PrivateTradeManager : 0x32A45139266C1bA9219EA4d4Ce5C1df3B0fD2112
 *   Groth16Verifier     : 0x9725d17af2b67830F81C2e7F2bCEFd7362B369dd
 *   Comptroller         : 0xaEBD043d24D63F151fE27d5d5a3bC8770de00F88
 *
 * MAX_EXPIRY_WINDOW = 256 blocks (enforced by PTM on-chain).
 * pubSignals order: [commitment, fundId, minAmountOut, tokenIn, tokenOut, amountIn]
 */

import { ethers } from 'ethers'
import { getSharedProvider, retryRpcCall } from './rpcProvider'
import { requirePublicRpcUrl } from './publicRpc'
import { SHARED_ADDRESS_KEYS, readSharedStorageValue } from './sharedStorage'

// ─── Addresses ───────────────────────────────────────────────────────────────

export const PRIVATE_TRADE_ADDRESSES = {
  privateTradeManager: process.env.NEXT_PUBLIC_PRIVATE_TRADE_MANAGER_ADDRESS  ?? '0x32A45139266C1bA9219EA4d4Ce5C1df3B0fD2112',
  groth16Verifier:     process.env.NEXT_PUBLIC_PRIVATE_TRADE_VERIFIER_ADDRESS  ?? '0x9725d17af2b67830F81C2e7F2bCEFd7362B369dd',
  /**
   * @deprecated Use `product.comptrollerAddress` per call — every vault has
   * its own Comptroller. This fallback exists only for the legacy
   * ExecutePrivateTradeModal demo flow where a single hardcoded fund is used.
   */
  comptroller:         process.env.NEXT_PUBLIC_PRIVATE_TRADE_COMPTROLLER_ADDRESS ?? '0xaEBD043d24D63F151fE27d5d5a3bC8770de00F88',
  exchangeAdapter:     process.env.NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS ?? '0xDf73FE0F99e151935F21D3Ea4745cbC0a08cc6fE',
}

export function getPrivateTradeAddresses() {
  return {
    privateTradeManager: readSharedStorageValue(
      SHARED_ADDRESS_KEYS.privateTradeManagerAddress,
      PRIVATE_TRADE_ADDRESSES.privateTradeManager,
    ),
    groth16Verifier: readSharedStorageValue(
      SHARED_ADDRESS_KEYS.privateTradeVerifierAddress,
      PRIVATE_TRADE_ADDRESSES.groth16Verifier,
    ),
    comptroller: readSharedStorageValue(
      SHARED_ADDRESS_KEYS.privateTradeComptrollerAddress,
      PRIVATE_TRADE_ADDRESSES.comptroller,
    ),
    exchangeAdapter: readSharedStorageValue(
      SHARED_ADDRESS_KEYS.privateTradeExchangeAdapterAddress,
      PRIVATE_TRADE_ADDRESSES.exchangeAdapter,
    ),
  }
}

// ─── ABIs (minimal — only what the frontend calls) ───────────────────────────

export const PRIVATE_TRADE_MANAGER_ABI = [
  // commit
  'function commitTrade(address _comptroller, bytes32 _commitment, uint256 _fundId, uint256 _expireBlock) external',
  // execute
  'function executeTrade(bytes32 _commitmentHash, uint256[2] _pA, uint256[2][2] _pB, uint256[2] _pC, uint256[6] _pubSignals, address _adapter, bytes _adapterData) external',
  // reveal
  'function revealTrade(bytes32 _commitmentHash, uint256 _tokenIn, uint256 _tokenOut, uint256 _amountIn, uint256 _amountOut, uint256 _salt) external',
  // views
  'function isExecutable(bytes32 _commitment) external view returns (bool)',
  'function isRevealable(bytes32 _commitment) external view returns (bool)',
  'function commitments(bytes32) external view returns (uint64 committedAt, uint64 expireBlock, uint64 revealBlock, bool spent, bool revealed, address manager, address comptroller, uint256 fundId)',
  // events
  'event TradeCommitted(bytes32 indexed commitment, address indexed manager, address indexed comptroller, uint256 fundId, uint256 committedAt, uint256 expireBlock, uint256 revealBlock)',
  'event TradeExecuted(bytes32 indexed commitment, uint256 timestamp)',
  'event TradeRevealed(bytes32 indexed commitment, address indexed comptroller, uint256 tokenIn, uint256 tokenOut, uint256 amountIn, uint256 amountOut)',
  // custom errors (PTM + Comptroller) — include both current and legacy names
  // so ethers can decode reverts across older Sepolia deployments.
  'error CommitmentNotFound()',
  'error CommitmentExists()',
  'error CommitmentOutOfField()',
  'error ExpireBlockInvalid()',
  'error CommitmentExpired()',
  'error AlreadySpent()',
  'error NotManager()',
  'error ProofInvalid()',
  'error PublicSignalMismatch()',
  'error FundIdMismatch()',
  'error MinAmountOutMismatch()',
  'error TokenInMismatch()',
  'error TokenOutMismatch()',
  'error AmountInMismatch()',
  'error NotExecuted()',
  'error AlreadyRevealed()',
  'error PreimageMismatch()',
  'error InvalidProof()',
  'error SignalMismatch()',
  'error RevealTooEarly()',
  'error InvalidPreimage()',
  'error AdapterNotAllowed()',
  'error ZeroAmount()',
  'error ZeroAddress()',
  'error InsufficientOutput()',
  'error NotPrivateTradeManager()',
  'error OnlyComptroller()',
] as const

const PRIVATE_TRADE_READINESS_ABI = [
  'function vault() view returns (address)',
  'function denominationAsset() view returns (address)',
  'function privateTradeManager() view returns (address)',
  'function allowedAdapters(address) view returns (bool)',
] as const

// ─── Types ───────────────────────────────────────────────────────────────────

export interface CommitTradeParams {
  comptroller: string
  commitment: string   // bytes32 hex — Poseidon(tokenIn,tokenOut,amountIn,amountOut,salt)
  fundId: bigint
  /** Must be > currentBlock and <= currentBlock + 256 (MAX_EXPIRY_WINDOW) */
  expireBlock: bigint
}

export interface ExecuteTradeParams {
  commitmentHash: string
  pA: [bigint, bigint]
  pB: [[bigint, bigint], [bigint, bigint]]
  pC: [bigint, bigint]
  /** [commitment, fundId, minAmountOut, tokenIn, tokenOut, amountIn] */
  pubSignals: [bigint, bigint, bigint, bigint, bigint, bigint]
  adapter: string
  adapterData: string  // ABI-encoded (tokenIn, tokenOut, amountIn, minAmountOut, adapterArgs)
}

export interface RevealTradeParams {
  commitmentHash: string
  tokenIn: bigint    // uint256(uint160(address))
  tokenOut: bigint
  amountIn: bigint
  amountOut: bigint
  salt: bigint
}

export interface CommitmentState {
  committedAt: bigint
  expireBlock: bigint
  revealBlock: bigint
  spent: boolean
  revealed: boolean
  manager: string
  comptroller: string
  fundId: bigint
}

export interface PrivateTradeReadiness {
  comptroller: string
  vault?: string
  denominationAsset?: string
  privateTradeManager?: string
  adapter: string
  adapterAllowed?: boolean
  issues: string[]
}

// ─── Proof payload shape (matches generateProof.mjs calldata.json output) ────

export interface ZKCalldata {
  pA: [string, string]
  pB: [[string, string], [string, string]]
  pC: [string, string]
  pubSignals: [string, string, string, string, string, string]
}

// ─── Read helpers (no signer needed) ─────────────────────────────────────────

function getReadContract(): ethers.Contract {
  const rpcUrl = requirePublicRpcUrl()
  const provider = getSharedProvider(rpcUrl)
  const runtimeAddresses = getPrivateTradeAddresses()
  return new ethers.Contract(
    runtimeAddresses.privateTradeManager,
    PRIVATE_TRADE_MANAGER_ABI,
    provider,
  )
}

export async function getCommitmentState(commitment: string): Promise<CommitmentState> {
  const contract = getReadContract()
  const result = await retryRpcCall(
    () => contract.commitments(commitment),
    { label: 'getCommitmentState' },
  )
  return {
    committedAt: result.committedAt,
    expireBlock: result.expireBlock,
    revealBlock: result.revealBlock,
    spent:       result.spent,
    revealed:    result.revealed,
    manager:     result.manager,
    comptroller: result.comptroller,
    fundId:      result.fundId,
  }
}

export async function isExecutable(commitment: string): Promise<boolean> {
  const contract = getReadContract()
  return retryRpcCall(() => contract.isExecutable(commitment), { label: 'isExecutable' })
}

export async function isRevealable(commitment: string): Promise<boolean> {
  const contract = getReadContract()
  return retryRpcCall(() => contract.isRevealable(commitment), { label: 'isRevealable' })
}

// ─── Encode adapterData for MockExchangeAdapter ──────────────────────────────

/**
 * ABI-encode the adapter calldata that executeTrade expects.
 * Layout: (address tokenIn, address tokenOut, uint256 amountIn, uint256 minAmountOut, bytes adapterArgs)
 * adapterArgs is empty for the MockExchangeAdapter.
 */
export function encodeAdapterData(
  tokenIn: string,
  tokenOut: string,
  amountIn: bigint,
  minAmountOut: bigint,
): string {
  return ethers.AbiCoder.defaultAbiCoder().encode(
    ['address', 'address', 'uint256', 'uint256', 'bytes'],
    [tokenIn, tokenOut, amountIn, minAmountOut, '0x'],
  )
}

// ─── Write helpers (signer required — passed in from the browser wallet) ─────

function getWriteContract(signer: ethers.Signer): ethers.Contract {
  const runtimeAddresses = getPrivateTradeAddresses()
  return new ethers.Contract(
    runtimeAddresses.privateTradeManager,
    PRIVATE_TRADE_MANAGER_ABI,
    signer,
  )
}

function requireProvider(signer: ethers.Signer): ethers.Provider {
  const provider = signer.provider
  if (!provider) {
    throw new Error('Signer is not connected to a provider')
  }
  return provider
}

export async function inspectPrivateTradeReadiness(
  signer: ethers.Signer,
  comptroller: string,
  adapter = getPrivateTradeAddresses().exchangeAdapter,
): Promise<PrivateTradeReadiness> {
  const provider = requireProvider(signer)
  const runtimeAddresses = getPrivateTradeAddresses()
  const contract = new ethers.Contract(
    comptroller,
    PRIVATE_TRADE_READINESS_ABI,
    provider,
  )

  const readiness: PrivateTradeReadiness = {
    comptroller,
    adapter,
    issues: [],
  }

  try {
    readiness.vault = await contract.vault()
  } catch {
    // Older comptrollers may still be usable for deposits/redemptions, so this
    // is only advisory here.
  }

  try {
    readiness.denominationAsset = await contract.denominationAsset()
  } catch {
    // Leave undefined; the execution modal will surface a mismatch only when needed.
  }

  try {
    readiness.privateTradeManager = await contract.privateTradeManager()
  } catch {
    readiness.issues.push(
      'Selected fund uses a legacy comptroller that does not support ZK private trades. ' +
      'Upgrade the fund to a PTM-enabled comptroller before rebalancing.',
    )
  }

  if (readiness.privateTradeManager) {
    if (readiness.privateTradeManager === ethers.ZeroAddress) {
      readiness.issues.push(
        `Comptroller ${comptroller} has no PrivateTradeManager configured.`,
      )
    } else if (
      readiness.privateTradeManager.toLowerCase() !==
      runtimeAddresses.privateTradeManager.toLowerCase()
    ) {
      readiness.issues.push(
        `Comptroller ${comptroller} is wired to PrivateTradeManager ${readiness.privateTradeManager}, ` +
        `but the app is targeting ${runtimeAddresses.privateTradeManager}.`,
      )
    }
  }

  try {
    readiness.adapterAllowed = await contract.allowedAdapters(adapter)
    if (!readiness.adapterAllowed) {
      readiness.issues.push(
        `Exchange adapter ${adapter} is not allowed on comptroller ${comptroller}.`,
      )
    }
  } catch {
    // If the contract doesn't expose the allowlist, the PTM compatibility check above
    // is already enough to stop execution.
  }

  return readiness
}

export async function commitTrade(
  signer: ethers.Signer,
  params: CommitTradeParams,
): Promise<ethers.TransactionResponse> {
  const contract = getWriteContract(signer)
  return contract.commitTrade(
    params.comptroller,
    params.commitment,
    params.fundId,
    params.expireBlock,
  )
}

export async function executeTrade(
  signer: ethers.Signer,
  params: ExecuteTradeParams,
  overrides?: ethers.Overrides,
): Promise<ethers.TransactionResponse> {
  const contract = getWriteContract(signer)
  return contract.executeTrade(
    params.commitmentHash,
    params.pA,
    params.pB,
    params.pC,
    params.pubSignals,
    params.adapter,
    params.adapterData,
    overrides ?? {},
  )
}

/**
 * Simulate executeTrade via eth_call (staticCall) to surface the revert reason
 * before spending gas or creating a committed-but-never-executed commitment.
 * Returns null if the simulation succeeds, otherwise throws with the decoded error.
 */
export async function simulateExecuteTrade(
  signer: ethers.Signer,
  params: ExecuteTradeParams,
): Promise<void> {
  const contract = getWriteContract(signer)
  await contract.executeTrade.staticCall(
    params.commitmentHash,
    params.pA,
    params.pB,
    params.pC,
    params.pubSignals,
    params.adapter,
    params.adapterData,
  )
}

export async function revealTrade(
  signer: ethers.Signer,
  params: RevealTradeParams,
): Promise<ethers.TransactionResponse> {
  const contract = getWriteContract(signer)
  return contract.revealTrade(
    params.commitmentHash,
    params.tokenIn,
    params.tokenOut,
    params.amountIn,
    params.amountOut,
    params.salt,
  )
}

// ─── Parse ZKCalldata → ExecuteTradeParams ────────────────────────────────────

/**
 * Convert the calldata.json output from generateProof.mjs into the shape
 * that executeTrade() expects. All string values are converted to bigint.
 */
export function parseZKCalldata(calldata: ZKCalldata): Pick<ExecuteTradeParams, 'pA' | 'pB' | 'pC' | 'pubSignals'> {
  return {
    pA: [BigInt(calldata.pA[0]), BigInt(calldata.pA[1])],
    pB: [
      [BigInt(calldata.pB[0][0]), BigInt(calldata.pB[0][1])],
      [BigInt(calldata.pB[1][0]), BigInt(calldata.pB[1][1])],
    ],
    pC: [BigInt(calldata.pC[0]), BigInt(calldata.pC[1])],
    pubSignals: calldata.pubSignals.map(BigInt) as [bigint, bigint, bigint, bigint, bigint, bigint],
  }
}