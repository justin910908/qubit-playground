/** Shared Preact hooks for widgets. */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { describeTarget, isPresenting, stepKeyAction } from '../keys';
import { type Debounced, type Tween, type TweenClock, createDebounced, createTween } from '../timing';
import { type UrlState, decodeState, encodeState, isStateHash } from '../urlstate';

export type { Tween } from '../timing';

/** Fired on `window` after the widget wrote its state into the URL (the language switch listens). */
export const URL_WRITTEN_EVENT = 'qp-url';
/** Dispatch on `window` to make a pending (debounced) URL write happen now. */
export const URL_FLUSH_EVENT = 'qp-flush-url';
const URL_WRITE_DELAY_MS = 120;

/**
 * Widget state that lives in the URL hash, so a lecturer can prepare links to presets.
 * `defaults` must be a module-level constant. Values equal to the default are left out of the URL.
 *
 * The returned state can contain ANY value of the right type (the URL is user input): clamp and
 * validate before use.
 */
export function useUrlState<T extends UrlState>(defaults: T): [T, (patch: Partial<T>) => void] {
  const [state, setState] = useState<T>(defaults);
  const defaultsRef = useRef(defaults);
  defaultsRef.current = defaults;
  /** What the widget shows right now, for the hashchange handler below. */
  const stateRef = useRef(state);
  stateRef.current = state;
  const writer = useRef<Debounced<T> | null>(null);
  if (!writer.current) {
    writer.current = createDebounced<T>((next) => {
      const hash = encodeState(next, defaultsRef.current);
      history.replaceState(null, '', hash ? `#${hash}` : location.pathname + location.search);
      window.dispatchEvent(new Event(URL_WRITTEN_EVENT));
    }, URL_WRITE_DELAY_MS);
  }

  useEffect(() => {
    const w = writer.current!;
    // The URL was changed from outside (preset link, Reset, Back): it wins over a write still waiting.
    // A hash that is only an in-page anchor (#main) carries no state: the widget keeps what it has
    // and puts it back into the address bar, so "copy link" and the language switch still carry it.
    const read = (): void => {
      if (!isStateHash(location.hash)) {
        w.schedule(stateRef.current);
        return;
      }
      w.cancel();
      setState(decodeState(location.hash, defaults));
    };
    const flush = (): void => w.flush();
    read();
    window.addEventListener('hashchange', read);
    window.addEventListener('pagehide', flush);
    window.addEventListener(URL_FLUSH_EVENT, flush);
    return () => {
      window.removeEventListener('hashchange', read);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener(URL_FLUSH_EVENT, flush);
      w.cancel();
    };
  }, [defaults]);

  const set = useCallback((patch: Partial<T>) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      stateRef.current = next;
      writer.current?.schedule(next);
      return next;
    });
  }, []);
  return [state, set];
}

/** How many mounted widgets currently listen to the stepper keys (drives the hint in the stage bar). */
let stepKeyUsers = 0;
function markStage(): void {
  document.querySelectorAll('.stage').forEach((el) => el.toggleAttribute('data-step-keys', stepKeyUsers > 0));
}

/**
 * Keyboard control for step-through widgets.
 *
 *   →  next      ←  previous      R  back to the start    anywhere on the page
 *   Space / Page Down  next,  Page Up  previous,  Home  start,  End  last (if `last` is given)
 *                                                    ONLY while the stage is fullscreen
 *
 * Nothing is taken while the user types in a text / number field, a <select> or a <textarea>, or
 * holds Ctrl / Alt / Meta (or Shift, except for R). Space is left to buttons, checkboxes and
 * <summary>; a focused range slider keeps its arrow keys. The exact rules are in ../keys.ts.
 * The key hint in the stage bar is visible only while a widget using this hook is mounted.
 */
export function useStepKeys(h: { next: () => void; prev: () => void; reset: () => void; last?: () => void }): void {
  const ref = useRef(h);
  ref.current = h;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const action = stepKeyAction(e, describeTarget(e.target), isPresenting(document));
      if (!action) return;
      const run = ref.current[action];
      if (!run) return; // End without a `last` handler: the key keeps its normal meaning
      run();
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    stepKeyUsers += 1;
    markStage();
    return () => {
      window.removeEventListener('keydown', onKey);
      stepKeyUsers -= 1;
      markStage();
    };
  }, []);
}

/**
 * Increments when the colour theme, the fullscreen state or the device pixel ratio (browser zoom,
 * another monitor) changes, so canvases can redraw sharply.
 */
export function useRedrawTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = (): void => setTick((t) => t + 1);
    window.addEventListener('qp-theme', bump);
    document.addEventListener('fullscreenchange', bump);
    // A `resolution` media query matches one pixel ratio only, so it has to be re-armed after each change.
    let mq: MediaQueryList | null = null;
    const onRatio = (): void => {
      bump();
      arm();
    };
    const arm = (): void => {
      mq?.removeEventListener('change', onRatio);
      mq = typeof matchMedia === 'function' ? matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`) : null;
      mq?.addEventListener('change', onRatio);
    };
    arm();
    return () => {
      window.removeEventListener('qp-theme', bump);
      document.removeEventListener('fullscreenchange', bump);
      mq?.removeEventListener('change', onRatio);
    };
  }, []);
  return tick;
}

const browserClock: TweenClock = {
  now: () => performance.now(),
  request: (cb) => requestAnimationFrame(cb),
  cancel: (id) => cancelAnimationFrame(id),
  reducedMotion: () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
};

/**
 * Run a time-based animation; `frame` receives progress 0→1.
 *
 *   const tween = useTween();
 *   tween(650, (t) => draw(t), () => finished());   // start (cancels a running one)
 *   tween.cancel();                                  // stop now, `done` is not called
 *   tween.finish();                                  // jump to the end: frame(1), then done()
 *
 * `done` runs only when the animation reaches its end. A cancelled or replaced animation never
 * calls it, so do not commit state there: commit first (`set(next)`), then animate only the
 * drawing, and call `tween.cancel()` when the state is changed some other way.
 * The returned function keeps its identity between renders; the animation stops on unmount.
 */
export function useTween(): Tween {
  const ref = useRef<Tween | null>(null);
  if (!ref.current) ref.current = createTween(browserClock);
  useEffect(() => () => ref.current?.cancel(), []);
  return ref.current;
}
