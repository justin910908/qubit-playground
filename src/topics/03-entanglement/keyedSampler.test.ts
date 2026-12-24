/**
 * "Type a new seed, press Sample once": effects run some milliseconds after a render, so
 * the press can come before the effect that clears the old sample. The hook runs here in Preact itself,
 * inside a component that draws nothing, so no browser is needed.
 */
import { h, render } from 'preact';
import { useState } from 'preact/hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SampleJob } from '../../platform/ui/useSampler';
import { type SamplerView, useKeyedSampler } from './keyedSampler';

const JOBS: SampleJob[] = [{ probs: [1], shots: 10, seed: 1 }];
/**
 * Lets Preact render and run its effects. Preact chains a few short timers for that. One long wait is not
 * enough: on a busy machine all timers are overdue at once and the wait ends before the chain does. Waiting
 * in several rounds gives every link of the chain its turn, however slow the machine is.
 */
const settle = async (): Promise<void> => {
  for (let round = 0; round < 6; round++) await new Promise((r) => setTimeout(r, 40));
};

describe('topic 3 · one press on Sample is enough after a change of the seed', () => {
  let view: SamplerView;
  let finish: (counts: number[][]) => void;
  let clears = 0;
  let root: Parameters<typeof render>[1];
  /** Stands in for useSampler: run() drops the old counts, clear() abandons the running job. */
  function Probe({ k }: { k: string }): null {
    const [counts, setCounts] = useState<number[][] | null>(null);
    const [api] = useState(() => {
      let job = 0;
      return {
        run: () => {
          const mine = ++job;
          setCounts(null);
          finish = (c) => {
            if (mine === job) setCounts(c);
          };
        },
        clear: () => {
          clears++;
          job++;
          setCounts(null);
        },
      };
    });
    view = useKeyedSampler(k, { counts, busy: false, error: false, run: api.run, clear: api.clear });
    return null;
  }
  const show = (k: string): void => render(h(Probe, { k }), root);

  beforeEach(() => {
    vi.stubGlobal('document', { documentElement: null });
    root = { childNodes: [], firstChild: null, nodeType: 1 } as unknown as Parameters<typeof render>[1];
    clears = 0;
  });
  afterEach(() => {
    render(null, root);
    vi.unstubAllGlobals();
  });

  it('a run started before the late effect of the same change is kept, with or without an older sample', async () => {
    for (const before of [false, true]) {
      show(`seed 1 ${before}`);
      await settle();
      if (before) {
        view.run(JOBS);
        finish([[1]]);
        await settle();
        expect(view.counts).toEqual([[1]]);
      }
      show(`seed 2 ${before}`); // the new seed is typed …
      expect(view.counts).toBeNull(); // … the old counts are hidden at once …
      view.run(JOBS); // … and the button is pressed before the effect has run
      await settle();
      expect(view.counts).toBeNull(); // still sampling: the old counts do not come back under the new seed
      finish([[2]]);
      await settle();
      expect(view.counts).toEqual([[2]]);
    }
  });

  it('a change without a new run still clears the sample and abandons a running one', async () => {
    show('A');
    await settle();
    view.run(JOBS);
    finish([[1]]);
    await settle();
    const n = clears;
    show('B');
    await settle();
    expect(clears).toBe(n + 1);
    show('A'); // back to the old settings: the sample is gone, not revived
    await settle();
    expect(view.counts).toBeNull();
    view.run(JOBS);
    show('C');
    await settle();
    finish([[3]]); // the answer of the abandoned run arrives late
    await settle();
    expect(view.counts).toBeNull();
  });
});
