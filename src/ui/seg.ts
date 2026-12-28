// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// A one-of-many choice. The buttons stay put and a thumb slides to the chosen one, so
// it's clear what changed. Works like native radio buttons: one tab stop, arrow keys move.
import { FILTERS, FILTER_ORDER, MODES, MODE_ORDER, type Mode, type PlaceFilter } from '../scoring.ts';

export class Seg<T extends string> {
  private buttons = new Map<T, HTMLButtonElement>();
  private value?: T;

  constructor(private el: HTMLElement, options: readonly T[], label: (v: T) => string, onPick: (v: T) => void) {
    for (const v of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.textContent = label(v);
      b.onclick = () => { if (v !== this.value) onPick(v); };
      this.buttons.set(v, b);
    }
    el.replaceChildren(...this.buttons.values());
    el.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const open = [...this.buttons].filter(([, b]) => !b.disabled);
      const at = open.findIndex(([v]) => v === this.value);
      const [next, button] = open[(at + step + open.length) % open.length];
      button.focus();
      if (next !== this.value) onPick(next);
    });
    // Also catches the moment a hidden panel is first shown: until then nothing has a size.
    new ResizeObserver(() => this.place(false)).observe(el);
  }

  set(value: T, isDisabled: (v: T) => boolean = () => false): void {
    const moved = this.value !== value;
    this.value = value;
    for (const [v, b] of this.buttons) {
      b.setAttribute('aria-checked', String(v === value));
      b.tabIndex = v === value ? 0 : -1;
      b.disabled = isDisabled(v);
    }
    if (moved) this.place(true);
  }

  private place(slide: boolean): void {
    const b = this.value && this.buttons.get(this.value);
    if (!b || !b.offsetWidth) return;
    this.el.classList.toggle('slide', slide && this.el.style.getPropertyValue('--w') !== '');
    this.el.style.setProperty('--x', `${b.offsetLeft}px`);
    this.el.style.setProperty('--w', `${b.offsetWidth}px`);
  }
}

export const modeSeg = (el: HTMLElement, onPick: (m: Mode) => void) =>
  new Seg<Mode>(el, MODE_ORDER, (m) => MODES[m].label, onPick);
export const filterSeg = (el: HTMLElement, onPick: (f: PlaceFilter) => void) =>
  new Seg<PlaceFilter>(el, FILTER_ORDER, (f) => FILTERS[f].label, onPick);
