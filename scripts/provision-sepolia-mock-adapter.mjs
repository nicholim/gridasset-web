import fs from "fs";
import path from "path";
import { ethers } from "ethers";

const ENV_PATH = path.resolve(process.cwd(), ".env.local");
const SEPOLIA_CHAINLINK_USDC_USD = "0xA2F78ab2355fe2f984D808B5CeE7FD0A93D5270E";

const TOKEN_CONFIGS = [
  {
    symbol: "WETH",
    envKey: "NEXT_PUBLIC_MOCK_WETH_ADDRESS",
    decimals: 18,
    targetLiquidity: 100_000n,
    chainlinkFeed: "0x694AA1769357215DE4FAC081bf1f309aDC325306",
  },
  {
    symbol: "WBTC",
    envKey: "NEXT_PUBLIC_MOCK_WBTC_ADDRESS",
    decimals: 8,
    targetLiquidity: 100_000n,
    chainlinkFeed: "0x1b44F3514812d835EB1BDB0acB33d3fA3351Ee43",
  },
  {
    symbol: "WDAI",
    envKey: "NEXT_PUBLIC_MOCK_WDAI_ADDRESS",
    decimals: 6,
    targetLiquidity: 100_000n,
    chainlinkFeed: "0x14866185B1962B63C3Ea9E03Bc1da838bab34C19",
  },
];

function readEnv(key) {
  const env = fs.readFileSync(ENV_PATH, "utf8");
  const match = env.match(new RegExp(`^${key}=(.*)$`, "m"));
  return match ? match[1].trim() : "";
}

function requireAddress(key) {
  const value = readEnv(key);
  if (!ethers.isAddress(value) || value === ethers.ZeroAddress) {
    throw new Error(`${key} is missing or invalid: ${value || "(empty)"}`);
  }
  return value;
}

function requireSecret(key) {
  const value = readEnv(key);
  if (!value) {
    throw new Error(`${key} is required`);
  }
  return value;
}

async function latestPositivePrice(provider, feedAddress) {
  const feed = new ethers.Contract(
    feedAddress,
    ["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"],
    provider,
  );
  const [, rawPrice] = await feed.latestRoundData();
  const price = BigInt(rawPrice);
  if (price <= 0n) {
    throw new Error(`Invalid Chainlink price from ${feedAddress}`);
  }
  return price;
}

async function ensureBalance(contract, holder, targetBalance, symbol) {
  const currentBalance = await contract.balanceOf(holder);
  if (currentBalance >= targetBalance) {
    console.log(`${symbol}: adapter already funded (${currentBalance})`);
    return;
  }
  const delta = targetBalance - currentBalance;
  const tx = await contract.mint(holder, delta);
  await tx.wait();
  console.log(`${symbol}: minted ${delta} to adapter`);
}

async function ensurePairRate(adapter, tokenIn, tokenOut, targetRate, label) {
  const currentRate = await adapter.pairRates(tokenIn, tokenOut);
  if (currentRate === targetRate) {
    console.log(`${label}: rate already set (${currentRate})`);
    return;
  }
  const tx = await adapter.setPairRate(tokenIn, tokenOut, targetRate);
  await tx.wait();
  console.log(`${label}: set rate to ${targetRate}`);
}

async function main() {
  const rpcUrl = readEnv("SEPOLIA_RPC_URL") || readEnv("NEXT_PUBLIC_LOCAL_RPC_URL");
  if (!rpcUrl) {
    throw new Error("SEPOLIA_RPC_URL or NEXT_PUBLIC_LOCAL_RPC_URL is required");
  }

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const wallet = new ethers.Wallet(requireSecret("TEST_ADMIN_PRIVATE_KEY"), provider);

  const adapterAddress = requireAddress("NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS");
  const priceFeedRegistryAddress = requireAddress("NEXT_PUBLIC_PRICE_FEED_REGISTRY_ADDRESS");
  const usdcAddress = requireAddress("NEXT_PUBLIC_MOCK_USDC_ADDRESS");

  const priceFeedRegistry = new ethers.Contract(
    priceFeedRegistryAddress,
    ["function setPriceFeed(address,address) external"],
    wallet,
  );
  const adapter = new ethers.Contract(
    adapterAddress,
    [
      "function setPairRate(address,address,uint256) external",
      "function pairRates(address,address) view returns (uint256)",
    ],
    wallet,
  );
  const mockErc20Abi = [
    "function mint(address,uint256) external",
    "function balanceOf(address) view returns (uint256)",
  ];
  const usdc = new ethers.Contract(usdcAddress, mockErc20Abi, wallet);

  console.log(`Wallet: ${wallet.address}`);
  console.log(`Adapter: ${adapterAddress}`);
  console.log(`PriceFeedRegistry: ${priceFeedRegistryAddress}`);

  let tx = await priceFeedRegistry.setPriceFeed(usdcAddress, SEPOLIA_CHAINLINK_USDC_USD);
  await tx.wait();
  console.log("USDC: registered Chainlink feed");

  await ensureBalance(usdc, adapterAddress, 500_000n * 10n ** 6n, "USDC");

  const usdcPrice = await latestPositivePrice(provider, SEPOLIA_CHAINLINK_USDC_USD);

  for (const tokenConfig of TOKEN_CONFIGS) {
    const tokenAddress = readEnv(tokenConfig.envKey);
    if (!ethers.isAddress(tokenAddress) || tokenAddress === ethers.ZeroAddress) {
      console.log(`${tokenConfig.symbol}: skipped, address not configured`);
      continue;
    }

    const token = new ethers.Contract(tokenAddress, mockErc20Abi, wallet);

    tx = await priceFeedRegistry.setPriceFeed(tokenAddress, tokenConfig.chainlinkFeed);
    await tx.wait();
    console.log(`${tokenConfig.symbol}: registered Chainlink feed`);

    const targetLiquidity = tokenConfig.targetLiquidity * 10n ** BigInt(tokenConfig.decimals);
    await ensureBalance(token, adapterAddress, targetLiquidity, tokenConfig.symbol);

    const tokenPrice = await latestPositivePrice(provider, tokenConfig.chainlinkFeed);
    const forwardRate =
      10n ** 18n * usdcPrice * 10n ** BigInt(tokenConfig.decimals) /
      (tokenPrice * 10n ** 6n);
    const reverseRate =
      10n ** 18n * tokenPrice * 10n ** 6n /
      (usdcPrice * 10n ** BigInt(tokenConfig.decimals));

    await ensurePairRate(
      adapter,
      usdcAddress,
      tokenAddress,
      forwardRate,
      `USDC->${tokenConfig.symbol}`,
    );
    await ensurePairRate(
      adapter,
      tokenAddress,
      usdcAddress,
      reverseRate,
      `${tokenConfig.symbol}->USDC`,
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});