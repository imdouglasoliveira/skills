# AI Client Configuration and Compatibility Guide

This reference provides client configurations and verification procedures for integrating remote MCP servers across different developer and AI interfaces.

---

## 1. The Three Levels of Proof

When verifying an MCP server connection with an AI client, always follow the 3 levels standard:
1. **Level 1 (Config accepted)**: The client parses the configuration JSON without syntax or schema errors.
2. **Level 2 (Connected)**: The client successfully performs the discovery handshake (`server/discover` or `initialize`) and lists tools.
3. **Level 3 (Tool called)**: The client successfully invokes at least one tool, returning the expected output, and a matching row appears in `mcp_request_log`.

Only Level 3 counts as an authentic verification of end-to-end functionality.

---

## 2. Secrets and Environment Variables

Never store plaintext credentials, API tokens, or PATs in versioned configuration files (such as `.mcp.json` or committed agent manifests). Always reference secrets through an environment variable.

---

## 3. Client Configuration Snippets

### Claude Code
Configured in `.mcp.json`:
```json
{
  "mcpServers": {
    "my-server": {
      "type": "http",
      "url": "https://mcp.example.com/mcp",
      "headers": {
        "Authorization": "Bearer ${MCP_TOKEN}"
      }
    }
  }
}
```

### claude.ai (Web)
Add a remote MCP server integration in Account Settings -> Integrations -> MCP.
Supports OAuth 2.1 authorization code flow or direct Worker endpoints with `workers-oauth-provider`.

### ChatGPT
Settings > Apps and connectors (the Plugins screen; the Codex desktop app uses the same form). Create a custom MCP server with the server URL and authentication **OAuth**. The form discovers the endpoints from the server's metadata and offers CIMD or DCR for client registration.

- Account: a connector with write tools needs a Business or Enterprise/Edu workspace; on Business only an admin or owner creates it, and developer mode must be turned on by the workspace admin. Check this before debugging the server.
- Every call comes from ChatGPT's backend, not from the browser: the discovery reads, `POST /register` (DCR), the token exchange and each tool call. OpenAI publishes those egress ranges at `https://openai.com/chatgpt-connectors.json`.
- The form reads `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server` and `/.well-known/openid-configuration`, then registers the client. "Some app settings were rejected. Check the server URL or tunnel ID, the icon and the authentication settings" covers every failure of this step. Read the real reason before changing the server: in the browser devtools, Network tab, the failing `POST /backend-api/aip/connectors/mcp` (400) carries it in the response body.
- `Dynamic client registration failed: registration endpoint returned 403` with no `/register` row in your logs means something in front of the server refused the call, usually a CDN bot filter (Cloudflare Bot Fight Mode challenges ChatGPT's backend while Claude's passes). Diagnosis and the allowlist that keeps the filter on: `edge-bot-protection.md`.
- Serve `openid-configuration` only from a real OpenID provider (`auth-modes.md`, section 12).
- Type the URL exactly as the protected-resource metadata announces `resource` (same trailing slash or none).
- ChatGPT asks for confirmation before every write and freezes the tool list at connect time: after a catalog change, use the connector's refresh option.
- Proof: level 3 with a real tool call and its usage-log row, as for any client.

### Codex
Configured in `.codex/config.json`:
```json
{
  "mcp_servers": {
    "my_server": {
      "url": "https://mcp.example.com/mcp",
      "bearer_token_env_var": "MCP_TOKEN"
    }
  }
}
```

### opencode
Configured in `.opencode/mcp.json` (specify `oauth: false` when using static tokens):
```json
{
  "servers": {
    "my-server": {
      "endpoint": "https://mcp.example.com/mcp",
      "oauth": false,
      "token": "${MCP_TOKEN}"
    }
  }
}
```

### Gemini CLI
Configured in `settings.json`:
```json
{
  "mcp": {
    "my-server": {
      "httpUrl": "https://mcp.example.com/mcp",
      "tokenEnv": "MCP_TOKEN"
    }
  }
}
```

### Antigravity
Configured in `.antigravity/mcp.json`:
```json
{
  "servers": {
    "remote-mcp": {
      "serverUrl": "https://mcp.example.com/mcp",
      "headers": {
        "Authorization": "Bearer ${MCP_TOKEN}"
      }
    }
  }
}
```

---

## 4. Rollout and Tool-List Refresh

- Some chat clients freeze the tool list at connect time. After each deploy that changes the catalog, refresh the connector's tools in each client; bump `serverInfo.version` so the change is visible.
- After publishing a server that adds `confirmation_id` and the pending result, refresh the tool list in each client; until then, matching by argument hash keeps old clients working. "Always allow" settings do not bypass the confirmation gate.
- Some CLI clients register at the host root, so they cannot connect through a raw function URL that has a path prefix: put the custom-domain proxy (`runtime-proxy.md`) in front.
- Record per client how it refreshes tools and whether it needs the proxy.
