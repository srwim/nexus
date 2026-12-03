// The one-line "Digest" above the news: the three top-ranked stories from US
// Politics, US National and World. Foreign Reporting and Local are never
// eligible: a machine-translated local story is not a headline for the day.
//
// Picks walk the eligible sections rank by rank (every section's #1, then every
// #2), and sections arrive sorted by the reader's ratings, so the result is the
// highest-ranked stories with no single section hogging the line.
export const TEASER_TOPICS = ["politics", "usnews", "world"];

export function buildTeaser(sections, count = 3) {
  const lists = (sections || [])
    .filter((s) => s.type !== "weather" && TEASER_TOPICS.includes(s.key))
    .map((s) => (s.items || []).filter((it) => it?.title));
  const picks = [];
  const depth = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < depth && picks.length < count; i++) {
    for (const list of lists) {
      const item = list[i];
      if (!item || picks.some((p) => sameStory(p.raw, item.title))) continue;
      picks.push({ raw: item.title, title: cleanHeadline(item.title), link: item.link || "" });
      if (picks.length >= count) break;
    }
  }
  return picks.map(({ title, link }) => ({ title, link }));
}

// Dedupe by story, not URL: NPR and CBS both leading with the same Senate win
// are one story. Two titles are the same story when they share 3 or more
// capitalized words (names, places, institutions).
// ponytail: a cheap proper-noun heuristic; lib/text.js makeDeduper is the
// heavier option if this ever lets a pair through.
const STOP = new Set("a an and as at but by for from in into is it of on or the to with after over says new".split(" "));
function capWords(title) {
  return new Set(
    String(title || "")
      .split(/[^\p{L}\p{N}'’.-]+/u)
      .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
      .filter((w) => /^\p{Lu}/u.test(w) && !STOP.has(w.toLowerCase()))
      .map((w) => w.toLowerCase().replace(/[’']s$/, ""))
  );
}
export function sameStory(a, b) {
  const wa = capWords(a);
  let shared = 0;
  for (const w of capWords(b)) if (wa.has(w) && ++shared >= 3) return true;
  return false;
}

// The full headline: drop a trailing " - Publisher" tail, and only past `max`
// characters cut at a word boundary with an ellipsis. Never cut at the first
// sentence break: that is what turned "Colom wins Mississippi Senate race" into
// "Colom wins Mississippi Senate race. And." An ellipsis says plainly that the
// line continues; an invented full stop claims it doesn't.
export function cleanHeadline(title, max = 90) {
  let t = String(title || "").replace(/\s+/g, " ").trim();
  t = t.replace(/\s[-–|]\s[^-–|]{2,40}$/, ""); // strip " - Publisher" style tail
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1).replace(/\s+\S*$/, ""); // last whole word within the cap
  return `${(cut || t.slice(0, max)).replace(/[\s,;:–-]+$/, "")}…`;
}
