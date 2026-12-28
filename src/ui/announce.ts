// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Speaks short status updates to screen readers, for things sighted users can simply see change.

const el = document.getElementById('announce') as HTMLElement;
let timer = 0;

/**
 * The line is always on the page: screen readers tend to miss a live region that is
 * un-hidden and filled at the same moment. Emptying it first lets a repeat be heard.
 */
export function announce(text: string): void {
  clearTimeout(timer);
  el.textContent = '';
  timer = window.setTimeout(() => (el.textContent = text), 60);
}
