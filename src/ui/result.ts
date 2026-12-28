// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Result card: winning venue, everyone's drive, fairness toggle, alternatives, share.
import { CITY } from '../config.ts';
import type { VenueResult } from '../worker/protocol.ts';
import { MODES, minApart, statsOf, wholeMin, type Mode, type PlaceFilter, type Stats } from '../scoring.ts';
import { filterSeg, modeSeg } from './seg.ts';
import { Sheet } from './sheet.ts';
import { TripChart } from './tripChart.ts';

export interface ResultView {
  venue: VenueResult;
  friends: { name: string; color: string; lat: number; lon: number }[];
  mode: Mode;
  filter: PlaceFilter;
  /** Kinds of place with nothing within everyone's reach. */
  isEmpty(filter: PlaceFilter): boolean;
  /** Shown when the kind they asked for had to be widened. */
  note: string | null;
  /** The app's own answer, while another place is on the card. */
  pick: { index: number; name: string } | null;
  alts: { index: number; venue: VenueResult }[];
}

export interface ResultHooks {
  onMode(mode: Mode): void;
  onFilter(filter: PlaceFilter): void;
  onAlt(index: number): void;
  onShare(): void;
}

const KIND_LABEL = { cafe: 'Café', restaurant: 'Restaurant', food: 'Quick bites', mall: 'Mall' } as const;
/** The number each mode ranks by, so alternatives are compared on the same terms as the winner. */
const METRIC: Record<Mode, { label: string; min(s: Stats): number }> = {
  max: { label: 'longest', min: (s) => wholeMin(s.max) },
  total: { label: 'total', min: (s) => wholeMin(s.total) },
  gap: { label: 'apart', min: minApart },
};
/** "Café in Maninagar", "Mall on Drive-In Road": the area tells apart chains with several branches. */
function describe(v: VenueResult): string {
  if (!v.area) return KIND_LABEL[v.kind];
  return `${KIND_LABEL[v.kind]} ${/\b(road|rd|highway|marg)\b/i.test(v.area) ? 'on' : 'in'} ${v.area}`;
}
/** Star = picked by hand. */
const ICON_STAR = '<svg class="star" viewBox="0 0 24 24" role="img" aria-label="Hand-picked"><path d="m12 2.6 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9Z"/></svg>';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class ResultCard {
  readonly el = $<HTMLElement>('result');
  readonly sheet: Sheet;
  private chart = new TripChart($('r-chart'), document.querySelector('#r-lines') as SVGSVGElement, $<HTMLUListElement>('r-trips'));
  private kinds = filterSeg($('r-kind-seg'), (f) => this.hooks.onFilter(f));
  private modes = modeSeg($('r-mode-seg'), (m) => this.hooks.onMode(m));

  constructor(private hooks: ResultHooks) {
    const more = $<HTMLButtonElement>('r-more');
    this.sheet = new Sheet(this.el, $<HTMLButtonElement>('result-grip'), [
      { name: 'collapsed', height: () => $('r-chart').offsetTop + $('r-chart').offsetHeight * 0.68 },
      { name: 'peek', height: () => more.offsetTop + more.offsetHeight + parseFloat(getComputedStyle(this.el).paddingBottom) },
      { name: 'full', height: () => this.el.offsetHeight },
    ], 'peek');
    $<HTMLButtonElement>('r-share').onclick = () => hooks.onShare();
    more.onclick = () => this.sheet.go(this.sheet.stop === 'full' ? 'peek' : 'full');
  }

  show(v: ResultView): void {
    const fresh = this.el.hidden;
    const s = statsOf(v.venue.times);
    $('r-name').textContent = v.venue.name;
    $('r-name').classList.toggle('long', v.venue.name.length > 14);
    $('r-kind').innerHTML = `${v.venue.pick ? ICON_STAR : ''}<span></span>`;
    $('r-kind').lastElementChild!.textContent = describe(v.venue);
    const part = (m: Mode, txt: string) => `<span${m === v.mode ? ' class="on"' : ''}>${txt}</span>`;
    $('r-summary').innerHTML = [
      part('max', `Longest drive ${METRIC.max.min(s)} min,`),
      part('gap', `${METRIC.gap.min(s)} min apart,`),
      part('total', `${METRIC.total.min(s)} min in total.`),
      '<span>Without traffic.</span>',
    ].join(' ');

    // Everything the chart measures has to be on screen first.
    this.el.hidden = false;
    this.chart.show(v.friends.map((f, i) => ({
      name: f.name, color: f.color, secs: v.venue.times[i],
      href: `https://www.google.com/maps/dir/?api=1&origin=${f.lat},${f.lon}&destination=${v.venue.lat},${v.venue.lon}&travelmode=driving`,
    })), fresh);

    this.kinds.set(v.filter, v.isEmpty);
    $('r-note').hidden = !v.note;
    $('r-note').textContent = v.note ?? '';
    const pick = $<HTMLButtonElement>('r-pick');
    pick.hidden = !v.pick;
    if (v.pick) {
      const { index, name } = v.pick;
      pick.querySelector('b')!.textContent = name;
      pick.onclick = () => { this.hooks.onAlt(index); this.focusHeading(); }; // this button is gone by then
    }
    this.modes.set(v.mode);
    $('r-mode-blurb').textContent = MODES[v.mode].blurb;

    this.renderAlts(v, s);
    // Search by name where we know the area: that opens the place's own page (hours,
    // photos, whether it has closed) instead of a bare pin.
    const query = v.venue.area ? `${v.venue.name}, ${v.venue.area}, ${CITY.name}` : `${v.venue.lat},${v.venue.lon}`;
    $<HTMLAnchorElement>('r-maps').href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
    // A fresh result starts at the top; switching to an alternative keeps your place.
    if (fresh) { $('r-body').scrollTop = 0; this.sheet.go('peek', false); }
    document.body.classList.add('has-result');
  }

  private renderAlts(v: ResultView, s: Stats): void {
    const alts = $('r-alts');
    const focused = [...alts.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
    alts.replaceChildren();
    $('r-alts-title').hidden = !v.alts.length;
    const metric = METRIC[v.mode];
    const best = metric.min(s);
    for (const a of v.alts) {
      const val = metric.min(statsOf(a.venue.times));
      const worse = val - best;
      const li = document.createElement('li');
      li.innerHTML = `<button type="button"><span class="alt-name"><span></span>${a.venue.pick ? ICON_STAR : ''}</span>
        <span class="alt-delta"></span><span class="alt-meta"></span><span class="alt-val"></span></button>`;
      const b = li.firstElementChild as HTMLButtonElement;
      const set = (cls: string, text: string) => { b.querySelector(cls)!.textContent = text; };
      set('.alt-name span', a.venue.name);
      // Negative once you've switched to an alternative: the original winner is quicker.
      set('.alt-delta', worse === 0 ? 'Same' : `${worse > 0 ? '+' : '−'}${Math.abs(worse)} min`);
      b.querySelector('.alt-delta')!.classList.toggle('better', worse < 0);
      set('.alt-meta', describe(a.venue));
      set('.alt-val', `${val} min ${metric.label}`);
      b.setAttribute('aria-label', `Switch to ${a.venue.name}, ${describe(a.venue)}, ${val} min ${metric.label}`);
      b.onclick = () => this.hooks.onAlt(a.index);
      alts.append(li);
    }
    // The list was rebuilt under the keyboard user's feet: put them back on the same row.
    if (focused >= 0) alts.querySelectorAll('button')[Math.min(focused, v.alts.length - 1)]?.focus({ preventScroll: true });
  }

  /** For when the card first appears: puts keyboard and screen reader users at the answer. */
  focusHeading(): void { $('r-name').focus({ preventScroll: true }); }

  hide(): void {
    this.el.hidden = true;
    document.body.classList.remove('has-result');
  }
}
