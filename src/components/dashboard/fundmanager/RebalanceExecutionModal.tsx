'use client'

/**
 * RebalanceExecutionModal.tsx
 *
 * Shared ZK private trade execution modal for BOTH rebalance triggers:
 *   - Trigger 1: investor deposit detected → fund manager deploys capital
 *   - Trigger 2: allocation edited + saved → fund manager realigns holdings
 *
 * Receives a pre-computed RebalanceTrade[] so it is independent of how those
 * trades were derived. Executes each trade sequentially:
 *   commit on-chain → wait for confirmations → generate Groth16 proof →
 *   execute on-chain → move to next trade.
 *
 * Requires a `pkSigner` (ethers.Wallet), which must already be connected to
 * the correct RPC provider.
 */

import { useState } from 'react'
import { ethers } from 'ethers'
import { ModalPortal } from '@/components/common/ModalPortal'
import { getSharedProvider } from '@/lib/rpcProvider'
import { getPublicRpcUrl } from '@/lib/publicRpc'
import {
  generatePrivateTradeProof,
  generateSalt,
  addressToFieldElement,
} from '@/services/zkProver'
import {
  commitTrade,
  executeTrade,
  getPrivateTradeAddresses,
  simulateExecuteTrade,
  encodeAdapterData,
  inspectPrivateTradeReadiness,
  parseZKCalldata,
} from '@/lib/privateTrade'
import {
  applyAdapterRatesToTrades,
  fetchAdapterRates,
  type RebalanceTrade,
} from '@/lib/rebalance'
import { saveRevealPreimage } from '@/lib/pendingReveals'

const COMPTROLLER_SETUP_ABI = [
  'function setPrivateTradeManager(address _mgr) external',
  'function allowAdapter(address _adapter) external',
] as const

// ─── Types ────────────────────────────────────────────────────────────────────

interface RebalanceProduct {
  vaultAddress: string
  comptrollerAddress: string
  /** Matches fundId stored in PrivateTradeManager.CommitmentState */
  fundId: number
}

interface Props {
  /** Human-readable title shown in the modal header (e.g. "Rebalance after deposit") */
  title?: string
  trades: RebalanceTrade[]
  product: RebalanceProduct
  signer: ethers.Signer
  onClose: () => void
  onSuccess: () => void
  /**
   * When present, the modal calls vault.setAllocations as its first step before
   * executing any trades. This defers the on-chain commitment until the user
   * explicitly confirms, so cancelling in the review screen leaves the chain intact.
   */
  pendingAllocationSetup?: {
    symbols: string[]
    targetBps: number[]
  }
  /** Fires once vault.setAllocations confirms — caller should save metadata + update UI. */
  onAllocationCommitted?: () => void
}

// ─── Per-trade execution state ────────────────────────────────────────────────

type TradeStatus =
  | 'pending'
  | 'proving'
  | 'committing'
  | 'executing'
  | 'done'
  | 'error'

interface TradeState {
  status: TradeStatus
  error?: string
  commitmentHex?: string
  txHash?: string
}

