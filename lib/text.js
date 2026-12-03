// Dependency-free text helpers shared by server scripts and the browser.

const NAMED_ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  ndash: "–", mdash: ";", hellip: "…", copy: "©",
  reg: "®", trade: "™", deg: "°", eacute: "é",
};

// Some feeds double-encode entities ("Birdfy&#8217;s"). Decode numeric and
// common named entities so titles display correctly everywhere.
export function decodeEntities(s) {
  return String(s || "")
    .replace(/&#(\d+);/g, (_, n) => safeCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => safeCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => NAMED_ENTITIES[name.toLowerCase()] ?? m);
}

function safeCodePoint(n) {
  try {
    return String.fromCodePoint(n);
  } catch {
    return "";
  }
}

export function stripHtml(s) {
  return String(s || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

// Obituaries and death notices dominate local Google News results; filter
// them out of local coverage (national outlets covering a death still pass).
const OBIT_RE = /\bobituar(y|ies)\b|\bdeath notices?\b|\bin memoriam\b|\bfuneral (home|services?|notice)\b/i;

export function filterObituaries(items) {
  return items.filter((it) => !OBIT_RE.test(`${it.title} ${it.summary || ""} ${it.source || ""}`));
}

// Drop items older than `days`. Local news needs this because a city-scoped
// query asked for N results returns the N most recent EVER: so a town with
// little coverage backfills the list with two-week-old stories rather than
// returning fewer. Showing three fresh items beats ten stale ones.
// Undated items are dropped: unverifiable age fails closed in a news product.
// `keepUndated` decides what an unparseable date means.
//
// For US feeds, no readable date means something is wrong and dropping the item
// is right. For foreign-language feeds it means the publisher writes dates in
// its own language: Youm7 stamps items "الخميس، 20 أغسطس 2026", which
// Date.parse cannot read: and treating that as stale deletes the entire
// country. Undated items are kept but sort last, since we genuinely don't know
// when they ran.
export function filterStale(items, days = 4, now = Date.now(), { keepUndated = false } = {}) {
  const cutoff = now - days * 86400000;
  return (items || []).filter((it) => {
    const t = Date.parse(it?.date ?? "");
    if (!Number.isFinite(t)) return keepUndated;
    return t >= cutoff;
  });
}

// Fingerprint a headline for cross-source de-duplication. The same wire story
// (AP/Reuters) republished by many outlets arrives as "Headline - KSL",
// "Headline | The Tribune", etc.: so strip a trailing spaced "- Source" /
// "| Source" segment, then drop punctuation and spacing so those collapse to
// one key. Distinct headlines still produce distinct keys.
// Unicode letters and numbers, not [a-z0-9]. Foreign Reporting carries Arabic,
// Japanese, Chinese and Korean headlines, and an ASCII-only key reduces every
// one of them to "": which the de-duplicator reads as "already seen" and drops
// the entire section after the first story. It also keeps accents, so Spanish
// and Portuguese headlines stop colliding on their stripped forms.
export function titleKey(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/\s+[|–;-]\s+.+$/, "") // remove trailing " - Source" style suffix
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .slice(0, 100);
}

// Significant words of a headline (drop tiny/stop words) for overlap scoring.
const STOP = new Set([
  "the", "a", "an", "of", "to", "in", "on", "for", "and", "with", "as", "at",
  "by", "from", "is", "are", "be", "was", "were", "its", "his", "her", "their",
  "new", "says", "say", "said", "after", "over", "amid", "will", "how", "what",
  "why", "who", "amp",
]);

function sigWords(title) {
  return new Set(
    String(title || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N} ]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
  );
}

// Jaccard overlap of two significant-word sets (0–1).
function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}

