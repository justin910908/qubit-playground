import type { TopicMeta } from '../../platform/registry';

const meta: TopicMeta = {
  id: 'bloch',
  order: 1,
  level: 'basic',
  title: { zh: '量子位元與 Bloch 球', en: 'The qubit and the Bloch sphere' },
  summary: {
    zh: '把一個量子位元畫成球面上的一個點：閘是旋轉，量測是投影。看清楚全域相位與相對相位的差別。',
    en: 'One qubit as a point on a sphere: gates are rotations, measurement is projection. See global versus relative phase.',
  },
};
export default meta;
