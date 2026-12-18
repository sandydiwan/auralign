import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const forbidden = [
  "/dev/auth-test",
  "dev.auth-test",
  "Authentication test harness",
  "Development authentication harness is unavailable.",
  "anonymousSession",
  "createSyntheticPalm",
  "attachSyntheticPalm",
  "expireSession",
];
const roots = [".output/server", ".output/public"];
let checked = 0;
async function scan(directory) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isDirectory()) await scan(path);
    else if (/\.(?:mjs|js|html|json)$/.test(item.name)) {
      const content = await readFile(path, "utf8");
      checked++;
      for (const marker of forbidden) {
        if (content.includes(marker))
          throw new Error(`Production output contains development auth harness marker: ${marker}`);
      }
    }
  }
}
for (const root of roots) await scan(root);
console.log(
  `Verified ${checked} production assets; no auth harness route or server-action markers found.`,
);
