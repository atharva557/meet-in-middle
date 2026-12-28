/*! Meet in the Middle · © 2026 Atharva · https://github.com/atharva557/meet-in-middle */
import 'maplibre-gl/dist/maplibre-gl.css';
import '@fontsource-variable/anek-gujarati/wdth.css';
import './styles.css';
import maplibregl from 'maplibre-gl';
import {
  BASEMAP_STYLE, CITY, CLASS_WIDTH, MAX_SPAN_KM, MIN_FRIENDS, PAD_FRACTION, PAD_KM, type BBox,
} from './config.ts';
import { Panel, type Friend } from './ui/panel.ts';
import { ResultCard } from './ui/result.ts';
import { announce } from './ui/announce.ts';
import { hasSideCards, isDesktop, isShort, reducedMotion } from './ui/layout.ts';
import { reverseLabel } from './geo/geocode.ts';
import { FILTERS, distinctSpots, matchesFilter, rankVenues, type Mode, type PlaceFilter } from './scoring.ts';
import { decodeState, encodeState, type Spot } from './share.ts';
import { count, countNewPerson } from './track.ts';
import { pathTo } from './graph/dijkstra.ts';
import { metersBetween } from './graph/graph.ts';
import { WaveLayer, SEG_STRIDE, hexToRgb, toMercator, type Route } from './render/waveLayer.ts';
import {
  FriendMarkers, VenueLights, WinnerMarker, installLayers, setDim,
} from './render/overlays.ts';
import { PLAIN_STYLE, daylight } from './render/basemap.ts';
import { FINALE_MS, Show, easeInOut, easeOut } from './render/show.ts';
import type { ComputeRequest, ComputeResult, WorkerMessage } from './worker/protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------------------------------------------------------- state

type Located = Friend & { lat: number; lon: number };
type Phase = 'edit' | 'loading' | 'show' | 'result';
let phase: Phase = 'edit';
let mode: Mode = 'max';
/** What the group asked for. `run.filter` is what we could actually show them. */
let filter: PlaceFilter = 'any';
/** The place a shared link was sent for. Used for the first result, then the group is on its own. */
let sharedPlace: Spot | null = null;
/** The group a shared link was opened with (see locKey). */
let sharedKey = '';

/** Everything derived from one worker run. Mode and filter switches only re-rank (`rerank`). */
interface Run {
  key: string;
  res: ComputeResult;
  people: { name: string; color: string; lat: number; lon: number }[];
  /** Equals the chosen filter, or 'any' when nothing of that kind is within reach. */
  filter: PlaceFilter;
  /** Best-first venue indices, one per spot: the winner, then the alternatives. */
  ranked: number[];
  chosen: number;
  /** Name of a shared link's place that has since left our list. */
  gone: string | null;
  routes: Route[];
  tEnd: number;
}
let run: Run | null = null;

// ---------------------------------------------------------------- map

const map = new maplibregl.Map({
  container: 'map',
  center: CITY.center,
  zoom: CITY.zoom,
  attributionControl: false,
  dragRotate: false,
  pitchWithRotate: false,
  fadeDuration: 0,
});
map.setStyle(BASEMAP_STYLE, { transformStyle: (_, style) => daylight(style) });
map.touchZoomRotate.disableRotation();
// On phones the bottom sheet covers ~60% of the screen: start with the city centre in the visible strip.
if (!hasSideCards()) map.panBy([0, window.innerHeight * 0.3], { duration: 0 });
// styles.css moves this to the bottom right where the panels sit beside the map.
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');

const waves = new WaveLayer();
const venueLights = new VenueLights(map);
const winner = new WinnerMarker(map);
const markers = new FriendMarkers(map, (id, lat, lon) => {
  // Moving someone invalidates the shown result: go back to editing.
  if (phase === 'result') setPhase('edit');
  panel.setLocation(id, lat, lon, 'Pinned on map');
  labelPin(id, lat, lon);
  friendsChanged();
});
// Our layers only need the style parsed ('style.load'), not every basemap tile
// downloaded ('load'), which can take seconds on a slow connection.
let styleLoaded = false;
const mapReady = new Promise<void>((resolve) => map.once('style.load', () => {
  styleLoaded = true;
  installLayers(map, waves);
  resolve();
}));

