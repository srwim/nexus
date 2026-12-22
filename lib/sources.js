// Who published this, who owns them, and where independent raters place them.
//
// THESE ARE NOT NEXUS'S JUDGMENTS. `lean` reflects where the published
// media-bias services broadly agree an outlet sits (AllSides, Ad Fontes Media,
// Media Bias/Fact Check). Where they disagree, or where an outlet doesn't do
// political reporting at all, `lean` is omitted and nothing is shown. Ownership
// is a matter of record; it is also omitted when it isn't clearly established.
//
// Both facts rot. Ownership changes hands (Politico to Axel Springer, The Hill
// to Nexstar, CBS to Skydance) and raters re-review (AllSides moved AP to Lean
// Left in May 2026). CHECKED is the last time this table was reviewed against
// the sources, and it is shown to the reader rather than hidden.
//
// ponytail: a hand-maintained table, not a live rating API. There is no free
// bias-rating API, and a stale label the reader can date-check beats an
// expensive dependency. Re-review roughly quarterly.
import { publisherOf } from "./rank.js";

export const CHECKED = "2026-08";
export const RATING_BASIS = "AllSides, Ad Fontes Media and Media Bias/Fact Check";

// Position on the published left/right scale. Deliberately five coarse steps:
// the raters themselves don't agree to finer resolution, so pretending to it
// would be false precision.
export const LEAN_LABELS = {
  left: "Left",
  "lean-left": "Lean left",
  center: "Center",
  "lean-right": "Lean right",
  right: "Right",
};
export const LEAN_ORDER = ["left", "lean-left", "center", "lean-right", "right"];

