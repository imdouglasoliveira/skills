# Bot Protection in Front of the MCP Host

This reference covers what happens when the MCP host sits behind a CDN bot filter (Cloudflare Bot Fight Mode and similar), how to recognize the block, and how to let AI clients through without turning the protection off. Use `../templates/js/ip-allowlist-sync.mjs` for the allowlist.

---

## 1. Why AI clients get blocked

Every hosted AI client talks to your server from its own backend, not from the user's browser: discovery `GET`s, the client registration `POST /register`, the token exchange and every `tools/call`. To a bot filter these are automated requests from cloud networks, with library user agents (`aiohttp`, `httpx`), and no browser that can solve a challenge.

A bot filter scores each request by IP reputation, network and behavior. The outcome differs per client and per request:

- A client whose operator is a verified bot for the CDN, or whose network has good reputation, passes.
- A client calling from a shared cloud range (Azure, AWS, GCP) under a generic user agent can be challenged, even when the same operator publishes its ranges as a verified crawler: verification needs the published user agent and the published range together.
- Reads can pass while writes are challenged. A client can fetch every discovery document and still be blocked on `POST /register`.

A challenge returns 403 with an HTML page. The client cannot solve it, so the request never reaches your proxy or your functions.

---

## 2. Symptoms

| Where you look | What you see |
|---|---|
| Client UI | A generic refusal at the "add server" step, e.g. ChatGPT: "Some app settings were rejected. Check the server URL or tunnel ID, the icon and the authentication settings" |
| Client backend response (browser devtools, Network tab, the failing call of the client's own site) | The real reason, e.g. ChatGPT `POST /backend-api/aip/connectors/mcp` 400 with `Dynamic client registration failed: registration endpoint returned 403` |
| Your function or upstream logs | The discovery `GET`s from the client's backend arrive; the `POST /register` never does; no new client row |
| Your proxy logs (`wrangler tail` or equivalent) | Nothing for `/register` either: the block is in front of the proxy |
| Your own probes | The same `POST /register` from your machine, even with the client's user agent, reaches the function: the filter judges the source network, not the request shape |
| CDN security events, filtered by host and path | `POST /register` from the client's network with action "Managed Challenge" and service "Bot Fight Mode" (or the plan's equivalent) |

Do not change the server before reading the client's backend response and the CDN events: discovery documents, trailing slashes and account plans produce the same UI message.

---

## 3. Options, from narrowest to widest

| Option | Scope | Cost | Notes |
|---|---|---|---|
| Allowlist the client's published egress ranges as IP access rules (section 4) | Only those IPs, whole zone | Free | Keeps the bot filter for everyone else |
| Super Bot Fight Mode (or plan equivalent) with a skip rule for the MCP hostname | Only the MCP host | Paid plan | Skip rules work there because it runs on the rules engine |
| Separate zone (own domain) for the MCP host, without the bot filter | Only the MCP host | Domain registration | Changes the MCP URL: every client reconnects |
| Turn the bot filter off | Every host in the zone | Free | Removes the protection from the app too; avoid when the zone also serves the product |

Facts that decide the choice on Cloudflare:

- The free Bot Fight Mode runs outside the rules engine: Skip, Bypass and Allow actions of custom rules and page rules do not affect it. An IP access rule that matches the request first does.
- IP access rules apply to the whole zone (or the whole account); they cannot be limited to one hostname or path.
- An IP access rule with action Allow also bypasses custom rules, rate limiting rules and managed rules for that IP, and allowed requests do not appear in security events.
- IP access rules accept a single IP, a `/24` or a `/16` for IPv4. Narrower published prefixes (`/28`, `/29`...) must be expanded to single IPs; wider ones split into `/24` or `/16`.
- The new security dashboard hides "IP access rules" until the zone has at least one; create them through the API (`POST /zones/{zone_id}/firewall/access_rules/rules`, `mode: "whitelist"`).

---

## 4. Allowlist the client's egress ranges

1. Take the ranges from the client operator's published file, never from the IPs you saw in the logs: the client calls from other regions too. OpenAI publishes ChatGPT connector egress at `https://openai.com/chatgpt-connectors.json` (`prefixes[].ipv4Prefix`, `creationTime`).
2. Create an API token limited to the zone with the single permission Zone > Firewall Services > Edit. Store it in the project's environment file; it is not a runtime secret, no deploy needs it.
3. Run the sync script in dry-run first. Tag every rule with a fixed note prefix, so the script only creates and removes its own rules and never touches others.
4. Start with the range seen in the CDN events, retry the client, then sync the full list.
5. Re-run the sync on a schedule (weekly is enough for most operators): ranges change, and removed ranges must leave the allowlist.

Effects to record with the owner before applying:

- Those IPs skip every zone rule, including your rate limiting rule. Anyone can make the operator's backend call your domain (a custom connector or action of their own), so these requests rely on the server's own limits: authentication, per-connection rate limit, registration cap.
- The full list can mean thousands of rules; check the account's rule limit.

---

## 5. Proof

Level 3 of `clients.md` (section 1) from the client that was blocked: the registration row appears, the user authorizes, the token exchange succeeds and a tool call writes its usage-log row. The CDN events for `/register` from that network stop showing challenges.