// If the CARTO basemap can't load, fall back to a plain background: the waves
// draw the road network themselves, so the app still works.
const basemapTimer = window.setTimeout(() => {
  if (styleLoaded) return;
  console.warn('Basemap did not load; using a plain background.');
  map.setStyle(PLAIN_STYLE);
}, 12_000);
void mapReady.then(() => clearTimeout(basemapTimer));

// ---------------------------------------------------------------- panel + result

const panel = new Panel({
  onChange: friendsChanged,
  onPick: setPicking,
  onRun: () => void start(),
  onMode: setMode,
  onFilter: setFilter,
  onDemo: loadDemo,
  onReset: startOver,
  onPlaced(id, how) {
    const f = panel.friends.find((x) => x.id === id);
    if (how === 'gps' && f?.lat !== undefined) void labelPin(id, f.lat, f.lon!);
    friendsChanged();
    frameFriends();
  },
});
const card = new ResultCard({
  onMode: setMode,
  onFilter: setFilter,
  onAlt: choose,
  onShare: share,
});

function choose(i: number): void {
  if (!run) return;
  run.chosen = i;
  run.gone = null;
  applyChoice();
}

function friendsChanged(): void {
  sharedPlace = null;
  markers.sync(panel.friends, phase === 'edit' || phase === 'result');
  panel.setError(null);
  panel.setBusy(phase === 'loading');
}

/** How many runners-up the card lists. */
const ALTERNATIVES = 4;

const hasKind = (r: Run, f: PlaceFilter) => r.res.venues.some((v) => matchesFilter(v.kind, f));

/** Re-ranks from the cached travel-time matrix: no Dijkstra re-run needed. */
function rerank(r: Run): void {
  r.filter = hasKind(r, filter) ? filter : 'any';
  const order = rankVenues(r.res.venues, mode, r.filter);
  r.ranked = distinctSpots(r.res.venues, order, ALTERNATIVES + 1);
  r.chosen = r.ranked[0];
  r.gone = null;
  // Only places still in the running are on the map.
  venueLights.set(r.res.venues, order);
}

function setMode(m: Mode): void {
  mode = m;
  panel.setMode(mode);
  preferencesChanged();
}

function setFilter(f: PlaceFilter): void {
  filter = f;
  panel.setFilter(filter);
  preferencesChanged();
}

function preferencesChanged(): void {
  sharedPlace = null;
  if (run) { rerank(run); applyChoice(); }
  // While editing, the last run's group may be out of date: the link follows the panel.
  const showing = phase === 'show' || phase === 'result';
  if (!run || !showing) updateHash(panel.located() as Located[]);
}

/** Index of a shared link's place: same name, nearest branch (its position may have been corrected since). */
function findPlace(venues: ComputeResult['venues'], p: Spot): number {
  let best = -1, bestM = 500;
  venues.forEach((v, i) => {
    if (v.name !== p.name) return;
    const m = metersBetween(p.lat, p.lon, v.lat, v.lon);
    if (m < bestM) { best = i; bestM = m; }
  });
  return best;
}

/** Map credits fold into their (i) button, as they do once you move the map: they'd sit under our messages. */
function foldCredits(): void {
  document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
}
// They unfold by themselves when the map's sources arrive, which on a slow connection is mid-show.
map.on('sourcedata', (e) => { if (e.sourceDataType === 'metadata' && phase !== 'edit') foldCredits(); });

// Pin-drop mode: next map click places the selected friend.
function setPicking(id: number | null): void {
  panel.pickingId = id;
  document.body.classList.toggle('picking', id !== null);
  const f = panel.friends.find((x) => x.id === id);
  $('pin-hint').hidden = !f;
  if (f) {
    ($('pin-hint').querySelector('b') as HTMLElement).textContent = f.name;
    foldCredits();
  }
  if (!hasSideCards()) {
    panel.sheet.go(f ? 'collapsed' : 'full');
    if (f) $('pin-cancel').focus(); // the pin button is sliding out of reach
  }
  panel.render();
}
function cancelPicking(): void {
  const id = panel.pickingId;
  if (id === null) return;
  setPicking(null);
  panel.focusPin(id);
}
$('pin-cancel').onclick = cancelPicking;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cancelPicking(); });

/**
 * After a search or GPS placement, frame everyone placed so far: the new pin may be
 * off screen (or under the sheet), and seeing the group take shape is reassuring.
 * Not after a drag, or a tap with the panel beside the map: the user is looking right at that spot.
 */
