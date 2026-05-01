import path from "path";
import fs from "fs";

export async function readArtifact(
  name: string,
): Promise<{ abi: any; bytecode: any }> {
  // Try a few candidate locations where artifacts may live.
  const candidates = [
    path.join(
      process.cwd(),
      "..",
      "gridasset-blockchain",
      "out",
      `${name}.sol`,
      `${name}.json`,
    ),
    path.join(
      process.cwd(),
      "..",
      "gridasset-blockchain",
      "artifacts",
      `${name}.json`,
    ),
    path.join(__dirname, "..", "app", "out", `${name}.sol`, `${name}.json`),
    path.join(
      process.cwd(),
      "src",
      "app",
      "out",
      `${name}.sol`,
      `${name}.json`,
    ),
    path.join(process.cwd(), "out", `${name}.sol`, `${name}.json`),
    path.join(process.cwd(), "artifacts", `${name}.json`),
    path.join(process.cwd(), `${name}.json`),
  ];

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const raw = fs.readFileSync(p, "utf8");
      const parsed = JSON.parse(raw);
      return {
        abi: parsed.abi,
        bytecode: parsed.bytecode?.object ?? parsed.bytecode,
      };
    }
  }

  throw new Error(
    `Artifact not found for ${name} (checked ${candidates.length} locations)`,
  );
}
