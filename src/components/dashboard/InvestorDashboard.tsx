"use client";

/**
 * InvestorDashboard component
 *
 * Renders the investor-facing view:
 * - My Investments: Shows fund shares the investor owns with current value and P&L
 * - Available Products: Funds they can buy into with product allocation and performance info
 * - Opens BuyModal on "Buy"
 *
 * Investors CAN see:
 * - Performance (e.g. PerformanceSummaryCard, NAV/Share, returns)
 * - Risk metrics (ProductRiskMetrics — computed using weights server-side / in component, not as an allocation breakdown for the investor)
 *
 * Asset-level target allocation is not shown to investors (anti–front-running). Holdings cards
 * only fetch `/api/portfolio/metrics` for return fields, not allocation.
 *
 * Investors should NOT be able to:
 * - Edit fees or allocation
 * - See other investors' data (investor list)
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { ethers } from "ethers";
import { getSharedProvider, sequentialFetch } from "@/lib/rpcProvider";
import { getPublicRpcUrl } from "@/lib/publicRpc";
import PerformanceSummaryCard from "./PerformanceSummaryCard";
import ProductRiskMetrics from "./ProductRiskMetrics";
import { formatBps } from "@/lib/format";
import PrivateTradeRevealViewer from "./PrivateTradeRevealViewer";
import BuyModal from "./BuyModal";
import RedeemModal from "./RedeemModal";
import ModalPortal from "./ModalPortal";
import type { Product } from "@/types/dashboard";
import { useLivePrices } from "@/hooks/useLivePrices";
import { useSettings } from "@/hooks/useSettings";
import {
  SHARED_ADDRESS_KEYS,
  useSharedAddress,
} from "@/hooks/useSharedAddress";
import { useDevPrefillKey } from "@/hooks/useDevPrefillKey";
import { getCryptoIconWithFallback } from "@/lib/priceUtils";
import { ExchangeRateDisplay } from "@/components/common";
import { toAllocationSlices } from "@/lib/allocation";
import appConfig from "@/config/appConfig.json";

// ─── Read-only ABIs for registry enrichment ───────────────────────────────────

const REGISTRY_READ_ABI = [
  "function getActiveFunds() view returns (address[])",
  "function getFundInfo(address _vault) view returns ((address manager,address vault,address comptroller,address denominationAsset,string fundName,string shareSymbol,uint256 inceptionTimestamp,bool isActive,string[] trackedAssetSymbols,uint16[] allocationsBps))",
];

const VAULT_READ_ABI = [
  "function sharePrice() view returns (uint256)",
  "function totalGav() view returns (uint256)",
  "function getAllocations() view returns (string[] symbols, uint16[] bps)",
];

const COMPTROLLER_READ_ABI = [
  "function getFees() view returns (uint16 management, uint16 performance, uint16 entry, uint16 exit)",
];

const ERC20_READ_ABI = [
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address owner) view returns (uint256)",
];

const MOCK_ERC20_MINT_ABI = [
  "function mint(address to, uint256 amount) external",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
];

const COMPTROLLER_INVESTOR_ABI = [
  "function getInvestorValue(address investor) view returns (uint256)",
];

const VAULT_SHARE_ABI = [
  "function balanceOf(address owner) view returns (uint256)",
];

// ─────────────────────────────────────────────────────────────────────────────

function normaliseError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const e = error as {
      shortMessage?: string;
      reason?: string;
      message?: string;
    };
    return e.shortMessage || e.reason || e.message || "Unknown error";
  }
  return "Unknown error";
}

export type SortKey = "sharePrice" | "managementFee";

export interface InvestorDashboardProps {
  walletAddress: string;
}

// ─── MintTokensModal ─────────────────────────────────────────────────────────

function MintTokensModal({
  product,
  rpcUrl,
  privateKey,
  onClose,
  onSuccess,
}: {
  product: Product;
  rpcUrl: string;
  privateKey: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  type MintState = "idle" | "minting" | "confirmed" | "error";
  const [mintState, setMintState] = useState<MintState>("idle");
  const [amountInput, setAmountInput] = useState("");
  const [txHash, setTxHash] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const decimals = product.denominationDecimals;
  const symbol = product.denominationSymbol;

  const handleMint = async () => {
    if (!amountInput.trim()) return;
    let amount: bigint;
    try {
      amount = ethers.parseUnits(amountInput.trim(), decimals);
    } catch {
      setErrorMessage("Invalid amount");
      return;
    }
    if (amount <= BigInt(0)) {
      setErrorMessage("Amount must be greater than zero");
      return;
    }

    setMintState("minting");
    setErrorMessage(null);
    try {
      const provider = new ethers.JsonRpcProvider(rpcUrl);
      const signer = new ethers.Wallet(privateKey, provider);
      const token = new ethers.Contract(
        product.denominationAsset,
        MOCK_ERC20_MINT_ABI,
        signer,
      );
      const tx = await token.mint(signer.address, amount);
      setTxHash(tx.hash);
      await tx.wait();
      setMintState("confirmed");
      onSuccess();
    } catch (err: any) {
      setErrorMessage(
        err?.reason ?? err?.data?.message ?? err?.message ?? "Mint failed",
      );
      setMintState("error");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mint-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={() => {
        if (mintState !== "minting") onClose();
      }}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-sm mx-4 p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center mb-4">
          <h2
            id="mint-modal-title"
            className="text-lg font-semibold text-gray-900 dark:text-white"
          >
            Get Test Tokens
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            disabled={mintState === "minting"}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            ✕
          </button>
        </div>

        <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
          Mint{" "}
          <span className="font-semibold text-gray-900 dark:text-white">
            {symbol}
          </span>{" "}
          test tokens directly to your wallet for investing.
        </p>

        {(mintState === "idle" || mintState === "error") && (
          <>
            <div className="mb-1">
              <label
                htmlFor="mint-amount"
                className="block text-sm font-semibold text-gray-900 dark:text-white mb-1.5"
              >
                Amount ({symbol})
              </label>
              <div className="flex gap-2">
                <input
                  id="mint-amount"
                  type="number"
                  min="0"
                  step="any"
                  value={amountInput}
                  onChange={(e) => {
                    setAmountInput(e.target.value);
                    setErrorMessage(null);
                  }}
                  placeholder="e.g. 10000"
                  className="flex-1 border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {[1000, 10000].map((preset) => (
                  <button
                    key={preset}
                    onClick={() => setAmountInput(String(preset))}
                    className="px-2.5 py-2 text-xs font-medium text-blue-600 dark:text-blue-400 border border-blue-300 dark:border-blue-600 rounded-md hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors whitespace-nowrap"
                  >
                    {preset.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>
            {errorMessage && (
              <p
                role="alert"
                className="mt-1.5 text-xs font-medium text-red-600"
              >
                {errorMessage}
              </p>
            )}
            <div className="mt-5 flex gap-3">
              <button
                onClick={onClose}
                className="flex-1 px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded-md hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleMint}
                disabled={!amountInput.trim()}
                className="flex-1 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 rounded-md hover:bg-emerald-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
              >
                Mint Tokens
              </button>
            </div>
          </>
        )}

        {mintState === "minting" && (
          <div className="text-center py-6">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-emerald-600 mx-auto mb-4" />
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              Minting {symbol} tokens…
            </p>
            {txHash && (
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 font-mono break-all">
                Tx: {txHash}
              </p>
            )}
          </div>
        )}

        {mintState === "confirmed" && (
          <div className="text-center py-6">
            <div className="text-4xl mb-4">✅</div>
            <p className="text-base font-semibold text-gray-900 dark:text-white">
              {parseFloat(amountInput).toLocaleString()} {symbol} minted!
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              Tokens have been added to your wallet. You can now invest.
            </p>
            <button
              onClick={onClose}
              className="mt-5 px-6 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── WalletAssetsSection ──────────────────────────────────────────────────────

interface WalletAsset {
  symbol: string;
  name: string;
  balance: number;
  price: number;
  value: number;
  change24h: number;
}

function WalletAssetsSection({
  walletAddress,
  rpcUrl,
  products,
}: {
  walletAddress: string;
  rpcUrl: string;
  products: Product[];
}) {
  const [assets, setAssets] = useState<WalletAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const { formatCurrency } = useSettings();

  // Fetch on-chain balances (ETH + ERC20 denomination assets from products)
  useEffect(() => {
    if (!walletAddress || !rpcUrl) {
      setAssets([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    const fetchBalances = async () => {
      setLoading(true);
      try {
        const provider = getSharedProvider(rpcUrl);
        const results: WalletAsset[] = [];

        // 1. ETH native balance
        const ethBalance = await provider.getBalance(walletAddress);
        const ethFormatted = parseFloat(ethers.formatEther(ethBalance));
        if (ethFormatted > 0) {
          results.push({
            symbol: "ETH",
            name: "Ethereum",
            balance: ethFormatted,
            price: 0,
            value: 0,
            change24h: 0,
          });
        }

        // 2. Collect unique ERC20 tokens: USDC from env + denomination assets from products
        const seen = new Set<string>();
        const tokenChecks: { address: string }[] = [];

        const usdcAddr = process.env.NEXT_PUBLIC_USDC_ADDRESS;
        if (usdcAddr) {
          seen.add(usdcAddr.toLowerCase());
          tokenChecks.push({ address: usdcAddr });
        }
        for (const p of products) {
          if (p.denominationAsset) {
            const key = p.denominationAsset.toLowerCase();
            if (!seen.has(key)) {
              seen.add(key);
              tokenChecks.push({ address: p.denominationAsset });
            }
          }
        }

        // 3. Read ERC20 balances
        const erc20Abi = [
          "function balanceOf(address) view returns (uint256)",
          "function symbol() view returns (string)",
          "function decimals() view returns (uint8)",
          "function name() view returns (string)",
        ];
        const erc20Results = await Promise.allSettled(
          tokenChecks.map(async ({ address }) => {
            const c = new ethers.Contract(address, erc20Abi, provider);
            const [bal, sym, dec] = await Promise.all([
              c.balanceOf(walletAddress) as Promise<bigint>,
              c.symbol() as Promise<string>,
              c.decimals() as Promise<number>,
            ]);
            let tokenName: string;
            try {
              tokenName = await c.name();
            } catch {
              tokenName = sym;
            }
            const balance = parseFloat(ethers.formatUnits(bal, Number(dec)));
            const isStable = ["USDC", "USDT", "DAI"].includes(
              sym.toUpperCase(),
            );
            return {
              symbol: sym,
              name: tokenName,
              balance,
              price: isStable ? 1 : 0,
              value: isStable ? balance : 0,
              change24h: 0,
            };
          }),
        );
        for (const r of erc20Results) {
          if (r.status === "fulfilled" && r.value.balance > 0) {
            results.push(r.value);
          }
        }

        // Merge duplicate stablecoins (e.g. env USDC + product denomination USDC on different proxy addresses)
        const STABLE = new Set(["USDC", "USDT", "DAI"]);
        const merged: WalletAsset[] = [];
        const stableBuckets = new Map<string, WalletAsset>();
        for (const a of results) {
          const sym = a.symbol.toUpperCase();
          if (STABLE.has(sym)) {
            const prev = stableBuckets.get(sym);
            if (prev) {
              stableBuckets.set(sym, {
                ...prev,
                symbol: sym,
                name: prev.name || a.name,
                balance: prev.balance + a.balance,
                price: a.price || prev.price,
                value: prev.value + a.value,
                change24h: a.change24h || prev.change24h,
              });
            } else {
              stableBuckets.set(sym, { ...a, symbol: sym });
            }
          } else {
            merged.push(a);
          }
        }
        const combined = [...merged, ...stableBuckets.values()];

        if (!cancelled) setAssets(combined);
      } catch {
        if (!cancelled) setAssets([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchBalances();
    return () => {
      cancelled = true;
    };
  }, [walletAddress, rpcUrl, products]);

  // Extract symbols for live price subscription
  const symbols = assets.map((a) => a.symbol);

  // Use shared hook for live prices
  const { isConnected, lastUpdated, getFlashClass } = useLivePrices({
    symbols,
    skipStablecoins: true,
    onPriceUpdate: (symbol, price, change24h) => {
      setAssets((prev) =>
        prev.map((asset) => {
          if (asset.symbol.toUpperCase() === symbol.toUpperCase()) {
            return {
              ...asset,
              price,
              value: asset.balance * price,
              change24h,
            };
          }
          return asset;
        }),
      );
    },
  });

  const totalValue = assets.reduce((sum, asset) => sum + asset.value, 0);

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700 dark:border-gray-700">
        <div className="flex justify-between items-center">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                My Wallet
              </h3>
              {isConnected && (
                <span className="flex items-center gap-1 text-xs text-green-600 dark:text-green-400">
                  <span className="w-2 h-2 bg-green-600 dark:bg-green-400 rounded-full animate-pulse"></span>
                  Live
                </span>
              )}
            </div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              Assets in your connected wallet
              {lastUpdated && (
                <span className="ml-2 text-xs text-gray-400 dark:text-gray-500">
                  · Updated {lastUpdated.toLocaleTimeString()}
                </span>
              )}
            </p>
          </div>
          {assets.length > 0 && (
            <div className="text-right">
              <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                Total Value
              </p>
              <p className="text-lg font-bold text-gray-900 dark:text-white">
                {formatCurrency(totalValue)}
              </p>
            </div>
          )}
        </div>
      </div>

      {assets.length === 0 ? (
        <div className="px-5 py-8 text-center">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            No assets found in wallet
          </p>
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
            Connect your wallet to see your holdings
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 dark:bg-gray-700/50 text-left">
                <th className="px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                  Asset
                </th>
                <th className="px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide text-right">
                  Balance
                </th>
                <th className="px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide text-right">
                  Price
                </th>
                <th className="px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide text-right">
                  Value
                </th>
                <th className="px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide text-right">
                  24h
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {assets.map((asset) => (
                <tr
                  key={asset.symbol}
                  className="hover:bg-gray-50 dark:hover:bg-gray-700 dark:hover:bg-gray-700/50 transition-colors"
                >
                  <td className="px-5 py-3">
                    <div className="flex items-center">
                      <div className="mr-3">
                        {getCryptoIconWithFallback(asset.symbol, 32)}
                      </div>
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">
                          {asset.symbol}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          {asset.name}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-right font-medium text-gray-900 dark:text-white">
                    {asset.balance.toLocaleString("en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 4,
                    })}
                  </td>
                  <td
                    className={`px-5 py-3 text-right font-medium text-gray-900 dark:text-white transition-all duration-200 ${getFlashClass(asset.symbol)}`}
                  >
                    {formatCurrency(asset.price)}
                  </td>
                  <td
                    className={`px-5 py-3 text-right font-medium text-gray-900 dark:text-white transition-all duration-200 ${getFlashClass(asset.symbol)}`}
                  >
                    {formatCurrency(asset.value)}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <span
                      className={`font-medium ${asset.change24h >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}
                    >
                      {asset.change24h >= 0 ? "+" : ""}
                      {asset.change24h.toFixed(2)}%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── MyInvestmentsSection ─────────────────────────────────────────────────────

interface OnChainHolding {
  vaultAddress: string;
  comptrollerAddress: string;
  productName: string;
  denominationSymbol: string;
  denominationDecimals: number;
  shares: bigint; // raw 18-decimal share tokens
  currentValue: bigint; // raw denomination-decimal units from getInvestorValue
}

interface HoldingMetrics {
  sinceInceptionReturn: number;
  dailyChangePercent: number;
}

function useHoldingMetrics(vaultAddress: string): HoldingMetrics | null {
  const [metrics, setMetrics] = useState<HoldingMetrics | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/portfolio/metrics/${vaultAddress}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setMetrics({
            sinceInceptionReturn: data.sinceInceptionReturn ?? 0,
            dailyChangePercent: data.dailyChangePercent ?? 0,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [vaultAddress]);
  return metrics;
}

// Holding card — on-chain position plus headline performance from metrics (no allocation)
function HoldingCard({
  h,
  onProductClick,
}: {
  h: OnChainHolding;
  onProductClick: (v: string) => void;
}) {
  const metrics = useHoldingMetrics(h.vaultAddress);
  const sinceReturn = metrics?.sinceInceptionReturn ?? null;
  const daily = metrics?.dailyChangePercent ?? null;

  return (
    <div
      onClick={() => onProductClick(h.vaultAddress)}
      className="cursor-pointer rounded-lg border border-blue-200 dark:border-blue-700 bg-blue-50/30 dark:bg-blue-900/10 p-4 hover:border-blue-400 dark:hover:border-blue-500 hover:shadow-md transition-all"
    >
      <div className="flex items-start justify-between mb-2">
        <h4 className="font-semibold text-gray-900 dark:text-white text-sm leading-tight">
          {h.productName}
        </h4>
        <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 font-medium whitespace-nowrap ml-2">
          {h.denominationSymbol}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 mt-3">
        <div className="bg-white dark:bg-gray-800/60 rounded-md px-3 py-2">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Shares held
          </p>
          <p className="font-semibold text-gray-900 dark:text-white text-sm mt-0.5">
            {parseFloat(ethers.formatUnits(h.shares, 18)).toLocaleString(
              "en-US",
              {
                minimumFractionDigits: 2,
                maximumFractionDigits: 6,
              },
            )}
          </p>
        </div>
        <div className="bg-white dark:bg-gray-800/60 rounded-md px-3 py-2">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Current value
          </p>
          <p className="font-semibold text-gray-900 dark:text-white text-sm mt-0.5">
            {parseFloat(
              ethers.formatUnits(h.currentValue, h.denominationDecimals),
            ).toLocaleString("en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: h.denominationDecimals,
            })}{" "}
            <span className="text-xs font-normal text-gray-500 dark:text-gray-400">
              {h.denominationSymbol}
            </span>
          </p>
        </div>
        {sinceReturn !== null && (
          <div className="bg-white dark:bg-gray-800/60 rounded-md px-3 py-2">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Since inception
            </p>
            <p
              className={`font-semibold text-sm mt-0.5 ${sinceReturn >= 0 ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
            >
              {sinceReturn >= 0 ? "+" : ""}
              {sinceReturn.toFixed(2)}%
            </p>
          </div>
        )}
        {daily !== null && (
          <div className="bg-white dark:bg-gray-800/60 rounded-md px-3 py-2">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              24h change
            </p>
            <p
              className={`font-semibold text-sm mt-0.5 ${daily >= 0 ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
            >
              {daily >= 0 ? "+" : ""}
              {daily.toFixed(2)}%
            </p>
          </div>
        )}
      </div>
      <p className="text-xs text-blue-500 dark:text-blue-400 mt-3">
        View product ↓
      </p>
    </div>
  );
}

function MyInvestmentsSection({
  walletAddress,
  rpcUrl,
  products,
  refreshTrigger,
  onProductClick,
}: {
  walletAddress: string;
  rpcUrl: string;
  products: Product[];
  refreshTrigger: number;
  onProductClick: (vaultAddress: string) => void;
}) {
  const [holdings, setHoldings] = useState<OnChainHolding[]>([]);
  const [holdingsLoading, setHoldingsLoading] = useState(true);

  // Fetch on-chain holdings independently from the registry
  // This runs immediately on mount — doesn't wait for the products prop
  useEffect(() => {
    if (!walletAddress || !rpcUrl) {
      setHoldings([]);
      setHoldingsLoading(false);
      return;
    }
    const regAddr = (process.env.NEXT_PUBLIC_REGISTRY_ADDRESS || "").trim();
    if (!regAddr) {
      setHoldingsLoading(false);
      return;
    }

    let cancelled = false;
    const fetchHoldings = async () => {
      setHoldingsLoading(true);
      try {
        const provider = getSharedProvider(rpcUrl);
        const registry = new ethers.Contract(
          regAddr,
          REGISTRY_READ_ABI,
          provider,
        );
        const activeFunds: string[] = [...(await registry.getActiveFunds())];

        const results = await sequentialFetch(activeFunds, async (vault) => {
          const fi = await registry.getFundInfo(vault);
          const vaultC = new ethers.Contract(vault, VAULT_SHARE_ABI, provider);
          const comptrollerC = new ethers.Contract(
            fi.comptroller,
            COMPTROLLER_INVESTOR_ABI,
            provider,
          );
          const denomC = new ethers.Contract(
            fi.denominationAsset,
            ["function decimals() view returns (uint8)"],
            provider,
          );

          const [shares, currentValue, decimals] = await Promise.all([
            vaultC.balanceOf(walletAddress) as Promise<bigint>,
            comptrollerC.getInvestorValue(walletAddress) as Promise<bigint>,
            denomC.decimals() as Promise<number>,
          ]);

          return {
            vault,
            fundName: fi.fundName as string,
            comptroller: fi.comptroller as string,
            shareSymbol: fi.shareSymbol as string,
            decimals: Number(decimals),
            shares,
            currentValue,
          };
        });

        if (!cancelled) {
          setHoldings(
            results
              .filter(
                (r): r is PromiseFulfilledResult<any> =>
                  r.status === "fulfilled" && r.value.shares > BigInt(0),
              )
              .map((r) => ({
                vaultAddress: r.value.vault,
                comptrollerAddress: r.value.comptroller,
                productName: r.value.fundName,
                denominationSymbol: r.value.shareSymbol,
                denominationDecimals: r.value.decimals,
                shares: r.value.shares,
                currentValue: r.value.currentValue,
              })),
          );
        }
      } catch {
        // Silently fail — show empty state
      } finally {
        if (!cancelled) setHoldingsLoading(false);
      }
    };
    fetchHoldings();
    return () => {
      cancelled = true;
    };
  }, [walletAddress, rpcUrl, refreshTrigger]);

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
              My Investments
            </h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              On-chain fund share holdings
            </p>
          </div>
          <ExchangeRateDisplay />
        </div>
      </div>

      {holdingsLoading ? (
        <div className="p-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="animate-pulse rounded-lg border border-gray-200 dark:border-gray-700 p-4 space-y-3"
              >
                <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-2/3" />
                <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-1/3" />
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <div className="h-10 bg-gray-200 dark:bg-gray-700 rounded" />
                  <div className="h-10 bg-gray-200 dark:bg-gray-700 rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : holdings.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-blue-50 dark:bg-blue-900/30 mb-4">
            <svg
              className="w-6 h-6 text-blue-500"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          </div>
          <p className="text-sm font-medium text-gray-900 dark:text-white">
            No investments yet
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            Browse available funds below and make your first investment
          </p>
          <button
            onClick={() => {
              const el = document.getElementById("available-products");
              el?.scrollIntoView({ behavior: "smooth" });
            }}
            className="mt-4 inline-flex items-center px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
          >
            Browse Funds
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5">
          {holdings.map((h) => (
            <HoldingCard
              key={h.vaultAddress}
              h={h}
              onProductClick={onProductClick}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── LazyProductCard ──────────────────────────────────────────────────────────
// Enriches product details (sharePrice, fees, denomination) only when the card
// scrolls into view. Uses IntersectionObserver to trigger a single RPC fetch.

function LazyProductCard({
  product: initialProduct,
  rpcUrl,
  onBuy,
  onRedeem,
  onViewDetails,
  onGetTokens,
  onEnriched,
  devMode = false,
}: {
  product: Product;
  rpcUrl: string;
  onBuy: (p: Product) => void;
  onRedeem: (p: Product) => void;
  onViewDetails: (p: Product) => void;
  onGetTokens: (p: Product) => void;
  onEnriched: (p: Product) => void;
  devMode?: boolean;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [product, setProduct] = useState(initialProduct);
  const [enriched, setEnriched] = useState(false);
  const [enriching, setEnriching] = useState(false);

  // Keep in sync if parent re-fetches the list
  useEffect(() => {
    if (!enriched) setProduct(initialProduct);
  }, [initialProduct, enriched]);

  useEffect(() => {
    if (enriched || enriching) return;
    const el = cardRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        setEnriching(true);

        const provider = getSharedProvider(rpcUrl);
        const vaultC = new ethers.Contract(
          product.vaultAddress,
          VAULT_READ_ABI,
          provider,
        );
        const comptrollerC = new ethers.Contract(
          product.comptrollerAddress,
          COMPTROLLER_READ_ABI,
          provider,
        );
        const denomC = new ethers.Contract(
          product.denominationAsset,
          ERC20_READ_ABI,
          provider,
        );

        Promise.all([
          vaultC.sharePrice() as Promise<bigint>,
          vaultC.totalGav() as Promise<bigint>,
          comptrollerC.getFees() as Promise<[bigint, bigint, bigint, bigint]>,
          denomC.symbol() as Promise<string>,
          denomC.decimals() as Promise<number>,
        ])
          .then(
            ([
              sharePrice,
              totalGav,
              feeTuple,
              denominationSymbol,
              denominationDecimals,
            ]) => {
              const enrichedProduct: Product = {
                ...product,
                sharePrice,
                totalGav,
                denominationSymbol,
                denominationDecimals: Number(denominationDecimals),
                fees: {
                  managementFeeBps: Number(feeTuple[0]),
                  performanceFeeBps: Number(feeTuple[1]),
                  entryFeeBps: Number(feeTuple[2]),
                  exitFeeBps: Number(feeTuple[3]),
                },
              };
              setProduct(enrichedProduct);
              setEnriched(true);
              onEnriched(enrichedProduct);
            },
          )
          .catch(() => setEnriched(true)) // show what we have even if enrichment fails
          .finally(() => setEnriching(false));
      },
      { rootMargin: "200px" }, // start loading 200px before card is visible
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [enriched, enriching, product.vaultAddress, rpcUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  const formatFee = formatBps;

  return (
    <div ref={cardRef} id={`product-${product.vaultAddress}`} className="p-5">
      {/* Product header */}
      <div className="flex justify-between items-start mb-4">
        <div>
          <h4 className="text-base font-semibold text-gray-900 dark:text-white">
            {product.name}
          </h4>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
            {product.description}
          </p>
        </div>
        <span
          className={`text-xs px-2.5 py-1 rounded-full font-semibold ${
            product.active
              ? "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400"
              : "bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400"
          }`}
        >
          {product.active ? "Open" : "Closed"}
        </span>
      </div>

      {/* Key metrics — show skeleton while enriching */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
        <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 text-center">
          <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            NAV/Share
          </p>
          {enriching ? (
            <div className="h-6 bg-gray-200 dark:bg-gray-600 rounded animate-pulse mt-1" />
          ) : (
            <p className="text-lg font-semibold text-gray-900 dark:text-white mt-1">
              {product.sharePrice > BigInt(0)
                ? `${parseFloat(ethers.formatUnits(product.sharePrice, 18)).toFixed(4)} ${product.denominationSymbol}`
                : "—"}
            </p>
          )}
        </div>
        <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 text-center">
          <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Min. Investment
          </p>
          <p className="text-lg font-semibold text-gray-900 dark:text-white mt-1">
            {product.minimumInvestment} {product.denominationSymbol || "…"}
          </p>
        </div>
        <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 text-center">
          <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Management Fee
          </p>
          {enriching ? (
            <div className="h-6 bg-gray-200 dark:bg-gray-600 rounded animate-pulse mt-1" />
          ) : (
            <>
              <p className="text-lg font-semibold text-gray-900 dark:text-white mt-1">
                {formatFee(product.fees.managementFeeBps)}
              </p>
              {product.fees.managementFeeBps > 0 && (
                <p className="text-[10px] text-gray-400 dark:text-gray-500">
                  Annual
                </p>
              )}
            </>
          )}
        </div>
        <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 text-center">
          <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Performance Fee
          </p>
          {enriching ? (
            <div className="h-6 bg-gray-200 dark:bg-gray-600 rounded animate-pulse mt-1" />
          ) : (
            <>
              <p className="text-lg font-semibold text-gray-900 dark:text-white mt-1">
                {formatFee(product.fees.performanceFeeBps)}
              </p>
              {product.fees.performanceFeeBps > 0 && (
                <p className="text-[10px] text-gray-400 dark:text-gray-500">
                  On profits
                </p>
              )}
            </>
          )}
        </div>
      </div>

      {/* Entry/Exit fees */}
      {enriched && (
        <div className="flex items-center gap-4 text-xs text-gray-500 dark:text-gray-400 mb-4">
          <span>Entry Fee: {formatFee(product.fees.entryFeeBps)}</span>
          <span>•</span>
          <span>Exit Fee: {formatFee(product.fees.exitFeeBps)}</span>
        </div>
      )}

      {/* Performance Summary — NAV-based historical metrics */}
      <div className="mt-4">
        <PerformanceSummaryCard
          fundId={product.vaultAddress}
          collapsible={true}
        />
      </div>

      {/* Live risk metrics — collapsed by default to reduce clutter */}
      {product.targetAllocation && product.targetAllocation.length > 0 && (
        <div className="mt-3">
          <ProductRiskMetrics
            vaultAddress={product.vaultAddress}
            targetAllocation={product.targetAllocation}
            collapsible={true}
          />
        </div>
      )}

      {/* Action buttons */}
      <div className="flex justify-end gap-3 flex-wrap mt-4">
        {/* View Details hidden from investors — links to product page which shows allocation
        <button onClick={() => onViewDetails(product)} className="px-4 py-2 text-sm font-medium text-blue-600 dark:text-blue-400 border border-blue-600 dark:border-blue-400 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors">View Details</button>
        */}
        {devMode && (
          <button
            onClick={() => onGetTokens(product)}
            className="px-4 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400 border border-emerald-600 dark:border-emerald-500 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors"
          >
            Get Test Tokens
          </button>
        )}
        <button
          onClick={() => onRedeem(product)}
          disabled={!product.active}
          className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          Redeem
        </button>
        <button
          onClick={() => onBuy(product)}
          disabled={!product.active}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          Invest Now
        </button>
      </div>
    </div>
  );
}

