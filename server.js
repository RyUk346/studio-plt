import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import crypto from "crypto";
import cookieParser from "cookie-parser";
import OpenAI from "openai";
import { openDatabase } from "./server/db.js";
import { createGoogle } from "./server/google.js";
import { createMail } from "./server/mail.js";
import { createAdminRouter } from "./server/admin.js";
import { signedInAdmin } from "./server/auth.js";
import { messageForScreen } from "./server/messages.js";
import { leaderboardForScreen, routineForScreen } from "./server/screenData.js";

const app = express();
// Nginx runs on this machine; trust it for the visitor's real IP.
app.set("trust proxy", "loopback");
app.use(cors());
app.use(express.json());
app.use(cookieParser());

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

const SCREEN_LOGIN_TOKEN = process.env.SCREEN_LOGIN_TOKEN;
const AUTH_COOKIE_SECRET = process.env.AUTH_COOKIE_SECRET;
const AUTH_COOKIE_NAME = "hg_screen_auth";

const PORT = process.env.PORT || 3000;
const URL_PREFIX = process.env.URL_PREFIX || "/studio-plt";

// EXTERNAL paths (browser-visible, used in redirects & HTML)
const LOGIN_PATH = `${URL_PREFIX}/Login`;

// INTERNAL paths (used to match req.path, after the prefix is removed below)
// Pages that need the screen login: all the widgets (reception), and only the
// message (studio).
const SCREEN_ROUTES = { reception: "/Layer1", studio: "/Studio" };
const screenFrom = (value) =>
  Object.hasOwn(SCREEN_ROUTES, String(value)) ? String(value) : "reception";

// Nginx may or may not strip URL_PREFIX before forwarding. Remove it here when
// it's still present, so routes and the screen login check work either way.
app.use((req, res, next) => {
  const rest = req.url.slice(URL_PREFIX.length);
  if (req.url.startsWith(URL_PREFIX) && /^([/?]|$)/.test(rest)) {
    req.url = rest.startsWith("/") ? rest : `/${rest}`;
  }
  next();
});

const store = openDatabase();
// The site's public address, used for links in emails and Google's way back.
// Set explicitly rather than read from the request, which a visitor could fake.
const APP_URL = (process.env.APP_URL || `http://localhost:${PORT}${URL_PREFIX}`).replace(/\/$/, "");
const google = createGoogle({
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  redirectUri: `${APP_URL}/api/admin/google/callback`,
});
app.use("/api/admin", createAdminRouter(store, { google, mail: createMail(), appUrl: APP_URL }));

const openai = OPENAI_API_KEY ? new OpenAI({ apiKey: OPENAI_API_KEY }) : null;

/* Review text check. Matches whole words and flags one only if it STARTS with
   a profanity: that still catches "fucking" and "shitty", while "who really"
   isn't mistaken for a banned word. OpenAI moderation sits behind this.

   NOTE: intentionally duplicated from src/utils/messageFilter.js
   (isReviewTextSafe) rather than imported, so the server has no dependency
   on src/ at runtime. Keep the two lists in step. */
const coreProfanity = [
  "fuck",
  "fuk",
  "shit",
  "bitch",
  "bastard",
  "asshole",
  "arsehole",
  "ashole",
  "cunt",
  "dick",
  "piss",
  "slut",
  "whore",
];

function isReviewTextSafe(text = "") {
  const words = String(text)
    .toLowerCase()
    .replace(/[@4]/g, "a")
    .replace(/[!1|]/g, "i")
    .replace(/[$5]/g, "s")
    .replace(/[0]/g, "o")
    .replace(/[3]/g, "e")
    .replace(/[7]/g, "t")
    .split(/[^a-z]+/)
    .filter(Boolean)
    .map((word) => word.replace(/(.)\1+/g, "$1"));

  return !words.some((word) =>
    coreProfanity.some((bad) => word.startsWith(bad.replace(/(.)\1+/g, "$1"))),
  );
}

async function isAiMessageSafe(text = "") {
  const cleanText = String(text || "").trim();

  if (!cleanText) return true;

  if (!openai) {
    console.warn("OPENAI_API_KEY missing. Holding for review.");
    return "unknown";
  }

  try {
    const moderation = await openai.moderations.create({
      model: "omni-moderation-latest",
      input: cleanText,
    });

    return !moderation.results?.[0]?.flagged;
  } catch (error) {
    console.error("AI moderation failed:", error?.message || error);
    return "unknown";
  }
}

function sign(value) {
  return crypto
    .createHmac("sha256", AUTH_COOKIE_SECRET || "")
    .update(value)
    .digest("hex");
}

function createCookieValue() {
  const payload = "authorized";
  const signature = sign(payload);
  return `${payload}.${signature}`;
}

function verifyCookie(cookieValue) {
  if (!cookieValue || typeof cookieValue !== "string") return false;

  const [payload, signature] = cookieValue.split(".");
  if (!payload || !signature) return false;

  return payload === "authorized" && signature === sign(payload);
}

