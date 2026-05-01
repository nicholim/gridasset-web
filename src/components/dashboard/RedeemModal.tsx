'use client'

/**
 * RedeemModal component
 *
 * Single-step redemption flow: Comptroller.redeem(shares)
 * No ERC-20 approve is required — the Comptroller burns the investor's
 * share tokens and returns the pro-rata denomination asset directly.
 *
 * State machine: idle → validating → redeeming → confirmed | error
 */

import { useState, useEffect, useCallback } from 'react'
import { ethers } from 'ethers'
import type { Product } from '@/types/dashboard'
import { sanitizeOnChainString } from './BuyModal'
import { formatBps } from '@/lib/format'

// ─── Types ────────────────────────────────────────────────────────────────────

type ModalState = 'idle' | 'validating' | 'redeeming' | 'confirmed' | 'error'

export interface RedeemModalProps {
  product: Product
  walletAddress: string
  rpcUrl: string
  privateKey: string
  onClose: () => void
  onSuccess: (amount: string) => void
}

// ─── ABIs ─────────────────────────────────────────────────────────────────────

const VAULT_BALANCE_ABI = ['function balanceOf(address owner) view returns (uint256)']

const COMPTROLLER_REDEEM_ABI = [
  'function previewRedeem(uint256 shares) view returns (uint256 amount)',
  'function redeem(uint256 shares) returns (uint256 amount)',
]

// ─── Component ────────────────────────────────────────────────────────────────

