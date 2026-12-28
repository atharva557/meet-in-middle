// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Everything drawn on the map besides the wave layer: friend pins, candidate
// venues (which light up once every wave has reached them), winner pulse.
import maplibregl, {
  type ExpressionSpecification, type FilterSpecification, type GeoJSONSource, type Map as MLMap, type PointLike,
} from 'maplibre-gl';
import type { WaveLayer } from './waveLayer.ts';
import type { VenueResult } from '../worker/protocol.ts';
import { HAZE, INK } from './basemap.ts';

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

export function installLayers(map: MLMap, waves: WaveLayer): void {
  // Insert under the basemap's labels so street names stay readable over the ink, but above
  // every road: the light style has a stray water label below them.
  const base = map.getStyle().layers;
  const lastRoad = base.map((l) => l.type !== 'symbol').lastIndexOf(true);
  const firstSymbol = base.slice(lastRoad + 1).find((l) => l.type === 'symbol')?.id;

  map.addSource('dimmer', {
    type: 'geojson',
    data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]] } },
  });
  map.addLayer({ id: 'dimmer', type: 'fill', source: 'dimmer', paint: { 'fill-color': HAZE, 'fill-opacity': 0 } }, firstSymbol);
  map.addLayer(waves, firstSymbol);

  map.addSource('venues', { type: 'geojson', data: EMPTY });
  const lit: ExpressionSpecification = ['boolean', ['feature-state', 'lit'], false];
  map.addLayer({
    id: 'venues', type: 'circle', source: 'venues',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, ['case', lit, 2.2, 1.0], 15, ['case', lit, 5, 3.5]],
      'circle-color': ['case', lit, ['case', ['get', 'pick'], INK, '#6f75a3'], '#8d97b5'],
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 12, ['case', lit, 0.95, 0.28], 13, ['case', lit, 0.95, 0.85]],
      'circle-stroke-color': '#ffffff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 0, 13, 1],
    },
  });

  // Place names, in the basemap's own typeface. (The plain fallback background has no fonts.)
  const font = map.getStyle().layers
    .flatMap((l) => (l.type === 'symbol' && Array.isArray(l.layout?.['text-font']) ? [l.layout['text-font'] as string[]] : []))
    .find(([first]) => /regular|medium/i.test(first) && !/italic/i.test(first));
  if (map.getStyle().glyphs && font) {
    map.addLayer({
      id: 'venue-names', type: 'symbol', source: 'venues', filter: nameFilter(-1),
      layout: {
        visibility: 'none',
        'text-field': ['get', 'name'], 'text-font': font,
        'text-size': ['interpolate', ['linear'], ['zoom'], 11, 11, 15, 13],
        'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.7, 'text-justify': 'auto', 'text-max-width': 8,
        // Where names collide, the better-ranked place keeps its label.
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: { 'text-color': ['case', ['get', 'pick'], INK, '#565b85'], 'text-halo-color': HAZE, 'text-halo-width': 1.6 },
    });
    // The winner's label is a DOM marker, which map text doesn't know to avoid. This invisible
    // copy, placed first because it is on top, keeps that space clear.
    map.addLayer({
      id: 'winner-space', type: 'symbol', source: 'venues', filter: ['==', ['id'], -1],
      layout: {
        visibility: 'none', 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 16, 'text-max-width': 99,
        'text-anchor': 'bottom', 'text-offset': [0, -0.4], 'text-padding': 12, 'text-allow-overlap': true,
      },
      paint: { 'text-opacity': 0 },
    });
  }
  // Routes are drawn by the WaveLayer itself (smooth per-pixel reveal, no GeoJSON churn).
}

/** The best few names when zoomed out, all of them up close. The winner has its own, bigger label. */
const nameFilter = (chosen: number): FilterSpecification => ['all',
  ['!=', ['id'], chosen],
  ['<', ['get', 'rank'], ['step', ['zoom'], 25, 12, 150, 13, 1e6]],
];

export function setDim(map: MLMap, opacity: number): void {
  map.setPaintProperty('dimmer', 'fill-opacity', opacity);
}

// ---------- Venues ----------

/** Places on the map: they light up in order of "time until every friend has arrived", then show names. */
export class VenueLights {
  /** Venue indices by arrival time, and those times. Indices double as map feature ids. */
  private order: number[] = [];
  private tmax: number[] = [];
  private cursor = 0;

