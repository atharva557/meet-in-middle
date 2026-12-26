// Friend list editor: names, address search (Nominatim), pin-drop, add/remove.
import { CITY, FRIEND_COLORS, MAX_FRIENDS, MIN_FRIENDS } from '../config.ts';
import { GeocodeError, inSearchArea, searchPlaces, type Place } from '../geo/geocode.ts';
import { FILTERS, FILTER_ORDER, MODES, MODE_ORDER, type Mode, type PlaceFilter } from '../scoring.ts';

export interface Friend {
  id: number;
  name: string;
  color: string;
  lat?: number;
  lon?: number;
  label?: string;
  error?: string;
}

export interface PanelHooks {
  /** Friend list or a location changed. */
  onChange(): void;
  onPick(friendId: number | null): void;
  onRun(): void;
  onMode(mode: Mode): void;
  onFilter(filter: PlaceFilter): void;
  onDemo(): void;
  onReset(): void;
  /** A friend was placed from a search result or the device's location (not by tapping the map). */
  onPlaced(friendId: number, how: 'search' | 'gps'): void;
}

const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

const ICON_PIN = '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12Z"/><circle cx="12" cy="9" r="2.5"/></svg>';
const ICON_SEARCH = '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg>';
const ICON_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const ICON_LOCATE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
const canGeolocate = 'geolocation' in navigator && window.isSecureContext;

/** Renders a segmented one-of-many toggle into `el`. */
function renderSeg<T extends string>(
  el: HTMLElement, options: T[], value: T, label: (v: T) => string, onPick: (v: T) => void, isDisabled = (_: T) => false,
): void {
  // Buttons are rebuilt on every pick, so hand keyboard focus on to the new one.
  const hadFocus = el.contains(document.activeElement);
  el.replaceChildren(...options.map((v) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(v === value));
    b.textContent = label(v);
    b.disabled = isDisabled(v);
    b.onclick = () => onPick(v);
    return b;
  }));
  if (hadFocus) el.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus();
}

/** Renders the 3-way fairness toggle into `el`. */
export function renderModeSeg(el: HTMLElement, blurb: HTMLElement, mode: Mode, onPick: (m: Mode) => void): void {
  renderSeg(el, MODE_ORDER, mode, (m) => MODES[m].label, onPick);
  blurb.textContent = MODES[mode].blurb;
}

/** Renders the kind-of-place toggle into `el`; kinds with nothing to offer are greyed out. */
export function renderFilterSeg(
  el: HTMLElement, filter: PlaceFilter, onPick: (f: PlaceFilter) => void, isEmpty?: (f: PlaceFilter) => boolean,
): void {
  renderSeg(el, FILTER_ORDER, filter, (f) => FILTERS[f].label, onPick, isEmpty);
}

export class Panel {
  readonly friends: Friend[] = [];
  private nextId = 1;
  private rows = new Map<number, HTMLLIElement>();
  private list = $<HTMLOListElement>('#friend-list');
  private goBtn = $<HTMLButtonElement>('#go');
  private addBtn = $<HTMLButtonElement>('#add-friend');
  private demoBtn = $<HTMLButtonElement>('#demo');
  private errEl = $<HTMLParagraphElement>('#panel-error');
  private hintEl = $<HTMLParagraphElement>('#go-hint');
  /** True while a route search is running; survives re-renders. */
  private busy = false;
  /** Friend waiting on a device-location fix; survives re-renders. */
  private locatingId: number | null = null;
  pickingId: number | null = null;

  constructor(private hooks: PanelHooks) {
    this.addBtn.onclick = () => { this.add(); this.render(); this.focusLast(); hooks.onChange(); };
    this.goBtn.onclick = () => hooks.onRun();
    // Once someone is placed, the demo would silently wipe them: offer that openly instead.
    this.demoBtn.onclick = () => (this.located().length ? hooks.onReset() : hooks.onDemo());
  }

  add(init: Partial<Friend> = {}): Friend {
    const used = new Set(this.friends.map((f) => f.color));
    const color = FRIEND_COLORS.find((c) => !used.has(c)) ?? FRIEND_COLORS[0];
    const f: Friend = { id: this.nextId++, name: `Friend ${this.friends.length + 1}`, color, ...init };
    this.friends.push(f);
    return f;
  }

  clear(): void { this.friends.length = 0; }

  remove(id: number): void {
    const i = this.friends.findIndex((f) => f.id === id);
    if (i >= 0) this.friends.splice(i, 1);
    if (this.pickingId === id) this.hooks.onPick(null);
  }

  located(): Friend[] { return this.friends.filter((f) => f.lat !== undefined && f.lon !== undefined); }

