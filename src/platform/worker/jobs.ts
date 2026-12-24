/** Sampling jobs: types, input checking and the computation itself (shared by the worker and its fallback). */
import { makeRng, sampleCounts } from '../../core/rng';

export interface SampleJob {
  /** A probability distribution (Born rule): entries ≥ 0 that sum to 1. It is never renormalised. */
  probs: number[];
  /** Whole number from 1 to MAX_SHOTS. */
  shots: number;
  /** Finite number; makeRng reads it as an unsigned 32-bit integer. */
  seed: number;
}
export interface SampleRequest {
  id: number;
  jobs: SampleJob[];
}
export type SampleResponse =
  | { id: number; kind: 'progress'; done: number; total: number }
  | { id: number; kind: 'done'; counts: number[][] }
  | { id: number; kind: 'error'; message: string };

/** Upper limit per job, so a crafted link (#shots=1e12) cannot keep the worker busy for minutes. */
export const MAX_SHOTS = 10_000_000;

/**
 * Any number → a usable shot count: a whole number in [1, MAX_SHOTS] (fractions are dropped,
 * anything unreadable becomes 1). Widgets apply this to the value they read from the URL and use
 * the RESULT both for the job and as the divisor of the counts, so the two can never differ.
 */
export function clampShots(v: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 1;
  return Math.min(MAX_SHOTS, Math.max(1, Math.floor(v)));
}

/**
 * Why a job cannot be run, or null when its numbers are usable.
 * A bad job is refused, not repaired: repairing it here (say, cutting 1e10 shots down to 1e7) would
 * give counts that no longer match the number the widget divides by, i.e. wrong frequencies on screen.
 * The distribution itself is checked by the core sampler, which throws on anything that is not a
 * probability distribution.
 */
export function jobProblem(job: SampleJob): string | null {
  if (!Number.isInteger(job.shots) || job.shots < 1 || job.shots > MAX_SHOTS) return `shots must be a whole number from 1 to ${MAX_SHOTS}, got ${String(job.shots)}`;
  if (typeof job.seed !== 'number' || !Number.isFinite(job.seed)) return `seed must be a finite number, got ${String(job.seed)}`;
  return null;
}

/** Counts per outcome for one job. Same job → same counts, on any thread. Throws on a job that cannot be run. */
export function runJob(job: SampleJob): number[] {
  const problem = jobProblem(job);
  if (problem) throw new Error(`sampling job refused: ${problem}`);
  return Array.from(sampleCounts(job.probs, job.shots, makeRng(job.seed)));
}

/**
 * Run a whole request and report through `post`: progress about every 5 %, then either the counts
 * of all jobs or one error (no partial results). Never throws, so the worker stays usable.
 */
export function handleRequest(request: SampleRequest, post: (m: SampleResponse) => void): void {
  const { id, jobs } = request;
  try {
    const counts: number[][] = [];
    const step = Math.max(1, Math.floor(jobs.length / 20));
    jobs.forEach((job, i) => {
      counts.push(runJob(job));
      if (i % step === 0) post({ id, kind: 'progress', done: i + 1, total: jobs.length });
    });
    post({ id, kind: 'done', counts });
  } catch (err) {
    post({ id, kind: 'error', message: err instanceof Error ? err.message : String(err) });
  }
}
