import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Read public/_headers from a project root directory. */
export function readCloudflareHeaders(root) {
  return readFileSync(resolve(root, 'public/_headers'), 'utf8');
}

/**
 * Parse a Cloudflare Workers Static Assets / Pages `_headers` file into ordered rules.
 * Each rule has `{ source, headers: Array<{ key, value, detach }> }`.
 */
export function parseCloudflareHeaders(raw) {
  const rules = [];
  let current = null;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      current = { source: trimmed, headers: [] };
      rules.push(current);
      continue;
    }
    if (!current) throw new Error(`Header line before any path pattern: ${line}`);
    if (trimmed.startsWith('!')) {
      const key = trimmed.slice(1).trim();
      current.headers.push({ key, value: null, detach: true });
      continue;
    }
    const colon = trimmed.indexOf(':');
    if (colon === -1) throw new Error(`Invalid header line in _headers: ${line}`);
    const key = trimmed.slice(0, colon).trim();
    const value = trimmed.slice(colon + 1).trim();
    current.headers.push({ key, value, detach: false });
  }
  return rules;
}

function globToRegExp(pattern) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

/**
 * Evaluate Cloudflare `_headers` rules in file order for `pathname`.
 * Multiple non-detached values for the same header name are comma-joined,
 * matching Cloudflare's documented `_headers` behavior.
 */
export function cloudflareHeadersForPath(pathname, rules) {
  const matched = new Map();
  for (const rule of rules) {
    if (!globToRegExp(rule.source).test(pathname)) continue;
    for (const entry of rule.headers) {
      const lower = entry.key.toLowerCase();
      if (entry.detach) {
        matched.delete(lower);
        continue;
      }
      const prev = matched.get(lower);
      matched.set(lower, {
        key: entry.key,
        value: prev ? `${prev.value}, ${entry.value}` : entry.value,
      });
    }
  }
  const out = {};
  for (const { key, value } of matched.values()) {
    out[key] = value;
  }
  return out;
}
