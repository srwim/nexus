// Daily newsletter run: build the digest, render the email, deliver it, and
// fan out to the optional integrations. Run by .github/workflows/newsletter.yml.
import { readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";
import { fetchPublishedData, digestFromData } from "../lib/publishedDigest.js";
import { getLocalNews, getWeather } from "../lib/digest.js";
import { prefsSignature } from "../lib/prefsPayload.js";
import { PLACEMENTS, resolveSponsors, describeSponsors } from "../lib/sponsors.js";
import { renderEmailHtml, renderEmailText } from "../lib/email.js";
import { mergeRecipients } from "../lib/recipients.js";
import { inSendWindow, skipMessage } from "../lib/sendWindow.js";
import { postSlack, fetchSponsors, fetchOrrery, hubspotRecipients, uploadToDrive } from "./integrations.mjs";

const config = JSON.parse(await readFile(new URL("../nexus.config.json", import.meta.url), "utf8"));
const sponsorData = await readFile(new URL("../sponsors.json", import.meta.url), "utf8")
  .then(JSON.parse)
  .catch(() => ({ campaigns: [] })); // no sponsors file is a valid state, not an error
const prefs = { zip: config.zip, ratings: config.ratings, leagues: config.leagues, countries: config.countries };

// dryRun builds and logs the entire run without mailing anyone. It lives in
// nexus.config.json for local use, and DRY_RUN=1 turns it on for a single
// workflow run, so diagnosing delivery never requires committing a config
// change and remembering to revert it.
const dryRun = !!config.dryRun || /^(1|true|yes)$/i.test(process.env.DRY_RUN || "");

// GitHub's scheduled runs are best-effort: delayed by hours and mostly dropped.
// Any scheduled slot inside the send window may mail; sending twice is
// prevented by the per-day Idempotency-Key below, not by the clock. The window
// is defined once in lib/sendWindow.js, shared with build-brief.js. Manual
// runs, including the Cloudflare cron trigger, always send.
const denverDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());
if (process.env.GITHUB_EVENT_NAME === "schedule" && !inSendWindow()) {
  console.log(skipMessage());
  process.exit(0);
}

// Prefer the brief the gate already reviewed. Rebuilding here would mean the
// mail could differ from what was approved: the whole point of the gate is
// that what ships is what a human signed off on.
let prebuilt = null;
try {
  prebuilt = JSON.parse(await readFile(new URL("../brief.json", import.meta.url), "utf8"));
} catch {
  /* no gated brief (manual/local run): build it fresh below */
}

// The published pool, fetched at most once per run and shared by every
// subscriber's digest. Lazy: a run where nobody has personalized settings and a
// gated brief already exists never touches the network for it.
let poolPromise = null;
const pool = () => (poolPromise ??= (console.log("Reading published site data…"), fetchPublishedData(config.siteUrl)));

// A section the reader rated but that has no stories renders as nothing at all:
// renderEmailHtml drops an empty section rather than printing a bare heading. So
// a topic can fall out of the brief entirely and the mail still looks correct:
// Tech was rated 3 and silently absent for a day before anyone spotted it. The
// send can't refill an empty section, but it can refuse to do it quietly.
const warnedEmpty = new Set();
function warnEmptySections(brief, who) {
  const empty = (brief?.sections || [])
    .filter((s) => s.type === "news" && s.rating > 0 && !(s.items || []).length)
    .map((s) => `${s.key}(${s.rating}★)`);
  if (!empty.length) return brief;
  const line = `${who}: ${empty.join(" ")}`;
  if (!warnedEmpty.has(line)) {
    warnedEmpty.add(line);
    console.warn(`⚠ rated topic(s) rendered zero stories and were dropped from the brief: ${line}`);
  }
  return brief;
}

const digest = warnEmptySections(prebuilt?.digest ?? (await digestFromData(await pool(), prefs)), "publication default");
if (prebuilt) console.log(`Using approved brief built at ${prebuilt.generated_at}`);

