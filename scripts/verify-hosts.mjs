// After a deploy: checks that every host serving the release (Cloudflare production, the Vercel fallback)
// serves the same build with the same security headers, and that no MediaPipe telemetry ships.
//
//   npm run verify:hosts -- https://<cloudflare-host> https://<vercel-host> [--version 2.7.0]
//
// Run it from a checkout of the released tag: each host's security headers must equal this checkout's vercel.json.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FORBIDDEN_TELEMETRY_HOST } from './mediapipe-privacy/patch-mediapipe.mjs';
import { checkSecurityHeaderMap, findCatchAllHeaders, SECURITY_HEADERS } from './release-check.mjs';

const ENTRY_RE = /<script\b[^>]*\bsrc="\/?(assets\/index-[^"]+\.js)"/;
const CHUNK_RE = /assets\/[\w.-]+\.js/g;
const MAX_SCRIPTS = 300;
const PARALLEL = 8;
const TIMEOUT_MS = 30_000;

function headerMap(headers) {
  const map = new Map();
  for (const [key, value] of headers) map.set(key.toLowerCase(), value);
  return map;
}

/**
 * Loads one host's page and every script it can load, and checks them.
 * `expected` is the security headers the host must send (lowercase names), usually from vercel.json.
 */
export async function inspectHost(origin, { fetchImpl = fetch, expected = null, version = null } = {}) {
  const errors = [];
  const page = new URL('/', origin);
  const label = page.host;
  const get = (url) => fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });

  let res;
  try {
    res = await get(page);
  } catch (error) {
    return {
      origin: page.origin,
      entry: null,
      scripts: 0,
      robots: null,
      headers: new Map(),
      errors: [`${label}: ${error instanceof Error ? error.message : String(error)}`],
    };
  }
  const headers = headerMap(res.headers);
  const result = {
    origin: page.origin,
    entry: null,
    scripts: 0,
    robots: headers.get('x-robots-tag') ?? null,
    headers,
    errors,
  };
  if (res.url && new URL(res.url).origin !== page.origin) errors.push(`${label}: / redirected to ${res.url}`);
  if (res.status !== 200) {
    errors.push(`${label}: / returned ${res.status}`);
    return result;
  }

  errors.push(...checkSecurityHeaderMap(headers, label));
  if (expected) {
    for (const name of SECURITY_HEADERS) {
      if (headers.get(name) !== expected.get(name)) {
        errors.push(
          `${label}: ${name} is ${headers.get(name) ?? 'missing'}, but this checkout's vercel.json sends ${expected.get(name) ?? 'nothing'}`,
        );
      }
    }
  }

  const entry = ENTRY_RE.exec(await res.text())?.[1];
  if (!entry) {
    errors.push(`${label}: / does not load an /assets/index-*.js entry`);
    return result;
  }
  result.entry = `/${entry}`;

  // The entry, then every script it names (Vite lists the lazy chunks, the hand tracker among them, in the entry).
  const queue = [entry];
  const seen = new Set(queue);
  for (let i = 0; i < queue.length; ) {
    const batch = queue.slice(i, i + PARALLEL);
    i += batch.length; // the queue grows as scripts name more scripts
    const bodies = await Promise.all(
      batch.map(async (rel) => {
        try {
          const r = await get(new URL(`/${rel}`, page));
          if (r.status !== 200) {
            errors.push(`${label}: /${rel} returned ${r.status}`);
            return null;
          }
          const type = r.headers.get('content-type') ?? '';
          if (!/javascript/i.test(type)) errors.push(`${label}: /${rel} is served as ${type || 'no content type'}`);
          return r.text();
        } catch (error) {
          errors.push(`${label}: /${rel}: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        }
      }),
    );
    bodies.forEach((body, k) => {
      if (body === null) return;
      result.scripts++;
      const rel = batch[k];
      if (body.includes(FORBIDDEN_TELEMETRY_HOST))
        errors.push(`${label}: /${rel} contains ${FORBIDDEN_TELEMETRY_HOST}`);
      if (rel === entry && version && !body.includes(version))
        errors.push(`${label}: the entry /${rel} does not contain version "${version}"`);
      for (const ref of body.match(CHUNK_RE) ?? []) {
        if (seen.has(ref) || seen.size >= MAX_SCRIPTS) continue;
        seen.add(ref);
        queue.push(ref);
      }
    });
  }
  return result;
}

/** Inspects every host, one after another, then checks that they all serve the same build and headers. */
export async function verifyHosts(origins, { fetchImpl = fetch, expected = null, version = null } = {}) {
  const hosts = [];
  for (const origin of origins) hosts.push(await inspectHost(origin, { fetchImpl, expected, version }));
  const errors = hosts.flatMap((h) => h.errors);

  const [first, ...rest] = hosts;
  for (const other of rest) {
    if (first.entry && other.entry && first.entry !== other.entry) {
      errors.push(
        `different builds: ${new URL(first.origin).host} serves ${first.entry}, ${new URL(other.origin).host} serves ${other.entry}`,
      );
    }
    for (const name of SECURITY_HEADERS) {
      if (first.headers.get(name) !== other.headers.get(name)) {
        errors.push(`${name} differs between ${new URL(first.origin).host} and ${new URL(other.origin).host}`);
      }
    }
  }
  return { ok: errors.length === 0, hosts, errors };
}

export function parseCliArgs(argv) {
  const origins = [];
  let version = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--version') {
      version = argv[++i] ?? '';
      if (!version || version.startsWith('--')) throw new Error('--version requires a value (e.g. --version 2.7.0)');
    } else if (arg.startsWith('--version=')) {
      version = arg.slice('--version='.length);
      if (!version) throw new Error('--version requires a value (e.g. --version=2.7.0)');
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      let url;
      try {
        url = new URL(arg);
      } catch {
        throw new Error(`Not a URL: ${arg}`);
      }
      if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
        throw new Error(`Use https:// for ${arg}`);
      }
      origins.push(url.origin);
    }
  }
  if (origins.length === 0) throw new Error('Give at least one host URL (two to compare them)');
  return { origins, version };
}

const isCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isCli) {
  let options;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`[verify:hosts] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  const root = fileURLToPath(new URL('..', import.meta.url));
  const expected = findCatchAllHeaders(JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8')));
  const result = await verifyHosts(options.origins, { expected, version: options.version });
  for (const h of result.hosts) {
    console.log(
      `[verify:hosts] ${h.origin}: entry=${h.entry ?? 'none'} · ${h.scripts} scripts · X-Robots-Tag=${h.robots ?? 'none'}`,
    );
  }
  if (!result.ok) {
    console.error('[verify:hosts] FAILED:');
    for (const err of result.errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  console.log(
    `[verify:hosts] ok: ${result.hosts.length} host(s), same build and security headers, 0 ${FORBIDDEN_TELEMETRY_HOST}`,
  );
}
