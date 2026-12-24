import type { TopicMeta } from '../../platform/registry';

const meta: TopicMeta = {
  id: 'shor',
  order: 5,
  level: 'advanced',
  title: { zh: 'QFT、週期尋找與 Shor', en: 'QFT, period finding and Shor' },
  summary: {
    zh: '量子傅立葉變換把週期變成尖峰。把 15 與 21 的 Shor 流程一步步走完：週期、量測分佈、連分數、gcd，連失敗的情況一起看。',
    en: 'The quantum Fourier transform turns a period into peaks. Walk through Shor for 15 and 21: period, measurement distribution, continued fractions, gcd — including the runs that fail.',
  },
  stepper: true,
};
export default meta;