// ---------------- Weather (met.no primary, Open-Meteo fallback) ----------------
//
// The in-store screen's browser is locked down to this origin and cannot
// reach external weather APIs directly (cross-origin request -> "Failed to
// fetch"). It also can't use Open-Meteo's free tier reliably: that tier is
// non-commercial only and has been returning 502s / blocking commercial IPs.
//
// So the server fetches weather on the browser's behalf via a provider chain:
//   PRIMARY  : met.no (Norwegian Met Institute, powers Yr) — free, no key,
//              licensed for COMMERCIAL use. Requires an identifying
//              User-Agent with contact info or it returns 403.
//   FALLBACK : Open-Meteo — used automatically if met.no fails. Set
//              OPEN_METEO_API_KEY to use the paid/commercial host.
//
// Both providers are normalised into the same shape, so the frontend widget
// (which reads data.current.* and data.daily.*) stays unchanged.

const WEATHER_LAT = Number(process.env.VITE_WEATHER_LAT) || 51.5072; // set yours
const WEATHER_LON = Number(process.env.VITE_WEATHER_LON) || -0.1276; // set yours
const OPEN_METEO_API_KEY = process.env.OPEN_METEO_API_KEY || "";
const OPEN_METEO_HOST = OPEN_METEO_API_KEY
  ? "https://customer-api.open-meteo.com"
  : "https://api.open-meteo.com";
const OPEN_METEO_KEY_PARAM = OPEN_METEO_API_KEY
  ? `&apikey=${OPEN_METEO_API_KEY}`
  : "";

// met.no REQUIRES an identifying User-Agent with contact info, or it returns 403.
// A website is enough; set WEATHER_CONTACT in .env to send something else.
const WEATHER_CONTACT =
  process.env.WEATHER_CONTACT || "+https://hyperglow.co.uk";
const WEATHER_HEADERS = {
  "User-Agent": `StudioPLTScreen/1.0 (${WEATHER_CONTACT})`,
  Accept: "application/json",
};

// met.no uses text symbol_codes; the frontend speaks numeric WMO codes (as
// Open-Meteo returns). Translate to the nearest WMO code.
function metnoSymbolToWmo(symbol = "") {
  const s = String(symbol)
    .replace(/_(day|night|polartwilight)$/, "")
    .toLowerCase();
  if (s === "clearsky") return 0;
  if (s === "fair") return 1;
  if (s === "partlycloudy") return 2;
  if (s === "cloudy") return 3;
  if (s === "fog") return 45;
  if (/^lightrain(showers)?$/.test(s)) return 61; // light rain / drizzle band
  if (s.includes("sleet")) return 66; // freezing-rain band
  if (s.includes("snow")) return 73;
  if (s.includes("thunder")) return 95;
  if (s.includes("rain")) return 63; // any remaining rain
  return 3; // safe default: cloudy
}

const metnoIsDay = (symbol = "") => (/_night$/.test(symbol) ? 0 : 1);

// Europe/London "today" (YYYY-MM-DD) + UTC offset (+HH:MM), computed inline.
function londonTodayAndOffset() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZoneName: "shortOffset",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const today = `${map.year}-${map.month}-${map.day}`;
  const m = (map.timeZoneName || "GMT").match(/GMT([+-]\d{1,2})(?::?(\d{2}))?/);
  let offset = "+00:00";
  if (m) {
    const sign = m[1].startsWith("-") ? "-" : "+";
    const hh = String(Math.abs(Number(m[1]))).padStart(2, "0");
    offset = `${sign}${hh}:${m[2] || "00"}`;
  }
  return { today, offset };
}

// Fetch met.no and normalise to Open-Meteo's shape.
async function fetchFromMetNo(lat, lon) {
  const fRes = await fetch(
    `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`,
    { headers: WEATHER_HEADERS },
  );
  if (!fRes.ok) throw new Error(`met.no forecast failed: ${fRes.status}`);
  const fData = await fRes.json();
  const series = fData?.properties?.timeseries;
  if (!Array.isArray(series) || !series.length) {
    throw new Error("met.no forecast: empty timeseries");
  }

  const now = series[0];
  const instant = now?.data?.instant?.details || {};
  const nextHour = now?.data?.next_1_hours || now?.data?.next_6_hours || {};
  const symbol = nextHour?.summary?.symbol_code || "";
  const curTemp = Number(instant.air_temperature);

  const { today, offset } = londonTodayAndOffset();

  // Daily max/min derived from the hourly series for today (London date).
  const temps = series
    .filter(
      (e) =>
        new Date(e.time)
          .toLocaleString("sv-SE", { timeZone: "Europe/London" })
          .slice(0, 10) === today,
    )
    .map((e) => Number(e?.data?.instant?.details?.air_temperature))
    .filter((n) => Number.isFinite(n));
  const tMax = temps.length ? Math.max(...temps) : curTemp;
  const tMin = temps.length ? Math.min(...temps) : curTemp;

  // Sunrise / sunset (separate met.no endpoint).
  const sRes = await fetch(
    `https://api.met.no/weatherapi/sunrise/3.0/sun?lat=${lat}&lon=${lon}` +
      `&date=${today}&offset=${encodeURIComponent(offset)}`,
    { headers: WEATHER_HEADERS },
  );
  if (!sRes.ok) throw new Error(`met.no sunrise failed: ${sRes.status}`);
  const sData = await sRes.json();
  const sunrise = sData?.properties?.sunrise?.time;
  const sunset = sData?.properties?.sunset?.time;
  if (!sunrise || !sunset) throw new Error("met.no sunrise: missing times");

  return {
    source: "met.no",
    current: {
      temperature_2m: curTemp,
      weather_code: metnoSymbolToWmo(symbol),
      is_day: metnoIsDay(symbol),
    },
    daily: {
      sunrise: [sunrise],
      sunset: [sunset],
      temperature_2m_max: [tMax],
      temperature_2m_min: [tMin],
    },
  };
}