// Sponsors come from sponsors.json in the repo. Sponsy is still supported for
// anyone who wants it, but it is off unless enableSponsy is set, and it can
// only fill placements nobody has bought locally.
//
// A gated brief's sponsors are used only if they actually contain an ad. The
// gate used to hand back { top: null, primary: null, footer: null }, which is
// truthy, so `??` accepted it and the house ad never ran. An all-empty set is
// indistinguishable from "this step didn't work", so it is not worth trusting
// over a fresh resolve.
const hasAd = (s) => PLACEMENTS.some((p) => s?.[p]?.title);
const sponsors = hasAd(prebuilt?.sponsors)
  ? prebuilt.sponsors
  : await resolveSponsors(sponsorData, denverDate, {
      trackBase: config.localNewsProxy,
      fetchSponsy: fetchSponsors,
      fetchOrrery: (d) => fetchOrrery(d, config.newsletter?.sponsorFeed),
      debug: dryRun,
    });

// Publication default, overridable per run (workflow_dispatch "theme" input)
// for testing without editing nexus.config.json. Individual subscribers can
// still override it via their HubSpot "nexus_theme" property.
const envTheme = String(process.env.NEWSLETTER_THEME || "").toLowerCase();
const defaultTheme =
  envTheme === "dark" || envTheme === "light" ? envTheme : prebuilt?.theme ?? (config.theme === "dark" ? "dark" : "light");
console.log("Sponsors:", describeSponsors(sponsors));

// Per-recipient one-click unsubscribe link, signed so it can't be forged.
// The worker verifies the same HMAC using HUBSPOT_TOKEN. It is served on the
// public domain (newsletter.unsubscribeUrl, a Cloudflare route on arok.ai to the
// worker) so no dev workers.dev host ever appears in mail or headers. Falls back
// to a mailto if the URL or token isn't set.
const unsubBase = (config.newsletter?.unsubscribeUrl || "").replace(/\/+$/, "");
const signKey = process.env.HUBSPOT_TOKEN || "";
function unsubscribeFor(email) {
  if (!unsubBase || !signKey) return "mailto:unsubscribe@arok.ai?subject=Unsubscribe%20from%20NEXUS";
  const t = createHmac("sha256", signKey).update(email.toLowerCase()).digest("hex");
  return `${unsubBase}?e=${encodeURIComponent(email)}&t=${t}`;
}

// ---- Email via Resend ----
// CAN-SPAM assesses penalties per email sent, not per campaign, so a missing
// postal address is a compounding exposure rather than a cosmetic gap. Loud on
// purpose: this is easy to forget and expensive to forget.
if (!config.newsletter?.postalAddress) {
  console.warn(
    "\n⚠ newsletter.postalAddress is empty in nexus.config.json.\n" +
      "  Every commercial email must carry the sender's own valid postal address\n" +
      "  (street, USPS-registered PO box, or CMRA mailbox). Set it before sending.\n"
  );
}
const apiKey = process.env.RESEND_API_KEY;
// Merge the configured address with the HubSpot list, de-duped by email. List
// entries win because they carry the subscriber's theme preference, and
// verification drops beat both. Precedence lives in lib/recipients.js.
//
// Emergency brake: a comma-separated SUPPRESS_EMAILS secret is skipped no
// matter what HubSpot says: for the case where someone has unsubscribed and
// the upstream state is wrong or slow, and they must not get tomorrow's mail
// while that is sorted out. A secret, not a file: this repo is public.
const suppressed = String(process.env.SUPPRESS_EMAILS || "")
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);
const { recipients: listed, dropped } = await hubspotRecipients();
const { recipients, resurrected } = mergeRecipients({
  // A GitHub secret, not nexus.config.json: that file is bundled into the public
  // site JavaScript, so an address kept there is published to every visitor.
  configTo: process.env.NEWSLETTER_TO || config.newsletter?.to,
  listed,
  dropped,
  suppressed,
});
for (const email of resurrected) {
  console.warn(
    // Masked inline: this repo's Actions logs are public, and `mask` below isn't defined yet.
    `⚠ ${String(email).replace(/^(.).*@/, "$1***@")} is in NEWSLETTER_TO AND was dropped by opt-out verification: not sending. ` +
      "Until now the config entry silently overrode that drop and mailed the address anyway, " +
      "with publication defaults in place of its own theme and settings."
  );
}
if (suppressed.length) console.log(`Suppressed: ${suppressed.length} address(es) via SUPPRESS_EMAILS`);