// Distinctive tokens of a headline (from ORIGINAL casing): acronyms (US, NATO),
// mid-headline proper nouns (Saudi, Arabia), and numbers/years. Two stories
// about the same event tend to share several of these even when the phrasing
// differs. Used as a stronger same-event signal than raw word overlap.
function distinctiveTokens(title) {
  const toks = String(title || "").split(/[^A-Za-z0-9]+/).filter(Boolean);
  const out = new Set();
  toks.forEach((w, idx) => {
    if (/^\d{2,}$/.test(w)) out.add(w.toLowerCase()); // numbers (years, counts)
    else if (/^[A-Z]{2,5}$/.test(w)) out.add(w.toLowerCase()); // acronyms, any position
    else if (idx > 0 && w.length > 2 && /^[A-Z][a-z]/.test(w)) out.add(w.toLowerCase()); // proper nouns
  });
  return out;
}

function sharedCount(a, b) {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}

const NEAR = 0.5; // lower bound for the proper-noun-assisted match

// Fingerprint of a story's summary/body. The same wire story (AP/Reuters)
// republished by different outlets keeps the same body text even when the
// headline is rewritten: so an identical body prefix is a strong duplicate
// signal that headlines alone miss. Only used when the summary is substantial,
// to avoid collapsing items that share a short boilerplate blurb.
// Use a FIXED-length prefix (not a fraction of the summary) so the same body
// text matches even when outlets truncate the blurb to different lengths.
function summaryKey(summary) {
  const t = String(summary || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return t.length >= 80 ? t.slice(0, 80) : "";
}

// De-duplicate a list of {title,...} items, keeping the first (newest, once
// sorted) occurrence. Two passes: (1) exact fingerprint match: same wire story
// from different outlets; (2) high word overlap: the same event written up
// with slightly different headlines (e.g. one adds a word like "MAGA"). The
// threshold is deliberately high so genuinely distinct stories are kept.
// A stateful de-duplicator. Call keep(item) with each {title, summary} in
// priority order; it returns true the first time a story is seen and false for
// later duplicates. Reuse ONE instance across multiple sections to stop the same
// story appearing in more than one (e.g. a TechCrunch AI story in both Tech and
// AI), or across a single list for ordinary de-duplication. Duplicates are
// caught by (1) identical body text: same wire story, any headline; (2) exact
// title fingerprint; (3) high title overlap; (4) solid overlap + shared proper
// nouns.
export function makeDeduper(threshold = 0.8) {
  const keys = new Set();
  const summaries = new Set();
  const kept = []; // { words, dist } per surviving headline
  return function keep(item) {
    const title = typeof item === "string" ? item : item?.title;
    const summary = typeof item === "string" ? "" : item?.summary;

    const sk = summaryKey(summary);
    if (sk && summaries.has(sk)) return false; // same wire-story body

    const key = titleKey(title);
    if (!key || keys.has(key)) return false;
    const ws = sigWords(title);
    const dt = distinctiveTokens(title);
    const dup = kept.some((prev) => {
      const ov = overlap(ws, prev.words);
      if (ov >= threshold) return true; // clearly the same wording
      // Same event, different phrasing: solid overlap AND 2+ shared proper nouns.
      return ov >= NEAR && sharedCount(dt, prev.dist) >= 2;
    });
    if (dup) return false;

    keys.add(key);
    if (sk) summaries.add(sk);
    kept.push({ words: ws, dist: dt });
    return true;
  };
}

export function dedupeByTitle(items, threshold = 0.8) {
  const keep = makeDeduper(threshold);
  return items.filter((it) => keep(it));
}

// Decode the feed body using the encoding it was actually sent in.
//
// res.text() always assumes UTF-8. Plenty of publishers still ship ISO-8859-1:
// Folha de S.Paulo's rss091.xml does, and every accented byte in it came out as
// U+FFFD, so "Proposta que prevê código" reached the page as "Proposta que
// prev? c?digo". Worse than ugly, it is lossy: the replacement character is
// unrecoverable, so the translator was being handed text with holes in it.
//
// Strict UTF-8 first, because text that decodes cleanly as UTF-8 is essentially
// never accidentally valid; a single invalid byte throws and we fall back to the
// declared legacy encoding. windows-1252 is the default fallback rather than
// ISO-8859-1: it is a superset, so it also covers the smart quotes publishers
// mislabel as Latin-1.
// windows-1252 differs from Latin-1 only in 0x80-0x9F (smart quotes, dashes, euro).
// Done by hand: Node 20.20's TextDecoder("windows-1252") decodes as Latin-1.
const CP1252 = "\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f" +
  "\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178";
function decode1252(bytes) {
  let out = "";
  for (const b of bytes) out += b >= 0x80 && b < 0xa0 ? CP1252[b - 0x80] : String.fromCharCode(b);
  return out;
}
// Labels the WHATWG Encoding standard (and every browser) reads as windows-1252.
const IS_1252 = /^(windows-1252|cp1252|x-cp1252|iso[-_]?8859-1|iso8859-1|latin-?1|l1|us-ascii|ascii|ansi_x3\.4-1968)$/i;

export function decodeFeedBody(buffer, contentType = "") {
  const bytes = new Uint8Array(buffer);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Not UTF-8. Believe the Content-Type header, then the XML declaration.
    const head = decode1252(bytes.subarray(0, 1024));
    const declared =
      /charset=['"]?([\w.-]+)/i.exec(contentType || "")?.[1] ||
      /encoding=['"]([\w.-]+)['"]/i.exec(head)?.[1] ||
      "windows-1252";
    if (IS_1252.test(declared)) return decode1252(bytes);
    try {
      return new TextDecoder(declared).decode(bytes);
    } catch {
      // An encoding label Node doesn't know. windows-1252 maps every byte to
      // something, so this always produces a string rather than throwing.
      return decode1252(bytes);
    }
  }
}

const squashName = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

// Cut to `max` characters on a word boundary, ending in "…".
export function capWords(s, max) {
  const str = String(s || "").trim();
  if (str.length <= max) return str;
  const cut = str.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, "")}…`;
}

// A headline without the outlet tag some feeds append: " | Formula 1" (pipes are
// section or outlet tags, almost never headline text) or " - MaxPreps" when the
// tail is the outlet itself. A tail that isn't the outlet stays: it may be the story.
export function displayTitle(title, outlet = "", host = "") {
  let t = String(title || "").trim();
  t = t.replace(/^(.{20,}?)\s+\|\s+[^|]{1,40}$/, "$1");
  const m = /^(.{20,}?)\s+[-–—]\s+([^-–—]{1,60})$/.exec(t);
  if (m) {
    const tail = squashName(m[2]);
    const root = squashName(String(host).split(".").slice(-2, -1)[0] || "");
    if (host === "news.google.com" || tail === squashName(outlet) || (root && tail.startsWith(root))) t = m[1];
  }
  return t;
}

// A blurb without feed boilerplate, capped for the email.
export function cleanBlurb(summary, title = "", max = 160) {
  let s = String(summary || "").replace(/\s+/g, " ").trim();
  s = s.replace(/\s*The post .{0,240}? appeared first on [^.]{1,60}\.?$/i, "");
  s = s.replace(/\s*Read more(?: (?:on|at) [^→»]{1,40})?\s*[→»]?$/i, "");
  s = s.replace(/\s*\[\s*(?:\.\.\.|…)\s*\]$/, "");
  // "The article <headline> appeared first on The Decoder", often cut mid-headline by the ingest cap.
  const i = s.lastIndexOf("The article ");
  if (i > 0 && squashName(title).startsWith(squashName(s.slice(i + 12)).slice(0, 12))) s = s.slice(0, i).trim();
  return capWords(s, max);
}

// Listing, schedule and directory pages that a town-name search returns as "news".
const LOCAL_JUNK = ["maxpreps", "realtor", "zillow", "redfin", "homes", "trulia", "yelp", "apartments", "loopnet",
  "niche", "tripadvisor", "yellowpages", "mapquest", "facebook", "instagram"];
export function isLocalJunk(item, outlet = "") {
  const name = squashName(outlet).replace(/com$/, "");
  let host = "";
  try { host = new URL(item?.link || "").hostname.replace(/^www\./, ""); } catch {}
  const root = squashName(host.split(".").slice(-2, -1)[0] || "");
  return LOCAL_JUNK.some((j) => name === j || root === j);
}
