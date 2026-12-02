"use client";
// "Suggest a feed, country or source". Posts to the worker's /suggest route
// (workers/local-news-proxy.js), which keeps one entry per distinct suggestion
// and emails them to the editor at most once a day. Asks nothing about the
// reader: no name, no email.
import { useState } from "react";
import { PROXY } from "../lib/clientLocal";

const KINDS = [
  { id: "feed", label: "A feed", placeholder: "https://example.com/rss.xml", hint: "The RSS or Atom address, starting with https://" },
  { id: "country", label: "A country", placeholder: "Kenya", hint: "For Foreign Reporting: a country whose own press you'd like to read." },
  { id: "source", label: "A source", placeholder: "The Economist", hint: "An outlet, newsroom or writer worth following." },
];

export function SuggestForm() {
  const [kind, setKind] = useState("feed");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState(""); // honeypot: hidden from people
  const [status, setStatus] = useState("idle"); // idle | sending | done | error
  const [error, setError] = useState("");

  if (!PROXY) return null;
  const k = KINDS.find((x) => x.id === kind);

  const submit = async (e) => {
    e.preventDefault();
    if (value.trim().length < 2) return;
    setStatus("sending");
    try {
      const res = await fetch(`${PROXY}/suggest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, value, note, website }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setStatus("done");
        setValue("");
        setNote("");
      } else {
        setError(data.error || "That didn't go through. Try again in a minute.");
        setStatus("error");
      }
    } catch {
      setError("That didn't go through. Check your connection and try again.");
      setStatus("error");
    }
  };

  return (
    <div className="card" id="suggest">
      <div className="section-head"><h2>💡 Suggest a feed, country or source</h2></div>
      <div className="hint" style={{ marginTop: 0 }}>
        Something missing from your brief? Tell us. Suggestions are read every day; nothing about you is collected.
      </div>
      {status === "done" ? (
        <div style={{ marginTop: 12 }}>
          <b style={{ color: "var(--accent)" }}>Thanks, it&apos;s in the box.</b>{" "}
          <button className="btn ghost" type="button" onClick={() => setStatus("idle")} style={{ marginLeft: 8 }}>
            Suggest another
          </button>
        </div>
      ) : (
        <form onSubmit={submit} style={{ marginTop: 12 }}>
          <div role="radiogroup" aria-label="What are you suggesting?" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {KINDS.map((x) => (
              <button
                key={x.id}
                type="button"
                role="radio"
                aria-checked={kind === x.id}
                className={`chip${kind === x.id ? " on" : ""}`}
                onClick={() => setKind(x.id)}
              >
                {x.label}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
            <input
              type="text"
              inputMode={kind === "feed" ? "url" : "text"}
              aria-label={k.label}
              required
              maxLength={200}
              placeholder={k.placeholder}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              style={{ flex: "2 1 240px" }}
            />
            <input
              type="text"
              aria-label="Why (optional)"
              maxLength={300}
              placeholder="Why? (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              style={{ flex: "3 1 240px" }}
            />
            {/* Off-screen, not display:none, so simple bots still see and fill it. */}
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              style={{ position: "absolute", left: "-10000px", width: 1, height: 1 }}
            />
            <button className="btn" disabled={status === "sending"}>
              {status === "sending" ? "Sending…" : "Suggest"}
            </button>
          </div>
          <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 8 }}>{k.hint}</div>
          {status === "error" ? <div style={{ color: "var(--danger)", fontSize: 13, marginTop: 8 }}>{error}</div> : null}
        </form>
      )}
    </div>
  );
}
