import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Load vercel.json from a project root directory. */
export function readVercelConfig(root) {
  return JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'));
}

/**
 * Resolve every header rule in vercel.json whose `source` pattern matches `pathname`.
 * Later rules override earlier ones for the same header name (case-insensitive),
 * matching Vercel's header evaluation order.
 */
export function headersForPath(pathname, config) {
  const matched = new Map();
  for (const rule of config.headers ?? []) {
    if (!new RegExp(`^${rule.source}$`).test(pathname)) continue;
    for (const { key, value } of rule.headers ?? []) {
      matched.set(key.toLowerCase(), { key, value });
    }
  }
  const out = {};
  for (const { key, value } of matched.values()) {
    out[key] = value;
  }
  return out;
}

/** Parse a Content-Security-Policy header into a map of directive name -> source tokens. */
export function parseCsp(header) {
  const directives = new Map();
  for (const raw of header.split(';')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const [name, ...sources] = trimmed.split(/\s+/);
    directives.set(name.toLowerCase(), sources);
  }
  return directives;
}
