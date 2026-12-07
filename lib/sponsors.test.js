import { test } from "node:test";
import assert from "node:assert/strict";
import { selectSponsors, mergeSponsors, describeSponsors, safeUrl, PLACEMENTS } from "./sponsors.js";

const house = {
  id: "sol-tek",
  house: true,
  placements: ["top", "primary", "footer"],
  title: "Sol-Tek",
  linkText: "sol-tek.us",
  url: "https://sol-tek.us/",
};
const data = (campaigns) => ({ house: "sol-tek", campaigns });
const paid = (id, over = {}) => ({
  id,
  placements: ["primary"],
  title: `${id} headline`,
  url: `https://${id}.example/`,
  ...over,
});

// ── the house ad ─────────────────────────────────────────────────────────────

test("an unsold placement runs the house ad, but only one of primary/footer", () => {
  const s = selectSponsors(data([house]), "2026-09-01");
  assert.equal(s.top.title, "Sol-Tek");
  assert.equal(s.primary.title, "Sol-Tek", "primary is preferred");
  assert.equal(s.primary.house, true);
  assert.equal(s.footer, null, "never both primary and footer");
});

test("with primary sold, the house ad drops to the footer", () => {
  const s = selectSponsors(data([house, paid("acme")]), "2026-09-01");
  assert.equal(s.footer.title, "Sol-Tek");
});

test("with both sold, the house ad runs in neither", () => {
  const s = selectSponsors(data([house, paid("acme", { placements: ["primary", "footer"] })]), "2026-09-01");
  assert.equal(s.primary.title, "acme headline");
  assert.equal(s.footer.title, "acme headline");
});

test("a sold placement displaces the house ad, and only that placement", () => {
  const s = selectSponsors(data([house, paid("acme")]), "2026-09-01");
  assert.equal(s.primary.title, "acme headline");
  assert.equal(s.primary.house, false);
  assert.equal(s.top.title, "Sol-Tek", "top was not sold, so the house ad still runs");
  assert.equal(s.footer.title, "Sol-Tek");
});

test("a draft campaign never reaches the newsletter", () => {
  const s = selectSponsors(data([house, paid("acme", { draft: true })]), "2026-09-01");
  assert.equal(s.primary.title, "Sol-Tek", "the draft is ignored and the house ad runs");
});

test("a house ad with no title yields nothing rather than an empty box", () => {
  const s = selectSponsors(data([{ ...house, title: "" }]), "2026-09-01");
  assert.equal(s.top, null);
  assert.equal(s.primary, null);
});

// ── scheduling ───────────────────────────────────────────────────────────────

test("a campaign runs on its start and end dates and not outside them", () => {
  const d = data([house, paid("acme", { start: "2026-09-10", end: "2026-09-12" })]);
  assert.equal(selectSponsors(d, "2026-09-09").primary.title, "Sol-Tek", "not yet");
  assert.equal(selectSponsors(d, "2026-09-10").primary.title, "acme headline", "first day, inclusive");
  assert.equal(selectSponsors(d, "2026-09-12").primary.title, "acme headline", "last day, inclusive");
  assert.equal(selectSponsors(d, "2026-09-13").primary.title, "Sol-Tek", "expired");
});

test("a campaign with no dates is always on", () => {
  const d = data([house, paid("acme")]);
  assert.equal(selectSponsors(d, "2027-01-01").primary.title, "acme headline");
});

test("an open-ended campaign honours the bound it does have", () => {
  const d = data([house, paid("acme", { start: "2026-09-10" })]);
  assert.equal(selectSponsors(d, "2026-09-09").primary.title, "Sol-Tek");
  assert.equal(selectSponsors(d, "2030-01-01").primary.title, "acme headline");
});

// ── rotation ─────────────────────────────────────────────────────────────────

test("two sponsors on one placement alternate by day instead of one taking the run", () => {
  const d = data([house, paid("acme"), paid("globex")]);
  const seen = new Set();
  for (const day of ["2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04"]) {
    seen.add(selectSponsors(d, day).primary.id);
  }
  assert.deepEqual([...seen].sort(), ["acme", "globex"], "both ran across four days");
});