// Open-Meteo fallback, normalised to the same shape.
async function fetchFromOpenMeteo(lat, lon) {
  const url =
    `${OPEN_METEO_HOST}/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,weather_code` +
    `&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min` +
    `&timezone=auto` +
    OPEN_METEO_KEY_PARAM;
  const res = await fetch(url, { headers: WEATHER_HEADERS });
  if (!res.ok) throw new Error(`Open-Meteo failed: ${res.status}`);
  const data = await res.json();
  if (!data?.current) throw new Error("Open-Meteo: missing current");
  return {
    source: "open-meteo",
    current: data.current,
    daily: data.daily || {},
  };
}

// Provider chain: met.no first, Open-Meteo as automatic fallback. Retries
// once per provider to ride out transient blips.
async function fetchWeatherNormalised(lat, lon) {
  const providers = [
    () => fetchFromMetNo(lat, lon),
    () => fetchFromOpenMeteo(lat, lon),
  ];
  let lastErr;
  for (const provider of providers) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        return await provider();
      } catch (err) {
        lastErr = err;
        console.warn(
          `[weather] provider attempt ${attempt} failed:`,
          err.message,
        );
        if (attempt < 2) await new Promise((r) => setTimeout(r, 400));
      }
    }
  }
  throw lastErr || new Error("All weather providers failed");
}

const WEATHER_TTL_MS = 5 * 60 * 1000; // 5 minutes
let weatherCache = null; // { data, timestamp }

app.get("/api/weather", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    if (weatherCache && Date.now() - weatherCache.timestamp < WEATHER_TTL_MS) {
      return res.json(weatherCache.data);
    }
    const data = await fetchWeatherNormalised(WEATHER_LAT, WEATHER_LON);
    weatherCache = { data, timestamp: Date.now() };
    return res.json(data);
  } catch (error) {
    console.error("api/weather error:", error.message);
    // Serve stale cache rather than breaking the widget on a transient blip.
    if (weatherCache) return res.json(weatherCache.data);
    return res.status(502).json({ error: error.message });
  }
});

/* ──────────────────────────────────────────────────────────────────────────
   API: Momence reviews (proxy for the screen's ReviewsCarousel widget)

   Studio PLT collects class reviews inside Momence. Their website embeds
   Momence's own reviews.js plugin, but that plugin renders its own markup
   and can't be styled to match this board — so we read the SAME public
   endpoint the plugin calls and render the data ourselves.

   Why this runs server-side rather than straight from the browser:
     1. The signature (`s=`) stays out of the client bundle.
     2. The in-store screen can't always reach external APIs directly —
        exactly the reason /api/weather is proxied too.
     3. One cached upstream call serves every refresh, instead of the
        screen hammering Momence every hour.

   Only 5-star reviews WITH written text are kept (a large share of Momence
   reviews are star-only), newest first, capped at MOMENCE_REVIEWS_MAX.

   Setup — add to .env:
     MOMENCE_HOST_ID=113154
     MOMENCE_SIGNATURE=<the `s=` value from the embed snippet>
   ────────────────────────────────────────────────────────────────────────── */
const MOMENCE_HOST_ID = process.env.MOMENCE_HOST_ID || "";
const MOMENCE_SIGNATURE = process.env.MOMENCE_SIGNATURE || "";
const MOMENCE_REVIEWS_TTL_MS = 60 * 60 * 1000; // refresh upstream hourly
const MOMENCE_REVIEWS_MAX = 6; // reviews kept and shown
const MOMENCE_PAGE_SIZE = 20; // per upstream request
const MOMENCE_MAX_PAGES = 5; // stop digging after 100 reviews

let momenceReviewsCache = null; // { data: { reviews }, timestamp }

async function fetchMomenceReviewPage(page = 0) {
  const url =
    `https://api.momence.com/host-plugins/host/${MOMENCE_HOST_ID}/reviews` +
    `?pageSize=${MOMENCE_PAGE_SIZE}` +
    `&page=${page}` +
    `&isFullLastNameVisible=false` +
    `&isTextOnlyEnabled=false` +
    `&isSessionAndTeacherInfoEnabled=true` +
    `&s=${encodeURIComponent(MOMENCE_SIGNATURE)}`;

  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error(`Momence reviews HTTP ${res.status}`);
  }

  return res.json();
}

// "Studio PLT | Barre x Reformer (Women only)" → "Barre x Reformer (Women only)"
function cleanSessionName(name = "") {
  return String(name).split("|").pop().trim();
}

// Keep only 5-star reviews that have written text (skip star-only ratings)
// and normalise them into the shape the widget renders.
function extractFiveStarWithText(json) {
  const out = [];

  for (const r of json?.payload || []) {
    const text = String(r.comment || "").trim();
    if (!text) continue;
    if (Number(r.grade) !== 5) continue;

    const timestamp = new Date(r.createdAt).getTime();

    out.push({
      id: r.id ?? null,
      name: String(r.reviewerName || "").trim() || "Studio member",
      rating: 5,
      text,
      timestamp: Number.isFinite(timestamp) ? timestamp : 0,
      avatarUrl: r.reviewerProfileImage || null,
      sessionName: cleanSessionName(r.sessionName),
      teacherName: String(r.teacherFullName || "").trim(),
    });
  }

  return out;
}

