// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// A bottom sheet you can drag, for phones. It rests at one of a few stops ("collapsed",
// "peek", "full"), follows the finger in between, and a flick carries it to the next one.
// Beside the map (see layout.ts) styles.css ignores all of this and shows a plain card.
import { hasSideCards } from './layout.ts';

export interface Stop { name: string; /** How much of the sheet shows, in px. */ height(): number }

/** Movement before a press counts as a drag, so taps on links and buttons still work. */
const SLOP = 6;
/** How far ahead a flick is projected, ms. */
const THROW_MS = 180;

export class Sheet {
  private at: number;
  private y = 0;

  /** `stops` go from least to most open. Elements marked `data-drag` always move the sheet. */
  constructor(private el: HTMLElement, private grip: HTMLButtonElement, private stops: Stop[], initial: string) {
    this.at = this.indexOf(initial);
    grip.onclick = () => this.step();
    grip.onkeydown = (e) => {
      const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      this.goTo(this.at + d);
    };
    this.listen();
    // Content that grows or shrinks must not shove the visible part around.
    // Its parts count too: at its tallest, one can grow at another's cost with no change overall.
    const resized = new ResizeObserver(() => { if (!this.dragging) this.settle(false); });
    for (const part of [el, ...el.children]) resized.observe(part);
    this.settle(false);
  }

  get stop(): string { return this.stops[this.at].name; }

  /** Height on screen once it has settled. */
  get visible(): number { return this.stops[this.at].height(); }

  go(name: string, animate = true): void {
    this.at = this.indexOf(name);
    this.settle(animate);
  }

  private indexOf(name: string): number { return this.stops.findIndex((s) => s.name === name); }

  private goTo(i: number): void {
    this.at = Math.min(this.stops.length - 1, Math.max(0, i));
    this.settle(true);
  }

  /** The grip as a button: open one stop further; from the top, back down one. */
  private step(): void { this.goTo(this.at === this.stops.length - 1 ? this.at - 1 : this.at + 1); }

  private offsetOf(i: number): number { return Math.max(0, this.el.offsetHeight - this.stops[i].height()); }

  private settle(animate: boolean): void {
    const top = this.at === this.stops.length - 1;
    this.el.dataset.at = this.stop;
    this.grip.setAttribute('aria-expanded', String(this.at > 0));
    this.grip.setAttribute('aria-label', top ? 'Shrink panel' : 'Expand panel');
    this.el.classList.toggle('still', !animate);
    this.move(this.offsetOf(this.at));
    if (!animate) { void this.el.offsetHeight; this.el.classList.remove('still'); }
  }

  private move(y: number): void {
    this.y = y;
    this.el.style.setProperty('--y', `${y}px`);
  }

  // ---- dragging

  private dragging = false;

  private listen(): void {
    let id = -1, startY = 0, fromY = 0, swallowClick = false;
    let trail: [t: number, y: number][] = [];

    this.el.addEventListener('pointerdown', (e) => {
      swallowClick = false;
      if (hasSideCards() || !e.isPrimary || e.button !== 0) return;
      const target = e.target as Element;
      // Fully open, the content scrolls and only the header drags. Below that, anywhere does.
      const full = this.at === this.stops.length - 1;
      if (target.closest('input') || (full && !target.closest('[data-drag]'))) return;
      id = e.pointerId;
      startY = e.clientY;
      // Pick it up from wherever it is, even mid-flight.
      fromY = new DOMMatrix(getComputedStyle(this.el).transform).m42;
      trail = [[e.timeStamp, e.clientY]];
    });

    this.el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      if (!this.dragging) {
        if (Math.abs(e.clientY - startY) < SLOP) return;
        this.dragging = true;
        getSelection()?.removeAllRanges(); // a mouse has begun selecting text by now
        startY = e.clientY;
        this.el.setPointerCapture(id);
        this.el.classList.add('dragging');
      }
      trail.push([e.timeStamp, e.clientY]);
      while (trail.length > 2 && e.timeStamp - trail[0][0] > 90) trail.shift();
      const y = fromY + e.clientY - startY;
      const max = this.offsetOf(0);
      // Past either end it gives a little and pulls back, instead of hitting a wall.
      this.move(y < 0 ? y * 0.2 : y > max ? max + (y - max) * 0.2 : y);
    });

    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      if (!this.dragging) return;
      this.dragging = false;
      swallowClick = true;
      this.el.classList.remove('dragging');
      const [t0, y0] = trail[0], [t1, y1] = trail[trail.length - 1];
      const speed = t1 > t0 && e.timeStamp - t1 < 80 ? (y1 - y0) / (t1 - t0) : 0;
      const aim = this.y + speed * THROW_MS;
      const off = this.stops.map((_, i) => Math.abs(this.offsetOf(i) - aim));
      void this.el.offsetHeight; // start the settle from where the finger left it
      this.goTo(off.indexOf(Math.min(...off)));
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
    // A drag that began on a link must not also open it.
    this.el.addEventListener('click', (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    this.el.addEventListener('dragstart', (e) => { if (!hasSideCards()) e.preventDefault(); });
  }
}
