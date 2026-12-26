import { useMemo, useRef, useState } from 'react';
import FlightMap from './FlightMap';
import { useFlights } from './useFlights';
import { isLookupable, toCallsign } from './flightNumber';

const START_CENTRE = [39.95, -74.9]; // Philadelphia / South Jersey
const START_ZOOM = 8;

// How far a finger has to travel on the sheet header before it counts as a
// swipe rather than a tap.
const SWIPE_PX = 30;

// How long a flight found by search stays on the map if the area feed, which
// may come from a different network, does not include it.
const FOUND_TTL_MS = 60000;

const SEARCH_ATTEMPTS = 4;
const MAX_SEARCH_WAIT_SEC = 15;

// The free feeds turn away the odd request when busy, so wait as long as the
// server suggests and try again before giving up.
async function searchWorldwide(callsign) {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(`/api/search?q=${encodeURIComponent(callsign)}`);
    const data = await response.json();
    if (response.ok) return data;
    const waitSec = data?.retryAfterSec || 4;
    if (response.status !== 503 || attempt === SEARCH_ATTEMPTS || waitSec > MAX_SEARCH_WAIT_SEC) {
      throw new Error(data?.detail || data?.error);
    }
    await new Promise((resolve) => setTimeout(resolve, waitSec * 1000));
  }
}

export default function App() {
  const [bounds, setBounds] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [followId, setFollowId] = useState(null);
  const [query, setQuery] = useState('');
  // On phones the panel is a bottom sheet over a full-screen map. Closed, it
  // shows only the header and the selected aircraft; open, the full list.
  // On wider screens the panel is always fully visible and this is ignored.
  const [sheetOpen, setSheetOpen] = useState(false);
  const touchStartY = useRef(null);

  // Result of the last worldwide search: { busy, message, flight, at }.
  const [lookup, setLookup] = useState(null);

  const { flights: areaFlights, status, getTrail } = useFlights(bounds);

  const flights = useMemo(() => {
    const found = lookup?.flight;
    if (!found || Date.now() - lookup.at > FOUND_TTL_MS) return areaFlights;
    if (areaFlights.some((f) => f.id === found.id)) return areaFlights;
    return [...areaFlights, found];
  }, [areaFlights, lookup]);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    // "EY 206" on a ticket is "ETD206" on the radio, so match either.
    const callsign = toCallsign(query).toLowerCase();
    const matched = term
      ? flights.filter((f) =>
          [f.callsign, f.registration, f.type, f.id].some((v) => {
            const value = v && v.toLowerCase();
            return value && (value.includes(term) || (callsign && value.includes(callsign)));
          })
        )
      : flights;

    return [...matched].sort((a, b) => (b.altFt ?? 0) - (a.altFt ?? 0)).slice(0, 120);
  }, [flights, query]);

  const selected = useMemo(
    () => (selectedId ? flights.find((f) => f.id === selectedId) || null : null),
    [flights, selectedId]
  );

  const selectStrip = (id) => {
    setSelectedId(id);
    setFollowId(id);
    // On a phone, picking from the list should reveal the aircraft on the map.
    setSheetOpen(false);
  };

  const canLookup = isLookupable(query);

  const findAnywhere = async (event) => {
    event.preventDefault();
    if (!canLookup || lookup?.busy) return;
    const callsign = toCallsign(query);

    const onMap = flights.find((f) => f.callsign === callsign);
    if (onMap) {
      setLookup(null);
      selectStrip(onMap.id);
      return;
    }

    setLookup({ busy: true, message: `Looking for ${callsign}…` });
    try {
      const data = await searchWorldwide(callsign);

      if (!data.flight) {
        setLookup({
          message: `${callsign} isn't being picked up right now. It may not have departed, may have landed, or may be out of receiver range, which is common over oceans.`,
        });
        return;
      }
      setLookup({ flight: data.flight, at: Date.now() });
      selectStrip(data.flight.id);
    } catch (err) {
      setLookup({ message: `The free flight data feeds are over their limit, so the search couldn't run. Try again later. (${err.message})` });
    }
  };

  const clearSelection = () => {
    setSelectedId(null);
    setFollowId(null);
  };

  const onMapBackgroundTap = () => {
    clearSelection();
    setSheetOpen(false);
  };

  const onHeadTouchStart = (event) => {
    touchStartY.current = event.touches[0].clientY;
  };

  const onHeadTouchEnd = (event) => {
    if (touchStartY.current == null) return;
    const dy = event.changedTouches[0].clientY - touchStartY.current;
    touchStartY.current = null;
    if (dy < -SWIPE_PX) setSheetOpen(true);
    else if (dy > SWIPE_PX) setSheetOpen(false);
  };

  return (
    <div className="shell">
      <aside className={`panel${sheetOpen ? ' is-open' : ''}`} aria-label="Flights">
        <header
          className="panel-head"
          onTouchStart={onHeadTouchStart}
          onTouchEnd={onHeadTouchEnd}
        >
          <button
            type="button"
            className="sheet-grabber"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => setSheetOpen((open) => !open)}
          />
          <div className="panel-title">
            <h1>Airborne</h1>
            <p className="count">
              {status.error
                ? 'waiting for data'
                : status.updatedAt
                  ? `${flights.length} in view`
                  : 'connecting…'}
              {status.updatedAt && !status.error && (
                <span className="stamp">
                  {' '}
                  updated {new Date(status.updatedAt).toLocaleTimeString()}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            className="sheet-toggle"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen((open) => !open)}
          >
            {sheetOpen ? 'Map' : 'List'}
            <span aria-hidden="true">{sheetOpen ? ' ▾' : ' ▴'}</span>
          </button>
        </header>

        {selected && <SelectedCard flight={selected} onClose={clearSelection} />}

        <form className="search" role="search" onSubmit={findAnywhere}>
          <label className="search-field">
            <span className="visually-hidden">Search aircraft</span>
            <input
              type="search"
              value={query}
              placeholder="Flight number, reg. or type"
              enterKeyHint="search"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              onChange={(event) => {
                setQuery(event.target.value);
                // Drop an old message, but keep a found flight on the map.
                setLookup((l) => (l?.flight ? l : null));
              }}
            />
          </label>
          <button type="submit" className="search-go" disabled={!canLookup || lookup?.busy}>
            Find
          </button>
        </form>

        {lookup?.message && (
          <p className="lookup" role="status">
            {lookup.message}
          </p>
        )}

        {status.error && (
          <div className="notice" role="alert">
            <strong>The free flight data feeds are busy.</strong>
            <span>Retrying automatically. The map keeps the last positions it received.</span>
            <span>{status.error}</span>
          </div>
        )}

        <div className="strips">
          {visible.length === 0 && !status.error && (
            <p className="empty">
              {!status.updatedAt
                ? 'Waiting for the first positions.'
                : canLookup
                  ? 'Not in this part of the map. Tap Find to look everywhere.'
                  : query
                    ? 'Nothing matches here. Try a full flight number, such as EY 206.'
                    : 'No aircraft are being picked up here.'}
            </p>
          )}

          {visible.map((flight) => (
            <Strip
              key={flight.id}
              flight={flight}
              selected={flight.id === selectedId}
              onSelect={() => selectStrip(flight.id)}
            />
          ))}
        </div>

        <footer className="panel-foot">
          Positions from {status.source || 'adsb.fi'}, refreshed every 20 seconds.
          Movement between refreshes is estimated from heading and speed.
        </footer>
      </aside>

      <main className="stage">
        <FlightMap
          centre={START_CENTRE}
          zoom={START_ZOOM}
          flights={flights}
          selectedId={selectedId}
          followId={followId}
          flyTo={lookup?.flight || null}
          onSelect={setSelectedId}
          onBackgroundTap={onMapBackgroundTap}
          onBoundsChange={setBounds}
          getTrail={getTrail}
        />
      </main>
    </div>
  );
}

