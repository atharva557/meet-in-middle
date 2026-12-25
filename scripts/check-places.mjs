// Sanity-checks the hand-edited list in src/data/places.ts. Runs before every build,
// because the router silently skips a place it can't reach by road: without this, a
// typo in a coordinate would just make the place disappear.
//
//   npm run check-places
import { readFile } from 'node:fs/promises';
import { CITY, SNAP_VENUE_M } from '../src/config.ts';
import { PLACES } from '../src/data/places.ts';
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

if (problems.length) {
  console.error(`src/data/places.ts has ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
const count = (k) => PLACES.filter((p) => p.kind === k).length;
console.log(`places ok: ${PLACES.length} (${count('cafe')} cafés, ${count('restaurant')} restaurants, ${count('food')} quick bites, ${count('mall')} malls)`);
