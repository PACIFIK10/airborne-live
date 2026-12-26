// Serverless function: live aircraft inside a map bounding box.
//
// The frontend sends a box. The upstream networks work in centre-point +
// radius, so we convert, then filter the results back down to the box.

import { normalise, querySources, retryAfterSec } from './_sources.js';

const CACHE_TTL_MS = 10000;
const STALE_TTL_MS = 60000;
const MAX_AIRCRAFT = 1500;

// Cached in module scope. Vercel reuses a warm function instance between
// requests, so repeat callers inside the TTL get the cached copy instead of
// hitting the upstream API again.
const cache = new Map();

export default async function handler(req, res) {
  const names = ['lamin', 'lomin', 'lamax', 'lomax'];
  const [lamin, lomin, lamax, lomax] = names.map((n) => parseFloat(req.query[n]));

  if (![lamin, lomin, lamax, lomax].every(Number.isFinite)) {
    res.status(400).json({
      error: 'Missing map bounds.',
      detail: 'Expected numeric lamin, lomin, lamax and lomax query values.',
    });
    return;
  }

  const box = { lamin, lomin, lamax, lomax };
  const lat = (lamin + lamax) / 2;
  const lon = (lomin + lomax) / 2;
  const radiusNm = boxRadiusNm(box);

  // Round the cache key so small map nudges reuse the same upstream response.
  const key = [lat.toFixed(1), lon.toFixed(1), Math.round(radiusNm / 10) * 10].join(':');
  const hit = cache.get(key);
  const age = hit ? Date.now() - hit.updated : Infinity;

  const send = (entry, extra) => {
    const flights = entry.all.filter((f) => inBox(f, box)).slice(0, MAX_AIRCRAFT);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=8');
    res.status(200).json({
      source: entry.source,
      updated: entry.updated,
      count: flights.length,
      flights,
      ...extra,
    });
  };

  if (age < CACHE_TTL_MS) {
    send(hit, { cached: true });
    return;
  }

  const { answer, failures } = await querySources('area', [
    lat.toFixed(4),
    lon.toFixed(4),
    radiusNm,
  ]);

  if (answer) {
    const entry = {
      source: answer.source,
      updated: Date.now(),
      all: answer.records.map(normalise).filter(Boolean),
    };
    remember(key, entry);
    send(entry, { cached: false });
    return;
  }

  // Slightly old positions are more useful than none.
  if (age < STALE_TTL_MS) {
    send(hit, { cached: true, stale: true });
    return;
  }

  const wait = retryAfterSec();
  res.setHeader('Retry-After', String(wait));
  res.setHeader('Cache-Control', 'no-store');
  res.status(503).json({
    error: 'No flight data source responded.',
    detail: failures.join(' | '),
    retryAfterSec: wait,
  });
}

function remember(key, entry) {
  for (const [k, v] of cache) {
    if (Date.now() - v.updated > STALE_TTL_MS) cache.delete(k);
  }
  cache.set(key, entry);
}

function inBox(f, box) {
  return f.lat >= box.lamin && f.lat <= box.lamax && f.lon >= box.lomin && f.lon <= box.lomax;
}

// Half the diagonal of the bounding box, in nautical miles. One degree of
// latitude is 60 NM; longitude degrees shrink towards the poles by cos(lat).
function boxRadiusNm({ lamin, lomin, lamax, lomax }) {
  const centreLat = (lamin + lamax) / 2;
  const halfLatNm = ((lamax - lamin) / 2) * 60;
  const halfLonNm = ((lomax - lomin) / 2) * 60 * Math.cos((centreLat * Math.PI) / 180);
  const radius = Math.sqrt(halfLatNm ** 2 + halfLonNm ** 2);
  return Math.min(250, Math.max(5, Math.round(radius)));
}