function frameFriends(): void {
  const pts = panel.located();
  if (!pts.length) return;
  const b = new maplibregl.LngLatBounds([pts[0].lon!, pts[0].lat!], [pts[0].lon!, pts[0].lat!]);
  pts.forEach((p) => b.extend([p.lon!, p.lat!]));
  map.fitBounds(b, { padding: cameraPadding('edit'), maxZoom: 13.5, duration: reducedMotion ? 0 : 800 });
}
map.on('click', (e) => {
  if (panel.pickingId === null) {
    // Any place on the map can be the meeting point: tap it to see everyone's drive.
    const i = phase === 'result' ? venueLights.at(e.point) : null;
    if (i !== null) choose(i);
    return;
  }
  const id = panel.pickingId;
  setPicking(null);
  panel.setLocation(id, e.lngLat.lat, e.lngLat.lng, 'Pinned on map');
  labelPin(id, e.lngLat.lat, e.lngLat.lng);
  friendsChanged();
  if (!hasSideCards()) frameFriends(); // the sheet is coming back up over that spot
});

map.on('mousemove', (e) => {
  document.body.classList.toggle('over-place', phase === 'result' && panel.pickingId === null && venueLights.at(e.point) !== null);
});

async function labelPin(id: number, lat: number, lon: number): Promise<void> {
  const name = await reverseLabel(lat, lon);
  const f = panel.friends.find((x) => x.id === id);
  if (name && f && f.lat === lat && f.lon === lon) { f.label = `Near ${name}`; panel.render(); }
}

const DEMO = [
  { name: 'Aarav', lat: 23.0216, lon: 72.4712, label: 'South Bopal' },
  { name: 'Diya', lat: 22.9990, lon: 72.6030, label: 'Maninagar' },
  { name: 'Kabir', lat: 23.1085, lon: 72.5865, label: 'Chandkheda' },
];

function loadDemo(): void {
  panel.clear();
  DEMO.forEach((f) => panel.add(f));
  panel.render();
  friendsChanged();
  void start();
}

/** Clears the group and the map. One tap, right next to "Add friend", so it can be taken back. */
function startOver(): void {
  const before = { friends: panel.friends.map((f) => ({ ...f })), mode, filter };
  const refill = (friends: Partial<Friend>[], m: Mode, k: PlaceFilter) => {
    panel.clear();
    friends.forEach((f) => panel.add(f));
    setMode(m);
    setFilter(k);
    panel.render();
    friendsChanged();
    updateHash(panel.located() as Located[]);
  };
  setPicking(null);
  if (run) {
    run = null;
    waves.clear();
    venueLights.set([], []);
    winner.hide();
    setDim(map, 0);
  }
  refill([{ name: 'You' }, {}], 'max', 'any');
  history.replaceState(null, '', location.pathname + location.search);
  snack('Cleared. Ready for a new group.', {
    label: 'Undo',
    run() { refill(before.friends, before.mode, before.filter); frameFriends(); },
  });
}

// ---------------------------------------------------------------- phases

function setPhase(p: Phase): void {
  phase = p;
  if (p !== 'edit') foldCredits();
  $('panel').classList.toggle('away', p === 'show' || p === 'result');
  $('loading').hidden = p !== 'loading';
  $('controls').hidden = !(p === 'show' || p === 'result');
  $('hud').hidden = p !== 'show';
  if (p !== 'result') card.hide();
  venueLights.showNames(p === 'result');
  panel.setBusy(p === 'loading');
  markers.sync(panel.friends, p === 'edit' || p === 'result');
}

function setLoadingText(text: string): void {
  $('loading-text').textContent = text;
  announce(text);
}

/** Jump to the end, even if the waves haven't started yet (camera still flying). */
function skipToResult(): void {
  clearTimeout(startTimer);
  if (!show.running && run && phase === 'show') show.start(run.tEnd);
  show.skip();
}

$('btn-edit').onclick = () => {
  skipToResult();
  card.hide();
  setPhase('edit');
  panel.sheet.go('full');
  if (!userMovedCamera) frameFriends(); // the panel just slid over some of them
  $('panel-title').focus({ preventScroll: true }); // the button that was pressed is gone
};
$('btn-replay').onclick = () => play(false);
$('btn-skip').onclick = skipToResult;
const speedIn = $<HTMLInputElement>('speed');
speedIn.oninput = () => {
  show.speed = +speedIn.value;
  $('speed-out').textContent = `${show.speed}×`;
};

// ---------------------------------------------------------------- worker

