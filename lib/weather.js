// Zipcode + weather lookups. Dependency-free and isomorphic: used by the
// build/newsletter scripts in Node AND directly in visitors' browsers
// (zippopotam.us and api.weather.gov both allow cross-origin requests).

const NWS_HEADERS = {
  "User-Agent": "NEXUS/1.0 (personal news reader)", // browsers drop this; Node sends it
  Accept: "application/geo+json",
};

// Hard-timeout wrapper. api.weather.gov and zippopotam occasionally hang;
// without this the build's data-fetch step can run for hours. AbortController
// works in both Node 20+ and browsers.
async function fetchT(url, opts = {}, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

const zipCache = new Map();

export async function lookupZip(zip) {
  if (!/^\d{5}$/.test(zip || "")) return null;
  if (zipCache.has(zip)) return zipCache.get(zip);
  try {
    const res = await fetchT(`https://api.zippopotam.us/us/${zip}`);
    if (!res.ok) return null;
    const data = await res.json();
    const place = data.places?.[0];
    if (!place) return null;
    const info = {
      city: place["place name"],
      state: place["state abbreviation"],
      lat: place.latitude,
      lon: place.longitude,
    };
    zipCache.set(zip, info);
    return info;
  } catch {
    return null;
  }
}

export async function getWeather(zip, now = new Date()) {
  const out = { local: null, alerts: [], builtAt: now.toISOString() };
  try {
    const place = zip ? await lookupZip(zip) : null;
    if (place) {
      const ptRes = await fetchT(`https://api.weather.gov/points/${place.lat},${place.lon}`, {
        headers: NWS_HEADERS,
      });
      if (ptRes.ok) {
        const pt = await ptRes.json();
        const fcRes = await fetchT(pt.properties.forecast, { headers: NWS_HEADERS });
        if (fcRes.ok) {
          const fc = await fcRes.json();
          out.local = { city: place.city, state: place.state, ...forecastAt(fc.properties.periods, now) };
        }
      }
    }
    // NWS rejects `limit` on /alerts/active with a 400 — omit it and cap the
    // results client-side (below) instead.
    const alertRes = await fetchT(
      "https://api.weather.gov/alerts/active?severity=Extreme,Severe",
      { headers: NWS_HEADERS }
    );
    if (alertRes.ok) {
      const alerts = await alertRes.json();
      out.alerts = dedupeAlerts(
        (alerts.features || []).map((f) => ({
          title: f.properties.headline || f.properties.event,
          event: f.properties.event,
          office: f.properties.senderName,
          expires: f.properties.expires || f.properties.ends,
          area: f.properties.areaDesc,
          severity: f.properties.severity,
          link: f.properties["@id"] || "https://www.weather.gov/alerts",
        }))
      ).slice(0, 5);
    }
  } catch {
    /* weather never breaks anything */
  }
  return out;
}

// NWS issues one alert per zone, so a single Winter Storm Warning from NWS
// Reno arrived three times in five slots. Same event + issuing office + expiry
// is the same warning.
export function dedupeAlerts(alerts) {
  const seen = new Set();
  return (alerts || []).filter((a) => {
    const k = `${a.event || a.title}|${a.office || ""}|${a.expires || ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// The forecast as of `now`, not as of whenever the periods were fetched.
// Periods that have already ended are dropped, so a brief that lands at noon
// can't lead with "Overnight". today: the high from the next daytime period and
// the low from the next night, both within the coming 24 hours. next: the first
// period still to start that isn't the day already summed up in `today`
// (tonight, for a morning or noon build).
export function forecastAt(rawPeriods, now = new Date()) {
  const t = now.getTime();
  const periods = (rawPeriods || [])
    .filter((p) => !p.endTime || Date.parse(p.endTime) > t)
    .map((p) => ({
      name: p.name,
      start: Date.parse(p.startTime) || 0,
      temp: `${p.temperature}°${p.temperatureUnit}`,
      value: p.temperature,
      isDaytime: p.isDaytime,
      short: p.shortForecast,
      detailed: p.detailedForecast,
    }));
  const soon = periods.slice(0, 2);
  const day = soon.find((p) => p.isDaytime);
  const night = soon.find((p) => p.isDaytime === false);
  return {
    today: day || night ? { high: day?.temp || null, low: night?.temp || null, short: (day || night).short } : null,
    next: periods.find((p) => p.start > t && p !== day) || periods[0] || null,
    periods: periods.slice(0, 4),
  };
}