  setLocation(id: number, lat: number, lon: number, label?: string): void {
    const f = this.friends.find((x) => x.id === id);
    if (!f) return;
    f.lat = lat; f.lon = lon; f.label = label ?? f.label ?? 'Pinned on map'; f.error = undefined;
    // A manual placement wins over a GPS fix that hasn't arrived yet.
    if (this.locatingId === id) this.locatingId = null;
    this.render();
  }

  setMode(mode: Mode): void {
    renderModeSeg($('#mode-seg'), $('#mode-blurb'), mode, (m) => this.hooks.onMode(m));
  }

  setFilter(filter: PlaceFilter): void {
    renderFilterSeg($('#kind-seg'), filter, (f) => this.hooks.onFilter(f));
  }

  setError(msg: string | null, retry?: () => void): void {
    this.errEl.hidden = !msg;
    this.errEl.textContent = msg ?? '';
    if (msg && retry) {
      const b = document.createElement('button');
      b.className = 'ghost';
      b.textContent = 'Retry';
      b.onclick = retry;
      this.errEl.append(' ', b);
    }
  }

  /** Also keeps the main button honest: it says what's missing instead of just greying out. */
  setBusy(busy: boolean): void {
    this.busy = busy;
    this.demoBtn.disabled = busy;
    const placed = this.located().length;
    this.demoBtn.textContent = placed ? 'Start over' : 'Try a demo';
    const need = Math.max(0, MIN_FRIENDS - placed);
    this.goBtn.disabled = busy || need > 0;
    this.goBtn.textContent = busy ? 'Finding the middle…'
      : need === 0 ? 'Find the fair middle'
      : placed === 0 ? `Add ${need} locations to start`
      : `Add ${need} more location${need > 1 ? 's' : ''} to start`;

    // Runs use only placed friends: say so rather than silently dropping someone.
    const unplaced = this.friends.filter((f) => f.lat === undefined);
    this.hintEl.hidden = busy || need > 0 || unplaced.length === 0;
    if (unplaced.length === 1) {
      const who = unplaced[0].name;
      this.hintEl.textContent = who === 'You' ? 'You aren’t placed yet, so you’ll be left out.' : `${who} isn’t placed yet and will be left out.`;
    } else {
      this.hintEl.textContent = `${unplaced.length} friends aren’t placed yet and will be left out.`;
    }
  }

