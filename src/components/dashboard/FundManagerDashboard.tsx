"use client";

/**
 * FundManagerDashboard component
 *
 * Renders the fund manager view:
 * - ManagedProductCard: name, symbol, NAV, AUM, active status, full fee structure,
 *   allocation summary badges, and buttons to edit fees / edit allocation
 * - InvestorListTable: investor addresses + share balances
 * - FeeConfigPanel: modal to update fees via PUT /api/products/[vaultAddress]/fees
 * - AllocationConfigPanel: modal to update target allocation via
 *   PUT /api/products/[vaultAddress]/allocation
 *
 * Does NOT render investor actions (holdings, buy modal). (Req 6.9)
 *
 * Requirements: 6.1–6.10
 */

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { ethers } from "ethers";
import { getSharedProvider, sequentialFetch } from "@/lib/rpcProvider";
import { getPublicRpcUrl } from "@/lib/publicRpc";
import type { Product, FeeStructure, AllocationSlice } from "@/types/dashboard";
import { ExchangeRateDisplay } from "@/components/common";
import { ModalPortal } from "@/components/common/ModalPortal";
import SymbolAutocomplete from "./SymbolAutocomplete";
import { useDevPrefillKey } from "@/hooks/useDevPrefillKey";
import {
  SHARED_ADDRESS_KEYS,
  TOKENS_LIST_STORAGE_KEY,
  useSharedAddress,
} from "@/hooks/useSharedAddress";
import { readSharedStorageValue } from "@/lib/sharedStorage";
import { toAllocationSlices, toOnChainAllocations } from "@/lib/allocation";
import ProductRiskMetrics from "./ProductRiskMetrics";
import PerformanceSummaryCard from "./PerformanceSummaryCard";
import { useRiskAlerts, type RiskSnapshot } from "@/hooks/useRiskAlerts";
import RiskAlertModal from "@/components/risk/RiskAlertModal";
import RiskAlertBanner from "@/components/risk/RiskAlertBanner";
import RiskThresholdConfigPanel from "@/components/risk/RiskThresholdConfigPanel";
import PrivateTradeRevealViewer from "./PrivateTradeRevealViewer";
import RevealTradePanel from "./fundmanager/RevealTradePanel";
import RebalanceExecutionModal from "./fundmanager/RebalanceExecutionModal";
import {
  computeRebalanceTrades,
  buildTokenRegistry,
  fetchSpotPrices,
  fetchAdapterRates,
  applyAdapterRatesToTrades,
} from "@/lib/rebalance";
import type { RebalanceTrade } from "@/lib/rebalance";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface FundManagerDashboardProps {
  walletAddress: string;
  initialArtifacts?: Record<string, { abi: any; bytecode: any }>;
}

/** Full-viewport loading overlay (avoids `fixed` being clipped inside transformed parents). */
function ViewportBlockingOverlay({ label }: { label: string }) {
  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[200] flex items-center justify-center bg-black/45 p-4"
        role="alertdialog"
        aria-busy="true"
        aria-label={label}
      >
        <div className="flex flex-col items-center gap-4 rounded-xl bg-white px-10 py-8 shadow-2xl dark:bg-gray-800">
          <span
            className="h-12 w-12 rounded-full border-4 border-emerald-200 border-t-emerald-600 animate-spin"
            aria-hidden
          />
          <p className="text-sm font-medium text-gray-900 dark:text-white">
            {label}
          </p>
        </div>
      </div>
    </ModalPortal>
  );
}

// ─── CreateProductModal ───────────────────────────────────────────────────────

const ASSET_CLASSES = [
  "Cryptocurrency",
  "Stablecoin",
  "ETF",
  "Stock",
  "Tokenized Asset",
];
const PRICE_SOURCES: AllocationSlice["priceSource"][] = [
  "binance",
  "dzengi",
  "finnhub",
];
const DENOMINATION_ASSETS = [
  { symbol: "USDC", name: "USD Coin", decimals: 6 },
  { symbol: "USDT", name: "Tether", decimals: 6 },
  { symbol: "ETH", name: "Ethereum", decimals: 18 },
  { symbol: "BTC", name: "Bitcoin", decimals: 8 },
  { symbol: "DAI", name: "Dai Stablecoin", decimals: 18 },
  { symbol: "WETH", name: "Wrapped Ether", decimals: 18 },
  { symbol: "WBTC", name: "Wrapped Bitcoin", decimals: 8 },
];

// ─── Blockchain helpers (from FundDeployerClient) ────────────────────────────

type ArtifactEntry = { abi: any; bytecode: any };

type TokenInfo = {
  address: string;
  symbol: string;
  decimals: number;
};

type FactorySummary = {
  owner: string;
  registry: string;
  whitelistEnabled: boolean;
  deployedFundCount: number;
  deployedVaults: string[];
};

const ANVIL_ACCOUNTS = [
  {
    label: "Account 0 (Deployer)",
    pk: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  },
  {
    label: "Money",
    pk: "0x1ee87d4123a8b33285f2952db1692573c0c25f493caa5b5d236beb936a76f3be",
  },
  {
    label: "Account 1",
    pk: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  },
  {
    label: "Account 2",
    pk: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  },
  {
    label: "Account 3",
    pk: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  },
  {
    label: "Account 4",
    pk: "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926b",
  },
];

const DEFAULT_FACTORY_ABI = [
  "function createFund(address _denominationAsset,string _fundName,string _shareSymbol,uint16 _managementFeeBps,uint16 _performanceFeeBps,uint16 _entryFeeBps,uint16 _exitFeeBps,string[] _assetSymbols,uint16[] _allocationsBps) returns (address,address)",
  "function owner() view returns (address)",
  "function registry() view returns (address)",
  "function allowDenominationAsset(address _asset)",
  "function disallowDenominationAsset(address _asset)",
  "function allowedDenominationAssets(address) view returns (bool)",
  "function setDenominationWhitelistEnabled(bool _enabled)",
  "function denominationWhitelistEnabled() view returns (bool)",
  "function getDeployedFundCount() view returns (uint256)",
  "function deployedVaults(uint256) view returns (address)",
  "event FundCreated(address indexed manager,address indexed vault,address indexed comptroller,address denominationAsset,string fundName,string shareSymbol,uint256 timestamp)",
];

// Read-only registry ABI used for getActiveFunds enrichment in fetchProducts
const REGISTRY_READ_ABI = [
  "function getActiveFunds() view returns (address[])",
  "function getFundsByManager(address _manager) view returns (address[])",
  "function getFundInfo(address _vault) view returns ((address manager,address vault,address comptroller,address denominationAsset,string fundName,string shareSymbol,uint256 inceptionTimestamp,bool isActive,string[] trackedAssetSymbols,uint16[] allocationsBps))",
];

// Read-only Vault ABI for enriching on-chain stubs
const VAULT_READ_ABI = [
  "function sharePrice() view returns (uint256)",
  "function totalGav() view returns (uint256)",
  "function getAllocations() view returns (string[] symbols, uint16[] bps)",
];

const VAULT_MANAGER_ABI = [
  "function setAllocations(string[] _symbols, uint16[] _bps)",
];

// Read-only Comptroller ABI for enriching on-chain stubs
const COMPTROLLER_READ_ABI = [
  "function getFees() view returns (uint16 management, uint16 performance, uint16 entry, uint16 exit)",
  "function previewDeposit(uint256 amount) view returns (uint256)",
  "function previewRedeem(uint256 shares) view returns (uint256 amount)",
  "function getSharePrice() view returns (uint256)",
  "function getTotalAssets() view returns (uint256)",
  "function getShareBalance(address investor) view returns (uint256)",
  "function getInvestorValue(address investor) view returns (uint256)",
];

// Write fragments used after fund creation to configure the Comptroller
// for ZK private trading (PTM + adapter whitelist).
const COMPTROLLER_SETUP_ABI = [
  "function setPrivateTradeManager(address _mgr) external",
  "function allowAdapter(address _adapter) external",
];

// Comptroller event fragment used to subscribe to investor deposits.
const COMPTROLLER_DEPOSIT_ABI = [
  "event Deposit(address indexed investor, address indexed asset, uint256 amount, uint256 shares)",
] as const;

const ERC20_BALANCE_ABI = [
  "function balanceOf(address) view returns (uint256)",
] as const;

const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const ETH_SENTINEL = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";

// Read-only ERC-20 ABI for denomination asset metadata
const ERC20_READ_ABI = [
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
];

function shortAddress(value: string | null | undefined) {
  if (!value) return "—";
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function normaliseError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const e = error as {
      shortMessage?: string;
      reason?: string;
      message?: string;
    };
    const msg = e.shortMessage || e.reason || e.message || "Unknown error";
    if (msg.includes("missing revert data") || msg.includes("CALL_EXCEPTION")) {
      return `${msg} — Verify NEXT_PUBLIC_FACTORY_ADDRESS / RPC chain, and denomination whitelist if enabled.`;
    }
    return msg;
  }
  return "Unknown error";
}

type DepositCursor = {
  blockNumber: number;
  logIndex: number;
};

type LiveVaultHolding = {
  symbol: string;
  quantity: number;
  currentPrice: number;
  currentValue: number;
  metadata: {
    assetClass: string | undefined;
    targetPct: number | undefined;
  };
};

function buildPendingDepositStorageKey(comptrollerAddress: string): string {
  return `fund-manager:pending-deposit:${comptrollerAddress.toLowerCase()}`;
}

function buildPendingDepositCursorStorageKey(comptrollerAddress: string): string {
  return `fund-manager:pending-deposit-cursor:${comptrollerAddress.toLowerCase()}`;
}

function readStoredPendingDepositAmount(storageKey: string): bigint | null {
  if (typeof window === "undefined") return null;
  const value = localStorage.getItem(storageKey);
  if (!value) return null;

  try {
    const amount = BigInt(value);
    return amount > 0n ? amount : null;
  } catch {
    localStorage.removeItem(storageKey);
    return null;
  }
}

function writeStoredPendingDepositAmount(
  storageKey: string,
  amount: bigint | null,
): void {
  if (typeof window === "undefined") return;
  if (amount && amount > 0n) {
    localStorage.setItem(storageKey, amount.toString());
    return;
  }
  localStorage.removeItem(storageKey);
}

function readStoredDepositCursor(storageKey: string): DepositCursor | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(storageKey);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as {
      blockNumber?: number;
      logIndex?: number;
    };
    if (
      typeof parsed.blockNumber === "number" &&
      Number.isFinite(parsed.blockNumber) &&
      typeof parsed.logIndex === "number" &&
      Number.isFinite(parsed.logIndex)
    ) {
      return {
        blockNumber: parsed.blockNumber,
        logIndex: parsed.logIndex,
      };
    }
  } catch {
    // Ignore malformed persisted cursors.
  }

  localStorage.removeItem(storageKey);
  return null;
}

function writeStoredDepositCursor(
  storageKey: string,
  cursor: DepositCursor,
): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(storageKey, JSON.stringify(cursor));
}

function isEventAfterCursor(
  event: ethers.EventLog,
  cursor: DepositCursor | null,
): boolean {
  if (!cursor) return true;
  return (
    event.blockNumber > cursor.blockNumber ||
    (event.blockNumber === cursor.blockNumber && event.index > cursor.logIndex)
  );
}

function toDepositCursor(event: ethers.EventLog): DepositCursor {
  return {
    blockNumber: event.blockNumber,
    logIndex: event.index,
  };
}

