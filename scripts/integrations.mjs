// Optional integrations for the daily newsletter run. Every one is gated on
// its secret being present: nothing here can break the send if unconfigured.
import { createSign } from "node:crypto";
import { decodePrefs } from "../lib/prefsPayload.js";

// ---------- Slack: post the brief to a channel via incoming webhook ----------
export async function postSlack(digest, config) {
  const url = process.env.SLACK_WEBHOOK_URL;
  if (!url) return "skipped (no SLACK_WEBHOOK_URL)";
  const lines = [`*NEXUS Daily Brief: ${digest.dateLabel}*`];
  for (const s of digest.sections) {
    if (s.type !== "news" || !s.items?.length) continue;
    lines.push(`\n${s.icon} *${s.label}*`);
    for (const it of s.items.slice(0, 3)) lines.push(`• <${it.link}|${it.title.replace(/[<>|]/g, "")}>`);
  }
  if (config.siteUrl) lines.push(`\n<${config.siteUrl}|Read the full brief →>`);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: lines.join("\n") }),
  });
  return res.ok ? "posted" : `failed (${res.status})`;
}

// ---------- Sponsy: pull today's sponsors into the email ----------
// In Sponsy a "publication" is your newsletter, and each "slot" is a sponsor
// booking on a given date against a named placement. We support three:
//   Primary: full block at the top of the story area
//   Sponsor: one compact line under the NEXUS title
//   Footer : title + text + CTA above the sign-off
// Auth is the X-API-KEY header (verified against the live API).

