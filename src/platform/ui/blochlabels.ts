/**
 * Where the Bloch-sphere canvas writes its labels, and the colours it uses, as pure functions
 * (tested in tests/platform.test.ts). Positions are canvas pixels: x to the right, y downwards.
 */
import { type Camera, type Vec3, project } from './blochcamera';

/** Radius of the drawn sphere and of the dot on an arrow tip, as fractions of the canvas width. */
export const SPHERE_RADIUS = 0.36;
export const DOT_RADIUS = 0.02;
export const GHOST_DOT_RADIUS = 0.012;

/** The six axis states and their kets. */
export const KETS: ReadonlyArray<readonly [Vec3, string]> = [
  [[0, 0, 1], '|0⟩'],
  [[0, 0, -1], '|1⟩'],
  [[1, 0, 0], '|+⟩'],
  [[-1, 0, 0], '|−⟩'],
  [[0, 1, 0], '|+i⟩'],
  [[0, -1, 0], '|−i⟩'],
];

/** A label centred at (x, y); w and h are the size of its text box. */
export interface LabelBox {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface LabelLayout {
  /** In the order of KETS. */
  readonly kets: readonly LabelBox[];
  /** Name of the rotation axis, null when there is none. */
  readonly axis: LabelBox | null;
  /** One entry per arrow, null for an arrow without a label. */
  readonly arrows: ReadonlyArray<LabelBox | null>;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Shared area of two boxes, the first one enlarged by `gap` on every side. */
export function overlapArea(a: Omit<LabelBox, 'text'>, b: Omit<LabelBox, 'text'>, gap = 0): number {
  const dx = a.w / 2 + b.w / 2 + gap - Math.abs(a.x - b.x);
  const dy = a.h / 2 + b.h / 2 + gap - Math.abs(a.y - b.y);
  return dx > 0 && dy > 0 ? dx * dy : 0;
}

/** Length of the part of the segment p–q that lies inside the box. */
function lengthInside(p: Point, q: Point, b: LabelBox): number {
  let from = 0;
  let to = 1;
  for (const [start, delta, lo, hi] of [
    [p.x, q.x - p.x, b.x - b.w / 2, b.x + b.w / 2],
    [p.y, q.y - p.y, b.y - b.h / 2, b.y + b.h / 2],
  ] as const) {
    if (Math.abs(delta) < 1e-9) {
      if (start < lo || start > hi) return 0;
      continue;
    }
    const s = (lo - start) / delta;
    const t = (hi - start) / delta;
    from = Math.max(from, Math.min(s, t));
    to = Math.min(to, Math.max(s, t));
  }
  return to > from ? (to - from) * Math.hypot(q.x - p.x, q.y - p.y) : 0;
}

/** The circle on which a rotation about the unit vector n carries v (closed, 72 steps). */
export function circleAbout(n: Vec3, v: Vec3): Vec3[] {
  const along = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
  const cross: Vec3 = [n[1] * v[2] - n[2] * v[1], n[2] * v[0] - n[0] * v[2], n[0] * v[1] - n[1] * v[0]];
  return Array.from({ length: 73 }, (_, k) => {
    const a = (k / 72) * 2 * Math.PI;
    const at = (i: 0 | 1 | 2): number => n[i] * along + (v[i] - n[i] * along) * Math.cos(a) + cross[i] * Math.sin(a);
    return [at(0), at(1), at(2)];
  });
}

/**
 * Lay out every label of the drawing.
 *  - A ket stands outside its axis end, far enough that a dot sitting on the end does not touch it.
 *    (A fixed multiple of the axis length is not enough: the x axis points almost at the viewer.)
 *  - The name of a coordinate axis stands beyond its ket or, if the two collide there, below, above or
 *    beside it, off `path`, the whole circle the state runs on (on the arc, an "x" looks like a cross).
 *    The name of an axis between the kets (H) stands only along that axis, where it touches `path`
 *    least; for some states the arc still passes behind it. Neither depends on the arrows: a name must
 *    not jump while one turns.
 *  - The label of an arrow takes the first corner around its tip that is free of the kets, the axis
 *    name, all dots and the arrow itself.
 * `textWidth` measures a text in the canvas font.
 */
export function placeLabels(o: {
  cam: Camera;
  /** Canvas width = height, and the font size, in px. */
  px: number;
  fontPx: number;
  textWidth: (text: string) => number;
  axis?: { n: Vec3; label?: string } | undefined;
  path?: readonly Vec3[] | undefined;
  arrows: ReadonlyArray<{ v: Vec3; label?: string; ghost?: boolean }>;
}): LabelLayout {
  const { px, fontPx } = o;
  const R = px * SPHERE_RADIUS;
  const h = fontPx * 1.15;
  const gap = Math.max(1, px * 0.004);
  const at = (v: Vec3): Point => {
    const [sx, sy] = project(o.cam, v);
    return { x: px / 2 + R * sx, y: px / 2 - R * sy };
  };
  const box = (text: string, x: number, y: number): LabelBox => ({ text, x, y, w: o.textWidth(text), h });
  /** Moved inside the canvas if it would stick out. */
  const inside = (b: LabelBox): LabelBox => ({
    ...b,
    x: Math.max(b.w / 2, Math.min(px - b.w / 2, b.x)),
    y: Math.max(b.h / 2, Math.min(px - b.h / 2, b.y)),
  });
  const outside = (b: LabelBox): number => {
    const c = inside(b);
    return Math.abs(c.x - b.x) + Math.abs(c.y - b.y);
  };
  /** Direction of an axis on the screen (upwards when it points straight at the viewer). */
  const direction = (end: Point): Point => {
    const dx = end.x - px / 2;
    const dy = end.y - px / 2;
    const len = Math.hypot(dx, dy);
    return len > 1e-6 * px ? { x: dx / len, y: dy / len } : { x: 0, y: -1 };
  };
  /** Label just outside the end of an axis, clear of a dot on that end. */
  const beyond = (text: string, v: Vec3): LabelBox => {
    const end = at(v);
    const d = direction(end);
    const clear = px * DOT_RADIUS + gap;
    const away = Math.min((o.textWidth(text) / 2 + clear) / Math.max(1e-9, Math.abs(d.x)), (h / 2 + clear) / Math.max(1e-9, Math.abs(d.y)));
    const dist = Math.max(0.2 * R, away);
    return inside(box(text, end.x + dist * d.x, end.y + dist * d.y));
  };

  const kets = KETS.map(([v, text]) => beyond(text, v));

  let axis: LabelBox | null = null;
  if (o.axis?.label) {
    const text = o.axis.label;
    const n = o.axis.n;
    const first = beyond(text, o.axis.n);
    const end = at(o.axis.n);
    const d = direction(end);
    const w = o.textWidth(text);
    // The ket it would collide with (none for an axis between the kets, e.g. x + z).
    const ket = kets.reduce((a, k) => (overlapArea(first, k, gap) > overlapArea(first, a, gap) ? k : a));
    const line = h + gap;
    const side = ket.w / 2 + w / 2 + fontPx * 0.8;
    const candidates = [
      first,
      ...[0.46, 0.41, 0.36].map((f) => box(text, end.x + f * R * d.x, end.y + f * R * d.y)),
      box(text, ket.x, ket.y + line),
      box(text, ket.x, ket.y - line),
      box(text, ket.x + side, ket.y),
      box(text, ket.x - side, ket.y),
    ];
    /** Next to a ket on the same line, "|+i⟩ y" would read as one label. */
    const joined = (b: LabelBox): boolean => kets.some((k) => Math.abs(b.y - k.y) < fontPx * 0.6 && Math.abs(b.x - k.x) < k.w / 2 + b.w / 2 + fontPx * 0.75);
    /** Places where a dot of an axis state would be. */
    const ends = KETS.map(([v]) => ({ ...at(v), w: 2 * DOT_RADIUS * px, h: 2 * DOT_RADIUS * px }));
    const path = (o.path ?? []).map(at);
    const onPath = (b: LabelBox): number => {
      const wide = { ...b, w: b.w + 2 * gap, h: b.h + 2 * gap };
      return path.slice(1).reduce((s, q, i) => s + lengthInside(path[i]!, q, wide), 0);
    };
    const cost = (b: LabelBox): number =>
      [...kets, ...ends].reduce((s, k) => s + overlapArea(b, k, gap), 0) + (joined(b) ? h * h : 0) + 100 * outside(b) + fontPx * onPath(b);
    // An axis between the kets (H: x + z) is named at its own end only: beside a ket the name would
    // seem to belong to that ket's axis.
    const between = kets.every((k) => overlapArea(first, k, gap) === 0) && KETS.every(([v]) => Math.abs(v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) < 0.999);
    axis = inside(best(between ? candidates.slice(0, 4) : candidates, cost));
  }

  const tips = o.arrows.map((a) => {
    const p = at(a.v);
    const r = px * (a.ghost ? GHOST_DOT_RADIUS : DOT_RADIUS);
    return { ...p, w: 2 * r, h: 2 * r };
  });
  const placed: LabelBox[] = [...kets, ...(axis ? [axis] : [])];
  const centre: Point = { x: px / 2, y: px / 2 };
  const arrows = o.arrows.map((a, i) => {
    if (!a.label) return null;
    const tip = tips[i]!;
    const dx = px * 0.03 + o.textWidth(a.label) / 2;
    const dy = px * 0.03;
    const low = Math.max(dy, px * DOT_RADIUS * 0.5 + h / 2);
    const candidates = [
      box(a.label, tip.x + dx, tip.y - dy),
      box(a.label, tip.x + dx, tip.y + dy),
      box(a.label, tip.x - dx, tip.y - dy),
      box(a.label, tip.x - dx, tip.y + dy),
      // further away, for a tip that sits between two labels
      box(a.label, tip.x + dx, tip.y - 2 * low),
      box(a.label, tip.x + dx, tip.y + 2 * low),
      box(a.label, tip.x - dx, tip.y - 2 * low),
      box(a.label, tip.x - dx, tip.y + 2 * low),
    ];
    const cost = (b: LabelBox): number =>
      1000 * [...placed, ...tips].reduce((s, k) => s + overlapArea(b, k, gap), 0) + 1000 * outside(b) + tips.reduce((s, t) => s + lengthInside(centre, t, b), 0);
    const chosen = inside(best(candidates, cost));
    placed.push(chosen);
    return chosen;
  });
  return { kets, axis, arrows };
}

/** The first item with the lowest cost. */
function best<T>(items: readonly T[], cost: (item: T) => number): T {
  let winner = items[0] as T;
  let lowest = Number.POSITIVE_INFINITY;
  for (const item of items) {
    const c = cost(item);
    if (c < lowest - 1e-6) {
      winner = item;
      lowest = c;
    }
  }
  return winner;
}

/**
 * A colour the canvas can use. A canvas does not know CSS variables: setting `var(--c2)` is ignored
 * without an error and the previous colour stays. So a variable is looked up first; `fallback` is
 * used when there is no colour or the variable does not exist.
 */
export function canvasColor(color: string | undefined, css: { getPropertyValue(name: string): string }, fallback: string): string {
  if (color === undefined) return fallback;
  const name = /^\s*var\(\s*(--[\w-]+)\s*\)\s*$/.exec(color)?.[1];
  if (name === undefined) return color;
  return css.getPropertyValue(name).trim() || fallback;
}
