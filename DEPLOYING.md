# Deploying the console to Vercel

The web app is `apps/web` inside an npm workspace monorepo, and it depends on
`@veilpay/sdk`, which is built from source in the same repo. That shapes most of
the settings below.

---

## Read this before you deploy publicly

**The demo wallet signs with real keys held by the server.** `/api/demo` exists
so a judge can try the console without a wallet: it signs with `ADMIN_SECRET`
and `OPERATOR_SECRET` from the environment. Anyone who can reach the deployed
URL can therefore spend the demo treasury, change the spend policy, and revoke
the operator — that is the point of the demo, and it is why everything is
Testnet-only and labelled as such in the UI.

What follows from that:

- **Never put a mainnet key in these variables.** There is no check that stops
  you; the contract would do exactly what it is told.
- `/api/demo/view-key` hands the auditor's private view key to the browser.
  That is a deliberate demo shortcut so the auditor flow works in one click. In
  a real deployment the auditor holds that key and it never reaches a server.
- If you want a public deployment with no spendable demo, leave `ADMIN_SECRET`,
  `OPERATOR_SECRET`, `SPONSOR_SECRET` and `AUDITOR_VIEW_KEY` unset. The console
  still reads the chain and still works with Freighter; the demo-wallet button
  disables itself and the routes answer `503 DemoDisabled`.

---

## Project settings

| Setting | Value |
|---|---|
| Framework preset | Next.js |
| Root directory | `apps/web` |
| Include files outside the root directory | **on** (it needs `packages/sdk`) |
| Install command | `npm install --workspaces --include-workspace-root` |
| Build command | `npm run build -w @veilpay/sdk && next build` |
| Node version | 22.x |

The build command matters: `@veilpay/sdk` is consumed from its `dist/`, so it
has to be compiled before `next build` runs. Vercel will not do that for you
just because it is a workspace dependency.

## Environment variables

Set these for Production and Preview.

| Variable | Needed for | Notes |
|---|---|---|
| `VEILPAY_CONTRACT_ID` | everything | Falls back to the id compiled into the SDK. |
| `NEXT_PUBLIC_SITE_URL` | social cards, sitemap | Optional; otherwise the Vercel production URL is used. |
| `ADMIN_SECRET` | demo wallet | **Testnet only.** Omit to disable the demo. |
| `OPERATOR_SECRET` | demo wallet | **Testnet only.** |
| `VEILPAY_DEMO_ADMIN` | admin actions | Leave **unset**. Setting it to `1` lets any visitor withdraw the treasury, rotate the auditor key and revoke the agent, because the server signs those with `ADMIN_SECRET`. |
| `SPONSOR_SECRET` | gasless claims | **Testnet only.** Pays fees, holds no treasury. |
| `AUDITOR_VIEW_KEY` | one-click auditor demo | **Testnet only.** Served to the browser by design. |
| `OPERATOR_ADDRESS` | running without the demo | The operator to show limits for when `OPERATOR_SECRET` is unset. Without either, the console shows no operator. |
| `CONTRACTOR_1`, `CONTRACTOR_2` | demo recipients | Public addresses; safe. |

`next.config.ts` loads the repo-root `.env` for local development only — it is
guarded by `existsSync`, so on Vercel it is a no-op and the dashboard values are
used.

## Turn on Skew Protection

Project → Settings → Advanced → **Skew Protection**.

The claim page loads the Stellar SDK lazily, so a tab opened before a deploy can
ask for a chunk the new build does not have, and the claim button appears to do
nothing. Skew Protection keeps that tab on the deployment it started with.

The app also recovers on its own (`components/chunk-recovery.tsx`): a stale
chunk error triggers exactly one reload. Keep both — the first prevents the
error, the second handles the tab that was already open when you deployed.

If you deploy prebuilt (`vercel build && vercel deploy --prebuilt`), the
platform cannot infer the id. Set `VEILPAY_DEPLOYMENT_ID` to something unique
per deploy (a short git sha works; 32 characters max, and it may not start with
`dpl_`), which `next.config.ts` passes to Next as `deploymentId`.

## What is static and what is not

Every page is prerendered except the API routes. That has one consequence worth
knowing: `VEILPAY_CONTRACT_ID` is read at **build** time by the landing page and
the deployment docs page, so changing it in the dashboard needs a redeploy to
show up there. The console reads it at request time through `/api/state` and
updates without one.

The Soroban-backed routes declare `maxDuration = 60`. A read is around a dozen
contract simulations and can take six seconds on a slow link; a submit has to
wait for a ledger to close. The default timeout would cut those off, and a
caller cannot tell a cut-off submit from one that never landed.

## Checks before you ship

```bash
npm run build          # SDK, MCP server and web
npm test -w @veilpay/sdk
cd contracts && cargo test
```

`/robots.txt` keeps crawlers out of `/console`, `/claim` and `/api`; `/sitemap.xml`
lists the landing page and the docs.
