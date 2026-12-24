/** Hook around the sampling Web Worker: heavy Monte Carlo never blocks the page. */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { type SampleJob, type SampleResponse, handleRequest, jobProblem } from '../worker/jobs';

export { MAX_SHOTS, clampShots } from '../worker/jobs';
export type { SampleJob } from '../worker/jobs';

export interface Sampler {
  /** Counts per job of the latest finished run, or null (nothing sampled yet, cleared, or the run failed). */
  counts: number[][] | null;
  busy: boolean;
  progress: number;
  /**
   * True when the last run produced no result: a job was refused (shots not a whole number in
   * 1 … MAX_SHOTS, seed not finite), its `probs` were not a probability distribution, or the
   * computation failed. `counts` is null then. Show it to the reader; do not show old counts.
   */
  error: boolean;
  /**
   * Start sampling. Numbers that come from the URL must be made valid first (`clampShots`,
   * `clampSeed`), and the SAME clamped shot count must be used to divide the counts.
   * A run that is still in progress is abandoned, and the old counts are dropped at once, so they can
   * never be shown as the result of the new jobs.
   */
  run: (jobs: SampleJob[]) => void;
  /** Forget the result and abandon a running job. Stable identity: safe as an effect dependency. */
  clear: () => void;
}

export function useSampler(): Sampler {
  const worker = useRef<Worker | null>(null);
  const latest = useRef(0);
  /** Jobs handed to the worker and not answered yet. */
  const inFlight = useRef<SampleJob[] | null>(null);
  const [counts, setCounts] = useState<number[][] | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(false);

  /** One answer, from the worker or from the page itself. Answers to abandoned runs are dropped. */
  const receive = useCallback((m: SampleResponse): void => {
    if (m.id !== latest.current) return;
    if (m.kind === 'progress') {
      setProgress(m.done / m.total);
      return;
    }
    inFlight.current = null;
    setBusy(false);
    if (m.kind === 'done') {
      setCounts(m.counts);
      setProgress(1);
    } else {
      setCounts(null);
      setError(true);
    }
  }, []);

  const spawn = useCallback((): Worker | null => {
    let w: Worker;
    try {
      w = new Worker(new URL('../worker/sampler.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      return null;
    }
    w.onmessage = (e: MessageEvent<SampleResponse>) => receive(e.data);
    // The worker script failed to load or broke down: stop using it and finish the waiting run on the page.
    const broken = (): void => {
      if (worker.current !== w) return;
      w.terminate();
      worker.current = null;
      const jobs = inFlight.current;
      inFlight.current = null;
      if (jobs) handleRequest({ id: latest.current, jobs }, receive);
    };
    w.onerror = broken;
    w.onmessageerror = broken;
    return w;
  }, [receive]);

  useEffect(() => {
    worker.current = spawn();
    return () => {
      const w = worker.current;
      worker.current = null;
      inFlight.current = null;
      latest.current += 1; // answers that are still on their way are dropped
      w?.terminate();
    };
  }, [spawn]);

  /** A worker cannot be interrupted: to abandon its run, replace it. */
  const abandon = useCallback((): void => {
    if (!inFlight.current) return;
    inFlight.current = null;
    const old = worker.current;
    worker.current = null;
    old?.terminate();
    worker.current = spawn();
  }, [spawn]);

  const run = useCallback(
    (jobs: SampleJob[]) => {
      abandon();
      latest.current += 1;
      const id = latest.current;
      setProgress(0);
      setCounts(null);
      if (jobs.some((job) => jobProblem(job) !== null)) {
        setBusy(false);
        setError(true);
        return;
      }
      setError(false);
      setBusy(true);
      const w = worker.current;
      if (!w) {
        handleRequest({ id, jobs }, receive); // no worker available: same computation on the page
        return;
      }
      inFlight.current = jobs;
      w.postMessage({ id, jobs });
    },
    [abandon, receive],
  );
  const clear = useCallback(() => {
    abandon();
    latest.current += 1;
    setCounts(null);
    setBusy(false);
    setError(false);
  }, [abandon]);
  return { counts, busy, progress, error, run, clear };
}