const worker = new Worker(new URL('./worker/router.worker.ts', import.meta.url), { type: 'module' });
let reqSeq = 0;
let pending: { id: number; resolve: (m: WorkerMessage) => void } | null = null;
worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
  const msg = e.data;
  if (!pending || msg.id !== pending.id) return; // stale response
  if (msg.type === 'progress') { setLoadingText(msg.stage); return; }
  pending.resolve(msg);
  pending = null;
};
worker.onerror = (e) => {
  pending?.resolve({ type: 'error', id: pending.id, code: 'internal', message: e.message || 'Worker crashed' });
  pending = null;
};

function compute(req: Omit<ComputeRequest, 'id' | 'type'>): Promise<WorkerMessage> {
  const id = ++reqSeq;
  return new Promise((resolve) => {
    pending = { id, resolve };
    worker.postMessage({ type: 'compute', id, ...req } satisfies ComputeRequest);
  });
}

// ---------------------------------------------------------------- run

const kmBetween = (a: number, b: number, c: number, d: number) => metersBetween(a, b, c, d) / 1000;

/** Identifies a set of locations: equal keys mean the same graph search. */
const locKey = (fs: { lat?: number; lon?: number }[]) =>
  fs.map((f) => `${f.lat!.toFixed(5)},${f.lon!.toFixed(5)}`).join('|');

async function start(): Promise<void> {
  // One search at a time; a newer request is picked up when the current one returns.
  if (phase === 'loading') return;
  // Snapshot: the panel stays editable while the worker runs, so never hold its live objects.
  const people = panel.located().map((f) => ({ ...f })) as Located[];
  if (people.length < MIN_FRIENDS) { panel.setError('Add at least two friends with a location.'); return; }
  setPicking(null);
  $('snack').hidden = true; // an old "Undo" must not swap the group mid-run

  // Size check: the friends' bounding box must fit in MAX_SPAN_KM.
  const s = Math.min(...people.map((f) => f.lat)), n = Math.max(...people.map((f) => f.lat));
  const w = Math.min(...people.map((f) => f.lon)), e = Math.max(...people.map((f) => f.lon));
  const spanNS = kmBetween(s, w, n, w), spanEW = kmBetween(s, w, s, e);
  if (Math.max(spanNS, spanEW) > MAX_SPAN_KM) {
    panel.setError(`Your group is spread across ${Math.round(Math.max(spanNS, spanEW))} km. This version handles groups within ${MAX_SPAN_KM} km of each other (one city). Move a pin closer.`);
    frameFriends(); // so there's a pin to move
    count('error/too-far-apart', 'Group too far apart');
    return;
  }

  // Padded region: a fraction of the span, at least PAD_KM, so detours outside the box are possible.
  const padLat = Math.max(PAD_FRACTION * (n - s), PAD_KM / 111);
  const padLon = Math.max(PAD_FRACTION * (e - w), PAD_KM / (111 * Math.cos((s * Math.PI) / 180)));
  const region: BBox = [s - padLat, w - padLon, n + padLat, e + padLon];

  const key = locKey(people);
  updateHash(people, sharedPlace);
  panel.friends.forEach((f) => (f.error = undefined));

  // Same locations as last time? Reuse the graph search, just re-rank and replay.
  if (run && run.key === key) {
    run.people = people.map(({ name, color, lat, lon }) => ({ name, color, lat, lon }));
    rerank(run);
    applyChoice(false);
    return play();
  }

  setPhase('loading');
  setLoadingText('Preparing…');
  // Show everyone while the roads load.
  map.fitBounds([[w, s], [e, n]], { padding: cameraPadding('edit'), duration: reducedMotion ? 0 : 700, maxZoom: 14 });
  // Route in the worker while the basemap is still loading.
  const [msg] = await Promise.all([
    compute({
      friends: people.map((f) => ({ lat: f.lat, lon: f.lon })),
      region,
      bakedUrl: new URL(`data/${CITY.id}.bin`, document.baseURI).href,
    }).then((m) => {
      if (!styleLoaded) setLoadingText('Loading the map…');
      return m;
    }),
    mapReady,
  ]);

  // Someone was moved, added or removed while we were routing: this answer is stale.
  if (locKey(panel.located()) !== key) {
    setPhase('edit');
    return start();
  }

  if (msg.type === 'error') {
    count(`error/${msg.code}`, `Search failed: ${msg.code}`);
    setPhase('edit');
    const who = msg.friendIndex !== undefined ? people[msg.friendIndex] : undefined;
    const live = who && panel.friends.find((f) => f.id === who.id);
    if (live) live.error = msg.message;
    panel.render();
    const prefix = who ? `${who.name}: ` : '';
    panel.setError(
      msg.code === 'off-road' ? `${prefix}that spot isn't near a drivable road. Drag their pin onto a street.` : prefix + msg.message,
      msg.code === 'overpass' || msg.code === 'internal' ? () => void start() : undefined,
    );
    return;
  }
  if (msg.type !== 'result') return;
  console.info('[route]', msg.source, `${msg.n} nodes, ${msg.seg.length / 2} segments, ${msg.venues.length} venues`, msg.timings);

  prepare(msg, key, people);
  play();
}

