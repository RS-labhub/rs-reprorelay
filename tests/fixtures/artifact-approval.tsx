import { useState } from "react";
import { ArtifactApprovalView } from "../../src/components/workspace/artifact-approval";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";

export function ArtifactApprovalFixture({ scenario }: { scenario: string }) {
  const [counts, setCounts] = useState({ authorize: 0, revoke: 0 });
  const [expiresAt] = useState(() => Date.now() + 600000);
  const [state, setState] = useState<FunctionReturnType<typeof api.artifactDelivery.inspect>["grant"]["state"]>(scenario === "artifact-ready" ? "ready" : "unapproved");
  return <><p>Synthetic artifact approval. No real account, storage, worker or paid execution.</p><ArtifactApprovalView request={{ teamId: "teamfixture", runId: "runfixture", step: 0, digest: "a".repeat(64), requestHash: "b".repeat(64), purpose: scenario === "artifact-reconcile" ? "reconcile" : "upload" }} preview={{ teamName: "Synthetic engineering", reportTitle: "Synthetic menu issue", expected: "Menu is open", grant: { state, expiresAt: state === "unapproved" ? null : expiresAt } }} actions={{ authorize: async () => { setCounts(current => ({ ...current, authorize: current.authorize + 1 })); if (scenario === "artifact-uncertain") throw new Error("Sensitive synthetic provider text"); setState("ready"); }, revoke: async () => { setCounts(current => ({ ...current, revoke: current.revoke + 1 })); setState("revoked"); } }} /><output aria-label="Artifact authorizations">{counts.authorize}</output><output aria-label="Artifact revocations">{counts.revoke}</output></>;
}