test("the pick is stable within a single day", () => {
  const d = data([house, paid("acme"), paid("globex")]);
  const a = selectSponsors(d, "2026-09-01").primary.id;
  const b = selectSponsors(d, "2026-09-01").primary.id;
  assert.equal(a, b, "two renders of the same day's email must not disagree");
});

// ── link tagging ─────────────────────────────────────────────────────────────

test("sponsor links carry attribution the sponsor can verify themselves", () => {
  const u = new URL(selectSponsors(data([house, paid("acme")]), "2026-09-01").primary.url);
  assert.equal(u.searchParams.get("utm_source"), "nexus");
  assert.equal(u.searchParams.get("utm_medium"), "email");
  assert.equal(u.searchParams.get("utm_campaign"), "acme");
  assert.equal(u.searchParams.get("utm_content"), "primary");
});

test("tagging preserves a link that already has query parameters", () => {
  const c = paid("acme", { url: "https://acme.example/landing?ref=x" });
  const u = new URL(selectSponsors(data([house, c]), "2026-09-01").primary.url);
  assert.equal(u.searchParams.get("ref"), "x", "the sponsor's own parameters survive");
  assert.equal(u.searchParams.get("utm_campaign"), "acme");
});

test("the same campaign is tagged per placement, so slots are distinguishable", () => {
  const c = paid("acme", { placements: ["top", "footer"] });
  const s = selectSponsors(data([house, c]), "2026-09-01");
  assert.equal(new URL(s.top.url).searchParams.get("utm_content"), "top");
  assert.equal(new URL(s.footer.url).searchParams.get("utm_content"), "footer");
});

// ── link safety ──────────────────────────────────────────────────────────────
// A sponsor URL arrives by email from whoever bought the slot, and it ends up
// as a clickable link in a newsletter readers trust. It is attacker-adjacent
// input and gets treated as such.

test("only http and https are ever linkable", () => {
  assert.ok(safeUrl("https://acme.example/"), "https is fine");
  assert.ok(safeUrl("http://acme.example/"), "http is fine");
  for (const hostile of [
    "javascript:alert(document.cookie)",
    "JavaScript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "//evil.example/path",
    "not a url",
    "",
    null,
    undefined,
  ]) {
    assert.equal(safeUrl(hostile), null, `${JSON.stringify(hostile)} must never become a link`);
  }
});

test("an unsafe sponsor URL renders as text, never as an anchor", () => {
  const c = paid("acme", { url: "javascript:alert(1)" });
  const s = selectSponsors(data([house, c]), "2026-09-01");
  assert.equal(s.primary.url, "", "no href at all");
  assert.equal(s.primary.title, "acme headline", "the ad still shows, it just isn't clickable");
});

test("a malformed sponsor URL degrades instead of throwing", () => {
  const c = paid("acme", { url: "not a url" });
  assert.doesNotThrow(() => selectSponsors(data([house, c]), "2026-09-01"));
  assert.equal(selectSponsors(data([house, c]), "2026-09-01").primary.url, "");
});

// ── click tracking links ─────────────────────────────────────────────────────