// Turn one Sponsy slot into the shape lib/email.js renders. Content lives in
// custom "placement fields" carrying human labels (Title, Ad Copy, Text, CTA,
// Link), so we match on label rather than field ID: renaming or reordering
// fields in Sponsy won't break this. Images are deliberately ignored: the
// newsletter is text-only.
function slotToSponsor(slot) {
  const field = (...labels) => {
    for (const label of labels) {
      const want = label.toLowerCase();
      const entry = (slot.placementFieldValues || []).find(
        (f) => (f.placementField?.label || "").toLowerCase() === want
      );
      const v = String(entry?.value || "").trim();
      if (v) return v;
    }
    return "";
  };
  const strip = (s) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  const bodyHtml = (field("Ad Copy", "Text", "Body") || slot.copy?.html || "").trim();
  const bodyText = (slot.copy?.markdown || "").trim();

  // Sponsy exposes a sponsor's destination in several places depending on how
  // the advertiser entered it: the link picker, a "Link" field, an anchor typed
  // into the rich-text copy, or the customer record. Check every one: a sponsor
  // link that silently doesn't render is revenue quietly not delivered.
  // Sponsy's link picker stores { title, url }, where `title` is the anchor text
  // the advertiser chose: preferred over a bare URL so the plug reads properly.
  const links = (Array.isArray(slot.links) ? slot.links : []).map((l) =>
    typeof l === "string" ? { url: l } : l || {}
  );
  const linkObj = links.find((l) => l.url) || {};
  const hrefInCopy = (`${bodyHtml} ${bodyText}`.match(/href=["'](https?:\/\/[^"']+)/i) || [])[1] || "";
  const url =
    linkObj.url ||
    field("Link", "URL") ||
    slot.parsedUrls?.[0] ||
    hrefInCopy ||
    slot.customer?.website ||
    "";

  return {
    title: strip(field("Title")) || slot.customer?.name || "Our sponsor",
    bodyHtml, // rendered as-is when present
    body: bodyHtml ? "" : bodyText, // otherwise plain text (escaped)
    url: typeof url === "string" ? url.trim() : "",
    cta: strip(field("CTA", "Call to Action")), // may be empty
    linkText: strip(String(linkObj.title || "")), // anchor text, may be empty
  };
}

// Returns { top, primary, footer }: any of which may be null.
// Pass { debug: true } to dump each placement's raw field values.
export async function fetchSponsors({ debug = false } = {}) {
  const key = process.env.SPONSY_API_KEY;
  const pub = process.env.SPONSY_PUBLICATION_ID;
  const empty = { top: null, primary: null, footer: null };
  if (!key || !pub) return empty;
  try {
    const res = await fetch(`https://api.getsponsy.com/v1/publications/${pub}/slots`, {
      headers: { "X-API-KEY": key, Accept: "application/json" },
    });
    if (!res.ok) return empty;
    const data = await res.json();
    const slots = data.data || (Array.isArray(data) ? data : []);

    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date()); // YYYY-MM-DD
    const todays = slots.filter((s) => {
      const d = String(s.date || "").slice(0, 10);
      if (d !== today) return false;
      const hasFields = (s.placementFieldValues || []).some((f) => String(f.value || "").trim());
      return hasFields || (s.copy?.html || "").trim() || (s.copy?.markdown || "").trim();
    });
    if (!todays.length) return empty;

    // Placement names come from Sponsy; match loosely so "Footer Ad",
    // "footer", etc. all land in the right slot.
    const nameOf = (s) => (s.placement?.name || s.placement?.title || "").toLowerCase();
    console.log(`Sponsy: today's placements → ${JSON.stringify(todays.map(nameOf))}`);

    if (debug) {
      for (const s of todays) {
        console.log(`  [${nameOf(s)}] links=${JSON.stringify(s.links || [])}`);
      }
    }

    const pick = (match) => {
      const s = todays.find((x) => match(nameOf(x)));
      return s ? slotToSponsor(s) : null;
    };
    const out = {
      top: pick((n) => n.includes("sponsor") && !n.includes("footer") && !n.includes("primary")),
      primary: pick((n) => n.includes("primary")),
      footer: pick((n) => n.includes("footer")),
    };
    // If nothing matched by name (single unnamed placement), fall back to
    // treating the first slot as Primary so an ad is never silently dropped.
    if (!out.top && !out.primary && !out.footer) out.primary = slotToSponsor(todays[0]);
    return out;
  } catch {
    return empty;
  }
}

// ---------- HubSpot: use a contact list as the mailing list ----------
// Reads emails from list HUBSPOT_LIST_ID using a private-app token
// (HUBSPOT_TOKEN). Delivery still goes through Resend, so no paid
// Marketing Hub tier is needed.
// The authoritative answer to "may we email this person": HubSpot's own
// subscription status for the email channel. Any UNSUBSCRIBED entry means no:
// we send exactly one kind of email, so there is no subscription type a reader
// could have opted out of that we would still be entitled to use.
//
// Returns "in", "out", "unavailable" (token lacks the scope), or "unknown".
async function optOutStatus(email, auth) {
  try {
    const res = await fetch(
      `https://api.hubapi.com/communication-preferences/v4/statuses/${encodeURIComponent(email)}?channel=EMAIL`,
      { headers: auth }
    );
    if (res.status === 403) return "unavailable";
    if (!res.ok) return "unknown";
    const data = await res.json();
    const results = data?.results || [];
    return results.some((r) => String(r.status).toUpperCase() === "UNSUBSCRIBED") ? "out" : "in";
  } catch {
    return "unknown";
  }
}

// Returns { recipients: [{ email, theme, prefs }], dropped: [email] }: theme
// comes from the optional "nexus_theme" contact property ("light"/"dark"),
// prefs from "nexus_prefs" (see lib/prefsPayload.js). Both are null when unset
// or unparseable, in which case the caller falls back to the publication
// default.
//
// `dropped` is every address that IS on the list but did not clear opt-out
// verification, and the caller has to subtract it. newsletter.to seeds the
// recipient map before this runs, so an address in both used to be resurrected
// by the config entry after this function had deliberately excluded it: which
// defeated the fail-closed check AND silently swapped that reader's own theme
// and settings for the publication defaults. One transient non-200 from the
// preferences endpoint was enough to do it, for one edition, with nothing in
// the mail to show it had happened.
export async function hubspotRecipients() {
  const token = process.env.HUBSPOT_TOKEN;
  const listId = process.env.HUBSPOT_LIST_ID;
  if (!token || !listId) {
    console.log("HubSpot list: skipped (no HUBSPOT_TOKEN/HUBSPOT_LIST_ID)");
    return { recipients: [], dropped: [] };
  }
  const auth = { Authorization: `Bearer ${token}` };
  try {
    const memRes = await fetch(
      `https://api.hubapi.com/crm/v3/lists/${listId}/memberships?limit=100`,
      { headers: auth }
    );
    if (!memRes.ok) {
      console.warn(`HubSpot list: membership fetch failed (${memRes.status}: ${(await memRes.text()).slice(0, 160)})`);
      return { recipients: [], dropped: [] };
    }
    const members = await memRes.json();
    const ids = (members.results || []).map((m) => ({ id: m.recordId || m }));
    if (!ids.length) {
      console.log("HubSpot list: 0 members on the list yet");
      return { recipients: [], dropped: [] };
    }
    // Ask for the optional per-subscriber properties. HubSpot 400s on the whole
    // request if any property is unknown, so fall back a rung at a time: full
    // settings, then theme only, then email only. A portal that hasn't had the
    // properties created yet still gets its newsletter.
    const readContacts = (properties) =>
      fetch("https://api.hubapi.com/crm/v3/objects/contacts/batch/read", {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ inputs: ids, properties }),
      });

    // hs_email_optout is HubSpot's own "unsubscribed from all email" flag and is
    // a standard property, so it is safe to request at every rung.
    const attempts = [
      ["email", "hs_email_optout", "nexus_theme", "nexus_prefs"],
      ["email", "hs_email_optout", "nexus_theme"],
      ["email", "hs_email_optout"],
    ];
    let batchRes = null;
    let level = 0;
    for (; level < attempts.length; level++) {
      batchRes = await readContacts(attempts[level]);
      if (batchRes.ok) break;
    }
    if (!batchRes?.ok) {
      console.warn(`HubSpot list: contact read failed (${batchRes?.status}: ${(await batchRes?.text())?.slice(0, 160)})`);
      return { recipients: [], dropped: [] };
    }
    const missing = ["", ' (no "nexus_prefs" property: settings not personalized)', ' (no "nexus_theme"/"nexus_prefs" properties: using publication defaults)'][level];

    const contacts = await batchRes.json();
    const onList = (contacts.results || [])
      .map((c) => {
        const t = String(c.properties?.nexus_theme || "").toLowerCase();
        const prefs = decodePrefs(c.properties?.nexus_prefs);
        return {
          email: c.properties?.email,
          // An explicit nexus_theme still wins; otherwise the theme inside the
          // settings blob applies, so a reader only has to sync once.
          theme: t === "dark" || t === "light" ? t : prefs?.theme || null,
          prefs,
          globalOptOut: String(c.properties?.hs_email_optout || "").toLowerCase() === "true",
        };
      })
      .filter((p) => p.email);

    // ── Opt-out enforcement ──────────────────────────────────────────────
    // Being on the list is not the same as wanting mail. The unsubscribe
    // worker flips the contact's subscription status, but nothing removes
    // them from a static list, and an active list only drops them if someone
    // remembered to filter on opt-out when building it. A reader unsubscribed
    // and kept receiving the brief for a week because the send trusted the
    // list and checked nothing else. It now checks every recipient against
    // HubSpot's subscription status before sending.
    //
    // Fail closed: a recipient whose status cannot be verified is skipped and
    // logged. A missed edition for one person is recoverable; mailing someone
    // who opted out is not.
    const statuses = await Promise.all(onList.map((p) => optOutStatus(p.email, auth)));
    const people = [];
    const dropped = [];
    let optedOut = 0;
    let unverified = 0;
    let scopeMissing = false;
    onList.forEach((p, i) => {
      const s = statuses[i];
      if (s === "unavailable") scopeMissing = true;
      const out =
        p.globalOptOut ||
        s === "out" ||
        // Scope missing: the global flag is the best signal left. Anything
        // else unknown is treated as opted out.
        (s === "unknown");
      if (s === "unknown") unverified++;
      if (out) {
        if (s !== "unknown") optedOut++;
        dropped.push(p.email);
        return;
      }
      people.push({ email: p.email, theme: p.theme, prefs: p.prefs });
    });

    if (scopeMissing) {
      console.warn(
        "HubSpot list: ⚠ subscription status is UNAVAILABLE (403). The HUBSPOT_TOKEN private app " +
          "needs the communication_preferences.read_write scope. Falling back to hs_email_optout only, " +
          "which misses per-type unsubscribes: fix the scope."
      );
    }
    if (unverified) {
      console.warn(
        `HubSpot list: ⚠ ${unverified} recipient(s) skipped because their opt-out status could not be verified.`
      );
    }
    const personalized = people.filter((p) => p.prefs).length;
    console.log(
      `HubSpot list: ${onList.length} on list, ${optedOut} opted out (dropped), ` +
        `${people.length} will receive, ${personalized} with their own settings${missing}`
    );
    return { recipients: people, dropped };
  } catch (e) {
    console.warn("HubSpot list: errored:", e?.message || e);
    return { recipients: [], dropped: [] };
  }
}

