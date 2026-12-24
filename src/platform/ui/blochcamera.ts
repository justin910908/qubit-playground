/**
 * Orthographic camera of the Bloch-sphere drawing, as pure functions (tested in tests/platform.test.ts).
 * Screen coordinates are in units of the sphere radius: x to the right, y up, depth towards the viewer.
 */
export type Vec3 = readonly [number, number, number];

export interface Camera {
  readonly right: Vec3;
  readonly up: Vec3;
  /** From the origin towards the viewer. right × up = dir (right-handed). */
  readonly dir: Vec3;
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Camera at azimuth `az` (about +z, from +x) and elevation `el`, both in radians. */
export function camera(az: number, el: number): Camera {
  const ca = Math.cos(az);
  const sa = Math.sin(az);
  const ce = Math.cos(el);
  const se = Math.sin(el);
  return { right: [-sa, ca, 0], up: [-se * ca, -se * sa, ce], dir: [ce * ca, ce * sa, se] };
}

/** Bloch vector → [screen x, screen y, depth]. depth > 0: on the half facing the viewer. */
export function project(cam: Camera, v: Vec3): [number, number, number] {
  return [dot(v, cam.right), dot(v, cam.up), dot(v, cam.dir)];
}

/**
 * Screen point → the unit vector under it on the hemisphere FACING the viewer
 * (points outside the disc are pulled back to the rim). Inverse of `project` for depth ≥ 0.
 */
export function unproject(cam: Camera, sx: number, sy: number): Vec3 {
  let r = Math.hypot(sx, sy);
  if (r > 1) {
    sx /= r;
    sy /= r;
    r = 1;
  }
  const depth = Math.sqrt(Math.max(0, 1 - r * r));
  return [
    sx * cam.right[0] + sy * cam.up[0] + depth * cam.dir[0],
    sx * cam.right[1] + sy * cam.up[1] + depth * cam.dir[1],
    sx * cam.right[2] + sy * cam.up[2] + depth * cam.dir[2],
  ];
}

/** How close (in sphere radii, on screen) a press must be to the arrow tip to grab it. */
export const GRAB_RADIUS = 0.28;
/** A tip deeper than this is on the far side: it is drawn dimmed and cannot be grabbed. */
export const BACK_DEPTH = -0.02;

/**
 * What a press at screen point (sx, sy) starts: dragging the state, or rotating the view.
 * The state is grabbed only when the press is on the arrow tip AND the tip faces the viewer.
 * A dragged state always lands on the facing hemisphere (see `unproject`), so grabbing a tip on
 * the far side would make it jump to its mirror image; there the press rotates the view instead.
 */
export function grabMode(cam: Camera, tip: Vec3 | undefined, sx: number, sy: number, draggable: boolean): 'state' | 'view' {
  if (!draggable || !tip) return 'view';
  const [tx, ty, depth] = project(cam, tip);
  if (depth < BACK_DEPTH) return 'view';
  return Math.hypot(sx - tx, sy - ty) < GRAB_RADIUS ? 'state' : 'view';
}
