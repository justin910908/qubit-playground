import type { Preset } from '../../platform/registry';

const presets: readonly Preset[] = [
  { label: { zh: 'N = 4：一次迭代就 100%', en: 'N = 4: one iteration, certain' }, state: { n: 2, M: 1, k: 1 } },
  { label: { zh: 'N = 8，k = 2（121/128）', en: 'N = 8, k = 2 (121/128)' }, state: { n: 3, M: 1, k: 2 } },
  { label: { zh: 'N = 1024，最佳 k = 25', en: 'N = 1024, optimum k = 25' }, state: { n: 10, M: 1, k: 25 } },
  { label: { zh: 'N = 1024，k = 50（轉過頭）', en: 'N = 1024, k = 50 (overshoot)' }, state: { n: 10, M: 1, k: 50 } },
  { label: { zh: 'N = 64，4 個標記項目', en: 'N = 64, 4 marked items' }, state: { n: 6, M: 4, k: 3 } },
];
export default presets;
