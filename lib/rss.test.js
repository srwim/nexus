// A feed must always settle within its timeout, even when fetch or the body
// read never answers. On Dec 20 2026 one foreign feed did exactly that: the
// abort fired, nothing settled, and Node exited the build with code 13
// (unsettled top-level await), failing the deploy.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fetchFeeds, userAgentFor } from "./rss.js";

const realFetch = globalThis.fetch;
const realWarn = console.warn;
afterEach(() => {
  globalThis.fetch = realFetch;
  console.warn = realWarn;
});

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>Good</title>
<item><title>Live story</title><link>https://good.example/1</link><pubDate>Sun, 20 Dec 2026 12:00:00 GMT</pubDate></item>
</channel></rss>`;

test("a body that never arrives times out instead of hanging the build", async () => {
  const warnings = [];
  console.warn = (...a) => warnings.push(a.join(" "));
  globalThis.fetch = async (url) =>
    url.includes("stuck")
      ? // Headers arrive, the body never does, and abort doesn't end it.
        { ok: true, status: 200, headers: new Headers(), arrayBuffer: () => new Promise(() => {}) }
      : new Response(RSS);

  const t0 = Date.now();
  const items = await fetchFeeds(["https://stuck.example/feed", "https://good.example/feed"], 10, 50);
  assert.ok(Date.now() - t0 < 2000, "bounded by the timeout");
  assert.deepEqual(items.map((i) => i.title), ["Live story"], "the healthy feed still counts");
  assert.ok(warnings.some((w) => w.includes("stuck.example") && w.includes("timeout")), "the stuck feed is logged");
});

test("a fetch that never answers at all also times out", async () => {
  console.warn = () => {};
  globalThis.fetch = () => new Promise(() => {}); // ignores the abort signal
  assert.deepEqual(await fetchFeeds(["https://stuck.example/feed"], 10, 50), []);
});

test("the Guardian and the USA Today network get the honest feed-reader agent", async () => {
  assert.match(userAgentFor("https://www.theguardian.com/world/rss"), /^NEXUS\//);
  assert.match(userAgentFor("https://golfweek.usatoday.com/feed/"), /^NEXUS\//);
  assert.match(userAgentFor("https://hoopshype.com/feed/"), /^NEXUS\//);
  // Every other publisher keeps the browser agent that works for it today.
  assert.match(userAgentFor("https://feeds.bbci.co.uk/news/world/rss.xml"), /Chrome/);
  assert.match(userAgentFor("https://notguardian.com/rss"), /Chrome/, "a lookalike host is not the Guardian");
  assert.match(userAgentFor("not a url"), /Chrome/);

  const seen = [];
  globalThis.fetch = async (url, opts) => (seen.push([url, opts.headers["User-Agent"]]), new Response(RSS));
  await fetchFeeds(["https://www.theguardian.com/uk/rss"], 5);
  assert.match(seen[0][1], /^NEXUS\//, "the agent actually goes out on the request");
});
