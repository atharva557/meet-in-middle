// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// The CARTO basemap, repainted as a hazy January sky over Ahmedabad: pale enough that
// the waves can be laid on top like ink (see waveLayer.ts) and routes stay the boldest thing.
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

/** Shared with styles.css (--ink, --haze). */
export const INK = '#1d1b4c';
export const HAZE = '#f4f7f9';

const LAND = '#e9eef2', BUILT = '#e3e9ee', PARK = '#d3e6cf', WATER = '#a5d5e8';
const ROAD = '#ffffff', ROAD_EDGE = '#d2dae2', LANE = '#dde4ea', LABEL = '#5f6989';

function lineColor(id: string): string {
  if (/waterway/.test(id)) return WATER;
  if (/_case/.test(id)) return ROAD_EDGE;
  return /service|path|rail|boundary|aeroway/.test(id) ? LANE : ROAD;
}

function fillColor(id: string): string {
  if (id === 'water') return WATER;
  if (/park|landcover/.test(id)) return PARK;
  return /residential|building/.test(id) ? BUILT : LAND;
}

function repaint(l: LayerSpecification): LayerSpecification {
  if (l.type === 'background') return { ...l, paint: { ...l.paint, 'background-color': LAND } };
  // Some layers are parked as "transparent"; painting those would bring them back.
  if (l.type === 'fill' && l.paint?.['fill-color'] !== 'transparent' && !/shadow/.test(l.id)) {
    return { ...l, paint: { ...l.paint, 'fill-color': fillColor(l.id) } };
  }
  if (l.type === 'line') return { ...l, paint: { ...l.paint, 'line-color': lineColor(l.id) } };
  if (l.type === 'symbol' && l.paint?.['text-color'] !== 'transparent') {
    const big = /city|capital/.test(l.id);
    return { ...l, paint: { ...l.paint, 'text-color': big ? INK : LABEL, 'text-halo-color': HAZE, 'text-halo-width': 1.2 } };
  }
  return l;
}

export const daylight = (style: StyleSpecification): StyleSpecification => ({ ...style, layers: style.layers.map(repaint) });

/** For when CARTO can't be reached: the waves draw the road network themselves. */
export const PLAIN_STYLE: StyleSpecification = {
  version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': LAND } }],
};
