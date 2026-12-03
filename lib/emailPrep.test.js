import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareForEmail, subjectFor, preheaderFor, renderEmailHtml } from "./email.js";
import { outletName } from "./sources.js";
import { capWords, cleanBlurb, displayTitle, isLocalJunk } from "./text.js";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const day = (n) => new Date(NOW - n * 86400000).toISOString();
const story = (i, extra = {}) => ({ title: `Story number ${i} about the budget vote`, link: `https://www.npr.org/${i}`, source: "NPR Topics: Politics", date: day(0), ...extra });
const section = (key, rating, items) => ({ key, label: key, icon: "", rating, type: "news", items });

test("outlet names come from the map, then the bare domain, never the feed title", () => {
  assert.equal(outletName({ link: "https://www.aljazeera.com/x", source: "Al Jazeera – Breaking News, World News and Video from Al Jazeera" }), "Al Jazeera");
  assert.equal(outletName({ link: "https://news.web.nhk/newsweb/x", source: "NHKONEニュース" }), "NHK");
  assert.equal(outletName({ link: "https://unknown.example.org/a", source: "Unknown - Latest Stories" }), "unknown.example.org");
  assert.equal(outletName({ link: "https://news.google.com/rss/articles/x", title: "Town hall vote - Midland Daily News" }), "Midland Daily News");
});

test("headline tags are stripped only when they are the outlet", () => {
  assert.equal(displayTitle("Vandoorne returns as Aston Martin pair sit out practice | Formula 1", "RaceFans", "racefans.net"), "Vandoorne returns as Aston Martin pair sit out practice");
  assert.equal(displayTitle("Beaverton Girls Basketball Schedule - MaxPreps", "MaxPreps", "news.google.com"), "Beaverton Girls Basketball Schedule");
  assert.equal(displayTitle("Elections 2027 - the race nobody expected", "Le Figaro", "lefigaro.fr"), "Elections 2027 - the race nobody expected");
});

test("blurbs lose feed boilerplate and are capped on a word", () => {
  assert.equal(cleanBlurb("Patches shipped. The post Android's December Updates Patch Bugs appeared first on SecurityWeek."), "Patches shipped.");
  assert.equal(cleanBlurb("Roger Cohn passed away. Read more on E360 →"), "Roger Cohn passed away.");
  assert.equal(cleanBlurb("Users report sync errors. [...]"), "Users report sync errors.");
  assert.equal(cleanBlurb("AI writes better code. The article Famed hacker G", "Famed hacker George Hotz admits AI is smarter"), "AI writes better code.");
  const long = cleanBlurb("word ".repeat(80));
  assert.ok(long.length <= 160 && long.endsWith("…") && !/\s…$/.test(long));
  assert.equal(capWords("short", 160), "short");
});

test("email sections are capped: 4 for 5-star topics, 3 otherwise", () => {
  const d = prepareForEmail({ sections: [section("ai", 5, [1, 2, 3, 4, 5, 6].map((i) => story(i))), section("tech", 3, [1, 2, 3, 4, 5].map((i) => story(i)))] }, NOW);
  assert.equal(d.sections[0].items.length, 4);
  assert.equal(d.sections[1].items.length, 3);
  assert.equal(d.sections[0].items[0].source, "NPR");
});

test("local news keeps only the last 7 days and drops listing and schedule pages", () => {
  const g = (title, age) => ({ title, link: "https://news.google.com/rss/articles/x", source: '"Beaverton" - Google News', date: day(age) });
  const local = [g("Council approves new water main - Midland Daily News", 1), g("Beaverton Girls Basketball Schedule - MaxPreps", 2), g("9 Pinconning Rd, Beaverton, MI - Realtor.com", 1), g("Representative fights for infrastructure - Michigan House Republicans", 200)];
  const d = prepareForEmail({ sections: [section("local", 3, local)] }, NOW);
  assert.deepEqual(d.sections[0].items.map((i) => i.title), ["Council approves new water main"]);
  assert.equal(isLocalJunk({ link: "https://www.zillow.com/x" }, "zillow.com"), true);
});

test("subject and preheader carry the top digest headlines", () => {
  const digest = {
    generatedAt: "2026-12-03T11:00:00Z",
    sections: [section("politics", 4, [story(1, { title: "Huang takes the hot seat" })]), section("world", 4, [story(2, { title: "Norway ousts Nobel Peace Prize chair in rare move", link: "https://www.bbc.co.uk/2" })])],
  };
  assert.equal(subjectFor(digest), "NEXUS · Dec 3: Huang takes the hot seat");
  assert.equal(preheaderFor(digest), "Huang takes the hot seat · Norway ousts Nobel Peace Prize chair in rare move");
  assert.ok(subjectFor({ ...digest, sections: [section("politics", 4, [story(1, { title: "A".repeat(10) + " very long headline that keeps going well past any subject line limit" })])] }).length <= 60);
  assert.equal(subjectFor({ generatedAt: digest.generatedAt, sections: [] }), "NEXUS · Dec 3");
  const html = renderEmailHtml(digest, { theme: "light" });
  assert.ok(html.indexOf("Huang takes the hot seat · Norway") < html.indexOf("NEXUS</div>"), "preheader is the first text in the body");
});
