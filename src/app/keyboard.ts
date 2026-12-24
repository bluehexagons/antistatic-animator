/** Keyboard handling shared by the window-level editing shortcuts. */

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'radio', 'range']);

/** Whether typing in `target` edits text, so that undo belongs to the browser. */
export const isTextEntry = (target: EventTarget | null): boolean =>
  target instanceof HTMLTextAreaElement ||
  (target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type)) ||
  (target instanceof HTMLElement && target.isContentEditable);

/** Whether `target` responds to arrows or letters itself. */
const takesKeys = (target: EventTarget | null): boolean =>
  isTextEntry(target) ||
  target instanceof HTMLSelectElement ||
  (target instanceof HTMLInputElement && (target.type === 'range' || target.type === 'radio'));

const NUDGES: Record<string, readonly [number, number]> = {
  arrowup: [0, 1],
  w: [0, 1],
  arrowdown: [0, -1],
  s: [0, -1],
  arrowleft: [-1, 0],
  a: [-1, 0],
  arrowright: [1, 0],
  d: [1, 0],
};

/** Whether a plain (unmodified) shortcut may act on this key press. */
export const isPlainShortcut = (event: KeyboardEvent): boolean =>
  !event.ctrlKey && !event.metaKey && !takesKeys(event.target);

/** How far WASD or an arrow key moves the selection, or null for any other press. */
export const nudgeFor = (event: KeyboardEvent): { dx: number; dy: number } | null => {
  const direction = NUDGES[event.key.toLowerCase()];
  if (!direction || !isPlainShortcut(event)) return null;
  const step = event.shiftKey ? 5 : event.altKey ? FINE_STEP : 1;
  return { dx: direction[0] * step, dy: direction[1] * step };
};

/** Step for Alt nudges and drags. Without Alt they move in whole units. */
export const FINE_STEP = 0.1;

/** Round to a drag step, without the binary noise that would reach the saved file. */
export const snapTo = (value: number, step: number): number =>
  tidy(Math.round(value / step) * step);

/** Drop binary noise such as 0.30000000000000004. */
export const tidy = (value: number): number => Number(value.toFixed(4));
