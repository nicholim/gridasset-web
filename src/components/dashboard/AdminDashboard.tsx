"use client";

/**
 * AdminDashboard component
 *
 * Renders the admin-only view for blockchain infrastructure management:
 * - Signer / RPC connection setup
 * - Factory deployment and management
 * - Fund Registry management (deployer admin, fund registration, lifecycle)
 *
 * Only accessible to users with the 'admin' role.
 */

import { useState, useEffect, useCallback, useMemo } from "react";
import { ethers } from "ethers";
import {
  SHARED_ADDRESS_KEYS,
  TOKENS_LIST_STORAGE_KEY,
  useSharedAddress,
} from "@/hooks/useSharedAddress";
import { getPublicRpcUrl } from "@/lib/publicRpc";
import { writeSharedStorageValue } from "@/lib/sharedStorage";
import AdminRiskThresholdPanel from "@/components/risk/AdminRiskThresholdPanel";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AdminDashboardProps {
  walletAddress: string;
  initialArtifacts?: Record<string, { abi: any; bytecode: any }>;
}

type ArtifactEntry = { abi: any; bytecode: any };

type TokenInfo = {
  address: string;
  symbol: string;
  decimals: number;
};

type FactorySummary = {
  registry: string;
  priceFeedRegistry: string;
  subFactory: string;
};

type SepoliaAdapterTokenConfig = {
  symbol: string;
  name: string;
  address: string;
  decimals: number;
  mintToAdapter: number;
  chainlinkFeed: string;
  mockPrice?: bigint;
};

// ─── Network constants ────────────────────────────────────────────────────────

const SEPOLIA_PUBLIC_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
const SEPOLIA_CHAIN_ID = 11155111;
const LOCAL_ANVIL_RPC = "http://127.0.0.1:8545";
const SEPOLIA_CHAINLINK_USDC_USD = "0xA2F78ab2355fe2f984D808B5CeE7FD0A93D5270E";
const MOCK_FEED_DECIMALS = 8;

const SEPOLIA_ADAPTER_TOKEN_CONFIGS: SepoliaAdapterTokenConfig[] = [
  {
    symbol: "WETH",
    name: "Wrapped Ether",
    address: process.env.NEXT_PUBLIC_MOCK_WETH_ADDRESS ?? "",
    decimals: 18,
    mintToAdapter: 100_000,
    chainlinkFeed: "0x694AA1769357215DE4FAC081bf1f309aDC325306",
  },
  {
    symbol: "WBTC",
    name: "Wrapped Bitcoin",
    address: process.env.NEXT_PUBLIC_MOCK_WBTC_ADDRESS ?? "",
    decimals: 8,
    mintToAdapter: 100_000,
    chainlinkFeed: "0x1b44F3514812d835EB1BDB0acB33d3fA3351Ee43",
  },
  {
    symbol: "WDAI",
    name: "Wrapped DAI",
    address: process.env.NEXT_PUBLIC_MOCK_WDAI_ADDRESS ?? "",
    decimals: 6,
    mintToAdapter: 100_000,
    chainlinkFeed: "0x14866185B1962B63C3Ea9E03Bc1da838bab34C19",
  },
  {
    symbol: "AAPL",
    name: "Apple Synthetic Equity",
    address: process.env.NEXT_PUBLIC_MOCK_AAPL_ADDRESS ?? "",
    decimals: 18,
    mintToAdapter: 100_000,
    chainlinkFeed: ethers.ZeroAddress,
    mockPrice: 17_850_000_000n,
  },
  {
    symbol: "TSLA",
    name: "Tesla Synthetic Equity",
    address: process.env.NEXT_PUBLIC_MOCK_TSLA_ADDRESS ?? "",
    decimals: 18,
    mintToAdapter: 100_000,
    chainlinkFeed: ethers.ZeroAddress,
    mockPrice: 43_832_000_000n,
  },
  {
    symbol: "NVDA",
    name: "NVIDIA Synthetic Equity",
    address: process.env.NEXT_PUBLIC_MOCK_NVDA_ADDRESS ?? "",
    decimals: 18,
    mintToAdapter: 100_000,
    chainlinkFeed: ethers.ZeroAddress,
    mockPrice: 87_550_000_000n,
  },
  {
    symbol: "VOO",
    name: "Vanguard S&P 500 ETF Synthetic",
    address: process.env.NEXT_PUBLIC_MOCK_VOO_ADDRESS ?? "",
    decimals: 18,
    mintToAdapter: 100_000,
    chainlinkFeed: ethers.ZeroAddress,
    mockPrice: 61_938_000_000n,
  },
  {
    symbol: "QQQ",
    name: "Invesco QQQ ETF Synthetic",
    address: process.env.NEXT_PUBLIC_MOCK_QQQ_ADDRESS ?? "",
    decimals: 18,
    mintToAdapter: 100_000,
    chainlinkFeed: ethers.ZeroAddress,
    mockPrice: 44_567_000_000n,
  },
] as const;

type NetworkMode = "local" | "sepolia";

/** Current addresses stored in .env.local (baked in at build time via NEXT_PUBLIC_). */
const ENV_SEPOLIA_ADDRESSES = {
  registry: process.env.NEXT_PUBLIC_REGISTRY_ADDRESS ?? "",
  factory: process.env.NEXT_PUBLIC_FACTORY_ADDRESS ?? "",
  usdc: process.env.NEXT_PUBLIC_MOCK_USDC_ADDRESS ?? "",
  dai: process.env.NEXT_PUBLIC_MOCK_DAI_ADDRESS ?? "",
  priceFeedRegistry: process.env.NEXT_PUBLIC_PRICE_FEED_REGISTRY_ADDRESS ?? "",
  exchangeAdapter: process.env.NEXT_PUBLIC_EXCHANGE_ADAPTER_ADDRESS ?? "",
  vault: process.env.NEXT_PUBLIC_VAULT_ADDRESS ?? "",
  comptroller: process.env.NEXT_PUBLIC_COMPTROLLER_ADDRESS ?? "",
  ptm: process.env.NEXT_PUBLIC_PRIVATE_TRADE_MANAGER_ADDRESS ?? "",
  verifier: process.env.NEXT_PUBLIC_PRIVATE_TRADE_VERIFIER_ADDRESS ?? "",
};

// ─── ABIs ─────────────────────────────────────────────────────────────────────

const ANVIL_ACCOUNTS = [
  {
    label: "Money",
    pk: "0x1ee87d4123a8b33285f2952db1692573c0c25f493caa5b5d236beb936a76f3be",
  },
];

const DEFAULT_FACTORY_ABI = [
  "function createFund(address _denominationAsset,string _fundName,string _shareSymbol,uint16 _managementFeeBps,uint16 _performanceFeeBps,uint16 _entryFeeBps,uint16 _exitFeeBps,string[] _assetSymbols,uint16[] _allocationsBps) returns (address,address)",
  "function registry() view returns (address)",
  "function priceFeedRegistry() view returns (address)",
  "function subFactory() view returns (address)",
  "event FundCreated(address indexed manager,address indexed vault,address indexed comptroller,address denominationAsset,string fundName,string shareSymbol,uint256 timestamp)",
];

const DEFAULT_REGISTRY_ABI = ["function authoriseDeployer(address _deployer)"];

const DEFAULT_REGISTRY_ABI_FULL = [
  "function owner() view returns (address)",
  "function authorisedDeployers(address) view returns (bool)",
  "function authoriseDeployer(address _deployer)",
  "function revokeDeployer(address _deployer)",
  "function registerFund(address _vault,address _comptroller,address _manager,address _denomAsset,string _fundName,string _shareSymbol,string[] _assetSymbols,uint16[] _allocationsBps)",
  "function deactivateFund(address _vault)",
  "function reactivateFund(address _vault)",
  "function getFundCount() view returns (uint256)",
  "function getFundInfo(address _vault) view returns ((address manager,address vault,address comptroller,address denominationAsset,string fundName,string shareSymbol,uint256 inceptionTimestamp,bool isActive,string[] trackedAssetSymbols,uint16[] allocationsBps))",
  "function getFundsByManager(address _manager) view returns (address[])",
  "function getFundsPaginated(uint256 _offset,uint256 _limit) view returns (address[])",
  "function getActiveFunds() view returns (address[])",
];

const VAULT_READ_ABI = [
  "function sharePrice() view returns (uint256)",
  "function totalGav() view returns (uint256)",
  "function getAllocations() view returns (string[] symbols, uint16[] bps)",
];

// ─── Utility functions ────────────────────────────────────────────────────────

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
    return e.shortMessage || e.reason || e.message || "Unknown error";
  }
  return "Unknown error";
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
  if (items.length === 0) throw new Error(`${label} is required`);
  return items;
}

