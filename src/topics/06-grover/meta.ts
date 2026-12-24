import type { TopicMeta } from '../../platform/registry';

const meta: TopicMeta = {
  id: 'grover',
  order: 6,
  level: 'advanced',
  title: { zh: 'Grover 搜尋', en: 'Grover search' },
  summary: {
    zh: '每次迭代把狀態轉一個固定角度 2θ：成功率先升後降，轉過頭反而變差。這是平方加速，不是指數加速。',
    en: 'Each iteration rotates the state by a fixed angle 2θ: the success probability rises, then falls if you overshoot. A quadratic speedup, not an exponential one.',
  },
  stepper: true,
};
export default meta;
