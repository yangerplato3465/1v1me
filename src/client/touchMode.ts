/**
 * Whether the match is being played by touch right now. It starts that way on phones and tablets;
 * anywhere else a first touch turns it on, and moving a real mouse turns it off again.
 */
export function watchTouch(onChange: (touch: boolean) => void): void {
  let touch = window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false;
  onChange(touch);
  const set = (on: boolean) => {
    if (on === touch) return;
    touch = on;
    onChange(on);
  };
  // First in line, so the touch that turns it on is already handled as one.
  window.addEventListener('pointerdown', (e) => set(e.pointerType !== 'mouse'), true);
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) set(false);
  }, true);
}
