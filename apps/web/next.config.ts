import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// Testnet secrets live in the repo-root .env and are read only by server routes.
const rootEnv = path.resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const config: NextConfig = {
  // The Stellar SDK is CommonJS with native-ish bits: let Node require it at
  // runtime rather than bundling it into the server build.
  serverExternalPackages: ["@stellar/stellar-sdk"],
  // Where the build goes. Normally .next, but on Windows a protected-folder
  // policy can leave the directory undeletable even to its owner -- takeown
  // and icacls both refused it here -- which fails every later build on an
  // unlink it cannot perform. Pointing the build elsewhere costs nothing and
  // beats fighting the ACL; `next start` reads the same variable.
  distDir: process.env.VEILPAY_DIST_DIR || ".next",
  // The dev-mode indicator renders a floating badge over the bottom-left of
  // every page, which lands in the demo recording and makes a deployed product
  // look like somebody's dev server. Nothing depends on it being visible.
  devIndicators: false,
  // Pin assets to the build that produced them, so a tab left open across a
  // deploy keeps getting chunks that exist. On Vercel this is the Skew
  // Protection toggle in project settings; set it explicitly only for
  // prebuilt deploys (vercel build && vercel deploy --prebuilt), where the
  // platform cannot infer it. <= 32 chars, no "dpl_" prefix.
  deploymentId: process.env.VEILPAY_DEPLOYMENT_ID,
  // Old deep links (/?tab=auditor&demo=1) now live in the console.
  async redirects() {
    return [{ source: "/", has: [{ type: "query", key: "tab" }], destination: "/console", permanent: false }];
  },
};
export default config;
