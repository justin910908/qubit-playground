import type { Preset } from '../../platform/registry';

const presets: readonly Preset[] = [
  { label: { zh: 'φ = 0：建設性干涉', en: 'φ = 0: constructive' }, state: { phi: 0, eta: 0 } },
  { label: { zh: 'φ = π：破壞性干涉', en: 'φ = π: destructive' }, state: { phi: Math.PI, eta: 0 } },
  { label: { zh: 'φ = π/3 → P(0) = 0.75', en: 'φ = π/3 → P(0) = 0.75' }, state: { phi: Math.PI / 3, eta: 0 } },
  { label: { zh: '對照組：中間量測', en: 'Control: measure in the middle' }, state: { phi: Math.PI / 3, eta: 1 } },
  { label: { zh: '部分量測 η = 0.5', en: 'Partial measurement η = 0.5' }, state: { phi: Math.PI / 3, eta: 0.5 } },
];
export default presets;
