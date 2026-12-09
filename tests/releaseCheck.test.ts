import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FORBIDDEN_TELEMETRY_HOST } from '../scripts/mediapipe-privacy/patch-mediapipe.mjs';
import {
  checkCloudflareSecurityHeaders,
  checkRelease,
  checkVercelSecurityHeaders,
  compareHostSecurityHeaders,
  parseCliArgs,
  parseTopChangelogHeading,
} from '../scripts/release-check.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const repoVercel = JSON.parse(readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));
const repoCloudflare = readFileSync(path.join(repoRoot, 'public', '_headers'), 'utf8');

function makeFixture(overrides: {
  pkgVersion?: string;
  lockVersion?: string;
  lockRootPkgVersion?: string;
  changelog?: string;
  vercel?: object;
  /** public/_headers; null leaves it out. */
  cloudflare?: string | null;
  distVersion?: string;
  distTelemetryLeak?: boolean;
  omitDist?: boolean;
} = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gse-release-check-'));
  const pkgVersion = overrides.pkgVersion ?? '2.7.0';
  const lockVersion = overrides.lockVersion ?? pkgVersion;
  const lockRootPkgVersion = overrides.lockRootPkgVersion ?? pkgVersion;
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'gesture-space-explorer', version: pkgVersion }));
  writeFileSync(
    path.join(dir, 'package-lock.json'),
    JSON.stringify({ name: 'gesture-space-explorer', version: lockVersion, packages: { '': { version: lockRootPkgVersion } } }),
  );
  writeFileSync(
    path.join(dir, 'CHANGELOG.md'),
    overrides.changelog ?? `# Changelog\n\n## ${pkgVersion} — 2026-12-08\n\n### Added\n- Release.\n`,
  );
  writeFileSync(path.join(dir, 'vercel.json'), JSON.stringify(overrides.vercel ?? repoVercel));
  if (overrides.cloudflare !== null) {
    mkdirSync(path.join(dir, 'public'), { recursive: true });
    writeFileSync(path.join(dir, 'public', '_headers'), overrides.cloudflare ?? repoCloudflare);
  }

  if (!overrides.omitDist) {
    mkdirSync(path.join(dir, 'dist', 'assets'), { recursive: true });
    writeFileSync(
      path.join(dir, 'dist', 'index.html'),
      '<!doctype html><script type="module" src="/assets/index-ABC123.js"></script>',
    );
    writeFileSync(
      path.join(dir, 'dist', 'assets', 'index-ABC123.js'),
      `export const APP_VERSION = "${overrides.distVersion ?? pkgVersion}";`,
    );
    if (overrides.distTelemetryLeak) {
      writeFileSync(
        path.join(dir, 'dist', 'assets', 'handTracker-XYZ.js'),
        `fetch("https://${FORBIDDEN_TELEMETRY_HOST}/v1/log");`,
      );
    }
  }
  return dir;
}

