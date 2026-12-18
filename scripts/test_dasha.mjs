import { readFile } from "node:fs/promises";

const endpoint = "https://json.freeastrologyapi.com/vimsottari/dasa-information";

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const files = args.filter((arg) => arg !== "--dry-run");
  if (files.length !== 1 || files[0].startsWith("--")) {
    throw new Error(
      "Usage: node --env-file=.env.local scripts/test_dasha.mjs <request.json> [--dry-run]",
    );
  }

  const request = JSON.parse(await readFile(files[0], "utf8"));
  if (
    request?.method !== "POST" ||
    request.endpoint !== endpoint ||
    !request.body ||
    typeof request.body !== "object" ||
    Array.isArray(request.body)
  ) {
    throw new Error(
      "Expected a reconstructed POST request with a JSON body for the running-Dasha endpoint.",
    );
  }

  const body = JSON.stringify(request.body);
  console.log(`POST ${endpoint}\nRequest body:`);
  console.log(JSON.stringify(request.body, null, 2));
  if (dryRun) return;

  const key = process.env.ASTROLOGY_API_KEY?.trim();
  if (!key) throw new Error("Set ASTROLOGY_API_KEY in .env.local or in the shell environment.");

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const raw = await response.text();
  console.log(`\nHTTP ${response.status}\nRaw response:`);
  console.log(raw);

  let parsed;
  try {
    parsed = JSON.parse(raw);
    if (typeof parsed?.output === "string") {
      console.log("\nDecoded output:");
      console.log(JSON.stringify(JSON.parse(parsed.output), null, 2));
    }
  } catch {
    throw new Error("The provider response or its output field was not valid JSON.");
  }
  if (!response.ok || parsed?.statusCode !== 200 || typeof parsed.output !== "string") {
    throw new Error("The provider did not return a successful Dasha response.");
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
