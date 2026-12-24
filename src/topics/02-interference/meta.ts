import type { TopicMeta } from '../../platform/registry';

const meta: TopicMeta = {
  id: 'interference',
  order: 2,
  level: 'basic',
  title: { zh: '干涉', en: 'Interference' },
  summary: {
    zh: '兩條路徑的振幅先相加、再平方：相位決定結果是 100% 還是 0%。在中間偷看一眼，條紋就消失，只剩古典的機率混合。',
    en: 'Two path amplitudes add first and are squared afterwards: the phase decides between 100% and 0%. Peek in the middle and the fringe is gone, leaving a classical mixture.',
  },
  stepper: false,
};
export default meta;
