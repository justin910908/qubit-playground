import type { Preset } from '../../platform/registry';

const presets: readonly Preset[] = [
  { label: { zh: '|0⟩', en: '|0⟩' }, state: { th: 0, ph: 0 } },
  { label: { zh: '|+⟩，量 Z', en: '|+⟩, measure Z' }, state: { th: Math.PI / 2, ph: 0, basis: 'z' } },
  { label: { zh: '|−⟩，量 X（相對相位）', en: '|−⟩, measure X (relative phase)' }, state: { th: Math.PI / 2, ph: Math.PI, basis: 'x' } },
  { label: { zh: '正交態在對面', en: 'Orthogonal = antipodal' }, state: { th: 1.0, ph: 0.8, anti: true } },
];
export default presets;