/** Converts a worker result into GPU buffers and the scored, ranked venue list. */
function prepare(res: ComputeResult, key: string, people: Located[]): void {
  const S = res.seg.length / 2;
  const { coords, seg } = res;

  // Segment endpoints in mercator, relative to an origin near the data (float32-safe).
  let mx = 0, my = 0;
  const merc = new Float64Array(res.n * 2);
  for (let i = 0; i < res.n; i++) {
    const [x, y] = toMercator(coords[2 * i], coords[2 * i + 1]);
    merc[2 * i] = x; merc[2 * i + 1] = y; mx += x; my += y;
  }
  const origin: [number, number] = [mx / res.n, my / res.n];
  const segs = new Float32Array(S * SEG_STRIDE);
  for (let k = 0; k < S; k++) {
    const u = seg[2 * k], v = seg[2 * k + 1], o = k * SEG_STRIDE;
    segs[o] = merc[2 * u] - origin[0]; segs[o + 1] = merc[2 * u + 1] - origin[1];
    segs[o + 2] = merc[2 * v] - origin[0]; segs[o + 3] = merc[2 * v + 1] - origin[1];
    segs[o + 4] = res.segWf[k]; segs[o + 5] = res.segWb[k];
    segs[o + 6] = CLASS_WIDTH[res.segCls[k]];
  }

  // Per friend: arrival times at both ends of every segment, counted from their front
  // door, so the wave reaches a venue exactly when the scored time says it does.
  const times = res.friends.map((f) => {
    const t = new Float32Array(S * 2);
    for (let k = 0; k < S; k++) {
      const du = f.dist[seg[2 * k]], dv = f.dist[seg[2 * k + 1]];
      t[2 * k] = Number.isFinite(du) ? f.accessSecs + du : 1e7;
      t[2 * k + 1] = Number.isFinite(dv) ? f.accessSecs + dv : 1e7;
    }
    return t;
  });

  waves.setData({ origin, segs, count: S, times, colors: people.map((p) => hexToRgb(p.color)) });

  run = {
    key, res, filter, ranked: [], chosen: 0, gone: null, routes: [], tEnd: 1,
    people: people.map(({ name, color, lat, lon }) => ({ name, color, lat, lon })),
  };
  rerank(run);
  if (sharedPlace) {
    const i = findPlace(res.venues, sharedPlace);
    if (i >= 0) run.chosen = i; else run.gone = sharedPlace.name;
    sharedPlace = null;
  }
  applyChoice(false);
}

/** Recomputes routes + card + link for the currently chosen venue. */
function applyChoice(refresh = true): void {
  if (!run) return;
  const { res, people } = run;
  const v = res.venues[run.chosen];

  // Route = parent pointers from the venue's node back to each friend's start node.
  run.routes = res.friends.map((f, i) => {
    const path = pathTo(f.parent, v.node);
    const coords: [number, number][] = [[people[i].lon, people[i].lat]];
    const times = [0];
    for (const node of path) { coords.push([res.coords[2 * node], res.coords[2 * node + 1]]); times.push(f.accessSecs + f.dist[node]); }
    coords.push([v.lon, v.lat]);
    times.push(v.times[i]);
    return { color: people[i].color, coords, times };
  });
  run.tEnd = Math.max(...v.times) * 1.06 + 15;
  waves.setRoutes(run.routes);
  venueLights.setChosen(run.chosen);
  updateHash(people, v);

  if (!refresh) return;
  if (phase === 'show') { show.retarget(run.tEnd); return; }
  if (phase === 'result') {
    venueLights.update(run.tEnd);
    waves.time = run.tEnd; // back down too: a nearer place needs less of the map inked
    waves.routeTime = ROUTES_COMPLETE;
    winner.show(v);
    showCard();
    map.triggerRepaint();
  }
}

