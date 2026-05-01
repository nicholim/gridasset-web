import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";

const ALLOWED = new Set([
  "MockERC20",
  "MockChainlinkAggregator",
  "FundRegistry",
  "FundSubFactory",
  "FundDeployerFactory",
  "PriceFeedRegistry",
  "MockExchangeAdapter",
  "Vault",
  "Comptroller",
  "Groth16Verifier",
  "PrivateTradeManager",
]);

/**
 * GET /api/artifact/[name]
 *
 * Runtime fallback for contract artifacts when initialArtifacts weren't
 * pre-loaded at SSR time (e.g. EC2 deployment where blockchain repo isn't a sibling).
 *
 * Only serves a fixed allowlist — never exposes arbitrary filesystem paths.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;

  if (!ALLOWED.has(name)) {
    return NextResponse.json(
      { error: `Artifact "${name}" not in allowlist` },
      { status: 404 },
    );
  }

  // Groth16Verifier lives in PrivateTradeVerifier.sol, not its own file
  const solFileName =
    name === "Groth16Verifier" ? "PrivateTradeVerifier" : name;
  // MockExchangeAdapter lives in mocks/
  const extraCandidate =
    name === "MockExchangeAdapter"
      ? path.join(
          process.cwd(),
          "..",
          "gridasset-blockchain",
          "out",
          `${name}.sol`,
          `${name}.json`,
        )
      : null;

  const candidates = [
    path.join(
      process.cwd(),
      "..",
      "gridasset-blockchain",
      "out",
      `${solFileName}.sol`,
      `${name}.json`,
    ),
    path.join(process.cwd(), "artifacts", `${solFileName}.sol`, `${name}.json`),
    path.join(
      process.cwd(),
      "src",
      "app",
      "out",
      `${solFileName}.sol`,
      `${name}.json`,
    ),
    ...(extraCandidate ? [extraCandidate] : []),
  ];

  for (const filePath of candidates) {
    try {
      const raw = await fs.readFile(filePath, "utf-8");
      const artifact = JSON.parse(raw);
      // Foundry out/ artifacts store bytecode as { object: "0x...", sourceMap, linkReferences }
      // ethers.js ContractFactory needs a plain hex string.
      const bytecode: string =
        typeof artifact.bytecode === "string"
          ? artifact.bytecode
          : (artifact.bytecode?.object ??
            artifact.deployedBytecode?.object ??
            "0x");
      return NextResponse.json({ abi: artifact.abi, bytecode });
    } catch {
      // try next candidate
    }
  }

  return NextResponse.json(
    {
      error: `Artifact "${name}" not found. Run \`forge build\` in the blockchain repo first.`,
    },
    { status: 404 },
  );
}
