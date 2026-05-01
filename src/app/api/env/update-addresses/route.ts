import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";

/**
 * POST /api/env/update-addresses
 * Updates contract addresses in .env.local so the values survive server restarts.
 *
 * Required body fields:
 *   NEXT_PUBLIC_REGISTRY_ADDRESS, NEXT_PUBLIC_FACTORY_ADDRESS
 *
 * Optional body fields:
 *   NEXT_PUBLIC_MOCK_<SYMBOL>_ADDRESS for any supported mock ERC-20
 *   plus the ZK/trading address fields handled below
 */
export async function POST(request: NextRequest) {
  // Only allow in development
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Not available in production" },
      { status: 403 },
    );
  }

  try {
    const body = await request.json();
    const registryAddress = body.NEXT_PUBLIC_REGISTRY_ADDRESS;
    const factoryAddress = body.NEXT_PUBLIC_FACTORY_ADDRESS;
    const mockTokenEntries = Object.entries(body).filter(
      ([key, value]) =>
        /^NEXT_PUBLIC_MOCK_[A-Z0-9_]+_ADDRESS$/.test(key) &&
        typeof value === "string" &&
        value.length > 0,
    ) as Array<[string, string]>;
    // ZK contract addresses (optional)
    const priceFeedRegistryAddress: string | undefined = body.NEXT_PUBLIC_PRICE_FEED_REGISTRY_ADDRESS;
    const privateTradeExchangeAdapterAddress: string | undefined = body.NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS;
    const vaultAddress: string | undefined = body.NEXT_PUBLIC_VAULT_ADDRESS;
    const privateTradeComptrollerAddress: string | undefined = body.NEXT_PUBLIC_PRIVATE_TRADE_COMPTROLLER_ADDRESS;
    const ptmAddress: string | undefined = body.NEXT_PUBLIC_PRIVATE_TRADE_MANAGER_ADDRESS;
    const verifierAddress: string | undefined = body.NEXT_PUBLIC_PRIVATE_TRADE_VERIFIER_ADDRESS;

    if (!registryAddress || !factoryAddress) {
      return NextResponse.json(
        { error: "Both NEXT_PUBLIC_REGISTRY_ADDRESS and NEXT_PUBLIC_FACTORY_ADDRESS are required" },
        { status: 400 },
      );
    }

    // Validate Ethereum address format
    const ethAddressRegex = /^0x[0-9a-fA-F]{40}$/;
    const addressesToValidate: [string, string][] = [
      ["NEXT_PUBLIC_REGISTRY_ADDRESS", registryAddress],
      ["NEXT_PUBLIC_FACTORY_ADDRESS", factoryAddress],
    ];
    addressesToValidate.push(...mockTokenEntries);
    if (priceFeedRegistryAddress) addressesToValidate.push(["NEXT_PUBLIC_PRICE_FEED_REGISTRY_ADDRESS", priceFeedRegistryAddress]);
    if (privateTradeExchangeAdapterAddress) addressesToValidate.push(["NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS", privateTradeExchangeAdapterAddress]);
    if (vaultAddress) addressesToValidate.push(["NEXT_PUBLIC_VAULT_ADDRESS", vaultAddress]);
    if (privateTradeComptrollerAddress) addressesToValidate.push(["NEXT_PUBLIC_PRIVATE_TRADE_COMPTROLLER_ADDRESS", privateTradeComptrollerAddress]);
    if (ptmAddress) addressesToValidate.push(["NEXT_PUBLIC_PRIVATE_TRADE_MANAGER_ADDRESS", ptmAddress]);
    if (verifierAddress) addressesToValidate.push(["NEXT_PUBLIC_PRIVATE_TRADE_VERIFIER_ADDRESS", verifierAddress]);

    for (const [name, addr] of addressesToValidate) {
      if (!ethAddressRegex.test(addr)) {
        return NextResponse.json(
          { error: `Invalid Ethereum address format for ${name}: ${addr}` },
          { status: 400 },
        );
      }
    }

    const envPath = path.resolve(process.cwd(), ".env.local");

    if (!fs.existsSync(envPath)) {
      return NextResponse.json(
        { error: ".env.local not found" },
        { status: 404 },
      );
    }

    let content = fs.readFileSync(envPath, "utf-8");

    /** Replace an existing env var line or append it at the end if missing. */
    function upsertEnvVar(key: string, value: string) {
      const pattern = new RegExp(`^${key}=.*$`, "m");
      if (pattern.test(content)) {
        content = content.replace(pattern, `${key}=${value}`);
      } else {
        content = content.trimEnd() + `\n${key}=${value}\n`;
      }
    }

    upsertEnvVar("NEXT_PUBLIC_REGISTRY_ADDRESS", registryAddress);
    upsertEnvVar("NEXT_PUBLIC_FACTORY_ADDRESS", factoryAddress);
    for (const [key, value] of mockTokenEntries) {
      upsertEnvVar(key, value);
    }
    if (priceFeedRegistryAddress) upsertEnvVar("NEXT_PUBLIC_PRICE_FEED_REGISTRY_ADDRESS", priceFeedRegistryAddress);
    if (privateTradeExchangeAdapterAddress) upsertEnvVar("NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS", privateTradeExchangeAdapterAddress);
    if (vaultAddress) upsertEnvVar("NEXT_PUBLIC_VAULT_ADDRESS", vaultAddress);
    if (privateTradeComptrollerAddress) upsertEnvVar("NEXT_PUBLIC_PRIVATE_TRADE_COMPTROLLER_ADDRESS", privateTradeComptrollerAddress);
    if (ptmAddress) upsertEnvVar("NEXT_PUBLIC_PRIVATE_TRADE_MANAGER_ADDRESS", ptmAddress);
    if (verifierAddress) upsertEnvVar("NEXT_PUBLIC_PRIVATE_TRADE_VERIFIER_ADDRESS", verifierAddress);

    fs.writeFileSync(envPath, content, "utf-8");

    const result: Record<string, string> = {
      NEXT_PUBLIC_REGISTRY_ADDRESS: registryAddress,
      NEXT_PUBLIC_FACTORY_ADDRESS: factoryAddress,
    };
    for (const [key, value] of mockTokenEntries) {
      result[key] = value;
    }
    if (priceFeedRegistryAddress) result.NEXT_PUBLIC_PRICE_FEED_REGISTRY_ADDRESS = priceFeedRegistryAddress;
    if (privateTradeExchangeAdapterAddress) result.NEXT_PUBLIC_PRIVATE_TRADE_EXCHANGE_ADAPTER_ADDRESS = privateTradeExchangeAdapterAddress;
    if (vaultAddress) result.NEXT_PUBLIC_VAULT_ADDRESS = vaultAddress;
    if (privateTradeComptrollerAddress) result.NEXT_PUBLIC_PRIVATE_TRADE_COMPTROLLER_ADDRESS = privateTradeComptrollerAddress;
    if (ptmAddress) result.NEXT_PUBLIC_PRIVATE_TRADE_MANAGER_ADDRESS = ptmAddress;
    if (verifierAddress) result.NEXT_PUBLIC_PRIVATE_TRADE_VERIFIER_ADDRESS = verifierAddress;

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json(
      { error: `Failed to update .env.local: ${error instanceof Error ? error.message : String(error)}` },
      { status: 500 },
    );
  }
}
