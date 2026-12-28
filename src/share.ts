// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Encodes friends + mode + kind of place + chosen place in the URL hash so a result can be
// shared and replayed:
//   #m=max&k=cafe&f=Asha@23.0225,72.5714&f=Ravi@23.0710,72.5180&p=Zen%20Cafe@23.0362,72.5494
// `k` is left out for "anything" and `p` is optional, so links shared before they existed still
// work. `p` matters because the sender may have picked an alternative, and because the list of
// places changes: re-ranking alone could send two people to two different cafés.
// Coordinates are rounded to 4 decimals (~11 m), which is plenty for routing and
// avoids broadcasting exact doorsteps.
import { MAX_FRIENDS } from './config.ts';
import { FILTER_ORDER, MODE_ORDER, type Mode, type PlaceFilter } from './scoring.ts';

/** A named point: a friend or a place. */
export interface Spot { name: string; lat: number; lon: number }
export interface SharedState { mode: Mode; filter: PlaceFilter; friends: Spot[]; place: Spot | null }

const encodeSpot = (s: Spot) => `${encodeURIComponent(s.name)}@${s.lat.toFixed(4)},${s.lon.toFixed(4)}`;

function decodeSpot(v: string): Spot | null {
  const m = /^(.*)@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(v);
  if (!m) return null;
  const lat = +m[2], lon = +m[3];
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  let name: string;
  try { name = decodeURIComponent(m[1]); } catch { name = m[1]; }
  return { name, lat, lon };
}

export function encodeState(s: SharedState): string {
  const parts = [`m=${s.mode}`];
  if (s.filter !== 'any') parts.push(`k=${s.filter}`);
  for (const f of s.friends) parts.push(`f=${encodeSpot(f)}`);
  if (s.place) parts.push(`p=${encodeSpot(s.place)}`);
  return '#' + parts.join('&');
}

export function decodeState(hash: string): SharedState | null {
  const h = hash.replace(/^#/, '');
  if (!h) return null;
  let mode: Mode = 'max';
  let filter: PlaceFilter = 'any';
  let place: Spot | null = null;
  const friends: Spot[] = [];
  for (const part of h.split('&')) {
    const [k, v = ''] = part.split('=');
    if (k === 'm' && (MODE_ORDER as string[]).includes(v)) mode = v as Mode;
    if (k === 'k' && (FILTER_ORDER as string[]).includes(v)) filter = v as PlaceFilter;
    if (k === 'p') place = decodeSpot(v);
    if (k === 'f') {
      const f = decodeSpot(v);
      if (f) friends.push({ ...f, name: f.name.slice(0, 24) || `Friend ${friends.length + 1}` });
    }
  }
  return friends.length ? { mode, filter, friends: friends.slice(0, MAX_FRIENDS), place } : null;
}
