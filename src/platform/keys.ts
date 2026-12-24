/**
 * Keyboard rules for the widget stage, as pure functions (tested in tests/platform.test.ts).
 *
 *  - → / ← / R work anywhere on the page, except while typing or when a modifier key is held
 *    (Ctrl, Alt, Meta; Shift too for the arrows, where it extends a text selection. Shift+R is
 *    simply a capital R and still resets).
 *  - Space, Page Down, Page Up, Home and End are taken ONLY while the stage is fullscreen
 *    (presenter-clicker case); otherwise they keep scrolling the article.
 *  - Space is never taken from a control it activates (button, checkbox, radio, <summary>,
 *    [role=button]…). A link is not one of them: a browser opens it with Enter only.
 *  - A focused range slider (or radio group) keeps its own arrow / page / Home / End keys.
 */

/** What the pure rules need to know about the element that has focus. */
export interface KeyTarget {
  /** Upper-case tag name, '' when there is no element. */
  readonly tag: string;
  /** Lower-case `type` of an <input>, '' otherwise. */
  readonly type: string;
  /** contenteditable region. */
  readonly editable: boolean;
  /** Space activates it: button, <summary>, checkbox, radio, [role=button]… (not a link: Enter only). */
  readonly activatable: boolean;
}

/** The part of a KeyboardEvent the rules read (a real KeyboardEvent satisfies it). */
export interface KeyInfo {
  readonly key: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly repeat?: boolean;
  readonly isComposing?: boolean;
  readonly defaultPrevented?: boolean;
}

export type StepAction = 'next' | 'prev' | 'reset' | 'last';
export type StageAction = 'fullscreen' | 'exit';

const NO_TARGET: KeyTarget = { tag: '', type: '', editable: false, activatable: false };
/** <input> types that take no typed text. */
const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image']);
/** <input> types that Space activates. */
const SPACE_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image']);
const ACTIVATABLE =
  'button, summary, [role="button"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="option"], [role="menuitem"]';

/** Read the facts the rules need from an event target (works on anything element-like). */
export function describeTarget(target: unknown): KeyTarget {
  if (typeof target !== 'object' || target === null) return NO_TARGET;
  const el = target as { tagName?: unknown; type?: unknown; isContentEditable?: unknown; closest?: unknown };
  if (typeof el.tagName !== 'string') return NO_TARGET;
  const tag = el.tagName.toUpperCase();
  const type = tag === 'INPUT' && typeof el.type === 'string' ? el.type.toLowerCase() : '';
  const inside = typeof el.closest === 'function' ? (el.closest as (sel: string) => unknown).call(target, ACTIVATABLE) : null;
  return {
    tag,
    type,
    editable: el.isContentEditable === true,
    activatable: (inside !== null && inside !== undefined) || (tag === 'INPUT' && SPACE_INPUTS.has(type)),
  };
}

/** True while the user is typing: text-like <input>, <textarea>, <select>, contenteditable. */
export function isTextEntry(t: KeyTarget): boolean {
  if (t.editable || t.tag === 'TEXTAREA' || t.tag === 'SELECT') return true;
  return t.tag === 'INPUT' && !NON_TEXT_INPUTS.has(t.type);
}

/** Controls that use the arrow / page / Home / End keys themselves. */
function ownsNavigationKeys(t: KeyTarget): boolean {
  return t.tag === 'INPUT' && (t.type === 'range' || t.type === 'radio');
}

function blocked(e: KeyInfo, t: KeyTarget): boolean {
  return e.defaultPrevented === true || e.isComposing === true || e.ctrlKey === true || e.metaKey === true || e.altKey === true || isTextEntry(t);
}

/**
 * Which stepper action (if any) a key press means.
 * `presenting` is true while the widget stage is fullscreen (real or the CSS fallback).
 */
export function stepKeyAction(e: KeyInfo, t: KeyTarget, presenting: boolean): StepAction | null {
  if (blocked(e, t)) return null;
  if (e.key === 'r' || e.key === 'R') return 'reset';
  // Shift + arrow / Page / Home / End extends a selection, Shift + Space scrolls back: not ours.
  if (e.shiftKey === true) return null;
  const nav = ownsNavigationKeys(t);
  if (e.key === 'ArrowRight') return nav ? null : 'next';
  if (e.key === 'ArrowLeft') return nav ? null : 'prev';
  if (!presenting) return null;
  switch (e.key) {
    case ' ':
      return t.activatable ? null : 'next';
    case 'PageDown':
      return nav ? null : 'next';
    case 'PageUp':
      return nav ? null : 'prev';
    case 'Home':
      return nav ? null : 'reset';
    case 'End':
      return nav ? null : 'last';
    default:
      return null;
  }
}

/** F toggles fullscreen; Escape leaves the CSS-fallback fullscreen. Sliders and checkboxes do not block either. */
export function stageKeyAction(e: KeyInfo, t: KeyTarget): StageAction | null {
  if (blocked(e, t)) return null;
  if ((e.key === 'f' || e.key === 'F') && e.repeat !== true) return 'fullscreen';
  if (e.key === 'Escape') return 'exit';
  return null;
}

/** True while a widget stage is shown fullscreen (Fullscreen API or the `.fake-fullscreen` fallback). */
export function isPresenting(doc: Document): boolean {
  const full = doc.fullscreenElement;
  if (full && full.classList.contains('stage')) return true;
  return doc.querySelector('.stage.fake-fullscreen') !== null;
}
