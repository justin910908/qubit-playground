import type { TopicMeta } from '../../platform/registry';

const meta: TopicMeta = {
  id: 'entanglement',
  order: 3,
  level: 'basic',
  title: { zh: '糾纏與 CHSH', en: 'Entanglement and CHSH' },
  summary: {
    zh: '用兩個閘做出 Bell 態：每個量子位元自己看起來只是公平硬幣，資訊全在關聯裡。調兩邊的量測角度，看 CHSH 值 S 超過古典上限 2、到達 2√2。',
    en: 'Build a Bell state with two gates: each qubit alone looks like a fair coin, and all the information is in the correlations. Turn the measurement angles and watch the CHSH value S pass the classical bound 2 and reach 2√2.',
  },
  stepper: false,
};
export default meta;
