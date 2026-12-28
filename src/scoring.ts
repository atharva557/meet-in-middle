// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Fairness scoring. Pure functions over the per-venue travel-time matrix, so
// switching modes is instant: no graph search is re-run.

import type { VenueKind } from './graph/osm.ts';

export type Mode = 'max' | 'total' | 'gap';

/** What kind of place the group wants. */
export type PlaceFilter = 'any' | 'cafe' | 'restaurant' | 'mall';

export const FILTERS: Record<PlaceFilter, { label: string; plural: string }> = {
  any: { label: 'Anything', plural: 'places' },
  cafe: { label: 'Café', plural: 'cafés' },
  restaurant: { label: 'Restaurant', plural: 'restaurants' },
  mall: { label: 'Mall', plural: 'malls' },
};
export const FILTER_ORDER: PlaceFilter[] = ['any', 'cafe', 'restaurant', 'mall'];

/** Street food and quick bites count as restaurants: it's still "going out to eat". */
export const matchesFilter = (kind: VenueKind, f: PlaceFilter) =>
  f === 'any' || kind === f || (f === 'restaurant' && kind === 'food');

export const MODES: Record<Mode, { label: string; blurb: string }> = {
  max: { label: 'No long hauls', blurb: 'Minimize the longest trip, so nobody gets stuck with a marathon drive.' },
  total: { label: 'Least driving', blurb: 'Minimize the group’s combined driving time.' },
  gap: { label: 'Most equal', blurb: 'Make everyone’s trip as close to equal as possible.' },
};

export const MODE_ORDER: Mode[] = ['max', 'total', 'gap'];

export interface Stats { total: number; max: number; min: number; gap: number }

export function statsOf(times: number[]): Stats {
  let total = 0, max = -Infinity, min = Infinity;
  for (const t of times) { total += t; if (t > max) max = t; if (t < min) min = t; }
  return { total, max, min, gap: max - min };
}

/**
 * Pure "minimize the gap" happily picks a spot where everyone drives 50 minutes,
 * since 50/50/50 is perfectly equal. So the gap mode only considers venues whose
 * longest trip is within this factor of the best achievable longest trip.
 */
const GAP_MODE_MAX_SLACK = 1.4;

/**
 * Head start for hand-picked places, in seconds of the ranked metric. There are many more
 * places in the open data, so without it some unknown spot nearer the exact middle would
 * nearly always win by a minute. One that is clearly closer still does.
 */
const PICK_HEAD_START = 180;

/**
 * Returns venue indices ranked best-first under `mode`, among places matching `filter`.
 * Empty when nothing matches.
 * Primary key per mode, with a sensible secondary key to break ties:
 *   max   → longest trip, then total
 *   total → total, then longest trip
 *   gap   → minutes apart, then longest trip
 * The primary key is compared in whole minutes, as displayed: a place must not win by a few
 * invisible seconds while costing the group twenty more minutes of driving.
 */
export function rankVenues(
  venues: { times: number[]; kind: VenueKind; pick?: boolean }[], mode: Mode, filter: PlaceFilter = 'any',
): number[] {
  const stats = venues.map((v) => statsOf(v.times));
  let pool = venues.flatMap((v, i) => (matchesFilter(v.kind, filter) ? [i] : []));
  if (mode === 'gap') {
    const bestMax = Math.min(...pool.map((i) => stats[i].max));
    pool = pool.filter((i) => stats[i].max <= bestMax * GAP_MODE_MAX_SLACK);
  }
  const key = venues.map(({ pick }, i): [number, number] => {
    const s = stats[i], wait = pick ? 0 : PICK_HEAD_START;
    return mode === 'max' ? [wholeMin(s.max + wait), s.total]
      : mode === 'total' ? [wholeMin(s.total + wait), s.max]
      : [minApart(s) + wait / 60, s.max];
  });
  return pool.sort((a, b) => key[a][0] - key[b][0] || key[a][1] - key[b][1]);
}

/** The first `limit` of a ranking that are at different spots (a mall and its cafés share a road node). */
export function distinctSpots(venues: { node: number }[], ranked: number[], limit: number): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const i of ranked) {
    if (seen.has(venues[i].node)) continue;
    seen.add(venues[i].node);
    out.push(i);
    if (out.length >= limit) break;
  }
  return out;
}

/** Minutes as shown to people. */
export const wholeMin = (secs: number) => Math.max(1, Math.round(secs / 60));
/** The gap between the longest and shortest trip as shown: two that both read "18 min" are 0 apart. */
export const minApart = (s: Stats) => wholeMin(s.max) - wholeMin(s.min);
export const fmtMin = (secs: number) => `${wholeMin(secs)} min`;