// Keyed by the article link's hostname. Subdomains resolve to their parent, so
// `profootballtalk.nbcsports.com` finds `nbcsports.com`.
export const OUTLETS = {
  // ── wires and general news ────────────────────────────────────────────────
  "apnews.com": { lean: "lean-left", owner: "Nonprofit co-op" },
  "reuters.com": { lean: "center", owner: "Thomson Reuters" },
  "npr.org": { lean: "lean-left", owner: "Nonprofit" },
  "bbc.com": { lean: "center", owner: "UK public" },
  "bbc.co.uk": { lean: "center", owner: "UK public" },
  "theguardian.com": { lean: "left", owner: "Scott Trust" },
  "aljazeera.com": { lean: "lean-left", owner: "Qatar state" },
  "dw.com": { lean: "center", owner: "Germany public" },
  "sky.com": { lean: "center", owner: "Comcast" },
  "nbcnews.com": { lean: "lean-left", owner: "Comcast" },
  "abcnews.go.com": { lean: "lean-left", owner: "Disney" },
  "go.com": { lean: "lean-left", owner: "Disney" },
  "cbsnews.com": { lean: "lean-left", owner: "Paramount Skydance" },
  // Added Dec 2026. Lean only where the raters agree: Semafor (AllSides Lean
  // Left, MBFC Least Biased) and Euronews (AllSides Center, MBFC Left-Center)
  // split, so they carry no lean.
  "axios.com": { lean: "lean-left", owner: "Cox Enterprises" },
  "foxnews.com": { lean: "right", owner: "Fox Corporation" },
  "propublica.org": { lean: "lean-left", owner: "Nonprofit" },
  "cbc.ca": { lean: "lean-left", owner: "Canada public" },
  "scmp.com": { lean: "center", owner: "Alibaba" },
  "france24.com": { lean: "center", owner: "France public" },
  "euronews.com": { owner: "Alpac Capital" },
  // SMH (MBFC Left-Center, Ad Fontes Center) splits, so owner only. The
  // Inquirer splits the same way and changed hands in 2025: nothing shown.
  "abc.net.au": { lean: "lean-left", owner: "Australia public" },
  "smh.com.au": { owner: "Nine Entertainment" },
  "channelnewsasia.com": { lean: "center", owner: "Singapore state" },

  // ── politics ──────────────────────────────────────────────────────────────
  "politico.com": { lean: "lean-left", owner: "Axel Springer" },
  "thehill.com": { lean: "center", owner: "Nexstar" },
  "washingtonpost.com": { lean: "lean-left", owner: "Jeff Bezos" },
  "vox.com": { lean: "left", owner: "Vox Media" },

  // ── business ──────────────────────────────────────────────────────────────
  "cnbc.com": { lean: "center", owner: "Comcast" },
  "marketwatch.com": { lean: "center", owner: "News Corp" },
  "wsj.com": { lean: "center", owner: "News Corp" },
  "fortune.com": { lean: "center" },
  "businessinsider.com": { lean: "lean-left", owner: "Axel Springer" },

  // ── conflict and defense ──────────────────────────────────────────────────
  "reliefweb.int": { lean: "center", owner: "UN OCHA" },
  "defenseone.com": { lean: "center", owner: "Atlantic Media" },
  "breakingdefense.com": { lean: "center" },
  "warontherocks.com": { lean: "center" },
  "stripes.com": { lean: "center", owner: "US DoD" },
  "militarytimes.com": { lean: "center", owner: "Sightline Media" },

  // ── science, health, climate ──────────────────────────────────────────────
  "nature.com": { lean: "center", owner: "Springer Nature" },
  "sciencedaily.com": { lean: "center" },
  "phys.org": { lean: "center" },
  "newscientist.com": { lean: "center" },
  "statnews.com": { lean: "center", owner: "Boston Globe Media" },
  "kffhealthnews.org": { lean: "center", owner: "Nonprofit (KFF)" },
  "medpagetoday.com": { lean: "center", owner: "Everyday Health" },
  "insideclimatenews.org": { lean: "lean-left", owner: "Nonprofit" },
  "grist.org": { lean: "left", owner: "Nonprofit" },
  "carbonbrief.org": { lean: "center", owner: "Nonprofit" },
  "yaleclimateconnections.org": { lean: "center", owner: "Yale" },
  "yale.edu": { lean: "center", owner: "Yale" },

  // ── technology ────────────────────────────────────────────────────────────
  // Lean is shown for tech titles that regularly cover policy; the rest are
  // ownership only. A political score on a GPU review is noise.
  "theverge.com": { lean: "lean-left", owner: "Vox Media" },
  "wired.com": { lean: "lean-left", owner: "Condé Nast" },
  "arstechnica.com": { lean: "center", owner: "Condé Nast" },
  "techcrunch.com": { lean: "center" },
  "theregister.com": { lean: "center" },
  "engadget.com": {},
  "venturebeat.com": {},
  "technologyreview.com": { owner: "MIT" },
  "spectrum.ieee.org": { owner: "IEEE" },
  "ieee.org": { owner: "IEEE" },
  "the-decoder.com": {},
  "artificialintelligence-news.com": {},

  // ── cybersecurity ─────────────────────────────────────────────────────────
  "krebsonsecurity.com": { owner: "Independent" },
  "bleepingcomputer.com": {},
  "thehackernews.com": {},
  "darkreading.com": { owner: "Informa" },
  "securityweek.com": { owner: "Wired Business Media" },
  "therecord.media": { owner: "Recorded Future" },

  // ── space ─────────────────────────────────────────────────────────────────
  "nasa.gov": { owner: "US government" },
  "space.com": { owner: "Future plc" },
  "spacenews.com": {},
  "universetoday.com": { owner: "Independent" },
  "skyandtelescope.org": { owner: "AAS" },

  // ── gaming ────────────────────────────────────────────────────────────────
  "polygon.com": { owner: "Valnet" },
  "eurogamer.net": { owner: "IGN Entertainment" },
  "kotaku.com": { owner: "Keleops" },
  "gamespot.com": { owner: "Fandom" },
  "pcgamer.com": { owner: "Future plc" },
  "rockpapershotgun.com": { owner: "IGN Entertainment" },
  "gamesindustry.biz": { owner: "IGN Entertainment" },

  // ── crypto ────────────────────────────────────────────────────────────────
  // A sector where who owns the outlet is the more useful disclosure: several
  // are owned by firms with positions in what they cover.
  "coindesk.com": { owner: "Bullish" },
  "cointelegraph.com": {},
  "decrypt.co": {},
  "theblock.co": { owner: "Foresight Ventures" },
  "bitcoinmagazine.com": { owner: "BTC Inc" },
  "cryptoslate.com": {},

  // ── culture ───────────────────────────────────────────────────────────────
  "variety.com": { owner: "Penske Media" },
  "rollingstone.com": { lean: "left", owner: "Penske Media" },
  "hollywoodreporter.com": { owner: "Penske Media" },
  "avclub.com": { owner: "Paste Media" },
  "pitchfork.com": { owner: "Condé Nast" },

  // ── foreign: China ────────────────────────────────────────────────────────
  // Ownership only. Every mainland outlet is state-owned, and that is the
  // disclosure that matters; the raters' US left/right scale doesn't map onto
  // party media, and they don't rate these consistently, so no lean is shown.
  "chinanews.com.cn": { owner: "China state" },
  "xinhuaxmt.com": { owner: "China state" },
  "jiemian.com": { owner: "Shanghai state" },
  "thepaper.cn": { owner: "Shanghai state" },
  "infzm.com": { owner: "Guangdong state" },

  // ── foreign: India, Indonesia, Vietnam (ownership only, as for China) ────
  "aajtak.in": { owner: "India Today Group" },
  "amarujala.com": { owner: "Maheshwari family" },
  "indiatimes.com": { owner: "Times Group" },
  "detik.com": { owner: "CT Corp" },
  "cnnindonesia.com": { owner: "CT Corp" },
  "antaranews.com": { owner: "Indonesia state" },
  "vnexpress.net": { owner: "Vietnam state" },
  "tuoitre.vn": { owner: "Vietnam state" },
  "thanhnien.vn": { owner: "Vietnam state" },

  // ── sports ────────────────────────────────────────────────────────────────
  "espn.com": { owner: "Disney" },
  "nbcsports.com": { owner: "Comcast" },
  "cbssports.com": { owner: "Paramount Skydance" },
  "yahoo.com": { owner: "Yahoo" },
  "si.com": { owner: "Minute Media" },
  "skysports.com": { owner: "Comcast" },
  "goal.com": { owner: "Footballco" },
  "hoopshype.com": { owner: "USA Today Network" },
  "usatoday.com": { owner: "Gannett" },
  "mlbtraderumors.com": { owner: "Independent" },
  "golfdigest.com": { owner: "Discovery Golf" },
  "motorsport.com": { owner: "Motorsport Network" },
  "autosport.com": { owner: "Motorsport Network" },
  "planetf1.com": { owner: "Planet Sport" },
  "racefans.net": { owner: "Independent" },
  "crash.net": {},
  "motorsportweek.com": {},
  "frontstretch.com": { owner: "Independent" },
  "racer.com": {},
  "golf.com": { owner: "8AM Golf" },
};

