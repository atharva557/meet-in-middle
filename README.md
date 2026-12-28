# Meet in the Middle · Ahmedabad

**Live:** https://atharva557.github.io/meet-in-middle/ · [try the demo group](https://atharva557.github.io/meet-in-middle/#m=max&f=Aarav@23.0216,72.4712&f=Diya@22.9990,72.6030&f=Kabir@23.1085,72.5865)

Friends enter where they live and pick a café, restaurant, mall or anything; the app finds the fairest one to meet at,
and replays **Dijkstra's algorithm** running on Ahmedabad's real road network as a wave of colored ink per friend.
Where the inks overlap, venues darken; the winner pulses and everyone's route is traced in. The result shows each friend
as a dot, as high as their drive is long, so level dots mean a fair spot.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/ (no backend)
```

## How it works

| Step | Where | What |
|---|---|---|
| Input | `src/ui/panel.ts`, `src/geo/geocode.ts` | Nominatim search (bounded to Ahmedabad, search-on-submit, ≤1 req/s) or drop a pin. |
| Roads | `public/data/ahmedabad.bin` | Pre-baked city graph (see below). Live Overpass with mirror fallback is used only when friends are outside the baked area. |
| Places | `src/data/places.ts`, `src/data/places-open.json` | 163 hand-picked places (★) plus about 1,070 generated from Overture Maps open data (see below). OpenStreetMap's own venues are used only outside the baked city. |
| Graph | `src/graph/graph.ts` | Whole baked city (or a padded crop around the group for live data) → CSR adjacency. Edge weight = length ÷ speed, speed from `maxspeed` (×0.75 for traffic) or per-class defaults; `oneway`, roundabouts and motorways respected. Homes and venues snap only onto the largest *strongly* connected component (Kosaraju), so no one lands in a one-way trap; the off-road gap to the snapped node is charged at `ACCESS_SPEED_KMH`. |
| Dijkstra | `src/graph/dijkstra.ts`, `src/graph/heap.ts` | Hand-written binary heap with lazy deletion. Records settle order + time and parent pointers. One run per friend, in a Web Worker. |
| Scoring | `src/scoring.ts` | Three fairness modes over the venue × friend travel-time matrix, limited to the chosen kind of place. Switching either only re-sorts, with no new graph search. Hand-picked places get a 3-minute head start (`PICK_HEAD_START`). |
| Animation | `src/render/waveLayer.ts` | One MapLibre custom WebGL layer. Each road segment is an instanced quad carrying every friend's arrival time at both ends; the fragment shader reveals the wave where `arrival ≤ u_time`, printed onto the light map with multiply blending so overlapping friends mix like ink. `src/render/basemap.ts` repaints CARTO's light style to suit. |
| Finale | `src/render/overlays.ts`, `src/render/show.ts` | Dim → winner pulse → routes traced from parent pointers, synchronized to travel time → result card. Every place shows its name as you zoom in; tap one to meet there instead. |
| Result | `src/ui/result.ts`, `src/ui/tripChart.ts` | Dot height = minutes, measured from zero, so the picture can't exaggerate. Re-ranking glides the dots to their new heights. |
| Phone sheets | `src/ui/sheet.ts` | The panels are draggable bottom sheets with fixed stops; on wide or short screens they are plain cards beside the map. |
| Sharing | `src/share.ts` | `#m=max&k=cafe&f=Name@lat,lon&…&p=Place@lat,lon` (4-decimal coords ≈ 11 m). Opening a link replays the result with the place that was shared, even if the list has changed since. |

### Fairness modes
- **No long hauls** (default): minimize the longest trip.
- **Least driving**: minimize the sum of all trips.
- **Most equal**: minimize longest − shortest, among venues whose longest trip is within 1.4× of the best possible. Without that guard, "everyone drives 50 minutes" counts as perfectly fair.

### The places
There are two lists, merged by `src/data/open-places.ts`:

- `src/data/places.ts` is ours, edited by hand: one line per place (name, neighbourhood, latitude, longitude).
  Its `HIDDEN` list removes a generated place that is closed or isn't somewhere to meet.
- `src/data/places-open.json` is generated, so never edit it. Refresh it when you like (Overture updates monthly):

```bash
pip install pyarrow     # once
npm run fetch-places    # about a minute, no API key
```

`scripts/fetch-places.py` documents what it throws away and why: unlikely-to-exist listings, stalls and shops,
default map pins (about a thousand businesses share one point by the railway station), and pins far from their own address.

The generated list is from the [Overture Maps Foundation](https://overturemaps.org), under
[CDLA-Permissive-2.0](https://cdla.dev/permissive-2-0/); records under other licences are left out.
Google's Places API isn't used because its terms forbid storing place names and showing its places on a non-Google map.

After editing either list:

```bash
npm run check-places   # also runs in every build
```

It rejects duplicates, positions outside the city, and hand-picked positions more than 200 m from a road
(the router would silently skip those), and a generated list that came out broken or too short. It can't tell whether a place has closed: check now and then.

### Refreshing the road data
Public Overpass servers are often overloaded, so the city is fetched once at build time in 16 tiles (cached, resumable):

```bash
npm run fetch-city   # → data/raw/ahmedabad.json   (retries across mirrors)
npm run bake-city    # → public/data/ahmedabad.bin
```

The city box, road classes, speeds and limits are all in `src/config.ts`.

### What gets counted
Visits are counted anonymously by [GoatCounter](https://www.goatcounter.com), with no cookies. `src/track.ts` adds these events:

| Event | Counted when |
|---|---|
| `new-person` | A browser opens the app for the first time |
| `found` | A group of their own gets a meeting point. Demos, opened links, refreshes and replays don't count |
| `demo` | The demo is played to its result |
| `share`, `open-in-maps` | A result is sent, or opened in Google Maps (not for the demo) |
| `place/<kind>/<name>` | That place was suggested, with `found` |
| `error/<what>` | A search failed, or something unexpected broke |

Names, homes, searched addresses and links are never sent. Ad blockers stop some counts, so read them as a minimum.
Running locally counts nothing. To leave out your own visits, open the live site once with `#toggle-goatcounter` at the end
of its address, in each browser you use (doing it again turns counting back on).

### Limits & failure handling
- 2–5 friends, all within 25 km of each other (`MAX_SPAN_KM`); the app tells you when you exceed it.
- A home more than 600 m from a drivable road is rejected with a message on that friend's row.
- Address not found, Nominatim rate limit, and Overpass timeout / 429 (tries 3 mirrors) all surface a message, with a Retry where useful.
- Travel times are free-flow estimates, not live traffic.

### Copyright
© 2026 [Atharva](https://github.com/atharva557). All rights reserved. The code is public to read, not to reuse: please ask first.

That covers the code only. The data keeps its own licences:

- Roads (`public/data/ahmedabad.bin`) and the hand-picked places (`src/data/places.ts`): © OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
- Generated places (`src/data/places-open.json`): Overture Maps Foundation, [CDLA-Permissive-2.0](https://cdla.dev/permissive-2-0/).
- Basemap © CARTO. Libraries and fonts keep the licences they came with.