/* ---------------- Review moderation ----------------------------------
   Momence reviews come from verified, paying members on Studio PLT's own
   platform, so the risk profile is far lower than public Google reviews.
   Two layers are applied:

     Layer 1 — deterministic word filter (isReviewTextSafe)
     Layer 2 — OpenAI omni-moderation endpoint  (isAiMessageSafe)

   Verdicts are cached per review id — reviews are immutable once posted,
   so each one is ever checked at most once.

   Layer 1 fails CLOSED (no OpenAI dependency, so a rejection is real).
   Layer 2 fails OPEN: isAiMessageSafe returns true / false / "unknown",
   and "unknown" (no API key, or OpenAI unreachable) is treated as a pass —
   the review already cleared the word filter and came from a verified
   member, so an OpenAI outage shouldn't blank the whole panel. To fail
   closed instead, see the marked line in isReviewSafeToShow below.

   Note: an "unknown" verdict is NOT cached, so it gets re-checked on the
   next refresh once OpenAI is reachable again.
   --------------------------------------------------------------------- */
const momenceModerationCache = new Map(); // review key -> boolean (safe)

async function isReviewSafeToShow(review) {
  const text = String(review?.text || "").trim();
  const name = String(review?.name || "").trim();
  if (!text) return false;

  const key = review.id || `${name}|${review.timestamp}`;
  if (momenceModerationCache.has(key)) return momenceModerationCache.get(key);

  // Layer 1 — deterministic word filter (word-boundary aware, see above)
  if (!isReviewTextSafe(text) || !isReviewTextSafe(name)) {
    console.log(`[reviews] word filter rejected review by "${name}"`);
    momenceModerationCache.set(key, false);
    return false;
  }

  // Layer 2 — OpenAI moderation. Returns true / false / "unknown".
  const verdict = await isAiMessageSafe(text);

  // ↓ fail-open line: use `verdict !== true` here to fail CLOSED instead.
  if (verdict === false) {
    console.log(`[reviews] AI moderation rejected review by "${name}"`);
    momenceModerationCache.set(key, false);
    return false;
  }

  if (verdict === "unknown") {
    // Don't cache — re-check next refresh once OpenAI is reachable again.
    console.warn(
      `[reviews] moderation unavailable — showing "${key}" on word filter alone`,
    );
    return true;
  }

  momenceModerationCache.set(key, true);
  return true;
}

async function filterReviewsForDisplay(reviews) {
  const safe = [];
  for (const review of reviews) {
    if (await isReviewSafeToShow(review)) safe.push(review);
  }
  return safe;
}

// Page through Momence newest-first until we have MOMENCE_REVIEWS_MAX safe
// reviews with text, or we run out of pages.
async function refreshMomenceReviews() {
  let kept = [];
  let page = 0;

  while (kept.length < MOMENCE_REVIEWS_MAX && page < MOMENCE_MAX_PAGES) {
    const json = await fetchMomenceReviewPage(page);
    const batch = await filterReviewsForDisplay(extractFiveStarWithText(json));

    kept = [...kept, ...batch];

    const { pagination } = json || {};
    const seen = (page + 1) * MOMENCE_PAGE_SIZE;
    if (!pagination || seen >= (pagination.totalCount || 0)) break;

    page += 1;
  }

  const reviews = kept
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, MOMENCE_REVIEWS_MAX);

  momenceReviewsCache = { data: { reviews }, timestamp: Date.now() };
  return reviews;
}

// Collapse concurrent refreshes into one. Without this, several requests
// arriving on a cold cache each start their own upstream pull AND their own
// moderation pass over the same reviews.
let momenceRefreshInFlight = null;

function refreshMomenceReviewsOnce() {
  if (!momenceRefreshInFlight) {
    momenceRefreshInFlight = refreshMomenceReviews().finally(() => {
      momenceRefreshInFlight = null;
    });
  }
  return momenceRefreshInFlight;
}

app.get("/api/reviews", async (req, res) => {
  res.set("Cache-Control", "no-store");

  // Not configured yet — return an empty list so the widget just hides and
  // the board stays on the leaderboard.
  if (!MOMENCE_HOST_ID || !MOMENCE_SIGNATURE) {
    return res.json({ reviews: [] });
  }

  try {
    if (
      momenceReviewsCache &&
      Date.now() - momenceReviewsCache.timestamp < MOMENCE_REVIEWS_TTL_MS
    ) {
      return res.json(momenceReviewsCache.data);
    }

    const reviews = await refreshMomenceReviewsOnce();
    return res.json({ reviews });
  } catch (error) {
    console.error("api/reviews error:", error.message);
    // Serve stale cache rather than breaking the widget on a transient blip.
    if (momenceReviewsCache) {
      return res.json(momenceReviewsCache.data);
    }
    return res.status(502).json({ reviews: [], error: error.message });
  }
});

// API: OPTIONAL manual refresh — the hourly TTL above picks new reviews up
// on its own, this is just a "show it right now" shortcut. Open in a browser.
app.get("/api/refresh-reviews", async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!MOMENCE_HOST_ID || !MOMENCE_SIGNATURE) {
    return res
      .status(400)
      .json({ error: "MOMENCE_HOST_ID / MOMENCE_SIGNATURE are not set" });
  }

  try {
    momenceReviewsCache = null; // drop the cache, force a live pull
    const reviews = await refreshMomenceReviewsOnce();
    return res.json({ success: true, count: reviews.length, reviews });
  } catch (error) {
    console.error("api/refresh-reviews error:", error.message);
    return res.status(502).json({ error: error.message });
  }
});