// Walk the hostname up its parents so subdomains resolve without an entry each.
export function outletFor(item) {
  let host = publisherOf(item);
  while (host) {
    const hit = OUTLETS[host];
    if (hit) return { host, lean: hit.lean || null, owner: hit.owner || null };
    const dot = host.indexOf(".");
    if (dot < 0) return null;
    host = host.slice(dot + 1);
  }
  return null;
}

// What the reader actually sees, or null when we know nothing worth showing.
// Silence beats a confident label we can't stand behind.
export function sourceLabel(item) {
  const o = outletFor(item);
  if (!o || (!o.lean && !o.owner)) return null;
  return {
    owner: o.owner,
    lean: o.lean,
    leanLabel: o.lean ? LEAN_LABELS[o.lean] : null,
    leanIndex: o.lean ? LEAN_ORDER.indexOf(o.lean) : -1,
    title: [
      o.owner ? `Owner: ${o.owner}` : null,
      o.lean ? `Political lean: ${LEAN_LABELS[o.lean]} (${RATING_BASIS}, checked ${CHECKED})` : null,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

// Clean outlet names for the meta line. Feed titles are written for feed readers
// ("Al Jazeera – Breaking News, World News and Video from Al Jazeera"), so the
// newsletter never shows them: a known host gets its name here, anything else
// its bare domain. Keyed by article host; subdomains walk up like outletFor.
export const OUTLET_NAMES = {
  "apnews.com": "AP", "reuters.com": "Reuters", "npr.org": "NPR", "bbc.com": "BBC", "bbc.co.uk": "BBC",
  "theguardian.com": "The Guardian", "aljazeera.com": "Al Jazeera", "dw.com": "DW", "sky.com": "Sky News",
  "nbcnews.com": "NBC News", "abcnews.go.com": "ABC News", "cbsnews.com": "CBS News", "politico.com": "Politico",
  "thehill.com": "The Hill", "washingtonpost.com": "The Washington Post", "vox.com": "Vox", "cnbc.com": "CNBC",
  "marketwatch.com": "MarketWatch", "wsj.com": "WSJ", "businessinsider.com": "Business Insider", "fortune.com": "Fortune",
  "techcrunch.com": "TechCrunch", "theverge.com": "The Verge", "wired.com": "WIRED", "arstechnica.com": "Ars Technica",
  "engadget.com": "Engadget", "theregister.com": "The Register", "venturebeat.com": "VentureBeat",
  "technologyreview.com": "MIT Technology Review", "spectrum.ieee.org": "IEEE Spectrum", "the-decoder.com": "The Decoder",
  "artificialintelligence-news.com": "AI News", "bleepingcomputer.com": "BleepingComputer", "thehackernews.com": "The Hacker News",
  "securityweek.com": "SecurityWeek", "darkreading.com": "Dark Reading", "krebsonsecurity.com": "Krebs on Security",
  "therecord.media": "The Record", "phys.org": "Phys.org", "sciencedaily.com": "ScienceDaily", "nature.com": "Nature",
  "newscientist.com": "New Scientist", "space.com": "Space.com", "spacenews.com": "SpaceNews", "nasa.gov": "NASA",
  "universetoday.com": "Universe Today", "skyandtelescope.org": "Sky & Telescope", "statnews.com": "STAT",
  "kffhealthnews.org": "KFF Health News", "medpagetoday.com": "MedPage Today", "insideclimatenews.org": "Inside Climate News",
  "grist.org": "Grist", "e360.yale.edu": "Yale E360", "yaleclimateconnections.org": "Yale Climate Connections",
  "carbonbrief.org": "Carbon Brief", "reliefweb.int": "ReliefWeb", "warontherocks.com": "War on the Rocks",
  "defenseone.com": "Defense One", "breakingdefense.com": "Breaking Defense", "militarytimes.com": "Military Times",
  "stripes.com": "Stars and Stripes", "variety.com": "Variety", "hollywoodreporter.com": "The Hollywood Reporter",
  "rollingstone.com": "Rolling Stone", "pitchfork.com": "Pitchfork", "avclub.com": "The A.V. Club",
  "pcgamer.com": "PC Gamer", "polygon.com": "Polygon", "kotaku.com": "Kotaku", "eurogamer.net": "Eurogamer",
  "gamespot.com": "GameSpot", "gamesindustry.biz": "GamesIndustry.biz", "rockpapershotgun.com": "Rock Paper Shotgun",
  "coindesk.com": "CoinDesk", "cointelegraph.com": "Cointelegraph", "decrypt.co": "Decrypt", "theblock.co": "The Block",
  "cryptoslate.com": "CryptoSlate", "bitcoinmagazine.com": "Bitcoin Magazine", "espn.com": "ESPN", "cbssports.com": "CBS Sports",
  "si.com": "Sports Illustrated", "skysports.com": "Sky Sports", "sports.yahoo.com": "Yahoo Sports", "goal.com": "Goal",
  "golfdigest.com": "Golf Digest", "golfweek.usatoday.com": "Golfweek", "hoopshype.com": "HoopsHype",
  "mlbtraderumors.com": "MLB Trade Rumors", "profootballtalk.nbcsports.com": "ProFootballTalk", "motorsport.com": "Motorsport.com",
  "autosport.com": "Autosport", "racefans.net": "RaceFans", "planetf1.com": "PlanetF1", "crash.net": "Crash.net",
  "motorsportweek.com": "Motorsport Week", "racer.com": "RACER", "frontstretch.com": "Frontstretch",
  "lefigaro.fr": "Le Figaro", "lemonde.fr": "Le Monde", "france24.com": "France 24", "spiegel.de": "Der Spiegel",
  "zeit.de": "Die Zeit", "tagesschau.de": "Tagesschau", "nhk": "NHK", "nhk.or.jp": "NHK", "asahi.com": "Asahi Shimbun",
  "news.yahoo.co.jp": "Yahoo! Japan News", "chinanews.com.cn": "China News Service", "hani.co.kr": "Hankyoreh",
  "donga.com": "Dong-A Ilbo", "yonhapnewstv.co.kr": "Yonhap News TV", "masrawy.com": "Masrawy", "youm7.com": "Youm7",
  "almasryalyoum.com": "Al-Masry Al-Youm", "hespress.com": "Hespress", "alyaoum24.com": "Alyaoum 24", "barlamane.com": "Barlamane",
  "clarin.com": "Clarín", "lanacion.com.ar": "La Nación", "pagina12.com.ar": "Página/12", "jornada.com.mx": "La Jornada",
  "eluniversal.com.mx": "El Universal", "elfinanciero.com.mx": "El Financiero", "folha.uol.com.br": "Folha de S.Paulo",
  "g1.globo.com": "g1", "poder360.com.br": "Poder360",
  "semafor.com": "Semafor", "scmp.com": "South China Morning Post", "euronews.com": "Euronews", "cbc.ca": "CBC News",
  "axios.com": "Axios", "foxnews.com": "Fox News", "propublica.org": "ProPublica", "taskandpurpose.com": "Task & Purpose",
  "golf.com": "GOLF.com", "marktechpost.com": "MarkTechPost", "al3omk.com": "Al3omk", "jiemian.com": "Jiemian",
  "xinhuaxmt.com": "Xinhua", "thepaper.cn": "The Paper", "infzm.com": "Southern Weekly",
  "ouest-france.fr": "Ouest-France",
  "abc.net.au": "ABC Australia", "smh.com.au": "Sydney Morning Herald", "channelnewsasia.com": "CNA",
  "inquirer.net": "Inquirer", "aajtak.in": "Aaj Tak", "amarujala.com": "Amar Ujala",
  "navbharattimes.indiatimes.com": "Navbharat Times", "detik.com": "Detik", "cnnindonesia.com": "CNN Indonesia",
  "antaranews.com": "Antara", "vnexpress.net": "VnExpress", "tuoitre.vn": "Tuổi Trẻ", "thanhnien.vn": "Thanh Niên",
};

// The name the reader sees for an item's outlet. Google News links point at
// news.google.com, so its publisher is the " - Publisher" end of the headline.
export function outletName(item) {
  const host = publisherOf(item);
  if (!/\./.test(host)) return String(item?.source || "").trim();
  if (host === "news.google.com") return /\s[-–]\s([^-–]{1,60})$/.exec(item?.title || "")?.[1]?.trim() || "Google News";
  for (let h = host; h; h = h.includes(".") ? h.slice(h.indexOf(".") + 1) : "") {
    if (OUTLET_NAMES[h]) return OUTLET_NAMES[h];
  }
  return host;
}