async function fetchLiveVaultHoldings(
  product: Product,
  rpcUrl?: string,
  trackedSymbols?: string[],
): Promise<LiveVaultHolding[]> {
  if (!rpcUrl) return [];

  const provider = getSharedProvider(rpcUrl);
  const registry = buildTokenRegistry();
  const denomSymbol = product.denominationSymbol || "USDC";
  const denomKey = denomSymbol.toUpperCase();
  const knownDenom = registry[denomKey];

  if (product.denominationAsset) {
    registry[denomKey] = {
      address: product.denominationAsset,
      decimals: product.denominationDecimals || knownDenom?.decimals || 18,
    };
  }

  const symbols = Array.from(
    new Set([
      denomKey,
      ...(
        trackedSymbols?.map((symbol) => symbol.trim().toUpperCase()) ??
        (product.targetAllocation ?? []).map((slice) =>
          slice.symbol.toUpperCase(),
        )
      ),
    ]),
  );
  const priceMap = await fetchSpotPrices(symbols);
  priceMap[denomKey] ??= 1;

  const allocationBySymbol = new Map(
    (product.targetAllocation ?? []).map((slice) => [
      slice.symbol.toUpperCase(),
      slice,
    ]),
  );

  const holdings: Array<LiveVaultHolding | null> = await Promise.all(
    symbols.map(async (symbol) => {
      const token = registry[symbol];
      if (
        !token ||
        token.address === ZERO_ADDR ||
        token.address === ETH_SENTINEL
      ) {
        return null;
      }

      const contract = new ethers.Contract(
        token.address,
        ERC20_BALANCE_ABI,
        provider,
      );
      const balance = (await contract.balanceOf(product.vaultAddress)) as bigint;
      const quantity = Number(ethers.formatUnits(balance, token.decimals));
      const currentPrice = priceMap[symbol] ?? 0;
      const allocation = allocationBySymbol.get(symbol);

      return {
        symbol,
        quantity,
        currentPrice,
        currentValue: quantity * currentPrice,
        metadata: {
          assetClass:
            allocation?.assetClass ??
            (symbol === denomKey ? "Stablecoin" : undefined),
          targetPct: allocation?.targetPct,
        },
      } satisfies LiveVaultHolding;
    }),
  );

  return holdings.filter(
    (holding): holding is LiveVaultHolding => holding !== null,
  );
}

function buildTrackedSymbols(
  ...allocations: Array<AllocationSlice[] | undefined>
): string[] {
  return Array.from(
    new Set(
      allocations.flatMap((allocation) =>
        (allocation ?? []).map((slice) => slice.symbol.trim().toUpperCase()),
      ),
    ),
  );
}

function getRuntimePrivateTradeAdapterAddress(): string {
  return readSharedStorageValue(
    SHARED_ADDRESS_KEYS.privateTradeExchangeAdapterAddress,
    process.env.NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS || '',
  )
}

function getRuntimePrivateTradeManagerAddress(): string {
  return readSharedStorageValue(
    SHARED_ADDRESS_KEYS.privateTradeManagerAddress,
    process.env.NEXT_PUBLIC_PRIVATE_TRADE_MANAGER_ADDRESS || '',
  )
}

async function planProductRebalanceTrades(
  product: Product,
  nextAllocation: AllocationSlice[],
  rpcUrl: string,
  trackedSymbols = buildTrackedSymbols(nextAllocation),
  previousAllocation?: AllocationSlice[],
): Promise<RebalanceTrade[]> {
  const holdingsData = await fetchLiveVaultHoldings(product, rpcUrl, trackedSymbols);
  const priceMap: Record<string, number> = {};

  for (const holding of holdingsData) {
    priceMap[holding.symbol.toUpperCase()] = holding.currentPrice;
  }

  const missingSymbols = trackedSymbols.filter(
    (symbol) => !priceMap[symbol.toUpperCase()],
  );
  if (missingSymbols.length > 0) {
    const extraPrices = await fetchSpotPrices(missingSymbols);
    Object.assign(priceMap, extraPrices);
  }

  const registry = buildTokenRegistry();
  const denomSymbol = product.denominationSymbol || "USDC";
  const denomKey = denomSymbol.toUpperCase();
  const knownDenom = registry[denomKey];

  if (product.denominationAsset) {
    registry[denomKey] = {
      address: product.denominationAsset,
      decimals: product.denominationDecimals || knownDenom?.decimals || 18,
    };
  }

  const denomEntry = registry[denomKey];
  if (!denomEntry || denomEntry.address === ZERO_ADDR) {
    throw new Error(
      `Missing token address for denomination asset ${denomSymbol}. ` +
        `Add NEXT_PUBLIC_MOCK_${denomSymbol.toUpperCase()}_ADDRESS to .env.local.`,
    );
  }
  if (denomEntry.address === ETH_SENTINEL) {
    throw new Error(
      `${denomSymbol} is mapped to the native ETH sentinel (0xEeee…), ` +
        `but the MockExchangeAdapter expects an ERC-20. ` +
        `Set NEXT_PUBLIC_MOCK_${denomSymbol.toUpperCase()}_ADDRESS to the deployed MockERC20 address.`,
    );
  }

  priceMap[denomKey] ??= 1;

  const totalVaultUsd = holdingsData.reduce(
    (sum, holding) => sum + holding.currentValue,
    0,
  );
  if (totalVaultUsd <= 0) {
    return [];
  }

  const trades = computeRebalanceTrades(
    holdingsData,
    nextAllocation,
    totalVaultUsd,
    denomSymbol,
    registry,
    priceMap,
    previousAllocation,
  );
  if (trades.length === 0) {
    return [];
  }

  let refinedTrades = trades;
  const adapterAddr = getRuntimePrivateTradeAdapterAddress();
  if (adapterAddr) {
    try {
      const rates = await fetchAdapterRates(
        trades.map((trade) => ({
          tokenIn: trade.tokenIn,
          tokenOut: trade.tokenOut,
        })),
        adapterAddr,
        rpcUrl,
      );
      refinedTrades = applyAdapterRatesToTrades(trades, rates);
    } catch (rateErr) {
      console.warn(
        "[planProductRebalanceTrades] Adapter rate query failed, using live-price minAmountOut:",
        rateErr,
      );
    }
  }

  return refinedTrades;
}

function parseUint16(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 65535)
    throw new Error(`${label} must be between 0 and 65535 bps`);
  return Math.trunc(value);
}

function parseCsvUppercaseList(value: string, label: string): string[] {
  const items = value
    .split(",")
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);

  if (items.length === 0) {
    throw new Error(`${label} is required`);
  }

  return items;
}

function parseCsvBpsList(value: string, label: string): number[] {
  const items = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  if (items.length === 0) {
    throw new Error(`${label} is required`);
  }

  return items.map((item, index) =>
    parseUint16(Number(item), `${label} item ${index + 1}`),
  );
}

function formatAllocationBps(value: bigint | number | string | undefined) {
  const numericValue =
    typeof value === "bigint" ? Number(value) : Number(value ?? 0);
  if (!Number.isFinite(numericValue)) return "0.00%";
  return `${(numericValue / 100).toFixed(2)}%`;
}

