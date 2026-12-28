// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// The result at a glance: everyone's dot, joined to the meeting place, as high as their drive
// is long. Level dots mean a fair spot. Each one opens that friend's route.
import { fmtMin, wholeMin } from '../scoring.ts';
import { reducedMotion } from './layout.ts';

export interface Trip { name: string; color: string; secs: number; href: string }

const ICON_OUT = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>';
const GLIDE_MS = 600;
const easeOut = (x: number) => 1 - (1 - x) ** 4;

export class TripChart {
  private items: HTMLLIElement[] = [];
  private lines: SVGPathElement[] = [];
  /** Height of each dot above the meeting place, as a share of the longest drive. */
  private now: number[] = [];
  private goal: number[] = [];
  private raf = 0;

  constructor(private box: HTMLElement, private svg: SVGSVGElement, private list: HTMLUListElement) {
    new ResizeObserver(() => this.draw()).observe(box);
  }

  /** `fresh`: rise from the meeting place, rather than gliding over from the previous one. */
  show(trips: Trip[], fresh: boolean): void {
    if (trips.length !== this.items.length) this.build(trips.length);
    const longest = Math.max(...trips.map((f) => wholeMin(f.secs)));
    this.goal = trips.map((f) => wholeMin(f.secs) / longest);
    if (fresh || this.now.length !== trips.length) this.now = trips.map(() => 0);

    trips.forEach((f, i) => {
      const li = this.items[i];
      li.style.setProperty('--c', f.color);
      this.lines[i].style.stroke = f.color;
      const a = li.firstElementChild as HTMLAnchorElement;
      a.href = f.href;
      a.querySelector('b')!.textContent = fmtMin(f.secs);
      a.querySelector('.who')!.textContent = f.name;
      a.setAttribute('aria-label', `${f.name}, ${fmtMin(f.secs)}. Open their route in Google Maps`);
    });
    this.glide();
  }

  private build(n: number): void {
    this.items = Array.from({ length: n }, () => {
      const li = document.createElement('li');
      li.innerHTML = `<a class="trip" target="_blank" rel="noopener" draggable="false">
        <b></b><span class="nm"><span class="who"></span>${ICON_OUT}</span><span class="dot"></span></a>`;
      return li;
    });
    this.list.replaceChildren(...this.items);
    this.box.classList.toggle('many', n > 3); // smaller type, so five names fit side by side
    this.lines = this.items.map(() => document.createElementNS('http://www.w3.org/2000/svg', 'path'));
    const meet = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    meet.setAttribute('r', '7');
    this.svg.replaceChildren(...this.lines, meet);
  }

  private glide(): void {
    cancelAnimationFrame(this.raf);
    const from = [...this.now];
    if (reducedMotion) { this.now = [...this.goal]; this.draw(); return; }
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - t0) / GLIDE_MS));
      this.now = this.goal.map((g, i) => from[i] + (g - from[i]) * easeOut(p));
      this.draw();
      if (p < 1) this.raf = requestAnimationFrame(tick);
    };
    this.draw();
    this.raf = requestAnimationFrame(tick);
  }

  private draw(): void {
    const W = this.box.clientWidth, H = this.box.clientHeight, n = this.items.length;
    if (!W || !n) return;
    const dot = (this.items[0].querySelector('.dot') as HTMLElement).offsetHeight;
    const label = this.items[0].offsetHeight - dot;
    const ground = H - 11;
    const gap = Math.min((W - 12) / n, 124);
    this.list.style.setProperty('--gap', `${gap}px`);
    // Dot centres, from "just off the ground" to "longest drive, label still inside".
    const highest = label + dot / 2 + 2, lowest = ground - dot / 2 - 14;
    this.items.forEach((li, i) => {
      const x = W / 2 + (i - (n - 1) / 2) * gap;
      const y = Math.min(lowest, ground - (ground - highest) * this.now[i]);
      li.style.transform = `translate(${x}px, ${y - dot / 2 - label}px)`;
      const sag = y + (ground - y) * 0.8;
      this.lines[i].setAttribute('d', `M${x} ${y}Q${x + (W / 2 - x) * 0.25} ${sag} ${W / 2} ${ground}`);
    });
    const meet = this.svg.lastElementChild!;
    meet.setAttribute('cx', String(W / 2));
    meet.setAttribute('cy', String(ground));
  }
}
