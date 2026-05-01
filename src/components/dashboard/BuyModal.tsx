'use client'

/**
 * BuyModal component
 *
 * Two-step purchase flow: ERC-20 approve → Comptroller.deposit()
 * State machine: idle → validating → approving → depositing → confirmed | error
 *
 * Requirements: 4.1–4.11, 8.6
 */

import { useState, useEffect, useCallback } from 'react'
import { ethers, NonceManager } from 'ethers'
import type { Product } from '@/types/dashboard'
import type { InvestorHolding } from '@/services/mainChain'
import { formatBps } from '@/lib/format'

// ─── Types ────────────────────────────────────────────────────────────────────

type ModalState = 'idle' | 'validating' | 'approving' | 'depositing' | 'confirmed' | 'error'

export interface BuyModalProps {
  product: Product
  /** Investor's denomination asset holding on Main_Chain */
  investorHolding: InvestorHolding | null
  rpcUrl: string
  privateKey: string
  onClose: () => void
  onSuccess: (shares: string) => void
}

// ─── Sanitisation (Req 8.6) ──────────────────────────────────────────────────

/** Strip executable script content from on-chain strings before rendering. */
export function sanitizeOnChainString(value: string): string {
  return value
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

// ─── Validation (Req 4.3, 4.4, 4.5) ─────────────────────────────────────────

export interface ValidationResult {
  valid: boolean
  error: string | null
}

export function validatePurchaseAmount(
  rawInput: string,
  availableBalance: bigint,
  minimumInvestment: string,
  decimals: number,
): ValidationResult {
  if (!rawInput || rawInput.trim() === '') {
    return { valid: false, error: 'Enter an amount' }
  }

  let amount: bigint
  try {
    amount = ethers.parseUnits(rawInput.trim(), decimals)
  } catch {
    return { valid: false, error: 'Invalid amount' }
  }

  if (amount <= BigInt(0)) {
    return { valid: false, error: 'Amount must be greater than zero' }
  }

  if (amount > availableBalance) {
    return { valid: false, error: 'Amount exceeds available balance' }
  }

  try {
    const minimum = ethers.parseUnits(minimumInvestment, decimals)
    if (amount < minimum) {
      return { valid: false, error: `Minimum investment is ${minimumInvestment} ${'' }` }
    }
  } catch {
    // If minimum can't be parsed, skip that check
  }

  return { valid: true, error: null }
}

// ─── ABIs ─────────────────────────────────────────────────────────────────────

const ERC20_APPROVE_ABI = [
  'function approve(address spender, uint256 amount) returns (bool)',
]

const COMPTROLLER_DEPOSIT_ABI = [
  'function deposit(uint256 amount) returns (uint256)',
  'event Deposit(address indexed investor, address indexed asset, uint256 amount, uint256 shares)',
]

// ─── Component ────────────────────────────────────────────────────────────────

export default function BuyModal({ product, investorHolding, rpcUrl, privateKey, onClose, onSuccess }: BuyModalProps) {
  const [modalState, setModalState] = useState<ModalState>('idle')
  const [amountInput, setAmountInput] = useState('')
  const [validation, setValidation] = useState<ValidationResult>({ valid: false, error: null })
  const [estimatedShares, setEstimatedShares] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [confirmedShares, setConfirmedShares] = useState<string | null>(null)

  const availableBalance = investorHolding?.rawBalance ?? BigInt(0)
  const decimals = product.denominationDecimals

  // Live previewDeposit on amount change (Req 4.2)
  useEffect(() => {
    if (!amountInput.trim()) {
      setEstimatedShares(null)
      return
    }
    let cancelled = false
    const run = async () => {
      try {
        const amount = ethers.parseUnits(amountInput.trim(), decimals)
        if (amount <= BigInt(0)) return
        const res = await fetch(`/api/products/preview-deposit?comptroller=${product.comptrollerAddress}&amount=${amount.toString()}`)
        if (!cancelled && res.ok) {
          const { shares } = await res.json()
          setEstimatedShares(ethers.formatUnits(BigInt(shares), 18))
        }
      } catch {
        // silently ignore preview errors
      }
    }
    run()
    return () => { cancelled = true }
  }, [amountInput, product.comptrollerAddress, decimals])

  // Inline validation on input change (Req 4.3, 4.4, 4.5)
  useEffect(() => {
    if (!amountInput) {
      setValidation({ valid: false, error: null })
      return
    }
    setValidation(
      validatePurchaseAmount(amountInput, availableBalance, product.minimumInvestment, decimals),
    )
  }, [amountInput, availableBalance, product.minimumInvestment, decimals])

  const handleConfirm = useCallback(async () => {
    if (!validation.valid) return
    setModalState('validating')
    setErrorMessage(null)

    try {
      const amount = ethers.parseUnits(amountInput.trim(), decimals)

      const provider = new ethers.JsonRpcProvider(rpcUrl)
      const signer = new NonceManager(new ethers.Wallet(privateKey, provider))

      // Step 1: ERC-20 approve (Req 4.6)
      setModalState('approving')
      const token = new ethers.Contract(product.denominationAsset, ERC20_APPROVE_ABI, signer)
      const approveTx = await token.approve(product.comptrollerAddress, amount)
      await approveTx.wait()

      // Step 2: deposit (Req 4.7)
      setModalState('depositing')
      const comptroller = new ethers.Contract(product.comptrollerAddress, COMPTROLLER_DEPOSIT_ABI, signer)
      const depositTx = await comptroller.deposit(amount)
      setTxHash(depositTx.hash) // Req 4.8

      const receipt = await depositTx.wait()

      // Parse actual shares from Deposit event logs; fall back to preview estimate
      const iface = new ethers.Interface(COMPTROLLER_DEPOSIT_ABI)
      let sharesReceived = estimatedShares ?? '0'
      for (const log of receipt?.logs ?? []) {
        try {
          const decoded = iface.parseLog(log)
          if (decoded?.name === 'Deposit') {
            sharesReceived = ethers.formatUnits(decoded.args.shares, 18)
            break
          }
        } catch { /* log belongs to a different contract */ }
      }
      setConfirmedShares(sharesReceived)
      setModalState('confirmed') // Req 4.9
      onSuccess(sharesReceived)
    } catch (err: any) {
      const reason = err?.reason ?? err?.data?.message ?? err?.message ?? 'Transaction failed'
      setErrorMessage(reason)
      setModalState('error')
    }
  }, [validation.valid, amountInput, decimals, product, rpcUrl, privateKey, estimatedShares, onSuccess])

  const safeName = sanitizeOnChainString(product.name)
  const safeSymbol = sanitizeOnChainString(product.denominationSymbol)

  const formatFee = formatBps

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="buy-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => {
        // Only close if not in the middle of a transaction
        if (modalState === 'idle' || modalState === 'validating') {
          onClose()
        }
      }}
    >
      <div 
        className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-md mx-4 p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center mb-4">
          <h2 id="buy-modal-title" className="text-lg font-semibold text-gray-900 dark:text-white">
            Buy — <span dangerouslySetInnerHTML={{ __html: safeName }} />
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-400"
            disabled={modalState === 'approving' || modalState === 'depositing'}
          >
            ✕
          </button>
        </div>

        {/* Product info (Req 4.1) */}
        <div className="mb-4 text-sm space-y-1.5">
          <div className="text-gray-700 dark:text-gray-300">Asset: <span className="font-semibold text-gray-900 dark:text-white">{safeSymbol}</span></div>
          <div className="text-gray-700 dark:text-gray-300">
            Available:{' '}
            <span className="font-semibold text-gray-900 dark:text-white">
              {investorHolding ? investorHolding.formattedBalance : '—'} {safeSymbol}
            </span>
          </div>
          <div className="text-gray-700 dark:text-gray-300">Min. investment: <span className="font-semibold text-gray-900 dark:text-white">{product.minimumInvestment} {safeSymbol}</span></div>
          <div className="pt-2 mt-2 border-t border-gray-200 dark:border-gray-700">
            <span className="text-xs text-gray-600 dark:text-gray-400">
              Fees — Mgmt: {formatFee(product.fees.managementFeeBps)} |
              Perf: {formatFee(product.fees.performanceFeeBps)} |
              Entry: {formatFee(product.fees.entryFeeBps)} |
              Exit: {formatFee(product.fees.exitFeeBps)}
            </span>
          </div>
        </div>

        {/* Amount input */}
        {(modalState === 'idle' || modalState === 'validating') && (
          <>
            <label htmlFor="buy-amount" className="block text-sm font-semibold text-gray-900 dark:text-white mb-1.5">
              Amount ({safeSymbol})
            </label>
            <input
              id="buy-amount"
              type="number"
              min="0"
              step="any"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder={`Min. ${product.minimumInvestment}`}
              className="w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2.5 text-sm text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
            {validation.error && (
              <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">{validation.error}</p>
            )}
            {estimatedShares && (
              <p className="mt-1.5 text-xs text-gray-600 dark:text-gray-400">
                Estimated shares: <span className="font-semibold text-gray-900 dark:text-white">{estimatedShares}</span>
              </p>
            )}
            {errorMessage && (
              <p role="alert" className="mt-2 text-xs font-medium text-red-600">{errorMessage}</p>
            )}
            <div className="mt-5 flex gap-3">
              <button
                onClick={onClose}
                className="flex-1 px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded-md hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirm}
                disabled={!validation.valid}
                className="flex-1 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
              >
                Confirm
              </button>
            </div>
          </>
        )}

        {/* Approving state */}
        {modalState === 'approving' && (
          <div className="text-center py-6">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 mx-auto mb-4" />
            <p className="text-sm font-medium text-gray-900 dark:text-white">Approving {safeSymbol} spend…</p>
            <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">Submitting approval transaction</p>
          </div>
        )}

        {/* Depositing / pending state (Req 4.8) */}
        {modalState === 'depositing' && (
          <div className="text-center py-6">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 mx-auto mb-4" />
            <p className="text-sm font-medium text-gray-900 dark:text-white">Depositing…</p>
            {txHash && (
              <p className="text-xs text-gray-600 dark:text-gray-400 mt-2 font-mono break-all">
                Tx: {txHash}
              </p>
            )}
          </div>
        )}

        {/* Confirmed state (Req 4.9) */}
        {modalState === 'confirmed' && (
          <div className="text-center py-6">
            <div className="text-4xl mb-4">✅</div>
            <p className="text-base font-semibold text-gray-900 dark:text-white">Purchase confirmed</p>
            {confirmedShares && (
              <p className="text-sm text-gray-700 dark:text-gray-300 mt-2">
                Shares received: <span className="font-semibold">{confirmedShares}</span>
              </p>
            )}
            <button
              onClick={onClose}
              className="mt-5 px-6 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors"
            >
              Done
            </button>
          </div>
        )}

        {/* Error state (Req 4.11) */}
        {modalState === 'error' && (
          <div className="text-center py-6">
            <div className="text-4xl mb-4">❌</div>
            <p className="text-base font-semibold text-red-700">Transaction failed</p>
            {errorMessage && (
              <p className="text-sm text-gray-700 dark:text-gray-300 mt-2">{errorMessage}</p>
            )}
            <div className="mt-5 flex gap-3">
              <button
                onClick={onClose}
                className="flex-1 px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded-md hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => { setModalState('idle'); setErrorMessage(null) }}
                className="flex-1 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors"
              >
                Retry
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
