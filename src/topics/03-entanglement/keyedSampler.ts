/** The sampler of the widget, tied to the settings a sample was drawn with. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { SampleJob, Sampler } from '../../platform/ui/useSampler';

/** What the view needs from the sampler: the counts of a run made with the CURRENT settings, or null. */
export interface SamplerView {
  counts: number[][] | null;
  busy: boolean;
  error: boolean;
  run: (jobs: SampleJob[]) => void;
  clear: () => void;
}

/** `key` names the current settings (settingsKey). A change of the key drops the sample and abandons a running one. */
export function useKeyedSampler(key: string, sampler: Pick<Sampler, 'counts' | 'busy' | 'error' | 'run' | 'clear'>): SamplerView {
  const { run, clear } = sampler;
  /** The settings the latest sample was drawn with. */
  const [sampledKey, setSampledKey] = useState('');
  const runKey = useRef('');

  // Effects run late: when the reader types a seed and presses the button at once, the run for the new
  // key has already started when this effect sees the new key. That run must not be cancelled.
  useEffect(() => {
    if (runKey.current !== key) clear();
  }, [key, clear]);

  return {
    // until the effect above has run, counts of the previous settings must not be shown next to the new exact values
    counts: sampledKey === key ? sampler.counts : null,
    busy: sampler.busy,
    error: sampler.error,
    run: (jobs) => {
      runKey.current = key;
      setSampledKey(key);
      run(jobs);
    },
    clear,
  };
}
