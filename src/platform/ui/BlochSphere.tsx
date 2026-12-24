/**
 * Bloch sphere drawn on a 2D canvas with an orthographic camera (no 3D library).
 * A Bloch sphere shows ONE qubit. For entangled registers pass the reduced-state vector (length < 1).
 */
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BACK_DEPTH, type Vec3, camera, dot, grabMode, unproject } from './blochcamera';
import { DOT_RADIUS, GHOST_DOT_RADIUS, KETS, type LabelBox, SPHERE_RADIUS, canvasColor, circleAbout, placeLabels } from './blochlabels';
import { useRedrawTick } from './hooks';

export type { Vec3 } from './blochcamera';

export interface BlochProps {
  /** `color` may be a CSS variable, e.g. 'var(--c2)'. The label takes a free place next to the arrow tip. */
  vectors: ReadonlyArray<{ v: Vec3; color?: string; label?: string; ghost?: boolean }>;
  /** Rotation axis to display (dashed line through the centre). */
  axis?: { n: Vec3; label?: string } | undefined;
  /** Path traced by the state during an animation. */
  trail?: readonly Vec3[] | undefined;
  /** Measurement axis (drawn as a double-headed line). */
  measureAxis?: Vec3 | undefined;
  /**
   * Called while the user drags the tip of the first vector; receives a unit vector on the hemisphere
   * facing the viewer. A tip on the far side (drawn dimmed) cannot be grabbed: pressing there rotates
   * the view, like anywhere else on the canvas.
   */
  onDrag?: ((v: Vec3) => void) | undefined;
  /** Max CSS size in em. */
  maxEm?: number;
  ariaLabel?: string;
}

