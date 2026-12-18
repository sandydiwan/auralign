import { Generator, getConfig } from "@tanstack/router-generator";
import { readFile } from "node:fs/promises";

// Always regenerate the production route manifest from source while excluding the dev auth harness.
// The development Vite session regenerates the normal tree and includes it.
const root = process.cwd();
const config = getConfig({ routeFileIgnorePattern: "dev\\.auth-test\\.tsx" }, root);
await new Generator({ config, root }).run();
const routeTree = await readFile(config.generatedRouteTree, "utf8");
if (routeTree.includes("dev.auth-test")) {
  throw new Error("Production route manifest unexpectedly includes the development auth harness.");
}
console.log("Generated production route manifest without the development auth harness.");
