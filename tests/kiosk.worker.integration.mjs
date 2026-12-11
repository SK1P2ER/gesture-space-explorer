import assert from 'node:assert/strict';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { unstable_startWorker } from 'wrangler';
import { readFile } from 'node:fs/promises';

const origin = 'http://localhost:8791';
const issuer = 'https://kiosk-test.cloudflareaccess.com';
const audience = 'kiosk-integration-test';
const get = (token) => ({ 'Cf-Access-Jwt-Assertion': token });
const post = (headers = {}, body) => ({ method: 'POST', body, headers: { Origin: origin, ...headers } });

test('kiosk enrollment, staff authorization, counting, headers and revocation', { timeout: 130_000 }, async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid: 'local-test-key', alg: 'RS256' };
  const sign = async (aud = audience) => new SignJWT({ email: 'staff@example.invalid' })
    .setProtectedHeader({ alg: 'RS256', kid: jwk.kid }).setSubject('local-staff')
    .setIssuer(issuer).setAudience(aud).setExpirationTime('5m').sign(privateKey);
  const token = await sign();
  const worker = await unstable_startWorker({
    config: 'wrangler.kiosk.jsonc',
    entrypoint: 'tests/helpers/kioskTestWorker.mjs',
    bindings: {
      KIOSK_ORIGIN: { type: 'plain_text', value: origin },
      ACCESS_ISSUER: { type: 'plain_text', value: issuer },
      ACCESS_AUD: { type: 'plain_text', value: audience },
      TEST_JWKS: { type: 'plain_text', value: JSON.stringify({ keys: [jwk] }) },
    },
    dev: { persist: false, server: { hostname: 'localhost', port: 8791 } },
  });
  try {
    await worker.ready;
    const headers = JSON.parse(await readFile('vercel.json', 'utf8')).headers.find((entry) => entry.source === '/(.*)').headers;
    const request = (path, init) => worker.fetch(origin + path, init);
    const checkHeaders = (response) => {
      for (const { key, value } of headers) assert.equal(response.headers.get(key), value, key);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    };
    async function count(want) {
      const response = await request('/api/stats', { headers: get(token) });
      assert.equal(response.status, 200);
      checkHeaders(response);
      const stats = await response.json();
      assert.deepEqual(Object.keys(stats).sort(), ['active', 'updatedAt']);
      assert.equal(stats.active, want);
      assert.ok(Number.isFinite(Date.parse(stats.updatedAt)));
    }
    async function enroll(id) {
      const response = await request('/staff/enroll', {
        ...post({ ...get(token), 'Content-Type': 'application/x-www-form-urlencoded' }, `id=${id}`), redirect: 'manual',
      });
      assert.equal(response.status, 303);
      checkHeaders(response);
      const cookies = response.headers.getSetCookie();
      assert.equal(cookies.length, 2);
      assert.match(cookies[0], /HttpOnly/i);
      assert.match(cookies[0], /Secure/i);
      return cookies[0].split(';')[0];
    }

    assert.equal((await request('/')).status, 200);
    for (const path of ['/staff', '/api/stats']) {
      const anonymous = await request(path);
      assert.equal(anonymous.status, 401);
      checkHeaders(anonymous);
    }
    assert.equal((await request('/api/stats', { headers: get(await sign('wrong-audience')) })).status, 401);
    assert.equal((await request('/api/stats', { headers: get(token.replace(/\.[^.]+$/, '.invalid')) })).status, 401);
    const staff = await request('/staff', { headers: get(token) });
    assert.equal(staff.status, 200);
    checkHeaders(staff);
    assert.match(await staff.text(), /Enrolled kiosks active/);
    assert.equal((await request('/api/presence?flags=presence', post())).status, 401);

    const one = await enroll('kiosk-01');
    const two = await enroll('kiosk-02');
    assert.equal((await request('/api/presence', post({ Cookie: one, Origin: 'https://other.invalid' }))).status, 403);
    assert.equal((await request('/api/presence', post({ Cookie: one }, 'unexpected'))).status, 400);
    await count(0);
    const duplicatePings = await Promise.all([1, 2, 3].map(() => request('/api/presence', post({ Cookie: one }))));
    assert.deepEqual(duplicatePings.map((response) => response.status), [204, 204, 204]);
    await count(1);
    assert.equal((await request('/api/presence', post({ Cookie: two }))).status, 204);
    await count(2);

    const revoked = await request('/staff/revoke', {
      ...post({ ...get(token), 'Content-Type': 'application/x-www-form-urlencoded' }, 'id=kiosk-01'), redirect: 'manual',
    });
    assert.equal(revoked.status, 303);
    assert.equal((await request('/api/presence', post({ Cookie: one }))).status, 401);
    await count(1);

    if (process.env.GSE_TEST_EXPIRY === '1') {
      await new Promise((resolve) => setTimeout(resolve, 92_000));
      await count(0);
      assert.equal((await request('/api/presence', post({ Cookie: two }))).status, 204);
      await count(1);
    }
  } finally {
    await worker.dispose();
  }
});
