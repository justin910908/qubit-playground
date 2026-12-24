/**
 * Generic Monte Carlo worker: draws multinomial samples off the main thread.
 * Request: a list of jobs {probs, shots, seed}; response: counts per job, or one error.
 * Progress is reported per chunk. The work itself is in ./jobs.ts (tested).
 */
import { type SampleRequest, type SampleResponse, handleRequest } from './jobs';

export type { SampleJob, SampleRequest, SampleResponse } from './jobs';

const ctx = self as unknown as { onmessage: ((e: MessageEvent<SampleRequest>) => void) | null; postMessage: (m: SampleResponse) => void };

ctx.onmessage = (e) => handleRequest(e.data, (m) => ctx.postMessage(m));