/* ──────────────────────────────────────────────────────────────────────────
   API: Google reviews (proxy for the screen's Google reviews panel)

   Reads PUBLIC Google reviews via SerpApi's google_maps_reviews engine. No
   Google Business Profile login needed, and the SerpApi key stays server-side.

   IMPORTANT — use a SerpApi key that belongs to THIS project. Bru Café has its
   own key and its own monthly quota; sharing one key would have the two
   screens eating each other's allowance.

   Setup — add to .env:
     SERPAPI_API_KEY=<key from https://serpapi.com/manage-api-key>
     GOOGLE_PLACE_ID=      (optional — see auto-resolution below)
     GOOGLE_PLACE_QUERY=Studio PLT Oadby

   QUOTA: SerpApi's free tier is 100 searches/month. At a 6h TTL this makes
   ~4 calls/day ≈ 120/month, which OVERSHOOTS the free tier — this key needs a
   paid plan. Raise GOOGLE_REVIEWS_TTL_MS to 12h (~60/month) to fit the free
   tier instead. The first seed can cost up to GOOGLE_REVIEWS_SEED_PAGES calls,
   and resolving the place id costs one more (once, unless pinned in .env).
   ────────────────────────────────────────────────────────────────────────── */
const SERPAPI_API_KEY = process.env.SERPAPI_API_KEY || "";
// Google Maps "data_id" — the 0x...:0x... hex identifying the place. If left
// blank we resolve it from GOOGLE_PLACE_QUERY on first use and log it; pin the
// logged value here afterwards to save a lookup on every server restart.
const GOOGLE_PLACE_ID = process.env.GOOGLE_PLACE_ID || "";
const GOOGLE_PLACE_QUERY = process.env.GOOGLE_PLACE_QUERY || "Studio PLT Oadby";

const GOOGLE_REVIEWS_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const GOOGLE_REVIEWS_MAX = 6; // 5-star reviews kept and shown
// Max pages walked while the kept list is still short. Most Google ratings
// are star-only, so finding 6 WITH text can mean digging well past page 1.
// Only pages actually needed are fetched, so this costs quota only when the
// list can't be filled sooner.
const GOOGLE_REVIEWS_SEED_PAGES = 8;

let googleReviewsCache = null; // { data: { reviews }, timestamp }
let resolvedGooglePlaceId = GOOGLE_PLACE_ID; // filled in by the resolver below

// Resolve the Maps data_id from a place name, once per process. Biased to the
// studio's coordinates (reused from the weather config) so a generic name
// can't match a same-named business elsewhere.
async function resolveGooglePlaceId() {
  if (resolvedGooglePlaceId) return resolvedGooglePlaceId;

  const url =
    "https://serpapi.com/search.json?engine=google_maps&type=search&hl=en" +
    `&q=${encodeURIComponent(GOOGLE_PLACE_QUERY)}` +
    `&ll=${encodeURIComponent(`@${WEATHER_LAT},${WEATHER_LON},15z`)}` +
    `&api_key=${encodeURIComponent(SERPAPI_API_KEY)}`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`SerpApi place lookup HTTP ${res.status}`);

  const json = await res.json();
  if (json.error) throw new Error(`SerpApi: ${json.error}`);

  // A precise query lands on place_results; a broader one returns local_results.
  const dataId = json.place_results?.data_id || json.local_results?.[0]?.data_id;
  const title = json.place_results?.title || json.local_results?.[0]?.title;

  if (!dataId) {
    throw new Error(
      `Could not resolve a Google place for "${GOOGLE_PLACE_QUERY}"`,
    );
  }

  resolvedGooglePlaceId = dataId;
  console.log(
    `[google-reviews] resolved "${title || GOOGLE_PLACE_QUERY}" -> data_id ${dataId}\n` +
      `[google-reviews] pin this in .env to skip the lookup: GOOGLE_PLACE_ID=${dataId}`,
  );

  return dataId;
}

