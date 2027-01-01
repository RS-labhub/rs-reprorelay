import { afterEach, beforeEach } from "vitest";

/** Synthetic price for local tests only, never a provider quote or production default. */
export function installSyntheticExecutionPrice(): void {
  let previous: string | undefined;
  beforeEach(() => {
    previous = process.env.REPRORELAY_EXECUTION_PRICE;
    process.env.REPRORELAY_EXECUTION_PRICE = JSON.stringify({ profile: "anchor-session-v1", maximumCostMicros: 1_000, expiresAt: 4_000_000_000_000 });
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.REPRORELAY_EXECUTION_PRICE;
    else process.env.REPRORELAY_EXECUTION_PRICE = previous;
  });
}
