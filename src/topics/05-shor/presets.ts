import type { Preset } from '../../platform/registry';

const presets: readonly Preset[] = [
  { label: { zh: 'QFT：r 整除 2^t', en: 'QFT: r divides 2^t' }, state: { mode: 'qft', t: 6, r: 8 } },
  { label: { zh: 'QFT：頻譜洩漏', en: 'QFT: leakage' }, state: { mode: 'qft', t: 6, r: 6 } },
  { label: { zh: 'Shor：N=15, a=7', en: 'Shor: N=15, a=7' }, state: { mode: 'shor', N: 15, a: 7, step: 0 } },
  { label: { zh: 'Shor：N=15, a=14（失敗）', en: 'Shor: N=15, a=14 (fails)' }, state: { mode: 'shor', N: 15, a: 14, step: 5 } },
  { label: { zh: 'Shor：N=21, a=2 的分佈', en: 'Shor: N=21, a=2 distribution' }, state: { mode: 'shor', N: 21, a: 2, step: 2 } },
];
export default presets;