async function fetchSerpReviewPage(pageToken = null, forceFresh = false) {
  const dataId = await resolveGooglePlaceId();

  const url =
    "https://serpapi.com/search.json?engine=google_maps_reviews" +
    `&data_id=${encodeURIComponent(dataId)}` +
    "&sort_by=newestFirst&hl=en" +
    `&api_key=${encodeURIComponent(SERPAPI_API_KEY)}` +
    // Auto pulls are 6h apart (beyond SerpApi's cache) so they get fresh data
    // without no_cache. Only the manual endpoint forces a live scrape.
    (forceFresh ? "&no_cache=true" : "") +
    (pageToken ? `&next_page_token=${encodeURIComponent(pageToken)}` : "");

  const res = await fetch(url);
  if (!res.ok) throw new Error(`SerpApi HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`SerpApi: ${json.error}`);
  return json;
}

// Keep only 5-star reviews that have written text (skip star-only ratings).
function extractGoogleFiveStarWithText(json) {
  const out = [];
  for (const r of json.reviews || []) {
    const rating = Number(r.rating) || 0;
    const text = (r.snippet || "").trim();
    if (rating !== 5 || !text) continue;
    out.push({
      id: r.review_id || r.link || null,
      name: r.user?.name || "Google user",
      avatarUrl: r.user?.thumbnail || "",
      text,
      rating,
      timestamp: r.iso_date ? Date.parse(r.iso_date) : 0,
    });
  }
  return out;
}

/* ---------------- Google review moderation -------------------------------
   Two independent switches, because the three layers reject at wildly
   different rates and only one of them was actually starving the panel:

   Layer 1 — word filter        ON by default.  Blocks profanity. Google does
                                NOT screen swearing, so without this a 5-star
                                review saying "f***ing great" reaches the
                                screen. Rejects rarely.
   Layer 2 — OpenAI moderation  Always on. Free, catches genuinely harmful
                                content. Rejects almost never.
   Layer 3 — LLM judge          OFF by default. Throws out anything faintly
                                backhanded or complaint-shaped, which is what
                                cut the panel to 3 of 6. Re-enable with
                                GOOGLE_REVIEWS_STRICT_MODERATION=true (this
                                also switches to fail-CLOSED).

   Rejections don't cost slots: the seed loop keeps walking pages until it has
   GOOGLE_REVIEWS_MAX clean reviews, so a blocked one is simply replaced by
   the next good one down the list.
   ------------------------------------------------------------------------- */
// Layer 1. Set GOOGLE_REVIEWS_WORD_FILTER=false to allow profanity through.
const GOOGLE_WORD_FILTER = process.env.GOOGLE_REVIEWS_WORD_FILTER !== "false";
// Layer 3 + fail-closed behaviour.
const GOOGLE_STRICT_MODERATION =
  process.env.GOOGLE_REVIEWS_STRICT_MODERATION === "true";
const googleModerationCache = new Map(); // review key -> boolean (safe)

const GOOGLE_REVIEW_MODERATION_PROMPT = `You are a strict content moderator for a public display screen at Studio PLT, a Pilates studio in Oadby, UK. You are given the text of a Google review that will be shown on a large in-studio monitor visible to everyone present, including children.

Even though the review carries a 5-star rating, the TEXT itself may still be unsuitable for public display.

Approve ONLY if the review is a positive, family-friendly customer review appropriate for a public screen.

Reject if the review contains ANY of the following:
- negative or backhanded remarks about the studio, its classes, instructors, prices, or service (e.g. "great class but the changing rooms were dirty", "5 stars but overpriced")
- complaints or comments against business policies (booking, cancellation, memberships)
- profanity, slang, crude or vulgar language, including disguised/leetspeak spellings
- insults, personal attacks, or mockery of any person or group
- comments about anyone's body, weight, or appearance that could read as judgemental
- demotivational, depressing, or unpleasant content
- political, religious, adult, or otherwise sensitive content
- personal information (phone numbers, emails, addresses)
- spam, advertising, or promotion of other businesses

Respond in JSON ONLY:
{"status": "approved" OR "rejected", "reason": "<short reason>"}`;

// Layer 3 — LLM judge. Returns { status: "approved" | "rejected" | "unknown" }.
async function moderateGoogleReview(text = "") {
  if (!openai) {
    console.warn("OPENAI_API_KEY missing. Google review held from display.");
    return { status: "unknown" };
  }

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: GOOGLE_REVIEW_MODERATION_PROMPT },
        { role: "user", content: text },
      ],
    });

    const raw = response.choices[0]?.message?.content?.trim() || "";
    const parsed = JSON.parse(raw);
    return parsed.status === "approved" || parsed.status === "rejected"
      ? parsed
      : { status: "unknown" };
  } catch (error) {
    console.error(
      "Google review moderation LLM failed:",
      error?.message || error,
    );
    return { status: "unknown" };
  }
}

async function isGoogleReviewSafeToShow(review) {
  const text = String(review?.text || "").trim();
  const name = String(review?.name || "").trim();
  if (!text) return false;

  // Policy is part of the cache key, so flipping either switch doesn't reuse
  // verdicts reached under the other policy.
  const policy = `${GOOGLE_WORD_FILTER ? "w" : "-"}${GOOGLE_STRICT_MODERATION ? "s" : "-"}`;
  const key = `${policy}:${review.id || `${name}|${review.timestamp}`}`;
  if (googleModerationCache.has(key)) return googleModerationCache.get(key);

  // Layer 1 — word filter. Blocks profanity Google itself doesn't screen.
  if (GOOGLE_WORD_FILTER) {
    if (!isReviewTextSafe(text) || !isReviewTextSafe(name)) {
      console.log(`[google-reviews] L1 word-filter rejected "${name}"`);
      googleModerationCache.set(key, false);
      return false;
    }
  }

  // Layer 2 — OpenAI moderation. Always on.
  const aiSafe = await isAiMessageSafe(text);
  if (aiSafe === false) {
    console.log(`[google-reviews] L2 AI moderation rejected "${name}"`);
    googleModerationCache.set(key, false);
    return false;
  }

  // Layer 3 — LLM judge. STRICT ONLY. This is the layer that was rejecting
  // anything faintly backhanded and starving the panel.
  if (GOOGLE_STRICT_MODERATION) {
    const verdict = await moderateGoogleReview(text);

    if (aiSafe === "unknown" || verdict.status === "unknown") {
      // Strict mode fails CLOSED: hide now, retry on the next refresh.
      console.warn(`[google-reviews] moderation unavailable — holding "${key}"`);
      return false;
    }

    const safe = verdict.status === "approved";
    if (!safe) {
      console.log(
        `[google-reviews] L3 judge rejected "${name}" — ${verdict.reason || "no reason"}`,
      );
    }
    googleModerationCache.set(key, safe);
    return safe;
  }

  // Relaxed mode fails OPEN: an OpenAI outage shouldn't empty the panel.
  // Not cached, so it gets a real verdict on the next refresh.
  if (aiSafe === "unknown") {
    console.warn(`[google-reviews] moderation unavailable — showing "${key}"`);
    return true;
  }

  googleModerationCache.set(key, true);
  return true;
}

// Moderate a batch, preserving order. Sequential to stay gentle on rate
// limits — worst case is a handful of new reviews per 6h refresh.
async function filterGoogleReviewsForDisplay(reviews) {
  const safe = [];
  for (const review of reviews) {
    if (await isGoogleReviewSafeToShow(review)) safe.push(review);
  }
  return safe;
}

// Merge incoming into existing, de-dupe by id, keep the newest MAX.
function mergeGoogleReviews(existing, incoming) {
  const seen = new Map();
  for (const r of [...incoming, ...existing]) {
    const key = r.id || `${r.name}|${r.timestamp}`;
    if (!seen.has(key)) seen.set(key, r);
  }
  return [...seen.values()]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, GOOGLE_REVIEWS_MAX);
}

// New reviews always land on PAGE 1 (newest-first), so each refresh only needs
// page 1 — we merge any new 5-star-with-text reviews into the kept list of 6.
// Deeper pages are only walked while the list is still short (first-time seed).
/* Funnel counters from the last refresh. When the panel isn't full this is
   what tells you WHY — not enough reviews on the listing, too few with
   written text, or moderation rejecting them. Surfaced by
   /api/refresh-google-reviews and logged after every refresh. */
let googleReviewsStats = null;

async function refreshGoogleReviews(forceFresh = false) {
  const current = googleReviewsCache?.data?.reviews || [];
  const stats = {
    wordFilter: GOOGLE_WORD_FILTER,
    llmJudge: GOOGLE_STRICT_MODERATION,
    pagesFetched: 0,
    reviewsSeen: 0,
    fiveStarWithText: 0,
    rejectedByModeration: 0,
    ranOutOfPages: false,
  };

  const takePage = async (json) => {
    stats.pagesFetched += 1;
    stats.reviewsSeen += (json.reviews || []).length;

    const candidates = extractGoogleFiveStarWithText(json);
    stats.fiveStarWithText += candidates.length;

    const safe = await filterGoogleReviewsForDisplay(candidates);
    stats.rejectedByModeration += candidates.length - safe.length;

    return safe;
  };

  let json = await fetchSerpReviewPage(null, forceFresh); // page 1 (newest)
  let merged = mergeGoogleReviews(current, await takePage(json));

  let pageToken = json.serpapi_pagination?.next_page_token || null;
  let page = 1;
  while (
    merged.length < GOOGLE_REVIEWS_MAX &&
    pageToken &&
    page < GOOGLE_REVIEWS_SEED_PAGES
  ) {
    json = await fetchSerpReviewPage(pageToken, forceFresh);
    merged = mergeGoogleReviews(merged, await takePage(json));
    pageToken = json.serpapi_pagination?.next_page_token || null;
    page += 1;
  }

  // Distinguish "Google has no more reviews" from "we hit our own page cap".
  stats.ranOutOfPages = !pageToken;
  stats.kept = merged.length;
  googleReviewsStats = stats;

  if (merged.length < GOOGLE_REVIEWS_MAX) {
    console.warn(
      `[google-reviews] only ${merged.length}/${GOOGLE_REVIEWS_MAX} slots filled — ` +
        `scanned ${stats.reviewsSeen} reviews over ${stats.pagesFetched} page(s); ` +
        `${stats.fiveStarWithText} were 5-star with text; ` +
        `${stats.rejectedByModeration} rejected by moderation ` +
        `(wordFilter=${stats.wordFilter}, llmJudge=${stats.llmJudge}); ` +
        (stats.ranOutOfPages
          ? "reached the end of the listing."
          : `stopped at the ${GOOGLE_REVIEWS_SEED_PAGES}-page cap — raise GOOGLE_REVIEWS_SEED_PAGES to dig deeper.`),
    );
  } else {
    console.log(
      `[google-reviews] filled ${merged.length}/${GOOGLE_REVIEWS_MAX} from ${stats.pagesFetched} page(s)`,
    );
  }

  googleReviewsCache = { data: { reviews: merged }, timestamp: Date.now() };
  return merged;
}

// Collapse concurrent refreshes into one — SerpApi calls are quota-metered, so
// duplicate in-flight pulls are worse here than they are for Momence.
let googleRefreshInFlight = null;

function refreshGoogleReviewsOnce(forceFresh = false) {
  if (!googleRefreshInFlight) {
    googleRefreshInFlight = refreshGoogleReviews(forceFresh).finally(() => {
      googleRefreshInFlight = null;
    });
  }
  return googleRefreshInFlight;
}

app.get("/api/google-reviews", async (req, res) => {
  res.set("Cache-Control", "no-store");

  // No key configured yet — return an empty list so the panel just hides and
  // the board skips straight past that phase of the rotation.
  if (!SERPAPI_API_KEY) {
    return res.json({ reviews: [] });
  }

  try {
    if (
      googleReviewsCache &&
      Date.now() - googleReviewsCache.timestamp < GOOGLE_REVIEWS_TTL_MS
    ) {
      return res.json(googleReviewsCache.data);
    }

    const reviews = await refreshGoogleReviewsOnce();
    return res.json({ reviews });
  } catch (error) {
    console.error("api/google-reviews error:", error.message);
    // Serve stale cache rather than breaking the panel on a transient blip.
    if (googleReviewsCache) {
      return res.json(googleReviewsCache.data);
    }
    return res.status(502).json({ reviews: [], error: error.message });
  }
});

// API: OPTIONAL manual refresh. Forces a live scrape and merges anything new
// into the kept list. Open in a browser; reports how many are on screen.
// NOTE: each call spends SerpApi quota — don't put this on a timer.
app.get("/api/refresh-google-reviews", async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!SERPAPI_API_KEY) {
    return res.status(400).json({ error: "SERPAPI_API_KEY is not set" });
  }

  try {
    const reviews = await refreshGoogleReviewsOnce(true);
    return res.json({
      success: true,
      count: reviews.length,
      target: GOOGLE_REVIEWS_MAX,
      dataId: resolvedGooglePlaceId,
      // Funnel breakdown — if count < target, this says why.
      stats: googleReviewsStats,
      reviews,
    });
  } catch (error) {
    console.error("api/refresh-google-reviews error:", error.message);
    return res.status(502).json({ error: error.message });
  }
});

app.get("/server-login", (req, res) => {
  try {
    const token = String(req.query.token || "");

    if (!SCREEN_LOGIN_TOKEN) {
      return res.status(500).send("Missing SCREEN_LOGIN_TOKEN");
    }

    if (!AUTH_COOKIE_SECRET) {
      return res.status(500).send("Missing AUTH_COOKIE_SECRET");
    }

    if (token !== SCREEN_LOGIN_TOKEN) {
      return res.status(401).send("Invalid token");
    }

    res.cookie(AUTH_COOKIE_NAME, createCookieValue(), {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      maxAge: 1000 * 60 * 60 * 24 * 365 * 10, // ~10 years — effectively permanent
      path: "/",
    });

    return res.send(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>Authorizing Device</title>
          <style>
            body {
              margin: 0;
              min-height: 100vh;
              display: flex;
              align-items: center;
              justify-content: center;
              background: #000;
              color: #fff;
              font-family: Arial, sans-serif;
            }
            .card {
              text-align: center;
              padding: 32px;
              border: 1px solid rgba(255,255,255,0.12);
              background: rgba(255,255,255,0.05);
              border-radius: 24px;
              backdrop-filter: blur(10px);
            }
            .title {
              font-size: 32px;
              font-weight: 700;
              margin-bottom: 12px;
            }
            .sub {
              color: rgba(255,255,255,0.7);
              font-size: 18px;
            }
          </style>
          <script>
            setTimeout(() => {
              window.location.replace("${URL_PREFIX}${SCREEN_ROUTES[screenFrom(req.query.screen)]}");
            }, 1200);
          </script>
        </head>
        <body>
          <div class="card">
            <div class="title">Device authorized</div>
            <div class="sub">Opening the screen...</div>
          </div>
        </body>
      </html>
    `);
  } catch (error) {
    return res.status(500).send(error.message || "Login error");
  }
});

