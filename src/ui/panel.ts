// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Friend list editor: names, address search, pin-drop, add/remove.
import { CITY, FRIEND_COLORS, MAX_FRIENDS, MIN_FRIENDS } from '../config.ts';
import { GeocodeError, inSearchArea, type Place } from '../geo/geocode.ts';
import { findPlaces } from '../geo/search.ts';
import { MODES, type Mode, type PlaceFilter } from '../scoring.ts';
import { count } from '../track.ts';
import { announce } from './announce.ts';
import { filterSeg, modeSeg } from './seg.ts';
import { Sheet } from './sheet.ts';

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

const icon = (d: string) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON_PIN = icon('<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12Z"/><circle cx="12" cy="9" r="2.5"/>');
const ICON_SEARCH = icon('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>');
const ICON_X = icon('<path d="M6 6l12 12M18 6 6 18"/>');
const ICON_EDIT = icon('<path d="M4 20h4L19 9l-4-4L4 16v4Z"/>');
const ICON_LOCATE = icon('<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>');
const canGeolocate = 'geolocation' in navigator && window.isSecureContext;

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
  /** Placed friends whose search box is open again, to move them. */
  private editing = new Set<number>();
  pickingId: number | null = null;
  readonly sheet: Sheet;
  private modes = modeSeg($('#mode-seg'), (m) => this.hooks.onMode(m));
  private kinds = filterSeg($('#kind-seg'), (f) => this.hooks.onFilter(f));

  constructor(private hooks: PanelHooks) {
    const el = $('#panel'), head = $('#panel-head');
    this.sheet = new Sheet(el, $<HTMLButtonElement>('#panel-grip'), [
      { name: 'collapsed', height: () => head.offsetTop + head.offsetHeight + parseFloat(getComputedStyle(el).paddingBottom) },
      { name: 'full', height: () => el.offsetHeight },
    ], 'full');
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
    this.editing.delete(id);
    if (this.pickingId === id) this.hooks.onPick(null);
  }

  located(): Friend[] { return this.friends.filter((f) => f.lat !== undefined && f.lon !== undefined); }

  setLocation(id: number, lat: number, lon: number, label?: string): void {
    const f = this.friends.find((x) => x.id === id);
    if (!f) return;
    f.lat = lat; f.lon = lon; f.label = label ?? f.label ?? 'Pinned on map'; f.error = undefined;
    this.editing.delete(id);
    // A manual placement wins over a GPS fix that hasn't arrived yet.
    if (this.locatingId === id) this.locatingId = null;
    this.render();
  }

  setMode(mode: Mode): void {
    this.modes.set(mode);
    $('#mode-blurb').textContent = MODES[mode].blurb;
  }

  setFilter(filter: PlaceFilter): void { this.kinds.set(filter); }

  setError(msg: string | null, retry?: () => void): void {
    this.errEl.hidden = !msg;
    this.errEl.textContent = msg ?? '';
    if (msg && retry) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'soft';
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
    announce('Finding your location…');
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
      announce(msg);
    };
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!this.friends.includes(f) || this.locatingId !== f.id) return;
        const { latitude: lat, longitude: lon } = pos.coords;
        if (!inSearchArea(lat, lon)) return fail(`You seem to be outside ${CITY.name}. Search an address or drop a pin instead.`);
        this.locatingId = null;
        this.setLocation(f.id, lat, lon, 'Your current location');
        announce('Found your current location.');
        this.hooks.onPlaced(f.id, 'gps');
      },
      (err) => fail(err.code === err.PERMISSION_DENIED
        ? 'Location access is off. Search an address or drop a pin instead.'
        : 'Couldn’t get your location. Search an address or drop a pin instead.'),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }

  /** Hands keyboard focus back after pin-drop mode, which hides this button on phones. */
  focusPin(id: number): void { this.focusIn(id, '.pin'); }

  private focusIn(id: number, sel: string): void {
    this.rows.get(id)?.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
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
    const placed = f.lat !== undefined, picking = this.pickingId === f.id, locating = this.locatingId === f.id;
    // Someone on the map needs one line, not a search box: that opens when it's useful.
    const open = !placed || picking || !!f.error || this.editing.has(f.id);
    row.style.setProperty('--c', f.color);
    row.classList.toggle('placed', placed);
    row.classList.toggle('open', open);
    row.classList.toggle('err', !!f.error);
    const name = $<HTMLInputElement>('input.name', row);
    if (document.activeElement !== name) name.value = f.name;
    const pin = $<HTMLButtonElement>('.pin', row);
    pin.setAttribute('aria-pressed', String(picking));
    const change = $<HTMLButtonElement>('.change', row);
    change.hidden = !placed;
    change.setAttribute('aria-expanded', String(open));
    change.setAttribute('aria-label', `Change ${f.name}’s location`);
    const remove = $<HTMLButtonElement>('.remove', row);
    remove.hidden = this.friends.length <= MIN_FRIENDS && !placed;
    remove.setAttribute('aria-label', this.friends.length > MIN_FRIENDS ? `Remove ${f.name}` : `Clear ${f.name}’s location`);

    $('.where', row).textContent = picking ? 'Tap the map to place'
      : locating ? 'Finding your location…'
      : placed ? f.label ?? 'Pinned on map' : 'Not on the map yet';

    const st = $<HTMLParagraphElement>('.friend-status', row);
    st.className = 'friend-status' + (f.error ? ' bad' : '');
    if (canGeolocate && this.friends[0] === f && !placed && !f.error && !picking && !locating) {
      // Leaving the name box patches the row between a tap's press and release: a new button here
      // would lose that tap, so keep the one that's there.
      if (!st.querySelector('.locate')) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'locate';
        b.innerHTML = `${ICON_LOCATE}<span>Use my current location</span>`;
        b.onclick = () => this.locate(f);
        st.replaceChildren(b);
      }
    } else {
      st.textContent = f.error ?? '';
    }
    st.hidden = !st.hasChildNodes();
  }

  private createRow(f: Friend): HTMLLIElement {
    const row = document.createElement('li');
    row.className = 'friend';
    row.innerHTML = `
      <div class="friend-top">
        <span class="dot"></span>
        <div class="who">
          <input class="name" type="text" maxlength="24" aria-label="Friend name" autocomplete="off" spellcheck="false" enterkeyhint="done" />
          <p class="where"></p>
        </div>
        <button class="icon-btn change" type="button" title="Change location">${ICON_EDIT}</button>
        <button class="icon-btn remove" type="button" title="Remove">${ICON_X}</button>
      </div>
      <div class="friend-more"><div>
        <form class="friend-search">
          <input class="q" type="text" enterkeyhint="search" placeholder="Area or landmark" aria-label="Search address" autocomplete="off" spellcheck="false" />
          <button class="icon-btn go-search" type="submit" aria-label="Search" title="Search">${ICON_SEARCH}</button>
          <button class="icon-btn pin" type="button" aria-label="Drop a pin on the map" title="Drop a pin on the map">${ICON_PIN}</button>
        </form>
        <ul class="results" hidden></ul>
        <p class="friend-status"></p>
      </div></div>`;

    const name = $<HTMLInputElement>('input.name', row);
    name.oninput = () => { f.name = name.value.trim() || 'Friend'; this.hooks.onChange(); };
    name.onblur = () => { name.value = f.name; this.patchRow(row, f); };
    name.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) name.blur(); };

    $<HTMLButtonElement>('.change', row).onclick = () => {
      const opening = !row.classList.contains('open');
      if (opening) this.editing.add(f.id); else this.editing.delete(f.id);
      results.hidden = true;
      if (this.pickingId === f.id) this.hooks.onPick(null);
      this.patchRow(row, f);
      if (opening) q.focus({ preventScroll: true });
    };

    $<HTMLButtonElement>('.remove', row).onclick = () => {
      if (this.friends.length > MIN_FRIENDS) this.remove(f.id);
      else { f.lat = f.lon = f.label = f.error = undefined; this.editing.delete(f.id); }
      this.render();
      this.hooks.onChange();
      // The button that had focus is gone: carry on from the nearest thing that isn't.
      if (row.isConnected) this.focusIn(f.id, '.pin'); else this.addBtn.focus({ preventScroll: true });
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
      announce(text);
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const query = q.value.trim();
      if (form.classList.contains('busy')) return;
      if (query.length < 3) { results.hidden = true; return say('Type at least 3 letters to search.', true); }
      // The magnifier turns into a spinner in place, so nothing below it moves while waiting.
      form.classList.add('busy');
      announce('Searching…');
      let places: Place[];
      try {
        places = await findPlaces(query);
      } catch (err) {
        results.hidden = true;
        const msg = err instanceof GeocodeError ? err.message : 'Search failed.';
        count('error/address-search', 'Address search failed');
        f.error = msg;
        this.patchRow(row, f);
        f.error = undefined;
        announce(msg);
        return;
      } finally {
        form.classList.remove('busy');
      }
      if (places.length === 0) {
        results.hidden = true;
        count('error/address-not-found', 'Address not found');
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
          this.focusIn(f.id, '.change'); // the suggestions just closed under the pointer or caret
        };
        li.append(b);
        return li;
      }));
      results.hidden = false;
      this.patchRow(row, f);
      announce(`${places.length} ${places.length === 1 ? 'place' : 'places'} found for ${query}.`);
      // Results can take a second or two. Only step into them if this search is still what
      // the person is on: they may be typing in another row by now, or rewording this one.
      const waiting = form.contains(document.activeElement) && q.value.trim() === query;
      if (waiting) results.querySelector('button')?.focus();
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