  constructor(private map: MLMap) {}

  /** Shows the venues in `ranked` (indices into `venues`, best first). */
  set(venues: VenueResult[], ranked: number[]): void {
    this.reset();
    this.tmax = venues.map((v) => Math.max(...v.times));
    this.order = [...ranked].sort((a, b) => this.tmax[a] - this.tmax[b]);
    (this.map.getSource('venues') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: ranked.map((i, rank) => ({
        type: 'Feature', id: i, properties: { name: venues[i].name, pick: !!venues[i].pick, rank },
        geometry: { type: 'Point', coordinates: [venues[i].lon, venues[i].lat] },
      })),
    });
  }

  showNames(on: boolean): void {
    if (!this.map.getLayer('venue-names')) return;
    for (const id of ['venue-names', 'winner-space']) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  setChosen(i: number): void {
    if (!this.map.getLayer('venue-names')) return;
    this.map.setFilter('venue-names', nameFilter(i));
    this.map.setFilter('winner-space', ['==', ['id'], i]);
  }

  /** The place under a tap: its name if that was hit, else the nearest dot within a fingertip. */
  at({ x, y }: { x: number; y: number }): number | null {
    const R = 12;
    const hit = (layer: string, box: PointLike | [PointLike, PointLike]) =>
      (this.map.getLayer(layer) ? this.map.queryRenderedFeatures(box, { layers: [layer] }) : []);
    const name = hit('venue-names', [x, y])[0];
    if (name) return name.id as number;
    let best: number | null = null, bestD = R;
    for (const f of hit('venues', [[x - R, y - R], [x + R, y + R]])) {
      const p = this.map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) { best = f.id as number; bestD = d; }
    }
    return best;
  }

  /** Advance to simulation time t; only venues that newly qualify get a state update. */
  update(t: number): void {
    while (this.cursor < this.order.length && this.tmax[this.order[this.cursor]] <= t) {
      this.map.setFeatureState({ source: 'venues', id: this.order[this.cursor] }, { lit: true });
      this.cursor++;
    }
  }

  reset(): void {
    if (this.map.getSource('venues')) this.map.removeFeatureState({ source: 'venues' });
    this.cursor = 0;
  }
}

// ---------- Markers ----------

export class FriendMarkers {
  private markers = new Map<number, maplibregl.Marker>();

  constructor(private map: MLMap, private onDrag: (id: number, lat: number, lon: number) => void) {}

  sync(friends: { id: number; name: string; color: string; lat?: number; lon?: number }[], draggable: boolean): void {
    const alive = new Set<number>();
    for (const f of friends) {
      if (f.lat === undefined || f.lon === undefined) continue;
      alive.add(f.id);
      let m = this.markers.get(f.id);
      if (!m) {
        const el = document.createElement('div');
        el.className = 'fmarker';
        el.innerHTML = '<span class="dot"></span>';
        m = new maplibregl.Marker({ element: el, draggable: true });
        m.on('dragend', () => { const p = m!.getLngLat(); this.onDrag(f.id, p.lat, p.lng); });
        m.setLngLat([f.lon, f.lat]).addTo(this.map);
        this.markers.set(f.id, m);
      }
      const el = m.getElement();
      el.style.setProperty('--c', f.color);
      el.title = f.name;
      m.setLngLat([f.lon, f.lat]);
      m.setDraggable(draggable);
    }
    for (const [id, m] of this.markers) if (!alive.has(id)) { m.remove(); this.markers.delete(id); }
  }
}

export class WinnerMarker {
  private marker?: maplibregl.Marker;

  constructor(private map: MLMap) {}

  show(v: VenueResult): void {
    this.hide();
    // MapLibre positions the root element with `transform`, so the pop-in
    // animation lives on an inner element to avoid clobbering it.
    const el = document.createElement('div');
    el.innerHTML = '<div class="wmarker pop"><span class="ring"></span><span class="ring"></span><span class="ring"></span><span class="core"></span><span class="label"></span></div>';
    (el.querySelector('.label') as HTMLElement).textContent = v.name;
    this.marker = new maplibregl.Marker({ element: el }).setLngLat([v.lon, v.lat]).addTo(this.map);
  }

  hide(): void { this.marker?.remove(); this.marker = undefined; }
}