app.get("/server-logout", (req, res) => {
  res.clearCookie(AUTH_COOKIE_NAME, { path: "/" });
  return res.redirect(LOGIN_PATH);
});

app.use((req, res, next) => {
  const requestPath = req.path.toLowerCase(); // React Router ignores case too

  const isScreen = Object.values(SCREEN_ROUTES)
    .map((route) => route.toLowerCase())
    .some((route) => requestPath === route || requestPath.startsWith(`${route}/`));

  if (!isScreen) {
    return next();
  }

  const cookieValue = req.cookies[AUTH_COOKIE_NAME];

  // Signed-in admins can look at the screen from the admin panel.
  if (verifyCookie(cookieValue) || signedInAdmin(store, req)) {
    return next();
  }

  return res.redirect(LOGIN_PATH);
});

// Screen data, stored in SQLite and edited in the admin panel. The path is
// from when this read Google Sheets; screens already open still use it.
app.get("/api/sheets", (req, res) => {
  res.set("Cache-Control", "no-store");

  if (req.query.type === "leaderboard") return res.json(leaderboardForScreen(store));
  if (req.query.type === "routine") return res.json(routineForScreen(store));
  return res.status(400).json({ error: "Invalid type" });
});

// The message on ?screen= now, if any. `now` lets the screen end it on time even
// if the screen's own clock is wrong. Screens already open don't say which they
// are: those are the reception.
app.get("/api/message", (req, res) => {
  res.set("Cache-Control", "no-store");
  const now = Date.now();
  const message = store.getCurrentMessage(now, screenFrom(req.query.screen));
  return res.json({ now, message: messageForScreen(message, APP_URL) });
});

// Where a message's QR code leads: counts the scan, then opens its link.
app.get("/api/go/:id", (req, res) => {
  res.set("Cache-Control", "no-store");
  const link = store.scanMessage(Number(req.params.id));
  return link ? res.redirect(link) : res.status(404).send("This link is no longer available.");
});

// Another brand's widget: a plain page with its own link, outside URL_PREFIX and
// without the screen login. Not part of the React app, so it needs no build.
app.use("/healand-clinic", express.static(path.join(__dirname, "healand-clinic")));

app.use(express.static(path.join(__dirname, "dist")));

app.use((req, res) => {
  res.sendFile(path.join(__dirname, "dist", "index.html"));
});

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
