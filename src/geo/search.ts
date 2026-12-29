// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Finds the place someone typed. In order: our own list of areas (no network), Nominatim,
// Photon, then an area named somewhere inside the query. Runs on submit only.
// Never pass anything typed here to track.ts.
import { GEOCODE_VIEWBOX } from '../config.ts';
import { AREAS } from '../data/areas.ts';
import { inSearchArea, searchPlaces, type Place } from './geocode.ts';

const PHOTON = 'https://photon.komoot.io/api/';
const [W, N, E, S] = GEOCODE_VIEWBOX.split(',');

const FILLER = new Set(['near', 'area', 'opp', 'ahmedabad']);
/** Shared by too many names to show that two mean the same place: "Sun City" is not "City Museum". */
const COMMON = new Set(['crossroad', 'cross', 'circle', 'road', 'city', 'society', 'flats', 'tower', 'park', 'garden', 'lake',
  'hospital', 'school', 'temple', 'mall', 'station', 'bus', 'stand']);

/** The words that matter: lowercase, no punctuation or filler, one spelling of "crossroad". */
function words(text: string): string[] {
  return text.toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .replace(/\b(char rasta|cross ?roads?)\b/g, 'crossroad')
    .split(' ')
    .filter((w) => w && !FILLER.has(w));
}

/** Same word, give or take one letter. Short words must match exactly: Gota is not Sola. */
function similar(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  // Past the first difference, the rest must match after skipping one letter in either word or both.
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}

const NAMES = AREAS.flatMap((area) => [area.name, ...area.aliases].map((n) => ({ area, words: words(n) })));

/** Built-in areas called exactly this, with `typos` wrong letters in the whole name. */
function builtIn(query: string[], typos: 0 | 1): Place[] {
  const hits = NAMES.filter(({ words: name }) => name.length === query.length
    && name.every((w, i) => similar(w, query[i]))
    && name.filter((w, i) => w !== query[i]).length === typos);
  return [...new Set(hits.map((h) => h.area))].map((a) => ({ label: a.name, detail: a.area, lat: a.lat, lon: a.lon }));
}

/** An area named inside a longer query. The longest name wins: South Bopal before Bopal. */
function builtInWithin(query: string[]): Place[] {
  for (const typos of [0, 1] as const) {
    for (let len = query.length - 1; len > 0; len--) {
      for (let i = 0; i + len <= query.length; i++) {
        const hits = builtIn(query.slice(i, i + len), typos);
        if (hits.length) return hits;
      }
    }
  }
  return [];
}

interface PhotonFeature {
  geometry: { coordinates: [lon: number, lat: number] };
  properties: { name?: string; housenumber?: string; street?: string; locality?: string; district?: string; city?: string };
}

/** Second opinion, more forgiving about spelling. Never throws: it only runs once Nominatim has let us down. */
async function searchPhoton(query: string): Promise<Place[]> {
  const params = new URLSearchParams({ q: query, limit: '5', lang: 'en', bbox: [W, S, E, N].join(), lat: '23.03', lon: '72.55' });
  // It always tries to return something, so each result must share a telling word with the query.
  const telling = words(query).filter((w) => w.length > 1 && !COMMON.has(w));
  try {
    const res = await fetch(`${PHOTON}?${params}`, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return [];
    const { features }: { features: PhotonFeature[] } = await res.json();
    const places = features.map(({ geometry: { coordinates: [lon, lat] }, properties: p }): Place => {
      const label = p.name ?? [p.housenumber, p.street].filter(Boolean).join(' ');
      const parts = [p.street, p.locality, p.district, p.city].filter((s) => s && s !== label);
      return { label, detail: [...new Set(parts)].slice(0, 2).join(', '), lat, lon };
    });
    return places.filter((p, i) => inSearchArea(p.lat, p.lon)
      && words(p.label).some((w) => telling.some((t) => similar(w, t)))
      // The same station or road often comes back several times.
      && places.findIndex((o) => o.label === p.label && o.detail === p.detail) === i);
  } catch {
    return [];
  }
}

/** Best match first. Empty when nothing fits; throws GeocodeError if Nominatim failed and nothing else helped. */
export async function findPlaces(query: string): Promise<Place[]> {
  const typed = words(query);
  for (const typos of [0, 1] as const) {
    const known = builtIn(typed, typos);
    if (known.length) return known;
  }
  let failure: unknown;
  try {
    const found = await searchPlaces(query);
    if (found.length) return found;
  } catch (err) {
    failure = err;
  }
  const found = await searchPhoton(query);
  if (found.length) return found;
  const nearby = builtInWithin(typed);
  if (nearby.length) return nearby;
  if (failure) throw failure;
  return [];
}