function SelectedCard({ flight, onClose }) {
  const name = flight.callsign || flight.registration || flight.id.toUpperCase();

  return (
    <section className="selected" aria-label={`Selected aircraft ${name}`}>
      <div className="selected-head">
        <span className="selected-call">{name}</span>
        <span className="selected-type">{flight.type || 'type unknown'}</span>
        <button type="button" className="selected-close" onClick={onClose} aria-label="Clear selection">
          ×
        </button>
      </div>
      <dl className="selected-data">
        <div>
          <dt>Altitude</dt>
          <dd>{flight.onGround ? 'ground' : formatFeet(flight.altFt)}</dd>
        </div>
        <div>
          <dt>Speed</dt>
          <dd>{formatKnots(flight.speedKt)}</dd>
        </div>
        <div>
          <dt>Heading</dt>
          <dd>{Number.isFinite(flight.headingDeg) ? `${Math.round(flight.headingDeg)}°` : '—'}</dd>
        </div>
        <div>
          <dt>Vert. rate</dt>
          <dd>{formatRate(flight.verticalRateFpm)}</dd>
        </div>
        <div>
          <dt>Reg.</dt>
          <dd>{flight.registration || '—'}</dd>
        </div>
        <div>
          <dt>Squawk</dt>
          <dd>{flight.squawk || '—'}</dd>
        </div>
      </dl>
    </section>
  );
}

function Strip({ flight, selected, onSelect }) {
  const climb = flight.verticalRateFpm;
  const trend = !climb || Math.abs(climb) < 200 ? 'level' : climb > 0 ? 'climbing' : 'descending';

  return (
    <button
      type="button"
      className={`strip${selected ? ' is-selected' : ''}`}
      onClick={onSelect}
    >
      <span className="strip-call">{flight.callsign || flight.registration || flight.id.toUpperCase()}</span>
      <span className="strip-type">{flight.type || '—'}</span>
      <span className="strip-alt">
        {flight.onGround ? 'ground' : formatFeet(flight.altFt)}
        <em className={`trend trend-${trend}`}>{trendMark(trend)}</em>
      </span>
      <span className="strip-speed">{formatKnots(flight.speedKt)}</span>
    </button>
  );
}

function trendMark(trend) {
  if (trend === 'climbing') return '↑';
  if (trend === 'descending') return '↓';
  return '·';
}

function formatFeet(value) {
  if (!Number.isFinite(value)) return '—';
  return `${Math.round(value).toLocaleString()} ft`;
}

function formatKnots(value) {
  if (!Number.isFinite(value)) return '—';
  return `${Math.round(value)} kt`;
}

function formatRate(value) {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) < 200) return 'level';
  return `${value > 0 ? '+' : '−'}${Math.abs(Math.round(value)).toLocaleString()} fpm`;
}
