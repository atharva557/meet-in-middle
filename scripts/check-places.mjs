// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Sanity-checks the hand-edited list in src/data/places.ts, and that the generated
// places-open.json came out whole. Runs before every build,
// because the router silently skips a place it can't reach by road: without this, a
// typo in a coordinate would just make the place disappear.
//
//   npm run check-places
import { readFile } from 'node:fs/promises';
import { CITY, SNAP_VENUE_M } from '../src/config.ts';
import { allPlaces } from '../src/data/open-places.ts';
import { HIDDEN, PLACES } from '../src/data/places.ts';
import { decodeRoadData } from '../src/graph/codec.ts';
import { buildGraph, metersBetween } from '../src/graph/graph.ts';

const file = await readFile(new URL(`../public/data/${CITY.id}.bin`, import.meta.url));
const roads = decodeRoadData(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const g = buildGraph(roads, CITY.bbox);

/** Distance to the nearest road node the router may snap to (same rule as the app). */
function metersToRoad(p) {
  let best = Infinity;
  for (let i = 0; i < g.n; i++) if (g.main[i]) best = Math.min(best, metersBetween(p.lat, p.lon, g.lat[i], g.lon[i]));
  return best;
}

const problems = [];
const seen = new Map();
const [s, w, n, e] = CITY.bbox;
for (const p of PLACES) {
  const label = `${p.name} (${p.area})`;
  if (!p.name.trim() || !p.area?.trim()) problems.push(`${label}: needs a name and an area`);
  const key = label.toLowerCase();
  if (seen.has(key)) problems.push(`${label}: listed twice`);
  seen.set(key, p);
  if (!(p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e)) {
    problems.push(`${label}: ${p.lat}, ${p.lon} is outside ${CITY.name} (latitude goes first)`);
    continue;
  }
  const m = metersToRoad(p);
  if (m > SNAP_VENUE_M) problems.push(`${label}: ${Math.round(m)} m from the nearest road (limit ${SNAP_VENUE_M} m)`);
}

// The generated list: a bad refresh should stop the build, not quietly empty the map.
const open = JSON.parse(await readFile(new URL('../src/data/places-open.json', import.meta.url), 'utf8')).places;
const MIN_OPEN = 500;
if (open.length < MIN_OPEN) problems.push(`places-open.json: only ${open.length} places, expected at least ${MIN_OPEN}. Did fetch-places finish?`);
const bad = open.filter(([name, kind, area, lat, lon]) => !(name && ['cafe', 'restaurant', 'food', 'mall'].includes(kind)
  && typeof area === 'string' && lat >= s && lat <= n && lon >= w && lon <= e));
if (bad.length) problems.push(`places-open.json: ${bad.length} broken row(s), e.g. ${JSON.stringify(bad[0])}`);
const openNames = new Set(open.map(([name]) => name.toLowerCase()));
const unused = HIDDEN.filter((h) => !openNames.has(h.toLowerCase()));
if (unused.length) console.warn(`note: HIDDEN names not in places-open.json (typo, or already gone): ${unused.join(', ')}`);

if (problems.length) {
  console.error(`The places have ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
const count = (k) => PLACES.filter((p) => p.kind === k).length;
console.log(`places ok: ${PLACES.length} (${count('cafe')} cafés, ${count('restaurant')} restaurants, ${count('food')} quick bites, ${count('mall')} malls) picked by hand, ${allPlaces(open).length - PLACES.length} more from open data`);
