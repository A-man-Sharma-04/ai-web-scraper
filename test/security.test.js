import test from 'node:test';
import assert from 'node:assert/strict';
import { isBlockedAddress, assertSafeUrl } from '../lib/security.js';
import { createCache } from '../lib/cache.js';
import { createRateLimiter } from '../lib/rateLimit.js';

test('blocks private, loopback and link-local IPv4 addresses', () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.1',
    '169.254.169.254', // cloud metadata endpoint
    '0.0.0.0',
    '100.64.0.1',
    '224.0.0.1',
    '255.255.255.255',
  ]) {
    assert.equal(isBlockedAddress(ip), true, `${ip} should be blocked`);
  }
});

test('allows public IPv4 addresses', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.32.0.1']) {
    assert.equal(isBlockedAddress(ip), false, `${ip} should be allowed`);
  }
});

test('blocks private and mapped IPv6 addresses', () => {
  for (const ip of ['::1', '::', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1']) {
    assert.equal(isBlockedAddress(ip), true, `${ip} should be blocked`);
  }
});

test('allows public IPv6 addresses', () => {
  assert.equal(isBlockedAddress('2606:4700:4700::1111'), false);
  assert.equal(isBlockedAddress('2001:4860:4860::8888'), false);
});

test('rejects non-http protocols and local hostnames', async () => {
  await assert.rejects(() => assertSafeUrl('file:///etc/passwd'), { status: 400 });
  await assert.rejects(() => assertSafeUrl('ftp://example.com/file'), { status: 400 });
  await assert.rejects(() => assertSafeUrl('http://localhost:3001/api/health'), { status: 400 });
  await assert.rejects(() => assertSafeUrl('http://127.0.0.1/'), { status: 400 });
  await assert.rejects(() => assertSafeUrl('http://192.168.0.5/'), { status: 400 });
  await assert.rejects(() => assertSafeUrl('http://metadata.google.internal/'), { status: 400 });
});

test('accepts a literal public IP without DNS lookup', async () => {
  const parsed = await assertSafeUrl('https://8.8.8.8/page');
  assert.equal(parsed.hostname, '8.8.8.8');
});

test('cache stores, expires and evicts oldest entries', async () => {
  const cache = createCache({ maxEntries: 2, ttlMs: 60 });
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1);

  cache.set('c', 3); // evicts 'b', since 'a' was refreshed by the get above
  assert.equal(cache.get('b'), null);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);

  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(cache.get('a'), null, 'entries should expire after the TTL');
});

test('rate limiter allows up to the max then blocks with retry info', () => {
  const check = createRateLimiter({ windowMs: 1000, max: 3 });
  assert.equal(check('ip').allowed, true);
  assert.equal(check('ip').allowed, true);
  assert.equal(check('ip').allowed, true);

  const blocked = check('ip');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);

  // Separate client keys have their own budget.
  assert.equal(check('other').allowed, true);
});
