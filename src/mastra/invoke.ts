import { mastra } from "./index";
import { buildPlan, planSchema, type ReproductionPlan } from "../lib/domain/plan";
import { bindRecordedObservation, observationSnapshot } from "../lib/domain/recorded-observation";
import { recordedRunInputSchema, type RecordedRunInput, type RecordedObservationSummary } from "../lib/domain/workflow-contracts";
import { WorkerError } from "../lib/domain/worker";

interface LocalRun { start(): Promise<{ status: string; result?: unknown }>; cancel(): Promise<void> }

async function invoke(create: () => Promise<LocalRun>, signal?: AbortSignal): Promise<unknown> {
  let run: LocalRun | undefined;
  const cancel = () => { if (run) void run.cancel().catch(() => {}); };
  try {
    if (signal?.aborted) throw new Error();
    signal?.addEventListener("abort", cancel, { once: true });
    run = await create();
    if (signal?.aborted) { cancel(); throw new Error(); }
    const result = await run.start();
    if (signal?.aborted || result.status !== "success") throw new Error();
    return result.result;
  } catch { throw new WorkerError("INVALID_STATE"); }
  finally { signal?.removeEventListener("abort", cancel); }
}

export async function validateApprovedPlan(plan: ReproductionPlan): Promise<ReproductionPlan> {
  const input = buildPlan(plan);
  const result = planSchema.parse(await invoke(async () => {
    const run = await mastra.getWorkflow("reproductionWorkflow").createRun();
    return { start: () => run.start({ inputData: structuredClone(input) }), cancel: () => run.cancel() };
  }));
  if (observationSnapshot(result) !== observationSnapshot(input) || observationSnapshot(plan) !== observationSnapshot(input)) throw new WorkerError("INVALID_STATE");
  return result;
}

export async function summarizeRecordedObservation(input: RecordedRunInput, signal?: AbortSignal): Promise<RecordedObservationSummary> {
  const recorded = recordedRunInputSchema.parse(input);
  return bindRecordedObservation(recorded, await invoke(async () => {
    const run = await mastra.getWorkflow("recordedObservationWorkflow").createRun();
    // Narrow the discriminated input for the installed Run.start conditional types.
    return { start: () => recorded.status === "completed" ? run.start({ inputData: structuredClone(recorded) }) : run.start({ inputData: structuredClone(recorded) }), cancel: () => run.cancel() };
  }, signal));
}