  /** Places a friend at the device's current position (first row only: it's whoever holds the phone). */
  private locate(f: Friend): void {
    this.locatingId = f.id;
    this.render();
    const fail = (msg: string) => {
      if (this.locatingId !== f.id) return; // placed some other way in the meantime
      this.locatingId = null;
      this.render();
      const row = this.rows.get(f.id);
      if (!row) return;
      // Transient, like search errors: the next edit brings the shortcut back for a retry.
      f.error = msg;
      this.patchRow(row, f);
      f.error = undefined;
    };
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!this.friends.includes(f) || this.locatingId !== f.id) return;
        const { latitude: lat, longitude: lon } = pos.coords;
        if (!inSearchArea(lat, lon)) return fail(`You seem to be outside ${CITY.name}. Search an address or drop a pin instead.`);
        this.locatingId = null;
        this.setLocation(f.id, lat, lon, 'Your current location');
        this.hooks.onPlaced(f.id, 'gps');
      },
      (err) => fail(err.code === err.PERMISSION_DENIED
        ? 'Location access is off. Search an address or drop a pin instead.'
        : 'Couldn’t get your location. Search an address or drop a pin instead.'),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }

  private focusLast(): void {
    const last = this.friends[this.friends.length - 1];
    if (last) this.rows.get(last.id)?.querySelector<HTMLInputElement>('input.q')?.focus();
  }

  /** Keyed render: rows are created once per friend and patched in place. */
  render(): void {
    const alive = new Set(this.friends.map((f) => f.id));
    for (const [id, row] of this.rows) if (!alive.has(id)) { row.remove(); this.rows.delete(id); }
    this.friends.forEach((f, i) => {
      let row = this.rows.get(f.id);
      if (!row) { row = this.createRow(f); this.rows.set(f.id, row); }
      if (this.list.children[i] !== row) this.list.insertBefore(row, this.list.children[i] ?? null);
      this.patchRow(row, f);
    });
    this.addBtn.disabled = this.friends.length >= MAX_FRIENDS;
    this.setBusy(this.busy);
  }

  private patchRow(row: HTMLLIElement, f: Friend): void {
    row.style.color = f.color;
    row.style.setProperty('--c', f.color);
    row.classList.toggle('err', !!f.error);
    const name = $<HTMLInputElement>('input.name', row);
    if (document.activeElement !== name) name.value = f.name;
    const pin = $<HTMLButtonElement>('.pin', row);
    pin.classList.toggle('on', this.pickingId === f.id);
    pin.setAttribute('aria-pressed', String(this.pickingId === f.id));
    $<HTMLButtonElement>('.remove', row).hidden = this.friends.length <= MIN_FRIENDS && f.lat === undefined;

    const st = $<HTMLParagraphElement>('.friend-status', row);
    st.className = 'friend-status' + (f.error ? ' bad' : f.lat !== undefined ? ' ok' : '');
    const offerLocate = canGeolocate && this.friends[0] === f && f.lat === undefined && !f.error
      && this.pickingId !== f.id && this.locatingId !== f.id;
    if (offerLocate) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'locate';
      b.innerHTML = `${ICON_LOCATE}<span>Use my current location</span>`;
      b.onclick = () => this.locate(f);
      st.replaceChildren(b);
    } else {
      // No placeholder hint: the input and pin button already say what to do, and
      // on a phone every line here pushes the map further off screen.
      st.textContent = f.error ?? f.label
        ?? (this.pickingId === f.id ? 'Tap the map to place' : this.locatingId === f.id ? 'Finding your location…' : '');
    }
    st.hidden = !offerLocate && !st.textContent;
  }

  private createRow(f: Friend): HTMLLIElement {
    const row = document.createElement('li');
    row.className = 'friend';
    row.innerHTML = `
      <div class="friend-top">
        <span class="dot" aria-hidden="true"></span>
        <input class="name" type="text" maxlength="24" aria-label="Friend name" />
        <button class="icon-btn plain remove" type="button" aria-label="Remove friend">${ICON_X}</button>
      </div>
      <form class="friend-search">
        <input class="q" type="text" enterkeyhint="search" placeholder="Address, area or landmark" aria-label="Search address" />
        <button class="icon-btn" type="submit" aria-label="Search" title="Search">${ICON_SEARCH}</button>
        <button class="icon-btn pin" type="button" aria-label="Drop a pin on the map" title="Drop a pin on the map">${ICON_PIN}</button>
      </form>
      <ul class="results" hidden></ul>
      <p class="friend-status"></p>`;

    const name = $<HTMLInputElement>('input.name', row);
    name.oninput = () => { f.name = name.value.trim() || 'Friend'; this.hooks.onChange(); };
    name.onblur = () => { name.value = f.name; };

    $<HTMLButtonElement>('.remove', row).onclick = () => {
      if (this.friends.length > MIN_FRIENDS) this.remove(f.id);
      else { f.lat = f.lon = f.label = f.error = undefined; }
      this.render();
      this.hooks.onChange();
    };

    $<HTMLButtonElement>('.pin', row).onclick = () => this.hooks.onPick(this.pickingId === f.id ? null : f.id);

    const form = $<HTMLFormElement>('form', row);
    const q = $<HTMLInputElement>('input.q', row);
    const results = $<HTMLUListElement>('.results', row);
    /** Search feedback. The status line is hidden while empty, so it must be shown again too. */
    const say = (text: string, bad = false) => {
      const st = $<HTMLParagraphElement>('.friend-status', row);
      st.className = 'friend-status' + (bad ? ' bad' : '');
      st.textContent = text;
      st.hidden = false;
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const query = q.value.trim();
      results.hidden = true;
      if (query.length < 3) return say('Type at least 3 letters to search.', true);
      say('Searching…');
      let places: Place[];
      try {
        places = await searchPlaces(query);
      } catch (err) {
        f.error = err instanceof GeocodeError ? err.message : 'Search failed.';
        this.patchRow(row, f);
        f.error = undefined;
        return;
      }
      if (places.length === 0) {
        return say('No match in Ahmedabad. Try an area or landmark, or drop a pin.', true);
      }
      results.replaceChildren(...places.map((p) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.innerHTML = '<span></span><small></small>';
        b.children[0].textContent = p.label;
        b.children[1].textContent = p.detail;
        b.onclick = () => {
          results.hidden = true;
          q.value = '';
          this.setLocation(f.id, p.lat, p.lon, p.detail ? `${p.label}, ${p.detail.split(',')[0]}` : p.label);
          this.hooks.onPlaced(f.id, 'search');
        };
        li.append(b);
        return li;
      }));
      results.hidden = false;
      this.patchRow(row, f);
      (results.querySelector('button') as HTMLButtonElement | null)?.focus();
    };
    // Esc backs out of the suggestions to the search box, ready to refine the query.
    results.onkeydown = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      results.hidden = true;
      q.focus();
    };
    return row;
  }
}
