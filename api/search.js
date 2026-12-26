// Serverless function: find one flight anywhere in the world by flight number
// ("EY 206") or callsign ("ETD206").

import { normalise, querySources, retryAfterSec } from './_sources.js';
import { isLookupable, toCallsign } from '../src/flightNumber.js';

const CACHE_TTL_MS = 10000;
const cache = new Map();

export default async function handler(req, res) {
  const callsign = toCallsign(req.query.q);

  if (!isLookupable(callsign)) {
    res.status(400).json({ error: 'Enter a full flight number, such as EY 206.' });
    return;
  }

  const hit = cache.get(callsign);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    res.status(200).json(hit.payload);
    return;
  }

  const locate = (answer) =>
    answer.records.map(normalise).find((f) => f && f.callsign === callsign) || null;

  // Each network has different receivers, so an empty answer from one is not
  // the end of the search.
  const { answer, answers, failures } = await querySources('callsign', [callsign], locate);

  if (!answers.length) {
    const wait = retryAfterSec();
    res.setHeader('Retry-After', String(wait));
    res.status(503).json({
      error: 'No flight data source responded.',
      detail: failures.join(' | '),
      retryAfterSec: wait,
    });
    return;
  }

  const payload = {
    callsign,
    flight: answer ? locate(answer) : null,
    source: answer?.source || null,
    checked: answers.map((a) => a.source),
    failures,
  };

  if (cache.size > 200) cache.clear();
  cache.set(callsign, { at: Date.now(), payload });
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=8');
  res.status(200).json(payload);
}