// The repo is public, so these Actions logs are public. Subscriber addresses
// never appear in them in full: the privacy policy says we don't share them,
// and a log line is sharing.
const mask = (email) => {
  const [user = "", domain = ""] = String(email).split("@");
  return `${user.slice(0, 1)}***@${domain}`;
};
console.log(
  `Recipients: ${recipients
    .map(
      (r) =>
        `${mask(r.email)}=${r.theme ? `${r.theme} (own)` : `${defaultTheme} (default)`}${r.prefs ? " +settings" : ""}`
    )
    .join(", ")}`
);

// ---- Per-subscriber briefs ----
// A reader who synced their settings gets a brief ranked from THEIR ratings,
// leagues and zipcode. This is the fix for briefs that ignored what the reader
// had chosen on the site: there used to be one digest built from
// nexus.config.json and everybody got it.
//
// One digest per distinct settings signature rather than per person, and the
// published pool is fetched once for all of them.
//
// ponytail: the autonomy gate reviews the default brief only. A personalized
// brief re-ranks that same reviewed pool, so it cannot surface a story the gate
// never saw: per-recipient gating was explicitly out of scope.
const digestCache = new Map();
const zipCache = new Map();

// Local news and weather in the published pool are built for the publication's
// own zipcode. A subscriber with a different one needs those two fetched for
// them: cached by zipcode, so a hundred readers in the same town cost one call.
async function dataForZip(zip) {
  const base = await pool();
  if (!zip || zip === (config.zip || "")) return base;
  if (!zipCache.has(zip)) {
    zipCache.set(
      zip,
      (async () => {
        const [local, weather] = await Promise.all([getLocalNews(zip, 20), getWeather(zip)]);
        return { ...base, local, weather };
      })()
    );
  }
  return zipCache.get(zip);
}

async function digestFor(person) {
  if (!person.prefs) return digest; // publication default (gated, if a brief exists)
  const sig = prefsSignature(person.prefs);
  if (!digestCache.has(sig)) {
    digestCache.set(
      sig,
      (async () =>
        warnEmptySections(digestFromData(await dataForZip(person.prefs.zip), person.prefs), "personalized brief"))()
    );
  }
  return digestCache.get(sig);
}