export function BlochSphere(props: BlochProps): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState({ az: (22 * Math.PI) / 180, el: (16 * Math.PI) / 180 });
  const [size, setSize] = useState(320);
  const tick = useRedrawTick();
  const drag = useRef<{ mode: 'state' | 'view'; x: number; y: number } | null>(null);

  // Camera basis: dir points from the origin to the viewer (see blochcamera.ts).
  const cam = camera(view.az, view.el);
  const { right, up, dir } = cam;

  useEffect(() => {
    const el = canvas.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setSize(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = window.devicePixelRatio || 1;
    const px = Math.max(120, size);
    el.width = px * dpr;
    el.height = px * dpr;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, px, px);
    const css = getComputedStyle(el);
    const ink = css.getPropertyValue('--ink').trim() || '#222';
    const ink2 = css.getPropertyValue('--ink-2').trim() || '#666';
    const line = css.getPropertyValue('--line').trim() || '#ccc';
    const accent = css.getPropertyValue('--accent').trim() || '#0a6e69';
    const surface = css.getPropertyValue('--surface').trim() || '#fff';
    const warn = css.getPropertyValue('--warn').trim() || '#9a4307';
    const R = px * SPHERE_RADIUS;
    const cx = px / 2;
    const cy = px / 2;
    const P = (v: Vec3): [number, number, number] => [cx + R * dot(v, right), cy - R * dot(v, up), dot(v, dir)];
    const fontPx = Math.max(11, px * 0.042);

    ctx.lineCap = 'round';
    // sphere body
    const grad = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
    grad.addColorStop(0, 'rgba(127,127,127,0.05)');
    grad.addColorStop(1, 'rgba(127,127,127,0.14)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, 2 * Math.PI);
    ctx.fill();
    ctx.strokeStyle = ink2;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // great circles: front half solid, back half dashed
    const circle = (f: (t: number) => Vec3, color: string): void => {
      for (const front of [false, true]) {
        ctx.beginPath();
        ctx.setLineDash(front ? [] : [3, 5]);
        ctx.strokeStyle = color;
        ctx.globalAlpha = front ? 0.9 : 0.5;
        ctx.lineWidth = 1;
        let pen = false;
        for (let i = 0; i <= 120; i++) {
          const [x, y, z] = P(f((i / 120) * 2 * Math.PI));
          if (z >= 0 === front) {
            if (pen) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
            pen = true;
          } else pen = false;
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    };
    circle((t) => [Math.cos(t), Math.sin(t), 0], line);
    circle((t) => [Math.cos(t), 0, Math.sin(t)], line);
    circle((t) => [0, Math.cos(t), Math.sin(t)], line);

    // axes and labels
    ctx.font = `${fontPx}px ui-monospace, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labels = placeLabels({ cam, px, fontPx, textWidth: (text) => ctx.measureText(text).width, axis: props.axis, path: props.axis && props.trail?.[0] ? circleAbout(props.axis.n, props.trail[0]) : undefined, arrows: props.vectors });
    // Texts are collected and written last, each on an outline in the panel colour: an arrow, the axis
    // or the arc of a rotation can pass behind a name, never through its letters.
    const texts: Array<{ label: LabelBox; color: string; alpha: number }> = [];
    const write = (label: LabelBox | null | undefined, color: string, alpha: number): void => {
      if (label) texts.push({ label, color, alpha });
    };
    KETS.forEach(([v], i) => {
      const [x, y, z] = P(v);
      ctx.strokeStyle = ink2;
      ctx.globalAlpha = z >= 0 ? 0.7 : 0.3;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(x, y);
      ctx.stroke();
      write(labels.kets[i], ink, z >= 0 ? 1 : 0.55);
    });
    ctx.globalAlpha = 1;

    const through = (n: Vec3, color: string, label: LabelBox | null, dash: number[]): void => {
      const [x1, y1] = P([n[0] * 1.08, n[1] * 1.08, n[2] * 1.08]);
      const [x2, y2] = P([-n[0] * 1.08, -n[1] * 1.08, -n[2] * 1.08]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      write(label, color, 1);
    };
    if (props.measureAxis) through(props.measureAxis, ink2, null, [2, 4]);
    if (props.axis) through(props.axis.n, warn, labels.axis, [7, 5]);

    if (props.trail && props.trail.length > 1) {
      ctx.strokeStyle = warn;
      ctx.lineWidth = 2;
      ctx.beginPath();
      props.trail.forEach((v, i) => {
        const [x, y] = P(v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    const arrows = props.vectors.map((item) => {
      const [x, y, z] = P(item.v);
      return { item, x, y, color: canvasColor(item.color, css, accent), alpha: item.ghost ? 0.7 : z >= BACK_DEPTH ? 1 : 0.6 };
    });
    arrows.forEach(({ item, x, y, color, alpha }, i) => {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = item.ghost ? 2 : 3.2;
      if (item.ghost) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.setLineDash([]);
      write(labels.arrows[i], color, item.ghost ? 1 : alpha);
    });
    ctx.globalAlpha = 1;
    ctx.strokeStyle = surface;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    for (const { label } of texts) ctx.strokeText(label.text, label.x, label.y);
    for (const { item, x, y, color, alpha } of arrows) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, px * (item.ghost ? GHOST_DOT_RADIUS : DOT_RADIUS), 0, 2 * Math.PI);
      ctx.fill();
    }
    for (const { label, color, alpha } of texts) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillText(label.text, label.x, label.y);
    }
    ctx.globalAlpha = 1;
  });
  void tick;

  const local = (e: PointerEvent): { sx: number; sy: number } => {
    const el = canvas.current!;
    const rect = el.getBoundingClientRect();
    const R = rect.width * SPHERE_RADIUS;
    return { sx: (e.clientX - rect.left - rect.width / 2) / R, sy: -(e.clientY - rect.top - rect.height / 2) / R };
  };

  const onDown = (e: PointerEvent): void => {
    const { sx, sy } = local(e);
    const mode = grabMode(cam, props.vectors[0]?.v, sx, sy, props.onDrag !== undefined);
    drag.current = { mode, x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e: PointerEvent): void => {
    const d = drag.current;
    if (!d) return;
    if (d.mode === 'state') {
      const { sx, sy } = local(e);
      props.onDrag?.(unproject(cam, sx, sy));
    } else {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      setView((v) => ({ az: v.az - dx * 0.01, el: Math.max(-1.45, Math.min(1.45, v.el + dy * 0.01)) }));
    }
  };
  const onUp = (): void => {
    drag.current = null;
  };

  return (
    <canvas
      ref={canvas}
      class="w-canvas"
      style={`aspect-ratio:1;max-width:${props.maxEm ?? 26}em;margin:0 auto;cursor:grab`}
      role="img"
      aria-label={props.ariaLabel ?? 'Bloch sphere'}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    />
  );
}
