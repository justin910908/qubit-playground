import type { Preset } from '../../platform/registry';

const presets: readonly Preset[] = [
  { label: { zh: '5 GHz @ 20 mK', en: '5 GHz at 20 mK' }, state: { f: 5, T: 0.02 } },
  { label: { zh: '5 GHz @ 4 K', en: '5 GHz at 4 K' }, state: { f: 5, T: 4 } },
  { label: { zh: '5 GHz @ 300 K（室溫）', en: '5 GHz at 300 K (room temperature)' }, state: { f: 5, T: 300 } },
  { label: { zh: '300 THz（近紅外光）@ 300 K', en: '300 THz (near-infrared light) at 300 K' }, state: { f: 300000, T: 300 } },
  { label: { zh: '1 GHz @ 100 mK（低頻更難）', en: '1 GHz at 100 mK (lower frequency is harder)' }, state: { f: 1, T: 0.1 } },
];
export default presets;
