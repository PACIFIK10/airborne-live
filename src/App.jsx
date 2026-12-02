import { useMemo, useRef, useState } from 'react';
import FlightMap from './FlightMap';
import { useFlights } from './useFlights';

const START_CENTRE = [39.95, -74.9]; // Philadelphia / South Jersey
const START_ZOOM = 8;

// How far a finger has to travel on the sheet header before it counts as a
// swipe rather than a tap.
const SWIPE_PX = 30;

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

  const { flights, status, getTrail } = useFlights(bounds);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    const matched = term
      ? flights.filter((f) =>
          [f.callsign, f.registration, f.type, f.id].some(
            (v) => v && v.toLowerCase().includes(term)
          )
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
              {status.error ? 'no data' : `${flights.length} in view`}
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

        <label className="search">
          <span className="visually-hidden">Search aircraft</span>
          <input
            type="search"
            value={query}
            placeholder="Callsign, registration or type"
            enterKeyHint="search"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>

        {status.error && (
          <div className="notice" role="alert">
            <strong>Flight data stopped arriving.</strong>
            <span>{status.error}</span>
            <span>The map keeps the last positions it received.</span>
          </div>
        )}

        <div className="strips">
          {visible.length === 0 && !status.error && (
            <p className="empty">
              {status.loading
                ? 'Waiting for the first positions.'
                : 'Nothing matches here. Zoom out or clear the search.'}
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
          Positions from {status.source || 'adsb.lol'}, refreshed every 12 seconds.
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
