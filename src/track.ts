// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Anonymous counts, kept by GoatCounter (its script tag is in index.html): how many people come,
// whether they get an answer, and what breaks.
//
// The page's address holds everyone's name and home (see share.ts), so never pass anything here
// that came from a person: no names, positions, searches, links or error messages. GoatCounter
// itself reads the address only up to the '#'.

type CountName =
  | 'new-person'      // first visit in this browser
  | 'found'           // a group of their own got a meeting point
  | 'demo'            // the demo was played to its result
  | 'share'           // a result was sent or its link copied
  | 'open-in-maps'    // the place, or someone's drive to it, was opened in Google Maps
  | `place/${string}` // which place was suggested, from our own lists only
  | `error/${string}`;

interface Hit { path: CountName; title: string; event: true; no_session: true }
declare global {
  interface Window { goatcounter?: { count?(hit: Hit): void } }
}

// The script loads on its own time, or never: many ad blockers stop it, and the app must not care.
const script = document.querySelector('script[data-goatcounter]');
const ready = new Promise<void>((resolve) => {
  if (window.goatcounter?.count) resolve();
  else script?.addEventListener('load', () => resolve(), { once: true });
});

export function count(path: CountName, title: string): void {
  // no_session: count every one. By default GoatCounter counts an event once per 8 hours for the
  // same connection and browser, which would also merge friends sharing one Wi-Fi.
  void ready.then(() => window.goatcounter?.count?.({ path, title, event: true, no_session: true }));
}

/** Counts this browser the first time it opens the app. Stores only that it has been, not who. */
export function countNewPerson(): void {
  const KEY = 'meet-in-middle:been-here'; // named, as every github.io project of ours shares one storage
  try {
    if (localStorage.getItem(KEY)) return;
    localStorage.setItem(KEY, '1');
  } catch {
    return; // storage is blocked: they would look new on every visit
  }
  count('new-person', 'New person');
}

// Anything we didn't see coming. Once per visit, since a fault in the animation repeats every frame.
let crashed = false;
function countCrash(reason: unknown): void {
  // Browsers also report harmless notices here, without an actual Error.
  if (crashed || !(reason instanceof Error)) return;
  crashed = true;
  count('error/crash', 'Unexpected error');
}
window.addEventListener('error', (e) => countCrash(e.error));
window.addEventListener('unhandledrejection', (e) => countCrash(e.reason));