function parseCsvBpsList(value: string, label: string): number[] {
  const items = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (items.length === 0) throw new Error(`${label} is required`);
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

function formatRegistryTimestamp(timestamp: bigint | number | string) {
  const value =
    typeof timestamp === "bigint" ? Number(timestamp) : Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return "—";
  return new Date(value * 1000).toLocaleString();
}

type RegistryFundInfo = {
  manager: string;
  vault: string;
  comptroller: string;
  denominationAsset: string;
  fundName: string;
  shareSymbol: string;
  inceptionTimestamp: bigint | number | string;
  isActive: boolean;
  trackedAssetSymbols: string[];
  allocationsBps: Array<bigint | number | string>;
};

function emptyRegistryFundInfo(): RegistryFundInfo {
  return {
    manager: "",
    vault: "",
    comptroller: "",
    denominationAsset: "",
    fundName: "",
    shareSymbol: "",
    inceptionTimestamp: 0,
    isActive: false,
    trackedAssetSymbols: [],
    allocationsBps: [],
  };
}

// ─── AdminDashboard ───────────────────────────────────────────────────────────

export default function AdminDashboard({
  walletAddress,
  initialArtifacts = {},
}: AdminDashboardProps) {
  // ── Signer / Factory state ────────────────────────────────────────────────
  const [rpcUrl, setRpcUrl] = useState(() => getPublicRpcUrl());
  const [pkInput, setPkInput] = useSharedAddress(
    SHARED_ADDRESS_KEYS.privateKey,
    ANVIL_ACCOUNTS[0].pk,
  );
  const [selectedAnvil, setSelectedAnvil] = useState<number | null>(0);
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
  const [deployLog, setDeployLog] = useState("");
  const [signerStatus, setSignerStatus] = useState("Idle");
  const [signerLoading, setSignerLoading] = useState(false);
  const [forceDeploy, setForceDeploy] = useState(false);
  const factoryAbi = useMemo(() => DEFAULT_FACTORY_ABI, []);
  const registryAbi = useMemo(() => DEFAULT_REGISTRY_ABI, []);

  // ── Registry Panel state ──────────────────────────────────────────────────
  const registryFullAbi = useMemo(
    () => initialArtifacts.FundRegistry?.abi || DEFAULT_REGISTRY_ABI_FULL,
    [initialArtifacts],
  );
  const [regProviderState, setRegProviderState] =
    useState<ethers.JsonRpcProvider | null>(null);
  const [regSignerState, setRegSignerState] = useState<ethers.Wallet | null>(
    null,
  );
  const [regSignerAddress, setRegSignerAddress] = useState<string | null>(null);
  const [regStatus, setRegStatus] = useState("Idle");
  const [regLoading, setRegLoading] = useState(false);
  const [activityLog, setActivityLog] = useState("");
  const [ownerAddress, setOwnerAddress] = useState("");
  const [fundCount, setFundCount] = useState(0);
  const [activeFunds, setActiveFunds] = useState<string[]>([]);
  const [paginatedFunds, setPaginatedFunds] = useState<string[]>([]);
  const [managerFunds, setManagerFunds] = useState<string[]>([]);
  const [selectedFundInfo, setSelectedFundInfo] = useState<RegistryFundInfo>(
    emptyRegistryFundInfo(),
  );
  const [selectedFundVault, setSelectedFundVault] = useState("");
  const [deployerAddress, setDeployerAddress] = useState("");
  const [deployerAuthorised, setDeployerAuthorised] = useState<boolean | null>(
    null,
  );
  const [managerQueryAddress, setManagerQueryAddress] = useState("");
  const [paginationOffset, setPaginationOffset] = useState(0);
  const [paginationLimit, setPaginationLimit] = useState(10);
  const [registerVault, setRegisterVault] = useState("");
  const [registerComptroller, setRegisterComptroller] = useState("");
  const [registerManager, setRegisterManager] = useState("");
  const [registerDenomination, setRegisterDenomination] = useState("");
  const [registerFundName, setRegisterFundName] = useState("");
  const [registerShareSymbol, setRegisterShareSymbol] = useState("");
  const [registerTrackedSymbols, setRegisterTrackedSymbols] = useState("");
  const [registerAllocationBps, setRegisterAllocationBps] = useState("");
  const [showAdvancedRegistry, setShowAdvancedRegistry] = useState(false);
  const [showAdvancedSetup, setShowAdvancedSetup] = useState(false);

  // ── Sepolia network state ────────────────────────────────────────────────
  const [networkMode, setNetworkMode] = useState<NetworkMode>(
    (process.env.NEXT_PUBLIC_LOCAL_RPC_URL ?? "").includes("sepolia") ||
    (process.env.NEXT_PUBLIC_LOCAL_RPC_URL ?? "").includes("11155111") ||
    (process.env.NEXT_PUBLIC_LOCAL_CHAIN_ID ?? "") === "11155111"
      ? "sepolia"
      : "local",
  );
  const [sepoliaVerifying, setSepoliaVerifying] = useState(false);
  const [sepoliaLiveness, setSepoliaLiveness] = useState<{
    registry: boolean | null;
    factory: boolean | null;
    usdc: boolean | null;
    dai: boolean | null;
    priceFeedRegistry: boolean | null;
    exchangeAdapter: boolean | null;
    vault: boolean | null;
    comptroller: boolean | null;
    ptm: boolean | null;
    verifier: boolean | null;
  } | null>(null);

  // Sync RPC URL when network mode changes
  useEffect(() => {
    if (networkMode === "sepolia") {
      setRpcUrl(
        process.env.NEXT_PUBLIC_LOCAL_RPC_URL?.includes("127.0.0.1")
          ? SEPOLIA_PUBLIC_RPC
          : (process.env.NEXT_PUBLIC_LOCAL_RPC_URL ?? SEPOLIA_PUBLIC_RPC),
      );
    } else {
      setRpcUrl(LOCAL_ANVIL_RPC);
    }
    // Clear cached signer so next action re-connects with new RPC
    setPkProvider(null);
    setPkSigner(null);
    setPkAddress(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [networkMode]);

  // ── Helper functions ──────────────────────────────────────────────────────

  function setTokensListPersisted(tokens: TokenInfo[]) {
    setTokensList(tokens);
    if (typeof window !== "undefined") {
      if (tokens.length > 0) {
        window.localStorage.setItem(
          TOKENS_LIST_STORAGE_KEY,
          JSON.stringify(tokens),
        );
      } else {
        window.localStorage.removeItem(TOKENS_LIST_STORAGE_KEY);
      }
    }
  }
  function clearTokensList() {
    setTokensListPersisted([]);
  }
  function appendLog(msg: string) {
    setDeployLog((prev) => prev + msg + "\n");
  }
  function appendRegLog(msg: string) {
    setActivityLog((prev) => prev + msg + "\n");
  }

  function pickAnvil(index: number) {
    setSelectedAnvil(index);
    setPkInput(ANVIL_ACCOUNTS[index].pk);
  }
  function clearConnection() {
    setPkProvider(null);
    setPkSigner(null);
    setPkAddress(null);
    setSignerStatus("Local signer cleared");
  }

  /** Verify whether the env-configured Sepolia contracts are live on-chain. */
  async function verifySepoliaContracts() {
    try {
      setSepoliaVerifying(true);
      const provider = new ethers.JsonRpcProvider(
        process.env.NEXT_PUBLIC_LOCAL_RPC_URL ?? SEPOLIA_PUBLIC_RPC,
      );
      // Confirm we're on Sepolia
      const network = await provider.getNetwork();
      if (Number(network.chainId) !== SEPOLIA_CHAIN_ID) {
        appendLog(`Verification skipped — RPC returned chainId ${network.chainId}, expected ${SEPOLIA_CHAIN_ID}`);
        return;
      }

      async function isLive(addr: string): Promise<boolean> {
        if (!addr || !/^0x[0-9a-fA-F]{40}$/.test(addr)) return false;
        try {
          const code = await provider.getCode(addr);
          return code !== "0x";
        } catch {
          return false;
        }
      }

      const [reg, fac, usdc, dai, pfr, adapter, vault, comptroller, ptm, verifier] = await Promise.all([
        isLive(ENV_SEPOLIA_ADDRESSES.registry),
        isLive(ENV_SEPOLIA_ADDRESSES.factory),
        isLive(ENV_SEPOLIA_ADDRESSES.usdc),
        isLive(ENV_SEPOLIA_ADDRESSES.dai),
        isLive(ENV_SEPOLIA_ADDRESSES.priceFeedRegistry),
        isLive(ENV_SEPOLIA_ADDRESSES.exchangeAdapter),
        isLive(ENV_SEPOLIA_ADDRESSES.vault),
        isLive(ENV_SEPOLIA_ADDRESSES.comptroller),
        isLive(ENV_SEPOLIA_ADDRESSES.ptm),
        isLive(ENV_SEPOLIA_ADDRESSES.verifier),
      ]);

      setSepoliaLiveness({ registry: reg, factory: fac, usdc, dai, priceFeedRegistry: pfr, exchangeAdapter: adapter, vault, comptroller, ptm, verifier });
      appendLog(
        `Sepolia verify — Registry: ${reg ? "✓" : "✗"} | Factory: ${fac ? "✓" : "✗"} | USDC: ${usdc ? "✓" : "✗"} | DAI: ${dai ? "✓" : "✗"} | PriceFeedRegistry: ${pfr ? "✓" : "✗"} | Adapter: ${adapter ? "✓" : "✗"} | Vault: ${vault ? "✓" : "✗"} | Comptroller: ${comptroller ? "✓" : "✗"} | PTM: ${ptm ? "✓" : "✗"} | Verifier: ${verifier ? "✓" : "✗"}`,
      );
    } catch (err) {
      appendLog(`Sepolia verify failed: ${normaliseError(err)}`);
    } finally {
      setSepoliaVerifying(false);
    }
  }

  async function fetchArtifact(name: string): Promise<ArtifactEntry> {
    if (initialArtifacts[name]) return initialArtifacts[name];
    const response = await fetch(`/api/artifact/${encodeURIComponent(name)}`);
    if (!response.ok)
      throw new Error(
        `Artifact fetch failed: ${response.status} ${response.statusText}`,
      );
    const payload = await response.json();
    if (payload.error) throw new Error(payload.error);
    return { abi: payload.abi, bytecode: payload.bytecode };
  }

  async function getLocalConnection() {
    const privateKey =
      pkInput.trim() ||
      (selectedAnvil !== null ? ANVIL_ACCOUNTS[selectedAnvil]?.pk : "");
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

  async function connectLocalSigner() {
    try {
      setSignerLoading(true);
      const { address } = await getLocalConnection();
      setSignerStatus(`Connected (PK): ${address}`);
      appendLog(`Connected as ${address}`);
    } catch (error) {
      setSignerStatus(`Connection failed: ${normaliseError(error)}`);
    } finally {
      setSignerLoading(false);
    }
  }

  async function getFactoryContract() {
    if (!factoryAddress.trim()) throw new Error("Factory address is required");
    const { provider, signer, address } = await getLocalConnection();
    const factory = new ethers.Contract(
      factoryAddress.trim(),
      factoryAbi,
      signer,
    );
    return { provider, signer, address, factory };
  }

  async function refreshFactoryState() {
    try {
      setSignerLoading(true);
      const { factory } = await getFactoryContract();
      const [registry, priceFeedRegistry, subFactory] = await Promise.all([
        factory.registry() as Promise<string>,
        factory.priceFeedRegistry() as Promise<string>,
        factory.subFactory() as Promise<string>,
      ]);
      setRegistryAddress(registry);
      setFactorySummary({ registry, priceFeedRegistry, subFactory });
      appendLog("Factory state refreshed");
      setSignerStatus("Factory state refreshed");
    } catch (error) {
      setSignerStatus(`Refresh failed: ${normaliseError(error)}`);
    } finally {
      setSignerLoading(false);
    }
  }

  async function deployAll() {
    try {
      setSignerLoading(true);
      setSignerStatus("Deploying smart contracts...");
      if (forceDeploy) {
        appendLog("⚠ Force fresh deploy — new Sepolia contracts will be deployed and app addresses will be repointed");
        appendLog("Existing Sepolia contracts and registry state stay on-chain; this creates a fresh stack instead of overwriting history");
      }
      appendLog("Fetching artifacts...");
      const [{ provider, signer, address }, artERC20, artRegistry, artSubFactory, artFactory, artMockFeed] =
        await Promise.all([
          getLocalConnection(),
          fetchArtifact("MockERC20"),
          fetchArtifact("FundRegistry"),
          fetchArtifact("FundSubFactory"),
          fetchArtifact("FundDeployerFactory"),
          fetchArtifact("MockChainlinkAggregator"),
        ]);
      appendLog("Artifacts loaded");
      const ContractFactory = ethers.ContractFactory;
      let nonce = await provider.getTransactionCount(address, "pending");
      appendLog(`Starting nonce: ${nonce}`);

      // ── Helper: check if a contract is live at an address ───────────────
      async function isContractLive(
        addr: string | undefined | null,
        checkFn?: (contract: ethers.Contract) => Promise<boolean>,
      ): Promise<boolean> {
        if (!addr || addr === ethers.ZeroAddress) return false;
        try {
          const code = await provider.getCode(addr);
          if (code === "0x") return false;
          if (checkFn) {
            return await checkFn(
              new ethers.Contract(addr, ["function owner() view returns (address)"], provider),
            );
          }
          return true;
        } catch {
          return false;
        }
      }

      // ── Helper: try reusing a previously deployed token ─────────────────
      const existingTokens: TokenInfo[] = (() => {
        try {
          const raw = window.localStorage.getItem(TOKENS_LIST_STORAGE_KEY);
          return raw ? (JSON.parse(raw) as TokenInfo[]) : [];
        } catch {
          return [];
        }
      })();

      async function tryReuseToken(symbol: string): Promise<string | null> {
        const existing = existingTokens.find((t) => t.symbol === symbol);
        if (!existing) return null;
        try {
          const tok = new ethers.Contract(
            existing.address,
            ["function symbol() view returns (string)"],
            provider,
          );
          const onChainSymbol: string = await tok.symbol();
          if (onChainSymbol === symbol) return existing.address;
        } catch {
          /* contract no longer exists */
        }
        return null;
      }

      async function validateTokenAddress(
        addr: string | null | undefined,
        symbol: string,
      ): Promise<string | null> {
        if (!addr || addr === ethers.ZeroAddress) return null;
        try {
          const tok = new ethers.Contract(
            addr,
            ["function symbol() view returns (string)"],
            provider,
          );
          const onChainSymbol: string = await tok.symbol();
          if (onChainSymbol === symbol) return addr;
        } catch {
          /* contract no longer exists or symbol mismatch */
        }
        return null;
      }

      // ── 1. Mock tokens — reuse if live unless force deploy is enabled ───
      const erc20Factory = new ContractFactory(
        artERC20.abi,
        artERC20.bytecode,
        signer,
      );
      const mockFeedFactory = new ContractFactory(
        artMockFeed.abi,
        artMockFeed.bytecode,
        signer,
      );

      let usdcAddress = forceDeploy ? null : await tryReuseToken("USDC");
      if (usdcAddress) {
        appendLog(`Reusing existing MockUSDC: ${usdcAddress}`);
      } else {
        appendLog("Deploying MockUSDC...");
        const usdc = await erc20Factory.deploy("USD Coin", "USDC", 6, {
          nonce,
        });
        await usdc.waitForDeployment();
        usdcAddress = await usdc.getAddress();
        appendLog(`USDC: ${usdcAddress}`);
        nonce += 1;
      }

      let daiAddress = forceDeploy ? null : await tryReuseToken("DAI");
      if (daiAddress) {
        appendLog(`Reusing existing MockDAI: ${daiAddress}`);
      } else {
        appendLog("Deploying MockDAI...");
        const dai = await erc20Factory.deploy("Dai Stablecoin", "DAI", 18, {
          nonce,
        });
        await dai.waitForDeployment();
        daiAddress = await dai.getAddress();
        appendLog(`DAI: ${daiAddress}`);
        nonce += 1;
      }

      // ── 2. FundRegistry — reuse if live and compatible, else deploy ────
      let nextRegistryAddress = registryAddress;
      let registryLive = false;
      if (!forceDeploy && registryAddress) {
        try {
          const reg = new ethers.Contract(
            registryAddress,
            ["function owner() view returns (address)", "function getFundCount() view returns (uint256)"],
            provider,
          );
          await reg.owner();
          await reg.getFundCount();
          registryLive = true;
        } catch {
          registryLive = false;
        }
      }
      if (registryLive) {
        appendLog(`Reusing existing FundRegistry: ${registryAddress}`);
      } else {
        appendLog("Deploying FundRegistry...");
        const registryFactory = new ContractFactory(
          artRegistry.abi,
          artRegistry.bytecode,
          signer,
        );
        const registry = await registryFactory.deploy({ nonce });
        await registry.waitForDeployment();
        nextRegistryAddress = await registry.getAddress();
        appendLog(`FundRegistry: ${nextRegistryAddress}`);
        nonce += 1;
      }

      // ── 3. PriceFeedRegistry — deploy before factory (factory constructor takes PFR address)
      const artPFR = await fetchArtifact("PriceFeedRegistry");
      appendLog("Deploying PriceFeedRegistry...");
      const pfrFactory = new ContractFactory(artPFR.abi, artPFR.bytecode, signer);
      const pfrContract = await pfrFactory.deploy({ nonce });
      await pfrContract.waitForDeployment();
      const nextPFRAddress = await pfrContract.getAddress();
      appendLog(`PriceFeedRegistry: ${nextPFRAddress}`);
      nonce += 1;

      // ── 4. FundSubFactory — always deploy fresh (stateless, cheap, embeds Vault+Comptroller)
      appendLog("Deploying FundSubFactory...");
      const subFactoryContractFactory = new ContractFactory(artSubFactory.abi, artSubFactory.bytecode, signer);
      const subFactoryContract = await subFactoryContractFactory.deploy({ nonce });
      await subFactoryContract.waitForDeployment();
      const nextSubFactoryAddress = await subFactoryContract.getAddress();
      appendLog(`FundSubFactory: ${nextSubFactoryAddress}`);
      nonce += 1;

      // ── 5. FundDeployerFactory — reuse if live and compatible, else deploy.
      // Factory holds immutable refs to registry, priceFeedRegistry, and subFactory.
      // If any was redeployed (PFR/SubFactory always are), factory must also redeploy.
      let nextFactoryAddress = factoryAddress;
      let factoryLive = false;
      if (!forceDeploy && registryLive && factoryAddress) {
        try {
          const fac = new ethers.Contract(
            factoryAddress,
            [
              "function registry() view returns (address)",
              "function priceFeedRegistry() view returns (address)",
              "function subFactory() view returns (address)",
            ],
            provider,
          );
          const [facRegistry, facPFR, facSub] = await Promise.all([
            fac.registry() as Promise<string>,
            fac.priceFeedRegistry() as Promise<string>,
            fac.subFactory() as Promise<string>,
          ]);
          if (
            facRegistry.toLowerCase() === nextRegistryAddress.toLowerCase() &&
            facPFR.toLowerCase() === nextPFRAddress.toLowerCase() &&
            facSub.toLowerCase() === nextSubFactoryAddress.toLowerCase()
          ) {
            factoryLive = true;
          } else {
            appendLog(`Factory immutable mismatch — redeploying`);
          }
        } catch {
          factoryLive = false;
        }
      }
      if (factoryLive) {
        appendLog(`Reusing existing FundDeployerFactory: ${factoryAddress}`);
      } else {
        appendLog("Deploying FundDeployerFactory...");
        const factoryFactory2 = new ContractFactory(
          artFactory.abi,
          artFactory.bytecode,
          signer,
        );
        const deployedFactory = await factoryFactory2.deploy(
          nextRegistryAddress,
          nextPFRAddress,
          nextSubFactoryAddress,
          { nonce },
        );
        await deployedFactory.waitForDeployment();
        nextFactoryAddress = await deployedFactory.getAddress();
        appendLog(`FundDeployerFactory: ${nextFactoryAddress}`);
        nonce += 1;

        // Authorise factory in registry
        appendLog("Authorising factory in FundRegistry...");
        const registryContract = new ethers.Contract(
          nextRegistryAddress,
          registryAbi,
          signer,
        );
        const authTx = await registryContract.authoriseDeployer(
          nextFactoryAddress,
          { nonce },
        );
        await authTx.wait();
        appendLog("Factory authorised in registry");
        nonce += 1;
      }

      // ── 5. MockExchangeAdapter ────────────────────────────────────────────
      const artAdapter = await fetchArtifact("MockExchangeAdapter");
      appendLog("Deploying MockExchangeAdapter...");
      const adapterFactory = new ContractFactory(artAdapter.abi, artAdapter.bytecode, signer);
      const adapterContract = await adapterFactory.deploy(0, { nonce });
      await adapterContract.waitForDeployment();
      const nextAdapterAddress = await adapterContract.getAddress();
      appendLog(`MockExchangeAdapter: ${nextAdapterAddress}`);
      nonce += 1;

      appendLog("Provisioning PriceFeedRegistry and MockExchangeAdapter...");
      const priceFeedRegistryContract = new ethers.Contract(
        nextPFRAddress,
        ["function setPriceFeed(address,address) external"],
        signer,
      );
      const adapterProvisionContract = new ethers.Contract(
        nextAdapterAddress,
        ["function setPairRate(address,address,uint256) external"],
        signer,
      );
      const priceFeedContract = (feedAddress: string) =>
        new ethers.Contract(
          feedAddress,
          ["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"],
          provider,
        );

      const usdcContract = new ethers.Contract(
        usdcAddress,
        ["function mint(address,uint256) external"],
        signer,
      );
      const usdcFeedTx = await priceFeedRegistryContract.setPriceFeed(
        usdcAddress,
        SEPOLIA_CHAINLINK_USDC_USD,
        { nonce },
      );
      await usdcFeedTx.wait();
      appendLog("Registered USDC/USD price feed");
      nonce += 1;

      const adapterUsdcLiquidityTx = await usdcContract.mint(
        nextAdapterAddress,
        BigInt(500_000) * BigInt(1_000_000),
        { nonce },
      );
      await adapterUsdcLiquidityTx.wait();
      appendLog("Minted 500,000 USDC to adapter");
      nonce += 1;

      const [, usdcPriceRaw] = await priceFeedContract(SEPOLIA_CHAINLINK_USDC_USD).latestRoundData();
      const usdcPrice = BigInt(usdcPriceRaw);

      const nextAdapterTokens: TokenInfo[] = [];

      for (const tokenConfig of SEPOLIA_ADAPTER_TOKEN_CONFIGS) {
        let tokenAddress: string | null = null;
        if (!forceDeploy) {
          tokenAddress =
            (await validateTokenAddress(tokenConfig.address, tokenConfig.symbol)) ??
            (await tryReuseToken(tokenConfig.symbol));
        }

        if (tokenAddress) {
          appendLog(`Reusing ${tokenConfig.symbol}: ${tokenAddress}`);
        } else {
          appendLog(`Deploying Mock${tokenConfig.symbol}...`);
          const token = await erc20Factory.deploy(
            tokenConfig.name,
            tokenConfig.symbol,
            tokenConfig.decimals,
            { nonce },
          );
          await token.waitForDeployment();
          tokenAddress = await token.getAddress();
          appendLog(`${tokenConfig.symbol}: ${tokenAddress}`);
          nonce += 1;
        }

        let feedAddress = tokenConfig.chainlinkFeed;
        if (!feedAddress || feedAddress === ethers.ZeroAddress) {
          if (!tokenConfig.mockPrice || tokenConfig.mockPrice <= 0n) {
            throw new Error(`Missing mock price for ${tokenConfig.symbol}`);
          }
          appendLog(`Deploying mock feed for ${tokenConfig.symbol}...`);
          const mockFeed = await mockFeedFactory.deploy(
            tokenConfig.mockPrice,
            MOCK_FEED_DECIMALS,
            { nonce },
          );
          await mockFeed.waitForDeployment();
          feedAddress = await mockFeed.getAddress();
          appendLog(`${tokenConfig.symbol} feed: ${feedAddress}`);
          nonce += 1;
        }

        const tokenContract = new ethers.Contract(
          tokenAddress,
          ["function mint(address,uint256) external"],
          signer,
        );

        const setFeedTx = await priceFeedRegistryContract.setPriceFeed(
          tokenAddress,
          feedAddress,
          { nonce },
        );
        await setFeedTx.wait();
        nonce += 1;

        const liquidityAmount =
          BigInt(tokenConfig.mintToAdapter) * (BigInt(10) ** BigInt(tokenConfig.decimals));
        const mintLiquidityTx = await tokenContract.mint(nextAdapterAddress, liquidityAmount, { nonce });
        await mintLiquidityTx.wait();
        nonce += 1;

        const [, tokenPriceRaw] = await priceFeedContract(feedAddress).latestRoundData();
        const tokenPrice = BigInt(tokenPriceRaw);
        if (usdcPrice <= 0n || tokenPrice <= 0n) {
          throw new Error(`Invalid Chainlink price while provisioning ${tokenConfig.symbol}`);
        }

        const forwardRate =
          (10n ** 18n) * usdcPrice * (10n ** BigInt(tokenConfig.decimals)) /
          (tokenPrice * 10n ** 6n);
        const reverseRate =
          (10n ** 18n) * tokenPrice * 10n ** 6n /
          (usdcPrice * (10n ** BigInt(tokenConfig.decimals)));

        const setForwardRateTx = await adapterProvisionContract.setPairRate(
          usdcAddress,
          tokenAddress,
          forwardRate,
          { nonce },
        );
        await setForwardRateTx.wait();
        nonce += 1;

        const setReverseRateTx = await adapterProvisionContract.setPairRate(
          tokenAddress,
          usdcAddress,
          reverseRate,
          { nonce },
        );
        await setReverseRateTx.wait();
        nonce += 1;

        appendLog(
          `Provisioned ${tokenConfig.symbol} liquidity and rates (USDC->${tokenConfig.symbol}=${forwardRate}, ${tokenConfig.symbol}->USDC=${reverseRate})`,
        );

        nextAdapterTokens.push({
          address: tokenAddress,
          symbol: tokenConfig.symbol,
          decimals: tokenConfig.decimals,
        });
      }

      // ── 6. Vault ──────────────────────────────────────────────────────────
      const artVault = await fetchArtifact("Vault");
      appendLog("Deploying Vault...");
      const vaultFactory = new ContractFactory(artVault.abi, artVault.bytecode, signer);
      const vaultContract = await vaultFactory.deploy(usdcAddress, "Demo Fund Shares", "DFS", { nonce });
      await vaultContract.waitForDeployment();
      const nextVaultAddress = await vaultContract.getAddress();
      appendLog(`Vault: ${nextVaultAddress}`);
      nonce += 1;

      // ── 7. Comptroller ────────────────────────────────────────────────────
      const artComptroller = await fetchArtifact("Comptroller");
      appendLog("Deploying Comptroller...");
      const comptrollerFactory = new ContractFactory(artComptroller.abi, artComptroller.bytecode, signer);
      const comptrollerContract = await comptrollerFactory.deploy(nextVaultAddress, 150, 2000, 50, 50, { nonce });
      await comptrollerContract.waitForDeployment();
      const nextComptrollerAddress = await comptrollerContract.getAddress();
      appendLog(`Comptroller: ${nextComptrollerAddress}`);
      nonce += 1;

      // ── 8. Wire Vault + Comptroller ───────────────────────────────────────
      appendLog("Wiring Vault → Comptroller + PriceFeedRegistry...");
      const vaultWire = new ethers.Contract(
        nextVaultAddress,
        ["function setComptroller(address) external", "function setPriceFeedRegistry(address) external"],
        signer,
      );
      const setCtrlTx = await vaultWire.setComptroller(nextComptrollerAddress, { nonce });
      await setCtrlTx.wait();
      nonce += 1;
      const setPFRTx = await vaultWire.setPriceFeedRegistry(nextPFRAddress, { nonce });
      await setPFRTx.wait();
      nonce += 1;

      const comptrollerWire = new ethers.Contract(
        nextComptrollerAddress,
        ["function allowAdapter(address) external"],
        signer,
      );
      const allowAdapterTx = await comptrollerWire.allowAdapter(nextAdapterAddress, { nonce });
      await allowAdapterTx.wait();
      appendLog("Adapter allowed in Comptroller");
      nonce += 1;

      // Register demo fund in registry
      appendLog("Registering demo fund in FundRegistry...");
      const registryWire = new ethers.Contract(
        nextRegistryAddress,
        [
          "function registerFund(address,address,address,address,string,string,string[],uint16[]) external",
        ],
        signer,
      );
      const registerTx = await registryWire.registerFund(
        nextVaultAddress,
        nextComptrollerAddress,
        address,
        usdcAddress,
        "Demo Fund Shares",
        "DFS",
        ["USDC"],
        [10000],
        { nonce },
      );
      await registerTx.wait();
      appendLog("Demo fund registered");
      nonce += 1;

      // Mint some test USDC to deployer
      appendLog("Minting test USDC to deployer...");
      const mintTx = await usdcContract.mint(address, BigInt(100_000) * BigInt(1_000_000), { nonce });
      await mintTx.wait();
      appendLog("Minted 100,000 USDC");
      nonce += 1;

      // ── 9. Groth16Verifier ────────────────────────────────────────────────
      const artVerifier = await fetchArtifact("Groth16Verifier");
      appendLog("Deploying Groth16Verifier...");
      const verifierFactory = new ContractFactory(artVerifier.abi, artVerifier.bytecode, signer);
      const verifierContract = await verifierFactory.deploy({ nonce });
      await verifierContract.waitForDeployment();
      const nextVerifierAddress = await verifierContract.getAddress();
      appendLog(`Groth16Verifier: ${nextVerifierAddress}`);
      nonce += 1;

      // ── 10. Poseidon(5) via raw CREATE ────────────────────────────────────
      appendLog("Fetching Poseidon(5) initcode...");
      const poseidonRes = await fetch("/api/zk/poseidon-initcode");
      if (!poseidonRes.ok) throw new Error("Failed to fetch Poseidon initcode");
      const { initcode } = await poseidonRes.json() as { initcode: string };
      appendLog("Deploying Poseidon(5) via raw CREATE...");
      const poseidonTx = await signer.sendTransaction({ data: initcode, nonce });
      const poseidonReceipt = await poseidonTx.wait();
      const nextPoseidonAddress = poseidonReceipt?.contractAddress;
      if (!nextPoseidonAddress) throw new Error("Poseidon(5) deployment failed — no contractAddress in receipt");
      appendLog(`Poseidon(5): ${nextPoseidonAddress}`);
      nonce += 1;

      // ── 11. PrivateTradeManager ───────────────────────────────────────────
      const artPTM = await fetchArtifact("PrivateTradeManager");
      appendLog("Deploying PrivateTradeManager...");
      const ptmFactory = new ContractFactory(artPTM.abi, artPTM.bytecode, signer);
      const ptmContract = await ptmFactory.deploy(nextVerifierAddress, nextPoseidonAddress, { nonce });
      await ptmContract.waitForDeployment();
      const nextPTMAddress = await ptmContract.getAddress();
      appendLog(`PrivateTradeManager: ${nextPTMAddress}`);
      nonce += 1;

      // ── 12. Wire PTM into Comptroller ─────────────────────────────────────
      appendLog("Setting PrivateTradeManager in Comptroller...");
      const setPTMContract = new ethers.Contract(
        nextComptrollerAddress,
        ["function setPrivateTradeManager(address) external"],
        signer,
      );
      const setPTMTx = await setPTMContract.setPrivateTradeManager(nextPTMAddress, { nonce });
      await setPTMTx.wait();
      appendLog("PrivateTradeManager wired into Comptroller");
      nonce += 1;

      // ── 13. Persist addresses and refresh state ───────────────────────────
      const nextTokens: TokenInfo[] = [
        { address: usdcAddress, symbol: "USDC", decimals: 6 },
        { address: daiAddress, symbol: "DAI", decimals: 18 },
        ...nextAdapterTokens,
      ];
      setRegistryAddress(nextRegistryAddress);
      setFactoryAddress(nextFactoryAddress);
      setTokensListPersisted(nextTokens);
      writeSharedStorageValue(
        SHARED_ADDRESS_KEYS.privateTradeExchangeAdapterAddress,
        nextAdapterAddress,
      );
      writeSharedStorageValue(
        SHARED_ADDRESS_KEYS.privateTradeManagerAddress,
        nextPTMAddress,
      );
      writeSharedStorageValue(
        SHARED_ADDRESS_KEYS.privateTradeVerifierAddress,
        nextVerifierAddress,
      );
      writeSharedStorageValue(
        SHARED_ADDRESS_KEYS.privateTradeComptrollerAddress,
        nextComptrollerAddress,
      );

      // Update .env.local so addresses survive server restarts
      try {
        const payload: Record<string, string> = {
          NEXT_PUBLIC_REGISTRY_ADDRESS: nextRegistryAddress,
          NEXT_PUBLIC_FACTORY_ADDRESS: nextFactoryAddress,
        };
        for (const token of nextTokens) {
          if (token.address) {
            payload[`NEXT_PUBLIC_MOCK_${token.symbol.toUpperCase()}_ADDRESS`] = token.address;
          }
        }
        payload.NEXT_PUBLIC_PRICE_FEED_REGISTRY_ADDRESS = nextPFRAddress;
        payload.NEXT_PUBLIC_EXCHANGE_ADAPTER_ADDRESS = nextAdapterAddress;
        payload.NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS = nextAdapterAddress;
        payload.NEXT_PUBLIC_VAULT_ADDRESS = nextVaultAddress;
        payload.NEXT_PUBLIC_COMPTROLLER_ADDRESS = nextComptrollerAddress;
        payload.NEXT_PUBLIC_PRIVATE_TRADE_COMPTROLLER_ADDRESS = nextComptrollerAddress;
        payload.NEXT_PUBLIC_PRIVATE_TRADE_MANAGER_ADDRESS = nextPTMAddress;
        payload.NEXT_PUBLIC_PRIVATE_TRADE_VERIFIER_ADDRESS = nextVerifierAddress;

        const res = await fetch("/api/env/update-addresses", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          appendLog(".env.local updated with all contract and mock token addresses");
          appendLog("Restart the Next.js dev server before using the new NEXT_PUBLIC_* addresses in client-side flows");
          // Reset cached liveness so panel re-verifies on next click
          setSepoliaLiveness(null);
        } else {
          appendLog("Warning: could not update .env.local (non-critical)");
        }
      } catch {
        appendLog("Warning: could not update .env.local (non-critical)");
      }

      appendLog(`Registry:          ${nextRegistryAddress}`);
      appendLog(`Factory:           ${nextFactoryAddress}`);
      appendLog(`PriceFeedRegistry: ${nextPFRAddress}`);
      appendLog(`SubFactory:        ${nextSubFactoryAddress}`);
      appendLog("Deployment complete");
      setSignerStatus("Contracts deployed");

      setFactorySummary({
        registry: nextRegistryAddress,
        priceFeedRegistry: nextPFRAddress,
        subFactory: nextSubFactoryAddress,
      });
    } catch (error) {
      const message = normaliseError(error);
      appendLog(`Error: ${message}`);
      setSignerStatus(`Deploy failed: ${message}`);
    } finally {
      setSignerLoading(false);
    }
  }

  // Whitelist functions removed — the updated FundDeployerFactory no longer has
  // denomination whitelist functionality.

  // ── Registry Panel helpers ────────────────────────────────────────────────

  useEffect(() => {
    setRegProviderState(null);
    setRegSignerState(null);
    setRegSignerAddress(null);
  }, [rpcUrl, pkInput]);

  async function getRegLocalConnection() {
    const privateKey = pkInput.trim();
    if (!privateKey)
      throw new Error(
        "Private key is required (configure in Blockchain Setup)",
      );
    const provider = regProviderState ?? new ethers.JsonRpcProvider(rpcUrl);
    await provider.getNetwork();
    const signer = regSignerState ?? new ethers.Wallet(privateKey, provider);
    const address = regSignerAddress ?? (await signer.getAddress());
    if (regProviderState !== provider) setRegProviderState(provider);
    if (regSignerState !== signer) setRegSignerState(signer);
    if (regSignerAddress !== address) setRegSignerAddress(address);
    return { provider, signer, address };
  }

  async function connectRegSigner() {
    try {
      setRegLoading(true);
      const { address } = await getRegLocalConnection();
      setRegStatus(`Connected (PK): ${address}`);
      appendRegLog(`Connected as ${address}`);
    } catch (error) {
      setRegStatus(`Connection failed: ${normaliseError(error)}`);
    } finally {
      setRegLoading(false);
    }
  }

  function clearRegConnection() {
    setRegProviderState(null);
    setRegSignerState(null);
    setRegSignerAddress(null);
    setRegStatus("Local signer cleared");
  }

  async function getRegistryContract() {
    if (!registryAddress.trim())
      throw new Error("Registry address is required");
    const { provider, signer, address } = await getRegLocalConnection();
    const registry = new ethers.Contract(
      registryAddress.trim(),
      registryFullAbi,
      signer,
    );
    return { provider, signer, address, registry };
  }

  async function refreshRegistryOverview() {
    try {
      setRegLoading(true);
      const { registry } = await getRegistryContract();
      const [owner, countRaw, active] = await Promise.all([
        registry.owner(),
        registry.getFundCount(),
        registry.getActiveFunds(),
      ]);
      setOwnerAddress(owner);
      setFundCount(Number(countRaw));
      setActiveFunds([...active]);
      appendRegLog("Registry overview refreshed");
      setRegStatus("Registry overview refreshed");
    } catch (error) {
      setRegStatus(`Refresh failed: ${normaliseError(error)}`);
    } finally {
      setRegLoading(false);
    }
  }

  async function checkDeployer() {
    try {
      setRegLoading(true);
      if (!deployerAddress.trim())
        throw new Error("Deployer address is required");
      const { registry } = await getRegistryContract();
      const isAuthorised = await registry.authorisedDeployers(
        deployerAddress.trim(),
      );
      setDeployerAuthorised(Boolean(isAuthorised));
      appendRegLog(
        `Deployer ${deployerAddress.trim()} is ${isAuthorised ? "authorised" : "not authorised"}`,
      );
      setRegStatus(
        `Deployer is ${isAuthorised ? "authorised" : "not authorised"}`,
      );
    } catch (error) {
      setRegStatus(`Deployer check failed: ${normaliseError(error)}`);
    } finally {
      setRegLoading(false);
    }
  }

  async function updateDeployer(allow: boolean) {
    try {
      setRegLoading(true);
      if (!deployerAddress.trim())
        throw new Error("Deployer address is required");
      const { provider, address, registry } = await getRegistryContract();
      const nonce = await provider.getTransactionCount(address, "pending");
      const tx = allow
        ? await registry.authoriseDeployer(deployerAddress.trim(), { nonce })
        : await registry.revokeDeployer(deployerAddress.trim(), { nonce });
      appendRegLog(`${allow ? "Authorise" : "Revoke"} deployer tx: ${tx.hash}`);
      await tx.wait();
      setDeployerAuthorised(allow);
      setRegStatus(`Deployer ${allow ? "authorised" : "revoked"}`);
      await refreshRegistryOverview();
    } catch (error) {
      setRegStatus(`Deployer update failed: ${normaliseError(error)}`);
    } finally {
      setRegLoading(false);
    }
  }

  async function registerFundOnChain() {
    try {
      setRegLoading(true);
      if (!registerVault.trim()) throw new Error("Vault address is required");
      if (!registerComptroller.trim())
        throw new Error("Comptroller address is required");
      if (!registerManager.trim())
        throw new Error("Manager address is required");
      if (!registerDenomination.trim())
        throw new Error("Denomination asset is required");
      if (!registerFundName.trim()) throw new Error("Fund name is required");
      if (!registerShareSymbol.trim())
        throw new Error("Share symbol is required");
      const trackedSymbols = parseCsvUppercaseList(
        registerTrackedSymbols,
        "Tracked asset symbols",
      );
      const allocationBps = parseCsvBpsList(
        registerAllocationBps,
        "Allocation bps",
      );
      if (trackedSymbols.length !== allocationBps.length) {
        throw new Error(
          "Tracked asset symbols and allocation bps must have the same number of items",
        );
      }
      if (allocationBps.reduce((sum, value) => sum + value, 0) !== 10_000) {
        throw new Error("Allocation bps must sum to 10000");
      }
      const { provider, address, registry } = await getRegistryContract();
      const nonce = await provider.getTransactionCount(address, "pending");
      const tx = await registry.registerFund(
        registerVault.trim(),
        registerComptroller.trim(),
        registerManager.trim(),
        registerDenomination.trim(),
        registerFundName.trim(),
        registerShareSymbol.trim(),
        trackedSymbols,
        allocationBps,
        { nonce },
      );
      appendRegLog(`Register fund tx: ${tx.hash}`);
      await tx.wait();
      setRegStatus("Fund registered");
      await refreshRegistryOverview();
      await loadFundInfo(registerVault.trim());
    } catch (error) {
      setRegStatus(`Register failed: ${normaliseError(error)}`);
    } finally {
      setRegLoading(false);
    }
  }

  async function setFundActive(vault: string, active: boolean) {
    try {
      setRegLoading(true);
      const targetVault = vault.trim() || selectedFundVault.trim();
      if (!targetVault) throw new Error("Vault address is required");
      const { provider, address, registry } = await getRegistryContract();
      const nonce = await provider.getTransactionCount(address, "pending");
      const tx = active
        ? await registry.reactivateFund(targetVault, { nonce })
        : await registry.deactivateFund(targetVault, { nonce });
      appendRegLog(`${active ? "Reactivate" : "Deactivate"} tx: ${tx.hash}`);
      await tx.wait();
      setRegStatus(`Fund ${active ? "reactivated" : "deactivated"}`);
      await refreshRegistryOverview();
      await loadFundInfo(targetVault);
    } catch (error) {
      setRegStatus(`Fund status update failed: ${normaliseError(error)}`);
    } finally {
      setRegLoading(false);
    }
  }

  async function loadFundInfo(vaultAddress?: string) {
    try {
      setRegLoading(true);
      const targetVault = (vaultAddress || selectedFundVault).trim();
      if (!targetVault) throw new Error("Vault address is required");
      const { provider, registry } = await getRegistryContract();
      const fi = await registry.getFundInfo(targetVault);
      let trackedAssetSymbols = [...(fi.trackedAssetSymbols ?? [])];
      let allocationsBps = [...(fi.allocationsBps ?? [])];

      if (fi.vault) {
        try {
          const vault = new ethers.Contract(fi.vault, VAULT_READ_ABI, provider);
          const [liveSymbols, liveBps] = await vault.getAllocations();
          trackedAssetSymbols = [...liveSymbols];
          allocationsBps = [...liveBps];
        } catch {
          /* Fall back to registry snapshot */
        }
      }

      setSelectedFundVault(targetVault);
      setSelectedFundInfo({
        manager: fi.manager,
        vault: fi.vault,
        comptroller: fi.comptroller,
        denominationAsset: fi.denominationAsset,
        fundName: fi.fundName,
        shareSymbol: fi.shareSymbol,
        inceptionTimestamp: fi.inceptionTimestamp,
        isActive: fi.isActive,
        trackedAssetSymbols,
        allocationsBps,
      });
      appendRegLog(`Loaded fund info for ${targetVault}`);
      setRegStatus("Fund info loaded");
    } catch (error) {
      setRegStatus(`Load fund failed: ${normaliseError(error)}`);
    } finally {
      setRegLoading(false);
    }
  }

  async function loadManagerFunds() {
    try {
      setRegLoading(true);
      if (!managerQueryAddress.trim())
        throw new Error("Manager address is required");
      const { registry } = await getRegistryContract();
      const funds = await registry.getFundsByManager(
        managerQueryAddress.trim(),
      );
      setManagerFunds([...funds]);
      appendRegLog(
        `Loaded ${funds.length} fund(s) for manager ${managerQueryAddress.trim()}`,
      );
      setRegStatus("Manager funds loaded");
    } catch (error) {
      setRegStatus(`Manager query failed: ${normaliseError(error)}`);
    } finally {
      setRegLoading(false);
    }
  }

  async function loadPaginatedFunds() {
    try {
      setRegLoading(true);
      const { registry } = await getRegistryContract();
      const funds = await registry.getFundsPaginated(
        paginationOffset,
        paginationLimit,
      );
      setPaginatedFunds([...funds]);
      appendRegLog(
        `Loaded paginated funds: offset ${paginationOffset}, limit ${paginationLimit}`,
      );
      setRegStatus("Paginated funds loaded");
    } catch (error) {
      setRegStatus(`Pagination query failed: ${normaliseError(error)}`);
    } finally {
      setRegLoading(false);
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
          Admin Dashboard
        </h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
          Blockchain infrastructure setup, contract deployment, and fund
          registry management.
        </p>
      </div>

      {/* ── Platform Risk Threshold Floor ──────────────────────────── */}
      <AdminRiskThresholdPanel />

      {/* ── Admin workflow banner ─────────────────────────────────────── */}
      <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-amber-600 dark:text-amber-400 text-sm font-semibold">
            ⚙ Admin workflow
          </span>
          <span className="text-xs text-amber-600 dark:text-amber-400">
            Complete Part 1 (Blockchain Setup) → Part 2 (Fund Registry) in
            order.
          </span>
        </div>
      </div>

      {/* ── Blockchain Setup Section ─────────────────────────────────────── */}
      <div className="rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
        <div className="w-full flex justify-between items-center px-5 py-3 bg-gray-50 dark:bg-gray-800">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 text-[10px] font-bold uppercase tracking-wide">
              Part 1
            </span>
            <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">
              Blockchain Setup
            </span>
            {pkAddress && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 font-medium">
                Connected: {pkAddress.slice(0, 6)}…{pkAddress.slice(-4)}
              </span>
            )}
            {factoryAddress && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-medium">
                Factory set
              </span>
            )}
            {/* Network badge */}
            <span
              className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                networkMode === "sepolia"
                  ? "bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300"
                  : "bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400"
              }`}
            >
              {networkMode === "sepolia" ? "Sepolia testnet" : "Local Anvil"}
            </span>
          </div>
          {/* Network selector */}
          <div className="flex gap-2 ml-auto">
            {(["local", "sepolia"] as NetworkMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setNetworkMode(mode)}
                className={`px-3 py-1 text-xs font-medium rounded-md border transition-colors ${
                  networkMode === mode
                    ? mode === "sepolia"
                      ? "bg-purple-600 text-white border-purple-600"
                      : "bg-blue-600 text-white border-blue-600"
                    : "bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-600"
                }`}
              >
                {mode === "local" ? "Local Anvil" : "Sepolia Testnet"}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 border-t border-gray-200 dark:border-gray-700">
          {/* Sepolia testnet warning */}
          {networkMode === "sepolia" && (
            <div className="rounded-lg border border-yellow-200 dark:border-yellow-700 bg-yellow-50 dark:bg-yellow-900/20 px-4 py-3 mb-4 flex items-start gap-2">
              <span className="text-yellow-600 dark:text-yellow-400 text-base mt-0.5">⚠</span>
              <div>
                <span className="text-sm font-semibold text-yellow-700 dark:text-yellow-300">
                  Sepolia Testnet mode
                </span>
                <p className="text-xs text-yellow-600 dark:text-yellow-400 mt-0.5">
                  Transactions will be sent to the <strong>Ethereum Sepolia testnet</strong>.
                  Deploying consumes Sepolia ETH. Make sure your signer wallet has enough testnet
                  ETH before clicking &quot;Deploy contracts&quot;.
                </p>
              </div>
            </div>
          )}

          {/* ── Sepolia deployment status panel ────────────────────────── */}
          {networkMode === "sepolia" && (
            <div className="rounded-lg border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-900/10 p-4 mb-6">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-semibold text-purple-800 dark:text-purple-300">
                    Current Sepolia Deployment
                  </h3>
                  <p className="text-xs text-purple-600 dark:text-purple-400 mt-0.5">
                    Addresses stored in <code className="bg-purple-100 dark:bg-purple-900/40 px-1 rounded">.env.local</code>.
                    Click &quot;Verify&quot; to check if contracts are live on-chain.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={verifySepoliaContracts}
                  disabled={sepoliaVerifying}
                  className="px-3 py-1.5 text-xs font-medium bg-purple-600 text-white rounded-md hover:bg-purple-700 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {sepoliaVerifying ? "Verifying…" : "Verify live"}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    ["FundRegistry", ENV_SEPOLIA_ADDRESSES.registry, sepoliaLiveness?.registry],
                    ["FundDeployerFactory", ENV_SEPOLIA_ADDRESSES.factory, sepoliaLiveness?.factory],
                    ["MockUSDC", ENV_SEPOLIA_ADDRESSES.usdc, sepoliaLiveness?.usdc],
                    ["MockDAI", ENV_SEPOLIA_ADDRESSES.dai, sepoliaLiveness?.dai],
                    ["PriceFeedRegistry", ENV_SEPOLIA_ADDRESSES.priceFeedRegistry, sepoliaLiveness?.priceFeedRegistry],
                    ["ExchangeAdapter", ENV_SEPOLIA_ADDRESSES.exchangeAdapter, sepoliaLiveness?.exchangeAdapter],
                    ["Vault", ENV_SEPOLIA_ADDRESSES.vault, sepoliaLiveness?.vault],
                    ["Comptroller", ENV_SEPOLIA_ADDRESSES.comptroller, sepoliaLiveness?.comptroller],
                    ["PrivateTradeManager", ENV_SEPOLIA_ADDRESSES.ptm, sepoliaLiveness?.ptm],
                    ["Groth16Verifier", ENV_SEPOLIA_ADDRESSES.verifier, sepoliaLiveness?.verifier],
                  ] as [string, string, boolean | null | undefined][]
                ).map(([label, addr, live]) => (
                  <div
                    key={label}
                    className="rounded-md border border-purple-200 dark:border-purple-700 bg-white dark:bg-purple-950/30 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-wide text-purple-500 dark:text-purple-400">
                        {label}
                      </div>
                      <div className="text-xs font-mono text-gray-700 dark:text-gray-300 truncate">
                        {addr ? `${addr.slice(0, 10)}…${addr.slice(-6)}` : "not set"}
                      </div>
                    </div>
                    {live === null || live === undefined ? null : (
                      <span
                        className={`text-xs font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap ${
                          live
                            ? "bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300"
                            : "bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400"
                        }`}
                      >
                        {live ? "✓ live" : "✗ not found"}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-purple-500 dark:text-purple-500 mt-2">
                To update these addresses: connect your signer below, then click{" "}
                <strong>&quot;Deploy contracts&quot;</strong>. New addresses will be saved to{" "}
                <code>.env.local</code> automatically.
              </p>
            </div>
          )}

          {/* Step guide */}
          <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-4 mb-6">
            <div className="text-sm font-semibold text-blue-800 dark:text-blue-300 mb-1">
              Quick guide
            </div>
            <ol className="text-xs text-blue-700 dark:text-blue-400 space-y-0.5 list-decimal list-inside">
              <li>
                Select an account (or paste a private key) and click{" "}
                <span className="font-semibold">&quot;Connect&quot;</span>.
              </li>
              <li>
                Click{" "}
                <span className="font-semibold">
                  &quot;Deploy contracts&quot;
                </span>{" "}
                to deploy MockERC20s, FundRegistry, and FundDeployerFactory
                {networkMode === "sepolia" ? " to Sepolia" : " locally"}.
              </li>
              <li>
                Use{" "}
                <span className="font-semibold">
                  &quot;Refresh factory&quot;
                </span>{" "}
                to reload factory state after external changes.
              </li>
            </ol>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Signer panel */}
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-white">
                    {networkMode === "sepolia" ? "Sepolia RPC / private key" : "Local RPC / private key"}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {networkMode === "sepolia"
                      ? "Sepolia testnet signer — costs real testnet ETH."
                      : "Local accounts or any local signer key."}
                  </p>
                </div>
                <span className="text-xs px-2 py-1 rounded bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-100 dark:border-blue-800">
                  No wallet required
                </span>
              </div>
              <div className="flex gap-1.5 mb-3 flex-wrap">
                {ANVIL_ACCOUNTS.map((account, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => pickAnvil(index)}
                    className={`px-2 py-1 text-xs border rounded transition-colors ${
                      selectedAnvil === index
                        ? "bg-blue-50 dark:bg-blue-900/30 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300"
                        : "bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-600"
                    }`}
                  >
                    {account.label}
                  </button>
                ))}
              </div>
              <div className="space-y-2">
                <div>
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                    RPC URL
                  </label>
                  <input
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-1.5 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none font-mono"
                    value={rpcUrl}
                    onChange={(e) => setRpcUrl(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Private key
                  </label>
                  <input
                    type="password"
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-1.5 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none font-mono"
                    value={pkInput}
                    onChange={(e) => setPkInput(e.target.value)}
                    placeholder="0x..."
                  />
                </div>
              </div>
              <div className="flex gap-2 mt-3">
                <button
                  type="button"
                  onClick={connectLocalSigner}
                  disabled={signerLoading}
                  className="px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-60 transition-colors"
                >
                  {signerLoading ? "Working..." : "Connect (PK)"}
                </button>
                <button
                  type="button"
                  onClick={clearConnection}
                  disabled={signerLoading}
                  className="px-3 py-1.5 text-xs font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-60 transition-colors"
                >
                  Clear
                </button>
              </div>
              <div className="mt-3 rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 p-2 text-xs text-gray-700 dark:text-gray-300">
                Connected address:{" "}
                <span className="font-medium font-mono">
                  {pkAddress || "none"}
                </span>
              </div>
            </div>

            {/* Factory panel */}
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5">
              <div className="mb-3">
                <h3 className="text-base font-semibold text-gray-900 dark:text-white">
                  {networkMode === "sepolia" ? "Sepolia contract deployment" : "Factory setup"}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {networkMode === "sepolia"
                    ? "Deploy fresh contracts to Sepolia testnet or load existing addresses."
                    : "Deploy a fresh local stack or load an existing factory."}
                </p>
              </div>
              <div className="space-y-2">
                <div>
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Registry address
                  </label>
                  <input
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-1.5 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none font-mono"
                    value={registryAddress}
                    onChange={(e) => setRegistryAddress(e.target.value)}
                    placeholder="0x..."
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Factory address
                  </label>
                  <input
                    className="block w-full border border-gray-200 dark:border-gray-600 rounded-md px-3 py-1.5 text-sm text-gray-900 dark:text-white bg-gray-50 dark:bg-gray-700 focus:border-blue-500 outline-none font-mono"
                    value={factoryAddress}
                    onChange={(e) => setFactoryAddress(e.target.value)}
                    placeholder="0x..."
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <button
                  type="button"
                  onClick={deployAll}
                  disabled={signerLoading}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md disabled:opacity-60 transition-colors ${
                    networkMode === "sepolia"
                      ? "bg-purple-600 text-white hover:bg-purple-700"
                      : "bg-yellow-400 text-black hover:bg-yellow-500"
                  }`}
                >
                  {signerLoading
                    ? "Deploying…"
                    : networkMode === "sepolia"
                      ? "Deploy to Sepolia"
                      : "Deploy contracts"}
                </button>
                <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={forceDeploy}
                    onChange={(e) => setForceDeploy(e.target.checked)}
                    className="rounded border-gray-300 dark:border-gray-600 text-orange-500 focus:ring-orange-500"
                  />
                  Force fresh deploy
                </label>
                <button
                  type="button"
                  onClick={refreshFactoryState}
                  disabled={signerLoading || !factoryAddress.trim()}
                  className="px-3 py-1.5 text-xs font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-60 transition-colors"
                >
                  Refresh factory
                </button>
              </div>

              {/* Deployed tokens */}
              <div className="mt-3">
                <div className="flex items-center justify-between mb-1">
                  <div className="text-xs font-medium text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    Deployed tokens
                  </div>
                  {tokensList.length > 0 && (
                    <button
                      type="button"
                      onClick={clearTokensList}
                      className="text-xs text-red-500 hover:text-red-700 dark:hover:text-red-400 transition-colors"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {tokensList.length === 0 ? (
                  <div className="rounded-md border border-dashed border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700/50 px-3 py-2 text-xs text-gray-400 dark:text-gray-500">
                    No tokens stored — deploy contracts to populate.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {tokensList.map((token) => (
                      <div
                        key={token.address}
                        className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 px-3 py-1.5 flex justify-between items-center"
                      >
                        <span className="text-xs font-semibold text-gray-900 dark:text-white">
                          {token.symbol}
                        </span>
                        <span className="text-xs font-mono text-gray-500 dark:text-gray-400 break-all">
                          {token.address.slice(0, 10)}…{token.address.slice(-6)}
                        </span>
                        <span className="text-[10px] text-gray-400 dark:text-gray-500">
                          {token.decimals}dp
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Factory summary */}
              <div className="grid grid-cols-2 gap-2 mt-3">
                {[
                  {
                    label: "Registry",
                    value: factorySummary?.registry || registryAddress || "—",
                  },
                  {
                    label: "PriceFeedRegistry",
                    value: factorySummary?.priceFeedRegistry
                      ? `${factorySummary.priceFeedRegistry.slice(0, 10)}…${factorySummary.priceFeedRegistry.slice(-6)}`
                      : "—",
                  },
                  {
                    label: "SubFactory",
                    value: factorySummary?.subFactory
                      ? `${factorySummary.subFactory.slice(0, 10)}…${factorySummary.subFactory.slice(-6)}`
                      : "—",
                  },
                ].map(({ label, value }) => (
                  <div
                    key={label}
                    className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 p-2"
                  >
                    <div className="text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      {label}
                    </div>
                    <div className="mt-0.5 text-xs font-medium text-gray-900 dark:text-white break-all">
                      {value}
                    </div>
                  </div>
                ))}
              </div>

              {/* Status / Log */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mt-3">
                <div>
                  <div className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 uppercase tracking-wide">
                    Status
                  </div>
                  <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 px-3 py-2 text-xs text-gray-700 dark:text-gray-300">
                    {signerStatus}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1 uppercase tracking-wide">
                    Deploy log
                  </div>
                  <pre className="p-2 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded text-xs text-gray-700 dark:text-gray-300 max-h-24 overflow-auto whitespace-pre-wrap">
                    {deployLog || "—"}
                  </pre>
                </div>
              </div>
            </div>
          </div>

          {/* ── Advanced setup tools (collapsed by default) ─────────────── */}
          <div className="mt-6 border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvancedSetup((v) => !v)}
              className="w-full flex justify-between items-center px-5 py-3 bg-gray-50 dark:bg-gray-700/50 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors text-left"
            >
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-gray-600 dark:text-gray-300">
                  Advanced Setup Tools
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-200 dark:bg-gray-600 text-gray-500 dark:text-gray-400 font-medium">
                  Factory immutables
                </span>
              </div>
              <span className="text-gray-400 dark:text-gray-500 text-sm">
                {showAdvancedSetup ? "▲" : "▼"}
              </span>
            </button>

            {showAdvancedSetup && (
              <div className="p-5 border-t border-gray-200 dark:border-gray-700">
                <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5">
                  <div className="mb-4">
                    <h3 className="text-base font-semibold text-gray-900 dark:text-white">
                      Factory immutables
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      The updated <code>FundDeployerFactory</code> stores <code>registry</code> and{" "}
                      <code>priceFeedRegistry</code> as immutables. To change them, deploy a new
                      factory (use &quot;Deploy All&quot; above).
                    </p>
                  </div>
                  <div className="space-y-2">
                    {[
                      { label: "Registry", value: factorySummary?.registry || registryAddress || "—" },
                      { label: "PriceFeedRegistry", value: factorySummary?.priceFeedRegistry || "—" },
                      { label: "SubFactory", value: factorySummary?.subFactory || "—" },
                    ].map(({ label, value }) => (
                      <div
                        key={label}
                        className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 p-2"
                      >
                        <div className="text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">
                          {label}
                        </div>
                        <div className="mt-0.5 text-xs font-medium text-gray-900 dark:text-white font-mono break-all">
                          {value}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Fund Registry Section ────────────────────────────────────────── */}
      <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 text-[10px] font-bold uppercase tracking-wide">
                Part 2
              </span>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                Fund Registry
              </h2>
            </div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              Authorise deployers, register funds, and manage active fund
              lifecycle.
            </p>
          </div>
          <div className="hidden sm:flex gap-3">
            <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700 px-3 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Signer
              </div>
              <div className="text-xs font-medium text-gray-900 dark:text-white">
                {shortAddress(regSignerAddress)}
              </div>
            </div>
            <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700 px-3 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Funds
              </div>
              <div className="text-xs font-medium text-gray-900 dark:text-white">
                {fundCount}
              </div>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6">
          {/* Step guide */}
          <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-4">
            <div className="text-sm font-semibold text-blue-800 dark:text-blue-300 mb-1">
              Quick guide
            </div>
            <p className="text-xs text-blue-600 dark:text-blue-400 mb-2">
              Make sure you have completed{" "}
              <span className="font-semibold">Part 1 (Blockchain Setup)</span>{" "}
              first.
            </p>
            <ol className="text-xs text-blue-700 dark:text-blue-400 space-y-0.5 list-decimal list-inside">
              <li>
                Connect to the registry using the same RPC and private key from
                Part 1.
              </li>
              <li>
                Use{" "}
                <span className="font-semibold">
                  &quot;Deployer admin&quot;
                </span>{" "}
                to authorise factory addresses that can register funds.
              </li>
              <li>
                Use{" "}
                <span className="font-semibold">
                  &quot;Manual fund registration&quot;
                </span>{" "}
                to register a fund directly (owner or authorised deployer only).
              </li>
            </ol>
          </div>

          {/* Registry connection + overview */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Connection */}
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-white">
                    Registry connection
                  </h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    RPC and private key are shared from{" "}
                    <span className="font-medium text-gray-700 dark:text-gray-300">
                      Blockchain Setup
                    </span>{" "}
                    above.
                  </p>
                </div>
                {regSignerAddress ? (
                  <span className="text-xs px-2 py-1 rounded bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300 border border-green-100 dark:border-green-800 font-medium">
                    {regSignerAddress.slice(0, 6)}…{regSignerAddress.slice(-4)}
                  </span>
                ) : (
                  <span className="text-xs px-2 py-1 rounded bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-gray-600">
                    Not connected
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Registry address
                  </label>
                  <input
                    className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                    value={registryAddress}
                    onChange={(e) => setRegistryAddress(e.target.value)}
                    placeholder="0x..."
                  />
                </div>
              </div>
              <div className="flex gap-2 mt-4">
                <button
                  onClick={connectRegSigner}
                  disabled={regLoading}
                  className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-60"
                >
                  {regLoading ? "Working..." : "Connect"}
                </button>
                <button
                  onClick={clearRegConnection}
                  disabled={regLoading}
                  className="px-4 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-60"
                >
                  Clear
                </button>
                <button
                  onClick={refreshRegistryOverview}
                  disabled={regLoading || !registryAddress.trim()}
                  className="px-4 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-60"
                >
                  Refresh overview
                </button>
              </div>
            </div>

            {/* Registry overview */}
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
              <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-1">
                Registry overview
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                High-level contract state and active fund discovery.
              </p>
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3">
                  <div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Owner
                  </div>
                  <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white break-all">
                    {ownerAddress || "—"}
                  </div>
                </div>
                <div className="rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3">
                  <div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Fund count
                  </div>
                  <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white">
                    {fundCount}
                  </div>
                </div>
              </div>
              <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Active funds
              </div>
              <div className="space-y-2 max-h-44 overflow-auto">
                {activeFunds.length ? (
                  activeFunds.map((vault, index) => (
                    <button
                      key={`${vault}-${index}`}
                      onClick={() => loadFundInfo(vault)}
                      className="w-full text-left rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3 hover:bg-gray-100 dark:hover:bg-gray-600"
                    >
                      <div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Active fund #{index + 1}
                      </div>
                      <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white break-all">
                        {vault}
                      </div>
                    </button>
                  ))
                ) : (
                  <div className="rounded-md border border-dashed border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 p-6 text-sm text-gray-500 dark:text-gray-400 text-center">
                    No active funds loaded.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── Advanced tools (collapsed by default) ──────────────────── */}
          <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvancedRegistry((v) => !v)}
              className="w-full flex justify-between items-center px-5 py-3 bg-gray-50 dark:bg-gray-700/50 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors text-left"
            >
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-gray-600 dark:text-gray-300">
                  Advanced Registry Tools
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-200 dark:bg-gray-600 text-gray-500 dark:text-gray-400 font-medium">
                  Deployer admin · Manual registration · Discovery
                </span>
              </div>
              <span className="text-gray-400 dark:text-gray-500 text-sm">
                {showAdvancedRegistry ? "▲" : "▼"}
              </span>
            </button>

            {showAdvancedRegistry && (
              <div className="p-6 space-y-6 border-t border-gray-200 dark:border-gray-700">
                {/* Deployer admin + Manual registration */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                  {/* Deployer admin */}
                  <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
                    <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-1">
                      Deployer admin
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                      Authorise or revoke factory-like deployers.
                    </p>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                      Deployer address
                    </label>
                    <input
                      className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                      value={deployerAddress}
                      onChange={(e) => setDeployerAddress(e.target.value)}
                      placeholder="0x..."
                    />
                    <div className="flex flex-wrap gap-2 mt-4">
                      <button
                        onClick={checkDeployer}
                        disabled={regLoading || !registryAddress.trim()}
                        className="px-4 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-60"
                      >
                        Check
                      </button>
                      <button
                        onClick={() => updateDeployer(true)}
                        disabled={regLoading || !registryAddress.trim()}
                        className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-60"
                      >
                        Authorise
                      </button>
                      <button
                        onClick={() => updateDeployer(false)}
                        disabled={regLoading || !registryAddress.trim()}
                        className="px-4 py-2 text-sm font-medium bg-red-600 text-white rounded-md hover:bg-red-700 disabled:opacity-60"
                      >
                        Revoke
                      </button>
                    </div>
                    <div className="mt-4 rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3 text-sm text-gray-700 dark:text-gray-300">
                      Deployer status:{" "}
                      {deployerAuthorised === null
                        ? "Not checked"
                        : deployerAuthorised
                          ? "Authorised ✓"
                          : "Not authorised"}
                    </div>
                  </div>

                  {/* Manual fund registration */}
                  <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
                    <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-1">
                      Manual fund registration
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                      Use only if the signer is the owner or an authorised
                      deployer.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {(
                        [
                          ["Vault", registerVault, setRegisterVault],
                          [
                            "Comptroller",
                            registerComptroller,
                            setRegisterComptroller,
                          ],
                          ["Manager", registerManager, setRegisterManager],
                          [
                            "Denomination asset",
                            registerDenomination,
                            setRegisterDenomination,
                          ],
                          ["Fund name", registerFundName, setRegisterFundName],
                          [
                            "Share symbol",
                            registerShareSymbol,
                            setRegisterShareSymbol,
                          ],
                        ] as [string, string, (v: string) => void][]
                      ).map(([label, val, setter]) => (
                        <div key={label}>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                            {label}
                          </label>
                          <input
                            className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                            value={val}
                            onChange={(e) => setter(e.target.value)}
                            placeholder={
                              label.startsWith("Fund") ||
                              label === "Share symbol"
                                ? label
                                : "0x..."
                            }
                          />
                        </div>
                      ))}
                      <div className="md:col-span-2">
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Tracked asset symbols
                        </label>
                        <input
                          className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                          value={registerTrackedSymbols}
                          onChange={(e) =>
                            setRegisterTrackedSymbols(e.target.value)
                          }
                          placeholder="BTC, ETH"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Allocation bps
                        </label>
                        <input
                          className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                          value={registerAllocationBps}
                          onChange={(e) =>
                            setRegisterAllocationBps(e.target.value)
                          }
                          placeholder="6000, 4000"
                        />
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                          Comma-separated values. Total must equal 10000 bps.
                        </p>
                      </div>
                    </div>
                    <div className="mt-4">
                      <button
                        onClick={registerFundOnChain}
                        disabled={regLoading || !registryAddress.trim()}
                        className="px-4 py-2 text-sm font-medium bg-green-600 text-white rounded-md hover:bg-green-700 disabled:opacity-60"
                      >
                        Register fund
                      </button>
                    </div>
                  </div>
                </div>

                {/* Discovery queries */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                  <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
                    <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-1">
                      Discovery queries
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                      Search by manager and browse paginated fund lists.
                    </p>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                      Manager address
                    </label>
                    <input
                      className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                      value={managerQueryAddress}
                      onChange={(e) => setManagerQueryAddress(e.target.value)}
                      placeholder="0x..."
                    />
                    <div className="flex gap-2 mt-3">
                      <button
                        onClick={loadManagerFunds}
                        disabled={regLoading || !registryAddress.trim()}
                        className="px-4 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-60"
                      >
                        Load manager funds
                      </button>
                    </div>
                    <div className="mt-4 space-y-2 max-h-36 overflow-auto">
                      {managerFunds.length ? (
                        managerFunds.map((vault, index) => (
                          <button
                            key={`${vault}-${index}`}
                            onClick={() => loadFundInfo(vault)}
                            className="w-full text-left rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3 hover:bg-gray-100 dark:hover:bg-gray-600"
                          >
                            <div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
                              Manager fund #{index + 1}
                            </div>
                            <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white break-all">
                              {vault}
                            </div>
                          </button>
                        ))
                      ) : (
                        <div className="rounded-md border border-dashed border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 p-4 text-sm text-gray-500 dark:text-gray-400 text-center">
                          No manager funds loaded.
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-3 mt-5">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Offset
                        </label>
                        <input
                          className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                          type="number"
                          value={paginationOffset}
                          onChange={(e) =>
                            setPaginationOffset(Number(e.target.value))
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Limit
                        </label>
                        <input
                          className="mt-1 block w-full border border-gray-300 dark:border-gray-600 rounded-md px-3 py-2 text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                          type="number"
                          value={paginationLimit}
                          onChange={(e) =>
                            setPaginationLimit(Number(e.target.value))
                          }
                        />
                      </div>
                    </div>
                    <div className="mt-3">
                      <button
                        onClick={loadPaginatedFunds}
                        disabled={regLoading || !registryAddress.trim()}
                        className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 disabled:opacity-60"
                      >
                        Load paginated funds
                      </button>
                    </div>
                    <div className="mt-4 space-y-2 max-h-36 overflow-auto">
                      {paginatedFunds.length ? (
                        paginatedFunds.map((vault, index) => (
                          <button
                            key={`${vault}-${index}`}
                            onClick={() => loadFundInfo(vault)}
                            className="w-full text-left rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3 hover:bg-gray-100 dark:hover:bg-gray-600"
                          >
                            <div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
                              Result #{index + 1}
                            </div>
                            <div className="mt-1 text-sm font-medium text-gray-900 dark:text-white break-all">
                              {vault}
                            </div>
                          </button>
                        ))
                      ) : (
                        <div className="rounded-md border border-dashed border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 p-4 text-sm text-gray-500 dark:text-gray-400 text-center">
                          No paginated results loaded.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Status / log */}
          <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-5 border border-gray-200 dark:border-gray-700">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Status
                </div>
                <div className="text-sm text-gray-900 dark:text-white rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 p-3">
                  {regStatus}
                </div>
              </div>
              <div>
                <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Activity log
                </div>
                <pre className="p-3 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded text-xs text-gray-900 dark:text-white max-h-48 overflow-auto whitespace-pre-wrap">
                  {activityLog || "—"}
                </pre>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