test("tracking is off unless switched on", () => {
  const s = selectSponsors(data([house, paid("acme")]), "2026-09-01", "https://w.example");
  assert.match(s.primary.url, /^https:\/\/acme\.example\//, "trackClicks is unset, so links stay direct");
});

test("a tracking link carries the campaign id, never the destination", () => {
  const d = { ...data([house, paid("acme")]), trackClicks: true };
  const s = selectSponsors(d, "2026-09-01", "https://w.example");
  const u = new URL(s.primary.url);
  assert.equal(u.origin, "https://w.example");
  assert.equal(u.pathname, "/c");
  assert.equal(u.searchParams.get("id"), "acme");
  assert.equal(u.searchParams.get("p"), "primary");
  // The thing that would make arok.ai an open redirect.
  assert.equal(u.searchParams.get("u"), null);
  assert.ok(!/acme\.example/.test(s.primary.url), "the destination is not in the link at all");
});

test("an unsafe destination is not given a tracking link either", () => {
  const d = { ...data([house, paid("acme", { url: "javascript:alert(1)" })]), trackClicks: true };
  const s = selectSponsors(d, "2026-09-01", "https://w.example");
  assert.equal(s.primary.url, "", "a tracking link to nothing is worse than no link");
});

test("a hostile tracking base is rejected rather than trusted", () => {
  const d = { ...data([house, paid("acme")]), trackClicks: true };
  const s = selectSponsors(d, "2026-09-01", "javascript:alert(1)");
  assert.match(s.primary.url, /^https:\/\/acme\.example\//, "falls back to the direct link");
});

// ── Sponsy coexistence ───────────────────────────────────────────────────────

test("Sponsy fills a placement nobody bought locally", () => {
  const d = data([house]);
  const local = selectSponsors(d, "2026-09-01");
  const merged = mergeSponsors(local, { primary: { title: "From Sponsy" } }, d, "2026-09-01");
  assert.equal(merged.primary.title, "From Sponsy", "beats the house ad");
  assert.equal(merged.top.title, "Sol-Tek");
});

test("Sponsy never displaces a placement that was actually sold", () => {
  const d = data([house, paid("acme")]);
  const local = selectSponsors(d, "2026-09-01");
  const merged = mergeSponsors(local, { primary: { title: "From Sponsy" } }, d, "2026-09-01");
  assert.equal(merged.primary.title, "acme headline", "a paying sponsor outranks the old system");
});

test("no Sponsy result leaves the local selection untouched", () => {
  const d = data([house]);
  const local = selectSponsors(d, "2026-09-01");
  assert.deepEqual(mergeSponsors(local, null, d, "2026-09-01"), local);
});

// ── logging ──────────────────────────────────────────────────────────────────

test("the send log records which ad ran and whether it was house", () => {
  const s = selectSponsors(data([house, paid("acme")]), "2026-09-01");
  const line = describeSponsors(s);
  assert.equal(line, 'top="Sol-Tek" (house) primary="acme headline" footer="Sol-Tek" (house)');
  // Asserting the whole line rather than matching within it: a loose `.*`
  // pattern here happily ran from "primary=" into the footer's "(house)".
});

test("empty placements are shown as empty, not omitted", () => {
  assert.equal(describeSponsors(selectSponsors(data([]), "2026-09-01")), "top=- primary=- footer=-");
});

// ── resolveSponsors: the one answer to "which ads run today" ────────────────
// These exist because build-brief.js and send-newsletter.mjs used to answer it
// separately, and one of them answered wrong for weeks.
import { resolveSponsors } from "./sponsors.js";

const HOUSE_ONLY = {
  house: "sol-tek",
  campaigns: [
    { id: "sol-tek", house: true, placements: ["top", "primary", "footer"], title: "Sol-Tek", url: "https://sol-tek.us/" },
  ],
};
const SPONSY_EMPTY = async () => ({ top: null, primary: null, footer: null });

test("resolveSponsors fills top and one of primary/footer from the house ad", async () => {
  const out = await resolveSponsors(HOUSE_ONLY, "2026-09-18", {});
  assert.equal(out.top?.title, "Sol-Tek");
  assert.equal(out.primary?.title, "Sol-Tek");
  assert.equal(out.footer, null);
});

test("Sponsy is not consulted while enableSponsy is off", async () => {
  let called = false;
  const out = await resolveSponsors(HOUSE_ONLY, "2026-09-18", {
    fetchSponsy: async () => { called = true; return { top: null, primary: null, footer: null }; },
  });
  assert.equal(called, false, "a disabled integration should not be called");
  assert.equal(out.primary.title, "Sol-Tek");
});

// The regression. An empty Sponsy result must never displace the house ad.
test("an all-empty Sponsy result does not blank the placements", async () => {
  const out = await resolveSponsors({ ...HOUSE_ONLY, enableSponsy: true }, "2026-09-18", {
    fetchSponsy: SPONSY_EMPTY,
  });
  for (const p of ["top", "primary"]) {
    assert.equal(out[p]?.title, "Sol-Tek", `${p} was blanked by an empty Sponsy response`);
  }
});

test("a real Sponsy ad fills a placement the house ad was only borrowing", async () => {
  const out = await resolveSponsors({ ...HOUSE_ONLY, enableSponsy: true }, "2026-09-18", {
    fetchSponsy: async () => ({ top: null, primary: { title: "Paid Co", url: "https://paid.example" }, footer: null }),
  });
  assert.equal(out.primary.title, "Paid Co", "a paying sponsor outranks the house ad");
  assert.equal(out.top.title, "Sol-Tek", "placements Sponsy had nothing for keep the house ad");
  assert.equal(out.footer.title, "Sol-Tek", "the house ad moves to the footer");
});

test("no campaigns at all yields empty placements rather than throwing", async () => {
  const out = await resolveSponsors({ campaigns: [] }, "2026-09-18", {});
  for (const p of ["top", "primary", "footer"]) assert.equal(out[p], null);
});

test("missing sponsor data never throws", async () => {
  const out = await resolveSponsors(undefined, "2026-09-18", {});
  assert.ok(out && typeof out === "object");
});

// ── Sponsor portal (Orrery) ─────────────────────────────────────────────────
import { applyOrrery } from "./sponsors.js";

test("campaigns sold through Orrery outrank sponsors.json, house ad included, and get UTM tags", () => {
  const house = { id: "sol-tek", house: true, placements: ["primary", "footer"], title: "Sol-Tek", linkText: "Fractional CTO", url: "https://sol-tek.us/" };
  const local = selectSponsors(data([house]), "2026-12-01");
  const out = applyOrrery(local, {
    primary: { id: "cmp_1", title: "Acme", body: "We make things.", linkText: "See more", url: "https://acme.test/" },
    footer: null,
    sections: { ai: { id: "cmp_2", title: "Acme", line: "AI for small teams.", url: "https://acme.test/ai" } },
  });
  assert.equal(out.primary.title, "Acme");
  assert.equal(out.primary.source, "orrery");
  assert.match(out.primary.url, /utm_content=primary/);
  assert.match(out.sections.ai.url, /utm_content=section-ai/);
  assert.match(describeSponsors(out), /primary="Acme" \(orrery\).*section:ai="Acme"/);
});

test("no feed (unset key, Orrery down) leaves sponsors.json in charge", async () => {
  const house = { id: "sol-tek", house: true, placements: ["primary"], title: "Sol-Tek", url: "https://sol-tek.us/" };
  const s = await resolveSponsors(data([house]), "2026-12-01", { fetchOrrery: async () => null });
  assert.equal(s.primary.title, "Sol-Tek");
});

test("an Orrery booking in primary pushes the house ad to the footer", async () => {
  const house = { id: "sol-tek", house: true, placements: ["primary", "footer"], title: "Sol-Tek", url: "https://sol-tek.us/" };
  const s = await resolveSponsors(data([house]), "2026-12-01", {
    fetchOrrery: async () => ({ primary: { id: "cmp_1", title: "Acme", url: "https://acme.test/" } }),
  });
  assert.equal(s.primary.title, "Acme");
  assert.equal(s.footer.title, "Sol-Tek");
});

test("Orrery booking both slots leaves no room for the house ad", async () => {
  const house = { id: "sol-tek", house: true, placements: ["primary", "footer"], title: "Sol-Tek", url: "https://sol-tek.us/" };
  const s = await resolveSponsors(data([house]), "2026-12-01", {
    fetchOrrery: async () => ({ primary: { id: "a", title: "A", url: "https://a.test/" }, footer: { id: "b", title: "B", url: "https://b.test/" } }),
  });
  assert.equal(s.primary.title, "A");
  assert.equal(s.footer.title, "B");
});