function showCard(): void {
  if (!run) return;
  const r = run;
  const best = r.ranked[0];
  const alts = r.ranked.filter((i) => i !== r.chosen).slice(0, ALTERNATIVES).map((i) => ({ index: i, venue: r.res.venues[i] }));
  card.show({
    venue: r.res.venues[r.chosen], friends: r.people, mode, alts,
    filter: r.filter,
    isEmpty: (f) => !hasKind(r, f),
    // Someone tapped another place, or a link was sent for one.
    pick: r.chosen === best ? null : { index: best, name: r.res.venues[best].name },
    note: r.chosen !== best ? null // it speaks for the best place
      : r.gone ? `${r.gone} is no longer on our list, so here’s the best place now.`
      : r.filter === filter ? null
      : `No ${FILTERS[filter].plural} on our list near this group, so here’s the best place of any kind.`,
  });
}

/** The show is over: bring in the card, and take keyboard and screen reader users to it. */
function revealResult(): void {
  if (!run) return;
  setPhase('result');
  showCard();
  countResult(run);
  // Someone panning the map by keyboard keeps their place.
  if (document.activeElement === map.getCanvas()) announce(`Result: ${run.res.venues[run.chosen].name}`);
  else card.focusHeading();
}

// ---------------------------------------------------------------- counting (see track.ts)

const isDemo = (r: Run) => r.key === locKey(DEMO);
const counted = new Set<string>();

/** Counts each group once, when its result is on screen: not again for a replay or another mode. */
function countResult(r: Run): void {
  if (counted.has(r.key)) return;
  counted.add(r.key);
  if (isDemo(r)) return count('demo', 'Demo played');
  // Opened from a link, or our own page refreshed: this meeting point was found before.
  if (r.key === sharedKey) return;
  count('found', 'Meeting point found');
  // Outside the city, places come from OpenStreetMap: so few groups that a name could point to one.
  if (r.res.source !== 'baked') return;
  const v = r.res.venues[r.chosen];
  const name = v.area ? `${v.name}, ${v.area}` : v.name;
  count(`place/${v.kind}/${name}`, name);
}

// The place and each friend's drive open in Google Maps. Those links hold homes, so only the tap counts.
card.el.addEventListener('click', (e) => {
  const link = (e.target as Element).closest('a[href^="https://www.google.com/maps/"]');
  if (link && run && !isDemo(run)) count('open-in-maps', 'Opened in Google Maps');
});

// ---------------------------------------------------------------- animation

/**
 * Keeps the framed area clear of whichever UI is on screen: the friends panel while editing
 * or loading; the clock and playback bar during the show; then the result, at the side or bottom.
 */
function cameraPadding(during: 'edit' | 'show' | 'result') {
  const h = window.innerHeight, panelOpen = during === 'edit';
  if (isShort()) {
    // The card's width (--card-w in styles.css) plus its margin, a notch and some air.
    const card = Math.min(340, 0.46 * window.innerWidth) + 72;
    return panelOpen ? { top: 56, bottom: 40, left: card, right: 44 }
      : during === 'show' ? { top: 135, bottom: 50, left: 60, right: 60 }
      : { top: 60, bottom: 50, left: 44, right: card };
  }
  // The result isn't up yet, so the waves get the whole screen. Extra on top: the camera
  // pushes in as they run (DRIFT_ZOOM), which would slide a friend under the clock.
  if (isDesktop()) {
    return panelOpen ? { top: 90, bottom: 80, left: 470, right: 90 }
      : during === 'show' ? { top: 215, bottom: 130, left: 140, right: 140 }
      : { top: 90, bottom: 100, left: 90, right: 490 };
  }
  if (during === 'show') return { top: 175, bottom: 130, left: 58, right: 58 };
  const top = panelOpen ? 60 : 90;
  const sheet = panelOpen ? panel.sheet.visible : card.el.hidden ? RESULT_SHEET_PX : card.sheet.visible;
  return { top, bottom: Math.max(0, Math.min(sheet + 40, h - top - 90)), left: 38, right: 38 };
}
/** How much of the result sheet shows on a phone at first ("peek" in ui/result.ts), before it can be measured. */
const RESULT_SHEET_PX = 420;

