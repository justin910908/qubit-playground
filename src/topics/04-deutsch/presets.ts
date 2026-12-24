import type { Preset } from '../../platform/registry';

const presets: readonly Preset[] = [
  { label: { zh: 'f(x) = 0（常數）', en: 'f(x) = 0 (constant)' }, state: { f: 'zero', step: 0 } },
  { label: { zh: 'f(x) = 1（常數）', en: 'f(x) = 1 (constant)' }, state: { f: 'one', step: 0 } },
  { label: { zh: 'f(x) = x（平衡）', en: 'f(x) = x (balanced)' }, state: { f: 'id', step: 0 } },
  { label: { zh: 'f(x) = NOT x（平衡）', en: 'f(x) = NOT x (balanced)' }, state: { f: 'not', step: 0 } },
  { label: { zh: 'Phase kickback 的瞬間', en: 'The phase-kickback moment' }, state: { f: 'id', step: 3 } },
  { label: { zh: '最後的答案', en: 'The final answer' }, state: { f: 'not', step: 5 } },
];
export default presets;
