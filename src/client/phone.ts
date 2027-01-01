/** What a phone or tablet needs to be played on: its own full screen, and a screen that stays on. */

/** Played by touch, as far as one can tell before anyone touches anything. */
export const isTouchDevice = (): boolean => window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false;

/** Opened from the home screen, where there are no browser bars to get rid of. */
const isInstalled = (): boolean =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;

/**
 * An iPhone's browser: it has no full screen for pages, and the way to it is the home screen.
 * Only Apple's touch devices have `navigator.standalone`.
 */
export const needsHomeScreen = (): boolean => 'standalone' in navigator && !document.fullscreenEnabled && !isInstalled();

/**
 * Keeps the screen from going dark, from here on: waiting for a friend you don't touch it, and a
 * phone that sleeps drops the connection. Browsers only allow it on https (and localhost).
 */
export function keepAwake(): void {
  const ask = () => {
    if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {});
  };
  // The lock is lost whenever the page is out of sight.
  document.addEventListener('visibilitychange', ask);
  ask();
}
