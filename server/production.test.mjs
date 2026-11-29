import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createProductionServer } from "./production.mjs";

test("production HTTP server with simulated MusicBrainz", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "rotation-test-"));
  await mkdir(join(root, "assets"));
  await writeFile(join(root, "index.html"), "<!doctype html><title>Rotation</title>");
  await writeFile(join(root, "assets", "index-abcdefgh.js"), "export {};");
  const originalFetch = globalThis.fetch;
  const originalContact = process.env.ROTATION_CONTACT;
  process.env.ROTATION_CONTACT = "rotation@example.test";
  let upstreamCalls = 0;
  let recovered = false;
  globalThis.fetch = async (url, options) => {
    upstreamCalls++;
    const query = new URL(url).searchParams.get("query");
    if (query === "temporary" && !recovered) {
      recovered = true;
      return Response.json({}, { status: 503, headers: { "Retry-After": "0" } });
    }
    if (query === "bad") return Response.json({}, { status: 400 });
    if (query === "long-cooldown") return Response.json({}, { status: 503, headers: { "Retry-After": "60" } });
    assert.equal(new URL(url).hostname, "musicbrainz.org");
    assert.match(options.headers["User-Agent"], /Rotation.*rotation@example.test/);
    return Response.json({ count: 0, "release-groups": [] });
  };
  const server = createProductionServer(root);
  t.after(async () => {
    globalThis.fetch = originalFetch;
    if (originalContact === undefined) delete process.env.ROTATION_CONTACT;
    else process.env.ROTATION_CONTACT = originalContact;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  const html = { headers: { Accept: "text/html" } };
  await t.test("health endpoint", async () => {
    const response = await originalFetch(`${base}/healthz`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
  });
  await t.test("SPA root and direct routes", async () => {
    for (const route of ["/", "/library", "/albums/example"]) {
      const response = await originalFetch(base + route, html);
      assert.equal(response.status, 200);
      assert.match(await response.text(), /Rotation/);
    }
  });
  await t.test("serves assets with correct type and cache", async () => {
    const response = await originalFetch(`${base}/assets/index-abcdefgh.js`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /javascript/);
    assert.match(response.headers.get("cache-control"), /immutable/);
    assert.equal(await response.text(), "export {};");
  });
  await t.test("unknown API and asset requests are not HTML", async () => {
    for (const route of ["/api/unknown", "/api/musicbrainz/unknown", "/assets/missing.js", "/.env"]) {
      const response = await originalFetch(base + route, html);
      assert.equal(response.status, 404);
      assert.match(response.headers.get("content-type"), /json/);
      await response.json();
    }
  });
  await t.test("validates method and parameters", async () => {
    assert.equal((await originalFetch(`${base}/api/musicbrainz/release-group`)).status, 400);
    assert.equal((await originalFetch(`${base}/api/musicbrainz/release-group`, { method: "POST" })).status, 405);
    assert.equal(upstreamCalls, 0);
  });
  await t.test("coalesces repeated requests via the shared queue and cache", async () => {
    const url = `${base}/api/musicbrainz/release-group?query=radiohead&offset=0`;
    const responses = await Promise.all([originalFetch(url), originalFetch(url)]);
    for (const response of responses) {
      assert.equal(response.status, 200);
      assert.equal((await response.json()).count, 0);
    }
    assert.equal(upstreamCalls, 1);
    assert.equal((await originalFetch(url)).status, 200);
    assert.equal(upstreamCalls, 1);
  });
  await t.test("retries a transient 503 once, then caches the success", async () => {
    const before = upstreamCalls;
    const start = Date.now();
    const url = `${base}/api/musicbrainz/release-group?query=temporary`;
    assert.equal((await originalFetch(url)).status, 200);
    assert.equal(upstreamCalls - before, 2);
    assert.ok(Date.now() - start >= 2000);
    assert.equal((await originalFetch(url)).status, 200);
    assert.equal(upstreamCalls - before, 2);
  });
  await t.test("does not retry a permanent 400", async () => {
    const before = upstreamCalls;
    assert.equal((await originalFetch(`${base}/api/musicbrainz/release-group?query=bad`)).status, 400);
    assert.equal(upstreamCalls - before, 1);
  });
  await t.test("honors a long Retry-After and prevents new upstream requests", async () => {
    const before = upstreamCalls;
    const response = await originalFetch(`${base}/api/musicbrainz/release-group?query=long-cooldown`);
    assert.equal(response.status, 503);
    assert.ok(Number(response.headers.get("retry-after")) >= 55);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(upstreamCalls - before, 1);
    assert.equal((await originalFetch(`${base}/api/musicbrainz/release-group?query=another`)).status, 503);
    assert.equal(upstreamCalls - before, 1);
  });
});
