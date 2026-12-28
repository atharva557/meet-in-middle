// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Converts data/raw/<city>.json (from fetch-city) into public/data/<city>.bin,
// the compact road graph the app loads at runtime. Roads only: the places to meet
// are hand-picked in src/data/places.ts.
//
//   npm run bake-city
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { CITY } from '../src/config.ts';
import { osmToRoadData } from '../src/graph/osm.ts';
import { encodeRoadData } from '../src/graph/codec.ts';

const raw = JSON.parse(await readFile(`data/raw/${CITY.id}.json`, 'utf8'));
const rd = osmToRoadData(raw.elements);

rd.venues = [];

const bin = encodeRoadData(rd, {
  city: CITY.id,
  bbox: CITY.bbox,
  generated: raw.osm3s?.timestamp_osm_base ?? new Date().toISOString(),
  attribution: '© OpenStreetMap contributors (ODbL)',
});
await mkdir('public/data', { recursive: true });
await writeFile(`public/data/${CITY.id}.bin`, bin);

console.log({
  nodes: rd.lat.length,
  segments: rd.segU.length,
  mb: +(bin.byteLength / 1e6).toFixed(2),
});