// Safety valve: set "dryRun": true in nexus.config.json to build and log the
// whole run without mailing anyone: useful for checking sponsor copy before
// spending a day's idempotency key on a real send.
if (dryRun) {
  // Build each brief anyway and print its shape: a dry run that skipped the
  // personalization couldn't tell you whether the personalization works.
  console.log(`DRY RUN: no email sent. ${recipients.length} recipient(s):`);
  for (const person of recipients) {
    const brief = await digestFor(person);
    const shape = brief.sections
      .map((s) => `${s.label}(${s.type === "news" ? s.items?.length ?? 0 : s.type})`)
      .join(" ");
    console.log(
      `  ${mask(person.email)}  theme=${person.theme || defaultTheme}  settings=${person.prefs ? "own" : "default"}`
    );
    console.log(`    ${shape}`);
  }
} else if (!apiKey) {
  console.log("Email: skipped (no RESEND_API_KEY secret)");
} else if (!recipients.length) {
  console.log("Email: skipped (no recipients: set the NEWSLETTER_TO or HUBSPOT_* secrets)");
} else {
  const from = config.newsletter?.from || process.env.NEWSLETTER_FROM || "NEXUS <onboarding@resend.dev>";
  // One email per recipient: addresses aren't exposed to each other, and each
  // gets its own signed unsubscribe link.
  //
  // One email per recipient also means one API call per recipient, and Resend's
  // default limit is 2 requests per second. This loop had no pacing and no
  // retry, so on a list of three the first call went through and the rest came
  // back 429 and were counted as permanent failures. A 429 is not a failure,
  // it is "not yet": the recipient simply never got that day's brief, and which
  // recipient lost out depended on whatever order the list came back in.
  //
  // The multi-hour send window is what hid it. When several cron slots fire,
  // a later slot retries whoever was skipped, so the loss only shows on days
  // when GitHub runs the schedule once.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const SEND_GAP_MS = 600; // under 2/sec with room for jitter
  const MAX_ATTEMPTS = 4;

  async function deliver(to, payload, idempotencyKey) {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          // One key per recipient per Denver day (Resend keeps keys 24h). If a
          // second scheduled slot fires, Resend rejects the repeat instead of
          // mailing twice, so the window above can stay generous. A retry here
          // reuses the same key, so a retry can never double-send either.
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const id = await res.json().then((b) => b?.id).catch(() => null);
        return { state: "sent", id };
      }
      if (res.status === 409) return { state: "already" };

      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= MAX_ATTEMPTS) {
        return { state: "failed", detail: `${res.status}: ${(await res.text()).slice(0, 140)}` };
      }
      const after = Number(res.headers.get("retry-after"));
      const wait = Number.isFinite(after) && after > 0 ? after * 1000 : SEND_GAP_MS * 2 ** attempt;
      console.warn(`  ${mask(to)}: HTTP ${res.status}, retrying in ${wait}ms (attempt ${attempt}/${MAX_ATTEMPTS})`);
      await sleep(wait);
    }
  }

  let ok = 0;
  let fail = 0;
  let already = 0;
  let first = true;
  for (const person of recipients.slice(0, 200)) {
    const to = person.email;
    const theme = person.theme || defaultTheme; // subscriber preference wins
    const brief = await digestFor(person);
    const unsubscribeUrl = unsubscribeFor(to);
    const html = renderEmailHtml(brief, {
      sponsors,
      theme,
      siteUrl: config.siteUrl,
      sponsorUrl: config.newsletter?.sponsorUrl,
      unsubscribeUrl,
      postalAddress: config.newsletter?.postalAddress,
    });
    const text = renderEmailText(brief, {
      sponsors,
      siteUrl: config.siteUrl,
      sponsorUrl: config.newsletter?.sponsorUrl,
      unsubscribeUrl,
      postalAddress: config.newsletter?.postalAddress,
    });
    const headers = unsubscribeUrl.startsWith("http")
      ? { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
      : { "List-Unsubscribe": `<${unsubscribeUrl}>` };
    // Pace the calls rather than firing them back to back.
    if (!first) await sleep(SEND_GAP_MS);
    first = false;

    // The subject follows each reader's own brief, not the publication's.
    const result = await deliver(
      to,
      { from, to: [to], subject: `Your Daily Brief: ${brief.dateLabel}`, html, text, headers },
      `nexus-${denverDate}-${to}`
    );

    if (result.state === "sent") {
      ok++;
      // Logged per recipient on purpose: with an id you can look the message
      // up in Resend and see whether it was accepted, bounced or deferred.
      console.log(`  ${mask(to)}: sent${result.id ? ` (resend ${result.id})` : ""}`);
    }
    else if (result.state === "already") already++;
    else {
      fail++;
      // Every failure is logged. This used to stop after two, which meant a
      // recipient could go missing with nothing in the log naming them.
      console.warn(`  email to ${mask(to)} failed (${result.detail})`);
    }
  }
  console.log(
    `Email: sent ${ok}, already sent today ${already}, failed ${fail} ` +
      `(default theme: ${defaultTheme}; ${digestCache.size} personalized brief(s) built)`
  );
  // A partial send is the failure mode that hides: the run is green, most
  // people got their mail, and the ones who didn't have no way to tell you.
  if (fail) {
    console.warn(
      `\n⚠ ${fail} of ${recipients.length} recipient(s) did NOT receive today's brief. ` +
        "Named above. They are not unsubscribed; the send to them failed.\n"
    );
  }
}

console.log("Slack:", await postSlack(digest, config));
console.log(
  "Drive:",
  await uploadToDrive(renderEmailHtml(digest, { sponsors, theme: defaultTheme, siteUrl: config.siteUrl, sponsorUrl: config.newsletter?.sponsorUrl }), digest)
);
console.log("Newsletter run complete.");