// ---------- Google Drive: archive each day's newsletter HTML ----------
// Needs GDRIVE_SERVICE_ACCOUNT (full service-account JSON) and
// GDRIVE_FOLDER_ID (a folder shared with the service account's email).
export async function uploadToDrive(html, digest) {
  const saJson = process.env.GDRIVE_SERVICE_ACCOUNT;
  const folderId = process.env.GDRIVE_FOLDER_ID;
  if (!saJson || !folderId) return "skipped (no GDRIVE_* secrets)";
  try {
    const sa = JSON.parse(saJson);
    const now = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = b64url(
      JSON.stringify({
        iss: sa.client_email,
        scope: "https://www.googleapis.com/auth/drive.file",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      })
    );
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${claims}`);
    const signature = signer.sign(sa.private_key, "base64url");
    const jwt = `${header}.${claims}.${signature}`;

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
    });
    if (!tokenRes.ok) return `token failed (${tokenRes.status})`;
    const { access_token } = await tokenRes.json();

    const name = `NEXUS Brief ${new Date().toISOString().slice(0, 10)}.html`;
    const boundary = "nexus-upload";
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify({ name, parents: [folderId], mimeType: "text/html" }) +
      `\r\n--${boundary}\r\nContent-Type: text/html\r\n\r\n${html}\r\n--${boundary}--`;
    const upRes = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${access_token}`,
          "Content-Type": `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
    return upRes.ok ? `uploaded "${name}"` : `upload failed (${upRes.status})`;
  } catch (e) {
    return `failed (${e.message})`;
  }
}

function b64url(s) {
  return Buffer.from(s).toString("base64url");
}

// Today's campaigns sold through the sponsor portal (Orrery). feedUrl is public
// config; the key is a secret (ORRERY_FEED_KEY) because this repo is public and
// the feed shows campaigns before they run. Failing loudly matters: a paid
// campaign that silently doesn't run is money taken for nothing.
export async function fetchOrrery(date, feedUrl) {
  const key = process.env.ORRERY_FEED_KEY;
  if (!feedUrl) return null;
  if (!key) {
    console.warn("⚠ Orrery sponsors: ORRERY_FEED_KEY is not set, so sold campaigns are NOT in this brief.");
    return null;
  }
  try {
    const res = await fetch(`${feedUrl}?key=${encodeURIComponent(key)}&date=${date}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      console.warn(`⚠ Orrery sponsors: HTTP ${res.status}; sold campaigns are NOT in this brief.`);
      return null;
    }
    return await res.json();
  } catch (e) {
    console.warn(`⚠ Orrery sponsors: ${e?.message || "unreachable"}; sold campaigns are NOT in this brief.`);
    return null;
  }
}
