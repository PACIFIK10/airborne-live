import { useEffect } from 'react';
import { MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import AircraftLayer from './AircraftLayer';

// A muted basemap keeps the aircraft as the only saturated thing on screen.
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION =
  '&copy; OpenStreetMap contributors &middot; aircraft data <a href="https://adsb.lol">adsb.lol</a>, <a href="https://airplanes.live">airplanes.live</a>, <a href="https://adsb.fi">adsb.fi</a>';

export default function FlightMap({
  centre,
  zoom,
  flights,
  selectedId,
  onSelect,
  onBackgroundTap,
  onBoundsChange,
  getTrail,
  followId,
  flyTo,
}) {
  return (
    <MapContainer
      center={centre}
      zoom={zoom}
      minZoom={4}
      zoomControl={false}
      className="map"
      preferCanvas
    >
      <TileLayer url={TILES} attribution={ATTRIBUTION} />
      <BoundsReporter onBoundsChange={onBoundsChange} />
      <BackgroundTap onTap={onBackgroundTap} />
      <FlyTo target={flyTo} />
      <FollowAircraft flights={flights} followId={followId} />
      <AircraftLayer
        flights={flights}
        selectedId={selectedId}
        onSelect={onSelect}
        getTrail={getTrail}
      />
    </MapContainer>
  );
}

function BoundsReporter({ onBoundsChange }) {
  const map = useMap();

  const report = () => {
    const b = map.getBounds();
    onBoundsChange({
      lamin: b.getSouth(),
      lomin: b.getWest(),
      lamax: b.getNorth(),
      lomax: b.getEast(),
      // Rounded key: polling restarts only on a real change of view, not on
      // every pixel of a drag.
      key: [
        b.getSouth().toFixed(1),
        b.getWest().toFixed(1),
        b.getNorth().toFixed(1),
        b.getEast().toFixed(1),
      ].join(','),
    });
  };

  useEffect(report, []);
  useMapEvents({ moveend: report, zoomend: report });

  return null;
}

// A tap on empty map clears the selection. Marker clicks don't bubble to the
// map, so selecting an aircraft never triggers this.
function BackgroundTap({ onTap }) {
  useMapEvents({ click: () => onTap && onTap() });
  return null;
}

// Jumps to a flight found by the worldwide search. No fly-over animation: on a
// trip across the globe it would load map tiles nobody needs.
function FlyTo({ target }) {
  const map = useMap();

  useEffect(() => {
    if (target) map.setView([target.lat, target.lon], 8, { animate: false });
  }, [target, map]);

  return null;
}

function FollowAircraft({ flights, followId }) {
  const map = useMap();

  useEffect(() => {
    if (!followId) return;
    const target = flights.find((f) => f.id === followId);
    if (target) {
      map.panTo([target.lat, target.lon], { animate: true, duration: 0.6 });
    }
    // Pans when a strip is chosen, not on every poll.
  }, [followId]);

  return null;
}
