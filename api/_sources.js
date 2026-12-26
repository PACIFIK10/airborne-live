// Everything that knows about upstream ADS-B providers lives here. The leading
// underscore stops Vercel exposing this file as its own endpoint.
//
// All three are free community networks for non-commercial use and return the
// same record format, so they are interchangeable.

const REQUEST_TIMEOUT_MS = 6000;
const MIN_GAP_MS = 1100; // the backups allow one request per second
const RATE_LIMIT_REST_MS = 30000;
const REFUSED_REST_MS = 10 * 60000;
const ERROR_REST_MS = 10000;
const MAX_REST_MS = 10 * 60000;

const SOURCES = [
  {
    name: 'adsb.lol',
    area: (lat, lon, dist) => `https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/${dist}`,
    callsign: (c) => `https://api.adsb.lol/v2/callsign/${c}`,
  },
  {
    name: 'airplanes.live',
    area: (lat, lon, dist) => `https://api.airplanes.live/v2/point/${lat}/${lon}/${dist}`,
    callsign: (c) => `https://api.airplanes.live/v2/callsign/${c}`,
  },
  {
    name: 'adsb.fi',
    area: (lat, lon, dist) =>
      `https://opendata.adsb.fi/api/v3/lat/${lat}/lon/${lon}/dist/${dist}`,
    callsign: (c) => `https://opendata.adsb.fi/api/v2/callsign/${c}`,
  },
];

// Per-source state, shared by every request a warm instance handles.
const state = new Map(SOURCES.map((s) => [s.name, { restUntil: 0, reason: '', nextAt: 0 }]));

/**
 * Asks each source in turn. `accept` decides whether an answer is good enough
 * to stop at. A source that rate-limits or refuses us is left alone for a
 * while instead of being asked again on the next request.
 */
export async function querySources(kind, args, accept = () => true) {
  const failures = [];
  const answers = [];

  for (const source of SOURCES) {
    const s = state.get(source.name);
    const now = Date.now();

    if (now < s.restUntil) {
      failures.push(`${source.name}: ${s.reason}, paused`);
      continue;
    }

    // Reserve the next free slot so parallel requests stay under the limit.
    const slot = Math.max(now, s.nextAt);
    s.nextAt = slot + MIN_GAP_MS;
    if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));

    try {
      const raw = await fetchJson(source[kind](...args));
      const answer = { source: source.name, records: raw?.ac || raw?.aircraft || [] };
      answers.push(answer);
      if (accept(answer)) return { answer, answers, failures };
    } catch (err) {
      s.restUntil = Date.now() + (err.restMs ?? ERROR_REST_MS);
      s.reason = err.message;
      failures.push(`${source.name}: ${err.message}`);
    }
  }

  return { answer: null, answers, failures };
}

/** Seconds until at least one source may be asked again. */
export function retryAfterSec() {
  const soonest = Math.min(...[...state.values()].map((s) => s.restUntil));
  return Math.max(5, Math.ceil((soonest - Date.now()) / 1000));
}

async function fetchJson(url) {
  // Without a timeout a stalled upstream connection hangs until the platform
  // kills the function, which produces a far less useful error.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'airborne-live (+https://airborne-live.vercel.app)',
      },
    });

    if (!response.ok) {
      const err = new Error(`HTTP ${response.status}`);
      if (response.status === 429) {
        const asked = Number(response.headers.get('retry-after')) * 1000;
        err.restMs = Math.min(MAX_REST_MS, Math.max(RATE_LIMIT_REST_MS, asked || 0));
      } else if (response.status === 401 || response.status === 403) {
        err.restMs = REFUSED_REST_MS;
      }
      throw err;
    }
    return await response.json();
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('timed out');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// Upstream fields: flight (callsign), hex, lat, lon, alt_baro (feet or the
// string "ground"), gs (knots), track (degrees), baro_rate (feet per minute),
// r (registration), t (ICAO type), squawk.
export function normalise(ac) {
  // Number(null) is 0, so a missing position must be ruled out first.
  if (ac.lat == null || ac.lon == null) return null;
  const lat = Number(ac.lat);
  const lon = Number(ac.lon);
  const id = String(ac.hex || '').trim().toLowerCase();
  if (!id || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const onGround = ac.alt_baro === 'ground';
  return {
    id,
    callsign: text(ac.flight),
    registration: text(ac.r),
    type: text(ac.t),
    squawk: text(ac.squawk),
    lat,
    lon,
    altFt: onGround ? 0 : toNumber(ac.alt_baro),
    speedKt: toNumber(ac.gs),
    headingDeg: toNumber(ac.track),
    verticalRateFpm: toNumber(ac.baro_rate),
    onGround,
    seenSec: toNumber(ac.seen_pos),
  };
}

function text(value) {
  return String(value || '').trim() || null;
}

function toNumber(value) {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
