import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FORBIDDEN_TELEMETRY_HOST } from '../scripts/mediapipe-privacy/patch-mediapipe.mjs';
import { findCatchAllHeaders } from '../scripts/release-check.mjs';
import { inspectHost, parseCliArgs, verifyHosts } from '../scripts/verify-hosts.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const expected = findCatchAllHeaders(JSON.parse(readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8')));
const pageHeaders = Object.fromEntries(expected);

interface Site {
  entry?: string;
  files?: Record<string, string>;
  headers?: Record<string, string>;
  status?: number;
  redirectTo?: string;
  jsType?: string;
}

/** A fake fetch serving one or more sites by origin. */
function fakeFetch(sites: Record<string, Site>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const site = sites[url.origin];
    if (!site) throw new Error(`no such host ${url.host}`);
    const entry = site.entry ?? 'index-ABC123.js';
    if (url.pathname === '/') {
      const res = new Response(`<!doctype html><script type="module" crossorigin src="/assets/${entry}"></script>`, {
        status: site.status ?? 200,
        headers: { 'content-type': 'text/html', ...(site.headers ?? pageHeaders) },
      });
      Object.defineProperty(res, 'url', { value: site.redirectTo ?? url.href });
      return res;
    }
    const files = site.files ?? {
      [entry]: 'const v="2.7.0";import("./assets/handTracker-XYZ.js");const m=["assets/handTracker-XYZ.js"];',
      'handTracker-XYZ.js': 'export const tracker = 1;',
    };
    const body = files[url.pathname.replace(/^\/assets\//, '')];
    if (body === undefined) return new Response('not found', { status: 404 });
    return new Response(body, { status: 200, headers: { 'content-type': site.jsType ?? 'text/javascript' } });
  }) as typeof fetch;
}

const A = 'https://a.example';
const B = 'https://b.example';

describe('verify:hosts', () => {
  it('passes two hosts serving the same build, headers, and no telemetry', async () => {
    const res = await verifyHosts([A, B], { fetchImpl: fakeFetch({ [A]: {}, [B]: {} }), expected, version: '2.7.0' });
    expect(res.errors).toEqual([]);
    expect(res.ok).toBe(true);
    expect(res.hosts.map((h) => [h.entry, h.scripts])).toEqual([
      ['/assets/index-ABC123.js', 2],
      ['/assets/index-ABC123.js', 2],
    ]);
  });

  it('reports X-Robots-Tag without failing on it', async () => {
    const [host] = (
      await verifyHosts([A], {
        fetchImpl: fakeFetch({ [A]: { headers: { ...pageHeaders, 'X-Robots-Tag': 'noindex' } } }),
        expected,
      })
    ).hosts;
    expect(host.robots).toBe('noindex');
    expect(host.errors).toEqual([]);
  });

  it('fails when the hosts serve different builds or different security headers', async () => {
    const otherCsp = { ...pageHeaders, 'content-security-policy': "default-src 'self'; connect-src 'self'" };
    const res = await verifyHosts([A, B], {
      fetchImpl: fakeFetch({
        [A]: {},
        [B]: { entry: 'index-OLD999.js', files: { 'index-OLD999.js': 'const v="2.6.1";' }, headers: otherCsp },
      }),
    });
    expect(res.ok).toBe(false);
    expect(res.errors).toEqual([
      'different builds: a.example serves /assets/index-ABC123.js, b.example serves /assets/index-OLD999.js',
      'content-security-policy differs between a.example and b.example',
    ]);
  });

  it('fails on telemetry in a lazy chunk, a missing chunk, a wrong version, or a wrong content type', async () => {
    const leaky = await inspectHost(A, {
      fetchImpl: fakeFetch({
        [A]: {
          files: {
            'index-ABC123.js': 'const v="2.6.0";const m=["assets/handTracker-XYZ.js","assets/gone-404.js"];',
            'handTracker-XYZ.js': `fetch("https://${FORBIDDEN_TELEMETRY_HOST}/v1/log")`,
          },
          jsType: 'text/html',
        },
      }),
      version: '2.7.0',
    });
    expect(leaky.errors).toEqual(
      expect.arrayContaining([
        `a.example: /assets/handTracker-XYZ.js contains ${FORBIDDEN_TELEMETRY_HOST}`,
        'a.example: /assets/gone-404.js returned 404',
        'a.example: the entry /assets/index-ABC123.js does not contain version "2.7.0"',
        'a.example: /assets/index-ABC123.js is served as text/html',
      ]),
    );
  });

  it('fails on missing or loosened headers, a non-200 page, a redirect, or an unreachable host', async () => {
    const { 'referrer-policy': _dropped, ...noReferrer } = pageHeaders;
    const loose = await inspectHost(A, { fetchImpl: fakeFetch({ [A]: { headers: noReferrer } }), expected });
    expect(loose.errors).toEqual([
      'a.example must set Referrer-Policy: no-referrer',
      "a.example: referrer-policy is missing, but this checkout's vercel.json sends no-referrer",
    ]);

    const login = await inspectHost(A, { fetchImpl: fakeFetch({ [A]: { status: 401 } }) });
    expect(login.errors).toEqual(['a.example: / returned 401']);

    const moved = await inspectHost(A, { fetchImpl: fakeFetch({ [A]: { redirectTo: 'https://login.example/sso' } }) });
    expect(moved.errors).toContain('a.example: / redirected to https://login.example/sso');

    const down = await inspectHost('https://down.example', { fetchImpl: fakeFetch({}) });
    expect(down.errors).toEqual(['down.example: no such host down.example']);
  });

  it('parses host URLs and --version, and rejects the rest', () => {
    expect(parseCliArgs([`${A}/?base=jezero`, B, '--version', '2.7.0'])).toEqual({ origins: [A, B], version: '2.7.0' });
    expect(parseCliArgs(['http://localhost:4173', '--version=2.7.0'])).toEqual({
      origins: ['http://localhost:4173'],
      version: '2.7.0',
    });
    expect(() => parseCliArgs([])).toThrow(/at least one host/);
    expect(() => parseCliArgs(['http://a.example'])).toThrow(/https/);
    expect(() => parseCliArgs(['a.example'])).toThrow(/Not a URL/);
    expect(() => parseCliArgs([A, '--version'])).toThrow(/requires a value/);
    expect(() => parseCliArgs([A, '--wat'])).toThrow(/Unknown option/);
  });
});
