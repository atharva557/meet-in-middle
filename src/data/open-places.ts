// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Adds the generated list (places-open.json, from scripts/fetch-places.py) to the hand-picked one.
import { metersBetween } from '../graph/graph.ts';
import type { Venue, VenueKind } from '../graph/osm.ts';
import { HIDDEN, PLACES } from './places.ts';

export type OpenRow = [name: string, kind: VenueKind, area: string, lat: number, lon: number];

/** The same place can sit this far apart in two sources. */
const SAME_PLACE_M = 600;
const FILLER = /\b(the|restaurants?|cafe|and|coffee|hotel|by|resto|restro)\b/g;

/** What identifies a place once accents, punctuation and filler words are gone. */
function core(name: string): string {
  const s = name.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  return (s.replace(FILLER, '').trim() || s).replace(/ /g, '');
}

/** Everything the app can suggest in the city. A hand-picked entry wins over its generated twin. */
export function allPlaces(rows: OpenRow[]): Venue[] {
  const hidden = new Set(HIDDEN.map((n) => n.toLowerCase()));
  const picks = PLACES.map((p) => ({ p, k: core(p.name) }));
  const open = rows.flatMap(([name, kind, area, lat, lon]): Venue[] => {
    if (hidden.has(name.toLowerCase())) return [];
    const k = core(name);
    const twin = picks.some((o) => (k.startsWith(o.k) || o.k.startsWith(k)) && metersBetween(lat, lon, o.p.lat, o.p.lon) < SAME_PLACE_M);
    return twin ? [] : [{ name, kind, lat, lon, area: area || undefined }];
  });
  return [...PLACES, ...open];
}
