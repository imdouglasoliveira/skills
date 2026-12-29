// Syncs a published egress list into Cloudflare IP access rules (Allow) so the bot filter lets an AI client through.
// See references/edge-bot-protection.md. Dry run unless --apply.
//
// env: CF_FIREWALL_TOKEN (Zone > Firewall Services > Edit, one zone), CF_ZONE_ID
// usage: node ip-allowlist-sync.mjs [--source <url>] [--only <cidr>] [--apply]

const SOURCE_DEFAULT = 'https://openai.com/chatgpt-connectors.json';
const NOTE_PREFIX = 'ai-client-egress';
const API = 'https://api.cloudflare.com/client/v4';

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const apply = argv.includes('--apply');
const source = flag('--source') ?? SOURCE_DEFAULT;
const only = flag('--only');

const token = process.env.CF_FIREWALL_TOKEN;
const zone = process.env.CF_ZONE_ID;
if (!token || !zone) {
  console.error('Set CF_FIREWALL_TOKEN and CF_ZONE_ID.');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cf(method, path, body) {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 429 && attempt < 5) {
      await sleep(30_000);
      continue;
    }
    const j = await r.json().catch(() => ({}));
    if (!j.success) throw new Error(`${method} ${path}: HTTP ${r.status} ${JSON.stringify(j.errors ?? j)}`);
    return j;
  }
}

const toNumber = (ip) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
const toIp = (n) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');

// IP access rules take a single IPv4, a /24 or a /16: wider prefixes split, narrower ones expand.
export function targetsFor(prefix) {
  const [base, len] = prefix.split('/');
  const bits = Number(len ?? 32);
  if (bits === 16 || bits === 24) return [{ target: 'ip_range', value: `${base}/${bits}` }];
  const start = toNumber(base);
  const size = 2 ** (32 - bits);
  const step = bits < 16 ? 2 ** 16 : bits < 24 ? 2 ** 8 : 1;
  const suffix = bits < 16 ? '/16' : bits < 24 ? '/24' : '';
  const out = [];
  for (let n = start; n < start + size; n += step) {
    out.push(suffix ? { target: 'ip_range', value: `${toIp(n)}${suffix}` } : { target: 'ip', value: toIp(n) });
  }
  return out;
}

let wanted;
let note;
if (only) {
  wanted = targetsFor(only);
  note = `${NOTE_PREFIX} test ${only}`;
} else {
  const list = await (await fetch(source)).json();
  const prefixes = list.prefixes.map((p) => p.ipv4Prefix).filter(Boolean);
  wanted = prefixes.flatMap(targetsFor);
  note = `${NOTE_PREFIX} ${String(list.creationTime ?? '').slice(0, 10)}`.trim();
  console.log(`source ${source}: ${prefixes.length} prefixes, created ${list.creationTime ?? '?'}`);
}

const existing = [];
for (let page = 1; ; page++) {
  const j = await cf('GET', `/zones/${zone}/firewall/access_rules/rules?per_page=1000&page=${page}`);
  existing.push(...j.result);
  if (page >= (j.result_info?.total_pages ?? 1)) break;
}
const byValue = new Map(existing.map((r) => [r.configuration.value, r]));
const ours = existing.filter((r) => r.notes?.startsWith(NOTE_PREFIX));
const wantedValues = new Set(wanted.map((t) => t.value));

const toCreate = wanted.filter((t) => !byValue.has(t.value));
const conflicts = wanted.filter((t) => byValue.has(t.value) && byValue.get(t.value).mode !== 'whitelist');
// A test run (--only) never removes: it does not know the full list.
const toRemove = only ? [] : ours.filter((r) => !wantedValues.has(r.configuration.value));

console.log(`zone rules: ${existing.length} (ours: ${ours.length})`);
console.log(`wanted: ${wanted.length} | create: ${toCreate.length} | remove: ${toRemove.length} | other action: ${conflicts.length}`);
for (const c of conflicts) console.log(`  left alone: ${c.value} is ${byValue.get(c.value).mode}`);
if (!apply) {
  for (const t of toCreate.slice(0, 20)) console.log(`  would create ${t.target} ${t.value}`);
  for (const r of toRemove.slice(0, 20)) console.log(`  would remove ${r.configuration.value}`);
  console.log('dry run: pass --apply to write');
  process.exit(0);
}

let done = 0;
for (const t of toCreate) {
  await cf('POST', `/zones/${zone}/firewall/access_rules/rules`, { mode: 'whitelist', configuration: t, notes: note });
  if (++done % 100 === 0) console.log(`  ${done}/${toCreate.length} created`);
  await sleep(300);
}
for (const r of toRemove) {
  await cf('DELETE', `/zones/${zone}/firewall/access_rules/rules/${r.id}`);
  await sleep(300);
}
console.log(`created: ${toCreate.length} | removed: ${toRemove.length}`);
