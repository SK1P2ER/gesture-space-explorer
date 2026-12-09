import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import cloudflareConfig from '../cloudflare.config';
import {
  cloudflareHeadersForPath,
  parseCloudflareHeaders,
  readCloudflareHeaders,
} from './helpers/cloudflareHeaders.mjs';
import { headersForPath, parseCsp, readVercelConfig } from './helpers/vercelHeaders.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const vercel = readVercelConfig(root);
const cloudflareRaw = readCloudflareHeaders(root);
const cloudflareRules = parseCloudflareHeaders(cloudflareRaw);

const EXTERNAL_SOURCE_PATTERN = /^(https?|wss?):|^\*$/i;
const EXTERNAL_ATTR_PATTERN = /\b(?:src|href)\s*=\s*["']https?:\/\//i;
const SCRIPT_TAG_PATTERN = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const SRC_ATTR_PATTERN = /\bsrc\s*=/i;

describe('vercel.json security and CDN headers', () => {
  it('applies privacy and security headers to every route', () => {
    for (const pathname of ['/', '/index.html', '/assets/index.js', '/native/normal-map-v1.wasm']) {
      const headers = headersForPath(pathname, vercel);
      expect(headers['Permissions-Policy']).toContain('camera=(self)');
      expect(headers['Permissions-Policy']).toContain('microphone=()');
      expect(headers['X-Content-Type-Options']).toBe('nosniff');
      expect(headers['Referrer-Policy']).toBe('no-referrer');
      expect(headers['Content-Security-Policy']).toBeTruthy();
    }
  });

  it('enforces a self-hosted CSP without unsafe JS evaluation or external origins', () => {
    const headers = headersForPath('/', vercel);
    const csp = parseCsp(headers['Content-Security-Policy']);

    expect(csp.get('default-src')).toEqual(["'self'"]);
    expect(csp.get('connect-src')).toEqual(["'self'", 'data:', 'blob:']);
    expect(csp.get('script-src')).toContain("'self'");
    expect(csp.get('script-src')).toContain("'wasm-unsafe-eval'");
    expect(csp.get('script-src')).not.toContain("'unsafe-inline'");
    expect(csp.get('script-src')).not.toContain("'unsafe-eval'");
    expect(csp.get('worker-src')).toContain("'self'");
    expect(csp.get('worker-src')).toContain('blob:');
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);

    // README documents embedding via <iframe allow="camera">, so framing must stay allowed.
    expect(headers['X-Frame-Options']).toBeUndefined();
    expect(csp.get('frame-ancestors')).toBeUndefined();

    for (const [directive, sources] of csp.entries()) {
      for (const source of sources) {
        expect(source, `directive ${directive} must not allow external or wildcard source ${source}`).not.toMatch(
          EXTERNAL_SOURCE_PATTERN,
        );
      }
    }
  });

  it('sets immutable or revalidated Cache-Control on heavy static asset directories', () => {
    const immutablePaths = [
      '/mediapipe/1.1.1/wasm/vision_wasm_internal.wasm',
      '/models/hand_landmarker.v1.task',
      '/native/normal-map-v1.wasm',
      '/fonts/noto-sans-myanmar-v27.woff2',
    ];
    for (const pathname of immutablePaths) {
      expect(headersForPath(pathname, vercel)['Cache-Control'], pathname).toBe('public, max-age=31536000, immutable');
    }

    const revalidatedPaths = [
      '/textures/2k/earth_day.jpg',
      '/spaceport/tanegashima-m03.glb',
      '/rocket/shuttle-high.glb',
    ];
    for (const pathname of revalidatedPaths) {
      expect(headersForPath(pathname, vercel)['Cache-Control'], pathname).toBe(
        'public, max-age=86400, stale-while-revalidate=604800',
      );
    }

    expect(headersForPath('/manifest.webmanifest', vercel)['Content-Type']).toBe('application/manifest+json');
  });

  it('keeps index.html compatible with the self-only CSP', () => {
    const html = readFileSync(resolve(root, 'index.html'), 'utf8');
    expect(html).not.toMatch(EXTERNAL_ATTR_PATTERN);

    const scripts = [...html.matchAll(SCRIPT_TAG_PATTERN)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attrs, body] of scripts) {
      expect(attrs, 'every <script> tag must load an external module rather than inline code').toMatch(SRC_ATTR_PATTERN);
      expect(body.trim()).toBe('');
    }
  });
});

describe('Cloudflare Workers Static Assets config and public/_headers parity', () => {
  it('stays within Cloudflare _headers limits (≤ 100 rules, ≤ 2000 chars per line)', () => {
    expect(cloudflareRules.length).toBeLessThanOrEqual(100);
    for (const line of cloudflareRaw.split(/\r?\n/)) {
      expect(line.length).toBeLessThanOrEqual(2000);
    }
  });

  it('matches vercel.json security, privacy, cache, and content-type headers across routes', () => {
    const routes = [
      '/',
      '/index.html',
      '/mediapipe/1.1.1/wasm/vision_wasm_internal.wasm',
      '/models/hand_landmarker.v1.task',
      '/native/normal-map-v1.wasm',
      '/fonts/noto-sans-myanmar-v27.woff2',
      '/textures/2k/earth_day.jpg',
      '/spaceport/tanegashima-m03.glb',
      '/rocket/shuttle-high.glb',
      '/manifest.webmanifest',
    ];
    for (const pathname of routes) {
      expect(cloudflareHeadersForPath(pathname, cloudflareRules), pathname).toEqual(headersForPath(pathname, vercel));
    }

    // Content-hashed Vite bundles under /assets/* also get immutable caching alongside the catch-all security headers.
    const assetHeaders = cloudflareHeadersForPath('/assets/index-abc123.js', cloudflareRules);
    expect(assetHeaders['Cache-Control']).toBe('public, max-age=31536000, immutable');
    expect(assetHeaders['Content-Security-Policy']).toBe(headersForPath('/', vercel)['Content-Security-Policy']);
    expect(assetHeaders['X-Frame-Options']).toBeUndefined();
  });

  it('configures an assets-only Worker with real 404s and privacy-safe observability', () => {
    const { worker } = cloudflareConfig;
    expect(worker.name).toBe('gesture-space-explorer');
    expect(worker.compatibilityDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(worker.assets.notFoundHandling).toBe('none');
    expect(worker.observability.enabled).toBe(true);
    expect(worker.observability.logs.enabled).toBe(true);
    expect(worker.observability.traces.enabled).toBe(true);
    expect(worker.observability.redactQueryString).toBe(true);
  });
});
