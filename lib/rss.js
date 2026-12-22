import Parser from "rss-parser";
import { decodeEntities, stripHtml, dedupeByTitle, decodeFeedBody } from "./text.js";

export { decodeEntities, filterObituaries, decodeFeedBody } from "./text.js";

// We do the network ourselves (global fetch + AbortController) and hand the raw
// XML to rss-parser. rss-parser's own `timeout` option only guards socket
// inactivity and doesn't reliably fire on slow-trickle or stalled responses,
// which let a single hung publisher feed stall the whole build until the job's
// hard cap. A real AbortController bounds every feed to FEED_TIMEOUT, body read
// included, so one bad feed can never drag the data build out.
const parser = new Parser();

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";
const FEED_TIMEOUT = 9000;

// Some publishers 403 a datacenter request that claims to be Chrome but welcome
// one that says plainly it is a feed reader: the Guardian started 403ing every
// build's fake-Chrome request between late Oct and mid Dec 2026. Hosts listed
// here get the honest agent; everyone else keeps the browser one, which is what
// works for them today.
// ponytail: a host list, not a retry-with-the-other-agent loop. If the honest
// agent fails too, the build log still says so, and the next step is the
// publisher's API.
const READER_UA = "NEXUS/1.0 (RSS reader; +https://arok.ai/nexus/)";
const READER_UA_HOSTS = ["theguardian.com", "usatoday.com", "hoopshype.com"];

export function userAgentFor(url) {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {}
  return READER_UA_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? READER_UA : UA;
}

// Simple in-memory cache (per process). TTL 10 minutes.
const cache = new Map();
const TTL = 10 * 60 * 1000;

// The abort alone was not enough: on Dec 20 2026 a feed's request never
// settled after its abort fired, so with nothing left to wait on Node exited
// the build with code 13 (unsettled top-level await). Racing the work against
// the timer means the timer itself ends the feed, whatever fetch does.
async function fetchFeed(url, timeout = FEED_TIMEOUT) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.items;
  const ctrl = new AbortController();
  const timedOut = new Promise((_, reject) =>
    ctrl.signal.addEventListener("abort", () => reject(ctrl.signal.reason), { once: true })
  );
  timedOut.catch(() => {}); // an abort while fetch is still listening is not an unhandled rejection
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    return await Promise.race([loadFeed(url, ctrl.signal), timedOut]);
  } catch (e) {
    // A dead or slow feed never breaks the page or stalls the build; but it
    // used to vanish without a trace, so a feed could rot for weeks unnoticed.
    console.warn(`  feed failed: ${url} (${e?.name === "AbortError" ? "timeout" : e?.message || "error"})`);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function loadFeed(url, signal) {
  const res = await fetch(url, {
    signal,
    redirect: "follow",
    headers: {
      // Some publishers return 403/empty to non-browser agents.
      "User-Agent": userAgentFor(url),
      Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
    },
  });
  // A non-2xx used to return [] in silence, so a feed that started 403ing
  // datacenter IPs looked exactly like a feed with no news, which is how a
  // whole topic can go dark unnoticed. Status codes are the cheapest signal
  // there is; log them.
  if (!res.ok) {
    console.warn(`  feed failed: ${url} (HTTP ${res.status})`);
    return [];
  }
  const xml = decodeFeedBody(await res.arrayBuffer(), res.headers.get("content-type"));
  const feed = await parser.parseString(xml);
  const items = (feed.items || []).slice(0, 25).map((it) => ({
    title: decodeEntities(it.title || ""),
    link: it.link || "",
    source: decodeEntities(feed.title || new URL(url).hostname),
    date: it.isoDate || it.pubDate || null,
    summary: decodeEntities(stripHtml(it.contentSnippet || it.content || "")).slice(0, 300),
  }));
  cache.set(url, { at: Date.now(), items });
  return items;
}

// Fetch several feeds in parallel, then interleave them.
//
// Merging everything and sorting by date means a high-cadence publisher fills
// the stored list and the quieter feeds never survive the cut: no amount of
// downstream balancing can recover a source that isn't there. Round-robin takes
// one from each feed in turn so every live feed is represented, then the result
// is sorted for display.
export async function fetchFeeds(urls, limit = 20, timeout = FEED_TIMEOUT) {
  const lists = (await Promise.all(urls.map((u) => fetchFeed(u, timeout)))).map((items) =>
    [...items].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
  );

  const woven = [];
  for (let i = 0; woven.length < limit; i++) {
    let added = false;
    for (const list of lists) {
      if (i < list.length) {
        woven.push(list[i]);
        added = true;
        if (woven.length >= limit) break;
      }
    }
    if (!added) break; // every list exhausted
  }

  return dedupeByTitle(woven).sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
}
