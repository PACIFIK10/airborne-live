# Airborne — live flight map

**Live: [airborne-live.vercel.app](https://airborne-live.vercel.app)**

Airborne is a real-time map of aircraft currently in the air. It shows every
transponder-equipped flight inside the visible map area, moving continuously
between data updates, colored by altitude, and searchable by callsign,
registration or aircraft type. It works in desktop and mobile browsers.

The frontend is React and Leaflet. A single serverless function on Vercel
fetches positions from [adsb.lol](https://adsb.lol), a community network of
ADS-B receivers, and the app needs no API keys or user accounts.

<img alt="Aircraft over the New York and Philadelphia corridor, coloured by altitude" src="https://github.com/user-attachments/assets/9ab1b881-febc-4375-a9e9-ff415cda49b6" />

## Features

- **Live positions for the visible area.** Only aircraft inside the current
  map view are requested, refreshed every 12 seconds. Panning or zooming
  fetches the new area.
- **Continuous motion.** Between refreshes, each aircraft is moved forward
  along its heading at its ground speed, so planes glide across the map
  instead of jumping every 12 seconds.
- **Altitude coloring.** Each marker is colored by altitude band and rotated
  to the aircraft's track.

  | Band | Color |
  |---|---|
  | On the ground | Grey |
  | Up to 10,000 ft | Orange |
  | 10,000–24,000 ft | Amber |
  | 24,000–34,000 ft | Green |
  | Above 34,000 ft | Blue |

- **Flight strips.** A side panel lists up to 120 aircraft in view, highest
  first, styled after the paper flight progress strips used in air traffic
  control. Each strip shows callsign, aircraft type, altitude with a
  climb/descent indicator, and ground speed.
- **Search.** Filters the list by callsign, registration, ICAO type code or
  transponder hex code.
- **Selected-aircraft detail.** Selecting an aircraft, on the map or in the
  list, highlights it, pans the map to it, draws its recent track, and shows
  its altitude, speed, heading, vertical rate, registration and squawk code.
- **Mobile layout.** On phones the map fills the screen and the flight list
  becomes a bottom sheet that can be swiped open and closed.
- **Graceful failure.** If the data feed stops, the map keeps the last known
  positions and shows what went wrong instead of going blank.

## Architecture

```mermaid
flowchart LR
    A[adsb.lol<br/>ADS-B network] -->|JSON, centre + radius| B[api/flights.js<br/>Vercel serverless]
    A2[adsb.one<br/>fallback] -.-> B
    B -->|normalised flights<br/>for the bounding box| C[useFlights<br/>polling hook]
    C --> D[App<br/>panel, search, selection]
    C --> E[AircraftLayer<br/>Leaflet markers + animation loop]
    E --> F[FlightMap<br/>Leaflet + OpenStreetMap tiles]
```

The project has two halves that share only one contract: the shape of a flight
object. The serverless function is the only code that knows where data comes
from, and nothing in the frontend depends on the upstream provider.

### Backend: `api/flights.js`

A single Vercel serverless function sits between the browser and the data
source.

1. **Bounding box to radius.** The browser sends the map's south, west, north
   and east edges. adsb.lol answers by centre point and radius, so the function
   computes the box's centre and half its diagonal in nautical miles (one
   degree of latitude is 60 NM; a degree of longitude is scaled by the cosine
   of the latitude). The radius is kept between 5 and 250 NM.
2. **Fetch with timeout and fallback.** Each upstream request is cut off after
   8 seconds. If adsb.lol fails, adsb.one is tried with the same query. If
   both fail, the response is an error that names each failure.
3. **Normalisation.** Upstream records use short field names and mixed types
   (altitude can be a number or the string `"ground"`). Each record becomes a
   consistent object: `id`, `callsign`, `registration`, `type`, `squawk`,
   `lat`, `lon`, `altFt`, `speedKt`, `headingDeg`, `verticalRateFpm`,
   `onGround`. Records without a position or outside the requested box are
   dropped, and the response is capped at 1,500 aircraft.
4. **Caching.** Responses are cached in the function's memory for 8 seconds,
   keyed on a rounded centre and radius, so small map movements and
   simultaneous visitors reuse one upstream call. A matching `s-maxage` header
   lets Vercel's edge cache do the same.

### Data hook: `src/useFlights.js`

`useFlights` polls the function every 12 seconds with the current map bounds.
Polling restarts only when the view changes meaningfully (bounds rounded to
0.1°), not on every pixel of a drag. When a new request starts, any request
still in flight is cancelled with an `AbortController`, because its bounds are
already out of date.

The hook also keeps the last 30 positions for each aircraft to draw trails, and
removes history for aircraft that leave the area so memory stays flat over long
sessions.

### Map rendering: `src/AircraftLayer.jsx`

Rendering roughly 1,200 moving aircraft as React components would re-render the
whole layer every animation frame. Instead, markers are created and moved
directly through Leaflet's API, and a single `requestAnimationFrame` loop
updates every position. React re-renders only when new data arrives or the
selection changes, never because an aircraft moved.

Other choices in this layer:

- A marker's icon is rebuilt only when its altitude band or selection state
  changes. Heading is applied as a CSS rotation, and only when it changes.
- Each plane is drawn at 22 px inside a 34 px tap area, so it is easy to hit
  with a finger.
- Only the selected aircraft's trail is drawn. Trails for every aircraft would
  be expensive and turn the map into noise.

### Motion smoothing: `src/deadReckon.js`

Two techniques make movement look continuous.

**Dead reckoning.** Between updates, each aircraft is projected forward from
its last reported position along a great-circle path, using its track and
ground speed and the time elapsed since the report. Aircraft on the ground are
not projected.

**Error easing.** When a new report arrives it rarely matches the prediction
exactly. Snapping to the new position would make every aircraft twitch every
12 seconds. Instead, the gap between the predicted and reported positions is
kept as an offset and faded to zero over 1.5 seconds with an ease-out curve, so
each aircraft slides into its true position.

### Interface: `src/App.jsx`, `src/FlightMap.jsx`

`App` holds the selection, search and panel state and renders the flight
strips. `FlightMap` wraps Leaflet, reports bounds when the view changes, pans
to an aircraft chosen from the list, and clears the selection when the empty
map is tapped.

The visual design follows paper flight progress strips: tinted card stock,
ruled columns and monospaced figures, over a muted basemap so the aircraft are
the only strongly colored elements on screen.

### Mobile design

Below 760 px wide, the layout changes from a side panel to a full-screen map
with a bottom sheet.

- **Closed**, the sheet shows only the title, the aircraft count and the
  selected aircraft's details, leaving almost the whole screen for the map.
- **Open**, it shows search and the full flight list. Swiping up or down on the
  sheet's header opens or closes it.
- Choosing an aircraft from the list closes the sheet and pans to the aircraft,
  so the result is visible right away.
- Heights use dynamic viewport units (`dvh`), so the layout follows the mobile
  browser's toolbars as they appear and disappear. Safe-area insets keep
  content clear of notches and home indicators.
- The search box uses 16 px text, which stops iOS Safari from zooming the page
  when it is tapped.
- Leaflet's attribution moves to the top of the screen so the sheet does not
  cover it.

## Design decisions

**Why adsb.lol instead of OpenSky.** The first version used the OpenSky
Network with OAuth credentials. It worked from a laptop but failed in
production: requests from Vercel's servers timed out before OpenSky answered,
producing a `ConnectTimeoutError` on every call even with valid credentials.
Many public APIs treat traffic from cloud providers differently from home
connections. adsb.lol accepts cloud traffic and needs no credentials, which
also removed secret handling from the project. Because all source-specific code
lives in one function, the switch did not touch the frontend.

**Why request only the visible area.** Asking for every aircraft worldwide
and discarding most of them would be slower for the user and heavier on a free
community service. The bounding-box request keeps each response small and
relevant to what is on screen.

**Why a serverless function at all.** Calling adsb.lol directly from the
browser would expose the frontend to upstream changes, CORS rules and outages.
The function gives the frontend one stable shape, a fallback source, a timeout
and a shared cache.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite |
| Map | Leaflet, react-leaflet, OpenStreetMap tiles |
| Backend | Vercel serverless function (Node.js) |
| Data | adsb.lol ADS-B network, adsb.one fallback |
| Hosting | Vercel, with automatic deploys from `main` |

## Project structure

```
api/
  flights.js         Serverless function: fetch, normalise, cache
src/
  main.jsx           Entry point
  App.jsx            Layout, flight strips, search, selection, mobile sheet
  FlightMap.jsx      Leaflet map, bounds reporting, follow and deselect
  AircraftLayer.jsx  Markers, animation loop, selected trail
  useFlights.js      Polling hook and trail history
  deadReckon.js      Great-circle projection and error easing
  styles.css         Flight-strip styling and responsive layout
```
