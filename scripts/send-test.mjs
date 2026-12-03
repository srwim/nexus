// Send ONE test brief to ONE address, through Resend, the way the real brief
// goes out. For checking how mail apps render a template change before it
// reaches subscribers. Never touches the subscriber list.
//
//   PowerShell, from the NEXUS folder:
//     $env:RESEND_API_KEY = "re_..."      # the same key as the GitHub secret
//     node scripts/send-test.mjs you@example.com            # dark edition
//     node scripts/send-test.mjs you@example.com light      # light edition
//
// Without RESEND_API_KEY it writes test-brief.html beside this script instead
// of sending, so the output can be checked first.
//
// Why not just forward a brief or send from Gmail: Gmail's own sending path
// rewrites the HTML (it drops <head>, <style>, class names and gradient
// backgrounds), which is exactly what a dark-mode test needs to keep.
import { readFile, writeFile } from "node:fs/promises";
import { fetchPublishedData, digestFromData } from "../lib/publishedDigest.js";
import { renderEmailHtml, renderEmailText } from "../lib/email.js";
import { resolveSponsors } from "../lib/sponsors.js";

const [to, theme = "dark"] = process.argv.slice(2);
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to || "")) {
  console.error("Usage: node scripts/send-test.mjs you@example.com [dark|light]");
  process.exit(1);
}

const config = JSON.parse(await readFile(new URL("../nexus.config.json", import.meta.url), "utf8"));
const sponsorData = await readFile(new URL("../sponsors.json", import.meta.url), "utf8").then(JSON.parse).catch(() => ({ campaigns: [] }));
const prefs = { zip: config.zip, ratings: config.ratings, leagues: config.leagues, countries: config.countries };
const denverDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());

// Today's published site data, ranked with the publication's settings: the
// same pool the real brief reads.
const digest = digestFromData(await fetchPublishedData(config.siteUrl), prefs);
digest.dateLabel = `TEST · ${digest.dateLabel}`;
const sponsors = await resolveSponsors(sponsorData, denverDate, {});
const extras = {
  sponsors,
  theme: theme === "light" ? "light" : "dark",
  siteUrl: config.siteUrl,
  unsubscribeUrl: "mailto:unsubscribe@arok.ai?subject=Unsubscribe%20from%20NEXUS",
  postalAddress: config.newsletter?.postalAddress,
};
const html = renderEmailHtml(digest, extras);
const text = renderEmailText(digest, extras);
console.log(`Built a ${extras.theme} test brief: ${digest.sections.length} sections, ${Math.round(html.length / 1024)} KB.`);

if (!process.env.RESEND_API_KEY) {
  const out = new URL("./test-brief.html", import.meta.url);
  await writeFile(out, html);
  console.log(`No RESEND_API_KEY set, so nothing was sent. Wrote ${out.pathname}`);
  process.exit(0);
}

const res = await fetch("https://api.resend.com/emails", {
  method: "POST",
  headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    from: config.newsletter?.from || "NEXUS <brief@arok.ai>",
    to: [to],
    subject: `NEXUS test (${extras.theme}): not today's brief`,
    html,
    text,
  }),
});
const body = await res.text();
if (!res.ok) {
  console.error(`Resend said HTTP ${res.status}: ${body.slice(0, 200)}`);
  process.exit(1);
}
console.log(`Sent to ${to}. Resend id: ${JSON.parse(body).id}`);
