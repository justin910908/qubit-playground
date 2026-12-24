import type { Preset } from '../../platform/registry';

const Q = Math.PI / 4;
/** The best angles for the Bell state (OPTIMAL in logic.ts). */
const OPT = { a: 0, a2: 2 * Q, b: Q, b2: -Q };

const presets: readonly Preset[] = [
  { label: { zh: 'Bell 態＋最佳角度（S = 2√2）', en: 'Bell state, optimal angles (S = 2√2)' }, state: { step: 2, alpha: 2 * Q, ...OPT } },
  { label: { zh: '乘積態（只做第一個閘）：最多 S = 2', en: 'Product state (first gate only): at most S = 2' }, state: { step: 1, alpha: 2 * Q, a: 2 * Q, a2: 2 * Q, b: 0, b2: 0 } },
  { label: { zh: '四個角度都相同（S = 2）', en: 'All four angles equal (S = 2)' }, state: { step: 2, alpha: 2 * Q, a: Q, a2: Q, b: Q, b2: Q } },
  { label: { zh: '部分糾纏 α = π/4，沿用 Bell 態的角度（S ≈ 2.414，最多 2.449）', en: 'Partly entangled, α = π/4, Bell-state angles (S ≈ 2.414, best 2.449)' }, state: { step: 2, alpha: Q, ...OPT } },
  { label: { zh: '只取樣 10 次（按「取樣」，再換 seed）', en: 'Only 10 shots (press Sample, then change the seed)' }, state: { step: 2, alpha: 2 * Q, ...OPT, shots: 10, seed: 0 } },
];
export default presets;