export default function RedeemModal({ product, walletAddress, rpcUrl, privateKey, onClose, onSuccess }: RedeemModalProps) {
  const [modalState, setModalState] = useState<ModalState>('idle')
  const [sharesInput, setSharesInput] = useState('')
  const [shareBalance, setShareBalance] = useState<bigint | null>(null)
  const [estimatedReturn, setEstimatedReturn] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [confirmedAmount, setConfirmedAmount] = useState<string | null>(null)

  const denomDecimals = product.denominationDecimals
  const safeName = sanitizeOnChainString(product.name)
  const safeSymbol = sanitizeOnChainString(product.denominationSymbol)

  // Derive the on-chain signer address from the private key
  const signerAddress = (() => {
    try { return new ethers.Wallet(privateKey).address } catch { return walletAddress }
  })()

  // Fetch investor's share balance on mount using the signer address
  useEffect(() => {
    let cancelled = false
    const fetchBalance = async () => {
      try {
        const provider = new ethers.JsonRpcProvider(rpcUrl, undefined, { staticNetwork: true })
        const vault = new ethers.Contract(product.vaultAddress, VAULT_BALANCE_ABI, provider)
        const balance: bigint = await vault.balanceOf(signerAddress)
        if (!cancelled) setShareBalance(balance)
      } catch {
        if (!cancelled) setShareBalance(BigInt(0))
      }
    }
    fetchBalance()
    return () => { cancelled = true }
  }, [product.vaultAddress, signerAddress, rpcUrl])

  // Live previewRedeem on share input change
  useEffect(() => {
    if (!sharesInput.trim()) {
      setEstimatedReturn(null)
      return
    }
    let cancelled = false
    const run = async () => {
      try {
        const shares = ethers.parseUnits(sharesInput.trim(), 18)
        if (shares <= BigInt(0)) return
        const provider = new ethers.JsonRpcProvider(rpcUrl, undefined, { staticNetwork: true })
        const comptroller = new ethers.Contract(product.comptrollerAddress, COMPTROLLER_REDEEM_ABI, provider)
        const amount: bigint = await comptroller.previewRedeem(shares)
        if (!cancelled) {
          setEstimatedReturn(ethers.formatUnits(amount, denomDecimals))
        }
      } catch {
        // silently ignore preview errors
      }
    }
    run()
    return () => { cancelled = true }
  }, [sharesInput, product.comptrollerAddress, rpcUrl, denomDecimals])

  // Validate share input
  const validationError = (() => {
    if (!sharesInput.trim()) return null
    let shares: bigint
    try {
      shares = ethers.parseUnits(sharesInput.trim(), 18)
    } catch {
      return 'Invalid amount'
    }
    if (shares <= BigInt(0)) return 'Amount must be greater than zero'
    if (shareBalance !== null && shares > shareBalance) return 'Amount exceeds your share balance'
    return null
  })()

  const isValid = sharesInput.trim() !== '' && validationError === null && shareBalance !== null && shareBalance > BigInt(0)

  const handleConfirm = useCallback(async () => {
    if (!isValid) return
    setModalState('validating')
    setErrorMessage(null)

    try {
      const shares = ethers.parseUnits(sharesInput.trim(), 18)

      setModalState('redeeming')
      const provider = new ethers.JsonRpcProvider(rpcUrl)
      const signer = new ethers.Wallet(privateKey, provider)
      const comptroller = new ethers.Contract(product.comptrollerAddress, COMPTROLLER_REDEEM_ABI, signer)
      const redeemTx = await comptroller.redeem(shares)
      setTxHash(redeemTx.hash)

      await redeemTx.wait()
      const returnAmount = estimatedReturn ?? '0'
      setConfirmedAmount(returnAmount)
      setModalState('confirmed')
      onSuccess(returnAmount)
    } catch (err: any) {
      const reason = err?.reason ?? err?.data?.message ?? err?.message ?? 'Transaction failed'
      setErrorMessage(reason)
      setModalState('error')
    }
  }, [isValid, sharesInput, product.comptrollerAddress, rpcUrl, privateKey, estimatedReturn, onSuccess])

  const formatFee = formatBps
  const formattedShareBalance = shareBalance !== null
    ? parseFloat(ethers.formatUnits(shareBalance, 18)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
    : '…'

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="redeem-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={() => {
        if (modalState === 'idle' || modalState === 'validating') onClose()
      }}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-md mx-4 p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center mb-4">
          <h2 id="redeem-modal-title" className="text-lg font-semibold text-gray-900 dark:text-white">
            Redeem — {safeName}
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-400"
            disabled={modalState === 'redeeming'}
          >
            ✕
          </button>
        </div>

        {/* Product info */}
        <div className="mb-4 text-sm space-y-1.5">
          <div className="text-gray-700 dark:text-gray-300">
            Asset: <span className="font-semibold text-gray-900 dark:text-white">{safeSymbol}</span>
          </div>
          <div className="text-gray-700 dark:text-gray-300">
            Share balance:{' '}
            <span className="font-semibold text-gray-900 dark:text-white">{formattedShareBalance}</span>
          </div>
          <div className="pt-2 mt-2 border-t border-gray-200 dark:border-gray-700">
            <span className="text-xs text-gray-600 dark:text-gray-400">
              Exit Fee: {formatFee(product.fees.exitFeeBps)}
            </span>
          </div>
        </div>

        {/* Share input */}
        {(modalState === 'idle' || modalState === 'validating') && (
          <>
            {shareBalance === BigInt(0) && (
              <p className="mb-3 text-sm text-amber-600 dark:text-amber-400">
                You have no shares in this fund to redeem.
              </p>
            )}
            <label htmlFor="redeem-shares" className="block text-sm font-semibold text-gray-900 dark:text-white mb-1.5">
              Shares to redeem
            </label>
            <div className="flex gap-2">
              <input
                id="redeem-shares"
                type="number"
                min="0"
                step="any"
                value={sharesInput}
                onChange={(e) => setSharesInput(e.target.value)}
                placeholder="0.00"
                disabled={shareBalance === BigInt(0)}
                className="flex-1 border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2.5 text-sm text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => shareBalance && setSharesInput(ethers.formatUnits(shareBalance, 18))}
                disabled={!shareBalance || shareBalance === BigInt(0)}
                className="px-3 py-2 text-xs font-semibold text-red-600 dark:text-red-400 border border-red-300 dark:border-red-600 rounded-md hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                Max
              </button>
            </div>
            {shareBalance && shareBalance > BigInt(0) && (
              <div className="flex gap-2 mt-2">
                {[25, 50, 75].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setSharesInput(ethers.formatUnits(shareBalance * BigInt(pct) / BigInt(100), 18))}
                    className="px-2.5 py-1 text-xs font-medium text-gray-600 dark:text-gray-400 border border-gray-300 dark:border-gray-600 rounded-md hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            )}
            {validationError && (
              <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">{validationError}</p>
            )}
            {estimatedReturn && (
              <p className="mt-1.5 text-xs text-gray-600 dark:text-gray-400">
                Estimated return:{' '}
                <span className="font-semibold text-gray-900 dark:text-white">
                  {parseFloat(estimatedReturn).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: denomDecimals })} {safeSymbol}
                </span>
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
                disabled={!isValid}
                className="flex-1 px-4 py-2.5 text-sm font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
              >
                Confirm Redeem
              </button>
            </div>
          </>
        )}

        {/* Redeeming / pending state */}
        {modalState === 'redeeming' && (
          <div className="text-center py-6">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-red-600 mx-auto mb-4" />
            <p className="text-sm font-medium text-gray-900 dark:text-white">Redeeming shares…</p>
            {txHash && (
              <p className="text-xs text-gray-600 dark:text-gray-400 mt-2 font-mono break-all">
                Tx: {txHash}
              </p>
            )}
          </div>
        )}

        {/* Confirmed state */}
        {modalState === 'confirmed' && (
          <div className="text-center py-6">
            <div className="text-4xl mb-4">✅</div>
            <p className="text-base font-semibold text-gray-900 dark:text-white">Redemption confirmed</p>
            {confirmedAmount && (
              <p className="text-sm text-gray-700 dark:text-gray-300 mt-2">
                Received:{' '}
                <span className="font-semibold">
                  {parseFloat(confirmedAmount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: denomDecimals })} {safeSymbol}
                </span>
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

        {/* Error state */}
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
                className="flex-1 px-4 py-2.5 text-sm font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 transition-colors"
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
