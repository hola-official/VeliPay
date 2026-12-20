# Examples (Testnet only)

| Example | What it shows |
|---|---|
| [`node-agent/`](node-agent/index.mjs) | An agent loop in plain Node: preflight the policy, pay, and turn a contract refusal into a hint for the human. |
| [`claude_desktop_config.json`](claude_desktop_config.json) | Wiring the VeilPay MCP server into Claude Desktop. Replace the path with your checkout. |

Both read `OPERATOR_SECRET` from the repo-root `.env` that `scripts/deploy-testnet.mjs` writes.

```bash
npm install && npm run build
node examples/node-agent/index.mjs            # pays 1 XLM to contractor-1
node examples/node-agent/index.mjs G... 999   # shows a refusal with its hint
```
