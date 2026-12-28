// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// The two breakpoints that change the layout, not just its size. Mirrored in styles.css.

export const isDesktop = () => window.matchMedia('(min-width: 900px)').matches;
/** A phone on its side: too short for a bottom sheet. */
export const isShort = () => window.matchMedia('(min-width: 560px) and (max-height: 500px)').matches;
/** Panel and result float beside the map, rather than being sheets along the bottom. */
export const hasSideCards = () => isDesktop() || isShort();
export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