/** Who is which color, for the HUD: on the map they are plain dots. */
function renderLegend(people: Run['people']): void {
  $('hud-legend').replaceChildren(...people.map((p) => {
    const li = document.createElement('li');
    li.style.setProperty('--c', p.color);
    li.innerHTML = '<span class="dot"></span><span class="nm"></span>';
    (li.lastElementChild as HTMLElement).textContent = p.name;
    return li;
  }));
}

/** Large enough to draw every route in full. */
const ROUTES_COMPLETE = 1e9;
/** How far the camera slowly pushes in during the waves (zoom levels). */
const DRIFT_ZOOM = 0.22;

/** Everyone plus the winner: what the camera frames. */
function showBounds(r: Run): maplibregl.LngLatBounds {
  const v = r.res.venues[r.chosen];
  const b = new maplibregl.LngLatBounds([v.lon, v.lat], [v.lon, v.lat]);
  r.people.forEach((p) => b.extend([p.lon, p.lat]));
  return b;
}

// Slow push-in toward the winner while the waves run. Any user pan/zoom cancels it.
let drift: { z0: number; c0: maplibregl.MercatorCoordinate; at: maplibregl.MercatorCoordinate } | null = null;
let userMovedCamera = false;
map.on('movestart', (e) => { if ((e as { originalEvent?: Event }).originalEvent) { drift = null; userMovedCamera = true; } });

// Turning the phone swaps the sheet for a side card: frame everyone again around whichever it is.
let wasShort = isShort();
map.on('resize', () => {
  if (isShort() === wasShort) return;
  wasShort = !wasShort;
  if (phase === 'edit') frameFriends();
  if (run && phase === 'result' && !userMovedCamera) map.fitBounds(showBounds(run), { padding: cameraPadding('result'), maxZoom: 15, duration: 0 });
});

/**
 * Plays the show from the top. With reduced motion a new result appears straight away,
 * without the waves; they still play if someone asks for them with Replay.
 */
function play(instant = reducedMotion): void {
  if (!run) return;
  const r = run;
  renderLegend(r.people);
  setPhase('show');
  venueLights.reset();
  winner.hide();
  setDim(map, 0);
  waves.intensity = 1;
  waves.fade = Math.max(40, r.tEnd * 0.07);
  waves.time = 0;
  waves.routeTime = 0;
  drift = null;
  userMovedCamera = false;

  const fly = reducedMotion ? 0 : 900;
  const bounds = showBounds(r);
  const padding = cameraPadding('show');
  map.fitBounds(bounds, { padding, duration: fly, maxZoom: 15 });
  // Drift starts from where the fly *ends*, not wherever the camera is when the timer fires.
  const target = map.cameraForBounds(bounds, { padding, maxZoom: 15 });

  // Let the camera settle before the waves start; a replay cancels a pending start.
  show.stop();
  clearTimeout(startTimer);
  if (instant) { skipToResult(); return; }
  startTimer = window.setTimeout(() => {
    if (run !== r) return;
    const v = r.res.venues[r.chosen];
    if (!reducedMotion && !userMovedCamera && target?.center && target.zoom !== undefined) {
      drift = {
        z0: target.zoom,
        c0: maplibregl.MercatorCoordinate.fromLngLat(target.center),
        at: maplibregl.MercatorCoordinate.fromLngLat([v.lon, v.lat]),
      };
    }
    show.start(r.tEnd);
  }, fly);
}
let startTimer = 0;

/** Zoom by `dz` around the winner, keeping it fixed on screen. */
function applyDrift(dz: number): void {
  if (!drift) return;
  const k = Math.pow(2, -dz);
  const c = new maplibregl.MercatorCoordinate(
    drift.at.x + (drift.c0.x - drift.at.x) * k,
    drift.at.y + (drift.c0.y - drift.at.y) * k,
  );
  map.jumpTo({ center: c.toLngLat(), zoom: drift.z0 + dz });
}

const counter = (orderTime: Float32Array, t: number) => {
  let lo = 0, hi = orderTime.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (orderTime[m] <= t) lo = m + 1; else hi = m; }
  return lo;
};