function CreateProductModal({
  onClose,
  onCreated,
  // Lifted signer / factory state from dashboard
  walletAddress,
  pkAddress,
  factoryAddress,
  tokensList,
  factorySummary,
  whitelistAsset,
  onSetWhitelistAsset,
  whitelistAssetAllowed,
  deployLog,
  signerLoading,
  onGetFactoryContract,
  onRefreshFactory,
  onSetWhitelistEnabled,
  onCheckWhitelistAsset,
  onUpdateWhitelistAsset,
  onAppendLog,
}: {
  onClose: () => void;
  onCreated: () => void;
  walletAddress: string;
  pkAddress: string | null;
  factoryAddress: string;
  tokensList: TokenInfo[];
  factorySummary: FactorySummary | null;
  whitelistAsset: string;
  onSetWhitelistAsset: (address: string) => void;
  whitelistAssetAllowed: boolean | null;
  deployLog: string;
  signerLoading: boolean;
  onGetFactoryContract: () => Promise<{
    provider: ethers.JsonRpcProvider;
    signer: ethers.Wallet;
    address: string;
    factory: ethers.Contract;
  }>;
  onRefreshFactory: () => Promise<void>;
  onSetWhitelistEnabled: (enabled: boolean) => Promise<void>;
  onCheckWhitelistAsset: () => Promise<void>;
  onUpdateWhitelistAsset: (allow: boolean) => Promise<void>;
  onAppendLog: (msg: string) => void;
}) {
  // ── Fund creation fields (merged from both) ─────────────────────────────────
  const [fundName, setFundName] = useState("");
  const [description, setDescription] = useState("");
  const [shareSymbol, setShareSymbol] = useState("");
  const [denominationAsset, setDenominationAsset] = useState(""); // on-chain contract address
  const [denominationSymbol, setDenominationSymbol] = useState("USDC"); // for API / display
  const [minimumInvestment, setMinimumInvestment] = useState("100");
  const [managementFee, setManagementFee] = useState(150);
  const [performanceFee, setPerformanceFee] = useState(2000);
  const [entryFee, setEntryFee] = useState(50);
  const [exitFee, setExitFee] = useState(50);
  const [allocation, setAllocation] = useState<AllocationSlice[]>([
    {
      symbol: "BTC",
      targetPct: 40,
      assetClass: "Cryptocurrency",
      priceSource: "binance",
    },
    {
      symbol: "ETH",
      targetPct: 30,
      assetClass: "Cryptocurrency",
      priceSource: "binance",
    },
    {
      symbol: "USDC",
      targetPct: 30,
      assetClass: "Stablecoin",
      priceSource: "binance",
    },
  ]);

  // ── Status (local to createFund) ─────────────────────────────────────────────
  const [status, setStatus] = useState("Idle");
  const [loading, setLoading] = useState(false);
  const [apiResult, setApiResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  // Lock body scroll
  useEffect(() => {
    const scrollY = window.scrollY;
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    return () => {
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.width = "";
      window.scrollTo(0, scrollY);
    };
  }, []);

  const allocationTotal = Math.round(allocation.reduce((sum, a) => sum + a.targetPct, 0) * 100) / 100;
  const allocationValid = Math.abs(allocationTotal - 100) < 0.005;
  const selectedToken = tokensList.find(
    (token) =>
      token.address.toLowerCase() === denominationAsset.trim().toLowerCase(),
  );
  const selectedDenom =
    selectedToken ??
    DENOMINATION_ASSETS.find((d) => d.symbol === denominationSymbol);

  const updateAllocation = (index: number, patch: Partial<AllocationSlice>) =>
    setAllocation((prev) =>
      prev.map((a, i) => (i === index ? { ...a, ...patch } : a)),
    );
  const addAllocationRow = () =>
    setAllocation((prev) => [
      ...prev,
      {
        symbol: "",
        targetPct: 0,
        assetClass: "Cryptocurrency",
        priceSource: "binance",
      },
    ]);
  const removeAllocationRow = (index: number) =>
    setAllocation((prev) => prev.filter((_, i) => i !== index));

  async function createFund() {
    try {
      setLoading(true);
      setApiResult(null);
      if (!fundName.trim()) throw new Error("Fund name is required");
      if (!shareSymbol.trim()) throw new Error("Share symbol is required");
      const denomination =
        denominationAsset.trim() || tokensList[0]?.address || "";
      if (!denomination)
        throw new Error("Denomination asset address is required");
      if (!allocationValid)
        throw new Error("Target allocation must sum to 100%");

      const populatedAllocation = allocation
        .map((row) => ({
          ...row,
          symbol: row.symbol.trim().toUpperCase(),
        }))
        .filter((row) => row.symbol.length > 0);

      const normalizedTrackedAssets = toOnChainAllocations(populatedAllocation);
      if (normalizedTrackedAssets.length === 0) {
        throw new Error("At least one target asset is required");
      }

      const totalBps = normalizedTrackedAssets.reduce(
        (sum, row) => sum + row.targetBps,
        0,
      );
      if (totalBps !== 10_000) {
        throw new Error("Target allocation must sum to 100%");
      }

      const normalizedAllocation = normalizedTrackedAssets.map(
        (row, index) => ({
          ...populatedAllocation[index],
          symbol: row.symbol,
          targetPct: row.targetBps / 100,
        }),
      );

      const mgmt = parseUint16(managementFee, "Management fee");
      const perf = parseUint16(performanceFee, "Performance fee");
      const entry = parseUint16(entryFee, "Entry fee");
      const exitVal = parseUint16(exitFee, "Exit fee");

      const { provider, address, factory } = await onGetFactoryContract();

      // Validate signer matches authenticated wallet
      if (
        walletAddress &&
        address.toLowerCase() !== walletAddress.toLowerCase()
      ) {
        throw new Error(
          `Signer address (${address.slice(0, 6)}...) does not match your authenticated wallet (${walletAddress.slice(0, 6)}...). Please log out and log back in.`,
        );
      }

      const nonce = await provider.getTransactionCount(address, "pending");

      setStatus("Sending fund deployment transaction...");
      const tx = await factory.createFund(
        denomination,
        fundName.trim(),
        shareSymbol.trim(),
        mgmt,
        perf,
        entry,
        exitVal,
        normalizedTrackedAssets.map((row) => row.symbol),
        normalizedTrackedAssets.map((row) => row.targetBps),
        { nonce },
      );
      onAppendLog(`Fund tx sent: ${tx.hash}`);
      const receipt = await tx.wait();
      const iface = new ethers.Interface(DEFAULT_FACTORY_ABI);
      let vaultAddress: string | null = null;
      let comptrollerAddress: string | null = null;

      for (const log of receipt.logs) {
        try {
          const parsed = iface.parseLog(log);
          if (parsed?.name === "FundCreated") {
            vaultAddress = parsed.args.vault as string;
            comptrollerAddress = parsed.args.comptroller as string;
            onAppendLog(`Vault: ${vaultAddress}`);
            onAppendLog(`Comptroller: ${comptrollerAddress}`);
          }
        } catch {
          /* ignore unrelated logs */
        }
      }

      if (!vaultAddress) {
        throw new Error("FundCreated event not found in transaction receipt.");
      }

      onAppendLog(`Fund creation confirmed: ${tx.hash}`);
      setStatus("Fund created on-chain ✓");

      const token =
        typeof window !== "undefined"
          ? (localStorage.getItem("authToken") ??
            localStorage.getItem("auth-token"))
          : null;
      const syncRes = await fetch("/api/products/sync-registry", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ vaultAddress }),
      });
      if (!syncRes.ok) {
        const j = (await syncRes.json().catch(() => ({}))) as {
          error?: string;
        };
        onAppendLog(
          `Registry sync: ${j.error ?? syncRes.status} (fees/risk may need manual sync)`,
        );
      } else {
        onAppendLog("Product metadata synced to app registry.");
      }

      // ── Wire ZK private trading for this vault ───────────────────────────
      // setPrivateTradeManager and allowAdapter are no-ops if the env vars
      // are missing; we log a warning rather than failing fund creation.
      const ptmAddress      = getRuntimePrivateTradeManagerAddress()
      const adapterAddress  = getRuntimePrivateTradeAdapterAddress()

      if (ptmAddress && adapterAddress && comptrollerAddress) {
        try {
          const { signer: factorySigner } = await onGetFactoryContract();
          const comptractSetup = new ethers.Contract(
            comptrollerAddress,
            COMPTROLLER_SETUP_ABI,
            factorySigner,
          );

          setStatus("Setting PrivateTradeManager…");
          const ptmTx = await comptractSetup.setPrivateTradeManager(ptmAddress);
          await ptmTx.wait();
          onAppendLog(`PrivateTradeManager set: ${ptmAddress}`);

          setStatus("Whitelisting exchange adapter…");
          const adapterTx = await comptractSetup.allowAdapter(adapterAddress);
          await adapterTx.wait();
          onAppendLog(`Adapter whitelisted: ${adapterAddress}`);

          setStatus("Fund fully configured ✓");
        } catch (ptmErr) {
          // Non-fatal — fund is created; manager can set PTM manually later.
          onAppendLog(`Warning: PTM setup skipped — ${normaliseError(ptmErr)}`);
        }
      } else {
        onAppendLog(
          "Warning: NEXT_PUBLIC_PRIVATE_TRADE_MANAGER_ADDRESS or " +
          "NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS not set — " +
          "ZK private trading will not be available for this vault.",
        );
      }

      await onRefreshFactory();
      onCreated();
      onClose();
    } catch (error) {
      const message = normaliseError(error);
      onAppendLog(`Create failed: ${message}`);
      setStatus(`Create failed: ${message}`);
      setApiResult({ success: false, message });
    } finally {
      setLoading(false);
    }
  }

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 overflow-y-auto"
        onClick={onClose}
      >
        <div
          className="relative bg-white dark:bg-gray-900 rounded-lg shadow-2xl w-full max-w-5xl my-6"
          onClick={(e) => e.stopPropagation()}
        >
          {/* ── Modal header ─────────────────────────────────────────────────── */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                Create Product
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                Deploy a vault on-chain.
              </p>
            </div>
            <div className="flex items-center gap-4">
              <div className="hidden sm:flex gap-3">
                <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 px-3 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Signer
                  </div>
                  <div className="text-xs font-medium text-gray-900 dark:text-white">
                    {shortAddress(pkAddress)}
                  </div>
                </div>
                <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 px-3 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Deployed
                  </div>
                  <div className="text-xs font-medium text-gray-900 dark:text-white">
                    {factorySummary?.deployedFundCount ?? 0}
                  </div>
                </div>
              </div>
              <button
                onClick={onClose}
                aria-label="Close"
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-2xl leading-none"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="p-6 space-y-6">
            {/* ── Create Fund ───────────────────────────────────────────────── */}
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5">
              <div className="mb-4">
                <h3 className="text-base font-semibold text-gray-900 dark:text-white">
                  Create fund
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Calls{" "}
                  <code className="bg-gray-100 dark:bg-gray-700 px-1 rounded">
                    createFund()
                  </code>{" "}
                  on the factory, then saves the product to the database.
                </p>
              </div>

              {/* Quick denomination asset buttons */}
              {tokensList.length > 0 && (
                <div className="mb-4">
                  <div className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                    Quick denomination assets
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {tokensList.map((token) => (
                      <button
                        key={token.address}
                        type="button"
                        onClick={() => {
                          setDenominationAsset(token.address);
                          setDenominationSymbol(token.symbol);
                        }}
                        className={`px-3 py-1 text-xs border rounded transition-colors ${
                          denominationAsset === token.address
                            ? "bg-green-50 dark:bg-green-900/30 border-green-300 dark:border-green-700 text-green-700 dark:text-green-300"
                            : "bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50"
                        }`}
                      >
                        {token.symbol} · {shortAddress(token.address)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Fund name */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Fund name *
                  </label>
                  <input
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                    value={fundName}
                    onChange={(e) => setFundName(e.target.value)}
                    placeholder="My Fund"
                    required
                  />
                </div>
                {/* Description */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Description
                  </label>
                  <input
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Brief fund strategy description"
                  />
                </div>
                {/* Share symbol */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Share symbol *
                  </label>
                  <input
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none uppercase"
                    value={shareSymbol}
                    onChange={(e) =>
                      setShareSymbol(e.target.value.toUpperCase())
                    }
                    placeholder="MFND"
                  />
                </div>
                {/* Denomination asset (on-chain address) */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Denomination asset (contract address) *
                  </label>
                  <input
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none font-mono"
                    value={denominationAsset}
                    onChange={(e) => setDenominationAsset(e.target.value)}
                    placeholder="0x..."
                  />
                </div>
                {/* TODO: Below section are all dummy data */}
                {/* Minimum investment */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Minimum investment
                  </label>
                  <div className="flex">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className="flex-1 border border-gray-200 dark:border-gray-600 rounded-l-md px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none"
                      value={minimumInvestment}
                      onChange={(e) => setMinimumInvestment(e.target.value)}
                    />
                    <span className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-700 border border-l-0 border-gray-200 dark:border-gray-600 rounded-r-md">
                      {denominationSymbol}
                    </span>
                  </div>
                </div>
                {/* Fees */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Management fee (bps)
                  </label>
                  <input
                    type="number"
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none"
                    value={managementFee}
                    onChange={(e) => setManagementFee(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Performance fee (bps)
                  </label>
                  <input
                    type="number"
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none"
                    value={performanceFee}
                    onChange={(e) => setPerformanceFee(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Entry fee (bps)
                  </label>
                  <input
                    type="number"
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none"
                    value={entryFee}
                    onChange={(e) => setEntryFee(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Exit fee (bps)
                  </label>
                  <input
                    type="number"
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none"
                    value={exitFee}
                    onChange={(e) => setExitFee(Number(e.target.value))}
                  />
                </div>
              </div>

              {/* Target allocation */}
              <div className="mt-4">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Target allocation
                </label>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                  Type 2+ letters for suggestions. Price source auto-detected.
                </p>
                <div className="grid grid-cols-[2fr_70px_1fr_24px] gap-2 mb-1.5 px-1">
                  <span className="text-xs font-medium text-gray-600 dark:text-gray-400">
                    Asset symbol
                  </span>
                  <span className="text-xs font-medium text-gray-600 dark:text-gray-400 text-center">
                    %
                  </span>
                  <span className="text-xs font-medium text-gray-600 dark:text-gray-400">
                    Type
                  </span>
                  <span />
                </div>
                <div className="space-y-1.5">
                  {allocation.map((row, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-[2fr_70px_1fr_24px] gap-2 items-center"
                    >
                      <SymbolAutocomplete
                        value={row.symbol}
                        onChange={(symbol, assetClass, priceSource) =>
                          updateAllocation(i, {
                            symbol,
                            assetClass,
                            priceSource: priceSource as "binance" | "dzengi",
                          })
                        }
                        className="border border-gray-200 dark:border-gray-600 rounded px-2 py-1.5 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none uppercase"
                      />
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.1"
                        placeholder="%"
                        className="border border-gray-200 dark:border-gray-600 rounded px-2 py-1.5 text-sm text-center text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none"
                        value={row.targetPct}
                        onChange={(e) =>
                          updateAllocation(i, {
                            targetPct: parseFloat(e.target.value) || 0,
                          })
                        }
                      />
                      <select
                        className="border border-gray-200 dark:border-gray-600 rounded px-1.5 py-1.5 text-xs text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none"
                        value={row.assetClass}
                        onChange={(e) =>
                          updateAllocation(i, { assetClass: e.target.value })
                        }
                      >
                        {ASSET_CLASSES.map((ac) => (
                          <option key={ac} value={ac}>
                            {ac}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => removeAllocationRow(i)}
                        disabled={allocation.length === 1}
                        className="text-gray-400 dark:text-gray-500 hover:text-red-500 disabled:opacity-30 text-lg leading-none"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={addAllocationRow}
                  className="mt-2 text-xs text-blue-600 hover:underline"
                >
                  + Add asset
                </button>
                <div
                  className={`mt-1.5 text-sm font-medium ${allocationValid ? "text-green-600" : "text-red-600"}`}
                >
                  Total: {allocationTotal.toFixed(1)}%{" "}
                  {allocationValid ? "✓" : "(must equal 100%)"}
                </div>
              </div>

              {apiResult && (
                <p
                  role="alert"
                  className={`mt-3 text-sm font-medium ${apiResult.success ? "text-green-600" : "text-red-600"}`}
                >
                  {apiResult.message}
                </p>
              )}

              <div className="flex items-center gap-3 mt-4">
                <button
                  type="button"
                  onClick={createFund}
                  disabled={
                    loading ||
                    !factoryAddress.trim() ||
                    !fundName.trim() ||
                    !shareSymbol.trim() ||
                    !allocationValid
                  }
                  className="px-4 py-2 text-sm font-medium bg-green-600 text-white rounded-md hover:bg-green-700 disabled:opacity-60 transition-colors"
                >
                  {loading ? "Working..." : "Create fund"}
                </button>
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  Manager = connected local signer
                </span>
              </div>
            </div>

            {/* ── Status + Log ─────────────────────────────────────────────── */}
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <div className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 uppercase tracking-wide">
                    Status
                  </div>
                  <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 px-3 py-2 text-sm text-gray-700 dark:text-gray-300">
                    {status}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 uppercase tracking-wide">
                    Deploy log
                  </div>
                  <pre className="p-3 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded text-xs text-gray-700 dark:text-gray-300 max-h-40 overflow-auto whitespace-pre-wrap">
                    {deployLog || "—"}
                  </pre>
                </div>
              </div>
            </div>
          </div>

          {/* ── Modal footer ───────────────────────────────────────────────── */}
          <div className="flex justify-end gap-3 px-6 py-4 border-t border-gray-200 dark:border-gray-700">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

function ManagedProductCard({
  product,
  pkSigner,
  fundId = 1,
  rpcUrl,
  onEditFees,
  onEditAllocation,
  onArchive,
  onRiskUpdate,
  onEditRiskThresholds,
  archiveDisabled,
}: {
  product: Product;
  pkSigner?: ethers.Wallet | null;
  fundId?: number;
  rpcUrl?: string;
  onEditFees: (product: Product) => void;
  onEditAllocation: (product: Product) => void;
  onArchive: (product: Product) => void;
  onRiskUpdate?: (
    vaultAddress: string,
    productName: string,
    snapshot: RiskSnapshot,
  ) => void;
  onEditRiskThresholds?: (product: Product) => void;
  archiveDisabled?: boolean;
}) {
  const router = useRouter();
  const formatFee = (bps: number) => `${(bps / 100).toFixed(2)}%`;
  const pendingDepositStorageKey = useMemo(
    () => buildPendingDepositStorageKey(product.comptrollerAddress),
    [product.comptrollerAddress],
  );
  const pendingDepositCursorStorageKey = useMemo(
    () => buildPendingDepositCursorStorageKey(product.comptrollerAddress),
    [product.comptrollerAddress],
  );
  const pendingDepositCursorRef = useRef<DepositCursor | null>(null);

  // ── Deposit-triggered rebalance state ────────────────────────────────────
  const [pendingDepositAmount, setPendingDepositAmount] = useState<bigint | null>(null);
  const [rebalanceTrades, setRebalanceTrades] = useState<RebalanceTrade[]>([]);
  const [showRebalanceModal, setShowRebalanceModal] = useState(false);
  const [rebalanceLoading, setRebalanceLoading] = useState(false);
  const [rebalanceError, setRebalanceError] = useState<string | null>(null);



  // Live AUM state - calculated from investor holdings with live prices
  const [liveAUM, setLiveAUM] = useState<number | null>(null);
  const [liveNAV, setLiveNAV] = useState<number | null>(null);
  const [navFlash, setNavFlash] = useState<"up" | "down" | null>(null);
  const [holdings, setHoldings] = useState<any[]>([]);

  // Baseline values from on-chain read - used to scale live NAV proportionally.
  const onChainNAVBase =
    product.sharePrice > BigInt(0) ? Number(product.sharePrice) / 1e18 : 0;
  const onChainAUMBase =
    product.totalGav > BigInt(0)
      ? Number(product.totalGav) / 10 ** product.denominationDecimals
      : 0;

  const refreshLiveHoldings = useCallback(async () => {
    try {
      const liveHoldings = await fetchLiveVaultHoldings(product, rpcUrl);
      setHoldings(liveHoldings);
      const totalValue = liveHoldings.reduce(
        (sum, holding) => sum + (holding.currentValue || 0),
        0,
      );
      setLiveAUM(totalValue);
      setLiveNAV(
        onChainAUMBase > 0
          ? onChainNAVBase * (totalValue / onChainAUMBase)
          : totalValue / 1000,
      );
      return liveHoldings;
    } catch (err) {
      console.error("Failed to fetch live AUM:", err);
      return null;
    }
  }, [onChainAUMBase, onChainNAVBase, product, rpcUrl]);

  // Fetch initial holdings data
  useEffect(() => {
    pendingDepositCursorRef.current = readStoredDepositCursor(
      pendingDepositCursorStorageKey,
    );
    setPendingDepositAmount(
      readStoredPendingDepositAmount(pendingDepositStorageKey),
    );
  }, [pendingDepositCursorStorageKey, pendingDepositStorageKey]);

  const clearPendingDeposit = useCallback(() => {
    setPendingDepositAmount(null);
    writeStoredPendingDepositAmount(pendingDepositStorageKey, null);
  }, [pendingDepositStorageKey]);

  useEffect(() => {
    void refreshLiveHoldings();
  }, [refreshLiveHoldings]);

  // Subscribe to Binance WebSocket for real-time price updates
  useEffect(() => {
    if (holdings.length === 0) return;

    // Import binancePriceFeed dynamically to avoid SSR issues
    let unsubscribes: (() => void)[] = [];

    import("@/services/binancePriceFeed").then(({ binancePriceFeed }) => {
      const cryptoSymbols = holdings
        .filter(
          (h: any) =>
            h.metadata?.assetClass === "Cryptocurrency" && h.symbol !== "USDC",
        )
        .map((h: any) => `${h.symbol}USDT`);

      if (cryptoSymbols.length === 0) return;

      unsubscribes = cryptoSymbols.map((symbol: string) => {
        return binancePriceFeed.subscribe(symbol, (sym, price) => {
          const assetSymbol = sym.replace("USDT", "");

          setHoldings((prev) => {
            const updated = prev.map((h) => {
              if (h.symbol === assetSymbol) {
                return {
                  ...h,
                  currentPrice: price,
                  currentValue: h.quantity * price,
                };
              }
              return h;
            });

            const newTotal = updated.reduce(
              (sum, h) => sum + (h.currentValue || 0),
              0,
            );
            const newNAV =
              onChainAUMBase > 0
                ? onChainNAVBase * (newTotal / onChainAUMBase)
                : newTotal / 1000;

            // Trigger flash animation on NAV change
            setLiveNAV((current) => {
              if (newNAV !== null && current !== null && Math.abs(newNAV - current) > 0.001) {
                setNavFlash(newNAV > current ? "up" : "down");
                setTimeout(() => setNavFlash(null), 500);
              }
              return newNAV;
            });

            setLiveAUM(newTotal);

            return updated;
          });
        });
      });
    });

    return () => {
      unsubscribes.forEach((unsub) => unsub());
    };
  }, [holdings.length]);

  // Poll for Comptroller Deposit events using queryFilter so that:
  // 1. Deposits that happened BEFORE the component mounted are caught (look-back).
  // 2. Works with HTTP (Alchemy) providers — eth_newFilter is unreliable; queryFilter
  //    uses eth_getLogs which is stable on every public RPC.
  // 3. Polling every ~12 s (≈ 1 Sepolia block) keeps latency acceptable.
  useEffect(() => {
    if (!rpcUrl || !product.comptrollerAddress) return;

    const LOOK_BACK_BLOCKS = 100;  // ~20 min on Sepolia at 12s/block
    const POLL_INTERVAL_MS = 12_000;

    let lastCheckedBlock = 0;
    let mounted = true;

    async function poll() {
      if (!mounted) return;
      try {
        const provider = getSharedProvider(rpcUrl!);
        const currentBlock = await provider.getBlockNumber();

        // On first run look back LOOK_BACK_BLOCKS; afterwards only new blocks.
        const storedCursor = pendingDepositCursorRef.current;
        const fromBlock =
          lastCheckedBlock === 0
            ? storedCursor
              ? Math.max(0, storedCursor.blockNumber)
              : Math.max(0, currentBlock - LOOK_BACK_BLOCKS)
            : lastCheckedBlock + 1;

        if (fromBlock > currentBlock) return;

        const contract = new ethers.Contract(
          product.comptrollerAddress,
          COMPTROLLER_DEPOSIT_ABI,
          provider,
        );

        const events = await contract.queryFilter(
          contract.filters.Deposit(),
          fromBlock,
          currentBlock,
        );

        lastCheckedBlock = currentBlock;

        const freshEvents = events.filter((event): event is ethers.EventLog =>
          isEventAfterCursor(event as ethers.EventLog, storedCursor),
        );

        if (freshEvents.length > 0) {
          let total = 0n;
          for (const event of freshEvents) {
            total += event.args.amount as bigint;
          }

          const latestCursor = toDepositCursor(
            freshEvents[freshEvents.length - 1],
          );
          pendingDepositCursorRef.current = latestCursor;
          writeStoredDepositCursor(
            pendingDepositCursorStorageKey,
            latestCursor,
          );

          setPendingDepositAmount((prev) => {
            const next = (prev ?? 0n) + total;
            writeStoredPendingDepositAmount(pendingDepositStorageKey, next);
            return next;
          });
        } else if (!storedCursor) {
          const initialCursor = {
            blockNumber: currentBlock,
            logIndex: Number.MAX_SAFE_INTEGER,
          };
          pendingDepositCursorRef.current = initialCursor;
          writeStoredDepositCursor(
            pendingDepositCursorStorageKey,
            initialCursor,
          );
        }
      } catch {
        // Non-fatal — skip this poll tick, retry next interval.
      }
    }

    void poll();
    const timer = setInterval(() => { void poll(); }, POLL_INTERVAL_MS);

    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [
    pendingDepositCursorStorageKey,
    pendingDepositStorageKey,
    product.comptrollerAddress,
    rpcUrl,
  ]);

  // ── Compute deposit-driven rebalance trades and open execution modal ───────
  async function handleDepositRebalanceCTA() {
    if (!pendingDepositAmount || !product.targetAllocation?.length) return;
    setRebalanceLoading(true);
    setRebalanceError(null);
    try {
      const holdingsData = await refreshLiveHoldings();
      if (!holdingsData || holdingsData.length === 0) {
        throw new Error("Failed to fetch live vault holdings");
      }

      // Build price map from live holdings snapshot
      const priceMap: Record<string, number> = {};
      for (const h of holdingsData) priceMap[h.symbol.toUpperCase()] = h.currentPrice;

      // Fetch spot prices for any target symbols missing from holdings
      const missingSymbols = product.targetAllocation
        .map((s) => s.symbol)
        .filter((sym) => !priceMap[sym.toUpperCase()]);
      if (missingSymbols.length > 0) {
        const extra = await fetchSpotPrices(missingSymbols);
        Object.assign(priceMap, extra);
      }

      const registry = buildTokenRegistry();
      const denomSymbol = product.denominationSymbol || "USDC";
      const denomKey = denomSymbol.toUpperCase();
      const knownDenom = registry[denomKey];

      // Rebalance trades must use the fund's actual denomination token, not the
      // latest global mock USDC env var. Older funds on Sepolia were created with
      // different token deployments.
      if (product.denominationAsset) {
        registry[denomKey] = {
          address: product.denominationAsset,
          decimals: product.denominationDecimals || knownDenom?.decimals || 18,
        };
      }

      // Pre-flight: validate denomination asset address is NOT the zero/sentinel address
      const denomEntry = registry[denomKey];
      if (!denomEntry || denomEntry.address === ZERO_ADDR) {
        throw new Error(
          `Missing token address for denomination asset ${denomSymbol}. ` +
          `Add NEXT_PUBLIC_MOCK_${denomSymbol.toUpperCase()}_ADDRESS to .env.local.`
        );
      }
      if (denomEntry.address === ETH_SENTINEL) {
        throw new Error(
          `${denomSymbol} is mapped to the native ETH sentinel (0xEeee…), ` +
          `but the MockExchangeAdapter expects an ERC-20. ` +
          `Set NEXT_PUBLIC_MOCK_${denomSymbol.toUpperCase()}_ADDRESS to the deployed MockERC20 address.`
        );
      }



      const totalVaultUsd = holdingsData.reduce(
        (sum, holding) => sum + holding.currentValue,
        0,
      );
      const trades = computeRebalanceTrades(
        holdingsData,
        product.targetAllocation,
        totalVaultUsd,
        denomSymbol,
        registry,
        priceMap,
      );
      if (trades.length === 0) {
        setRebalanceError(
          "No eligible trades — the vault is already aligned to target allocation or price data is missing.",
        );
        return;
      }

      // Refine minAmountOut using the actual on-chain adapter exchange rate.
      // The MockExchangeAdapter uses a fixed rate set at deployment. If the live
      // market price differs from the adapter's rate, the INSUFFICIENT_OUTPUT check
      // fails. We query pairRates() on-chain and compute:
      //   minAmountOut = (amountIn * pairRate / 1e18) * 995 / 1000
      // This guarantees the check passes regardless of market price drift.
      let refinedTrades = trades
      const adapterAddr = getRuntimePrivateTradeAdapterAddress()
      if (adapterAddr && rpcUrl) {
        try {
          const pairs = trades.map((t) => ({ tokenIn: t.tokenIn, tokenOut: t.tokenOut }))
          const rates = await fetchAdapterRates(pairs, adapterAddr, rpcUrl)
          refinedTrades = applyAdapterRatesToTrades(trades, rates)
        } catch (rateErr) {
          // Non-fatal: keep original live-price-based minAmountOut and warn
          console.warn('[handleDepositRebalanceCTA] Adapter rate query failed, using live-price minAmountOut:', rateErr)
        }
      }

      setRebalanceTrades(refinedTrades);
      setShowRebalanceModal(true);
    } catch (err: unknown) {
      const e = err as { message?: string };
      setRebalanceError(e.message ?? "Failed to compute rebalance trades");
    } finally {
      setRebalanceLoading(false);
    }
  }

  // Use live values if available, otherwise fallback to chain values
  const isChainConnected = product.sharePrice > BigInt(0);

  const displayNAV =
    liveNAV !== null
      ? liveNAV.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : isChainConnected
        ? ethers.formatUnits(product.sharePrice, 18)
        : "0.00";

  const displayAUM =
    liveAUM !== null
      ? liveAUM.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : isChainConnected
        ? ethers.formatUnits(product.totalGav, product.denominationDecimals)
        : "0.00";

  // Flash animation class for NAV
  const navFlashClass =
    navFlash === "up"
      ? "bg-green-100"
      : navFlash === "down"
        ? "bg-red-100"
        : "bg-white";

  const handleViewDetails = () => {
    router.push(`/products/${product.vaultAddress}`);
  };

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex justify-between items-start px-5 pt-5 pb-3">
        <div>
          <p className="text-lg font-bold text-gray-900 dark:text-white">
            {product.name}
          </p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
            {product.description}
          </p>
        </div>
        <span
          className={`text-xs px-2.5 py-1 rounded-full font-semibold ${
            product.active
              ? "bg-emerald-100 text-emerald-700"
              : "bg-gray-100 text-gray-500"
          }`}
        >
          {product.active ? "Active" : "Inactive"}
        </span>
      </div>

      {/* Stats grid - improved layout */}
      <div className="px-5 py-4 border-t border-gray-200 dark:border-gray-700">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
            <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">
              Denomination
            </p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">
              {product.denominationSymbol || "—"}
            </p>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">
              Investment currency
            </p>
          </div>
          <div
            className={`bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 transition-colors duration-300 ${navFlashClass}`}
          >
            <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">
              NAV/Share
            </p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">
              ${displayNAV}
            </p>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">
              Net Asset Value
            </p>
          </div>
          <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
            <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">
              Total AUM
            </p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">
              ${displayAUM}
            </p>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">
              Assets Under Management
            </p>
          </div>
          <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3">
            <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">
              Min. Investment
            </p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">
              {product.minimumInvestment} {product.denominationSymbol}
            </p>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">
              Required minimum
            </p>
          </div>
        </div>
      </div>

      {/* Target allocation */}
      {product.targetAllocation && product.targetAllocation.length > 0 && (
        <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700">
          <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">
            Target Allocation
          </p>
          <div className="flex flex-wrap gap-2">
            {product.targetAllocation.map((slice) => (
              <span
                key={slice.symbol}
                className="text-xs px-2.5 py-1 rounded-full bg-blue-100 text-blue-700 font-medium"
              >
                {slice.symbol} {Number(slice.targetPct).toFixed(2)}%
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Deposit rebalance banner — visible until the manager rebalances or dismisses */}
      {pendingDepositAmount !== null && !showRebalanceModal && (
        <div className="px-5 py-3 border-t border-blue-100 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-blue-800 dark:text-blue-300">
                New deposit detected
              </p>
              <p className="text-xs text-blue-600 dark:text-blue-400 mt-0.5">
                Rebalance to target allocation to deploy the new capital.
              </p>
              {rebalanceError && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1">
                  {rebalanceError}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={
                  rebalanceLoading ||
                  !pkSigner ||
                  !product.targetAllocation?.length
                }
                onClick={() => void handleDepositRebalanceCTA()}
                className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {rebalanceLoading ? "Computing…" : "Rebalance"}
              </button>
              <button
                type="button"
                onClick={() => {
                  clearPendingDeposit();
                  setRebalanceError(null);
                }}
                className="px-2 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:text-blue-900 dark:hover:text-blue-200 transition-colors"
                aria-label="Dismiss"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fee Structure */}
      <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700">
        <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">
          Fee Structure
        </p>
        <div className="grid grid-cols-4 gap-2">
          {[
            {
              label: "Management",
              value: formatFee(product.fees.managementFeeBps),
              desc: "Annual",
            },
            {
              label: "Performance",
              value: formatFee(product.fees.performanceFeeBps),
              desc: "On profits",
            },
            {
              label: "Entry",
              value: formatFee(product.fees.entryFeeBps),
              desc: "On deposit",
            },
            {
              label: "Exit",
              value: formatFee(product.fees.exitFeeBps),
              desc: "On withdrawal",
            },
          ].map(({ label, value, desc }) => (
            <div
              key={label}
              className="text-center bg-gray-50 dark:bg-gray-700 rounded-lg py-2 px-1"
            >
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {label}
              </p>
              <p className="text-base font-semibold text-gray-900 dark:text-white">
                {value}
              </p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500">
                {desc}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700 flex justify-between items-center">
        <div className="flex gap-4">
          <button
            onClick={() => onEditFees(product)}
            className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
          >
            Edit fees
          </button>
          <button
            onClick={() => onEditAllocation(product)}
            className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
          >
            Edit allocation
          </button>
          <button
            onClick={() => onEditRiskThresholds?.(product)}
            className="text-sm font-medium text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 transition-colors"
          >
            Risk thresholds
          </button>
          <button
            type="button"
            onClick={() => onArchive(product)}
            disabled={archiveDisabled}
            className="text-sm font-medium text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Archive
          </button>
        </div>
        <button
          onClick={handleViewDetails}
          className="px-3 py-1.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
        >
          View Details
        </button>
      </div>

      {/* Performance Summary — NAV-based historical metrics */}
      <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700">
        <PerformanceSummaryCard fundId={product.vaultAddress} collapsible={true} />
      </div>

      {/* Risk Metrics with live monitoring */}
      {product.targetAllocation && product.targetAllocation.length > 0 && (
        <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700">
          <ProductRiskMetrics
            vaultAddress={product.vaultAddress}
            targetAllocation={product.targetAllocation}
            onRiskUpdate={(snapshot) =>
              onRiskUpdate?.(product.vaultAddress, product.name, snapshot)
            }
            collapsible={true}
          />
        </div>
      )}

      {/* Rebalance execution modal (deposit trigger) — renders in a portal */}
      {showRebalanceModal && pkSigner && rebalanceTrades.length > 0 && (
        <RebalanceExecutionModal
          title={`Rebalance after deposit — ${product.name}`}
          trades={rebalanceTrades}
          product={{
            vaultAddress: product.vaultAddress,
            comptrollerAddress: product.comptrollerAddress,
            fundId,
          }}
          signer={pkSigner}
          onClose={() => setShowRebalanceModal(false)}
          onSuccess={() => {
            setShowRebalanceModal(false);
            clearPendingDeposit();
            setRebalanceTrades([]);
            void refreshLiveHoldings();
          }}
        />
      )}

    </div>
  );
}

// ─── InvestorListTable ────────────────────────────────────────────────────────

interface InvestorData {
  address: string;
  shares: string;
  investedValue: string;
  currentValue: string;
  pnl: string;
  pnlPct: number;
}

// ─── FeeConfigPanel ───────────────────────────────────────────────────────────

function FeeConfigPanel({
  product,
  rpcUrl,
  privateKey,
  onClose,
}: {
  product: Product;
  rpcUrl: string;
  privateKey: string;
  onClose: () => void;
}) {
  const [fees, setFees] = useState<FeeStructure>({ ...product.fees });
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  // Lock body scroll when modal is open
  useEffect(() => {
    const scrollY = window.scrollY;
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";

    return () => {
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.width = "";
      window.scrollTo(0, scrollY);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setResult(null);
    try {
      if (!privateKey.trim()) {
        throw new Error(
          "Private key required — connect in the signer panel first.",
        );
      }
      const provider = new ethers.JsonRpcProvider(rpcUrl);
      const signer = new ethers.Wallet(privateKey.trim(), provider);
      const comptroller = new ethers.Contract(
        product.comptrollerAddress,
        [
          "function setFees(uint16 _managementFeeBps, uint16 _performanceFeeBps, uint16 _entryFeeBps, uint16 _exitFeeBps)",
        ],
        signer,
      );
      const tx = await comptroller.setFees(
        fees.managementFeeBps,
        fees.performanceFeeBps,
        fees.entryFeeBps,
        fees.exitFeeBps,
      );
      await tx.wait();
      setResult({ success: true, message: "Fees updated on-chain successfully" });
      // Auto-close after a short delay so user sees the success message
      setTimeout(() => onClose(), 1200);
    } catch (err: any) {
      setResult({ success: false, message: normaliseError(err) });
    } finally {
      setSubmitting(false);
    }
  };

  const feeField = (label: string, key: keyof FeeStructure) => (
    <div key={key}>
      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
        {label} (bps)
      </label>
      <input
        type="number"
        min={0}
        max={10000}
        value={fees[key]}
        onChange={(e) =>
          setFees((f) => ({ ...f, [key]: Number(e.target.value) }))
        }
        className="w-full border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:bg-white dark:focus:bg-gray-600 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none transition-colors"
      />
    </div>
  );

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        onClick={onClose}
      >
        <div
          className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-sm p-5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-white">
              Edit Fees — {product.name}
            </h3>
            <button
              onClick={onClose}
              aria-label="Close"
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-400"
            >
              ✕
            </button>
          </div>
          <form onSubmit={handleSubmit} className="space-y-3">
            {feeField("Management", "managementFeeBps")}
            {feeField("Performance", "performanceFeeBps")}
            {feeField("Entry", "entryFeeBps")}
            {feeField("Exit", "exitFeeBps")}
            {result && (
              <div
                role="alert"
                className={`rounded-lg px-4 py-3 text-sm font-medium ${
                  result.success
                    ? "bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300 border border-green-200 dark:border-green-800"
                    : "bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800"
                }`}
              >
                {result.success ? "✓ " : "✕ "}
                {result.message}
              </div>
            )}
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {submitting ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </ModalPortal>
  );
}

// ─── AllocationConfigPanel ────────────────────────────────────────────────────

function AllocationConfigPanel({
  product,
  onClose,
  onSaved,
  submittingLabel,
}: {
  product: Product;
  onClose: () => void;
  onSaved: (allocation: AllocationSlice[]) => Promise<void>;
  submittingLabel?: string;
}) {
  const [rows, setRows] = useState<AllocationSlice[]>(
    product.targetAllocation && product.targetAllocation.length > 0
      ? product.targetAllocation.map((s) => ({ ...s }))
      : [
          {
            symbol: "",
            targetPct: 100,
            assetClass: "Cryptocurrency",
            priceSource: "binance",
          },
        ],
  );
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  // Lock body scroll when modal is open
  useEffect(() => {
    const scrollY = window.scrollY;
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";

    return () => {
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.width = "";
      window.scrollTo(0, scrollY);
    };
  }, []);

  const total = Math.round(rows.reduce((sum, r) => sum + (Number(r.targetPct) || 0), 0) * 100) / 100;
  const totalOk = Math.abs(total - 100) < 0.005;

  const updateRow = (index: number, patch: Partial<AllocationSlice>) => {
    setRows((prev) =>
      prev.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    );
  };

  const addRow = () =>
    setRows((prev) => [
      ...prev,
      {
        symbol: "",
        targetPct: 0,
        assetClass: "Cryptocurrency",
        priceSource: "binance",
      },
    ]);

  const removeRow = (index: number) =>
    setRows((prev) => prev.filter((_, i) => i !== index));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!totalOk) return;
    setSubmitting(true);
    setResult(null);
    try {
      const populatedRows = rows
        .map((row) => ({
          ...row,
          symbol: row.symbol.trim().toUpperCase(),
        }))
        .filter((row) => row.symbol.length > 0);

      if (populatedRows.length === 0) {
        throw new Error("At least one target asset is required");
      }

      const onChainAllocation = toOnChainAllocations(populatedRows);
      if (
        onChainAllocation.reduce((sum, row) => sum + row.targetBps, 0) !==
        10_000
      ) {
        throw new Error("Target allocation must sum to 100%");
      }

      const normalizedRows = onChainAllocation.map((row, index) => ({
        ...populatedRows[index],
        symbol: row.symbol,
        targetPct: row.targetBps / 100,
      }));

      await onSaved(normalizedRows);
    } catch (err: any) {
      setResult({ success: false, message: err?.message ?? "Network error" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        onClick={onClose}
      >
        <div
          className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-2xl p-5 max-h-[90vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-white">
              Edit Allocation — {product.name}
            </h3>
            <button
              onClick={onClose}
              aria-label="Close"
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-400"
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
              Type 2+ letters for suggestions. Price source auto-detected.
            </p>

            {/* Column Headers */}
            <div className="grid grid-cols-[2fr_70px_1fr_24px] gap-2 mb-1.5 px-1">
              <span className="text-xs font-medium text-gray-600 dark:text-gray-400">
                Asset Symbol
              </span>
              <span className="text-xs font-medium text-gray-600 dark:text-gray-400 text-center">
                %
              </span>
              <span className="text-xs font-medium text-gray-600 dark:text-gray-400">
                Type
              </span>
              <span></span>
            </div>

            {/* Rows */}
            <div className="space-y-1.5">
              {rows.map((row, i) => (
                <div
                  key={i}
                  className="grid grid-cols-[2fr_70px_1fr_24px] gap-2 items-center"
                >
                  <SymbolAutocomplete
                    value={row.symbol}
                    onChange={(symbol, assetClass, priceSource) => {
                      updateRow(i, {
                        symbol,
                        assetClass,
                        priceSource:
                          priceSource as AllocationSlice["priceSource"],
                      });
                    }}
                    className="border border-gray-200 dark:border-gray-700 rounded px-2 py-1.5 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:bg-white dark:focus:bg-gray-600 focus:border-blue-500 outline-none uppercase"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.01}
                    value={row.targetPct}
                    onChange={(e) =>
                      updateRow(i, {
                        targetPct: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="border border-gray-200 dark:border-gray-700 rounded px-2 py-1.5 text-sm text-center text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:bg-white dark:focus:bg-gray-600 focus:border-blue-500 outline-none"
                    required
                  />
                  <select
                    value={row.assetClass}
                    onChange={(e) =>
                      updateRow(i, { assetClass: e.target.value })
                    }
                    className="border border-gray-200 dark:border-gray-700 rounded px-1.5 py-1.5 text-xs text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:bg-white dark:focus:bg-gray-600 focus:border-blue-500 outline-none"
                  >
                    {ASSET_CLASSES.map((ac) => (
                      <option key={ac} value={ac}>
                        {ac}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => removeRow(i)}
                    disabled={rows.length === 1}
                    aria-label={`Remove ${row.symbol}`}
                    className="text-gray-400 dark:text-gray-500 hover:text-red-500 disabled:opacity-30 text-lg leading-none"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            {/* Add row */}
            <button
              type="button"
              onClick={addRow}
              className="mt-3 text-xs text-blue-600 hover:underline"
            >
              + Add asset
            </button>

            {/* Total indicator */}
            <div
              className={`mt-3 text-sm font-medium ${totalOk ? "text-green-600" : "text-red-600"}`}
            >
              Total: {total.toFixed(2)}% {totalOk ? "✓" : "(must equal 100%)"}
            </div>

            {result && (
              <p
                role="alert"
                className={`mt-2 text-xs ${result.success ? "text-green-600" : "text-red-600"}`}
              >
                {result.message}
              </p>
            )}

            <div className="flex gap-3 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !totalOk}
                className="flex-1 px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {submitting ? (submittingLabel ?? "Saving…") : "Save Allocation"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </ModalPortal>
  );
}

// ─── ArchiveConfirmModal ──────────────────────────────────────────────────────

function ArchiveConfirmModal({
  product,
  rpcUrl,
  privateKey,
  registryAddress,
  onClose,
  onConfirm,
}: {
  product: Product;
  rpcUrl: string;
  privateKey: string;
  registryAddress: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const scrollY = window.scrollY;
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    return () => {
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.width = "";
      window.scrollTo(0, scrollY);
    };
  }, []);

  const handleArchive = async () => {
    setSubmitting(true);
    setError(null);
    try {
      if (!privateKey.trim() || !registryAddress.trim()) {
        throw new Error(
          "Private key and registry address required — connect in admin setup first.",
        );
      }
      const provider = new ethers.JsonRpcProvider(rpcUrl);
      const signer = new ethers.Wallet(privateKey.trim(), provider);
      const registry = new ethers.Contract(
        registryAddress.trim(),
        ["function deactivateFund(address _vault)"],
        signer,
      );
      const tx = await registry.deactivateFund(product.vaultAddress);
      await tx.wait();
      onConfirm();
    } catch (err: any) {
      setError(normaliseError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 p-4"
        onClick={onClose}
      >
        <div
          className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-sm p-5"
          onClick={(e) => e.stopPropagation()}
        >
          {submitting && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-lg bg-white/95 dark:bg-gray-800/95 backdrop-blur-sm">
              <span
                className="h-12 w-12 rounded-full border-4 border-amber-200 border-t-amber-600 animate-spin"
                aria-hidden
              />
              <p className="mt-4 text-sm font-medium text-gray-800 dark:text-gray-200">
                Archiving…
              </p>
            </div>
          )}
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-white">
              Archive Product
            </h3>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Close"
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-400 disabled:opacity-40"
            >
              ✕
            </button>
          </div>

          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Are you sure you want to archive{" "}
            <span className="font-semibold">{product.name}</span>? This will
            hide it from investors but you can reactivate it later.
          </p>

          {error && (
            <p role="alert" className="text-sm text-red-600 mb-4">
              {error}
            </p>
          )}

          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="flex-1 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 rounded-lg bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleArchive}
              disabled={submitting}
              className="flex-1 px-3 py-2 text-sm font-medium text-white bg-amber-600 rounded-lg hover:bg-amber-700 disabled:opacity-90 transition-colors inline-flex items-center justify-center gap-2 min-h-[2.5rem]"
            >
              {submitting ? (
                <>
                  <span
                    className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin shrink-0"
                    aria-hidden
                  />
                  <span>Archiving…</span>
                </>
              ) : (
                "Archive"
              )}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

// ─── ArchivedProductsSection ──────────────────────────────────────────────────

function ArchivedProductsSection({
  products,
  onReactivate,
  reactivatingVault,
}: {
  products: Product[];
  onReactivate: (product: Product) => void;
  reactivatingVault: string | null;
}) {
  const [expanded, setExpanded] = useState(false);

  if (products.length === 0) return null;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-5 py-4 flex justify-between items-center text-left hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
      >
        <div>
          <h3 className="text-base font-semibold text-gray-700 dark:text-gray-300">
            Archived Products
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            {products.length} archived product{products.length !== 1 ? "s" : ""}
          </p>
        </div>
        <span className="text-gray-400 dark:text-gray-500 text-lg">
          {expanded ? "▲" : "▼"}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-gray-200 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-700">
          {products.map((product) => (
            <div
              key={product.vaultAddress}
              className="px-5 py-4 bg-white dark:bg-gray-800"
            >
              <div className="flex justify-between items-start">
                <div>
                  <p className="font-medium text-gray-900 dark:text-white">
                    {product.name}
                  </p>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                    {product.description}
                  </p>
                  <div className="flex gap-2 mt-2">
                    {product.targetAllocation?.slice(0, 3).map((slice) => (
                      <span
                        key={slice.symbol}
                        className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 dark:text-gray-400"
                      >
                        {slice.symbol} {Number(slice.targetPct).toFixed(2)}%
                      </span>
                    ))}
                    {(product.targetAllocation?.length ?? 0) > 3 && (
                      <span className="text-xs text-gray-400 dark:text-gray-500">
                        +{(product.targetAllocation?.length ?? 0) - 3} more
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onReactivate(product)}
                    disabled={!!reactivatingVault}
                    aria-busy={
                      reactivatingVault?.toLowerCase() ===
                      product.vaultAddress.toLowerCase()
                    }
                    className="px-3 py-2 text-sm font-medium text-emerald-600 dark:text-emerald-400 border border-emerald-600 dark:border-emerald-500 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors disabled:opacity-60 disabled:cursor-wait inline-flex items-center justify-center gap-2 min-w-[9.5rem]"
                  >
                    {reactivatingVault?.toLowerCase() ===
                    product.vaultAddress.toLowerCase() ? (
                      <>
                        <span
                          className="h-5 w-5 shrink-0 rounded-full border-[3px] border-emerald-500/30 border-t-emerald-600 animate-spin"
                          aria-hidden
                        />
                        <span>Reactivating…</span>
                      </>
                    ) : (
                      "Reactivate"
                    )}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── FundManagerDashboard ─────────────────────────────────────────────────────

export default function FundManagerDashboard({
  walletAddress,
  initialArtifacts = {},
}: FundManagerDashboardProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [archivedProducts, setArchivedProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingFees, setEditingFees] = useState<Product | null>(null);
  const [editingAllocation, setEditingAllocation] = useState<Product | null>(
    null,
  );
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [archivingProduct, setArchivingProduct] = useState<Product | null>(
    null,
  );
  const [reactivatingVault, setReactivatingVault] = useState<string | null>(
    null,
  );
  const [editingRiskThresholds, setEditingRiskThresholds] =
    useState<Product | null>(null);
  const [showRiskAlertModal, setShowRiskAlertModal] = useState(false);

  const [allocationRebalance, setAllocationRebalance] = useState<{
    product: Product;
    trades: RebalanceTrade[];
    /** Present when setAllocations has NOT been called yet — deferred to modal. */
    pendingSetup?: {
      symbols: string[];
      targetBps: number[];
      normalizedAllocation: AllocationSlice[];
    };
  } | null>(null);
  const [allocationRebalanceError, setAllocationRebalanceError] = useState<string | null>(null);
  const [allocationSaveInfo, setAllocationSaveInfo] = useState<string | null>(null);
  const [allocationSaveStage, setAllocationSaveStage] = useState<string | undefined>(undefined);

  // ── Risk Alert System ─────────────────────────────────────────────────────
  const {
    alerts: riskAlerts,
    hasUnacknowledgedCritical,
    acknowledgeAlert,
    acknowledgeAll,
    dismissAlert,
    updateRiskSnapshot,
  } = useRiskAlerts({ walletAddress: walletAddress || null });

  useEffect(() => {
    if (hasUnacknowledgedCritical) {
      setShowRiskAlertModal(true);
    }
  }, [hasUnacknowledgedCritical]);

  // ── Signer / Factory state (shared with CreateProductModal) ───────────────
  const [rpcUrl] = useState(() => getPublicRpcUrl());
  const devPrefillKey = useDevPrefillKey();
  const [pkInput, setPkInput] = useSharedAddress(SHARED_ADDRESS_KEYS.privateKey, "");
  const [pkProvider, setPkProvider] = useState<ethers.JsonRpcProvider | null>(
    null,
  );
  const [pkSigner, setPkSigner] = useState<ethers.Wallet | null>(null);
  const [pkAddress, setPkAddress] = useState<string | null>(null);
  const [registryAddress, setRegistryAddress] = useSharedAddress(
    SHARED_ADDRESS_KEYS.registryAddress,
    process.env.NEXT_PUBLIC_REGISTRY_ADDRESS || "",
  );
  const [factoryAddress, setFactoryAddress] = useSharedAddress(
    SHARED_ADDRESS_KEYS.factoryAddress,
    process.env.NEXT_PUBLIC_FACTORY_ADDRESS || "",
  );
  const [tokensList, setTokensList] = useState<TokenInfo[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const stored = window.localStorage.getItem(TOKENS_LIST_STORAGE_KEY);
      return stored ? (JSON.parse(stored) as TokenInfo[]) : [];
    } catch {
      return [];
    }
  });
  const [factorySummary, setFactorySummary] = useState<FactorySummary | null>(
    null,
  );
  const [whitelistAsset, setWhitelistAsset] = useSharedAddress(
    SHARED_ADDRESS_KEYS.denominationAsset,
    "",
  );
  const [whitelistAssetAllowed, setWhitelistAssetAllowed] = useState<
    boolean | null
  >(null);
  const [deployLog, setDeployLog] = useState("");
  const [signerLoading, setSignerLoading] = useState(false);
  const factoryAbi = useMemo(() => DEFAULT_FACTORY_ABI, []);

  function appendLog(msg: string) {
    setDeployLog((prev) => prev + msg + "\n");
  }

  // ── Sync pkSigner with pkInput: clear on change, auto-create when valid ──
  useEffect(() => {
    setPkSigner(null);
    setPkAddress(null);
    const key = pkInput.trim();
    if (!key) return;
    try {
      const wallet = new ethers.Wallet(key, new ethers.JsonRpcProvider(rpcUrl));
      setPkSigner(wallet);
    } catch {
      // invalid key — leave pkSigner null
    }
  }, [pkInput, rpcUrl]);

  // ── Warn if the stored signer key doesn't match the authenticated wallet ──
  // Only relevant when the user explicitly entered a private key (not MetaMask).
  // The default key from env may belong to a different role — ignore it.
  const signerMismatch = useMemo(() => {
    if (!walletAddress || !pkInput) return false;
    // Ignore the env default key — it's auto-populated and may not match.
    // Force-disabled in production so the default key never ends up here.
    const envDefault = devPrefillKey ?? "";
    if (envDefault && pkInput === envDefault) return false;
    try {
      return (
        new ethers.Wallet(pkInput).address.toLowerCase() !==
        walletAddress.toLowerCase()
      );
    } catch {
      return true;
    }
  }, [walletAddress, pkInput, devPrefillKey]);

  async function getLocalConnection() {
    const privateKey = pkInput.trim();
    if (!privateKey) throw new Error("Private key is required");
    const provider = pkProvider ?? new ethers.JsonRpcProvider(rpcUrl);
    await provider.getNetwork();
    const signer = pkSigner ?? new ethers.Wallet(privateKey, provider);
    const address = pkAddress ?? (await signer.getAddress());
    if (pkProvider !== provider) setPkProvider(provider);
    if (pkSigner !== signer) setPkSigner(signer);
    if (pkAddress !== address) setPkAddress(address);
    return { provider, signer, address };
  }
  async function getFactoryContractDash() {
    // Prefer env var over localStorage to avoid stale addresses from previous deployments
    const factAddr = (
      process.env.NEXT_PUBLIC_FACTORY_ADDRESS || factoryAddress
    ).trim();
    if (!factAddr) throw new Error("Factory address is required");
    const { provider, signer, address } = await getLocalConnection();
    const factory = new ethers.Contract(factAddr, factoryAbi, signer);
    return { provider, signer, address, factory };
  }

  async function readDeployedVaults(factory: ethers.Contract, deployedCountRaw: bigint): Promise<string[]> {
    const deployedCount = Number(deployedCountRaw);
    if (!Number.isFinite(deployedCount) || deployedCount <= 0) return [];
    return Promise.all(
      Array.from({ length: deployedCount }, (_, index) => factory.deployedVaults(index) as Promise<string>),
    );
  }

  async function refreshFactoryState() {
    try {
      setSignerLoading(true);
      const { factory } = await getFactoryContractDash();
      const [owner, registry, whitelistEnabled, deployedCountRaw] = await Promise.all([
        factory.owner(),
        factory.registry(),
        factory.denominationWhitelistEnabled(),
        factory.getDeployedFundCount(),
      ]);
      const deployedVaults = await readDeployedVaults(factory, deployedCountRaw as bigint);
      // Only update the stored registry address when no env var is set,
      // to prevent a stale factory from corrupting the authoritative address
      if (!process.env.NEXT_PUBLIC_REGISTRY_ADDRESS) {
        setRegistryAddress(registry);
      }
      setFactorySummary({
        owner,
        registry,
        whitelistEnabled,
        deployedFundCount: Number(deployedCountRaw),
        deployedVaults: [...deployedVaults],
      });
      if (whitelistAsset.trim()) {
        const allowed = await factory.allowedDenominationAssets(
          whitelistAsset.trim(),
        );
        setWhitelistAssetAllowed(Boolean(allowed));
      }
      appendLog("Factory state refreshed");
    } catch (error) {
      appendLog(`Refresh failed: ${normaliseError(error)}`);
    } finally {
      setSignerLoading(false);
    }
  }
  async function setWhitelistEnabledDash(enabled: boolean) {
    try {
      setSignerLoading(true);
      const { provider, address, factory } = await getFactoryContractDash();
      const nonce = await provider.getTransactionCount(address, "pending");
      const tx = await factory.setDenominationWhitelistEnabled(enabled, {
        nonce,
      });
      appendLog(`Whitelist toggle tx: ${tx.hash}`);
      await tx.wait();
      appendLog(`Whitelist ${enabled ? "enabled" : "disabled"}`);
      await refreshFactoryState();
    } catch (error) {
      appendLog(`Whitelist update failed: ${normaliseError(error)}`);
    } finally {
      setSignerLoading(false);
    }
  }
  async function checkWhitelistAssetDash() {
    try {
      setSignerLoading(true);
      if (!whitelistAsset.trim()) throw new Error("Asset address is required");
      const { factory } = await getFactoryContractDash();
      const allowed = await factory.allowedDenominationAssets(
        whitelistAsset.trim(),
      );
      setWhitelistAssetAllowed(Boolean(allowed));
      appendLog(
        `Whitelist check for ${whitelistAsset.trim()}: ${allowed ? "allowed" : "not allowed"}`,
      );
    } catch (error) {
      appendLog(`Whitelist check failed: ${normaliseError(error)}`);
    } finally {
      setSignerLoading(false);
    }
  }
  async function updateWhitelistAssetDash(allow: boolean) {
    try {
      setSignerLoading(true);
      if (!whitelistAsset.trim()) throw new Error("Asset address is required");
      const { provider, address, factory } = await getFactoryContractDash();
      const nonce = await provider.getTransactionCount(address, "pending");
      const tx = allow
        ? await factory.allowDenominationAsset(whitelistAsset.trim(), { nonce })
        : await factory.disallowDenominationAsset(whitelistAsset.trim(), {
            nonce,
          });
      appendLog(`${allow ? "Allow" : "Disallow"} tx: ${tx.hash}`);
      await tx.wait();
      setWhitelistAssetAllowed(allow);
      appendLog(
        `Asset ${whitelistAsset.trim()} ${allow ? "allowed" : "disallowed"}`,
      );
      await refreshFactoryState();
    } catch (error) {
      appendLog(`Whitelist action failed: ${normaliseError(error)}`);
    } finally {
      setSignerLoading(false);
    }
  }

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Prefer env var over localStorage-backed state to avoid stale addresses
      const regAddr = (
        process.env.NEXT_PUBLIC_REGISTRY_ADDRESS || registryAddress
      ).trim();

      if (!regAddr) {
        setProducts([]);
        setArchivedProducts([]);
        setError(
          "Registry address not configured — please ask admin to set up blockchain infrastructure.",
        );
        return;
      }

      const provider = getSharedProvider(rpcUrl);
      const registryContract = new ethers.Contract(
        regAddr,
        REGISTRY_READ_ABI,
        provider,
      );

      // 1. Fetch this manager's funds directly from the on-chain registry
      const managerFunds: string[] = [
        ...(await registryContract.getFundsByManager(walletAddress)),
      ];

      if (managerFunds.length === 0) {
        setProducts([]);
        setArchivedProducts([]);
        return;
      }

      // 2. Fetch fund info for each vault sequentially (avoids Alchemy 429)
      const infoResults = await sequentialFetch(managerFunds, async (vault) => {
        const fi = await registryContract.getFundInfo(vault);
        return { vault: vault.toLowerCase(), info: fi };
      });
      const onChainInfoMap = new Map<string, any>();
      infoResults.forEach((r) => {
        if (r.status === "fulfilled") {
          onChainInfoMap.set(r.value.vault, r.value.info);
        }
      });

      // 3. Enrich each vault with live contract data sequentially
      const productResults = await sequentialFetch(
        managerFunds,
        async (vault): Promise<Product> => {
          const vaultLower = vault.toLowerCase();
          const fi = onChainInfoMap.get(vaultLower);
          let sharePrice = BigInt(0);
          let totalGav = BigInt(0);
          let fees = {
            managementFeeBps: 0,
            performanceFeeBps: 0,
            entryFeeBps: 0,
            exitFeeBps: 0,
          };
          let denominationSymbol = "";
          let denominationDecimals = 18;
          let targetAllocation: AllocationSlice[] = [];

          const comptrollerAddr: string = fi?.comptroller ?? "";
          const denomAssetAddr: string = fi?.denominationAsset ?? "";

          if (comptrollerAddr && denomAssetAddr) {
            try {
              const vaultC = new ethers.Contract(
                vault,
                VAULT_READ_ABI,
                provider,
              );
              const comptrollerC = new ethers.Contract(
                comptrollerAddr,
                COMPTROLLER_READ_ABI,
                provider,
              );
              const denomC = new ethers.Contract(
                denomAssetAddr,
                ERC20_READ_ABI,
                provider,
              );
              const [sp, gav, allocationTuple, feeTuple, sym, dec] =
                await Promise.all([
                  vaultC.sharePrice() as Promise<bigint>,
                  vaultC.totalGav() as Promise<bigint>,
                  vaultC.getAllocations() as Promise<
                    [string[], Array<bigint | number | string>]
                  >,
                  comptrollerC.getFees() as Promise<
                    [bigint, bigint, bigint, bigint]
                  >,
                  denomC.symbol() as Promise<string>,
                  denomC.decimals() as Promise<number>,
                ]);
              sharePrice = sp;
              totalGav = gav;
              fees = {
                managementFeeBps: Number(feeTuple[0]),
                performanceFeeBps: Number(feeTuple[1]),
                entryFeeBps: Number(feeTuple[2]),
                exitFeeBps: Number(feeTuple[3]),
              };
              denominationSymbol = sym;
              denominationDecimals = Number(dec);
              const [trackedSymbols, trackedBps] = allocationTuple;
              targetAllocation = toAllocationSlices(
                trackedSymbols.map((symbol: string, index: number) => ({
                  symbol,
                  targetBps: Number(trackedBps[index] ?? 0),
                })),
              );
            } catch {
              // Enrichment failed — leave zero defaults
            }
          }

          return {
            vaultAddress: vault,
            comptrollerAddress: comptrollerAddr,
            name:
              fi?.fundName ?? `Fund (${vault.slice(0, 6)}…${vault.slice(-4)})`,
            description: "",
            minimumInvestment: "0",
            fundManagerAddress: fi?.manager ?? "",
            targetAllocation,
            sharePrice,
            totalGav,
            denominationAsset: denomAssetAddr,
            denominationSymbol,
            denominationDecimals,
            fees,
            owner: fi?.manager ?? "",
            active: fi?.isActive ?? true,
          };
        },
      );

      const allProducts: Product[] = productResults
        .filter(
          (r): r is PromiseFulfilledResult<Product> => r.status === "fulfilled",
        )
        .map((r) => r.value);

      // 4. Separate active and archived (getFundsByManager includes deactivated funds)
      setProducts(allProducts.filter((p) => p.active));
      setArchivedProducts(allProducts.filter((p) => !p.active));
    } catch (err: any) {
      setError(
        err?.message ?? "Failed to load products from on-chain registry",
      );
    } finally {
      setLoading(false);
    }
  }, [walletAddress, rpcUrl, registryAddress]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  /** Persist allocation changes on-chain first, then update stored metadata. */
  const handleAllocationSaved = async (
    product: Product,
    allocation: AllocationSlice[],
  ) => {
    const previousAllocation = product.targetAllocation ?? [];
    setAllocationRebalance(null);
    setAllocationRebalanceError(null);
    setAllocationSaveInfo(null);

    const populatedAllocation = allocation
      .map((row) => ({
        ...row,
        symbol: row.symbol.trim().toUpperCase(),
      }))
      .filter((row) => row.symbol.length > 0);

    const onChainAllocation = toOnChainAllocations(populatedAllocation);
    if (onChainAllocation.length === 0) {
      throw new Error("At least one target asset is required");
    }
    if (
      onChainAllocation.reduce((sum, row) => sum + row.targetBps, 0) !== 10_000
    ) {
      throw new Error("Target allocation must sum to 100%");
    }

    const normalizedAllocation = onChainAllocation.map((row, index) => ({
      ...populatedAllocation[index],
      symbol: row.symbol,
      targetPct: row.targetBps / 100,
    }));

    const updatedProduct: Product = {
      ...product,
      targetAllocation: normalizedAllocation,
    };

    const applyAllocationUpdate = (prev: Product[]) =>
      prev.map((entry) =>
        entry.vaultAddress.toLowerCase() === product.vaultAddress.toLowerCase()
          ? { ...entry, targetAllocation: normalizedAllocation }
          : entry,
      );

    // Plan trades BEFORE any on-chain commitment so the user can cancel without
    // side effects. If the vault is empty or unchanged, commit immediately.
    setAllocationSaveStage("Planning rebalance…");
    let trades: RebalanceTrade[];
    try {
      trades = await planProductRebalanceTrades(
        updatedProduct,
        normalizedAllocation,
        rpcUrl,
        buildTrackedSymbols(previousAllocation, normalizedAllocation),
        previousAllocation,
      );
    } catch (err) {
      setAllocationSaveStage(undefined);
      throw err;
    }

    if (trades.length === 0) {
      // Nothing to rebalance — commit the allocation now and close the panel.
      console.log("[FundManagerDashboard] Planning returned 0 trades — committing allocation directly");
      setAllocationSaveStage("Confirming transaction…");
      const { provider, signer, address } = await getLocalConnection();
      const vault = new ethers.Contract(product.vaultAddress, VAULT_MANAGER_ABI, signer);
      const nonce = await provider.getTransactionCount(address, "pending");
      const tx = await vault.setAllocations(
        onChainAllocation.map((row) => row.symbol),
        onChainAllocation.map((row) => row.targetBps),
        { nonce },
      );
      await tx.wait();

      setAllocationSaveStage("Saving metadata…");
      const token =
        typeof window !== "undefined"
          ? (localStorage.getItem("authToken") ?? localStorage.getItem("auth-token"))
          : null;
      const resp = await fetch(`/api/products/${product.vaultAddress}/allocation`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ allocation: normalizedAllocation }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error ?? "Failed to update allocation metadata");

      setProducts(applyAllocationUpdate);
      setArchivedProducts(applyAllocationUpdate);
      setAllocationSaveStage(undefined);
      setEditingAllocation(null);
      setAllocationSaveInfo("Allocation saved. No rebalance trades needed — vault has no holdings yet or all changes are below the minimum trade size ($1).");
      return;
    }

    // Trades exist — show modal. setAllocations + metadata save are deferred to
    // modal confirmation so cancelling leaves the chain untouched.
    setAllocationSaveStage(undefined);
    setEditingAllocation(null);
    setAllocationRebalance({
      product: updatedProduct,
      trades,
      pendingSetup: {
        symbols: onChainAllocation.map((r) => r.symbol),
        targetBps: onChainAllocation.map((r) => r.targetBps),
        normalizedAllocation,
      },
    });
  };

  /** Handle product archive */
  const handleProductArchived = () => {
    setArchivingProduct(null);
    fetchProducts();
  };

  /** Handle product reactivation */
  const handleReactivate = async (product: Product) => {
    try {
      if (!pkInput.trim() || !registryAddress.trim()) {
        console.error("Private key and registry address required");
        return;
      }
      setReactivatingVault(product.vaultAddress);
      const provider = new ethers.JsonRpcProvider(rpcUrl);
      const signer = new ethers.Wallet(pkInput.trim(), provider);
      const registry = new ethers.Contract(
        registryAddress.trim(),
        ["function reactivateFund(address _vault)"],
        signer,
      );
      const tx = await registry.reactivateFund(product.vaultAddress);
      await tx.wait();
      fetchProducts();
    } catch (err) {
      console.error("Failed to reactivate product:", err);
    } finally {
      setReactivatingVault(null);
    }
  };

  /** Handle product creation */
  const handleProductCreated = () => {
    fetchProducts();
  };

  if (loading) {
    return (
      <div aria-label="Loading products" className="space-y-3">
        {[1, 2].map((i) => (
          <div key={i} className="h-32 bg-gray-200 rounded animate-pulse" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="text-red-600 text-sm">
        {error}{" "}
        <button onClick={fetchProducts} className="underline ml-1">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {reactivatingVault ? (
        <ViewportBlockingOverlay label="Reactivating product…" />
      ) : null}

      {/* Header with Create button */}
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white dark:text-white">
            Managed Products
          </h2>
          <ExchangeRateDisplay />
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowCreateModal(true)}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-2"
          >
            <span className="text-lg leading-none">+</span>
            Create Product
          </button>
        </div>
      </div>

      {/* Risk banner stays visible for all active alerts, including after acknowledgment */}
      <RiskAlertBanner
        alerts={riskAlerts}
        onOpenModal={() => setShowRiskAlertModal(true)}
      />

      {signerMismatch && (
        <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-4">
          <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
            ⚠ Signer key mismatch
          </p>
          <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
            The stored signer key does not match your authenticated wallet (
            {walletAddress.slice(0, 6)}…{walletAddress.slice(-4)}). Please{" "}
            <strong>log out and log back in</strong> so on-chain transactions
            use the correct identity.
          </p>
        </div>
      )}

      {allocationSaveInfo && (
        <div className="rounded-lg border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/20 p-4">
          <div className="flex items-start justify-between gap-4">
            <p className="text-sm text-blue-800 dark:text-blue-300">{allocationSaveInfo}</p>
            <button
              type="button"
              onClick={() => setAllocationSaveInfo(null)}
              className="shrink-0 text-xs font-medium text-blue-700 dark:text-blue-400 hover:text-blue-900 dark:hover:text-blue-200 transition-colors"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {allocationRebalanceError && (
        <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                Allocation saved, but rebalance planning failed
              </p>
              <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                {allocationRebalanceError}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAllocationRebalanceError(null)}
              className="shrink-0 text-xs font-medium text-amber-700 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-200 transition-colors"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {products.length === 0 && archivedProducts.length === 0 ? (
        <div className="text-center py-12 bg-gray-50 dark:bg-gray-700 rounded-lg border border-gray-200 dark:border-gray-700">
          <p className="text-gray-500 dark:text-gray-400 mb-2">
            No managed products found for this wallet.
          </p>
          <p className="text-sm text-gray-400 dark:text-gray-500">
            Click "Create Product" to get started.
          </p>
        </div>
      ) : (
        <>
          {products.length === 0 ? (
            <div className="text-center py-8 bg-gray-50 dark:bg-gray-700 rounded-lg border border-gray-200 dark:border-gray-700">
              <p className="text-gray-500 dark:text-gray-400">
                No active products.
              </p>
              <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
                Create a new product or reactivate an archived one.
              </p>
            </div>
          ) : (
            products.map((product) => (
              <ManagedProductCard
                key={product.vaultAddress}
                product={product}
                pkSigner={pkSigner}
                fundId={product.fundId ?? 1}
                rpcUrl={rpcUrl}
                onEditFees={setEditingFees}
                onEditAllocation={setEditingAllocation}
                onArchive={setArchivingProduct}
                onRiskUpdate={updateRiskSnapshot}
                onEditRiskThresholds={setEditingRiskThresholds}
                archiveDisabled={!!archivingProduct}
              />
            ))
          )}

          {/* Pending reveals — lets FM publish preimage for audit after execution */}
          {pkSigner && products.length > 0 && (
            <RevealTradePanel signer={pkSigner} />
          )}

          {/* Revealed trades history — hidden until at least one trade has been revealed */}
          {products.length > 0 && (
            <PrivateTradeRevealViewer rpcUrl={rpcUrl} hideWhenEmpty />
          )}

          {/* Archived Products Section */}
          <ArchivedProductsSection
            products={archivedProducts}
            onReactivate={handleReactivate}
            reactivatingVault={reactivatingVault}
          />
        </>
      )}


      {showCreateModal && (
        <CreateProductModal
          onClose={() => setShowCreateModal(false)}
          onCreated={handleProductCreated}
          walletAddress={walletAddress}
          pkAddress={pkAddress}
          factoryAddress={factoryAddress}
          tokensList={tokensList}
          factorySummary={factorySummary}
          whitelistAsset={whitelistAsset}
          onSetWhitelistAsset={setWhitelistAsset}
          whitelistAssetAllowed={whitelistAssetAllowed}
          deployLog={deployLog}
          signerLoading={signerLoading}
          onGetFactoryContract={getFactoryContractDash}
          onRefreshFactory={refreshFactoryState}
          onSetWhitelistEnabled={setWhitelistEnabledDash}
          onCheckWhitelistAsset={checkWhitelistAssetDash}
          onUpdateWhitelistAsset={updateWhitelistAssetDash}
          onAppendLog={appendLog}
        />
      )}

      {editingFees && (
        <FeeConfigPanel
          product={editingFees}
          rpcUrl={rpcUrl}
          privateKey={pkInput}
          onClose={() => setEditingFees(null)}
        />
      )}

      {editingAllocation && (
        <AllocationConfigPanel
          product={editingAllocation}
          onClose={() => setEditingAllocation(null)}
          onSaved={(allocation) =>
            handleAllocationSaved(editingAllocation, allocation)
          }
          submittingLabel={allocationSaveStage}
        />
      )}

      {allocationRebalance && pkSigner && (
        <RebalanceExecutionModal
          title={`Rebalance after allocation update — ${allocationRebalance.product.name}`}
          trades={allocationRebalance.trades}
          product={{
            vaultAddress: allocationRebalance.product.vaultAddress,
            comptrollerAddress: allocationRebalance.product.comptrollerAddress,
            fundId: allocationRebalance.product.fundId ?? 1,
          }}
          signer={pkSigner}
          pendingAllocationSetup={allocationRebalance.pendingSetup ? {
            symbols: allocationRebalance.pendingSetup.symbols,
            targetBps: allocationRebalance.pendingSetup.targetBps,
          } : undefined}
          onAllocationCommitted={allocationRebalance.pendingSetup ? (() => {
            const vaultAddress = allocationRebalance.product.vaultAddress;
            const { normalizedAllocation } = allocationRebalance.pendingSetup!;
            // Fire-and-forget metadata save; fetchProducts() on success will reconcile.
            const token =
              typeof window !== "undefined"
                ? (localStorage.getItem("authToken") ?? localStorage.getItem("auth-token"))
                : null;
            void fetch(`/api/products/${vaultAddress}/allocation`, {
              method: "PUT",
              headers: {
                "Content-Type": "application/json",
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: JSON.stringify({ allocation: normalizedAllocation }),
            });
            setProducts((prev) =>
              prev.map((e) =>
                e.vaultAddress.toLowerCase() === vaultAddress.toLowerCase()
                  ? { ...e, targetAllocation: normalizedAllocation }
                  : e,
              ),
            );
            setArchivedProducts((prev) =>
              prev.map((e) =>
                e.vaultAddress.toLowerCase() === vaultAddress.toLowerCase()
                  ? { ...e, targetAllocation: normalizedAllocation }
                  : e,
              ),
            );
          }) : undefined}
          onClose={() => setAllocationRebalance(null)}
          onSuccess={() => {
            setAllocationRebalance(null);
            setAllocationRebalanceError(null);
            void fetchProducts();
          }}
        />
      )}

      {archivingProduct && (
        <ArchiveConfirmModal
          product={archivingProduct}
          rpcUrl={rpcUrl}
          privateKey={pkInput}
          registryAddress={registryAddress}
          onClose={() => setArchivingProduct(null)}
          onConfirm={handleProductArchived}
        />
      )}

      {/* Risk Threshold Config Modal */}
      {editingRiskThresholds && (
        <RiskThresholdConfigPanel
          product={editingRiskThresholds}
          onClose={() => setEditingRiskThresholds(null)}
        />
      )}

      {showRiskAlertModal && riskAlerts.length > 0 && (
        <RiskAlertModal
          alerts={riskAlerts}
          onAcknowledge={acknowledgeAlert}
          onAcknowledgeAll={acknowledgeAll}
          onDismiss={dismissAlert}
          onClose={() => setShowRiskAlertModal(false)}
        />
      )}
    </div>
  );
}
