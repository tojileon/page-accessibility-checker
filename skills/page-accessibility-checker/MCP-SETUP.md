# MCP Server Setup (Agent-Executable Guide)

Use this guide when a user asks you to register the **Page Accessibility Checker** MCP server in their AI client. The client starts and stops the stdio server automatically — the user never starts a background server manually.

## 1. Prerequisites

From the `page-accessibility-checker` repository root (Node.js 20+):

```sh
npm ci
npx playwright-core install chromium
```

Resolve the **absolute paths** to Node.js and `page-a11y.cjs` on this machine so GUI apps work even when `nvm` or `~/.local/bin` is not in their default `PATH`:

- `NODE_BIN`: output of `which node` (or `process.execPath`, e.g. `/Users/<user>/.nvm/versions/node/v22.x.x/bin/node`)
- `CLI_PATH`: `<absolute-repo-root>/skills/page-accessibility-checker/page-a11y.cjs`

Keep the checkout intact. The runner uses the extension scripts, including the shared task formatter in `extension/audit-tickets.js`. After updating the checkout, restart the MCP server through the client and check that `serverInfo.version` matches `extension/manifest.json`.

Alternatively, run `npm run setup:agent` from the repo root — it prints the exact resolved JSON entry for this machine.

## 2. Server Entry Template

```json
{
  "mcpServers": {
    "page-accessibility-checker": {
      "command": "<NODE_BIN>",
      "args": ["<CLI_PATH>", "mcp"]
    }
  }
}
```

If `CHROME_BIN` is needed on this machine, add `"env": { "CHROME_BIN": "<path-to-chrome-for-testing>" }` inside `"page-accessibility-checker"`.

## 3. Register in the User's MCP Client

Always **read the existing config file first and merge** `"page-accessibility-checker"` into `mcpServers` — never overwrite existing server entries. Ask the user before editing global files outside the current workspace if your tool environment requires confirmation.

| Client | Config location or CLI command | Format |
| --- | --- | --- |
| **Antigravity** | `~/.gemini/config/mcp_config.json` | JSON (`mcpServers`) |
| **Cursor** (global / project) | `~/.cursor/mcp.json` or `.cursor/mcp.json` | JSON (`mcpServers`) |
| **Claude Code** | `claude mcp add page-accessibility-checker -- "<NODE_BIN>" "<CLI_PATH>" mcp` (or `.mcp.json` / `~/.claude.json`) | CLI / JSON (`mcpServers`) |
| **Codex** | `codex mcp add page-accessibility-checker -- "<NODE_BIN>" "<CLI_PATH>" mcp` (or `~/.codex/config.toml`) | CLI / TOML |
| **Claude Desktop** | macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`<br>Windows: `%APPDATA%\Claude\claude_desktop_config.json` | JSON (`mcpServers`) |

## 4. Verify the Stdio Handshake

Confirm the server starts, answers `initialize` and `tools/list`, and exits cleanly when stdin closes:

```sh
printf '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"verify","version":"1.0"}}}\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n' | "<NODE_BIN>" "<CLI_PATH>" mcp
```

Expected: two JSON-RPC responses on stdout — the first naming `"page-accessibility-checker"`, the second listing `list_checks`, `scan_page`, `batch_scan`, `diff_reports`, `summarize_report`, and `explain_report` — followed by exit code `0`.

## 5. Available Tools

- `list_checks` — list all 23 automatic WCAG 2.2 check IDs and criteria.
- `scan_page` — audit a URL or bundled `practice` page (`viewport`, `standard`, `reuse`, `waitFor`, `headers`, `prepare`, `storageState`, `profileDir`, `status`, `format`, `reportPath`).
- `batch_scan` — audit multiple URLs/viewports/states in one Chrome session (`page-accessibility-checker/batch@1`; supports `storageState` and `profileDir`).
- `diff_reports` — compare two `results@1` JSON reports (by path or inline object) for verified fixes, regressions, `unverified` locations and checks outside the rerun (`page-accessibility-checker/diff@1`). Compare unfiltered reports of the same URL and state. Disappearing findings alone cannot verify a fix.
- `summarize_report` — filter and summarize a saved `results@1` JSON report without launching Chrome.
- `explain_report` — generate a plain-language developer guide (`markdown` or `explain@1` JSON) with grouped tasks, user impact, suggested fixes, tester observations, coverage limits and retest commands.

**Retesting a dialog**

Open the same dialog before each scan. The `state` argument labels a scan. To open a dialog that needs a click, use a trusted `prepare` hook if enabled (see section 6). Check that both unfiltered reports have the same URL, `pageState`, `surface.kind`, `surface.title` and `surface.selector`. A changed dialog title or selector can leave a fix `unverified` even when the issue has disappeared. Scan the page separately with the dialog closed to check the background.

For pages requiring interactive SSO/2FA login, ask the user to run `page-a11y login <URL> --save-auth .a11y-auth.json` (or `--profile-dir <DIR>`) once, then pass `storageState` or `profileDir` to `scan_page` / `batch_scan`.

## 6. Security Defaults

- `prepare` hooks (`require()` of local `.cjs` files) are **disabled by default** in MCP mode to guard against prompt injection from untrusted pages. Only pass `"args": ["<CLI_PATH>", "mcp", "--allow-prepare"]` if you trust every page the server scans.
- `reportPath` writes (`.json`, `.txt`, `.md`), JSON reads (`reportPath`, `beforePath`, `afterPath`, `storageState`), and `profileDir` subdirectories in MCP mode are restricted to the current workspace or OS temp directory, and personal browser profile directories are rejected.
- Link-local and cloud metadata URLs (`169.254.x.x`, `metadata.google.internal`, `metadata.goog`, `fd00:ec2::254`, `fe80::`) are blocked in MCP mode.
- Custom `headers` and `storageState` `localStorage` entries are scoped strictly to each target's origin so credentials are never leaked to third-party subresources or other batch origins.