// ─── AvailableProductsSection ─────────────────────────────────────────────────

function AvailableProductsSection({
  products,
  loading,
  error,
  rpcUrl,
  onBuy,
  onRedeem,
  onViewDetails,
  onGetTokens,
  onProductEnriched,
  devMode = false,
}: {
  products: Product[];
  loading: boolean;
  error: string | null;
  rpcUrl: string;
  onBuy: (product: Product) => void;
  onRedeem: (product: Product) => void;
  onViewDetails: (product: Product) => void;
  onGetTokens: (product: Product) => void;
  onProductEnriched: (product: Product) => void;
  devMode?: boolean;
}) {
  if (loading) {
    return (
      <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm p-6">
        <div className="animate-pulse space-y-4">
          <div className="h-6 bg-gray-200 dark:bg-gray-700 rounded w-1/3"></div>
          <div className="h-32 bg-gray-200 dark:bg-gray-700 rounded"></div>
          <div className="h-32 bg-gray-200 dark:bg-gray-700 rounded"></div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm p-6">
        <p className="text-red-600 dark:text-red-400 text-sm">{error}</p>
      </div>
    );
  }

  return (
    <div
      id="available-products"
      className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
          Available Products
        </h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
          Funds available for investment
        </p>
      </div>

      {products.length === 0 ? (
        <div className="px-5 py-8 text-center">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            No products available at this time
          </p>
        </div>
      ) : (
        <div className="divide-y divide-gray-200 dark:divide-gray-700">
          {products.map((product) => (
            <LazyProductCard
              key={product.vaultAddress}
              product={product}
              rpcUrl={rpcUrl}
              onBuy={onBuy}
              onRedeem={onRedeem}
              onViewDetails={onViewDetails}
              onGetTokens={onGetTokens}
              onEnriched={onProductEnriched}
              devMode={devMode}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── InvestorDashboard ────────────────────────────────────────────────────────

export default function InvestorDashboard({
  walletAddress,
}: InvestorDashboardProps) {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [buyingProduct, setBuyingProduct] = useState<Product | null>(null);
  const [redeemingProduct, setRedeemingProduct] = useState<Product | null>(
    null,
  );
  const [mintingProduct, setMintingProduct] = useState<Product | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [onChainHolding, setOnChainHolding] = useState<{
    tokenAddress: string;
    symbol: string;
    decimals: number;
    rawBalance: bigint;
    formattedBalance: string;
  } | null>(null);

  const [rpcUrl] = useState(() => getPublicRpcUrl());
  const [registryAddress] = useSharedAddress(
    SHARED_ADDRESS_KEYS.registryAddress,
    process.env.NEXT_PUBLIC_REGISTRY_ADDRESS || "",
  );
  const devPrefillKey = useDevPrefillKey();
  const [privateKey, setPrivateKey] = useSharedAddress(
    SHARED_ADDRESS_KEYS.privateKey,
    "",
  );
  useEffect(() => {
    if (devPrefillKey && !privateKey) setPrivateKey(devPrefillKey);
  }, [devPrefillKey]);

  // Fetch the real on-chain denomination asset balance for the signer when the buy modal opens
  useEffect(() => {
    if (!buyingProduct || !privateKey || !rpcUrl) {
      setOnChainHolding(null);
      return;
    }
    let cancelled = false;
    const fetchHolding = async () => {
      try {
        const signerAddr = new ethers.Wallet(privateKey).address;
        const provider = getSharedProvider(rpcUrl);
        const tokenContract = new ethers.Contract(
          buyingProduct.denominationAsset,
          ERC20_READ_ABI,
          provider,
        );
        const [rawBalance, decimals, symbol]: [bigint, number, string] =
          await Promise.all([
            tokenContract.balanceOf(signerAddr) as Promise<bigint>,
            tokenContract.decimals() as Promise<number>,
            tokenContract.symbol() as Promise<string>,
          ]);
        if (!cancelled) {
          setOnChainHolding({
            tokenAddress: buyingProduct.denominationAsset,
            symbol,
            decimals: Number(decimals),
            rawBalance,
            formattedBalance: ethers.formatUnits(rawBalance, decimals),
          });
        }
      } catch {
        if (!cancelled) setOnChainHolding(null);
      }
    };
    fetchHolding();
    return () => {
      cancelled = true;
    };
  }, [buyingProduct, privateKey, rpcUrl]);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const regAddr = (
        process.env.NEXT_PUBLIC_REGISTRY_ADDRESS || registryAddress
      ).trim();
      if (!regAddr) {
        setProducts([]);
        setError(
          "Registry address not configured — please ask admin to set up blockchain infrastructure.",
        );
        return;
      }

      const provider = getSharedProvider(rpcUrl);

      const code = await provider.getCode(regAddr);
      if (code === "0x") {
        throw new Error("Configured registry address has no contract code");
      }

      const registry = new ethers.Contract(
        regAddr,
        REGISTRY_READ_ABI,
        provider,
      );
      const activeFunds: string[] = [...(await registry.getActiveFunds())];

      // Phase 1: lightweight fetch — only fund info from registry (1 call per fund, sequential)
      const results = await sequentialFetch(
        activeFunds,
        async (vault): Promise<Product> => {
          const fi = await registry.getFundInfo(vault);
          const [trackedSymbols, trackedBps] = [
            fi.trackedAssetSymbols || [],
            fi.allocationsBps || [],
          ];

          return {
            vaultAddress: vault,
            comptrollerAddress: fi.comptroller,
            name: fi.fundName,
            description: "",
            minimumInvestment: "0",
            fundManagerAddress: fi.manager,
            targetAllocation: toAllocationSlices(
              trackedSymbols.map((symbol: string, index: number) => ({
                symbol,
                targetBps: Number(trackedBps[index] ?? 0),
              })),
            ),
            // Placeholder values — enriched lazily when card scrolls into view
            sharePrice: BigInt(0),
            totalGav: BigInt(0),
            denominationAsset: fi.denominationAsset,
            denominationSymbol: "",
            denominationDecimals: 18,
            fees: {
              managementFeeBps: 0,
              performanceFeeBps: 0,
              entryFeeBps: 0,
              exitFeeBps: 0,
            },
            owner: fi.manager,
            active: fi.isActive ?? true,
          };
        },
      );

      setProducts(
        results
          .filter(
            (r): r is PromiseFulfilledResult<Product> =>
              r.status === "fulfilled",
          )
          .map((r) => r.value),
      );
    } catch (err: any) {
      setError(
        err?.message ?? "Failed to load products from on-chain registry",
      );
    } finally {
      setLoading(false);
    }
  }, [rpcUrl, registryAddress]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const handleBuy = (product: Product) => {
    setBuyingProduct(product);
  };

  const handleRedeem = (product: Product) => {
    setRedeemingProduct(product);
  };

  const handleViewDetails = (product: Product) => {
    router.push(`/products/${product.vaultAddress}`);
  };

  const handleBuySuccess = () => {
    setBuyingProduct(null);
    fetchProducts();
    setRefreshTrigger((t) => t + 1);
  };

  const handleRedeemSuccess = (_amount: string) => {
    setRedeemingProduct(null);
    fetchProducts();
    setRefreshTrigger((t) => t + 1);
  };

  const handleProductClick = (vaultAddress: string) => {
    const el = document.getElementById(`product-${vaultAddress}`);
    if (!el) return;
    // Offset for the sticky header (~72px) so the product name is visible
    const y = el.getBoundingClientRect().top + window.scrollY - 80;
    window.scrollTo({ top: y, behavior: "smooth" });
  };

  const handleMintTokensSuccess = () => {
    setMintingProduct(null);
    // Re-fetch on-chain holding so BuyModal reflects the new balance next time
    if (buyingProduct) {
      setBuyingProduct({ ...buyingProduct });
    }
  };

  return (
    <div className="space-y-6">
      {/* My Investments - shows investor's fund share holdings */}
      <MyInvestmentsSection
        walletAddress={walletAddress}
        rpcUrl={rpcUrl}
        products={products}
        refreshTrigger={refreshTrigger}
        onProductClick={handleProductClick}
      />

      {/* My Wallet - shows on-chain assets in connected wallet (ETH, USDC, etc.) */}
      <WalletAssetsSection
        walletAddress={walletAddress}
        rpcUrl={rpcUrl}
        products={products}
      />

      {/* My Private Trades — shows revealed ZK trades on funds this investor holds */}
      {products.length > 0 && <PrivateTradeRevealViewer rpcUrl={rpcUrl} />}

      {/* Available Products — performance + risk; no target-allocation breakdown for investors */}
      <AvailableProductsSection
        products={products}
        loading={loading}
        error={error}
        rpcUrl={rpcUrl}
        onBuy={handleBuy}
        onRedeem={handleRedeem}
        onViewDetails={handleViewDetails}
        onGetTokens={(product) => setMintingProduct(product)}
        devMode={process.env.NEXT_PUBLIC_DEV_MODE === "true"}
        onProductEnriched={(enriched) => {
          // Update the product in state so modals get the enriched data
          setProducts((prev) =>
            prev.map((p) =>
              p.vaultAddress === enriched.vaultAddress ? enriched : p,
            ),
          );
        }}
      />

      {/* Buy Modal */}
      {buyingProduct && (
        <ModalPortal>
          <BuyModal
            product={buyingProduct}
            investorHolding={onChainHolding}
            rpcUrl={rpcUrl}
            privateKey={privateKey}
            onClose={() => setBuyingProduct(null)}
            onSuccess={handleBuySuccess}
          />
        </ModalPortal>
      )}

      {/* Mint Tokens Modal (dev mode only) */}
      {process.env.NEXT_PUBLIC_DEV_MODE === "true" && mintingProduct && (
        <ModalPortal>
          <MintTokensModal
            product={mintingProduct}
            rpcUrl={rpcUrl}
            privateKey={privateKey}
            onClose={() => setMintingProduct(null)}
            onSuccess={handleMintTokensSuccess}
          />
        </ModalPortal>
      )}

      {/* Redeem Modal */}
      {redeemingProduct && (
        <ModalPortal>
          <RedeemModal
            product={redeemingProduct}
            walletAddress={walletAddress}
            rpcUrl={rpcUrl}
            privateKey={privateKey}
            onClose={() => setRedeemingProduct(null)}
            onSuccess={handleRedeemSuccess}
          />
        </ModalPortal>
      )}
    </div>
  );
}