type PreparedExecutionTrade = RebalanceTrade & {
  proofAmountOut: bigint
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function normaliseError(err: unknown): string {
  if (typeof err === 'string') return err
  if (err && typeof err === 'object') {
    const e = err as { shortMessage?: string; reason?: string; message?: string }
    return e.shortMessage ?? e.reason ?? e.message ?? 'Unknown error'
  }
  return 'Unknown error'
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(value)
}

const STATUS_LABEL: Record<TradeStatus, string> = {
  pending:    'Pending',
  proving:    'Generating ZK proof…',
  committing: 'Committing on-chain…',
  executing:  'Executing trade…',
  done:       'Done',
  error:      'Failed',
}

const STATUS_CLASS: Record<TradeStatus, string> = {
  pending:    'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400',
  proving:    'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  committing: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300',
  executing:  'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300',
  done:       'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  error:      'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function RebalanceExecutionModal({
  title = 'Execute Rebalance',
  trades,
  product,
  signer,
  onClose,
  onSuccess,
  pendingAllocationSetup,
  onAllocationCommitted,
}: Props) {
  // 'review' → user confirms, 'executing' → trades running, 'done' → all complete
  const [phase, setPhase] = useState<'review' | 'executing' | 'done'>('review')
  const [tradeStates, setTradeStates] = useState<TradeState[]>(
    trades.map(() => ({ status: 'pending' })),
  )
  const [globalError, setGlobalError] = useState<string | null>(null)
  const [executingLabel, setExecutingLabel] = useState('Executing — please keep this window open…')

  const rpcUrl = getPublicRpcUrl()

  // ── Update helper ────────────────────────────────────────────────────────────

  function patchTrade(idx: number, patch: Partial<TradeState>) {
    setTradeStates((prev) => {
      const next = [...prev]
      next[idx] = { ...next[idx], ...patch }
      return next
    })
  }

  async function prepareTradesForExecution(
    sourceTrades: RebalanceTrade[],
  ): Promise<PreparedExecutionTrade[]> {
    const { exchangeAdapter: adapter } = getPrivateTradeAddresses()
    if (!adapter || adapter === ethers.ZeroAddress) {
      return sourceTrades.map((trade) => ({
        ...trade,
        proofAmountOut: (trade.minAmountOut * 1000n) / 995n,
      }))
    }

    let rates: Record<string, bigint>
    try {
      rates = await fetchAdapterRates(
        sourceTrades.map((trade) => ({
          tokenIn: trade.tokenIn,
          tokenOut: trade.tokenOut,
        })),
        adapter,
        rpcUrl,
      )
    } catch (err) {
      throw new Error(
        `Unable to refresh adapter rates before execution: ${normaliseError(err)}`,
      )
    }

    const missingTrades = sourceTrades.filter((trade) => {
      const key = `${trade.tokenIn.toLowerCase()}:${trade.tokenOut.toLowerCase()}`
      return (rates[key] ?? 0n) === 0n
    })
    if (missingTrades.length > 0) {
      throw new Error(
        `Mock adapter missing pair rate(s) for ${missingTrades.map((trade) => trade.label).join(', ')}. ` +
        `Run admin deploy/provisioning again before rebalancing.`,
      )
    }

    const refreshedTrades = applyAdapterRatesToTrades(sourceTrades, rates)
    return refreshedTrades.map((trade) => {
      const key = `${trade.tokenIn.toLowerCase()}:${trade.tokenOut.toLowerCase()}`
      const rate = rates[key] ?? 0n
      return {
        ...trade,
        proofAmountOut: (trade.amountIn * rate) / 1_000_000_000_000_000_000n,
      }
    })
  }

  async function validateExecutionEnvironment(
    executionTrades: RebalanceTrade[],
  ): Promise<void> {
    let readiness = await inspectPrivateTradeReadiness(
      signer,
      product.comptrollerAddress,
    )

    const runtimeAddresses = getPrivateTradeAddresses()
    const desiredPtm = runtimeAddresses.privateTradeManager
    const desiredAdapter = runtimeAddresses.exchangeAdapter

    const needsPtmRepair = Boolean(
      desiredPtm &&
      desiredPtm !== ethers.ZeroAddress &&
      readiness.privateTradeManager &&
      readiness.privateTradeManager !== ethers.ZeroAddress &&
      readiness.privateTradeManager.toLowerCase() !== desiredPtm.toLowerCase(),
    )

    const needsAdapterRepair = Boolean(
      desiredAdapter &&
      desiredAdapter !== ethers.ZeroAddress &&
      readiness.adapterAllowed === false,
    )

    if (needsPtmRepair || needsAdapterRepair) {
      try {
        const comptrollerSetup = new ethers.Contract(
          product.comptrollerAddress,
          COMPTROLLER_SETUP_ABI,
          signer,
        )

        if (needsPtmRepair) {
          const ptmTx = await comptrollerSetup.setPrivateTradeManager(desiredPtm)
          await ptmTx.wait()
        }

        if (needsAdapterRepair) {
          const adapterTx = await comptrollerSetup.allowAdapter(desiredAdapter)
          await adapterTx.wait()
        }

        readiness = await inspectPrivateTradeReadiness(
          signer,
          product.comptrollerAddress,
        )
      } catch (repairErr) {
        throw new Error(
          `Failed to repair private trade configuration for comptroller ${product.comptrollerAddress}: ` +
          `${normaliseError(repairErr)}`,
        )
      }
    }

    if (readiness.issues.length > 0) {
      throw new Error(readiness.issues.join(' '))
    }

    const denominationAsset = readiness.denominationAsset?.toLowerCase()
    if (!denominationAsset) return

    for (const trade of executionTrades) {
      if (trade.side === 'buy' && trade.tokenIn.toLowerCase() !== denominationAsset) {
        throw new Error(
          `Trade planner token mismatch for ${trade.label}: expected denomination asset ` +
          `${readiness.denominationAsset}, got tokenIn ${trade.tokenIn}.`,
        )
      }

      if (trade.side === 'sell' && trade.tokenOut.toLowerCase() !== denominationAsset) {
        throw new Error(
          `Trade planner token mismatch for ${trade.label}: expected denomination asset ` +
          `${readiness.denominationAsset}, got tokenOut ${trade.tokenOut}.`,
        )
      }
    }
  }

  // ── Execute a single trade through the full ZK pipeline ──────────────────────

  async function executeOneTrade(trade: PreparedExecutionTrade, idx: number): Promise<void> {
    const logPrefix = `[RebalanceTrade #${idx + 1} ${trade.label}]`

    // 1. Generate Groth16 proof
    patchTrade(idx, { status: 'proving' })
    const salt = generateSalt()
    // amountOut must equal whatever the adapter will actually return so the
    // proof commitment matches on-chain execution.
    const amountOut = trade.proofAmountOut

    let generated
    try {
      generated = await generatePrivateTradeProof({
        tokenIn:      addressToFieldElement(trade.tokenIn),
        tokenOut:     addressToFieldElement(trade.tokenOut),
        amountIn:     trade.amountIn,
        amountOut,
        minAmountOut: trade.minAmountOut,
        fundId:       BigInt(product.fundId),
        salt,
      })
    } catch (err) {
      console.error(`${logPrefix} Proof generation failed:`, err)
      patchTrade(idx, { status: 'error', error: normaliseError(err) })
      throw err
    }

    // 2. Commit on-chain
    patchTrade(idx, { status: 'committing', commitmentHex: generated.commitmentHex })
    try {
      const runtimeAddresses = getPrivateTradeAddresses()
      const provider     = getSharedProvider(rpcUrl)
      const currentBlock = await provider.getBlockNumber()
      const expireBlock  = BigInt(currentBlock + 200)

      const commitTx = await commitTrade(signer, {
        comptroller: product.comptrollerAddress,
        commitment:  generated.commitmentHex,
        fundId:      BigInt(product.fundId),
        expireBlock,
      })
      await commitTx.wait()
    } catch (err: unknown) {
      const e = err as {
        code?: string
        reason?: string
        message?: string
        data?: string
        transaction?: { to?: string; data?: string }
        receipt?: { status?: number }
      }
      console.error(`${logPrefix} commitTrade failed — code=${e.code} reason=${e.reason} data=${e.data} message=${e.message}`, err)
      patchTrade(idx, { status: 'error', error: normaliseError(err) })
      throw err
    }

    // 3. Execute on-chain
    patchTrade(idx, { status: 'executing' })
    const runtimeAddresses = getPrivateTradeAddresses()
    try {
      const calldataParsed = parseZKCalldata(generated.calldata)
      const adapterData    = encodeAdapterData(
        trade.tokenIn,
        trade.tokenOut,
        trade.amountIn,
        trade.minAmountOut,
      )

      const execParams = {
        commitmentHash: generated.commitmentHex,
        ...calldataParsed,
        adapter:     runtimeAddresses.exchangeAdapter,
        adapterData,
      }

      // Pre-simulate via eth_call to surface a detailed revert reason before
      // sending the real tx. This avoids the Alchemy estimateGas "data=null" issue.
      try {
        await simulateExecuteTrade(signer, execParams)
      } catch (simErr: unknown) {
        const e = simErr as {
          code?: string; reason?: string; message?: string; data?: string
          shortMessage?: string; info?: { error?: { message?: string; data?: string } }
        }
        const simData = e.data ?? e.info?.error?.data ?? '(none)'
        const simMsg  = e.reason ?? e.shortMessage ?? e.info?.error?.message ?? e.message ?? 'unknown'
        console.error(
          `${logPrefix} Static-call simulation FAILED — code=${e.code} reason=${simMsg} data=${simData}`,
          '\ntokenIn:', trade.tokenIn,
          '\ntokenOut:', trade.tokenOut,
          '\namountIn:', trade.amountIn.toString(),
          '\nminAmountOut:', trade.minAmountOut.toString(),
          '\nfull sim error:', simErr,
        )
        // Surface the richer simulation error to the user
        throw new Error(`Pre-execution simulation failed: ${simMsg}${simData !== '(none)' ? ` [data: ${simData}]` : ''}`)
      }

      // Use explicit gasLimit to skip eth_estimateGas (which returns data=null on
      // Alchemy for nested-call reverts). 600_000 covers ZK proof verification +
      // ERC-20 swap with comfortable headroom on Sepolia.
      const execTx = await executeTrade(signer, execParams, { gasLimit: 600_000n })
      const receipt = await execTx.wait()
      patchTrade(idx, { status: 'done', txHash: receipt?.hash })
      saveRevealPreimage({
        commitmentHex: generated.commitmentHex,
        tokenIn:   generated.preimage.tokenIn.toString(),
        tokenOut:  generated.preimage.tokenOut.toString(),
        amountIn:  generated.preimage.amountIn.toString(),
        amountOut: generated.preimage.amountOut.toString(),
        salt:      generated.preimage.salt.toString(),
      })
    } catch (err: unknown) {
      const e = err as {
        code?: string
        reason?: string
        message?: string
        data?: string
        shortMessage?: string
        info?: { error?: { message?: string; data?: string } }
        transaction?: { to?: string; data?: string }
        receipt?: { status?: number }
      }
      // Decode as much revert info as possible
      const revertData = e.data ?? e.info?.error?.data ?? '(none)'
      const revertMsg = e.reason ?? e.shortMessage ?? e.info?.error?.message ?? e.message ?? 'unknown'
      console.error(
        `${logPrefix} executeTrade failed — code=${e.code} reason=${revertMsg} revertData=${revertData}`,
        '\ntokenIn:', trade.tokenIn,
        '\ntokenOut:', trade.tokenOut,
        '\namountIn:', trade.amountIn.toString(),
        '\nminAmountOut:', trade.minAmountOut.toString(),
        '\nadapter:', runtimeAddresses.exchangeAdapter,
        '\ncomptroller:', product.comptrollerAddress,
        '\nfundId:', product.fundId,
        '\nfull error:', err,
      )
      patchTrade(idx, { status: 'error', error: `${revertMsg}${revertData !== '(none)' ? ` [data: ${revertData}]` : ''}` })
      throw err
    }
  }

  // ── Kick off all trades sequentially ─────────────────────────────────────────

  async function handleConfirm() {
    if (trades.length === 0) return
    setPhase('executing')
    setGlobalError(null)

    // Step 0: commit the new allocation on-chain if deferred from the dashboard.
    // Must happen before trades so the vault's target reflects the new allocation.
    if (pendingAllocationSetup) {
      setExecutingLabel('Setting allocation on-chain…')
      try {
        const vault = new ethers.Contract(
          product.vaultAddress,
          ['function setAllocations(string[] _symbols, uint16[] _bps)'],
          signer,
        )
        const tx = await vault.setAllocations(
          pendingAllocationSetup.symbols,
          pendingAllocationSetup.targetBps,
        )
        await tx.wait()
        onAllocationCommitted?.()
        setExecutingLabel('Executing trades — please keep this window open…')
      } catch (err) {
        setPhase('review')
        setGlobalError(`Failed to set allocation on-chain: ${normaliseError(err)}`)
        return
      }
    }

    let executionTrades: PreparedExecutionTrade[] = []

    try {
      executionTrades = await prepareTradesForExecution(trades)
      await validateExecutionEnvironment(executionTrades)
    } catch (err) {
      setPhase('review')
      setGlobalError(normaliseError(err))
      return
    }

    for (let i = 0; i < executionTrades.length; i++) {
      try {
        await executeOneTrade(executionTrades[i], i)
      } catch {
        // Individual trade error is already recorded in tradeStates[i].
        // Abort sequence — don't attempt subsequent trades.
        setGlobalError(
          `Trade ${i + 1}/${executionTrades.length} failed — remaining trades were not submitted. ` +
          `Fix the error and retry, or close to skip rebalancing.`,
        )
        return
      }
    }

    setPhase('done')
  }

  // ── Render ────────────────────────────────────────────────────────────────────

  const totalUsd = trades.reduce((s, t) => s + t.estimatedValueUsd, 0)

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 shrink-0">
            <div>
              <h2 className="text-base font-semibold text-gray-900 dark:text-white">
                {title}
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                {trades.length} trade{trades.length !== 1 ? 's' : ''} · est. {formatUsd(totalUsd)}
              </p>
            </div>
            {phase !== 'executing' && (
              <button
                type="button"
                onClick={phase === 'done' ? onSuccess : onClose}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-xl leading-none"
                aria-label="Close"
              >
                ×
              </button>
            )}
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">

            {/* Trade list */}
            <ul className="space-y-2">
              {trades.map((trade, idx) => {
                const state = tradeStates[idx]
                return (
                  <li
                    key={idx}
                    className="flex items-start gap-3 rounded-lg border border-gray-100 dark:border-gray-700 p-3"
                  >
                    {/* Side badge */}
                    <span
                      className={[
                        'mt-0.5 shrink-0 text-xs font-bold px-1.5 py-0.5 rounded uppercase',
                        trade.side === 'buy'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300',
                      ].join(' ')}
                    >
                      {trade.side}
                    </span>

                    {/* Trade details */}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        {trade.label}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 font-mono truncate">
                        {trade.tokenIn.slice(0, 8)}… → {trade.tokenOut.slice(0, 8)}…
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        ≈ {formatUsd(trade.estimatedValueUsd)}
                        {state.txHash && (
                          <span className="ml-2 text-green-600 dark:text-green-400 font-mono">
                            tx: {state.txHash.slice(0, 10)}…
                          </span>
                        )}
                      </p>
                      {state.error && (
                        <p className="mt-1 text-xs text-red-600 dark:text-red-400 break-all">
                          {state.error}
                        </p>
                      )}
                    </div>

                    {/* Status badge */}
                    <span className={`shrink-0 text-xs px-2 py-0.5 rounded-full ${STATUS_CLASS[state.status]}`}>
                      {state.status === 'proving' || state.status === 'committing' || state.status === 'executing'
                        ? (
                          <span className="flex items-center gap-1">
                            <span className="h-2.5 w-2.5 rounded-full border-2 border-current border-t-transparent animate-spin inline-block" />
                            {STATUS_LABEL[state.status]}
                          </span>
                        )
                        : STATUS_LABEL[state.status]}
                    </span>
                  </li>
                )
              })}
            </ul>

            {/* Slippage notice */}
            {phase === 'review' && (
              <p className="text-xs text-gray-400 dark:text-gray-500">
                0.5% slippage tolerance applied to all trades.
                Trades execute via the PrivateTradeManager commit → prove → execute pipeline.
              </p>
            )}

            {/* Global error */}
            {globalError && (
              <div className="rounded-md bg-red-50 border border-red-200 dark:bg-red-900/20 dark:border-red-700 p-3 text-sm text-red-700 dark:text-red-400">
                {globalError}
              </div>
            )}

            {/* Done state */}
            {phase === 'done' && (
              <div className="rounded-md bg-green-50 border border-green-200 dark:bg-green-900/20 dark:border-green-700 p-3 text-sm text-green-700 dark:text-green-400">
                All {trades.length} trade{trades.length !== 1 ? 's' : ''} executed successfully.
                Holdings will update within a few seconds.
              </div>
            )}
          </div>

          {/* Footer CTA */}
          <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-700 flex justify-end gap-3 shrink-0">
            {phase === 'done' ? (
              <button
                type="button"
                onClick={onSuccess}
                className="px-4 py-2 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-lg transition-colors"
              >
                Done
              </button>
            ) : phase === 'executing' ? (
              <p className="text-xs text-gray-400 dark:text-gray-500 self-center">
                {executingLabel}
              </p>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={trades.length === 0}
                  onClick={() => void handleConfirm()}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors"
                >
                  Execute {trades.length} Trade{trades.length !== 1 ? 's' : ''}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  )
}
