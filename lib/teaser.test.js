import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTeaser, cleanHeadline, sameStory } from "./teaser.js";

test("a headline is passed through whole, with no period invented", () => {
  assert.equal(cleanHeadline("Fed raises interest rates"), "Fed raises interest rates");
  assert.equal(cleanHeadline("Is the Fed done hiking?"), "Is the Fed done hiking?");
});

test("a trailing ' - Publisher' tail is stripped", () => {
  assert.equal(cleanHeadline("Bitcoin holds $76,000 - CoinDesk"), "Bitcoin holds $76,000");
});

// The regressions from the Nov 11 to 17 issues: cut at the first sentence break.
test("a sentence break inside the headline is never a cut point", () => {
  const a = "Do school phone bans help students learn? So far, the evidence is thin";
  const b = "Colom wins Mississippi Senate race. And Democrats see an opening";
  assert.equal(cleanHeadline(a), a);
  assert.equal(cleanHeadline(b), b);
});

test("past 90 characters the headline is cut at a word boundary with an ellipsis", () => {
  const title =
    "Senate negotiators reach tentative bipartisan agreement on government funding package ahead of the Friday deadline";
  const out = cleanHeadline(title);
  assert.ok(out.endsWith("…"), out);
  assert.ok(out.length <= 91, `${out.length}: ${out}`);
  assert.ok(title.startsWith(out.slice(0, -1)), "cut on a word boundary, nothing rewritten");
  assert.ok(!/\s…$/.test(out));
});

test("empty and missing input never throws", () => {
  assert.equal(cleanHeadline(""), "");
  assert.equal(cleanHeadline(undefined), "");
});

test("same story: 3 or more shared capitalized words", () => {
  assert.ok(sameStory("Colom Wins Mississippi Senate Race", "Democrat Colom wins Mississippi Senate seat in upset"));
  assert.ok(!sameStory("Trump signs Senate bill", "Senate Democrats block Trump nominee"), "two shared words is not enough");
  assert.ok(!sameStory("The Fed In The News", "The Supreme Court In The Spotlight"), "stopwords don't count");
});

const S = (key, ...titles) => ({ key, type: "news", items: titles.map((t, i) => ({ title: t, link: `${key}${i}` })) });

test("only US Politics, US National and World are eligible; never Foreign or Local", () => {
  const sections = [
    S("foreign", "Cairo governor opens new market"),
    S("local", "Beaverton council meets"),
    S("politics", "Senate passes budget"),
    S("tech", "Chip maker earnings"),
    S("usnews", "Storm hits Gulf coast"),
    S("world", "Summit opens in Geneva"),
  ];
  assert.deepEqual(
    buildTeaser(sections).map((p) => p.link),
    ["politics0", "usnews0", "world0"]
  );
});

test("the Nov 12 case: NPR and CBS on the same Colom win fill one slot, not two", () => {
  const sections = [
    S("politics", "Colom wins Mississippi Senate race - NPR", "House GOP unveils tax plan"),
    S("usnews", "Democrat Colom Captures Mississippi Senate Seat - CBS News", "Wildfire forces evacuations"),
    S("world", "Summit opens in Geneva"),
  ];
  assert.deepEqual(
    buildTeaser(sections).map((p) => p.link),
    ["politics0", "world0", "politics1"]
  );
});

test("buildTeaser on no usable sections returns nothing rather than throwing", () => {
  assert.deepEqual(buildTeaser([]), []);
  assert.deepEqual(buildTeaser(undefined), []);
  assert.deepEqual(buildTeaser([{ key: "politics", type: "news", items: [{ link: "a" }] }]), []);
});
