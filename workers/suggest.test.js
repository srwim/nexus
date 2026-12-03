// Reader suggestions: the /suggest endpoint and the once-a-day digest, through
// the worker's real fetch() and scheduled() entry points, with KV in memory and
// Resend stubbed.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import worker, { sendSuggestionDigest, suggestionEmail, suggestionKey } from "./local-news-proxy.js";

function memoryKV() {
  const m = new Map();
  return {
    m,
    async get(k, type) { const v = m.get(k); return v == null ? null : type === "json" ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, String(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = "", limit = 1000 } = {}) {
      const keys = [...m.keys()].filter((k) => k.startsWith(prefix)).slice(0, limit).map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
}

let env, sent;
const realFetch = globalThis.fetch;
beforeEach(() => {
  env = { SUGGESTIONS: memoryKV(), RESEND_API_KEY: "re_test", SUGGEST_TO: "owner@example.com" };
  sent = [];
  globalThis.fetch = async (url, init = {}) => {
    sent.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: "em_1" }), { status: 200 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const post = (body, ip = "203.0.113.7") =>
  worker.fetch(new Request("https://w.example/suggest", {
    method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip }, body: JSON.stringify(body),
  }), env);
const pending = () => [...env.SUGGESTIONS.m.keys()].filter((k) => k.startsWith("s:"));

test("a feed, a country and a source are each stored once; the same thing asked again is counted", async () => {
  assert.equal((await post({ kind: "feed", value: "https://www.lemonde.fr/rss/une.xml", note: "Best French front page" })).status, 200);
  assert.equal((await post({ kind: "feed", value: "http://lemonde.fr/rss/une.xml/" })).status, 200, "same feed, typed differently");
  await post({ kind: "country", value: "Kenya" });
  await post({ kind: "source", value: "  The   Economist " });
  await post({ kind: "source", value: "the economist", note: "Weekly but worth it" });
  assert.equal(pending().length, 3);
  const eco = [...env.SUGGESTIONS.m.entries()].map(([, v]) => JSON.parse(v)).find((x) => x.kind === "source");
  assert.equal(eco.value, "The Economist");
  assert.equal(eco.count, 2);
  assert.deepEqual(eco.notes, ["Weekly but worth it"]);
  assert.equal(suggestionKey("feed", "https://www.a.com/rss/"), suggestionKey("feed", "http://a.com/rss"));
});

test("bad input is refused with a reason; the honeypot gets a quiet success and nothing is kept", async () => {
  const reason = async (b) => (await (await post(b)).json()).error;
  assert.match(await reason({ kind: "feed", value: "lemonde dot fr" }), /full address/);
  assert.match(await reason({ kind: "feed", value: "javascript:alert(1)" }), /full address/);
  assert.match(await reason({ kind: "weather", value: "x" }), /feed, a country or a source/);
  assert.match(await reason({ kind: "source", value: "<script>" }), /Leave out/);
  assert.match(await reason({ kind: "source", value: " " }), /what to add/);
  const bot = await post({ kind: "source", value: "Buy pills", website: "http://spam.example" });
  assert.equal(bot.status, 200);
  assert.equal(pending().length, 0);
});

test("ten a day from one address, then a polite no; other readers are unaffected", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await post({ kind: "source", value: `Outlet ${i}` })).status, 200);
  assert.equal((await post({ kind: "source", value: "Outlet 11" })).status, 429);
  assert.equal((await post({ kind: "source", value: "Outlet 11" }, "198.51.100.2")).status, 200);
  assert.ok(![...env.SUGGESTIONS.m.keys()].some((k) => k.includes("203.0.113.7")), "no raw IP is stored");
});

test("without the KV binding the box says it isn't open", async () => {
  delete env.SUGGESTIONS;
  const r = await post({ kind: "source", value: "Reuters" });
  assert.equal(r.status, 503);
});

test("the digest goes out at most once a day, after 8 AM Denver, then the box is empty", async () => {
  await post({ kind: "feed", value: "https://feeds.bbci.co.uk/news/world/rss.xml" });
  await post({ kind: "country", value: "Kenya", note: "East Africa is missing" });
  await post({ kind: "country", value: "Kenya" });
  await post({ kind: "source", value: "Reuters" });

  assert.match(await sendSuggestionDigest(env, new Date("2026-11-25T14:45:00Z")), /before 8 AM/, "7:45 AM Denver");
  assert.equal(await sendSuggestionDigest(env, new Date("2026-11-25T15:15:00Z")), "sent 3", "8:15 AM Denver");
  assert.equal(sent.length, 1);
  const mail = sent[0];
  assert.equal(mail.url, "https://api.resend.com/emails");
  assert.equal(mail.headers["Idempotency-Key"], "nexus-suggestions-2026-11-25");
  assert.deepEqual(mail.body.to, ["owner@example.com"]);
  assert.equal(mail.body.subject, "NEXUS suggestions: 1 feed, 1 country, 1 source");
  assert.match(mail.body.text, /COUNTRIES\n- Kenya \(asked 2 times\)\n    "East Africa is missing"/);
  assert.equal(pending().length, 0, "sent suggestions are cleared");

  await post({ kind: "source", value: "AP" });
  assert.match(await sendSuggestionDigest(env, new Date("2026-11-25T20:15:00Z")), /already sent today/);
  assert.equal(sent.length, 1);
  assert.equal(await sendSuggestionDigest(env, new Date("2026-11-26T15:15:00Z")), "sent 1", "the next day");
});

test("no suggestions, no email; a failed send keeps them for the next firing", async () => {
  assert.match(await sendSuggestionDigest(env, new Date("2026-11-25T15:15:00Z")), /nothing waiting/);
  assert.equal(sent.length, 0);
  await post({ kind: "source", value: "Reuters" });
  globalThis.fetch = async () => new Response("down", { status: 500 });
  assert.match(await sendSuggestionDigest(env, new Date("2026-11-25T15:15:00Z")), /failed/);
  assert.equal(pending().length, 1);
});

test("the email escapes what readers typed and links only feeds", () => {
  const { html } = suggestionEmail([
    { kind: "feed", value: "https://a.example/rss?x=1&y=2", notes: [], count: 1 },
    { kind: "source", value: 'Ben & Jerry "News"', notes: ["5 > 4"], count: 1 },
  ], "2026-11-25");
  assert.match(html, /href="https:\/\/a\.example\/rss\?x=1&amp;y=2"/);
  assert.match(html, /Ben &amp; Jerry &quot;News&quot;/);
  assert.match(html, /5 &gt; 4/);
  assert.equal((html.match(/<a /g) || []).length, 1);
});

test("the cron sends the digest alongside its other jobs", async () => {
  await post({ kind: "source", value: "Reuters" });
  const waits = [];
  await worker.scheduled({ scheduledTime: Date.parse("2026-11-25T15:15:00Z"), cron: "15,45 * * * *" }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.ok(sent.some((c) => c.url === "https://api.resend.com/emails" && /NEXUS suggestions/.test(c.body.subject)));
});
