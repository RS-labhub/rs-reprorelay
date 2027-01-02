// Synthetic transport for the shipped capture connector and real Convex React hooks.
// No real backend, account, target tab or application writes.
import { useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { ConnectedCapture } from "../../src/components/workspace/connected-capture";
import { useSettingsAction } from "../../src/components/workspace/settings-feedback";
import type { CaptureContext } from "../../src/components/workspace/capture-screen";
import type { Id } from "../../convex/_generated/dataModel";

const teamId = "synthetic_connected_team" as Id<"teams">;
const reportId = "synthetic_connected_report" as Id<"reports">;
const context: CaptureContext = { teamId, reportId, targetId: "synthetic_connected_target" as Id<"targets">, origin: "https://fixture.reprorelay.dev", canCapture: true, canConfigure: false, receipts: [] };
const missing = new Error("Could not find public function for 'captures:context'. Synthetic raw provider payload must never appear.");

export function ConnectedCaptureFixture({ scenario }: { scenario: string }) {
  const action = useSettingsAction(undefined, "Session captures");
  const [returned, setReturned] = useState(false);
  const [transport] = useState(() => {
    let result: CaptureContext | Error | undefined = scenario.endsWith("missing") ? missing : scenario.endsWith("loading") ? undefined : context;
    let connected = true;
    let mutations = 0;
    const listeners = new Set<() => void>();
    const connectionListeners = new Set<() => void>();
    const client = {
      watchQuery: () => ({
        localQueryResult: () => { if (result instanceof Error) throw result; return result; },
        onUpdate: (callback: () => void) => { listeners.add(callback); return () => listeners.delete(callback); },
        journal: () => undefined,
      }),
      connectionState: () => ({ isWebSocketConnected: connected }),
      subscribeToConnectionState: (callback: () => void) => { connectionListeners.add(callback); return () => connectionListeners.delete(callback); },
      mutation: async () => { mutations++; throw new Error("No writes permitted in this synthetic transport."); },
    } as unknown as ConvexReactClient;
    return {
      client, change: (next: typeof result) => { result = next; for (const listener of listeners) listener(); },
      disconnect: () => { connected = false; for (const listener of connectionListeners) listener(); },
      mutationCount: () => mutations,
    };
  });
  return <main className="capture-fixture">
    <h1>Synthetic connected capture</h1>
    <ConvexProvider client={transport.client}>{returned ? <h2>Returned to saved report</h2> : <ConnectedCapture teamId={teamId} reportId={reportId} reportTitle="Synthetic menu stays closed" action={action} onBack={() => setReturned(true)} />}</ConvexProvider>
    <aside aria-label="Synthetic capture transport controls">
      <button type="button" onClick={() => transport.change(missing)}>Simulate missing capture function</button>
      <button type="button" onClick={() => transport.change(new Error("FORBIDDEN: synthetic private details"))}>Simulate capture query denial</button>
      <button type="button" onClick={() => transport.change(undefined)}>Simulate capture query loading</button>
      <button type="button" onClick={() => transport.change(context)}>Restore capture subscription</button>
      <button type="button" onClick={() => transport.disconnect()}>Disconnect capture transport</button>
      <output aria-label="Connected capture mutation count">{transport.mutationCount()}</output>
    </aside>
  </main>;
}
