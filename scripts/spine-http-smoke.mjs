import assert from 'node:assert/strict';

// Read-only smoke test of the local Docker installation. No external API calls.
const base = new URL('http://127.0.0.1:8080');
let passed = 0;

async function get(path, status, contentType) {
  const url = new URL(path, base);
  assert.equal(url.origin, base.origin, 'Smoke test must stay on loopback');
  const response = await fetch(url, {
    redirect: 'manual',
    headers: { Accept: contentType === 'json' ? 'application/json' : '*/*' },
    signal: AbortSignal.timeout(10_000),
  });
  const type = response.headers.get('content-type') ?? '';
  assert.equal(response.status, status, `${path}: HTTP status`);
  if (contentType === 'json') assert.match(type, /application\/json/i, `${path}: content type`);
  if (contentType === 'html') assert.match(type, /text\/html/i, `${path}: content type`);
  if (contentType === 'js') assert.match(type, /(?:java|ecma)script/i, `${path}: content type`);
  return response;
}

async function check(label, run) {
  await run();
  passed += 1;
  console.log(`PASS ${label}`);
}

async function main() {
  let entry;
  await check('Laravel health', async () => {
    await (await get('/up', 200, 'html')).text();
  });
  await check('SPA entry point', async () => {
    const html = await (await get('/', 200, 'html')).text();
    assert.match(html, /id=["']root["']/);
    entry = html.match(/\bsrc=["'](\/assets\/[^"']+\.js)["']/)?.[1];
    assert.ok(entry, 'Built JavaScript entry missing');
  });
  await check('SPA direct route', async () => {
    const html = await (await get('/library', 200, 'html')).text();
    assert.ok(html.includes(entry), 'Direct route returned a different entry');
  });
  await check('JavaScript asset and immutable cache', async () => {
    const response = await get(entry, 200, 'js');
    assert.match(response.headers.get('cache-control') ?? '', /\bimmutable\b/i);
    assert.ok((await response.text()).length > 0);
  });
  await check('Missing asset is not an SPA success', async () => {
    await (await get('/assets/spine-smoke-nonexistent.js', 404)).text();
  });
  await check('Local catalogue and pagination contract', async () => {
    const response = await get('/api/v1/catalogue/local-search?limit=1&offset=0', 200, 'json');
    const { data, meta } = await response.json();
    assert.ok(Array.isArray(data));
    assert.ok(data.length <= 1);
    assert.equal(meta.source, 'local');
    assert.equal(meta.partial, true);
    assert.equal(meta.limit, 1);
    assert.equal(meta.offset, 0);
    assert.ok(Number.isInteger(meta.total) && meta.total >= data.length);
    if (data.length) {
      assert.equal(typeof data[0].id, 'string');
      assert.equal(typeof data[0].title, 'string');
    }
  });
  await check('Invalid catalogue limit rejected', async () => {
    const response = await get('/api/v1/catalogue/local-search?limit=0', 422, 'json');
    const body = await response.json();
    assert.ok(body.errors?.limit);
  });
  await check('Guest profile protected', async () => {
    await (await get('/api/v1/auth/me', 401, 'json')).json();
  });
  await check('Unknown API route is JSON 404', async () => {
    await (await get('/api/v1/spine-smoke-nonexistent', 404, 'json')).json();
  });
  console.log(`\n${passed}/9 smoke checks passed.`);
}

main().catch(error => {
  console.error(`FAIL after ${passed}/9 checks: ${error.message}`);
  process.exitCode = 1;
});
