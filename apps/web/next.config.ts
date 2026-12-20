import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// Testnet secrets live in the repo-root .env and are read only by server routes.
const rootEnv = path.resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const config: NextConfig = {
  serverExternalPackages: ["@stellar/stellar-sdk"],
  // Old deep links (/?tab=auditor&demo=1) now live in the console.
  async redirects() {
    return [{ source: "/", has: [{ type: "query", key: "tab" }], destination: "/console", permanent: false }];
  },
};
export default config;