describe('release-check', () => {
  it('passes on a consistent release checkout with matching tag, CSP, and clean dist', () => {
    const dir = makeFixture();
    try {
      const res = checkRelease(dir, { tag: 'v2.7.0' });
      expect(res.ok).toBe(true);
      expect(res.errors).toEqual([]);
      expect(res.version).toBe('2.7.0');
      expect(res.changelog).toEqual({ version: '2.7.0', date: '2026-12-08' });
      expect(res.dist).toEqual({ scannedFiles: 2, jsFiles: 1 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('accepts the real repository vercel.json CSP and privacy headers', () => {
    expect(checkVercelSecurityHeaders(repoVercel)).toEqual([]);
  });

  it('rejects lockfile, changelog, date, and tag mismatches', () => {
    const dir = makeFixture({
      pkgVersion: '2.7.0',
      lockVersion: '2.6.0',
      lockRootPkgVersion: '2.6.1',
      changelog: '# Changelog\n\n## 2.6.1 — Unreleased\n',
    });
    try {
      const res = checkRelease(dir, { tag: 'v2.6.1', checkDist: false });
      expect(res.ok).toBe(false);
      expect(res.errors).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/package-lock\.json version/),
          expect.stringMatching(/packages\[""\]\.version/),
          expect.stringMatching(/CHANGELOG\.md top version/),
          expect.stringMatching(/YYYY-MM-DD/),
          expect.stringMatching(/Release tag/),
        ]),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects impossible calendar dates in CHANGELOG.md headings', () => {
    expect(parseTopChangelogHeading('## 2.7.0 — 2026-02-30\n')).toEqual({ version: '2.7.0', date: '2026-02-30' });
    const dir = makeFixture({ changelog: '# Changelog\n\n## 2.7.0 — 2026-02-30\n' });
    try {
      const res = checkRelease(dir, { checkDist: false });
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => /YYYY-MM-DD/.test(e))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects missing or loosened vercel.json CSP and privacy headers', () => {
    const badVercel = {
      headers: [
        {
          source: '/(.*)',
          headers: [
            { key: 'Permissions-Policy', value: 'camera=(self)' },
            { key: 'Content-Security-Policy', value: "default-src 'self'; connect-src 'self' https://odml.pa.googleapis.com" },
          ],
        },
      ],
    };
    const errs = checkVercelSecurityHeaders(badVercel);
    expect(errs).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/connect-src allows external/),
        expect.stringMatching(/Permissions-Policy/),
        expect.stringMatching(/X-Content-Type-Options/),
        expect.stringMatching(/Referrer-Policy/),
      ]),
    );
  });

  it('accepts the real repository public/_headers and finds it identical to vercel.json', () => {
    expect(checkCloudflareSecurityHeaders(repoCloudflare)).toEqual([]);
    expect(compareHostSecurityHeaders(repoVercel, repoCloudflare)).toEqual([]);
  });

  it('rejects a missing, loosened, or diverging public/_headers', () => {
    const loosened = repoCloudflare.replace(
      "connect-src 'self' data: blob:",
      "connect-src 'self' data: blob: https://odml.pa.googleapis.com",
    );
    const noReferrer = repoCloudflare.replace(/^ {2}Referrer-Policy: no-referrer\r?\n/m, '');
    expect(loosened).not.toBe(repoCloudflare);
    expect(noReferrer).not.toBe(repoCloudflare);

    expect(checkCloudflareSecurityHeaders(loosened)).toEqual([
      'public/_headers Content-Security-Policy directive connect-src allows external/wildcard source https://odml.pa.googleapis.com',
    ]);
    expect(compareHostSecurityHeaders(repoVercel, loosened)).toEqual([
      expect.stringMatching(/^content-security-policy differs between vercel\.json/),
    ]);
    expect(checkCloudflareSecurityHeaders(noReferrer)).toEqual([
      'public/_headers must set Referrer-Policy: no-referrer',
    ]);
    expect(compareHostSecurityHeaders(repoVercel, noReferrer)).toEqual([
      'referrer-policy differs between vercel.json (no-referrer) and public/_headers (missing)',
    ]);
    // A header only one host sends (Vercel's future X-Robots-Tag: noindex) is not a security header, so no difference.
    expect(compareHostSecurityHeaders(repoVercel, `/*\n  X-Robots-Tag: noindex\n${repoCloudflare}`)).toEqual([]);
    expect(checkCloudflareSecurityHeaders('  Referrer-Policy: no-referrer\n')[0]).toMatch(
      /^public\/_headers cannot be parsed/,
    );

    const missing = makeFixture({ cloudflare: null });
    const diverging = makeFixture({ cloudflare: loosened });
    try {
      expect(checkRelease(missing).errors).toEqual(['public/_headers is missing']);
      expect(checkRelease(diverging).errors).toHaveLength(2);
    } finally {
      rmSync(missing, { recursive: true, force: true });
      rmSync(diverging, { recursive: true, force: true });
    }
  });

  it('rejects missing dist, stale built version, or MediaPipe telemetry leaks in dist', () => {
    const missing = makeFixture({ omitDist: true });
    const stale = makeFixture({ pkgVersion: '2.7.0', distVersion: '2.6.0' });
    const leaky = makeFixture({ distTelemetryLeak: true });
    try {
      expect(checkRelease(missing).errors.some((e) => /dist\/ is missing/.test(e))).toBe(true);
      expect(checkRelease(stale).errors.some((e) => /does not contain expected version "2\.7\.0"/.test(e))).toBe(true);
      expect(checkRelease(leaky).errors.some((e) => e.includes(FORBIDDEN_TELEMETRY_HOST))).toBe(true);
    } finally {
      rmSync(missing, { recursive: true, force: true });
      rmSync(stale, { recursive: true, force: true });
      rmSync(leaky, { recursive: true, force: true });
    }
  });

  it('parses CLI flags cleanly and rejects unknown or incomplete options', () => {
    expect(parseCliArgs([])).toEqual({ tag: null, checkDist: true });
    expect(parseCliArgs(['--tag', 'v2.7.0', '--skip-dist'])).toEqual({ tag: 'v2.7.0', checkDist: false });
    expect(parseCliArgs(['--tag=v2.7.0'])).toEqual({ tag: 'v2.7.0', checkDist: true });
    expect(() => parseCliArgs(['--tag'])).toThrow(/requires a value/);
    expect(() => parseCliArgs(['--tag='])).toThrow(/requires a value/);
    expect(() => parseCliArgs(['--wat'])).toThrow(/Unknown option/);
  });
});
