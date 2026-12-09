import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cloudflareHeadersForPath, parseCloudflareHeaders } from './cloudflare-headers.mjs';
import { verifyDistPrivacy } from './verify-dist-privacy.mjs';

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const CHANGELOG_HEADING_RE = /^##\s+(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\s+[—–-]\s+(.+?)\s*$/m;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const EXTERNAL_SOURCE_RE = /^(?:https?|wss?):|^\*$/i;

/** The headers both hosts must send identically on every page (lowercase names). */
export const SECURITY_HEADERS = [
  'content-security-policy',
  'permissions-policy',
  'x-content-type-options',
  'referrer-policy',
];

function isValidCalendarDate(text) {
  const match = ISO_DATE_RE.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function parseTopChangelogHeading(markdown) {
  const match = CHANGELOG_HEADING_RE.exec(markdown);
  if (!match) return null;
  return { version: match[1], date: match[2].trim() };
}

function parseCsp(header) {
  const directives = new Map();
  for (const raw of header.split(';')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const [name, ...sources] = trimmed.split(/\s+/);
    directives.set(name.toLowerCase(), sources);
  }
  return directives;
}

/** vercel.json's headers for every page (its catch-all rules), as a Map of lowercase names. */
export function findCatchAllHeaders(vercelConfig) {
  const map = new Map();
  for (const rule of vercelConfig.headers ?? []) {
    if (rule.source !== '/(.*)' && rule.source !== '/:path*') continue;
    for (const { key, value } of rule.headers ?? []) {
      map.set(key.toLowerCase(), value);
    }
  }
  return map;
}

/** Checks one host's page headers (a Map of lowercase names) for the self-only CSP and the privacy headers. */
export function checkSecurityHeaderMap(headers, label) {
  const errors = [];
  const cspRaw = headers.get('content-security-policy');
  if (!cspRaw) {
    errors.push(`${label} catch-all rule is missing Content-Security-Policy`);
  } else {
    const csp = parseCsp(cspRaw);
    const defaultSrc = csp.get('default-src') ?? [];
    if (!defaultSrc.includes("'self'")) {
      errors.push(`${label} Content-Security-Policy must include default-src 'self'`);
    }
    const connectSrc = csp.get('connect-src') ?? [];
    if (!connectSrc.includes("'self'")) {
      errors.push(`${label} Content-Security-Policy must include connect-src 'self'`);
    }
    for (const [directive, sources] of csp.entries()) {
      for (const source of sources) {
        if (EXTERNAL_SOURCE_RE.test(source)) {
          errors.push(
            `${label} Content-Security-Policy directive ${directive} allows external/wildcard source ${source}`,
          );
        }
      }
    }
  }

  const permissions = headers.get('permissions-policy') ?? '';
  if (!permissions.includes('camera=(self)') || !permissions.includes('microphone=()')) {
    errors.push(`${label} Permissions-Policy must include camera=(self) and microphone=()`);
  }
  if (headers.get('x-content-type-options') !== 'nosniff') {
    errors.push(`${label} must set X-Content-Type-Options: nosniff`);
  }
  if (headers.get('referrer-policy') !== 'no-referrer') {
    errors.push(`${label} must set Referrer-Policy: no-referrer`);
  }
  return errors;
}

export function checkVercelSecurityHeaders(vercelConfig) {
  return checkSecurityHeaderMap(findCatchAllHeaders(vercelConfig), 'vercel.json');
}

/** The headers public/_headers gives the page at `/` (every rule that matches it, as Cloudflare applies them). */
export function cloudflarePageHeaders(cloudflareRaw) {
  const map = new Map();
  for (const [key, value] of Object.entries(cloudflareHeadersForPath('/', parseCloudflareHeaders(cloudflareRaw)))) {
    map.set(key.toLowerCase(), value);
  }
  return map;
}

export function checkCloudflareSecurityHeaders(cloudflareRaw) {
  let headers;
  try {
    headers = cloudflarePageHeaders(cloudflareRaw);
  } catch (error) {
    return [`public/_headers cannot be parsed: ${error instanceof Error ? error.message : String(error)}`];
  }
  return checkSecurityHeaderMap(headers, 'public/_headers');
}

/** Both hosts must send the same security headers, byte for byte. Other headers (such as X-Robots-Tag) may differ. */
export function compareHostSecurityHeaders(vercelConfig, cloudflareRaw) {
  let cloudflare;
  try {
    cloudflare = cloudflarePageHeaders(cloudflareRaw);
  } catch {
    return []; // checkCloudflareSecurityHeaders reports the parse error
  }
  const vercel = findCatchAllHeaders(vercelConfig);
  const errors = [];
  for (const name of SECURITY_HEADERS) {
    if (vercel.get(name) !== cloudflare.get(name)) {
      errors.push(
        `${name} differs between vercel.json (${vercel.get(name) ?? 'missing'}) and public/_headers (${cloudflare.get(name) ?? 'missing'})`,
      );
    }
  }
  return errors;
}

/**
 * Run release readiness checks against a repository checkout:
 * - package.json, package-lock.json, CHANGELOG.md (dated, not Unreleased), and optional --tag match
 * - vercel.json and public/_headers both enforce the self-only CSP and privacy headers, identically
 * - built dist/ passes verifyDistPrivacy (0 odml.pa.googleapis.com hits) and embeds the matching version
 */
export function checkRelease(root, { tag = null, checkDist = true } = {}) {
  const errors = [];

  const pkgPath = path.join(root, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const version = typeof pkg.version === 'string' ? pkg.version.trim() : '';
  if (!SEMVER_RE.test(version)) {
    errors.push(`package.json version "${version}" is not valid semver`);
  }

  const lockPath = path.join(root, 'package-lock.json');
  if (!existsSync(lockPath)) {
    errors.push('package-lock.json is missing');
  } else {
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
    if (lock.version !== version) {
      errors.push(`package-lock.json version (${lock.version}) differs from package.json (${version})`);
    }
    const rootPkgVersion = lock.packages?.['']?.version;
    if (rootPkgVersion !== version) {
      errors.push(`package-lock.json packages[""].version (${rootPkgVersion}) differs from package.json (${version})`);
    }
  }

  const changelogPath = path.join(root, 'CHANGELOG.md');
  let changelog = null;
  if (!existsSync(changelogPath)) {
    errors.push('CHANGELOG.md is missing');
  } else {
    changelog = parseTopChangelogHeading(readFileSync(changelogPath, 'utf8'));
    if (!changelog) {
      errors.push('CHANGELOG.md has no "## X.Y.Z — YYYY-MM-DD" release heading');
    } else {
      if (changelog.version !== version) {
        errors.push(`CHANGELOG.md top version (${changelog.version}) differs from package.json (${version})`);
      }
      if (!isValidCalendarDate(changelog.date)) {
        errors.push(`CHANGELOG.md top release date "${changelog.date}" must be a valid YYYY-MM-DD date (not Unreleased)`);
      }
    }
  }

  if (tag !== null) {
    const expectedTag = `v${version}`;
    if (tag !== expectedTag) {
      errors.push(`Release tag (${tag}) does not match package.json version (expected ${expectedTag})`);
    }
  }

  const vercelPath = path.join(root, 'vercel.json');
  if (!existsSync(vercelPath)) {
    errors.push('vercel.json is missing');
  } else {
    const vercelConfig = JSON.parse(readFileSync(vercelPath, 'utf8'));
    errors.push(...checkVercelSecurityHeaders(vercelConfig));
    const cloudflarePath = path.join(root, 'public', '_headers');
    if (!existsSync(cloudflarePath)) {
      errors.push('public/_headers is missing');
    } else {
      const cloudflareRaw = readFileSync(cloudflarePath, 'utf8');
      errors.push(
        ...checkCloudflareSecurityHeaders(cloudflareRaw),
        ...compareHostSecurityHeaders(vercelConfig, cloudflareRaw),
      );
    }
  }

  let distSummary = null;
  if (checkDist) {
    const distDir = path.join(root, 'dist');
    if (!existsSync(distDir)) {
      errors.push('dist/ is missing (run npm run build first, or pass --skip-dist for metadata-only check)');
    } else {
      try {
        distSummary = verifyDistPrivacy(distDir);
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }

      const indexPath = path.join(distDir, 'index.html');
      if (!existsSync(indexPath)) {
        errors.push('dist/index.html is missing');
      } else {
        const html = readFileSync(indexPath, 'utf8');
        const entryMatch = /src="(\/?assets\/index-[^"]+\.js)"/.exec(html);
        if (!entryMatch) {
          errors.push('dist/index.html does not reference a built /assets/index-*.js entry chunk');
        } else {
          const entryRel = entryMatch[1].replace(/^\//, '');
          const entryPath = path.join(distDir, entryRel);
          if (!existsSync(entryPath)) {
            errors.push(`Built entry chunk referenced by dist/index.html is missing: ${entryRel}`);
          } else if (version && !readFileSync(entryPath, 'utf8').includes(version)) {
            errors.push(`Built entry chunk ${entryRel} does not contain expected version "${version}"`);
          }
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    version,
    changelog,
    tag,
    dist: distSummary,
    errors,
  };
}

export function parseCliArgs(argv) {
  let tag = null;
  let checkDist = true;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--skip-dist') {
      checkDist = false;
    } else if (arg === '--tag') {
      const next = argv[++i];
      if (!next || next.startsWith('--')) throw new Error('--tag requires a value (e.g. --tag v2.7.0)');
      tag = next;
    } else if (arg.startsWith('--tag=')) {
      tag = arg.slice('--tag='.length);
      if (!tag) throw new Error('--tag requires a value (e.g. --tag=v2.7.0)');
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return { tag, checkDist };
}

const isCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isCli) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  let options;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`[release:check] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  const result = checkRelease(root, options);
  if (!result.ok) {
    console.error('[release:check] FAILED:');
    for (const err of result.errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  const parts = [
    `version=${result.version}`,
    `changelog=${result.changelog?.version} (${result.changelog?.date})`,
    ...(result.tag ? [`tag=${result.tag}`] : []),
    'vercel.json=ok',
    '_headers=ok',
    ...(result.dist ? [`dist=${result.dist.scannedFiles} files (${result.dist.jsFiles} JS, 0 odml)`] : ['dist=skipped']),
  ];
  console.log(`[release:check] ok: ${parts.join(' · ')}`);
}
