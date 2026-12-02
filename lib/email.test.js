import { test } from "node:test";
import assert from "node:assert/strict";
import { renderEmailHtml } from "./email.js";

// A sponsor link that doesn't render is revenue quietly not delivered, so the
// link paths get real coverage: every slot, with and without anchor text, and
// the empty-URL case that must never produce a dead anchor.

const digest = {
  dateLabel: "Sunday, July 26, 2026",
  sections: [
    {
      key: "politics",
      label: "US Politics",
      icon: "🏛",
      rating: 3,
      type: "news",
      items: [{ title: "Senate passes budget", link: "https://news.example/1", source: "Wire", date: null }],
    },
  ],
};

const render = (sponsors) => renderEmailHtml(digest, { sponsors, theme: "light", siteUrl: "https://arok.ai/nexus/" });

test("top sponsor renders anchor text pointing at the sponsor URL", () => {
  const html = render({
    top: { title: "Sol-Tek", cta: "", linkText: "Bring Light to your Site", url: "https://sol-tek.us/?utm_source=nexus" },
  });
  assert.match(html, /href="https:\/\/sol-tek\.us\/\?utm_source=nexus"/);
  assert.match(html, />Bring Light to your Site →<\/a>/);
});

test("top sponsor with a URL but no anchor text links the title itself", () => {
  const html = render({ top: { title: "Sol-Tek", cta: "", linkText: "", url: "https://sol-tek.us/" } });
  assert.match(html, /href="https:\/\/sol-tek\.us\/"/);
  assert.match(html, /Sol-Tek/);
});

test("footer sponsor links its anchor text and keeps the CTA as lead-in", () => {
  const html = render({
    footer: {
      title: "Arok.AI",
      cta: "Custom Apps Manifest",
      linkText: "Rapid Software Development",
      url: "https://arok.ai/?utm_content=footer",
    },
  });
  assert.match(html, /href="https:\/\/arok\.ai\/\?utm_content=footer"/);
  assert.match(html, />Rapid Software Development →<\/a>/);
  assert.match(html, />Custom Apps Manifest<\/div>/);
});

test("primary sponsor with no anchor text links via its CTA", () => {
  const html = render({
    primary: {
      title: "Blue Anchor Shop",
      cta: "Your summer polo is here!",
      linkText: "",
      url: "https://blueanchorshop.com/x",
      bodyHtml: "<p>Some patterns never go out to sea.</p>",
    },
  });
  assert.match(html, /href="https:\/\/blueanchorshop\.com\/x"/);
  assert.match(html, />Your summer polo is here! →<\/a>/);
});

test("a sponsor with no URL never emits a dead anchor", () => {
  const html = render({
    top: { title: "Sol-Tek", cta: "", linkText: "Bring Light to your Site", url: "" },
    footer: { title: "Arok.AI", cta: "Custom Apps Manifest", linkText: "", url: "" },
  });
  assert.doesNotMatch(html, /href=""/, "an empty href looks clickable and is not");
  assert.match(html, /Bring Light to your Site/, "anchor text still shows as plain text");
});

test("every sponsor slot appears when all three are booked", () => {
  const html = render({
    top: { title: "TopCo", cta: "", linkText: "top plug", url: "https://a.example" },
    primary: { title: "PrimaryCo", cta: "shop", linkText: "", url: "https://b.example", bodyHtml: "<p>x</p>" },
    footer: { title: "FooterCo", cta: "read", linkText: "footer plug", url: "https://c.example" },
  });
  for (const u of ["https://a.example", "https://b.example", "https://c.example"]) {
    assert.ok(html.includes(`href="${u}"`), `${u} must be linked`);
  }
});

// ── Nov 2026 fixes ──────────────────────────────────────────────────────────
import { renderEmailText } from "./email.js";

test("foreign items are tagged 'Translated from <language>' whenever a field was translated", () => {
  const d = {
    dateLabel: "x",
    sections: [{ key: "foreign", label: "Foreign Reporting", icon: "", type: "news", items: [
      { title: "A", link: "https://masrawy.com/1", source: "Masrawy", country: "eg", translated: true, machineTranslated: true },
      { title: "B", link: "https://masrawy.com/2", source: "Masrawy", country: "eg", translated: false, machineTranslated: false },
    ] }],
  };
  const html = renderEmailHtml(d, {});
  assert.match(html, /Egypt · Translated from Arabic/);
  assert.match(html, /Egypt · Arabic</);
  assert.match(renderEmailText(d, {}), /Egypt · Translated from Arabic/);
});

