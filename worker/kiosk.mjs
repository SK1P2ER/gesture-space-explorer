import { createRemoteJWKSet, jwtVerify } from 'jose';
import config from '../vercel.json';

const SESSION_MS = 8 * 60 * 60 * 1000;
const ACTIVE_MS = 90_000;
const COOKIE = '__Host-gse-kiosk';
const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const TOKEN = /^[a-z0-9][a-z0-9-]{0,31}\.[a-f0-9-]{36}$/;
const security = Object.fromEntries(config.headers.find(({ source }) => source === '/(.*)')
  .headers.map(({ key, value }) => [key, value]));
const jwks = new Map();

function reply(body, status = 200, headers = {}) {
  const merged = new Headers({ ...security, 'Cache-Control': 'no-store' });
  new Headers(headers).forEach((value, name) => merged.append(name, value));
  return new Response(body, { status, headers: merged });
}

function json(value, status = 200) {
  return reply(JSON.stringify(value), status, { 'Content-Type': 'application/json' });
}

export async function staffAuthorized(request, env, resolveKeys = remoteKeys) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  const issuer = env.ACCESS_ISSUER;
  if (!token || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !env.ACCESS_AUD) return false;
  try {
    const { payload } = await jwtVerify(token, resolveKeys(issuer), {
      algorithms: ['RS256'], issuer, audience: env.ACCESS_AUD, requiredClaims: ['exp', 'sub', 'email'],
    });
    return typeof payload.email === 'string' && payload.email.length > 0;
  } catch {
    return false;
  }
}

function remoteKeys(issuer) {
  if (!jwks.has(issuer)) {
    jwks.set(issuer, createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer), { timeoutDuration: 2500 }));
  }
  return jwks.get(issuer);
}

async function tokenHash(token) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))),
    (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function staffPage(origin, count, action) {
  const explorer = new URL('/?flags=presence&base=tanegashima', origin);
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Kiosk health</title><main><h1>Kiosk health</h1>' +
    '<p>Enrolled kiosks active in the last 90 seconds: <strong>' + count + '</strong></p>' +
    '<p>Last successful refresh: <time>' + new Date().toISOString() + '</time> · <a href="/staff">Refresh</a></p>' +
    (action ? '<p>' + action + '</p>' : '') +
    '<p>Enroll from the Chrome profile that will run the kiosk. Use its assigned label, such as kiosk-01.</p>' +
    '<form method="post" action="/staff/enroll"><label>Kiosk label <input name="id" required maxlength="32" pattern="[a-z0-9][a-z0-9-]{0,31}"></label> <button>Enroll this browser</button></form>' +
    '<form method="post" action="/staff/revoke"><label>Kiosk label <input name="id" required maxlength="32" pattern="[a-z0-9][a-z0-9-]{0,31}"></label> <button>Revoke kiosk</button></form>' +
    '<p><a href="' + explorer.pathname + explorer.search.replaceAll('&', '&amp;') + '">Open the Explorer in kiosk mode</a></p></main>';
}

async function readLabel(request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  let bytes = 0;
  let body = '';
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 128) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  const fields = new URLSearchParams(body + decoder.decode());
  const id = fields.get('id');
  return fields.size === 1 && id && ID.test(id) ? id : null;
}

function enabledOrigin(url, env) {
  return url.origin === env.KIOSK_ORIGIN &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'));
}

async function emptyBody(request) {
  const length = request.headers.get('content-length');
  if (length !== null) return length === '0';
  const reader = request.body?.getReader();
  if (!reader) return true;
  try {
    const { done } = await reader.read();
    if (!done) await reader.cancel();
    return done;
  } finally {
    reader.releaseLock();
  }
}

export function createWorker(authorize = staffAuthorized) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const { pathname } = url;
      if (!pathname.startsWith('/api/') && pathname !== '/staff' && !pathname.startsWith('/staff/')) {
        return env.ASSETS.fetch(request);
      }
      if (!enabledOrigin(url, env)) return json({ error: 'Unavailable' }, 404);
      const staff = pathname === '/staff' || pathname.startsWith('/staff/') || pathname === '/api/stats';
      if (staff && !await authorize(request, env)) return json({ error: 'Unauthorized' }, 401);
      const store = env.PRESENCE.getByName('presence:default');
      try {
        if (pathname === '/api/presence') {
          if (request.method !== 'POST') return reply(null, 405, { Allow: 'POST' });
          if (request.headers.get('origin') !== url.origin) return json({ error: 'Forbidden' }, 403);
          const token = request.headers.get('cookie')?.split(';').map((part) => part.trim())
            .find((part) => part.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
          if (!token || !TOKEN.test(token)) return json({ error: 'Enrollment required' }, 401);
          if (!await emptyBody(request)) return json({ error: 'Expected an empty request' }, 400);
          const status = await store.heartbeat(token.split('.')[0], await tokenHash(token));
          return reply(null, status);
        }
        if (pathname === '/api/stats' || pathname === '/staff') {
          if (request.method !== 'GET') return reply(null, 405, { Allow: 'GET' });
          const stats = await store.stats();
          return pathname === '/api/stats' ? json(stats) : reply(staffPage(url.origin, stats.active), 200, {
            'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY',
          });
        }
        if (pathname === '/staff/enroll' || pathname === '/staff/revoke') {
          if (request.method !== 'POST') return reply(null, 405, { Allow: 'POST' });
          if (request.headers.get('origin') !== url.origin) return json({ error: 'Forbidden' }, 403);
          const id = await readLabel(request);
          if (!id) return json({ error: 'Invalid kiosk label' }, 400);
          if (pathname === '/staff/revoke') {
            await store.revoke(id);
            return reply(null, 303, { Location: '/staff' });
          }
          const token = id + '.' + crypto.randomUUID();
          await store.enroll(id, await tokenHash(token));
          const lifetime = '; Path=/; Secure; SameSite=Strict; Max-Age=' + SESSION_MS / 1000;
          return reply(null, 303, [
            ['Location', '/staff'],
            ['Set-Cookie', COOKIE + '=' + token + lifetime + '; HttpOnly'],
            ['Set-Cookie', '__Host-gse-kiosk-enabled=1' + lifetime],
          ]);
        }
        return json({ error: 'Not found' }, 404);
      } catch {
        return json({ error: 'Unavailable' }, 503);
      }
    },
  };
}

export default createWorker();

export { ACTIVE_MS, SESSION_MS };
