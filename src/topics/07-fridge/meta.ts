import type { TopicMeta } from '../../platform/registry';

const meta: TopicMeta = {
  id: 'fridge',
  order: 7,
  level: 'basic',
  title: { zh: '稀釋冷凍機與熱光子', en: 'The dilution refrigerator and thermal photons' },
  summary: {
    zh: '為什麼 GHz 的量子位元要放在 mK？拉頻率與溫度，用 Bose–Einstein 分佈算出熱光子數：5 GHz 在 4 K 約 16 個，在 20 mK 約百萬分之 6。',
    en: 'Why must a GHz qubit sit at millikelvin? Slide frequency and temperature and read the Bose–Einstein thermal photon number: about 16 at 4 K, about 6 per million at 20 mK for 5 GHz.',
  },
  stepper: false,
};
export default meta;