test("the text part carries the stories, sponsor and unsubscribe link", () => {
  const text = renderEmailText(digest, {
    sponsors: { primary: { title: "Sol-Tek", linkText: "Fractional CTO", url: "https://sol-tek.us/?utm_content=primary" } },
    siteUrl: "https://arok.ai/nexus/",
    unsubscribeUrl: "https://arok.ai/nexus/unsubscribe?e=a&t=b",
  });
  assert.match(text, /Senate passes budget/);
  assert.match(text, /Sponsored: Sol-Tek: Fractional CTO https:\/\/sol-tek\.us\/\?utm_content=primary/);
  assert.match(text, /Unsubscribe: https:\/\/arok\.ai\/nexus\/unsubscribe\?e=a&t=b/);
  assert.ok(!/<[a-z]/i.test(text), "no markup in the text part");
});

test("repeated national alerts render once", () => {
  const a = { title: "Winter Storm Warning by NWS Reno NV" };
  const d = { dateLabel: "x", sections: [{ type: "weather", icon: "", weather: { local: null, alerts: [a, a, a, { title: "Other" }] } }] };
  assert.equal((renderEmailHtml(d, {}).match(/NWS Reno NV/g) || []).length, 1);
});

test("a summary that only repeats the headline is not shown", () => {
  const d = { dateLabel: "x", sections: [{ key: "x", label: "X", icon: "", type: "news", items: [
    { title: "Judgment on accused selected in October", summary: "Judgment on accused selected in October", link: "https://a.example/1" },
  ] }] };
  assert.equal((renderEmailHtml(d, {}).match(/selected in October/g) || []).length, 1);
  assert.equal((renderEmailText(d, {}).match(/selected in October/g) || []).length, 1);
});

test("footer links to the sponsor page; a section sponsor reads 'Presented by' under its heading", () => {
  const sponsors = { sections: { politics: { title: "Acme", line: "Civic tech for towns.", url: "https://acme.test/?utm_content=section-politics" } } };
  const html = renderEmailHtml(digest, { sponsors, sponsorUrl: "https://orrery.arok.ai/s/nexus" });
  assert.match(html, /href="https:\/\/orrery\.arok\.ai\/s\/nexus"[^>]*>Sponsor Nexus Daily Brief</);
  assert.match(html, /Presented by<\/span> <strong[^>]*>Acme<\/strong>: Civic tech for towns\./);
  const text = renderEmailText(digest, { sponsors, sponsorUrl: "https://orrery.arok.ai/s/nexus" });
  assert.match(text, /Presented by Acme: Civic tech for towns\./);
  assert.match(text, /Sponsor Nexus Daily Brief: https:\/\/orrery\.arok\.ai\/s\/nexus/);
  assert.doesNotMatch(renderEmailHtml(digest, {}), /Sponsor Nexus Daily Brief/, "no link without the setting");
});

// ── Dark mode in mail apps (Nov 2026) ───────────────────────────────────────
test("the dark edition declares itself dark and guards against Gmail's inversion", () => {
  const html = renderEmailHtml(digest, { theme: "dark", sponsors: { primary: { title: "Sol-Tek", linkText: "Go", url: "https://sol-tek.us/" } } });
  assert.match(html, /<meta name="color-scheme" content="dark">/);
  assert.match(html, /:root\{color-scheme:dark;\}/);
  assert.match(html, /<body class="body"/, "Gmail's u + .body hook");
  assert.match(html, /background-color:#141412;background-image:linear-gradient\(#141412,#141412\);/, "card background as a gradient");
  assert.match(html, /<div class="gs"><div class="gd">\s*<a href="https:\/\/news\.example\/1"/, "story text inside the blend layers");
  // Blending would flip a nested background, so no box with its own background
  // may sit inside a blend wrapper.
  for (const chunk of html.split('<div class="gd">').slice(1)) {
    const inside = chunk.slice(0, chunk.indexOf("</div></div>"));
    assert.doesNotMatch(inside, /background/, inside.slice(0, 120));
  }
});

test("the light edition is unchanged: no scheme declaration, no gradients, no blend layers", () => {
  const html = renderEmailHtml(digest, { theme: "light" });
  assert.doesNotMatch(html, /color-scheme|linear-gradient|class="gs"/);
});
