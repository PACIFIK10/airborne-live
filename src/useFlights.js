import { useCallback, useEffect, useRef, useState } from 'react';

const POLL_INTERVAL_MS = 12000;
const TRAIL_LENGTH = 30;
// Wait for the map to settle before fetching, so a long drag across the world
// costs one request instead of dozens.
const SETTLE_MS = 600;
const MAX_BACKOFF_MS = 60000;
// The free networks turn away the odd request when busy. One miss is invisible
// because planes keep moving by estimate, so only a run of them is reported.
const FAILURES_BEFORE_NOTICE = 4;

/**
 * Polls /api/flights for the visible map area and keeps a short position
 * history per aircraft so trails can be drawn.
 *
 * Only the visible bounding box is requested. Asking for the whole world and
 * discarding most of it would be slower and heavier for no benefit.
 */
export function useFlights(bounds) {
  const [flights, setFlights] = useState([]);
  const [status, setStatus] = useState({
    loading: false,
    error: null,
    updatedAt: null,
    source: null,
  });

  const trailsRef = useRef(new Map());
  const boundsRef = useRef(bounds);
  const inFlightRef = useRef(null);
  const failuresRef = useRef(0);
  const nextAllowedRef = useRef(0);

  boundsRef.current = bounds;

  // Resolves to the number of milliseconds to wait before the next request, or
  // null when a newer request has replaced this one.
  const load = useCallback(async () => {
    const box = boundsRef.current;
    if (!box) return POLL_INTERVAL_MS;

    // Drop any request still running: its bounds are already stale.
    if (inFlightRef.current) inFlightRef.current.abort();
    const controller = new AbortController();
    inFlightRef.current = controller;

    setStatus((s) => ({ ...s, loading: true }));

    const params = new URLSearchParams({
      lamin: box.lamin.toFixed(4),
      lomin: box.lomin.toFixed(4),
      lamax: box.lamax.toFixed(4),
      lomax: box.lomax.toFixed(4),
    });

    try {
      const response = await fetch(`/api/flights?${params}`, {
        signal: controller.signal,
      });
      const data = await response.json();

      if (!response.ok) {
        const failure = new Error(data?.detail || data?.error || `HTTP ${response.status}`);
        failure.retryMs = Number(data?.retryAfterSec) * 1000 || 0;
        throw failure;
      }

      const next = Array.isArray(data.flights) ? data.flights : [];
      recordTrails(trailsRef.current, next);

      setFlights(next);
      setStatus({
        loading: false,
        error: null,
        updatedAt: Date.now(),
        source: data.source || null,
      });
      failuresRef.current = 0;
      return POLL_INTERVAL_MS;
    } catch (err) {
      if (err.name === 'AbortError') return null;
      failuresRef.current += 1;
      const report = failuresRef.current >= FAILURES_BEFORE_NOTICE;
      setStatus((s) => ({ ...s, loading: false, error: report ? err.message : null }));
      // The server knows when a source is free again. Without that hint, back
      // off: 12 s, 24 s, 48 s, then 60 s.
      const backoff = POLL_INTERVAL_MS * 2 ** (failuresRef.current - 1);
      return Math.min(MAX_BACKOFF_MS, err.retryMs || backoff);
    }
  }, []);

  useEffect(() => {
    if (!bounds) return undefined;
    let timer = null;
    let stopped = false;

    const schedule = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(tick, ms);
    };

    const tick = async () => {
      // A hidden tab has nobody looking at it, so it asks for nothing.
      if (document.hidden) return;
      const wait = await load();
      if (wait == null) return;
      // Moving the map must not cut a back-off short.
      nextAllowedRef.current = failuresRef.current ? Date.now() + wait : 0;
      if (!stopped) schedule(wait);
    };

    const start = () => schedule(Math.max(SETTLE_MS, nextAllowedRef.current - Date.now()));
    const onVisibility = () => {
      if (!document.hidden) start();
    };

    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // Keyed on rounded bounds supplied by the caller, so tiny map movements do
    // not restart polling.
  }, [bounds?.key, load]);

  const getTrail = useCallback((id) => trailsRef.current.get(id) || [], []);

  return { flights, status, getTrail, refresh: load };
}

function recordTrails(store, flights) {
  const seen = new Set();

  for (const flight of flights) {
    seen.add(flight.id);
    const history = store.get(flight.id) || [];
    const last = history[history.length - 1];

    if (!last || last[0] !== flight.lat || last[1] !== flight.lon) {
      history.push([flight.lat, flight.lon]);
      if (history.length > TRAIL_LENGTH) history.shift();
      store.set(flight.id, history);
    }
  }

  // Forget aircraft that have left the area, or the map would leak memory
  // over a long session.
  for (const id of store.keys()) {
    if (!seen.has(id)) store.delete(id);
  }
}
