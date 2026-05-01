import { NextResponse } from "next/server";
import path from "path";
import { promises as fs } from "fs";
import { createHash } from "crypto";

/**
 * GET /api/zk/poseidon-initcode
 *
 * Returns the deterministic EVM initcode for a Poseidon(5) contract generated
 * by circomlibjs' poseidonContract.createCode(5).
 *
 * Strategy (in priority order):
 *   1. Read a pre-generated file at zk/build/poseidon5.bytecode.txt in the
 *      blockchain repo (fastest, no runtime dependency on circomlibjs).
 *   2. Dynamically import circomlibjs and generate the bytecode at request time
 *      (requires the package to be installed in gridasset-blockchain/zk).
 *
 * The SHA-256 of the returned bytecode is included in the response so the
 * admin dashboard can confirm it matches the value expected by DeployZK.s.sol.
 *
 * Security: this route reveals only deterministic Poseidon bytecode (no keys,
 * no secrets). It is intentionally available in development; restrict in prod.
 */

const POSEIDON5_BYTECODE_HASH =
  "85c6a34187cc46f01bad1453c479b328ba6f1dd83b66fc9cc596a191606dc29f";

export async function GET() {
  // ── 1. Try pre-generated file ──────────────────────────────────────────
  const candidates = [
    path.join(
      process.cwd(),
      "..",
      "gridasset-blockchain",
      "zk",
      "build",
      "poseidon5.bytecode.txt",
    ),
    path.join(process.cwd(), "zk", "build", "poseidon5.bytecode.txt"),
  ];

  for (const filePath of candidates) {
    try {
      const raw = (await fs.readFile(filePath, "utf-8")).trim();
      const hex = raw.startsWith("0x") ? raw : "0x" + raw;
      const digest = createHash("sha256").update(raw).digest("hex");
      return NextResponse.json({
        initcode: hex,
        sha256: digest,
        expectedHash: POSEIDON5_BYTECODE_HASH,
        hashMatch: digest === POSEIDON5_BYTECODE_HASH,
        source: "file",
      });
    } catch {
      // try next candidate
    }
  }

  // ── 2. Generate dynamically via circomlibjs ────────────────────────────
  try {
    const zkNodeModules = path.join(
      process.cwd(),
      "..",
      "gridasset-blockchain",
      "zk",
      "node_modules",
    );
    // Append to NODE_PATH so require() can find circomlibjs there
    const origPaths = (process.env.NODE_PATH ?? "")
      .split(path.delimiter)
      .filter(Boolean);
    if (!origPaths.includes(zkNodeModules)) {
      origPaths.push(zkNodeModules);
      process.env.NODE_PATH = origPaths.join(path.delimiter);
      // require.resolve needs cache flush on NODE_PATH change — use dynamic import
    }

    // Dynamic import: works with both CJS and ESM builds of circomlibjs
    const mod = await import(
      /* webpackIgnore: true */ path.join(
        zkNodeModules,
        "circomlibjs",
        "src",
        "poseidon_gencontract.js",
      )
    );
    const poseidonContract = mod.default ?? mod.poseidonContract ?? mod;

    const bytecode: string = poseidonContract.createCode(5);
    const hex = bytecode.startsWith("0x") ? bytecode : "0x" + bytecode;
    const raw = hex.slice(2); // strip 0x for sha256 (matches shell `shasum -a 256`)
    const digest = createHash("sha256").update(raw).digest("hex");

    return NextResponse.json({
      initcode: hex,
      sha256: digest,
      expectedHash: POSEIDON5_BYTECODE_HASH,
      hashMatch: digest === POSEIDON5_BYTECODE_HASH,
      source: "circomlibjs",
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          "Poseidon(5) initcode unavailable. " +
          "Run `cd gridasset-blockchain/zk && node scripts/generatePoseidonBytecode.mjs` first, " +
          "or ensure circomlibjs is installed in that directory.",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 500 },
    );
  }
}