let winnerShown = false, cardShown = false, finaleCamera = false;
const show = new Show({
  wave(sim, progress) {
    if (!run) return;
    winnerShown = cardShown = finaleCamera = false;
    waves.time = sim;
    applyDrift(DRIFT_ZOOM * easeInOut(progress));
    venueLights.update(sim);
    $('hud-time').textContent = String(Math.floor(sim / 60));
    let settled = 0;
    for (const f of run.res.friends) settled += counter(f.orderTime, sim - f.accessSecs);
    $('hud-nodes').textContent = settled.toLocaleString('en-IN');
    map.triggerRepaint();
  },
  finale(ms) {
    if (!run) return;
    // 0–900ms: dim everything else.  200ms: winner pops.  250–2100ms: routes trace
    // from each home to the venue.  1100ms: result card.  Camera eases to the final frame.
    if (!finaleCamera) {
      finaleCamera = true;
      drift = null;
      if (!userMovedCamera) {
        map.fitBounds(showBounds(run), {
          padding: cameraPadding('result'), maxZoom: 15,
          duration: reducedMotion || ms >= FINALE_MS ? 0 : 1800, easing: easeInOut,
        });
      }
    }
    const d = easeOut(ms / 900);
    // Five overlapping inks get muddy: the more friends, the paler the wash left behind.
    waves.intensity = 1 - (run.people.length > 3 ? 0.73 : 0.64) * d;
    setDim(map, 0.35 * d);
    if (ms >= 200 && !winnerShown) { winner.show(run.res.venues[run.chosen]); winnerShown = true; }
    const p = easeInOut((ms - 250) / 1850);
    const tMax = Math.max(...run.routes.map((r) => r.times[r.times.length - 1]));
    waves.routeTime = p >= 1 ? ROUTES_COMPLETE : p * tMax;
    if (ms >= 1100 && !cardShown) { cardShown = true; revealResult(); }
    map.triggerRepaint();
  },
  done() {
    if (phase === 'show') revealResult();
    map.triggerRepaint();
  },
});

// ---------------------------------------------------------------- sharing

function updateHash(people: Spot[], place: Spot | null = null): void {
  history.replaceState(null, '', encodeState({ mode, filter, friends: people, place }));
}

async function share(): Promise<void> {
  if (!run) return;
  const v = run.res.venues[run.chosen];
  // Whoever opens the link would read "You" as themselves.
  const friends = run.people.map((p) => (p.name === 'You' ? { ...p, name: 'Friend 1' } : p));
  const url = location.href.split('#')[0] + encodeState({ mode, filter, friends, place: v });
  const demo = isDemo(run);
  const countShare = () => { if (!demo) count('share', 'Result shared'); };
  try {
    if (navigator.share && !isDesktop()) {
      await navigator.share({ title: 'Meet in the Middle', text: `Let's meet at ${v.name}`, url });
      countShare();
      return;
    }
    await navigator.clipboard.writeText(url);
    countShare();
    snack('Link copied. Anyone who opens it sees the same result.');
  } catch (err) {
    if ((err as Error).name !== 'AbortError') snack('Could not copy. Copy the address bar instead.');
  }
}

let snackTimer = 0;
function snack(text: string, action?: { label: string; run(): void }): void {
  const el = $('snack');
  el.textContent = text;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = action.label;
    b.onclick = () => { el.hidden = true; action.run(); };
    el.append(b);
  }
  el.hidden = false;
  announce(action ? `${text} ${action.label} available.` : text);
  clearTimeout(snackTimer);
  // Someone reaching for the button shouldn't have it vanish under them.
  const close = () => {
    if (el.matches(':focus-within, :hover')) snackTimer = window.setTimeout(close, 1500);
    else el.hidden = true;
  };
  snackTimer = window.setTimeout(close, action ? 7000 : 2800);
}

// ---------------------------------------------------------------- boot

// Pasting a different share link into an open tab only fires `hashchange`
// (our own replaceState() calls don't), so re-boot from the new link.
window.addEventListener('hashchange', () => location.reload());

const shared = decodeState(location.hash);
if (shared) {
  mode = shared.mode;
  filter = shared.filter;
  shared.friends.forEach((f) => panel.add({ name: f.name, lat: f.lat, lon: f.lon, label: 'From shared link' }));
  while (panel.friends.length < MIN_FRIENDS) panel.add();
} else {
  panel.add({ name: 'You' });
  panel.add();
}
panel.setMode(mode);
panel.setFilter(filter);
panel.render();
friendsChanged();
sharedPlace = shared?.place ?? null;
if (shared) sharedKey = locKey(shared.friends);
countNewPerson();
if (shared && panel.located().length >= MIN_FRIENDS) void start();

// Dev-only handle for inspecting frames (e.g. when rAF is throttled in a hidden tab).
// Vite strips this block from production builds.
if (import.meta.env.DEV) Object.assign(window, { __mitm: { map, waves, show, setDim } });
