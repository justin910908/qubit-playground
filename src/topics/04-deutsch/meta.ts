import type { TopicMeta } from '../../platform/registry';

const meta: TopicMeta = {
  id: 'deutsch',
  order: 4,
  level: 'basic',
  title: { zh: 'Deutsch 演算法逐步拆解', en: "Deutsch's algorithm, step by step" },
  summary: {
    zh: '一個閘一個閘往前走：看黑盒子只被呼叫一次，答案卻以相位的形式回到輸入線上（phase kickback），再被 H 變成量得到的 0 或 1。',
    en: 'Walk the circuit gate by gate: the black box is called once, its answer comes back as a phase on the input line (phase kickback), and an H turns it into a measurable 0 or 1.',
  },
  stepper: true,
};
export default meta;
