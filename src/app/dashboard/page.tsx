import { promises as fs } from "fs";
import path from "path";
import DashboardClient from "./DashboardClient";

async function readArtifact(
  name: string,
): Promise<{ abi: unknown; bytecode: unknown } | null> {
  const candidates = [
    path.join(
      process.cwd(),
      "..",
      "gridasset-blockchain",
      "out",
      `${name}.sol`,
      `${name}.json`,
    ),
    path.join(process.cwd(), "artifacts", `${name}.sol`, `${name}.json`),
    path.join(
      process.cwd(),
      "src",
      "app",
      "out",
      `${name}.sol`,
      `${name}.json`,
    ),
  ];

  for (const filePath of candidates) {
    try {
      const raw = await fs.readFile(filePath, "utf-8");
      return JSON.parse(raw);
    } catch {
      // try next candidate
    }
  }

  console.warn(
    `[dashboard/page] Artifact not found for ${name} — deploy button will fetch at runtime`,
  );
  return null;
}

export default async function DashboardPage() {
  const [
    artERC20,
    artRegistry,
    artFactory,
    artPriceFeed,
    artAdapter,
    artVault,
    artComptroller,
    artVerifier,
    artPTM,
  ] = await Promise.all([
    readArtifact("MockERC20"),
    readArtifact("FundRegistry"),
    readArtifact("FundDeployerFactory"),
    readArtifact("PriceFeedRegistry"),
    readArtifact("MockExchangeAdapter"),
    readArtifact("Vault"),
    readArtifact("Comptroller"),
    readArtifact("Groth16Verifier"),
    readArtifact("PrivateTradeManager"),
  ]);

  const initialArtifacts: Record<string, { abi: unknown; bytecode: unknown }> =
    {};
  if (artERC20) initialArtifacts.MockERC20 = artERC20;
  if (artRegistry) initialArtifacts.FundRegistry = artRegistry;
  if (artFactory) initialArtifacts.FundDeployerFactory = artFactory;
  if (artPriceFeed) initialArtifacts.PriceFeedRegistry = artPriceFeed;
  if (artAdapter) initialArtifacts.MockExchangeAdapter = artAdapter;
  if (artVault) initialArtifacts.Vault = artVault;
  if (artComptroller) initialArtifacts.Comptroller = artComptroller;
  if (artVerifier) initialArtifacts.Groth16Verifier = artVerifier;
  if (artPTM) initialArtifacts.PrivateTradeManager = artPTM;

  return <DashboardClient initialArtifacts={initialArtifacts} />;
}
